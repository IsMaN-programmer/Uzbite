import { randomInt } from 'node:crypto';
import type { OrderStatus } from '@prisma/client';
import type { RestaurantCourierAction, RestaurantCourierTask, RestaurantOrderAction } from '@uzbite/shared';
import { db } from '../config/database.js';
import { assert } from '../utils/errors.js';
import {
  logRestaurantAction, orderSnapshot, restaurantNumber, type BranchAccess, type RestaurantDb,
} from './restaurant-workspace.js';

const nextKitchenStage = {
  accept: { from: 'PENDING_ACCEPTANCE', to: 'ACCEPTED' },
  prepare: { from: 'ACCEPTED', to: 'PREPARING' },
  ready: { from: 'PREPARING', to: 'READY' },
} as const;
const openAssignments = ['OFFERED', 'ACCEPTED', 'PICKED_UP'] as const;

export async function updateRestaurantOrder(
  tx: RestaurantDb, restaurantId: string, orderId: string, actor: string,
  input: { action: RestaurantOrderAction; minutes?: number; reason?: string },
) {
  const order = await tx.order.findFirst({
    where: { id: orderId, restaurantId },
    include: { payment: true, assignment: true },
  });
  assert(order, 404, 'NOT_FOUND', 'Заказ не найден');
  if (input.action === 'confirm-payment' || input.action === 'reject-payment' || input.action === 'refund') {
    const payment = order.payment;
    assert(payment, 409, 'NO_PAYMENT', 'У заказа нет оплаты');
    const next = input.action === 'confirm-payment' ? 'PAID' : input.action === 'reject-payment' ? 'REJECTED' : 'REFUNDED';
    if (payment.status === next) return;
    if (input.action === 'refund') {
      assert(payment.status === 'PAID' && ['CANCELLED', 'DELIVERED'].includes(order.status), 409, 'PAYMENT_STATE', 'Возврат доступен для оплаченного отменённого или выполненного заказа');
    } else {
      assert(order.status === 'PENDING_ACCEPTANCE' && payment.method === 'CARD' && payment.status === 'AWAITING_CONFIRMATION',
        409, 'PAYMENT_STATE', 'Этот заказ не ожидает подтверждения оплаты');
    }
    if (next !== 'PAID') assert(input.reason, 400, 'REASON_REQUIRED', 'Укажите причину');
    await tx.payment.update({ where: { orderId }, data: { status: next, rejectionReason: input.reason ?? null } });
    await logRestaurantAction(tx, restaurantId, actor, 'PAYMENT_' + next, input.reason, orderId);
    return;
  }
  if (input.action === 'cancel') {
    if (order.status === 'CANCELLED') return;
    assert(['PENDING_ACCEPTANCE', 'ACCEPTED', 'PREPARING', 'READY'].includes(order.status),
      409, 'ORDER_STATE', 'После передачи курьеру вопрос решается через поддержку заказа');
    assert(input.reason, 400, 'REASON_REQUIRED', 'Укажите причину отмены');
    await tx.order.update({ where: { id: orderId }, data: { status: 'CANCELLED', cancellationReason: input.reason } });
    if (order.assignment) {
      await tx.restaurantCourierAssignment.update({ where: { orderId }, data: { status: 'CANCELLED' } });
    }
    await logRestaurantAction(tx, restaurantId, actor, 'ORDER_CANCELLED', input.reason, orderId);
    return;
  }
  if (input.action === 'collect') {
    assert(orderSnapshot(order.addressSnapshot).pickup && order.payment?.method === 'CASH', 409, 'NOT_PICKUP', 'Только для самовывоза за наличные');
    if (order.status === 'DELIVERED') return;
    assert(order.status === 'READY' && order.payment.status === 'AWAITING_PAYMENT', 409, 'ORDER_STATE', 'Заказ не готов к выдаче');
    await tx.payment.update({ where: { orderId }, data: { status: 'PAID' } });
    await tx.order.update({ where: { id: orderId }, data: { status: 'DELIVERED', deliveredAt: new Date() } });
    await logRestaurantAction(tx, restaurantId, actor, 'ORDER_COLLECTED', 'Самовывоз', orderId);
    return;
  }
  const move = nextKitchenStage[input.action];
  if (order.status === move.to) return;
  assert(order.status === move.from, 409, 'ORDER_STATE', 'Заказ уже в другом статусе. Обновите карточку');
  if (input.action === 'accept' && order.payment?.method === 'CARD') {
    assert(order.payment.status === 'PAID', 409, 'PAYMENT_REQUIRED', 'Сначала подтвердите перевод');
  }
  if (input.action === 'accept') assert(input.minutes, 400, 'MINUTES_REQUIRED', 'Укажите время приготовления');
  const now = new Date();
  await tx.order.update({
    where: { id: orderId }, data: {
      status: move.to,
      ...(input.action === 'accept' ? { acceptedAt: now, preparationMinutes: input.minutes } : {}),
      ...(input.action === 'ready' ? { readyAt: now } : {}),
    },
  });
  await logRestaurantAction(tx, restaurantId, actor, 'ORDER_' + move.to,
    input.action === 'accept' ? 'Время приготовления ' + input.minutes + ' мин' : undefined, orderId);
}

export async function assignRestaurantCourier(tx: RestaurantDb, restaurantId: string, orderId: string, courierId: string, actor: string) {
  const order = await tx.order.findFirst({ where: { id: orderId, restaurantId }, include: { assignment: true } });
  assert(order, 404, 'NOT_FOUND', 'Заказ не найден');
  assert(!orderSnapshot(order.addressSnapshot).pickup, 409, 'PICKUP_ONLY', 'Покупатель заберёт заказ сам');
  const current = order.assignment;
  if (current?.courierId === courierId && openAssignments.some(status => status === current.status)) return;
  assert(order.status === 'READY', 409, 'ORDER_STATE', 'Назначьте курьера после готовности заказа');
  assert(!current || current.status !== 'PICKED_UP', 409, 'COURIER_STATE', 'Заказ уже передан курьеру');
  const courier = await tx.restaurantTeamMember.findFirst({
    where: { id: courierId, restaurantId, role: 'COURIER', active: true, isAvailable: true, OR: [{ isDemo: true }, { userId: { not: null } }] },
  });
  assert(courier, 409, 'COURIER_UNAVAILABLE', 'Этот курьер сейчас недоступен');
  const busy = await tx.restaurantCourierAssignment.findFirst({
    where: { courierId, orderId: { not: orderId }, status: { in: [...openAssignments] } }, select: { id: true },
  });
  assert(!busy, 409, 'COURIER_BUSY', 'Курьер уже выполняет другое задание');
  const pickupCode = String(randomInt(1000, 10000));
  await tx.restaurantCourierAssignment.upsert({
    where: { orderId },
    update: { courierId, pickupCode, status: 'OFFERED' },
    create: { orderId, courierId, pickupCode },
  });
  await logRestaurantAction(tx, restaurantId, actor, current ? 'COURIER_REASSIGNED' : 'COURIER_ASSIGNED', courier.name, orderId);
}

const courierSteps = {
  accept: { from: 'OFFERED', to: 'ACCEPTED' },
  decline: { from: 'OFFERED', to: 'DECLINED' },
  pickup: { from: 'ACCEPTED', to: 'PICKED_UP' },
  deliver: { from: 'PICKED_UP', to: 'DELIVERED' },
} as const;

export async function restaurantCourierAction(
  tx: RestaurantDb, access: BranchAccess, orderId: string,
  input: { action: RestaurantCourierAction; code?: string; cashCollected?: boolean },
) {
  const assignment = await tx.restaurantCourierAssignment.findFirst({
    where: { orderId, order: { restaurantId: access.branch.id } },
    include: { courier: true, order: { include: { payment: true } } },
  });
  assert(assignment, 404, 'NOT_FOUND', 'Назначение не найдено');
  assert(access.role === 'COURIER' ? assignment.courierId === access.member?.id : assignment.courier.isDemo,
    404, 'NOT_FOUND', 'Назначение не найдено');
  const move = courierSteps[input.action];
  if (assignment.status === move.to) return;
  const validDecline = input.action === 'decline' && assignment.status === 'ACCEPTED';
  assert(assignment.status === move.from || validDecline, 409, 'COURIER_STATE', 'Это действие недоступно на текущем этапе');
  const expected: OrderStatus = input.action === 'deliver' ? 'DELIVERING' : 'READY';
  assert(assignment.order.status === expected, 409, 'ORDER_STATE', 'Статус заказа уже изменился');
  if (input.action === 'pickup') assert(input.code === assignment.pickupCode, 400, 'INVALID_CODE', 'Код выдачи не совпадает');
  const payment = assignment.order.payment;
  if (input.action === 'deliver' && payment?.method === 'CASH' && payment.status === 'AWAITING_PAYMENT') {
    assert(input.cashCollected, 409, 'CASH_REQUIRED', 'Подтвердите получение наличных');
    await tx.payment.update({ where: { orderId }, data: { status: 'PAID' } });
  }
  await tx.restaurantCourierAssignment.update({ where: { orderId }, data: { status: move.to } });
  if (input.action === 'pickup') {
    await tx.order.update({ where: { id: orderId }, data: { status: 'DELIVERING' } });
  }
  if (input.action === 'deliver') {
    await tx.order.update({ where: { id: orderId }, data: { status: 'DELIVERED', deliveredAt: new Date() } });
    if (assignment.order.restaurantDemo) {
      await tx.review.upsert({
        where: { orderId }, update: {},
        create: { orderId, restaurantId: access.branch.id, userId: assignment.order.userId, rating: 5, text: 'Заказ получен, спасибо! · Демо-отзыв' },
      });
    }
  }
  await logRestaurantAction(tx, access.branch.id, assignment.courier.name, 'COURIER_' + move.to, undefined, orderId);
}

export async function restaurantCourierTasks(access: BranchAccess, asCourier?: string): Promise<RestaurantCourierTask[]> {
  const courierId = access.role === 'COURIER' ? access.member?.id : asCourier;
  if (!courierId) return [];
  const courier = await db.restaurantTeamMember.findFirst({
    where: {
      id: courierId, restaurantId: access.branch.id, active: true, role: 'COURIER',
      ...(access.role === 'COURIER' ? {} : { isDemo: true }),
    },
    select: { id: true },
  });
  assert(courier, 404, 'NOT_FOUND', 'Курьер не найден');
  const orders = await db.restaurantCourierAssignment.findMany({
    where: { courierId, status: { in: [...openAssignments] }, order: { restaurantId: access.branch.id } },
    include: { order: { include: { payment: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return orders.map(({ order, status }) => {
    const address = orderSnapshot(order.addressSnapshot);
    const canSeeAddress = status === 'ACCEPTED' || status === 'PICKED_UP';
    return {
      orderId: order.id, number: restaurantNumber(order.id), stage: status, district: address.district, distanceKm: address.distanceKm,
      branchAddress: order.restaurantAddress,
      branchPoint: access.branch.locationConfirmed ? { latitude: access.branch.latitude, longitude: access.branch.longitude } : null,
      address: canSeeAddress ? {
        text: address.text, note: address.note, contact: order.recipientPhone,
        entrance: [address.entrance && 'Подъезд ' + address.entrance, address.floor && 'Этаж ' + address.floor,
          address.apartment && 'Кв. ' + address.apartment].filter(Boolean).join(' · '),
        point: address.latitude !== null && address.longitude !== null ? { latitude: address.latitude, longitude: address.longitude } : null,
      } : null,
      cashDue: canSeeAddress && order.payment?.method === 'CASH' && order.payment.status === 'AWAITING_PAYMENT' ? Number(order.total) : 0,
    };
  });
}
