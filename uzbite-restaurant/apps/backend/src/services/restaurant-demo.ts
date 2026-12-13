import { Prisma, type Dish, type PaymentMethod, type Restaurant } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { assert } from '../utils/errors.js';
import { availableBranchDishes, branchAcceptsOrders, logRestaurantAction, type RestaurantDb } from './restaurant-workspace.js';

export const demoIntervalMs = 60_000;
const guestNames = ['Гость 01', 'Гость 02', 'Гость 03', 'Гость 04'];
const districts = ['Чиланзар', 'Мирабад', 'Юнусабад', 'Яккасарай'];

type DemoOrderInput = {
  index: number; method: PaymentMethod; publicationId?: string | null;
  reference?: string; wantedDish?: string; distanceKm?: number;
};

async function createRestaurantDemoOrder(tx: RestaurantDb, branch: Restaurant, dishes: Dish[], input: DemoOrderInput) {
  assert(dishes.length, 409, 'EMPTY_MENU', 'Добавьте в меню доступное блюдо для демо-заказа');
  const i = input.index;
  const selected = (input.wantedDish ? dishes.find(dish => dish.id === input.wantedDish) : undefined) ?? dishes[i % dishes.length]!;
  const extra = dishes.filter(dish => dish.id !== selected.id)[i % Math.max(1, dishes.length - 1)];
  const includeExtra = i % 3 !== 2 && extra;
  const quantity = i % 4 === 1 ? 2 : 1;
  const item = (dish: Dish, count: number) => ({
    dishId: dish.id, dishName: dish.name, unitPrice: dish.price.add(branch.deliveryFee), quantity: count, imageUrl: dish.imageUrl,
  });
  const items = [item(selected, quantity), ...(includeExtra ? [item(includeExtra, 1)] : [])];
  const subtotal = items.reduce((sum, line) => sum.add(line.unitPrice.mul(line.quantity)), new Prisma.Decimal(0));
  const method = input.method;
  const guestIndex = i % guestNames.length;
  const guest = await tx.user.upsert({
    where: { username: 'demo_' + branch.id + '_' + guestIndex },
    create: { name: guestNames[guestIndex]!, username: 'demo_' + branch.id + '_' + guestIndex, passwordHash: 'disabled', role: 'USER' },
    update: {},
    select: { id: true },
  });
  const district = districts[guestIndex]!;
  return tx.order.create({
    data: {
      userId: guest.id, restaurantId: branch.id, restaurantName: branch.name, restaurantAddress: branch.addressText,
      addressSnapshot: {
        district, text: 'Демо-адрес · ' + district + ', дом ' + (12 + (i % 6) * 2), entrance: 'Подъезд ' + (i % 4 + 1),
        note: i % 3 === 1 ? 'Пожалуйста, без звонка в дверь' : '',
        deliveryIncluded: branch.deliveryFee.gt(0),
        distanceKm: input.distanceKm ?? Number((branch.deliveryRadiusKm * (i % 6 + 3) / 10).toFixed(1)),
      },
      recipientName: guestNames[guestIndex]!, recipientPhone: 'Демо-контакт', subtotal, deliveryFee: 0,
      total: subtotal, status: 'PENDING_ACCEPTANCE', restaurantDemo: true,
      demoReference: input.reference, publicationId: input.publicationId, items: { create: items },
      payment: { create: { method, status: method === 'CARD' ? 'AWAITING_CONFIRMATION' : 'AWAITING_PAYMENT' } },
    },
  });
}

export async function createRestaurantBranch(tx: RestaurantDb, ownerId: string, input: { name: string; addressText?: string }) {
  const branch = await tx.restaurant.create({
    data: {
      ownerId, name: input.name, addressText: input.addressText ?? '', slug: 'restaurant-' + randomUUID(),
      description: '', logoUrl: '', coverUrl: '', latitude: 41.3111, longitude: 69.2797,
      workspaceEnabled: true, onboardingCompleted: false, acceptingOrders: false, isOpen: false,
      acceptCash: true, acceptCard: false, opensAt: '00:00', closesAt: '00:00', demoOrdersEnabled: false,
      deliveryFee: 0, minOrder: 0,
    },
  });
  await logRestaurantAction(tx, branch.id, 'Кабинет ресторана', 'BRANCH_CREATED', branch.name);
  return branch;
}

export async function runRestaurantDemo(
  tx: RestaurantDb,
  branchId: string,
  input: { automatic?: boolean; payment?: PaymentMethod; requestId?: string; publicationId?: string; distanceKm?: number },
) {
  const now = new Date();
  const branch = await tx.restaurant.findUniqueOrThrow({ where: { id: branchId } });
  const reference = input.requestId ? branchId + ':' + input.requestId : undefined;
  if (reference) {
    const existing = await tx.order.findUnique({ where: { demoReference: reference }, select: { id: true } });
    if (existing) return { id: existing.id, created: false };
  }
  if (input.automatic && (!branch.demoOrdersEnabled || (branch.nextDemoOrderAt && branch.nextDemoOrderAt > now))) {
    return { id: null, created: false };
  }
  if (!branchAcceptsOrders(branch, now)) {
    if (input.automatic) return { id: null, created: false };
    assert(false, 409, 'BRANCH_PAUSED', 'Филиал закрыт по графику или приём заказов на паузе');
  }
  assert(input.distanceKm === undefined || input.distanceKm <= branch.deliveryRadiusKm, 409, 'OUT_OF_ZONE', 'Демо-адрес находится за пределами зоны доставки филиала');
  const active = await tx.order.count({ where: { restaurantId: branchId, status: { notIn: ['DELIVERED', 'CANCELLED'] } } });
  if (active >= 40) {
    if (input.automatic) return { id: null, created: false };
    assert(false, 409, 'QUEUE_FULL', 'Завершите часть активных демо-заказов');
  }
  const available = await tx.dish.findMany({
    where: availableBranchDishes(branchId, now),
    orderBy: { createdAt: 'asc' },
  });
  if (!available.length && input.automatic) return { id: null, created: false };
  const publication = input.publicationId ? await tx.restaurantPublication.findFirst({
    where: { id: input.publicationId, restaurantId: branchId, publishedAt: { not: null } },
  }) : null;
  if (input.publicationId) {
    assert(publication?.dishId && available.some(dish => dish.id === publication.dishId), 409, 'PUBLICATION_UNAVAILABLE', 'Блюдо из публикации сейчас недоступно');
  }
  const method = input.payment ?? (branch.acceptCard && (!branch.acceptCash || branch.demoOrderVersion % 4 === 0) ? 'CARD' : 'CASH');
  assert(method === 'CARD' ? branch.acceptCard : branch.acceptCash, 409, 'PAYMENT_UNAVAILABLE', 'Этот способ оплаты выключен в настройках');
  await tx.restaurant.update({
    where: { id: branchId }, data: { nextDemoOrderAt: new Date(now.getTime() + demoIntervalMs), demoOrderVersion: { increment: 1 } },
  });
  const order = await createRestaurantDemoOrder(tx, branch, available, {
    index: branch.demoOrderVersion, method, reference, publicationId: publication?.id, wantedDish: publication?.dishId ?? undefined, distanceKm: input.distanceKm,
  });
  if (publication) await tx.restaurantPublication.update({ where: { id: publication.id }, data: { demoViews: { increment: 1 } } });
  await logRestaurantAction(tx, branchId, 'UzBite', 'ORDER_CREATED', undefined, order.id);
  return { id: order.id, created: true };
}
