import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { FEED_DISH_QUERY_MAX } from '@uzbite/shared';
import { db } from '../config/database.js';
import { assert } from '../utils/errors.js';
import { jsonValue } from '../utils/serialize.js';
import { dishDto, postDto, postInclude, restaurantDto, restaurantInclude, commentUserSelect, storefrontPost, storefrontRestaurant } from '../services/catalog.js';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/security.js';
import { ioEvent } from '../services/realtime.js';
import { paginationSchema, pageMetadata } from '../utils/pagination.js';
import { notificationDto } from '../services/notifications.js';
import { deliveryAddressForUser, deliveryEstimateFor } from '../services/delivery.js';
import { discoverRestaurants, discoveryQuery } from '../services/restaurant-discovery.js';
import { matchFeedDishVideo, parseFeedDishQuery } from '../services/feed-dish-matching.js';
import { commentSchema } from '../utils/validators.js';

export const catalogRouter = Router();
const feedDishSearchBody = z.object({ query: z.string().trim().min(1).max(FEED_DISH_QUERY_MAX) }).strict();
const feedPost = {
  ...storefrontPost,
  media: { some: { type: 'VIDEO', url: { not: '' } } },
  OR: [
    { media: { some: { type: 'IMAGE', url: { not: '' } } } },
    { dish: { imageUrl: { not: '' } } },
  ],
} satisfies Prisma.PostWhereInput;
catalogRouter.get('/restaurants', async (req, res) => {
  const input = discoveryQuery.parse(req.query);
  const userId = req.user?.id;
  const [result, delivery] = await Promise.all([discoverRestaurants(input, userId), deliveryAddressForUser(userId)]);
  const items = result.items.map(restaurant => ({ ...restaurant, deliveryEstimate: deliveryEstimateFor(restaurant, delivery.address) }));
  res.json({ data: jsonValue({ ...result, items }) });
});
catalogRouter.get('/categories', async (_req, res) => {
  const items = await db.restaurantCategory.findMany({ where: { restaurant: storefrontRestaurant }, distinct: ['name'], select: { name: true }, orderBy: { name: 'asc' } });
  res.json({ data: items.map(item => item.name) });
});
catalogRouter.get('/restaurant-media/:id', async (req, res) => {
  const id = z.string().regex(/^[a-z0-9]{1,100}$/i).parse(req.params.id);
  const reference = 'media:' + id;
  const media = await db.restaurantMedia.findFirst({
    where: { id, restaurant: { AND: [storefrontRestaurant, { OR: [
      { coverUrl: reference },
      { logoUrl: reference },
      { dishes: { some: { isArchived: false, imageUrl: reference } } },
      { publications: { some: { publishedAt: { not: null }, mediaRef: reference } } },
    ] }] } },
    select: { mimeType: true, content: true },
  });
  assert(media, 404, 'NOT_FOUND', 'Файл не найден');
  const content = Buffer.from(media.content);
  res.set({ 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' }).type(media.mimeType);
  const range = req.range(content.length, { combine: true });
  if (range === -1) {
    res.status(416).set('Content-Range', 'bytes */' + content.length).end();
    return;
  }
  if (Array.isArray(range) && range.type === 'bytes' && range.length === 1) {
    const [{ start, end }] = range;
    res.status(206).set('Content-Range', `bytes ${start}-${end}/${content.length}`).send(content.subarray(start, end + 1));
    return;
  }
  res.send(content);
});
catalogRouter.get('/restaurants/:id', async (req, res) => {
  const id = req.params.id as string;
  const userId = req.user?.id;
  const restaurant = await db.restaurant.findFirst({
    where: { AND: [storefrontRestaurant, { OR: [{ id }, { slug: id }] }] },
    include: {
      ...restaurantInclude(userId),
      categories: { orderBy: { sortOrder: 'asc' } },
      dishes: {
        where: { isArchived: false },
        orderBy: { name: 'asc' },
        include: { favorites: { where: { userId: userId ?? '__guest__' }, select: { userId: true } } },
      },
      posts: { where: { published: true }, include: postInclude(userId), orderBy: { createdAt: 'desc' } },
    },
  });
  assert(restaurant, 404, 'NOT_FOUND', 'Ресторан не найден');
  const { categories, dishes, posts, ...summary } = restaurant;
  const [reviews, delivery] = await Promise.all([
    db.review.findMany({ where: { restaurantId: restaurant.id }, include: { user: { select: commentUserSelect } }, orderBy: { createdAt: 'desc' }, take: 50 }),
    deliveryAddressForUser(userId),
  ]);
  res.json({ data: jsonValue({
    ...restaurantDto(summary),
    categories,
    dishes: dishes.map(({ favorites, ...dish }) => ({ ...dishDto(dish, restaurant), isFavorite: favorites.length > 0 })),
    deliveryEstimate: deliveryEstimateFor({ ...restaurant, isOpen: restaurantDto(summary).isOpen }, delivery.address),
    posts: posts.map(postDto),
    reviews: reviews.map(review => ({ ...review, verified: true })),
  }) });
});
catalogRouter.get('/feed', async (req, res) => {
  const { page, pageSize } = paginationSchema.parse(req.query);
  const following = req.query.following === 'true';
  const where = { ...feedPost, ...(following ? { restaurant: { ...storefrontRestaurant, follows: { some: { userId: req.user?.id ?? '__guest__' } } } } : {}) };
  const [items, total] = await Promise.all([db.post.findMany({ where, include: postInclude(req.user?.id), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }), db.post.count({ where })]);
  res.json({ data: jsonValue({ items: items.map(postDto), page, pageSize, total, hasMore: page * pageSize < total }) });
});
catalogRouter.post('/feed/dish-search', requireAuth, rateLimit('feed-dish-search', 60, 300), async (req, res) => {
  const { query } = feedDishSearchBody.parse(req.body);
  const phrase = parseFeedDishQuery(query);
  if (!phrase.terms.length) {
    res.json({ data: null });
    return;
  }

  const dishes = await db.dish.findMany({
    where: { isArchived: false, isAvailable: true, restaurant: { ...storefrontRestaurant, isOpen: true }, posts: { some: feedPost } },
    select: {
      name: true,
      description: true,
      price: true,
      category: { select: { name: true } },
      posts: { where: feedPost, select: { id: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 },
    },
    orderBy: { id: 'asc' },
  });
  const match = matchFeedDishVideo(phrase, dishes.flatMap(({ posts, category, price, name, description }) =>
    posts[0] ? [{ postId: posts[0].id, name, description, category: category.name, price: price.toNumber() }] : []
  ));
  const post = match && await db.post.findFirst({
    where: { id: match.postId, ...feedPost, restaurant: { ...storefrontRestaurant, isOpen: true }, dish: { isArchived: false, isAvailable: true } },
    include: postInclude(req.user?.id),
  });
  res.json({ data: post && match ? jsonValue({ post: postDto(post), kind: match.kind }) : null });
});
catalogRouter.get('/posts/:id', async (req, res) => {
  const post = await db.post.findUnique({ where: { id: req.params.id as string, ...storefrontPost }, include: postInclude(req.user?.id) });
  assert(post, 404, 'NOT_FOUND', 'Публикация не найдена');
  res.json({ data: jsonValue(postDto(post)) });
});
catalogRouter.post('/posts/:id/view', requireAuth, rateLimit('post-view', 180, 300), async (req, res) => {
  const postId = req.params.id as string;
  const post = await db.post.findUnique({ where: { id: postId, ...storefrontPost }, select: { restaurantPublicationId: true } });
  assert(post, 404, 'NOT_FOUND', 'Публикация не найдена');
  if (post.restaurantPublicationId) {
    const tashkentDate = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
    await db.postView.createMany({ data: { postId, userId: req.user!.id, day: new Date(tashkentDate) }, skipDuplicates: true });
  }
  res.status(204).end();
});
catalogRouter.put('/posts/:id/like', requireAuth, rateLimit('social', 240, 300), async (req, res) => {
  const { liked } = z.object({ liked: z.boolean() }).strict().parse(req.body);
  const postId = req.params.id as string;
  assert(await db.post.findUnique({ where: { id: postId, ...storefrontPost }, select: { id: true } }), 404, 'NOT_FOUND', 'Публикация не найдена');
  if (liked) await db.like.upsert({ where: { userId_postId: { userId: req.user!.id, postId } }, create: { userId: req.user!.id, postId }, update: {} });
  else await db.like.deleteMany({ where: { userId: req.user!.id, postId } });
  res.json({ data: { isLiked: liked, likeCount: await db.like.count({ where: { postId } }) } });
});
catalogRouter.put('/restaurants/:id/follow', requireAuth, rateLimit('social', 240, 300), async (req, res) => {
  const { following } = z.object({ following: z.boolean() }).strict().parse(req.body);
  const restaurantId = req.params.id as string;
  assert(await db.restaurant.findUnique({ where: { id: restaurantId, ...storefrontRestaurant }, select: { id: true } }), 404, 'NOT_FOUND', 'Ресторан не найден');
  if (following) await db.follow.upsert({ where: { userId_restaurantId: { userId: req.user!.id, restaurantId } }, create: { userId: req.user!.id, restaurantId }, update: {} });
  else await db.follow.deleteMany({ where: { userId: req.user!.id, restaurantId } });
  res.json({ data: { isFollowing: following, followerCount: await db.follow.count({ where: { restaurantId } }) } });
});
catalogRouter.put('/restaurants/:id/favorite', requireAuth, rateLimit('social', 240, 300), async (req, res) => {
  const { favorite } = z.object({ favorite: z.boolean() }).strict().parse(req.body);
  const restaurantId = req.params.id as string;
  assert(await db.restaurant.findUnique({ where: { id: restaurantId, ...storefrontRestaurant }, select: { id: true } }), 404, 'NOT_FOUND', 'Ресторан не найден');
  const key = { userId: req.user!.id, restaurantId };
  if (favorite) await db.restaurantFavorite.createMany({ data: key, skipDuplicates: true });
  else await db.restaurantFavorite.deleteMany({ where: key });
  res.json({ data: { isFavorite: favorite } });
});
catalogRouter.put('/dishes/:id/favorite', requireAuth, rateLimit('social', 240, 300), async (req, res) => {
  const { favorite } = z.object({ favorite: z.boolean() }).strict().parse(req.body);
  const dishId = req.params.id as string;
  assert(await db.dish.findUnique({ where: { id: dishId, isArchived: false, restaurant: storefrontRestaurant }, select: { id: true } }), 404, 'NOT_FOUND', 'Блюдо не найдено');
  const key = { userId: req.user!.id, dishId };
  if (favorite) await db.dishFavorite.createMany({ data: key, skipDuplicates: true });
  else await db.dishFavorite.deleteMany({ where: key });
  res.json({ data: { isFavorite: favorite } });
});
catalogRouter.get('/posts/:id/comments', async (req, res) => {
  const { page, pageSize } = paginationSchema.parse(req.query);
  const postId = req.params.id as string;
  assert(await db.post.findUnique({ where: { id: postId, ...storefrontPost }, select: { id: true } }), 404, 'NOT_FOUND', 'Публикация не найдена');
  const where = { postId, parentId: null };
  const [items, total] = await Promise.all([
    db.comment.findMany({ where, include: { user: { select: commentUserSelect }, replies: { include: { user: { select: commentUserSelect } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
    db.comment.count({ where }),
  ]);
  res.json({ data: items, pagination: pageMetadata(page, pageSize, total) });
});
catalogRouter.post('/posts/:id/comments', requireAuth, rateLimit('comments', 30, 300), async (req, res) => {
  const { text, parentId } = z.object({ text: commentSchema.min(1), parentId: z.string().min(1).max(100).optional() }).strict().parse(req.body);
  const postId = req.params.id as string;
  assert(await db.post.findUnique({ where: { id: postId, ...storefrontPost }, select: { id: true } }), 404, 'NOT_FOUND', 'Публикация не найдена');
  const parent = parentId ? await db.comment.findUnique({ where: { id: parentId } }) : null;
  if (parentId) assert(parent && parent.postId === postId && !parent.parentId, 400, 'INVALID_REPLY', 'Ответ должен относиться к комментарию этой публикации');
  const { comment, notification, language } = await db.$transaction(async tx => {
    const created = await tx.comment.create({ data: { userId: req.user!.id, postId, text, parentId }, include: { user: { select: commentUserSelect } } });
    const notice = parent && parent.userId !== req.user!.id ? await tx.notification.create({ data: { userId: parent.userId, type: 'COMMENT_REPLY', title: 'Новый ответ', body: `${created.user.name} ответил на ваш комментарий`, link: `/feed?post=${postId}`, metadata: { authorName: created.user.name, postId } } }) : null;
    const settings = notice ? await tx.userSettings.findUnique({ where: { userId: notice.userId } }) : null;
    return { comment: created, notification: notice, language: settings?.language };
  });
  if (notification) ioEvent(`user:${notification.userId}`, 'notification', notificationDto(notification, language));
  ioEvent(`post:${postId}`, 'comment:created', { postId, comment });
  res.status(201).json({ data: comment });
});
catalogRouter.patch('/posts/:id/comments/:commentId', requireAuth, rateLimit('comments', 30, 300), async (req, res) => {
  const { text } = z.object({ text: commentSchema.min(1) }).strict().parse(req.body);
  const postId = req.params.id as string;
  const comment = await db.comment.update({
    where: { id: req.params.commentId as string, postId, userId: req.user!.id },
    data: { text }, include: { user: { select: commentUserSelect } },
  });
  ioEvent(`post:${postId}`, 'comment:updated', { postId, comment });
  res.json({ data: comment });
});
catalogRouter.delete('/posts/:id/comments/:commentId', requireAuth, rateLimit('comments', 30, 300), async (req, res) => {
  const postId = req.params.id as string;
  const comment = await db.comment.delete({ where: { id: req.params.commentId as string, postId, userId: req.user!.id } });
  ioEvent(`post:${postId}`, 'comment:deleted', { postId, commentId: comment.id });
  res.json({ data: { deleted: true } });
});
catalogRouter.post('/restaurants/:id/reviews', requireAuth, rateLimit('reviews', 20, 3600), async (req, res) => {
  const input = z.object({ orderId: z.string().min(1).max(100), rating: z.number().int().min(1).max(5), text: commentSchema.default('') }).strict().parse(req.body);
  const order = await db.order.findUnique({ where: { id: input.orderId } });
  assert(order && order.userId === req.user!.id && order.restaurantId === req.params.id, 404, 'NOT_FOUND', 'Заказ не найден');
  assert(order.status === 'DELIVERED', 403, 'REVIEW_NOT_ALLOWED', 'Оставить отзыв можно только после доставки заказа');
  const review = await db.review.create({ data: { ...input, userId: req.user!.id, restaurantId: order.restaurantId }, include: { user: { select: commentUserSelect } } });
  ioEvent(`user:${order.userId}`, 'order:reviewed', { orderId: order.id, restaurantId: order.restaurantId });
  res.status(201).json({ data: { ...review, verified: true } });
});
