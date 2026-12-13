import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { BusinessLoginResponse, RestaurantBranchData, RestaurantCourierTask, RestaurantStatistics, RestaurantWorkspace } from '@uzbite/shared';
import { createApp } from '../apps/backend/src/app.js';
import { db } from '../apps/backend/src/config/database.js';

const server = createServer(createApp());
const owners = new Set<string>();
const createdBranches = new Set<string>();
const password = 'RestaurantTest2026!';
let base = '';

before(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api';
  await request('GET', '/health');
});

after(async () => {
  try {
    const branchIds = [...new Set([...createdBranches, ...(
      await db.restaurant.findMany({ where: { ownerId: { in: [...owners] }, workspaceEnabled: true }, select: { id: true } })
    ).map(row => row.id)])];
    if (branchIds.length) {
      await db.$transaction(async tx => {
        const restaurantId = { in: branchIds };
        await tx.review.deleteMany({ where: { restaurantId } });
        await tx.payment.deleteMany({ where: { order: { restaurantId } } });
        await tx.order.deleteMany({ where: { restaurantId } });
        await tx.restaurantActivity.deleteMany({ where: { restaurantId } });
        await tx.restaurantPublication.deleteMany({ where: { restaurantId } });
        await tx.dish.deleteMany({ where: { restaurantId } });
        await tx.restaurant.deleteMany({ where: { id: restaurantId } });
        for (const id of branchIds) await tx.user.deleteMany({ where: { username: { startsWith: 'demo_' + id + '_' } } });
        await tx.user.deleteMany({ where: { id: { in: [...owners] } } });
      });
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await db.$disconnect();
  }
});

async function request<T = unknown>(method: string, path: string, token = '', body?: unknown, expected = 200) {
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(15_000),
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json() as { data: T; error?: { message: string; code: string } };
  assert.equal(response.status, expected, method + ' ' + path + ' ' + (payload.error?.message ?? ''));
  return payload;
}

async function account(name: string, inviteCode?: string) {
  const email = randomUUID() + '@workspace.example.test';
  const res = await request<BusinessLoginResponse>('POST', '/restaurant/auth/register', '',
    { name, email, password, ...(inviteCode ? { inviteCode } : { restaurantName: name }) }, 201);
  const user = res.data;
  owners.add(user.user.id);
  if (!inviteCode) createdBranches.add(user.user.restaurantId);
  return { ...user, email };
}

async function saveProfile(branch: string, token: string, name: string) {
  await request('PATCH', branch + '/settings', token, {
    name, addressText: 'Ташкент, ул. Шахрисабз, 7', description: '', phone: '+998 71 123 45 67',
    location: { latitude: 41.31, longitude: 69.28 }, opensAt: '00:00', closesAt: '00:00', workingDays: [1, 2, 3, 4, 5, 6, 7],
    deliveryRadiusKm: 5, preparationMinutes: 20, minOrder: 0, deliveryFee: 5000,
    acceptCash: true, acceptCard: true, demoOrdersEnabled: false,
  });
}

test('restaurant workspace signs up with empty branches, scoped media, menu and stop list', async () => {
  await request('POST', '/business/auth/login', '', { demo: true }, 404);
  await request('POST', '/restaurant/auth/login', '', { demo: true }, 400);
  const first = await account('QA Кухня А');
  const second = await account('QA Кухня Б');
  const a = '/restaurant/branches/' + first.user.restaurantId;
  const b = '/restaurant/branches/' + second.user.restaurantId;
  const firstToken = first.accessToken;
  const secondToken = second.accessToken;
  await request('GET', a, '', undefined, 401);
  await request('GET', a, secondToken, undefined, 404);
  const workspace = await request<RestaurantWorkspace>('GET', '/restaurant/workspace', firstToken);
  assert.deepEqual(workspace.data.branches.map(branch => branch.id), [first.user.restaurantId]);
  const one = (await request<RestaurantBranchData>('GET', a, firstToken)).data;
  const two = (await request<RestaurantBranchData>('GET', b, secondToken)).data;
  assert.deepEqual(one.dishes, []);
  assert.deepEqual(one.orders, []);
  assert.deepEqual(two.orders, []);
  assert.equal(one.branch.published, false);
  await request('POST', a + '/availability', firstToken, { accepting: true }, 409);
  await saveProfile(a, firstToken, one.branch.name);

  const photo = (await readFile(new URL('../apps/desktop/public/demo/salad.png', import.meta.url))).toString('base64');
  const media = (await request<{ ref: string }>('POST', a + '/media', firstToken, { mimeType: 'image/png', content: photo }, 201)).data;
  const mediaId = media.ref.slice(6);
  await request('GET', b + '/media/' + mediaId, secondToken, undefined, 404);
  const image = await request<{ src: string }>('GET', a + '/media/' + mediaId, firstToken);
  assert.equal(image.data.src, 'data:image/png;base64,' + photo);
  const category = (await request<{ id: string }>('POST', a + '/categories', firstToken, { name: 'Демо-десерты' }, 201)).data;
  const dishPayload = { name: 'Тестовый десерт', categoryId: category.id, description: 'Дегустационная порция', price: 62500, weightGrams: 170, imageUrl: media.ref };
  const dish = (await request<{ id: string }>('POST', a + '/dishes', firstToken, dishPayload, 201)).data;
  const otherCategory = (await request<{ id: string }>('POST', b + '/categories', secondToken, { name: 'Десерты' }, 201)).data;
  await request('POST', b + '/dishes', secondToken, { ...dishPayload, categoryId: otherCategory.id }, 400);
  await request('POST', a + '/dishes/' + dish.id + '/availability', firstToken, { available: false, minutes: 30, detail: 'Закончился' });
  const off = (await request<RestaurantBranchData>('GET', a, firstToken)).data.dishes.find(item => item.id === dish.id);
  assert.equal(off?.isAvailable, false);
  assert.equal(off.stopReason, 'Закончился');
  const assistant = await request<{ text: string }>('POST', a + '/assistant', firstToken, { question: 'Что сейчас в стопе?', language: 'ru' });
  assert.match(assistant.data.text, /Тестовый десерт/);
  await db.dish.update({ where: { id: dish.id }, data: { stopUntil: new Date(Date.now() - 1000) } });
  const resumed = (await request<RestaurantBranchData>('GET', a, firstToken)).data.dishes.find(item => item.id === dish.id);
  assert.equal(resumed?.isAvailable, true);
  await request('POST', a + '/demo-orders', firstToken, { requestId: randomUUID(), distanceKm: 10 }, 409);
  await request('POST', a + '/availability', firstToken, { accepting: false, minutes: 30 });
  await request('POST', a + '/demo-orders', firstToken, { requestId: randomUUID() }, 409);
  await request('POST', a + '/availability', firstToken, { accepting: true });
  await request('POST', a + '/demo-orders', firstToken, { requestId: randomUUID(), distanceKm: 10 }, 409);

  const session = (await request<BusinessLoginResponse>('POST', '/restaurant/auth/login', '', { email: first.email.toUpperCase(), password })).data;
  assert.equal(session.user.id, first.user.id);
  const rotated = (await request<BusinessLoginResponse>('POST', '/restaurant/auth/refresh', '', { refreshToken: session.refreshToken })).data;
  await request('POST', '/restaurant/auth/refresh', '', { refreshToken: session.refreshToken }, 401);
  await request('POST', '/restaurant/auth/logout', rotated.accessToken);
  await request('GET', '/restaurant/workspace', rotated.accessToken, undefined, 401);

  await request('PATCH', a + '/demo', firstToken, { enabled: true });
  await db.restaurant.update({ where: { id: one.branch.id }, data: { nextDemoOrderAt: new Date(Date.now() - 1000) } });
  const ticks = await Promise.all([1, 2].map(() => fetch(base + a + '/demo-orders', {
    method: 'POST', headers: { Authorization: 'Bearer ' + firstToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ automatic: true }),
  })));
  assert.deepEqual(ticks.map(response => response.status).sort(), [200, 201]);
  const order = (await request<RestaurantBranchData>('GET', a, firstToken)).data.orders[0];
  assert.ok(order && !('address' in order) && !('recipientPhone' in order));
  assert.deepEqual((await request<RestaurantBranchData>('GET', b, secondToken)).data.orders, []);
});

test('published dish becomes an order, goes through payment and real role checks, and updates reviews and analytics', async () => {
  const owner = await account('QA Смена');
  const branchId = owner.user.restaurantId;
  const token = owner.accessToken;
  const branch = '/restaurant/branches/' + branchId;
  const snapshot = async () => (await request<RestaurantBranchData>('GET', branch, token)).data;
  await saveProfile(branch, token, 'QA Смена');
  const category = (await request<{ id: string }>('POST', branch + '/categories', token, { name: 'Горячие блюда' }, 201)).data;
  const dish = { name: 'Плов', price: 49_000, imageUrl: 'demo/plov.jpg' };
  const { id: dishId } = (await request<{ id: string }>('POST', branch + '/dishes', token, {
    ...dish, categoryId: category.id, description: 'Рис и говядина', weightGrams: 350,
  }, 201)).data;
  await request('POST', branch + '/availability', token, { accepting: true });
  const content = { title: 'Демо новость', caption: 'Блюдо для проверки заказа из ленты.', mediaType: 'IMAGE', mediaRef: dish.imageUrl, dishId };
  const post = (await request<{ id: string }>('POST', branch + '/publications', token, { ...content, publish: false }, 201)).data;
  await request('POST', branch + '/demo-orders', token, { requestId: randomUUID(), publicationId: post.id }, 409);
  await request('PATCH', branch + '/publications/' + post.id, token, { ...content, publish: true });
  const orderInput = { requestId: randomUUID(), publicationId: post.id, payment: 'CARD', distanceKm: 2 };
  const created = (await request<{ id: string }>('POST', branch + '/demo-orders', token, orderInput, 201)).data;
  const repeated = (await request<{ id: string }>('POST', branch + '/demo-orders', token, orderInput)).data;
  assert.equal(repeated.id, created.id);
  const path = branch + '/orders/' + created.id;
  await request('POST', path + '/actions', token, { action: 'accept', minutes: 15 }, 409);
  await request('POST', path + '/actions', token, { action: 'confirm-payment' });
  await Promise.all([1, 2].map(() => request('POST', path + '/actions', token, { action: 'accept', minutes: 15 })));
  await request('POST', path + '/actions', token, { action: 'prepare' });
  await request('POST', path + '/actions', token, { action: 'ready' });
  const courierInvite = (await request<{ inviteCode: string; person: { id: string } }>('POST', branch + '/team', token, { name: 'QA Курьер', role: 'COURIER' }, 201)).data;
  const courier = await account('QA Курьер', courierInvite.inviteCode);
  const driver = courier.accessToken;
  await request('POST', '/restaurant/auth/register', '', { name: 'Повтор кода', email: randomUUID() + '@workspace.example.test', password, inviteCode: courierInvite.inviteCode }, 404);
  await request('PUT', path + '/assignment', token, { courierId: courierInvite.person.id });
  await request('POST', branch + '/courier/' + created.id + '/actions', token, { action: 'accept' }, 404);
  const tasks = async () => (await request<{ assignments: RestaurantCourierTask[] }>('GET', branch + '/courier', driver)).data.assignments;
  assert.equal((await tasks())[0]?.address, null);
  const sanitized = (await request<RestaurantBranchData>('GET', branch, driver)).data;
  assert.equal(sanitized.orders.length, 0);
  assert.equal(sanitized.dishes.length, 0);
  await request('POST', branch + '/dishes', driver, {}, 403);
  const action = branch + '/courier/' + created.id + '/actions';
  await request('POST', action, driver, { action: 'accept' });
  const task = (await tasks())[0];
  assert.match(task?.address?.text ?? '', /Демо-адрес/);
  assert.equal(task?.distanceKm, 2);
  const code = (await snapshot()).orders.find(order => order.id === created.id)?.assignment?.pickupCode;
  assert.ok(code);
  await request('POST', action, driver, { action: 'pickup', code: '0000' }, 400);
  await request('POST', action, driver, { action: 'pickup', code });
  await request('POST', action, driver, { action: 'deliver' });
  assert.deepEqual(await tasks(), []);
  const delivered = (await snapshot()).orders.find(order => order.id === created.id);
  assert.equal(delivered?.status, 'DELIVERED');
  assert.equal(delivered?.payment?.status, 'PAID');
  assert.ok(delivered?.deliveryIncluded);
  assert.equal(delivered.deliveryFee, 0);
  assert.equal(delivered.items.find(item => item.name === dish.name)?.price, dish.price + 5000);
  assert.equal(delivered.total, delivered.items.reduce((sum, item) => sum + item.price * item.quantity, 0));
  assert.equal(delivered?.activity.filter(item => item.action === 'ORDER_ACCEPTED').length, 1);
  const review = (await snapshot()).reviews.find(item => item.orderNumber === delivered?.number);
  assert.ok(review);
  await request('PUT', branch + '/reviews/' + review.id + '/reply', token, { reply: 'Спасибо за заказ!' });
  assert.equal((await snapshot()).reviews.find(item => item.id === review.id)?.reply, 'Спасибо за заказ!');
  const report = (await request<RestaurantStatistics>('GET', branch + '/statistics?days=7', token)).data;
  assert.equal(report.publications.find(item => item.id === post.id)?.delivered, 1);
  const totals = report.revenue;
  await request('POST', path + '/tickets', token, { text: 'Проверка демо-поддержки' }, 201);
  const ticket = (await snapshot()).orders.find(order => order.id === created.id)?.tickets[0];
  assert.ok(ticket);
  await request('PATCH', path + '/tickets/' + ticket.id, token);
  assert.ok((await snapshot()).orders.find(order => order.id === created.id)?.tickets[0]?.resolvedAt);
  await request('POST', path + '/actions', driver, { action: 'refund', reason: 'Проверка возврата' }, 403);
  await request('POST', path + '/actions', token, { action: 'refund', reason: 'Проверка возврата' });
  assert.ok((await request<RestaurantStatistics>('GET', branch + '/statistics?days=7', token)).data.revenue < totals);
  const secondBranch = (await request<{ id: string }>('POST', '/restaurant/branches', token, { name: 'Второй филиал', addressText: 'Ташкент, демо-адрес' }, 201)).data.id;
  createdBranches.add(secondBranch);
  await request('GET', '/restaurant/branches/' + secondBranch, driver, undefined, 404);
  const answer = (await request<{ draft?: unknown }>('POST', branch + '/assistant', token, { question: 'Подготовь пост о блюде', language: 'uz' })).data;
  assert.ok(answer.draft);
});
