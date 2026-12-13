import { Prisma, type Restaurant } from '@prisma/client';
import type {
  RestaurantActivityItem, RestaurantBranch, RestaurantBranchData, RestaurantBranchOption,
  RestaurantGuestSummary, RestaurantMenuDish, RestaurantRole, RestaurantSetupStep, RestaurantTeamPerson, RestaurantWorkOrder,
} from '@uzbite/shared';
import { db } from '../config/database.js';
import { env } from '../config/env.js';
import { assert } from '../utils/errors.js';
import { publicationMetrics } from './publication-metrics.js';

export type RestaurantDb = Prisma.TransactionClient;
export const restaurantOrderInclude = {
  items: true,
  payment: { include: { receipt: { select: { key: true } } } },
  assignment: { include: { courier: true } },
  tickets: { orderBy: { createdAt: 'desc' }, take: 15 },
  activities: { orderBy: { createdAt: 'desc' }, take: 20 },
} satisfies Prisma.OrderInclude;

export async function inRestaurantTransaction<T>(operation: (tx: RestaurantDb) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await db.$transaction(operation, { isolationLevel: 'Serializable', timeout: 15_000 });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034' || attempt >= 2) throw error;
    }
  }
}

export function branchVisibility(userId: string): Prisma.RestaurantWhereInput {
  return { workspaceEnabled: true, OR: [{ ownerId: userId }, { team: { some: { userId, active: true } } }] };
}

function roleOf(row: { ownerId: string | null; team: Array<{ role: Exclude<RestaurantRole, 'OWNER'> }> }, userId: string): RestaurantRole {
  return row.ownerId === userId ? 'OWNER' : row.team[0]!.role;
}

export async function branchesFor(userId: string): Promise<RestaurantBranchOption[]> {
  const rows = await db.restaurant.findMany({
    where: branchVisibility(userId),
    select: { id: true, name: true, addressText: true, onboardingCompleted: true, ownerId: true, isOpen: true, acceptingOrders: true,
      opensAt: true, closesAt: true, workingDays: true, pauseUntil: true, team: { where: { userId, active: true }, select: { role: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map(row => ({ id: row.id, name: row.name, addressText: row.addressText, published: row.onboardingCompleted,
    role: roleOf(row, userId), acceptingOrders: branchAcceptsOrders(row) }));
}

export async function branchAccess(userId: string, branchId: string) {
  const branch = await db.restaurant.findFirst({
    where: { id: branchId, ...branchVisibility(userId) },
    include: {
      owner: { select: { name: true } },
      team: { where: { userId, active: true }, select: { id: true, name: true, role: true, isAvailable: true } },
    },
  });
  assert(branch, 404, 'NOT_FOUND', 'Филиал не найден');
  const role = roleOf(branch, userId);
  return { branch, role, member: branch.team[0], actor: role === 'OWNER' ? branch.owner?.name ?? 'Владелец' : branch.team[0]!.name };
}

export type BranchAccess = Awaited<ReturnType<typeof branchAccess>>;

export function allowRestaurantRole(access: BranchAccess, ...roles: RestaurantRole[]) {
  assert(roles.includes(access.role), 403, 'FORBIDDEN', 'У вашей роли нет доступа к этому действию');
}

export async function logRestaurantAction(dbClient: RestaurantDb, restaurantId: string, actor: string, action: string, detail?: string, orderId?: string) {
  await dbClient.restaurantActivity.create({ data: { restaurantId, actor, action, detail, orderId } });
}

type Schedule = { opensAt: string; closesAt: string; workingDays: number[] };
export function isBranchOnSchedule(branch: Schedule, now = new Date()) {
  const local = new Date(now.getTime() + 5 * 3600_000);
  const day = local.getUTCDay() || 7;
  const yesterday = day === 1 ? 7 : day - 1;
  const time = local.toISOString().slice(11, 16);
  const isToday = branch.workingDays.includes(day);
  if (branch.opensAt === branch.closesAt) return isToday;
  if (branch.opensAt < branch.closesAt) return isToday && time >= branch.opensAt && time < branch.closesAt;
  return isToday && time >= branch.opensAt || branch.workingDays.includes(yesterday) && time < branch.closesAt;
}

export function branchAcceptsOrders(branch: Schedule & { onboardingCompleted: boolean; isOpen: boolean; acceptingOrders: boolean; pauseUntil: Date | null }, now = new Date()) {
  return branch.onboardingCompleted && branch.isOpen && branch.acceptingOrders && (!branch.pauseUntil || branch.pauseUntil <= now) && isBranchOnSchedule(branch, now);
}

export function hasBranchAddress(value: string) {
  const address = value.trim().toLowerCase();
  return address.length >= 5 && !/^(ташкент|toshkent|tashkent)[\s.,]*$/i.test(address);
}

export function branchSetupSteps(branch: Pick<Restaurant, 'addressText' | 'locationConfirmed' | 'phone' | 'telegram' | 'workingDays' | 'acceptCash' | 'acceptCard' | 'paymentDetails' | 'paymentQrUrl'>, hasMenu: boolean): RestaurantSetupStep[] {
  const steps: RestaurantSetupStep[] = [];
  if (!branch.locationConfirmed || !hasBranchAddress(branch.addressText)) steps.push('location');
  if (!branch.phone?.trim() && !branch.telegram?.trim()) steps.push('contact');
  const card = branch.acceptCard && Boolean(branch.paymentDetails || branch.paymentQrUrl
    || env.UZBITE_SHARED_WORKSPACE === 'false' && env.NODE_ENV !== 'production');
  if (!branch.workingDays.length || (!branch.acceptCash && !card)) steps.push('payment');
  if (!hasMenu) steps.push('menu');
  return steps;
}

export function availableBranchDishes(restaurantId: string, now = new Date()): Prisma.DishWhereInput {
  return { restaurantId, isArchived: false, OR: [{ isAvailable: true }, { stopUntil: { lte: now } }] };
}

type DishView = {
  id: string; categoryId: string; name: string; description: string; price: Prisma.Decimal; imageUrl: string;
  caloriesKcal: number | null; proteinGrams: Prisma.Decimal | null; fatGrams: Prisma.Decimal | null; carbsGrams: Prisma.Decimal | null;
  weightGrams: number | null; isAvailable: boolean; stopUntil: Date | null; stopReason: string | null;
};
export function menuDishDto(dish: DishView, now = new Date()): RestaurantMenuDish {
  const { price, stopUntil, stopReason, isAvailable, ...fields } = dish;
  const available = isAvailable || Boolean(stopUntil && stopUntil <= now);
  return { ...fields, price: Number(price), proteinGrams: dish.proteinGrams?.toNumber() ?? null,
    fatGrams: dish.fatGrams?.toNumber() ?? null, carbsGrams: dish.carbsGrams?.toNumber() ?? null,
    isAvailable: available, stopUntil: available ? null : stopUntil?.toISOString() ?? null, stopReason: available ? null : stopReason };
}

export function restaurantNumber(id: string) {
  return 'UB-' + id.slice(-5).toUpperCase();
}

export function activityDto(item: { id: string; actor: string; action: string; detail: string | null; createdAt: Date }): RestaurantActivityItem {
  return { id: item.id, actor: item.actor, action: item.action, detail: item.detail, createdAt: item.createdAt.toISOString() };
}

export function orderSnapshot(snapshot: Prisma.JsonValue) {
  const data = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : {};
  const field = (key: string) => typeof data[key] === 'string' ? data[key] as string : '';
  return {
    district: field('district') || 'Ташкент', text: field('text') || field('addressText'), entrance: field('entrance'),
    floor: field('floor'), apartment: field('apartment'), note: field('note') || field('comment'),
    latitude: typeof data.latitude === 'number' ? data.latitude : null,
    longitude: typeof data.longitude === 'number' ? data.longitude : null,
    pickup: data.pickup === true, deliveryIncluded: data.deliveryIncluded === true,
    distanceKm: typeof data.distanceKm === 'number' ? data.distanceKm : null,
  };
}

export function restaurantOrderDto(order: Prisma.OrderGetPayload<{ include: typeof restaurantOrderInclude }>): RestaurantWorkOrder {
  const address = orderSnapshot(order.addressSnapshot);
  const assignment = order.assignment;
  return {
    id: order.id, number: restaurantNumber(order.id), status: order.status, recipient: order.recipientName, ...(order.restaurantDemo ? {} : { recipientPhone: order.recipientPhone }), guestId: order.userId,
    addressText: address.text, addressDetails: [
      address.entrance && (/^подъезд/i.test(address.entrance) ? address.entrance : 'Подъезд ' + address.entrance),
      address.floor && 'Этаж ' + address.floor, address.apartment && 'Кв. ' + address.apartment,
    ].filter(Boolean).join(' · '),
    latitude: address.latitude, longitude: address.longitude, deliveryIncluded: address.deliveryIncluded,
    district: address.district, distanceKm: address.distanceKm, note: address.note, subtotal: Number(order.subtotal), deliveryFee: Number(order.deliveryFee),
    total: Number(order.total), createdAt: order.createdAt.toISOString(), acceptedAt: order.acceptedAt?.toISOString() ?? null,
    readyAt: order.readyAt?.toISOString() ?? null, deliveredAt: order.deliveredAt?.toISOString() ?? null,
    preparationMinutes: order.preparationMinutes, cancellationReason: order.cancellationReason, publicationId: order.publicationId,
    pickup: address.pickup,
    items: order.items.map(item => ({ imageUrl: item.imageUrl, name: item.dishName, price: Number(item.unitPrice), quantity: item.quantity })),
    payment: order.payment ? { method: order.payment.method, status: order.payment.status, reason: order.payment.rejectionReason,
      hasReceipt: Boolean(order.payment.receipt?.key.startsWith('managed-receipts/')) } : null,
    assignment: assignment ? {
      id: assignment.id, courierId: assignment.courierId, courierName: assignment.courier.name, stage: assignment.status,
      isDemo: assignment.courier.isDemo, pickupCode: ['OFFERED', 'ACCEPTED'].includes(assignment.status) ? assignment.pickupCode : null,
    } : null,
    tickets: order.tickets.map(ticket => ({
      id: ticket.id, text: ticket.text, resolvedAt: ticket.resolvedAt?.toISOString() ?? null, createdAt: ticket.createdAt.toISOString(),
    })),
    activity: order.activities.map(activityDto),
  };
}

type TeamView = { id: string; name: string; role: Exclude<RestaurantRole, 'OWNER'>; active: boolean; isAvailable: boolean; isDemo: boolean; userId: string | null; invitationExpiry: Date | null };
export function teamDto(member: TeamView): RestaurantTeamPerson {
  return {
    id: member.id, name: member.name, role: member.role, active: member.active,
    available: member.isAvailable, isDemo: member.isDemo, accountLinked: Boolean(member.userId),
    invitePending: Boolean(member.invitationExpiry && member.invitationExpiry > new Date()),
  };
}

function restaurantBranchDto(access: BranchAccess, hasMenu: boolean): RestaurantBranch {
  const { branch, role } = access;
  const canEditPayment = role === 'OWNER' || role === 'MANAGER';
  const cardDigits = branch.paymentDetails?.replace(/\D/g, '') ?? '';
  return {
    id: branch.id, name: branch.name, addressText: branch.addressText, role, description: branch.description,
    coverUrl: branch.coverUrl, latitude: branch.latitude, longitude: branch.longitude, phone: branch.phone,
    published: branch.onboardingCompleted, locationConfirmed: branch.locationConfirmed, setupSteps: branchSetupSteps(branch, hasMenu),
    telegram: branch.telegram, telegramChannel: branch.telegramChannel,
    opensAt: branch.opensAt, closesAt: branch.closesAt, workingDays: branch.workingDays,
    acceptingOrders: branchAcceptsOrders(branch), scheduledOpen: isBranchOnSchedule(branch),
    manuallyPaused: !branch.isOpen || !branch.acceptingOrders || Boolean(branch.pauseUntil && branch.pauseUntil > new Date()),
    pauseUntil: branch.pauseUntil && branch.pauseUntil > new Date() ? branch.pauseUntil.toISOString() : null,
    preparationMinutes: branch.preparationMinutes, minOrder: Number(branch.minOrder), deliveryFee: Number(branch.deliveryFee),
    deliveryRadiusKm: branch.deliveryRadiusKm, acceptCash: branch.acceptCash, acceptCard: branch.acceptCard,
    paymentRecipient: canEditPayment ? branch.paymentRecipient : null,
    paymentCardLast4: canEditPayment && cardDigits.length >= 4 ? cardDigits.slice(-4) : null,
    paymentQrRef: canEditPayment ? branch.paymentQrUrl : null,
    demoOrdersEnabled: branch.demoOrdersEnabled, nextDemoOrderAt: branch.nextDemoOrderAt?.toISOString() ?? null,
  };
}

function summarizeGuests(orders: Array<{ userId: string; recipientName: string; subtotal: Prisma.Decimal; deliveredAt: Date | null; createdAt: Date; payment: { status: string } | null }>) {
  const guests = new Map<string, RestaurantGuestSummary>();
  for (const order of orders) {
    const lastOrderAt = (order.deliveredAt ?? order.createdAt).toISOString();
    const guest = guests.get(order.userId) ?? { id: order.userId, name: order.recipientName, completedOrders: 0, totalSpent: 0, lastOrderAt };
    guest.completedOrders += 1;
    if (order.payment?.status === 'PAID') guest.totalSpent += Number(order.subtotal);
    if (lastOrderAt > guest.lastOrderAt) guest.lastOrderAt = lastOrderAt;
    guests.set(guest.id, guest);
  }
  return [...guests.values()].sort((first, second) => second.lastOrderAt.localeCompare(first.lastOrderAt));
}

export async function restaurantBranchData(access: BranchAccess): Promise<RestaurantBranchData> {
  if (access.role === 'COURIER') return {
    branch: restaurantBranchDto(access, true), categories: [], dishes: [], orders: [], team: [], publications: [], reviews: [], guests: [], activity: [],
  };
  const where = { restaurantId: access.branch.id };
  const canManage = access.role !== 'OPERATOR';
  const [categories, dishes, active, history, team, publications, reviews, delivered, activity, metrics] = await Promise.all([
    db.restaurantCategory.findMany({ where, select: { id: true, name: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    db.dish.findMany({ where: { ...where, isArchived: false }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    db.order.findMany({ where: { ...where, status: { notIn: ['DELIVERED', 'CANCELLED'] } }, orderBy: { createdAt: 'desc' }, take: 100, include: restaurantOrderInclude }),
    db.order.findMany({ where: { ...where, status: { in: ['DELIVERED', 'CANCELLED'] } }, orderBy: { createdAt: 'desc' }, take: 40, include: restaurantOrderInclude }),
    db.restaurantTeamMember.findMany({ where: canManage ? where : { ...where, role: 'COURIER', active: true }, orderBy: { createdAt: 'asc' } }),
    canManage ? db.restaurantPublication.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100, include: { _count: { select: { orders: true } } } }) : [],
    canManage ? db.review.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50, include: { user: { select: { name: true } } } }) : [],
    canManage ? db.order.findMany({ where: { ...where, status: 'DELIVERED' }, select: { userId: true, recipientName: true, subtotal: true, deliveredAt: true, createdAt: true, payment: { select: { status: true } } }, orderBy: { createdAt: 'desc' }, take: 1000 }) : [],
    canManage ? db.restaurantActivity.findMany({ where, orderBy: { createdAt: 'desc' }, take: 40 }) : [],
    canManage ? publicationMetrics(where.restaurantId) : new Map(),
  ]);
  const menu = dishes.map(dish => menuDishDto(dish));
  const branch = restaurantBranchDto(access, menu.some(dish => dish.isAvailable));
  return {
    branch, categories, dishes: menu, orders: [...active, ...history].map(restaurantOrderDto), team: team.map(teamDto),
    publications: publications.map(post => ({
      id: post.id, title: post.title, caption: post.caption, mediaRef: post.mediaRef, mediaType: post.mediaType,
      dishId: post.dishId, publishedAt: post.publishedAt?.toISOString() ?? null, createdAt: post.createdAt.toISOString(),
      views: metrics.get(post.id)?.views ?? post.demoViews,
      likes: metrics.get(post.id)?.likes ?? 0, comments: metrics.get(post.id)?.comments ?? 0,
      orders: post._count.orders,
    })),
    reviews: reviews.map(review => ({
      id: review.id, customerId: review.userId, customer: review.user.name, rating: review.rating, text: review.text, reply: review.reply,
      createdAt: review.createdAt.toISOString(), orderNumber: restaurantNumber(review.orderId),
    })),
    guests: summarizeGuests(delivered), activity: activity.map(activityDto),
  };
}
