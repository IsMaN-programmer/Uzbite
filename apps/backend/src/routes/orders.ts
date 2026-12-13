import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db } from '../config/database.js';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/security.js';
import { assert } from '../utils/errors.js';
import { jsonValue } from '../utils/serialize.js';
import { activeStatuses, cartSchema, orderDto, orderInclude, orderRequiringReview, quoteCart } from '../services/orders.js';
import { ioEvent } from '../services/realtime.js';
import { commentSchema, phoneSchema } from '../utils/validators.js';
import { paginationSchema, pageMetadata } from '../utils/pagination.js';
import { notificationDto } from '../services/notifications.js';
import { deliveryEstimateFor } from '../services/delivery.js';
import { restaurantMediaUrl } from '../services/catalog.js';

export const orderRouter = Router();
orderRouter.use(requireAuth);
const orderListQuerySchema = paginationSchema.extend({ scope: z.enum(['all', 'active', 'history']).default('all') });
orderRouter.get('/', async (req, res) => {
  const { page, pageSize, scope } = orderListQuerySchema.parse(req.query);
  const where: Prisma.OrderWhereInput = { userId: req.user!.id, ...(scope === 'active' ? { status: { in: activeStatuses } } : scope === 'history' ? { status: { notIn: activeStatuses } } : {}) };
  const [orders, total] = await Promise.all([
    db.order.findMany({ where, include: orderInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
    db.order.count({ where }),
  ]);
  const requiredReview = scope === 'active' && total === 0 ? await orderRequiringReview(req.user!.id) : null;
  res.json({ data: orders.map(orderDto), pagination: pageMetadata(page, pageSize, total), ...(scope === 'active' && { requiredReview: requiredReview ? orderDto(requiredReview) : null }) });
});
orderRouter.post('/quote', async (req, res) => {
  const { branch: _branch, ...quote } = await quoteCart(cartSchema.parse(req.body));
  res.set('Cache-Control', 'private, no-store').json({ data: jsonValue({ ...quote, items: quote.items.map(item => ({ ...item, imageUrl: restaurantMediaUrl(item.imageUrl) })) }) });
});
orderRouter.get('/transfer-qr/:restaurantId', async (req, res) => {
  const restaurantId = z.string().min(1).max(100).parse(req.params.restaurantId);
  const branch = await db.restaurant.findFirst({
    where: { id: restaurantId, workspaceEnabled: true, onboardingCompleted: true, acceptCard: true },
    select: { paymentQrUrl: true },
  });
  const ref = /^media:([a-z0-9]+)$/i.exec(branch?.paymentQrUrl ?? '');
  const media = ref ? await db.restaurantMedia.findFirst({ where: { id: ref[1], restaurantId, mimeType: { startsWith: 'image/' } },
    select: { mimeType: true, content: true } }) : null;
  assert(media, 404, 'NOT_FOUND', 'QR-код не найден');
  res.set('Cache-Control', 'private, no-store').type(media.mimeType).send(Buffer.from(media.content));
});
orderRouter.get('/:id', async (req, res) => {
  const order = await db.order.findFirst({ where: { id: req.params.id as string, userId: req.user!.id }, include: orderInclude });
  assert(order, 404, 'NOT_FOUND', 'Заказ не найден');
  res.json({ data: orderDto(order) });
});
const createOrderSchema = z.object({
  items: cartSchema.shape.items,
  addressId: z.string().min(1).max(100), recipientName: z.string().trim().min(2).max(80),
  recipientPhone: phoneSchema,
  comment: commentSchema.optional(),
  paymentMethod: z.enum(['CASH', 'CARD']), receiptId: z.string().max(100).optional(),
  expectedTotal: z.number().min(0).max(1_000_000_000_000).optional(),
  publicationId: z.string().min(1).max(100).optional(),
}).strict();
orderRouter.post('/', rateLimit('orders', 20, 900), async (req, res) => {
  const input = createOrderSchema.parse(req.body);
  cartSchema.parse({ items: input.items });
  const userId = req.user!.id;
  const result = await db.$transaction(async tx => {
    assert(!await tx.order.findFirst({ where: { userId, status: { in: activeStatuses } }, select: { id: true } }), 409, 'ACTIVE_ORDER_EXISTS', 'У вас уже есть активный заказ. Дождитесь его завершения');
    assert(!await orderRequiringReview(userId, tx), 409, 'ORDER_REVIEW_REQUIRED', 'Поставьте оценку доставленному заказу, чтобы оформить следующий');
    const quote = await quoteCart({ items: input.items }, tx);
    if (input.expectedTotal !== undefined) assert(quote.total.eq(input.expectedTotal), 409, 'PRICE_CHANGED', 'Сумма заказа изменилась. Обновите корзину перед оформлением.');
    const address = await tx.userAddress.findFirst({ where: { id: input.addressId, userId } });
    assert(address, 400, 'ADDRESS_REQUIRED', 'Выберите сохранённый адрес доставки');
    const distance = quote.branch ? deliveryEstimateFor({ ...quote.branch, isOpen: true }, address)?.distanceKm : undefined;
    if (quote.branch && distance !== undefined) assert(distance <= quote.branch.deliveryRadiusKm, 409, 'DELIVERY_OUT_OF_RANGE', 'Адрес находится за пределами зоны доставки ресторана');
    if (input.paymentMethod === 'CASH') assert(quote.restaurant.cashPaymentAvailable, 409, 'CASH_UNAVAILABLE', 'Этот ресторан не принимает наличные');
    const publication = input.publicationId ? await tx.restaurantPublication.findFirst({
      where: { id: input.publicationId, publishedAt: { not: null }, restaurantId: quote.restaurant.id, dishId: { in: quote.items.map(item => item.dishId) } },
      select: { id: true },
    }) : null;
    let receiptId: string | undefined;
    if (input.paymentMethod === 'CARD') {
      assert(quote.restaurant.cardPaymentAvailable, 409, 'CARD_UNAVAILABLE', 'Оплата картой для этого ресторана не настроена');
      assert(input.receiptId, 400, 'RECEIPT_REQUIRED', 'Загрузите чек об оплате');
      const receipt = await tx.upload.findFirst({ where: { id: input.receiptId, userId, purpose: 'RECEIPT', payment: null,
        key: quote.branch ? { startsWith: 'managed-receipts/' + quote.restaurant.id + '/' } : { startsWith: 'receipts/' },
      }, select: { id: true } });
      assert(receipt, 400, 'INVALID_RECEIPT', 'Чек не найден или уже используется');
      receiptId = receipt.id;
    }
    const { userId: _owner, id: _id, createdAt: _created, updatedAt: _updated, ...addressSnapshot } = address;
    const order = await tx.order.create({ data: {
      userId, restaurantId: quote.restaurant.id, restaurantName: quote.restaurant.name, restaurantAddress: quote.restaurant.addressText,
      addressSnapshot: { ...addressSnapshot, deliveryIncluded: quote.deliveryIncluded, ...(distance !== undefined ? { distanceKm: distance } : {}), ...(input.comment !== undefined ? { comment: input.comment } : {}) } as Prisma.InputJsonValue, recipientName: input.recipientName, recipientPhone: input.recipientPhone,
      subtotal: quote.subtotal, deliveryFee: quote.deliveryFee, total: quote.total, status: 'PENDING_ACCEPTANCE',
      publicationId: publication?.id,
      items: { create: quote.items.map(({ total: _total, ...item }) => ({ ...item, imageUrl: restaurantMediaUrl(item.imageUrl) })) },
      payment: { create: { method: input.paymentMethod, status: input.paymentMethod === 'CARD' ? 'AWAITING_CONFIRMATION' : 'AWAITING_PAYMENT', receiptId } },
    }, include: orderInclude });
    const user = await tx.user.update({ where: { id: userId }, data: { recipientName: input.recipientName, phone: input.recipientPhone, deliveryAddressId: address.id }, select: { settings: { select: { language: true } } } });
    const notification = await tx.notification.create({ data: { userId, type: 'ORDER_CREATED', title: 'Заказ создан', body: `${quote.restaurant.name} · ожидает принятия`, link: `/orders`, metadata: { orderId: order.id, restaurantName: quote.restaurant.name, status: order.status } } });
    return { order, notification, language: user.settings?.language };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  const order = orderDto(result.order);
  ioEvent(`user:${userId}`, 'order:updated', order);
  ioEvent(`user:${userId}`, 'notification', notificationDto(result.notification, result.language));
  res.status(201).json({ data: order });
});
