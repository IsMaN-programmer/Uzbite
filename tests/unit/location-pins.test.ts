import assert from 'node:assert/strict';
import test from 'node:test';
import * as buyer from '../../apps/backend/src/services/reverse-address.js';
import * as business from '../../uzbite-restaurant/apps/backend/src/services/reverse-address.js';
import { yandexPin as customerLink } from '../../apps/frontend/src/lib/yandex-pin.js';
import { yandexPin as branchLink } from '../../uzbite-restaurant/apps/desktop/src/restaurant/yandex-pin.js';

const point = { latitude: 41.3111, longitude: 69.2797 };

test('the same pin opens in Yandex Maps from either application', () => {
  const link = new URL(customerLink(point));
  assert.equal(link.href, branchLink(point));
  assert.equal(link.origin, 'https://yandex.uz');
  assert.equal(link.searchParams.get('ll'), '69.2797,41.3111');
  assert.equal(link.searchParams.get('pt'), '69.2797,41.3111,pm2rdm');
});

for (const [side, service] of [['buyer', buyer], ['branch', business]] as const) {
  test(side + ' resolves a pin without changing its coordinates', async ctx => {
    const components = [{ kind: 'locality', name: 'Ташкент' }, { kind: 'street', name: 'улица Амира Темура' }, { kind: 'house', name: '12' }];
    const network = ctx.mock.method(globalThis, 'fetch', async (input: URL) => {
      assert.equal(input.hostname, 'geocode-maps.yandex.ru');
      assert.equal(input.searchParams.get('geocode'), '69.279700,41.311100');
      return Response.json({ response: { GeoObjectCollection: { featureMember: [
        { GeoObject: { metaDataProperty: { GeocoderMetaData: { kind: 'house', Address: { Components: components } } } } },
      ] } } });
    });
    assert.equal(await service.pinAddress(point), 'Точка на карте · 41.311100, 69.279700');
    assert.equal(network.mock.callCount(), 0);
    assert.equal(await service.pinAddress(point, 'fixture-only'), 'Ташкент, улица Амира Темура, 12');
    assert.equal(network.mock.callCount(), 1);
  });

  test(side + ' still allows delivery to the exact pin when the lookup fails', async ctx => {
    ctx.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
    assert.equal(await service.pinAddress(point, 'fixture-only'), 'Точка на карте · 41.311100, 69.279700');
  });
}
