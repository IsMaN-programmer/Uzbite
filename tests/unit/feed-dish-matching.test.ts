import assert from 'node:assert/strict';
import test from 'node:test';
import { matchFeedDishVideo, parseFeedDishQuery, type FeedDishCandidate } from '../../apps/backend/src/services/feed-dish-matching.js';

function video(postId: string, name: string, price: number): FeedDishCandidate {
  return { postId, name, price, description: '', category: '' };
}

const plov = video('plov', 'Чайханский плов', 55000);
const rice = video('rice', 'Рис с овощами', 60000);
const burger = video('burger', 'Бюро бургер', 60000);

test('voice queries read spoken sums, grouping separators, and follow-up prices', () => {
  for (const phrase of [
    'Хочу плов за шестьдесят тысяч сум',
    'Плов за 60 000',
    '60 ming so‘mga osh xohlayman',
    'Find pilaf for 60,000 UZS',
    'Плов за 55 тысяч, нет, за 60 тысяч',
  ]) {
    assert.deepEqual(parseFeedDishQuery(phrase), {
      terms: ['pilaf'],
      budget: { amount: 60000, maximum: false },
    }, phrase);
  }
  assert.deepEqual(parseFeedDishQuery('плов до шестидесяти тысяч'), { terms: ['pilaf'], budget: { amount: 60000, maximum: true } });
  assert.deepEqual(parseFeedDishQuery('плов за 60 тысяч пятьсот'), { terms: ['pilaf'], budget: { amount: 60500, maximum: false } });
  assert.deepEqual(parseFeedDishQuery('пицца 30 см'), { terms: ['pizza', '30', 'см'], budget: undefined });
});

test('exact dish wins before price distance and the closest price breaks ties', () => {
  const request = parseFeedDishQuery('Плов за 60 тысяч');
  const aboveBudget = video('high', 'Плов праздничный', 65000);
  const exact = video('exact', 'Osh', 60000);
  assert.deepEqual(matchFeedDishVideo(request, [plov, rice, burger, aboveBudget]), { postId: 'plov', kind: 'near-price' });
  assert.deepEqual(matchFeedDishVideo(request, [aboveBudget, plov, exact]), { postId: 'exact', kind: 'exact' });
});

test('only related dishes are used as a fallback and explicit spending limits are honored', () => {
  const request = parseFeedDishQuery('Плов за 60 тысяч');
  assert.deepEqual(matchFeedDishVideo(request, [burger, rice]), { postId: 'rice', kind: 'similar' });
  assert.equal(matchFeedDishVideo(request, [burger]), null);
  assert.equal(matchFeedDishVideo(parseFeedDishQuery('Плов не дороже 54 тысяч'), [plov, rice]), null);
  assert.deepEqual(matchFeedDishVideo(parseFeedDishQuery('Плов до 60 тысяч'), [video('expensive', 'Плов', 61000), rice]), { postId: 'rice', kind: 'similar' });
  assert.equal(matchFeedDishVideo(parseFeedDishQuery('Найди за 60 тысяч'), [plov, burger]), null);
});
