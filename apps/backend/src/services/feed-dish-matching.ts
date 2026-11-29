import type { FeedDishMatch } from '@uzbite/shared';

const numberWords: [number, string][] = [
  [1, 'один одна одно одну одной bir one'], [2, 'два две двух ikki two'], [3, 'три трех uch three'],
  [4, 'четыре tort four'], [5, 'пять besh five'], [6, 'шесть olti six'],
  [7, 'семь yetti seven'], [8, 'восемь sakkiz eight'], [9, 'девять toqqiz nine'],
  [10, 'десять on ten'], [11, 'одиннадцать eleven'], [12, 'двенадцать twelve'],
  [13, 'тринадцать thirteen'], [14, 'четырнадцать fourteen'], [15, 'пятнадцать fifteen'],
  [16, 'шестнадцать sixteen'], [17, 'семнадцать seventeen'], [18, 'восемнадцать eighteen'],
  [19, 'девятнадцать nineteen'], [20, 'двадцать двадцати yigirma twenty'], [30, 'тридцать тридцати ottiz thirty'],
  [40, 'сорок сорока qirq forty'], [50, 'пятьдесят пятидесяти ellik fifty'], [60, 'шестьдесят шестидесяти oltmish sixty'],
  [70, 'семьдесят семидесяти yetmish seventy'], [80, 'восемьдесят восьмидесяти sakson eighty'],
  [90, 'девяносто девяноста toqson ninety'], [100, 'сто ста'], [200, 'двести'], [300, 'триста'],
  [400, 'четыреста'], [500, 'пятьсот'], [600, 'шестьсот'], [700, 'семьсот'],
  [800, 'восемьсот'], [900, 'девятьсот'],
];
const numbers = new Map(numberWords.flatMap(([value, words]) => words.split(' ').map(word => [word, value] as const)));
const thousands = new Set(['тыс', 'тысяча', 'тысячи', 'тысячу', 'тысяч', 'ming', 'mingga', 'thousand', 'k', 'к']);
const currency = new Set(['сум', 'сума', 'сумы', 'сумов', 'сумга', 'som', 'somga', 'sum', 'uzs']);
const priceMarker = /(?:^| )(?:за|до|около|примерно|бюджет|цена|стоит|не дороже|не больше|не более|for|at|under|up to|budget|around)$/u;
const limitMarker = /(?:^| )(?:до|не дороже|не больше|не более|under|up to)$/u;
const ignored = new Set((
  'я мне хочу хотела хотел хочется бы пожалуйста можно дай найди найти ищу покажи показать подбери видео ролик блюдо еду поесть ' +
  'нужно лучше еще только нет а и в на из с со от для за до около примерно бюджет цена стоит не дороже больше более ' +
  'men menga xohlayman istayman yegim yeyish top toping topib ber korsat taom ovqat video iltimos va bilan ' +
  'i me want would like please find show search video food dish a an the some of and to for with from at under up budget around'
).split(' '));

// Each inner entry is one dish with spelling and language variants. A family is a fallback.
const foodFamilies = [
  ['pilaf плов плова пловом пловы palov palovni osh oshni plov pilau', 'rice рис риса рисом guruch guruchli', 'risotto ризотто', 'biryani бирьяни'],
  ['pasta паста пасту пасты makaron', 'noodles лапша лапшу лапши noodle ugra лапшой', 'udon удон', 'ramen рамен', 'lagman лагман лагмана lagmon', 'spaghetti спагетти', 'fettuccine феттучини'],
  ['burger бургер бургеры бургера', 'cheeseburger чизбургер чизбургеры chizburger', 'hamburger гамбургер гамбургеры'],
  ['pizza пицца пиццу пиццы pitsa pitsani', 'calzone кальцоне'],
  ['samsa самса самсу самсы somsa somsani', 'cheburek чебурек чебуреки', 'pirozhki пирожки пирожок'],
  ['manti манты', 'dumplings пельмени пельменей chuchvara', 'khinkali хинкали', 'vareniki вареники'],
  ['soup суп супа супом', 'borscht борщ борща', 'shurpa шурпа шурпу шурпы shorva', 'tom-yum томям tomyum'],
  ['salad салат салата салаты', 'achichuk ачичук ачичука achichuq', 'caesar цезарь цезаря'],
  ['roll ролл роллы роллов roll rolls', 'sushi суши'],
  ['kebab шашлык шашлыка shashlik kabob', 'lula люля ljulja'],
  ['coffee кофе qahva', 'cappuccino капучино', 'latte латте', 'espresso эспрессо', 'americano американо'],
];
const aliases = new Map<string, string>();
const families = new Map<string, number>();
foodFamilies.forEach((family, index) => {
  for (const spellings of family) {
    const words = spellings.split(' ');
    families.set(words[0], index);
    for (const word of words) aliases.set(word, words[0]);
  }
});

function tokenize(text: string) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/['’‘ʻʼ]/g, '')
    .replace(/(?<=\d)[ ,.](?=\d{3}(?!\d))/g, '')
    .match(/\d+(?:[.,]\d+)?|\p{L}+/gu) ?? [];
}

function readNumber(words: string[], start: number) {
  if (/^\d/.test(words[start] ?? '')) return { end: start + 1, value: Number(words[start].replace(',', '.')) };
  let value = 0;
  let end = start;
  while (end < words.length) {
    const number = numbers.get(words[end]);
    if (number !== undefined) value += number;
    else if (words[end] === 'hundred' || words[end] === 'yuz') value = (value || 1) * 100;
    else if (words[end] === 'and' && value >= 100 && numbers.has(words[end + 1])) { end++; continue; }
    else break;
    end++;
  }
  return end > start ? { end, value } : null;
}

function dishTerms(words: string[]) {
  return new Set(words.filter(word => !ignored.has(word)).map(word => aliases.get(word) ?? word));
}

export function parseFeedDishQuery(query: string) {
  const words = tokenize(query);
  const dish: string[] = [];
  let budget: { amount: number; maximum: boolean } | undefined;
  for (let index = 0; index < words.length;) {
    const number = readNumber(words, index);
    if (number) {
      let { end, value } = number;
      const inThousands = thousands.has(words[end]);
      if (inThousands) {
        value *= 1000;
        const remainder = readNumber(words, ++end);
        if (remainder && remainder.value < 1000) {
          value += remainder.value;
          end = remainder.end;
        }
      }
      const hasCurrency = currency.has(words[end]);
      const prefix = words.slice(Math.max(0, index - 3), index).join(' ');
      if (Number.isFinite(value) && value > 0 && (inThousands || hasCurrency || priceMarker.test(prefix) || value >= 1000)) {
        budget = { amount: value, maximum: limitMarker.test(prefix) };
        index = end + Number(hasCurrency);
        continue;
      }
    }
    dish.push(words[index++]);
  }
  return { terms: [...dishTerms(dish)], budget };
}

export interface FeedDishCandidate {
  postId: string;
  name: string;
  description: string;
  category: string;
  price: number;
}

function matchPriority(terms: string[], dish: FeedDishCandidate) {
  const name = dishTerms(tokenize(dish.name));
  if (terms.every(term => name.has(term))) return 3;

  const concepts = terms.filter(term => families.has(term));
  if (concepts.length && concepts.every(term => name.has(term))) {
    const description = dishTerms(tokenize(dish.description));
    return terms.every(term => name.has(term) || description.has(term)) ? 3 : 2;
  }

  const category = dishTerms(tokenize(dish.category));
  if (!concepts.length) return terms.every(term => name.has(term) || category.has(term)) ? 1 : 0;
  const requestedFamilies = new Set(concepts.map(term => families.get(term)));
  return [...name, ...category].some(term => families.has(term) && requestedFamilies.has(families.get(term))) ? 1 : 0;
}

export function matchFeedDishVideo(query: ReturnType<typeof parseFeedDishQuery>, dishes: FeedDishCandidate[]) {
  const { terms, budget } = query;
  if (!terms.length) return null;

  const matches = dishes.flatMap(dish => {
    if (budget?.maximum && dish.price > budget.amount) return [];
    const priority = matchPriority(terms, dish);
    if (!priority) return [];
    const difference = budget ? Math.abs(dish.price - budget.amount) : 0;
    return [{ ...dish, priority, difference }];
  });
  matches.sort((left, right) => right.priority - left.priority || left.difference - right.difference || left.price - right.price);
  const match = matches[0];
  if (!match) return null;
  const kind: FeedDishMatch = match.priority < 3 ? 'similar' : match.difference ? 'near-price' : 'exact';
  return { postId: match.postId, kind };
}
