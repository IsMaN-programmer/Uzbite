import { ACTIVE_ORDER_STATUSES, ORDER_STATUSES, type Notification } from '@uzbite/shared';
import type { Quote, UserOrder } from '../../components/AccountTypes';
import { catalog } from './catalog';
import { newId, timestamp, type LocalState } from './state';
import { commentText, field, phonePattern, requireValue } from './validation';

const stageMs = 6000;
const stages: readonly UserOrder['status'][] = ORDER_STATUSES.filter(status => status !== 'CANCELLED' && status !== 'READY');
const languageLabels = {
  ru: ['Заказ создан', 'Заказ принят', 'Готовится', 'Доставляется', 'Доставлено'],
  uz: ['Buyurtma yaratildi', 'Buyurtma qabul qilindi', 'Tayyorlanmoqda', 'Yetkazilmoqda', 'Yetkazildi'],
  en: ['Order placed', 'Order accepted', 'Being prepared', 'Out for delivery', 'Delivered'],
};

export function activeOrder(order: UserOrder) {
  return ACTIVE_ORDER_STATUSES.some(status => status === order.status);
}

function lastStage(order: UserOrder, now: number) {
  return Math.max(stages.indexOf(order.status), Math.min(stages.length - 1, Math.max(0, Math.floor((now - Date.parse(order.createdAt)) / stageMs))));
}

export function currentOrders(state: LocalState, now: number) {
  return state.orders.map(order => {
    if (!activeOrder(order)) return order;
    const stage = lastStage(order, now);
    return {
      ...order, status: stages[stage],
      updatedAt: new Date(Date.parse(order.createdAt) + stage * stageMs).toISOString(),
      payment: stage === stages.length - 1 && order.payment ? { ...order.payment, status: 'PAID' } : order.payment,
    };
  });
}

export function requiredReview(orders: UserOrder[]) {
  const delivered = orders.find(order => order.status === 'DELIVERED');
  return delivered && !delivered.review ? delivered : null;
}

export function quoteCart(input: unknown): Quote {
  requireValue(Array.isArray(input) && input.length > 0 && input.length <= 50);
  const dishes = input.map(item => {
    requireValue(item && typeof item === 'object' && Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 99);
    const dish = catalog.flatMap(entry => entry.dishes).find(dish => dish.id === item.dishId);
    requireValue(dish?.isAvailable, 'DISH_UNAVAILABLE');
    return { dish, quantity: item.quantity as number };
  });
  requireValue(new Set(dishes.map(({ dish }) => dish.id)).size === dishes.length);
  const restaurant = catalog.find(entry => entry.restaurant.id === dishes[0].dish.restaurantId)!.restaurant;
  requireValue(dishes.every(({ dish }) => dish.restaurantId === restaurant.id), 'MIXED_RESTAURANTS');
  requireValue(restaurant.isOpen, 'RESTAURANT_CLOSED', 409);
  const items = dishes.map(({ dish, quantity }) => ({
    id: dish.id, dishId: dish.id, dishName: dish.name, unitPrice: dish.price, quantity, imageUrl: dish.imageUrl, total: dish.price * quantity,
  }));
  const subtotal = items.reduce((sum, item) => sum + item.total, 0);
  return { restaurant, items, subtotal, deliveryFee: restaurant.deliveryFee, total: subtotal + restaurant.deliveryFee };
}

export function createOrder(state: LocalState, input: Record<string, unknown>, now: number): UserOrder {
  const orders = currentOrders(state, now);
  requireValue(!orders.some(activeOrder), 'ACTIVE_ORDER_EXISTS', 409);
  requireValue(!requiredReview(orders), 'ORDER_REVIEW_REQUIRED', 409);
  const quote = quoteCart(input.items);
  requireValue(quote.subtotal >= quote.restaurant.minOrder, 'MIN_ORDER');
  requireValue(input.paymentMethod === 'CASH', 'CARD_UNAVAILABLE', 409);
  const address = state.addresses.find(item => item.id === input.addressId);
  requireValue(address, 'ADDRESS_REQUIRED');
  const recipientPhone = field(input.recipientPhone, 25, 1).replace(/[\s()-]/g, '');
  requireValue(phonePattern.test(recipientPhone));
  const recipientName = field(input.recipientName, 80, 2);
  const createdAt = new Date(now).toISOString();
  const order: UserOrder = {
    id: newId(), ...quote, restaurantId: quote.restaurant.id, restaurantName: quote.restaurant.name,
    status: 'PENDING_ACCEPTANCE', demoProgress: true, payment: { method: 'CASH', status: 'AWAITING_PAYMENT' },
    addressSnapshot: { ...address, isDefault: Boolean(address.isDefault), ...(input.comment !== undefined && { comment: commentText(input.comment) }) },
    recipientName, recipientPhone, createdAt, updatedAt: createdAt, review: null,
  };
  state.orders = [order, ...orders];
  state.user.recipientName = recipientName;
  state.user.phone = recipientPhone;
  state.deliveryAddressId = address.id;
  return order;
}

export function submitReview(state: LocalState, restaurantId: string, input: Record<string, unknown>, now: number) {
  const orders = currentOrders(state, now);
  const order = orders.find(order => order.id === input.orderId && order.restaurantId === restaurantId);
  requireValue(order, 'NOT_FOUND', 404);
  requireValue(order.status === 'DELIVERED', 'REVIEW_NOT_ALLOWED', 403);
  requireValue(!order.review, 'CONFLICT', 409);
  const rating = input.rating;
  requireValue(typeof rating === 'number' && Number.isInteger(rating) && rating >= 1 && rating <= 5);
  const review = {
    id: newId(), restaurantId, rating, text: commentText(input.text),
    user: { name: state.user.name }, createdAt: timestamp(),
  };
  order.review = { id: review.id };
  state.orders = orders;
  state.reviews.unshift(review);
  return review;
}

export function orderNotices(state: LocalState, now: number, orderId?: unknown): Notification[] {
  const labels = languageLabels[state.user.settings.language];
  return state.orders.filter(order => !orderId || order.id === orderId).flatMap(order => {
    const start = Date.parse(order.createdAt);
    return Array.from({ length: lastStage(order, now) + 1 }, (_, index) => {
      const id = `${order.id}-${index}`;
      return {
        id, createdAt: new Date(start + index * stageMs).toISOString(), readAt: state.readNotices[id] ?? null,
        title: labels[index], type: index === 0 ? 'ORDER_CREATED' : 'ORDER_STATUS',
        body: order.restaurantName ?? '', link: '/orders',
        metadata: { orderId: order.id, status: stages[index] },
      };
    });
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
