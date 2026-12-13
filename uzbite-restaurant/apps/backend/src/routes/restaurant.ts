import { createHash } from 'node:crypto';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { db } from '../config/database.js';
import { env } from '../config/env.js';
import { requireRestaurant } from '../middleware/auth.js';
import { rateLimit } from '../middleware/security.js';
import { createRestaurantBranch, demoIntervalMs, runRestaurantDemo } from '../services/restaurant-demo.js';
import { assignRestaurantCourier, restaurantCourierAction, restaurantCourierTasks, updateRestaurantOrder } from '../services/restaurant-orders.js';
import {
  allowRestaurantRole, availableBranchDishes, branchAccess, branchAcceptsOrders, branchSetupSteps, branchesFor, hasBranchAddress,
  inRestaurantTransaction, logRestaurantAction, restaurantBranchData,
  teamDto, type BranchAccess,
} from '../services/restaurant-workspace.js';
import { assert } from '../utils/errors.js';
import { joinRestaurantTeam, restaurantAuthRouter, restaurantInvitation } from './restaurant-auth.js';
import { registerRestaurantContent, verifyMedia } from './restaurant-content.js';
import { addressLookupSchema, locationSchema, pinAddress, reverseAddress } from '../services/reverse-address.js';

const id = z.string().trim().min(1).max(100);
const name = z.string().trim().min(2).max(100);
const reason = z.string().trim().min(3).max(250);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const telegram = z.string().trim().regex(/^(?:@|(?:https:\/\/)?(?:t\.me|telegram\.me)\/)?[a-z0-9_]{1,64}\/?$/i)
  .transform(value => '@' + value.replace(/\/$/, '').replace(/^.*\//, '').replace(/^@/, '')).nullable();
const branchSettings = z.object({
  name, addressText: z.string().trim().min(3).max(240), description: z.string().trim().max(600),
  location: locationSchema.optional(),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{6,30}$/).refine(value => /^\+?[0-9]{6,15}$/.test(value.replace(/[ ()-]/g, ''))).nullable().optional(),
  telegram: telegram.optional(), telegramChannel: telegram.optional(), coverUrl: z.string().trim().max(140).optional(),
  opensAt: time, closesAt: time,
  workingDays: z.array(z.number().int().min(1).max(7)).min(1).max(7).refine(days => new Set(days).size === days.length),
  deliveryRadiusKm: z.number().min(0.5).max(35),
  preparationMinutes: z.number().int().min(5).max(120), minOrder: z.number().int().min(0).max(999_999),
  deliveryFee: z.number().int().min(0).max(999_999),
  acceptCash: z.boolean(), acceptCard: z.boolean(), demoOrdersEnabled: z.boolean(),
  paymentRecipient: z.string().trim().min(2).max(120).nullable(),
  paymentCardNumber: z.string().trim().transform(value => value.replace(/[ -]/g, '')).refine(value => /^\d{16,19}$/.test(value), 'Введите 16–19 цифр номера карты').nullable(),
  paymentQrRef: z.string().regex(/^media:[a-z0-9]{1,100}$/i).nullable(),
}).partial().strict();

export const restaurantRouter = Router();
restaurantRouter.use('/auth', restaurantAuthRouter);
restaurantRouter.use(requireRestaurant);

restaurantRouter.get('/workspace', async (req, res) => {
  const userId = req.user!.id;
  const [user, branches] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, name: true, email: true } }),
    branchesFor(userId),
  ]);
  assert(branches.length && user.email, 401, 'UNAUTHORIZED', 'У аккаунта нет активного филиала');
  res.json({ data: { user, branches } });
});

restaurantRouter.post('/branches', rateLimit('restaurant-branch', 10, 3600), async (req, res) => {
  const userId = req.user!.id;
  const body = z.object({ name, addressText: z.string().trim().min(3).max(240).optional() }).strict().parse(req.body);
  const branch = await inRestaurantTransaction(async tx => {
    const owned = await tx.restaurant.count({ where: { ownerId: userId, workspaceEnabled: true } });
    assert(owned > 0, 403, 'FORBIDDEN', 'Создавать филиалы может владелец ресторана');
    assert(owned < 12, 409, 'BRANCH_LIMIT', 'В одном кабинете доступно до 12 филиалов');
    return createRestaurantBranch(tx, userId, body);
  });
  res.status(201).json({ data: { id: branch.id } });
});

restaurantRouter.post('/join', rateLimit('restaurant-join', 20, 900), async (req, res) => {
  const { inviteCode } = z.object({ inviteCode: z.string().trim().regex(/^[A-Za-z0-9_-]{12,32}$/) }).strict().parse(req.body);
  const user = await db.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { id: true, name: true } });
  const branchId = await inRestaurantTransaction(tx => joinRestaurantTeam(tx, user.id, inviteCode, user.name));
  res.json({ data: { id: branchId } });
});

const branches = Router({ mergeParams: true });
restaurantRouter.use('/branches/:branchId', branches);
const current = (res: Response) => res.locals.restaurantAccess as BranchAccess;
branches.use(async (req, res, next) => {
  res.locals.restaurantAccess = await branchAccess(req.user!.id, id.parse(req.params.branchId));
  next();
});

branches.get('/', async (_req, res) => res.json({ data: await restaurantBranchData(current(res)) }));

branches.post('/address/resolve', rateLimit('branch-address-lookup', 30, 300), async (req, res) => {
  allowRestaurantRole(current(res), 'OWNER', 'MANAGER');
  const point = addressLookupSchema.parse(req.body);
  const addressText = await reverseAddress(point, env.YANDEX_GEOCODER_API_KEY);
  res.set('Cache-Control', 'no-store').json({ data: { addressText } });
});

branches.patch('/settings', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER', 'MANAGER');
  const { location, paymentCardNumber, paymentQrRef, minOrder: _previousMinimum, ...input } = branchSettings.parse(req.body);
  if (location && !input.addressText) input.addressText = await pinAddress(location, env.YANDEX_GEOCODER_API_KEY);
  await inRestaurantTransaction(async tx => {
    if (input.coverUrl !== undefined) await verifyMedia(tx, access.branch.id, input.coverUrl, 'IMAGE');
    if (paymentQrRef) await verifyMedia(tx, access.branch.id, paymentQrRef, 'IMAGE');
    const current = await tx.restaurant.findUniqueOrThrow({ where: { id: access.branch.id } });
    const addressText = input.addressText ?? current.addressText;
    if (location) assert(hasBranchAddress(addressText), 400, 'ADDRESS_REQUIRED', 'Подтвердите точку на карте');
    assert((input.acceptCash ?? current.acceptCash) || (input.acceptCard ?? current.acceptCard), 400, 'PAYMENT_REQUIRED', 'Включите хотя бы один способ оплаты');
    const locationConfirmed = Boolean(location) || (current.locationConfirmed && current.addressText === addressText);
    const profile = await tx.restaurant.update({ where: { id: access.branch.id }, data: {
      ...input, ...location, locationConfirmed, minOrder: 0,
      ...(paymentCardNumber === undefined ? {} : { paymentDetails: paymentCardNumber }),
      ...(paymentQrRef === undefined ? {} : { paymentQrUrl: paymentQrRef }),
    } });
    if (profile.onboardingCompleted && branchSetupSteps(profile, true).length) {
      await tx.restaurant.update({
        where: { id: profile.id }, data: { onboardingCompleted: false, acceptingOrders: false, isOpen: false, pauseUntil: null },
      });
      await logRestaurantAction(tx, profile.id, access.actor, 'ORDERS_PAUSED', 'Для публикации нужно завершить настройки филиала');
    }
    await logRestaurantAction(tx, access.branch.id, access.actor, 'SETTINGS_UPDATED');
  });
  res.json({ data: true });
});

branches.get('/orders/:orderId/receipt', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
  const order = await db.order.findFirst({
    where: { id: id.parse(req.params.orderId), restaurantId: access.branch.id },
    select: { payment: { select: { receipt: { select: { receiptContent: true, mimeType: true } } } } },
  });
  const receipt = order?.payment?.receipt;
  assert(receipt?.receiptContent, 404, 'NOT_FOUND', 'Чек не найден');
  res.set('Cache-Control', 'private, no-store').json({
    data: { src: 'data:' + receipt.mimeType + ';base64,' + Buffer.from(receipt.receiptContent).toString('base64') },
  });
});

branches.patch('/kitchen', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
  const { preparationMinutes } = z.object({ preparationMinutes: z.number().int().min(5).max(120) }).strict().parse(req.body);
  await inRestaurantTransaction(async tx => {
    await tx.restaurant.update({ where: { id: access.branch.id }, data: { preparationMinutes } });
    await logRestaurantAction(tx, access.branch.id, access.actor, 'KITCHEN_TIME_UPDATED', preparationMinutes + ' мин');
  });
  res.json({ data: true });
});

branches.post('/availability', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
  const input = z.object({ accepting: z.boolean(), minutes: z.number().int().min(5).max(1440).optional() }).strict().parse(req.body);
  await inRestaurantTransaction(async tx => {
    const branch = await tx.restaurant.findUniqueOrThrow({ where: { id: access.branch.id } });
    if (input.accepting) {
      if (!branch.onboardingCompleted) allowRestaurantRole(access, 'OWNER', 'MANAGER');
      const hasMenu = Boolean(await tx.dish.findFirst({ where: availableBranchDishes(branch.id), select: { id: true } }));
      const steps = branchSetupSteps(branch, hasMenu);
      assert(!steps.length, 409, 'BRANCH_SETUP_REQUIRED', 'Заполните адрес с точкой, контакт поддержки и параметры оплаты. В меню должно быть доступное блюдо.');
    }
    const published = branch.onboardingCompleted || input.accepting;
    const pause = published && !input.accepting && input.minutes ? new Date(Date.now() + input.minutes * 60_000) : null;
    await tx.restaurant.update({
      where: { id: branch.id },
      data: { onboardingCompleted: published, acceptingOrders: input.accepting || Boolean(pause), pauseUntil: pause, isOpen: published },
    });
    if (!branch.onboardingCompleted && published) await logRestaurantAction(tx, branch.id, access.actor, 'BRANCH_PUBLISHED');
    await logRestaurantAction(tx, access.branch.id, access.actor, input.accepting ? 'ORDERS_RESUMED' : 'ORDERS_PAUSED', pause ? input.minutes + ' мин' : undefined);
  });
  res.json({ data: true });
});

branches.post('/orders', rateLimit('restaurant-counter-orders', 120, 300), async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
  const input = z.object({
    requestId: z.uuid(), pickup: z.boolean(), phone: z.string().regex(/^\+998\d{9}$/),
    location: locationSchema.optional(), note: z.string().trim().max(500),
    items: z.array(z.object({ dishId: id, quantity: z.number().int().min(1).max(99) })).min(1).max(100),
    expectedTotal: z.number().int().positive(),
  }).strict().parse(req.body);
  assert(input.pickup || input.location, 400, 'ADDRESS_REQUIRED', 'Укажите адрес доставки');
  const destination = !input.pickup && input.location ? input.location : null;
  const addressText = destination ? await pinAddress(destination, env.YANDEX_GEOCODER_API_KEY) : 'Самовывоз';
  const restaurantId = access.branch.id;
  const result = await inRestaurantTransaction(async tx => {
    const reference = 'counter:' + restaurantId + ':' + input.requestId;
    const existing = await tx.order.findUnique({ where: { demoReference: reference }, select: { id: true } });
    if (existing) return existing;
    const branch = await tx.restaurant.findUniqueOrThrow({ where: { id: restaurantId } });
    assert(branchAcceptsOrders(branch) && branch.acceptCash, 409, 'BRANCH_PAUSED', 'Для кассового заказа откройте смену и включите оплату наличными');
    const available = await tx.dish.findMany({ where: { ...availableBranchDishes(restaurantId), id: { in: input.items.map(i => i.dishId) } } });
    assert(available.length === input.items.length, 409, 'UNAVAILABLE', 'Проверьте наличие блюд');
    const items = input.items.map(line => {
      const dish = available.find(row => row.id === line.dishId)!;
      return { dishId: dish.id, dishName: dish.name, quantity: line.quantity, imageUrl: dish.imageUrl,
        unitPrice: input.pickup ? dish.price : dish.price.add(branch.deliveryFee) };
    });
    const total = items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0);
    assert(input.expectedTotal === total, 409, 'PRICE_CHANGED', 'Цена изменилась. Проверьте сумму заказа.');
    // A phone order must never claim a registered buyer's account.
    const username = 'counter_' + createHash('sha256').update(restaurantId + ':' + input.phone).digest('hex').slice(0, 32);
    const guest = await tx.user.upsert({ where: { username }, update: {},
      create: { username, name: 'Гость • ' + input.phone.slice(-4), passwordHash: 'disabled' }, select: { id: true, name: true } });
    const open = await tx.order.findFirst({ where: {
      userId: guest.id, status: { notIn: ['CANCELLED', 'DELIVERED'] },
    }, select: { id: true } });
    assert(!open, 409, 'ACTIVE_ORDER', 'У этого гостя уже есть активный заказ в филиале.');
    const order = await tx.order.create({ data: {
      restaurantId, userId: guest.id, restaurantName: branch.name, restaurantAddress: branch.addressText,
      recipientName: guest.name, recipientPhone: input.phone, demoReference: reference,
      addressSnapshot: { text: addressText, ...destination, pickup: input.pickup, note: input.note,
        deliveryIncluded: !input.pickup && branch.deliveryFee.gt(0) },
      subtotal: total, deliveryFee: 0, total, items: { create: items },
      payment: { create: { method: 'CASH', status: 'AWAITING_PAYMENT' } },
    }, select: { id: true } });
    await logRestaurantAction(tx, restaurantId, access.actor, 'ORDER_CREATED', input.pickup ? 'Самовывоз' : 'Доставка', order.id);
    return order;
  });
  res.status(201).json({ data: result });
});

branches.post('/demo-orders', rateLimit('restaurant-demo-order', 120, 300), async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
  const input = z.object({
    automatic: z.boolean().optional(), payment: z.enum(['CASH', 'CARD']).optional(),
    requestId: z.uuid().optional(), publicationId: id.optional(), distanceKm: z.number().min(0.1).max(50).optional(),
  }).strict().refine(value => value.automatic ? !value.payment && !value.requestId && !value.publicationId && !value.distanceKm : Boolean(value.requestId), 'Проверьте режим демо-заказа').parse(req.body);
  const result = await inRestaurantTransaction(tx => runRestaurantDemo(tx, access.branch.id, input));
  res.status(result.created ? 201 : 200).json({ data: result });
});

branches.patch('/demo', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
  const { enabled } = z.object({ enabled: z.boolean() }).strict().parse(req.body);
  await db.restaurant.update({
    where: { id: access.branch.id },
    data: { demoOrdersEnabled: enabled, ...(enabled ? { nextDemoOrderAt: new Date(Date.now() + demoIntervalMs) } : {}) },
  });
  res.json({ data: true });
});

branches.post('/orders/:orderId/actions', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
  const input = z.object({
    action: z.enum(['collect', 'accept', 'prepare', 'ready', 'cancel', 'confirm-payment', 'reject-payment', 'refund']),
    minutes: z.number().int().min(5).max(120).optional(), reason: reason.optional(),
  }).strict().parse(req.body);
  if (input.action === 'refund') allowRestaurantRole(access, 'OWNER', 'MANAGER');
  await inRestaurantTransaction(tx => updateRestaurantOrder(tx, access.branch.id, id.parse(req.params.orderId), access.actor, input));
  res.json({ data: true });
});

branches.put('/orders/:orderId/assignment', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
  const { courierId } = z.object({ courierId: id }).strict().parse(req.body);
  await inRestaurantTransaction(tx => assignRestaurantCourier(tx, access.branch.id, id.parse(req.params.orderId), courierId, access.actor));
  res.json({ data: true });
});

branches.post('/orders/:orderId/tickets', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
  const orderId = id.parse(req.params.orderId);
  const { text } = z.object({ text: z.string().trim().min(4).max(1000) }).strict().parse(req.body);
  await inRestaurantTransaction(async tx => {
    assert(await tx.order.findFirst({ where: { id: orderId, restaurantId: access.branch.id }, select: { id: true } }), 404, 'NOT_FOUND', 'Заказ не найден');
    assert(await tx.restaurantSupportTicket.count({ where: { orderId } }) < 15, 409, 'SUPPORT_LIMIT', 'Для заказа уже открыто максимальное количество обращений');
    await tx.restaurantSupportTicket.create({ data: { orderId, text } });
    await logRestaurantAction(tx, access.branch.id, access.actor, 'SUPPORT_CREATED', undefined, orderId);
  });
  res.status(201).json({ data: true });
});

branches.patch('/orders/:orderId/tickets/:ticketId', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
  const orderId = id.parse(req.params.orderId);
  const ticketId = id.parse(req.params.ticketId);
  await inRestaurantTransaction(async tx => {
    const ticket = await tx.restaurantSupportTicket.findFirst({ where: { id: ticketId, orderId, order: { restaurantId: access.branch.id } } });
    assert(ticket, 404, 'NOT_FOUND', 'Обращение не найдено');
    if (ticket.resolvedAt) return;
    await tx.restaurantSupportTicket.update({ where: { id: ticketId }, data: { resolvedAt: new Date() } });
    await logRestaurantAction(tx, access.branch.id, access.actor, 'SUPPORT_RESOLVED', undefined, orderId);
  });
  res.json({ data: true });
});

branches.get('/courier', async (req, res) => {
  const access = current(res);
  const { as } = z.object({ as: id.optional() }).strict().parse(req.query);
  res.json({ data: { assignments: await restaurantCourierTasks(access, as), available: access.member?.isAvailable ?? true } });
});

branches.patch('/courier/availability', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'COURIER');
  const { available } = z.object({ available: z.boolean() }).strict().parse(req.body);
  await db.restaurantTeamMember.update({ where: { id: access.member!.id }, data: { isAvailable: available } });
  res.json({ data: true });
});

branches.post('/courier/:orderId/actions', rateLimit('restaurant-courier', 120, 300), async (req, res) => {
  const input = z.object({
    action: z.enum(['accept', 'decline', 'pickup', 'deliver']), code: z.string().regex(/^\d{4}$/).optional(), cashCollected: z.boolean().optional(),
  }).strict().parse(req.body);
  await inRestaurantTransaction(tx => restaurantCourierAction(tx, current(res), id.parse(req.params.orderId), input));
  res.json({ data: true });
});

branches.post('/team', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER');
  const input = z.object({ name, role: z.enum(['MANAGER', 'OPERATOR', 'COURIER']), demo: z.boolean().optional() })
    .strict().refine(value => !value.demo || value.role === 'COURIER', 'Демо-режим доступен для курьеров').parse(req.body);
  const invitation = input.demo ? null : restaurantInvitation();
  const member = await inRestaurantTransaction(async tx => {
    assert(await tx.restaurantTeamMember.count({ where: { restaurantId: access.branch.id, active: true } }) < 50, 409, 'TEAM_LIMIT', 'В команде доступно до 50 активных сотрудников');
    const created = await tx.restaurantTeamMember.create({ data: {
      restaurantId: access.branch.id, name: input.name, role: input.role, isDemo: Boolean(input.demo),
      isAvailable: Boolean(input.demo), invitationHash: invitation?.invitationHash, invitationExpiry: invitation?.invitationExpiry,
    } });
    await logRestaurantAction(tx, access.branch.id, access.actor, 'TEAM_INVITED', input.name);
    return created;
  });
  res.status(201).json({ data: { person: teamDto(member), inviteCode: invitation?.plain ?? null } });
});

branches.post('/team/:memberId/invite', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER');
  const invitation = restaurantInvitation();
  const ret = await db.restaurantTeamMember.updateMany({
    where: { id: id.parse(req.params.memberId), restaurantId: access.branch.id, userId: null, active: true, isDemo: false },
    data: { invitationHash: invitation.invitationHash, invitationExpiry: invitation.invitationExpiry },
  });
  assert(ret.count === 1, 404, 'NOT_FOUND', 'Приглашение для этого сотрудника недоступно');
  res.json({ data: { inviteCode: invitation.plain } });
});

branches.patch('/team/:memberId', async (req, res) => {
  const access = current(res);
  allowRestaurantRole(access, 'OWNER');
  const memberId = id.parse(req.params.memberId);
  const input = z.object({ active: z.boolean().optional(), available: z.boolean().optional() }).strict().parse(req.body);
  await inRestaurantTransaction(async tx => {
    const member = await tx.restaurantTeamMember.findFirst({ where: { id: memberId, restaurantId: access.branch.id } });
    assert(member, 404, 'NOT_FOUND', 'Сотрудник не найден');
    if (input.active === false) {
      assert(!await tx.restaurantCourierAssignment.findFirst({ where: { courierId: memberId, status: { in: ['OFFERED', 'ACCEPTED', 'PICKED_UP'] } } }),
        409, 'COURIER_BUSY', 'Сначала завершите заказ или переназначьте курьера');
    }
    const isAvailable = member.role === 'COURIER' && (member.isDemo || member.userId) ? input.available : undefined;
    await tx.restaurantTeamMember.update({ where: { id: memberId }, data: {
      active: input.active, isAvailable, ...(input.active === false ? { invitationHash: null, invitationExpiry: null } : {}),
    } });
    await logRestaurantAction(tx, access.branch.id, access.actor, 'TEAM_UPDATED', member.name);
  });
  res.json({ data: true });
});

registerRestaurantContent(branches, current);
