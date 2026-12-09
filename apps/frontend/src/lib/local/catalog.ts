import type { DeliveryAddressSelection, Dish, FeedDishSearchResult, Post, RestaurantSummary } from '@uzbite/shared';
import { demoDishCategories, demoDishPortions, demoFeedOrder, demoGalleries, demoGalleryRoot, demoPastaNutrition, demoRestaurants } from '@uzbite/shared/demo-catalog';
import { matchFeedDishVideo, parseFeedDishQuery } from '@uzbite/shared/feed-dish-matching';
import type { LocalState } from './state';

const photo = (source: number | string) => typeof source === 'number' ? `/images/catalog/${source}.jpg` : source;
const videoUrls: Record<string, string> = {
  'dish-pasta': '/media/pasta-making-720p.mp4',
  'dish-noodles': '/media/noodles-cooking-720p.mp4',
};

export const catalog = demoFeedOrder.map((id, index) => {
  const entry = demoRestaurants.find(restaurant => restaurant.id === id)!;
  const categories = [...new Set(entry.dishes.map(dish => dish.category))].map(name => ({ id: `${id}-category-${name}`, name }));
  const galleryUrls = (demoGalleries[id] ?? []).map(image => demoGalleryRoot + image);
  const dishes = entry.dishes.map((dish): Dish => ({
    id: dish.id, restaurantId: id, categoryId: categories.find(category => category.name === dish.category)!.id,
    catalogCategory: demoDishCategories[dish.id] ?? 'OTHER', name: dish.name, description: dish.description, price: dish.price,
    weightGrams: null, volumeMl: null, piecesPerPortion: null, diameterCm: null, ...demoDishPortions[dish.id],
    ...(dish.id === 'dish-pasta' && demoPastaNutrition), imageUrl: photo(dish.photo), isAvailable: true,
  }));
  const dish = dishes[0];
  const video = videoUrls[dish.id];
  const postId = `post-${id}`;
  const restaurant: RestaurantSummary = {
    id, slug: entry.slug, name: entry.name, description: entry.description, addressText: entry.addressText,
    latitude: entry.latitude, longitude: entry.longitude, isOpen: entry.isOpen,
    logoUrl: photo(entry.cover), coverUrl: galleryUrls[0] ?? photo(entry.cover), galleryUrls,
    phone: null, deliveryFee: entry.deliveryFee, minOrder: entry.minOrder, cardPaymentAvailable: false,
    followerCount: 0, isFollowing: false, rating: null, reviewCount: 0,
    cuisines: categories.map(category => category.name),
  };
  const publication: Post = {
    id: postId, dish, restaurant, caption: dish.description,
    createdAt: new Date(Date.UTC(2026, 10, 8, 8) - index * 60000).toISOString(),
    likeCount: 0, commentCount: 0, isLiked: false,
    media: [{
      id: `media-${postId}`, type: video ? 'VIDEO' : 'IMAGE', url: video ?? dish.imageUrl,
      posterUrl: dish.imageUrl, width: null, height: null, duration: null, size: null,
    }],
  };
  return { restaurant, dishes, categories, publication, hasVideo: Boolean(video) };
});

export type CatalogEntry = typeof catalog[number];

export function deliverySelection(state: LocalState): DeliveryAddressSelection {
  const selected = state.addresses.find(address => address.id === state.deliveryAddressId);
  if (selected) return { address: selected, source: 'selected' };
  const latestId = state.orders[0]?.addressSnapshot.id;
  const recent = state.addresses.find(address => address.id === latestId);
  if (recent) return { address: recent, source: 'order' };
  const address = state.addresses.find(item => item.isDefault) ?? state.addresses[0];
  return address ? { address, source: 'default' } : { address: null, source: 'none' };
}

export function restaurantSummary(entry: CatalogEntry, state: LocalState): RestaurantSummary {
  const reviews = state.reviews.filter(review => review.restaurantId === entry.restaurant.id);
  const isFollowing = state.follows.includes(entry.restaurant.id);
  const destination = deliverySelection(state).address;
  const restaurant = entry.restaurant;
  const distance = destination ? Math.hypot(
    (destination.latitude - restaurant.latitude) * 111,
    (destination.longitude - restaurant.longitude) * 111 * Math.cos(restaurant.latitude * Math.PI / 180),
  ) : null;
  const minMinutes = distance === null ? 0 : Math.ceil((25 + distance * 4) / 5) * 5;
  return {
    ...restaurant, isFollowing, followerCount: Number(isFollowing), isFavorite: state.restaurantFavorites.includes(restaurant.id),
    reviewCount: reviews.length, rating: reviews.length ? reviews.reduce((sum, item) => sum + item.rating, 0) / reviews.length : null,
    deliveryEstimate: restaurant.isOpen && distance !== null ? { distanceKm: Math.round(10 * distance) / 10, minMinutes, maxMinutes: minMinutes + 10 } : null,
  };
}

export function postDetails(entry: CatalogEntry, state: LocalState): Post {
  const isLiked = state.likes.includes(entry.publication.id);
  return {
    ...entry.publication, restaurant: restaurantSummary(entry, state), isLiked, likeCount: Number(isLiked),
    commentCount: state.comments.filter(comment => comment.postId === entry.publication.id).length,
  };
}

export function searchRestaurants(params: Record<string, unknown>, state: LocalState) {
  const query = String(params.q ?? '').trim().toLowerCase();
  const category = params.category;
  const matched = catalog.flatMap(entry => {
    const { restaurant, dishes, categories } = entry;
    if (params.open === true && !restaurant.isOpen) return [];
    if (params.favorite === true && !state.restaurantFavorites.includes(restaurant.id)) return [];
    const candidates = dishes.filter(dish => !category || category === 'all' || dish.catalogCategory === category);
    const restaurantMatch = [restaurant.name, restaurant.description, ...categories.map(item => item.name)].some(text => text.toLowerCase().includes(query));
    const dishesMatched = candidates.filter(dish => restaurantMatch || [dish.name, dish.description].some(text => text.toLowerCase().includes(query)));
    if (!dishesMatched.length) return [];
    return [{ summary: restaurantSummary(entry, state), price: Math.min(...dishesMatched.map(dish => dish.price)) }];
  });
  switch (params.sort) {
    case 'price-asc': matched.sort((a, b) => a.price - b.price); break;
    case 'price-desc': matched.sort((a, b) => b.price - a.price); break;
    case 'rating': matched.sort((a, b) => (b.summary.rating ?? 0) - (a.summary.rating ?? 0)); break;
    case 'popular': matched.sort((a, b) => b.summary.followerCount - a.summary.followerCount); break;
  }
  return matched.map(entry => entry.summary);
}

export function searchVideos(query: string, state: LocalState): FeedDishSearchResult | null {
  const candidates = catalog.filter(entry => entry.hasVideo).map(entry => ({
    ...entry.dishes[0], postId: entry.publication.id, category: entry.categories[0].name,
  }));
  const match = matchFeedDishVideo(parseFeedDishQuery(query), candidates);
  if (!match) return null;
  return { post: postDetails(catalog.find(entry => entry.publication.id === match.postId)!, state), kind: match.kind };
}
