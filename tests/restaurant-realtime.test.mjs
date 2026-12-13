import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import { parse } from 'dotenv';
import { io } from 'socket.io-client';

const testStorefront = process.env.UZBITE_TEST_STOREFRONT_URL;
const storefront = testStorefront ?? 'http://localhost:8090';
const workspace = process.env.UZBITE_TEST_WORKSPACE_URL ?? 'http://localhost:8092';
const suffix = randomBytes(6).toString('hex');
const password = randomBytes(24).toString('hex');
const email = role => `qa-${role}-${suffix}@example.test`;
const emails = ['owner', 'other', 'buyer', 'courier'].map(email);

async function request(origin, method, path, { body, token, browser } = {}, status = 200) {
  const response = await fetch(origin + '/api' + path, {
    method,
    headers: {
      Origin: origin,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(browser ? { Cookie: browser.header(), ...(browser.csrf ? { 'X-CSRF-Token': browser.csrf } : {}) } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(6000),
  });
  if (browser) for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(';', 1)[0];
    const separator = pair.indexOf('=');
    browser.cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
  const payload = response.status === 204 ? {} : await response.json();
  assert.equal(response.status, status, `${method} ${path}: ${payload.error?.message ?? 'unexpected status'}`);
  return payload.data;
}

function expectEvent(socket, name, matches = () => true) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(name, receive);
      reject(new Error(`Timed out waiting for ${name} over WebSocket`));
    }, 5000);
    function receive(payload) {
      if (!matches(payload)) return;
      clearTimeout(timeout);
      socket.off(name, receive);
      resolve(payload);
    }
    socket.on(name, receive);
  });
}

test('customer and restaurant exchange real order updates over their WebSocket proxies', { timeout: 45_000 }, async () => {
  const database = new URL(testStorefront ? process.env.DATABASE_URL : parse(readFileSync(new URL('../.env', import.meta.url))).DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(database.hostname));
  for (const origin of [storefront, workspace]) assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname));
  if (testStorefront) assert.equal(database.pathname, '/uzbite_fullstack_check');
  else {
    database.pathname = '/uzbite_fullstack';
    database.port = '55434';
  }
  const db = new PrismaClient({ datasourceUrl: database.href });
  const sockets = [];
  let ready = false;
  const openSocket = (origin, options) => {
    const socket = io(origin, { ...options, autoConnect: false, reconnection: false, transports: ['websocket'] });
    sockets.push(socket);
    return socket;
  };

  try {
    await Promise.all([storefront, workspace].map(origin => request(origin, 'GET', '/health')));
    ready = true;
    const owner = await request(workspace, 'POST', '/restaurant/auth/register', {
      body: { email: email('owner'), password, name: 'Владелец проверки', restaurantName: `Кухня QA ${suffix}` },
    }, 201);
    const outsider = await request(workspace, 'POST', '/restaurant/auth/register', {
      body: { email: email('other'), password, name: 'Другой владелец', restaurantName: `Другая кухня QA ${suffix}` },
    }, 201);
    const branchId = owner.user.restaurantId;
    const branch = '/restaurant/branches/' + branchId;
    const business = (method, path, body, status) => request(workspace, method, branch + path, {
      token: owner.accessToken, body,
    }, status);
    const draftBranch = (await business('GET', '')).branch;
    assert.equal(draftBranch.published, false);
    assert.equal(draftBranch.acceptingOrders, false);
    assert.deepEqual(draftBranch.setupSteps, ['location', 'contact', 'menu']);
    await business('POST', '/availability', { accepting: true }, 409);
    await request(storefront, 'GET', '/restaurants/' + branchId, {}, 404);
    const draftList = await request(storefront, 'GET', '/restaurants?q=' + suffix);
    assert.equal(draftList.total, 0);
    const extra = await request(workspace, 'POST', '/restaurant/branches', {
      token: owner.accessToken, body: { name: 'Второй филиал ' + suffix },
    }, 201);
    await request(storefront, 'GET', '/restaurants/' + extra.id, {}, 404);

    await business('PATCH', '/settings', { location: { latitude: 41.3111, longitude: 69.2797 } });
    const mapped = (await business('GET', '')).branch;
    assert.ok(mapped.locationConfirmed && mapped.addressText);
    assert.equal(mapped.longitude, 69.2797);
    await business('PATCH', '/settings', {
      name: `Кухня QA ${suffix}`, addressText: 'Ташкент, ул. Шахрисабз, 7', description: 'Проверка кабинета',
      location: { latitude: 41.3111, longitude: 69.2797 }, phone: '+998 71 123 45 67',
      telegram: '@qa_support', telegramChannel: 'https://t.me/qa_news/',
      opensAt: '00:00', closesAt: '00:00', workingDays: [1, 2, 3, 4, 5, 6, 7], deliveryRadiusKm: 5,
      preparationMinutes: 20, minOrder: 90000, deliveryFee: 2700, acceptCash: true, acceptCard: false, demoOrdersEnabled: false,
    });
    assert.deepEqual((await business('GET', '')).branch.setupSteps, ['menu']);
    await business('POST', '/availability', { accepting: true }, 409);

    const category = await business('POST', '/categories', { name: 'Горячие блюда' }, 201);
    const photo = readFileSync(new URL('../uzbite-restaurant/apps/desktop/public/demo/plov.jpg', import.meta.url));
    const photoUpload = await business('POST', '/media', { mimeType: 'image/jpeg', content: photo.toString('base64') }, 201);
    const dish = await business('POST', '/dishes', {
      name: 'Ташкентский плов', categoryId: category.id, description: 'Плов с говядиной', price: 35000,
      weightGrams: 400, caloriesKcal: 728, proteinGrams: 28.25, fatGrams: 32, carbsGrams: 82, imageUrl: photoUpload.ref,
    }, 201);
    const video = readFileSync(new URL('../apps/frontend/public/media/pasta-making-720p.mp4', import.meta.url));
    const upload = await business('POST', '/media', { mimeType: 'video/mp4', content: video.toString('base64') }, 201);
    const postInput = { title: 'Обед в ресторане', caption: 'Видео блюда для проверки публикации', dishId: dish.id, mediaRef: upload.ref, mediaType: 'VIDEO' };
    const publication = await business('POST', '/publications', { ...postInput, publish: false }, 201);
    const invitation = await business('POST', '/team', { name: 'Курьер проверки', role: 'COURIER' }, 201);
    const courier = await request(workspace, 'POST', '/restaurant/auth/register', {
      body: { email: email('courier'), password, name: 'Курьер проверки', inviteCode: invitation.inviteCode },
    }, 201);
    const asCourier = (method, path, body) => request(workspace, method, branch + path, {
      token: courier.accessToken, body,
    });
    await asCourier('PATCH', '/courier/availability', { available: true });

    const browser = { cookies: new Map(), csrf: '', header() {
      return [...this.cookies].map(([name, value]) => name + '=' + value).join('; ');
    } };
    const customer = (method, path, body, status) => request(storefront, method, path, { body, browser }, status);
    browser.csrf = (await customer('GET', '/auth/csrf')).csrfToken;
    await customer('POST', '/auth/register', { email: email('buyer'), password }, 201);
    browser.csrf = (await customer('GET', '/auth/csrf')).csrfToken;
    const address = await customer('POST', '/addresses', {
      label: 'Проверочный адрес', latitude: 41.3115, longitude: 69.2801,
    }, 201);
    assert.ok(address.addressText);
    assert.equal(address.latitude, 41.3115);
    const publicPostId = 'restaurant-' + publication.id;
    await business('PATCH', '/publications/' + publication.id, { ...postInput, publish: true });
    assert.deepEqual((await business('GET', '')).branch.setupSteps, []);
    await customer('GET', '/restaurants/' + branchId, undefined, 404);
    await customer('GET', '/posts/' + publicPostId, undefined, 404);
    await customer('GET', '/restaurant-media/' + upload.ref.slice(6), undefined, 404);
    await customer('POST', '/orders/quote', { items: [{ dishId: dish.id, quantity: 1 }] }, 409);
    await business('POST', '/availability', { accepting: true });
    assert.equal((await business('GET', '')).branch.published, true);
    const menu = await customer('GET', '/restaurants/' + branchId);
    assert.equal(menu.isOpen, true);
    assert.ok(menu.dishes.some(item => item.id === dish.id && item.isAvailable && item.price === 37700));
    const nutrition = ({ caloriesKcal, proteinGrams, fatGrams, carbsGrams }) => [caloriesKcal, proteinGrams, fatGrams, carbsGrams];
    const serving = [728, 28.25, 32, 82];
    assert.deepEqual(nutrition(menu.dishes.find(item => item.id === dish.id)), serving);
    assert.deepEqual(nutrition((await business('GET', '')).dishes.find(item => item.id === dish.id)), serving);
    assert.equal(menu.minOrder, 0);
    assert.equal(menu.phone, '+998 71 123 45 67');
    assert.equal(menu.telegram, '@qa_support');
    assert.equal(menu.telegramChannel, '@qa_news');
    const available = await customer('GET', '/restaurants?open=true&q=' + suffix);
    assert.ok(available.items.some(item => item.id === branchId));
    const post = await customer('GET', '/posts/' + publicPostId);
    assert.equal(post.dish.id, dish.id);
    assert.equal(post.dish.price, 37700);
    assert.deepEqual(nutrition(post.dish), serving);
    assert.equal(post.media[0].type, 'VIDEO');
    const clip = await fetch(storefront + post.media[0].url, { headers: { Range: 'bytes=0-31' } });
    assert.equal(clip.status, 206);
    assert.equal(clip.headers.get('content-type'), 'video/mp4');
    assert.equal((await clip.arrayBuffer()).byteLength, 32);
    await customer('POST', '/posts/' + publicPostId + '/view', undefined, 204);
    await customer('POST', '/posts/' + publicPostId + '/view', undefined, 204);
    await customer('PUT', '/posts/' + publicPostId + '/like', { liked: true });
    await customer('POST', '/posts/' + publicPostId + '/comments', { text: 'Хорошая публикация' }, 201);
    const metrics = (await business('GET', '')).publications.find(item => item.id === publication.id);
    assert.deepEqual([metrics.views, metrics.likes, metrics.comments], [1, 1, 1]);
    const detail = await business('GET', '/publications/' + publication.id + '/statistics');
    assert.equal(detail.series.reduce((sum, item) => sum + item.value, 0), 1);
    assert.equal(detail.comments[0].text, 'Хорошая публикация');

    const samplePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XquoAAAAASUVORK5CYII=', 'base64');
    const qr = await business('POST', '/media', { mimeType: 'image/png', content: samplePng.toString('base64') }, 201);
    await business('PATCH', '/settings', { acceptCard: true, paymentRecipient: 'Получатель QA', paymentQrRef: qr.ref });
    const items = [{ dishId: dish.id, quantity: 2 }];
    const quote = await customer('POST', '/orders/quote', { items });
    assert.equal(quote.restaurant.cardPaymentAvailable, true);
    assert.equal(quote.restaurant.paymentRecipient, 'Получатель QA');
    assert.equal(quote.items[0].unitPrice, 37700);
    assert.equal(quote.total, 75400);
    assert.equal(quote.deliveryFee, 0);
    assert.equal(quote.deliveryIncluded, true);
    const paymentQr = await fetch(storefront + quote.restaurant.paymentQrUrl, { headers: { Cookie: browser.header() } });
    assert.equal(paymentQr.status, 200);
    assert.equal(paymentQr.headers.get('Content-Type'), 'image/png');
    assert.deepEqual(Buffer.from(await paymentQr.arrayBuffer()), samplePng);

    const formData = new FormData();
    formData.append('file', new Blob([samplePng], { type: 'image/png' }), 'receipt.png');
    const receiptResponse = await fetch(storefront + '/api/uploads/receipt?restaurantId=' + branchId, {
      method: 'POST', headers: { Origin: storefront, Cookie: browser.header(), 'X-CSRF-Token': browser.csrf }, body: formData,
    });
    assert.equal(receiptResponse.status, 201);
    const receipt = (await receiptResponse.json()).data;
    const transferOrder = { items, addressId: address.id,
      recipientName: 'Покупатель проверки', recipientPhone: '+998901234567', paymentMethod: 'CARD', receiptId: receipt.id };
    await customer('POST', '/orders', { ...transferOrder, expectedTotal: 70000 }, 409);
    const transferred = await customer('POST', '/orders', { ...transferOrder, expectedTotal: quote.total }, 201);
    assert.equal(transferred.total, 75400);
    assert.equal(transferred.payment.status, 'AWAITING_CONFIRMATION');
    const orderPath = '/orders/' + transferred.id;
    const storedReceipt = await business('GET', orderPath + '/receipt');
    assert.equal(storedReceipt.src, 'data:image/png;base64,' + samplePng.toString('base64'));
    await business('POST', orderPath + '/actions', { action: 'confirm-payment' });
    assert.equal((await customer('GET', orderPath)).payment.status, 'PAID');
    await business('POST', orderPath + '/actions', { action: 'cancel', reason: 'Контрольный перевод' });
    await business('POST', orderPath + '/actions', { action: 'refund', reason: 'Контрольный возврат' });
    await business('PATCH', '/settings', { paymentCardNumber: '0000 0000 0000 2481', paymentQrRef: null });
    const cardQuote = await customer('POST', '/orders/quote', { items });
    assert.equal(cardQuote.restaurant.paymentDetails, '0000000000002481');
    assert.equal(cardQuote.restaurant.paymentQrUrl, null);
    assert.equal(cardQuote.restaurant.cardPaymentAvailable, true);

    const customerSocket = openSocket(storefront, { extraHeaders: { Cookie: browser.header(), Origin: storefront } });
    const restaurantSocket = openSocket(workspace, { auth: { accessToken: owner.accessToken, branchId }, extraHeaders: { Origin: workspace } });
    const foreignSocket = openSocket(workspace, { auth: { accessToken: outsider.accessToken, branchId }, extraHeaders: { Origin: workspace } });
    await Promise.all([
      expectEvent(customerSocket, 'connect'),
      expectEvent(restaurantSocket, 'connect'),
      expectEvent(foreignSocket, 'connect_error', error => error.message === 'Unauthorized'),
    ].map((event, index) => {
      [customerSocket, restaurantSocket, foreignSocket][index].connect();
      return event;
    }));
    assert.equal(customerSocket.io.engine.transport.name, 'websocket');
    assert.equal(restaurantSocket.io.engine.transport.name, 'websocket');

    const [entered, order] = await Promise.all([
      expectEvent(restaurantSocket, 'order:changed', event => event.kind === 'created'),
      customer('POST', '/orders', {
        items: [{ dishId: dish.id, quantity: 1 }], addressId: address.id,
        recipientName: 'Покупатель проверки', recipientPhone: '+998901234567', paymentMethod: 'CASH', publicationId: publication.id,
      }, 201),
    ]);
    assert.equal(entered.orderId, order.id);
    assert.equal(order.total, 37700);
    const snapshot = async () => (await business('GET', '')).orders.find(item => item.id === order.id);
    assert.equal((await snapshot()).status, 'PENDING_ACCEPTANCE');
    assert.equal((await snapshot()).publicationId, publication.id);
    const action = '/orders/' + order.id + '/actions';
    const applyAndWait = async (status, mutation) => {
      const [updated] = await Promise.all([
        expectEvent(customerSocket, 'order:updated', event => event.id === order.id && event.status === status),
        mutation(),
      ]);
      assert.equal((await snapshot()).status, status);
      assert.equal((await customer('GET', '/orders/' + order.id)).status, status);
      return updated;
    };
    await applyAndWait('ACCEPTED', () => business('POST', action, { action: 'accept', minutes: 20 }));
    await applyAndWait('PREPARING', () => business('POST', action, { action: 'prepare' }));
    await applyAndWait('READY', () => business('POST', action, { action: 'ready' }));
    const active = await customer('GET', '/orders?scope=active');
    assert.ok(active.some(item => item.id === order.id));

    await business('PUT', '/orders/' + order.id + '/assignment', { courierId: invitation.person.id });
    const courierActions = '/courier/' + order.id + '/actions';
    const task = async () => (await asCourier('GET', '/courier')).assignments.find(item => item.orderId === order.id);
    assert.equal((await task()).address, null);
    await asCourier('POST', courierActions, { action: 'accept' });
    assert.deepEqual((await task()).address.point, { latitude: 41.3115, longitude: 69.2801 });
    assert.deepEqual((await task()).branchPoint, { latitude: 41.3111, longitude: 69.2797 });
    const code = (await snapshot()).assignment.pickupCode;
    await applyAndWait('DELIVERING', () => asCourier('POST', courierActions, { action: 'pickup', code }));
    const finalized = await applyAndWait('DELIVERED', () => asCourier('POST', courierActions, { action: 'deliver', cashCollected: true }));
    assert.equal(finalized.payment.status, 'PAID');
    assert.equal((await snapshot()).payment.status, 'PAID');
    assert.equal((await customer('GET', '/orders/' + order.id)).review, null);
    const counter = {
      requestId: randomUUID(), phone: '+998901231234', pickup: true, note: 'Касса',
      items: [{ dishId: dish.id, quantity: 2 }], expectedTotal: 70000,
    };
    await business('POST', '/orders', { ...counter, expectedTotal: 1 }, 409);
    const walkIn = await business('POST', '/orders', counter, 201);
    assert.equal((await business('POST', '/orders', counter, 201)).id, walkIn.id);
    await business('POST', '/orders', { ...counter, requestId: randomUUID() }, 409);
    const atCounter = async () => (await business('GET', '')).orders.find(item => item.id === walkIn.id);
    assert.equal((await atCounter()).pickup, true);
    assert.equal((await atCounter()).total, 70000);
    const handle = '/orders/' + walkIn.id + '/actions';
    await business('POST', handle, { action: 'accept', minutes: 10 });
    await business('POST', handle, { action: 'prepare' });
    await business('POST', handle, { action: 'ready' });
    await business('PUT', '/orders/' + walkIn.id + '/assignment', { courierId: invitation.person.id }, 409);
    await business('POST', handle, { action: 'collect' });
    assert.equal((await atCounter()).status, 'DELIVERED');
    assert.equal((await atCounter()).payment.status, 'PAID');
    const location = { latitude: 41.311232, longitude: 69.279813 };
    const manual = await business('POST', '/orders', { ...counter, requestId: randomUUID(), pickup: false, location, expectedTotal: 75400 }, 201);
    const dropoff = (await business('GET', '')).orders.find(item => item.id === manual.id);
    assert.equal(dropoff.latitude, location.latitude);
    assert.equal(dropoff.longitude, location.longitude);
    assert.equal(dropoff.total, 75400);
    await business('POST', '/availability', { accepting: false });
    assert.equal((await customer('GET', '/restaurants/' + branchId)).isOpen, false);
    const paused = await customer('GET', '/restaurants?open=true&q=' + suffix);
    assert.ok(!paused.items.some(item => item.id === branchId));
    const notices = await customer('GET', '/notifications');
    assert.ok(notices.some(notice => notice.metadata?.orderId === order.id && notice.metadata.status === 'DELIVERED'));
  } finally {
    for (const socket of sockets) socket.disconnect();
    if (ready) {
      const users = await db.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
      if (users.length) {
        const ids = users.map(user => user.id);
        const guests = await db.order.findMany({ where: {
          restaurant: { ownerId: { in: ids } }, demoReference: { startsWith: 'counter:' },
          user: { username: { startsWith: 'counter_' } },
        }, select: { userId: true } });
        ids.push(...guests.map(item => item.userId));
        const orders = { OR: [{ userId: { in: ids } }, { restaurant: { ownerId: { in: ids } } }] };
        await db.$transaction([
          db.review.deleteMany({ where: { OR: [{ userId: { in: ids } }, { restaurant: { ownerId: { in: ids } } }] } }),
          db.payment.deleteMany({ where: { order: orders } }),
          db.orderItem.deleteMany({ where: { order: orders } }),
          db.order.deleteMany({ where: orders }),
          db.upload.deleteMany({ where: { userId: { in: ids } } }),
          db.restaurant.deleteMany({ where: { ownerId: { in: ids } } }),
          db.user.deleteMany({ where: { id: { in: ids } } }),
        ]);
      }
    }
    await db.$disconnect();
  }
});
