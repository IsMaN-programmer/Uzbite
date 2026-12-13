import { Prisma } from '@prisma/client';
import { db } from '../config/database.js';
import { demoOrderFlowEnabled } from '../config/env.js';
import { ApiError } from '../utils/errors.js';
import { notificationDto } from './notifications.js';
import { nextOrderStage, updateOrderState } from './order-status.js';
import { activeStatuses, orderDto } from './orders.js';
import { ioEvent } from './realtime.js';

const stageDurationMs = 6000;

async function advanceDemoOrders() {
  const ready = await db.order.findMany({
    where: {
      status: { in: activeStatuses },
      restaurant: { workspaceEnabled: false },
      updatedAt: { lte: new Date(Date.now() - stageDurationMs) },
      payment: { method: 'CASH' },
    },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    take: 50,
    select: { id: true, status: true, user: { select: { settings: { select: { language: true } } } } },
  });
  for (const candidate of ready) {
    const next = nextOrderStage(candidate.status);
    if (!next) continue;
    try {
      const { order, notifications } = await updateOrderState(candidate.id, next);
      const userRoom = `user:${order.userId}`;
      ioEvent([userRoom, `order:${order.id}`], 'order:updated', orderDto(order));
      for (const notice of notifications) ioEvent(userRoom, 'notification', notificationDto(notice, candidate.user.settings?.language));
    } catch (error) {
      // Another worker or the developer CLI may have advanced this order already.
      if (error instanceof ApiError && ['INVALID_TRANSITION', 'NOT_FOUND'].includes(error.code)) continue;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') continue;
      throw error;
    }
  }
}

export function startDemoOrderProgress() {
  if (!demoOrderFlowEnabled) return async () => {};
  let processing: Promise<void> | undefined;
  let reportedError = false;
  const timer = setInterval(() => {
    if (processing) return;
    processing = advanceDemoOrders().then(() => { reportedError = false; }).catch(error => {
      if (!reportedError) console.warn('Demo order progress will retry:', error instanceof Error ? error.name : 'Unknown error');
      reportedError = true;
    }).finally(() => { processing = undefined; });
  }, 1000);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await processing;
  };
}
