import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMENT_CHARACTER_LIMIT, commentOverflowIndex, countCommentCharacters } from '@uzbite/shared';
import { detectImage } from './storage.js';
import { cartSchema } from './orders.js';
import { commentSchema } from '../utils/validators.js';
import { addressSchema, addressPatchSchema } from '../routes/addresses.js';

test('Image upload validation checks file signatures and rejects disguised SVG', () => {
  assert.equal(detectImage(Buffer.from('<svg onload="alert(1)"/>')), null);
  assert.equal(detectImage(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))?.mimeType, 'image/png');
  assert.equal(detectImage(Buffer.from([255, 216, 255, 0]))?.mimeType, 'image/jpeg');
});
test('Cart rejects duplicates, negative quantities, and client totals', () => {
  assert.equal(cartSchema.safeParse({ items: [{ dishId: 'a', quantity: 1 }, { dishId: 'a', quantity: 1 }] }).success, false);
  assert.equal(cartSchema.safeParse({ items: [{ dishId: 'a', quantity: -1 }] }).success, false);
  assert.equal(cartSchema.safeParse({ items: [{ dishId: 'a', quantity: 1 }], total: 1 }).success, false);
  assert.equal(cartSchema.safeParse({ items: [{ dishId: 'a', quantity: 2 }] }).success, true);
});
test('Addresses validate named coordinates and require user supplied address text', () => {
  assert.equal(addressSchema.safeParse({ latitude: 91, longitude: 69, addressText: 'Tashkent' }).success, false);
  assert.equal(addressSchema.safeParse({ latitude: 41.3, longitude: 69.2, addressText: '' }).success, false);
  assert.equal(addressSchema.safeParse({ latitude: 41.3, longitude: 69.2, addressText: 'Tashkent, 1' }).success, true);
});
test('Partial address changes preserve fields not sent by the client', () => {
  assert.deepEqual(addressPatchSchema.parse({ isDefault: true }), { isDefault: true });
  assert.deepEqual(addressPatchSchema.parse({ addressText: 'Changed address' }), { addressText: 'Changed address' });
});
test('Comment fields count characters, including spaces, punctuation and combined symbols', () => {
  assert.equal(countCommentCharacters('А б! 👩‍🍳 e\u0301'), 8);
  const text = 'а'.repeat(COMMENT_CHARACTER_LIMIT - 1) + '👩‍🍳';
  const extra = text + 'я';
  assert.equal(commentOverflowIndex(text), undefined);
  assert.equal(commentOverflowIndex(extra), text.length);
  assert.equal(commentSchema.parse(text), text);
  assert.equal(commentSchema.parse(' короткий текст '), 'короткий текст');
  assert.equal(commentSchema.parse(' '), '');
  assert.equal(commentSchema.safeParse(extra).success, false);
  assert.equal(commentSchema.safeParse(`${text} `).success, false);
  assert.equal(addressPatchSchema.safeParse({ comment: extra }).success, false);
});
