import type { CatalogCategory, Dish } from './index.js';

// Fictional demonstration catalog. These records do not represent partner restaurants.
// Media licensing and source credits are listed in docs/MEDIA_SOURCES.md.
export const demoGalleryRoot = '/images/uzbite/';
export const demoGalleries: Record<string, string[]> = {
  'rest-basilico': ['interior-chorsu.jpg', 'restaurant-cover.jpg', 'interior-tandir.jpg', 'interior-samarqand.jpg'],
  'rest-burger': ['interior-tandir.jpg', 'interior-chorsu.jpg', 'restaurant-cover.jpg'],
  'rest-mori': ['interior-samarqand.jpg', 'restaurant-cover.jpg', 'interior-chorsu.jpg'],
  'rest-non': ['interior-tandir.jpg', 'restaurant-cover.jpg', 'interior-samarqand.jpg'],
  'rest-osh': ['restaurant-cover.jpg', 'interior-chorsu.jpg', 'interior-tandir.jpg', 'interior-samarqand.jpg'],
  'rest-saffron': ['interior-samarqand.jpg', 'interior-chorsu.jpg', 'restaurant-cover.jpg'],
};
export const demoDishCategories: Partial<Record<string, CatalogCategory>> = {
  'dish-plov': 'NATIONAL', 'dish-samsa': 'NATIONAL', 'dish-achichuk': 'SALADS',
  'dish-pasta': 'FOREIGN', 'dish-pizza': 'FOREIGN', 'dish-salad': 'SALADS',
  'dish-basilico-bruschetta': 'SNACKS', 'dish-basilico-tiramisu': 'OTHER', 'dish-basilico-cappuccino': 'DRINKS',
  'dish-burger': 'FAST_FOOD', 'dish-double': 'FAST_FOOD', 'dish-fries': 'SNACKS',
  'dish-coffee': 'DRINKS', 'dish-noodles': 'ASIAN', 'dish-roll': 'ASIAN', 'dish-rice': 'ASIAN',
  'dish-curry': 'MEAT', 'dish-biryani': 'EASTERN', 'dish-tea': 'DRINKS',
};
export const demoDishPortions: Partial<Record<string, Partial<Pick<Dish, 'weightGrams' | 'volumeMl' | 'piecesPerPortion' | 'diameterCm'>>>> = {
  'dish-plov': { weightGrams: 350 },
  'dish-samsa': { piecesPerPortion: 2 },
  'dish-achichuk': { weightGrams: 180 },
  'dish-pasta': { weightGrams: 300 },
  'dish-pizza': { diameterCm: 30 },
  'dish-salad': { weightGrams: 200 },
  'dish-basilico-bruschetta': { piecesPerPortion: 3 },
  'dish-basilico-tiramisu': { weightGrams: 140 },
  'dish-basilico-cappuccino': { volumeMl: 250 },
  'dish-burger': { weightGrams: 260 },
  'dish-fries': { weightGrams: 150 },
  'dish-double': { weightGrams: 340 },
  'dish-breakfast': { weightGrams: 280 },
  'dish-croissant': { weightGrams: 75 },
  'dish-coffee': { volumeMl: 250 },
  'dish-noodles': { weightGrams: 320 },
  'dish-roll': { piecesPerPortion: 8 },
  'dish-rice': { weightGrams: 280 },
  'dish-curry': { weightGrams: 320 },
  'dish-biryani': { weightGrams: 350 },
  'dish-tea': { volumeMl: 250 },
};
export const demoRestaurants = [
  {
    id: 'rest-osh', slug: 'osh-olov', name: 'Osh & Olov',
    description: 'Узбекская кухня, ароматный плов и блюда на огне. Демонстрационный ресторан UzBite.',
    addressText: 'Ташкент, улица Амира Темура, 12', latitude: 41.3112, longitude: 69.2797,
    cover: 1624487, deliveryFee: 12000, minOrder: 35000, isOpen: true,
    dishes: [
      { id: 'dish-plov', name: 'Чайханский плов', description: 'Рис лазер, говядина, жёлтая морковь и зира. Порция 350 г.', category: 'Узбекская кухня', price: 42000, photo: 1624487 },
      { id: 'dish-samsa', name: 'Самса с говядиной', description: 'Слоёное тесто и сочная начинка, 2 штуки.', category: 'Выпечка', price: 26000, photo: 2474658 },
      { id: 'dish-achichuk', name: 'Ачичук', description: 'Свежие помидоры, лук и острый перец.', category: 'Салаты', price: 18000, photo: 1640777 },
    ],
  },
  {
    id: 'rest-basilico', slug: 'basilico', name: 'Basilico',
    description: 'Свежая паста, печная пицца и маленькие итальянские радости. Демонстрационный ресторан UzBite.',
    addressText: 'Ташкент, улица Шота Руставели, 24', latitude: 41.2885, longitude: 69.2567,
    cover: 1279330, deliveryFee: 10000, minOrder: 40000, isOpen: true,
    dishes: [
      { id: 'dish-pasta', name: 'Паста помодоро', description: 'Паста ручной работы, томаты, свежий базилик и пармезан.', category: 'Паста', price: 58000, photo: 1279330 },
      { id: 'dish-pizza', name: 'Пицца Маргарита', description: 'Томаты, моцарелла и базилик, 30 см.', category: 'Пицца', price: 68000, photo: 825661 },
      { id: 'dish-salad', name: 'Зелёный салат', description: 'Микс салатных листьев, овощи и лимонная заправка.', category: 'Салаты', price: 32000, photo: 1640777 },
      { id: 'dish-basilico-bruschetta', name: 'Брускетта с томатами', description: 'Поджаренный хлеб со сливочным сыром и томатами черри, 3 штуки.', category: 'Закуски', price: 29000, photo: demoGalleryRoot + 'basilico-bruschetta.jpg' },
      { id: 'dish-basilico-tiramisu', name: 'Тирамису', description: 'Савоярди с эспрессо, кремом из маскарпоне и какао.', category: 'Десерты', price: 36000, photo: demoGalleryRoot + 'basilico-tiramisu.jpg' },
      { id: 'dish-basilico-cappuccino', name: 'Капучино', description: 'Эспрессо с молоком и нежной пеной, 250 мл.', category: 'Напитки', price: 26000, photo: 302899 },
    ],
  },
  {
    id: 'rest-burger', slug: 'burger-bureau', name: 'Burger Bureau',
    description: 'Сочные бургеры, свежие булочки и хрустящий картофель. Демонстрационный ресторан UzBite.',
    addressText: 'Ташкент, улица Шахрисабз, 8', latitude: 41.3056, longitude: 69.2847,
    cover: 70497, deliveryFee: 9000, minOrder: 30000, isOpen: true,
    dishes: [
      { id: 'dish-burger', name: 'Бюро бургер', description: 'Говяжья котлета, чеддер, овощи и фирменный соус.', category: 'Бургеры', price: 49000, photo: 70497 },
      { id: 'dish-fries', name: 'Картофель фри', description: 'Хрустящий золотистый картофель с морской солью.', category: 'Закуски', price: 19000, photo: 1583884 },
      { id: 'dish-double', name: 'Двойной чизбургер', description: 'Две говяжьи котлеты, двойной чеддер и маринованные огурцы.', category: 'Бургеры', price: 69000, photo: 1639557 },
    ],
  },
  {
    id: 'rest-non', slug: 'non-house', name: 'Non House',
    description: 'Свежая выпечка и неспешные завтраки каждый день. Демонстрационный ресторан UzBite.',
    addressText: 'Ташкент, улица Нукус, 16', latitude: 41.2948, longitude: 69.2814,
    cover: 376464, deliveryFee: 10000, minOrder: 25000, isOpen: true,
    dishes: [
      { id: 'dish-breakfast', name: 'Доброе утро', description: 'Тёплые панкейки, ягоды и мёд.', category: 'Завтраки', price: 39000, photo: 376464 },
      { id: 'dish-croissant', name: 'Круассан', description: 'Воздушный круассан на сливочном масле.', category: 'Выпечка', price: 22000, photo: 2135 },
      { id: 'dish-coffee', name: 'Капучино', description: 'Эспрессо и нежная молочная пена, 250 мл.', category: 'Напитки', price: 24000, photo: 302899 },
    ],
  },
  {
    id: 'rest-mori', slug: 'mori', name: 'Mori',
    description: 'Паназиатская кухня, горячая лапша и свежие роллы. Демонстрационный ресторан UzBite.',
    addressText: 'Ташкент, улица Садыка Азимова, 20', latitude: 41.3096, longitude: 69.2926,
    cover: 357756, deliveryFee: 12000, minOrder: 45000, isOpen: true,
    dishes: [
      { id: 'dish-noodles', name: 'Лапша с овощами', description: 'Пшеничная лапша, сезонные овощи и соевый соус.', category: 'Лапша', price: 46000, photo: 2347311 },
      { id: 'dish-roll', name: 'Ролл с лососем', description: 'Лосось, рис и сливочный сыр, 8 штук.', category: 'Роллы', price: 64000, photo: 357756 },
      { id: 'dish-rice', name: 'Рис с овощами', description: 'Жасминовый рис, овощи и кунжут.', category: 'Горячее', price: 35000, photo: 723198 },
    ],
  },
  {
    id: 'rest-saffron', slug: 'saffron', name: 'Saffron',
    description: 'Пряные блюда и уютные семейные ужины. Демонстрационный ресторан UzBite.',
    addressText: 'Ташкент, улица Махтумкули, 30', latitude: 41.3074, longitude: 69.3071,
    cover: 2474661, deliveryFee: 12000, minOrder: 35000, isOpen: false,
    dishes: [
      { id: 'dish-curry', name: 'Курица карри', description: 'Нежная курица в пряном сливочном соусе.', category: 'Горячее', price: 52000, photo: 2474661 },
      { id: 'dish-biryani', name: 'Бирьяни', description: 'Рис басмати с пряностями и курицей.', category: 'Рис', price: 48000, photo: 1624487 },
      { id: 'dish-tea', name: 'Чай с пряностями', description: 'Чёрный чай с молоком, кардамоном и корицей.', category: 'Напитки', price: 18000, photo: 1417945 },
    ],
  },
];

export const demoFeedOrder = ['rest-basilico', 'rest-mori', 'rest-osh', 'rest-burger', 'rest-non', 'rest-saffron'];
export const demoPastaNutrition = { caloriesKcal: 446, proteinGrams: 18, fatGrams: 14, carbsGrams: 62 };
