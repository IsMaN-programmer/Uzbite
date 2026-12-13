import { Prisma, type Dish, type Restaurant } from '@prisma/client';
import { cardTransferAvailable, portionPrice, restaurantAcceptsCheckout } from './orders.js';

export const storefrontRestaurant = {
  OR: [{ workspaceEnabled: false }, { onboardingCompleted: true }],
} satisfies Prisma.RestaurantWhereInput;

export const storefrontPost = {
  published: true,
  restaurant: storefrontRestaurant,
} satisfies Prisma.PostWhereInput;

export function restaurantMediaUrl(reference: string) {
  return /^media:[a-z0-9]+$/i.test(reference) ? '/api/restaurant-media/' + reference.slice(6) : reference;
}

export function dishDto(dish: Dish, restaurant: Pick<Restaurant, 'workspaceEnabled' | 'deliveryFee'>) {
  const { costPrice: _cost, sku: _sku, stopUntil, stopReason: _reason, isArchived, ...publicDish } = dish;
  return { ...publicDish, proteinGrams: dish.proteinGrams?.toNumber() ?? null,
    fatGrams: dish.fatGrams?.toNumber() ?? null, carbsGrams: dish.carbsGrams?.toNumber() ?? null,
    price: portionPrice(dish.price, restaurant), imageUrl: restaurantMediaUrl(dish.imageUrl),
    isAvailable: !isArchived && (dish.isAvailable || Boolean(stopUntil && stopUntil <= new Date())) };
}

export function restaurantInclude(userId?: string) {
  const viewer = { userId: userId ?? '__guest__' };
  const viewerRelation = { where: viewer, select: { userId: true } } as const;
  return {
    reviews: { select: { rating: true } },
    follows: viewerRelation,
    favorites: viewerRelation,
    _count: { select: { reviews: true, follows: true } },
  } satisfies Prisma.RestaurantInclude;
}
export type RestaurantRecord = Prisma.RestaurantGetPayload<{ include: ReturnType<typeof restaurantInclude> }>;
export function restaurantDto(restaurant: RestaurantRecord) {
  const { reviews, follows, favorites, _count, paymentDetails: _details, paymentQrUrl: _qr, paymentInstructions: _instructions,
    paymentRecipient: _recipient, ownerId: _owner, demoOrdersEnabled: _demo, nextDemoOrderAt: _next, demoOrderVersion: _version,
    onboardingCompleted: _onboarding, locationConfirmed: _locationConfirmed, ...rest } = restaurant;
  return { ...rest, minOrder: restaurant.workspaceEnabled ? new Prisma.Decimal(0) : restaurant.minOrder,
    deliveryIncluded: restaurant.workspaceEnabled && restaurant.deliveryFee.gt(0),
    isOpen: restaurantAcceptsCheckout(restaurant), coverUrl: restaurantMediaUrl(restaurant.coverUrl),
    logoUrl: restaurantMediaUrl(restaurant.logoUrl), galleryUrls: [...new Set(restaurant.galleryUrls)], rating: reviews.length ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length : null, reviewCount: _count.reviews, followerCount: _count.follows, isFollowing: follows.length > 0, isFavorite: favorites.length > 0, cardPaymentAvailable: cardTransferAvailable(restaurant) };
}
export function postInclude(userId?: string) {
  return {
    restaurant: { include: restaurantInclude(userId) }, dish: true,
    media: { orderBy: { sortOrder: 'asc' as const } },
    likes: { where: { userId: userId ?? '__guest__' }, select: { userId: true } },
    _count: { select: { likes: true, comments: true } },
  } satisfies Prisma.PostInclude;
}
export type PostRecord = Prisma.PostGetPayload<{ include: ReturnType<typeof postInclude> }>;
export function postDto(post: PostRecord) {
  const { likes, _count, restaurant, dish, published: _published, ...rest } = post;
  return { ...rest, dish: dish && dishDto(dish, restaurant), restaurant: restaurantDto(restaurant), isLiked: likes.length > 0, likeCount: _count.likes, commentCount: _count.comments };
}
export const commentUserSelect = { id: true, name: true, username: true, avatarUrl: true } as const;
