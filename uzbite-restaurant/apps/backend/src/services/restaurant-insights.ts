import type { RestaurantAssistantAnswer, RestaurantStatistics } from '@uzbite/shared';
import { db } from '../config/database.js';
import { menuDishDto, restaurantNumber } from './restaurant-workspace.js';
import { publicationMetrics } from './publication-metrics.js';

const dayMs = 86_400_000;
// Tashkent uses UTC+05. Keep the reporting day independent of the server and browser timezones.
const dayKey = (date: Date) => new Date(date.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
const mean = (values: number[]) => values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;

export async function restaurantStatistics(restaurantId: string, days: number): Promise<RestaurantStatistics> {
  const today = Date.parse(dayKey(new Date()) + 'T00:00:00+05:00');
  const from = new Date(today - (days - 1) * dayMs);
  const to = new Date(today + dayMs);
  const [orders, posts, earliest, metrics] = await Promise.all([
    db.order.findMany({
      where: { restaurantId, createdAt: { gte: from, lt: to } },
      include: { items: true, payment: { select: { status: true, method: true, updatedAt: true } } },
    }),
    db.restaurantPublication.findMany({ where: { restaurantId }, select: { id: true, title: true, demoViews: true }, orderBy: { createdAt: 'desc' } }),
    db.order.groupBy({ by: ['userId'], where: { restaurantId, status: 'DELIVERED', createdAt: { lt: to } }, _min: { createdAt: true } }),
    publicationMetrics(restaurantId, dayKey(from)),
  ]);
  const series = Array.from({ length: days }, (_, index) => ({ date: dayKey(new Date(from.getTime() + index * dayMs)), completed: 0, revenue: 0 }));
  const byDay = new Map(series.map(day => [day.date, day]));
  const dishes = new Map<string, { name: string; quantity: number; revenue: number }>();
  const cancellations = new Map<string, number>();
  const postStats = new Map(posts.map(post => [post.id, { id: post.id, title: post.title, views: metrics.get(post.id)?.views ?? post.demoViews, orders: 0, delivered: 0 }]));
  const completedGuests = new Set<string>();
  const acceptTimes: number[] = [];
  const prepTimes: number[] = [];
  const paymentTotals = { CASH: 0, CARD: 0 };
  const payments: RestaurantStatistics['payments'] = [];
  let completed = 0;
  let cancelled = 0;
  let paid = 0;
  let revenue = 0;
  for (const order of orders) {
    const payment = order.payment;
    if (payment?.status === 'PAID' || payment?.status === 'REFUNDED') {
      const amount = Number(order.total);
      if (payment.status === 'PAID') paymentTotals[payment.method] += amount;
      payments.push({ number: restaurantNumber(order.id), date: payment.updatedAt.toISOString(),
        method: payment.method, status: payment.status, amount });
    }
    const post = order.publicationId ? postStats.get(order.publicationId) : undefined;
    if (post) post.orders += 1;
    if (order.acceptedAt) acceptTimes.push(Math.max(0, (order.acceptedAt.getTime() - order.createdAt.getTime()) / 60_000));
    if (order.acceptedAt && order.readyAt) prepTimes.push(Math.max(0, (order.readyAt.getTime() - order.acceptedAt.getTime()) / 60_000));
    if (order.status === 'CANCELLED') {
      cancelled += 1;
      const label = order.cancellationReason || 'Причина не указана';
      cancellations.set(label, (cancellations.get(label) ?? 0) + 1);
    }
    if (order.status !== 'DELIVERED') continue;
    completed += 1;
    completedGuests.add(order.userId);
    if (post) post.delivered += 1;
    const day = byDay.get(dayKey(order.createdAt))!;
    day.completed += 1;
    const isPaid = order.payment?.status === 'PAID';
    if (isPaid) {
      const subtotal = Number(order.subtotal);
      revenue += subtotal;
      day.revenue += subtotal;
      paid += 1;
    }
    for (const item of order.items) {
      const key = item.dishId ?? item.dishName;
      const dish = dishes.get(key) ?? { name: item.dishName, quantity: 0, revenue: 0 };
      dish.quantity += item.quantity;
      if (isPaid) dish.revenue += Number(item.unitPrice) * item.quantity;
      dishes.set(key, dish);
    }
  }
  const newCustomers = earliest.filter(row => completedGuests.has(row.userId) && row._min.createdAt && row._min.createdAt >= from).length;
  return {
    days, completed, cancelled, revenue, averageReceipt: paid ? Math.round(revenue / paid) : 0,
    averageAcceptanceMinutes: mean(acceptTimes), averagePreparationMinutes: mean(prepTimes), series,
    cancellations: [...cancellations].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    dishes: [...dishes.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 12),
    publications: [...postStats.values()], newCustomers, returningCustomers: completedGuests.size - newCustomers,
    paymentTotals, paymentCount: payments.length, payments: payments.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 120),
  };
}

export async function askRestaurantAssistant(restaurantId: string, question: string, language: 'ru' | 'uz'): Promise<RestaurantAssistantAnswer> {
  const lower = question.toLocaleLowerCase();
  const uz = language === 'uz';
  if (/стоп|недоступ|stop|mavjud emas/i.test(lower)) {
    const rows = await db.dish.findMany({ where: { restaurantId, isArchived: false, isAvailable: false } });
    const names = rows.map(row => menuDishDto(row)).filter(row => !row.isAvailable).map(row => row.name);
    return { section: 'menu', text: names.length
      ? (uz ? 'Hozir mavjud emas — ' : 'Сейчас в стоп-листе — ') + names.join(', ') + '.'
      : (uz ? 'Stop-ro‘yxat bo‘sh. Menyudagi barcha taomlar mavjud.' : 'Стоп-лист пуст. Все опубликованные позиции меню доступны.') };
  }
  if (/пост|новост|публик|post|e.lon/i.test(lower)) {
    const menu = await db.dish.findMany({ where: { restaurantId, isArchived: false }, orderBy: { createdAt: 'asc' } });
    const available = menu.map(dish => menuDishDto(dish)).filter(dish => dish.isAvailable);
    const dish = available.find(item => lower.includes(item.name.toLocaleLowerCase())) ?? available[0];
    if (!dish) return { section: 'menu', text: uz ? 'Avval menyuga mavjud taom qo‘shing.' : 'Сначала добавьте в меню доступное блюдо.' };
    const title = uz ? 'Bugun menyuda — ' + dish.name : 'Сегодня в меню — ' + dish.name;
    const caption = [dish.description, uz ? 'Taomni UzBite orqali buyurtma qiling.' : 'Откройте карточку блюда, чтобы заказать в UzBite.'].filter(Boolean).join(' ');
    return {
      section: 'publications',
      text: uz ? 'Menyudagi taom asosida qoralama tayyor. Matnni tekshiring va nashr qiling.' : 'Подготовил черновик по карточке блюда. Его можно открыть и отредактировать.',
      draft: { title, caption, dishId: dish.id },
    };
  }
  const stats = await restaurantStatistics(restaurantId, 7);
  if (/отмен|bekor/i.test(lower)) {
    const usual = stats.cancellations[0];
    return { section: 'analytics', text: uz
      ? '7 kunda bekor qilingan buyurtmalar — ' + stats.cancelled + (usual ? '. Eng ko‘p sabab — ' + usual.label + ' (' + usual.count + ').' : '.')
      : 'За 7 дней отменено заказов — ' + stats.cancelled + (usual ? '. Самая частая причина — «' + usual.label + '» (' + usual.count + ').' : '.') };
  }
  if (/заказ|выруч|продаж|популяр|аналит|buyurtma|savdo|tushum/i.test(lower)) {
    const revenue = new Intl.NumberFormat(uz ? 'uz-UZ' : 'ru-RU').format(stats.revenue);
    return { section: 'analytics', text: uz
      ? '7 kunda ' + stats.completed + ' ta buyurtma bajarildi. Taomlar tushumi — ' + revenue + ' so‘m.'
      : 'За 7 дней выполнено заказов — ' + stats.completed + '. Выручка от оплаченных блюд — ' + revenue + ' сум.' };
  }
  return { section: 'orders', text: uz
    ? 'Buyurtmalar, tushum, bekor qilish sabablari, stop-ro‘yxat yoki yangi post haqida so‘rang.'
    : 'Спросите о заказах, выручке, причинах отмен, стоп-листе или черновике публикации.' };
}
