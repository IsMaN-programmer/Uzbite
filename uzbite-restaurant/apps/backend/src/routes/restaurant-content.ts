import type { Response, Router } from 'express';
import { z } from 'zod';
import { db } from '../config/database.js';
import { rateLimit } from '../middleware/security.js';
import { askRestaurantAssistant, restaurantStatistics } from '../services/restaurant-insights.js';
import { allowRestaurantRole, inRestaurantTransaction, logRestaurantAction, type BranchAccess, type RestaurantDb } from '../services/restaurant-workspace.js';
import { assert } from '../utils/errors.js';
import { publicationDetails } from '../services/publication-metrics.js';

const id = z.string().trim().min(1).max(100);
const name = z.string().trim().min(2).max(100);
const mediaRef = z.string().trim().max(140);
const mediaMime = z.enum(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']);
const mimeMatches: Record<z.infer<typeof mediaMime>, (buffer: Buffer) => boolean> = {
  'image/jpeg': buffer => buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
  'image/png': buffer => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  'image/webp': buffer => buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP',
  'video/mp4': buffer => buffer.toString('ascii', 4, 8) === 'ftyp',
  'video/webm': buffer => buffer.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163])),
};
const demoImages = new Set(['demo/plov.jpg', 'demo/samsa.jpg', 'demo/salad.png', 'demo/tea.png', 'demo/burger.jpg', 'demo/cover.jpg']);
const maxUpload = 8 * 1024 * 1024;

export async function verifyMedia(tx: RestaurantDb, restaurantId: string, ref: string, kind: 'IMAGE' | 'VIDEO') {
  if (kind === 'IMAGE' && (!ref || demoImages.has(ref))) return;
  const parsed = /^media:([a-z0-9]+)$/i.exec(ref);
  const media = parsed ? await tx.restaurantMedia.findFirst({ where: { id: parsed[1], restaurantId }, select: { mimeType: true } }) : null;
  assert(media && media.mimeType.startsWith(kind === 'IMAGE' ? 'image/' : 'video/'), 400, 'MEDIA_INVALID', 'Выберите файл подходящего формата из этого филиала');
}

const grams = z.number().min(0).max(99999.99).multipleOf(0.01).nullish();
const dishInput = z.object({
  caloriesKcal: z.number().int().min(0).max(999999).nullish(),
  proteinGrams: grams, fatGrams: grams, carbsGrams: grams,
  isAvailable: z.boolean().optional(),
  video: z.object({ id: id.optional(), mediaRef: mediaRef.optional(), publish: z.boolean() }).strict().optional(),
  name, categoryId: id, description: z.string().trim().max(600),
  price: z.number().int().min(1).max(10_000_000), weightGrams: z.number().int().min(1).max(50_000).nullable(), imageUrl: mediaRef,
}).strict();
const postInput = z.object({
  title: name, caption: z.string().trim().min(2).max(800), dishId: id.nullable(), mediaRef,
  mediaType: z.enum(['IMAGE', 'VIDEO']), publish: z.boolean(),
}).strict();

// Save the dish and its selected feed video in the same transaction.
async function saveDishVideo(tx: RestaurantDb, access: BranchAccess, dish: { id: string; name: string; description: string },
  video: z.infer<typeof dishInput>['video']) {
  if (!video) return;
  const restaurantId = access.branch.id;
  const current = video.id ? await tx.restaurantPublication.findFirst({
    where: { id: video.id, restaurantId, dishId: dish.id, mediaType: 'VIDEO' },
  }) : null;
  if (video.id) assert(current, 404, 'NOT_FOUND', 'Видео не найдено у этого блюда');
  const ref = video.mediaRef ?? current?.mediaRef;
  assert(ref, 400, 'MEDIA_INVALID', 'Добавьте видео');
  await verifyMedia(tx, restaurantId, ref, 'VIDEO');
  const publishedAt = video.publish ? current?.publishedAt ?? new Date() : null;
  if (current) {
    await tx.restaurantPublication.update({ where: { id: current.id }, data: { publishedAt, mediaRef: ref } });
  } else {
    await tx.restaurantPublication.create({ data: { restaurantId, dishId: dish.id, mediaType: 'VIDEO',
      title: dish.name, caption: dish.description || dish.name, mediaRef: ref, publishedAt } });
  }
  await logRestaurantAction(tx, restaurantId, access.actor, video.publish ? 'POST_PUBLISHED' : 'POST_DRAFT', dish.name);
}

export function registerRestaurantContent(router: Router, current: (res: Response) => BranchAccess) {
  router.post('/media', rateLimit('restaurant-media', 18, 900), async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const { mimeType, content } = z.object({
      mimeType: mediaMime,
      content: z.string().min(16).max(Math.ceil(maxUpload / 3) * 4),
    }).strict().parse(req.body);
    const buffer = Buffer.from(content, 'base64');
    assert(buffer.length <= maxUpload && buffer.toString('base64') === content && mimeMatches[mimeType](buffer),
      400, 'MEDIA_INVALID', 'Нужен файл JPG, PNG, WebP, MP4 или WebM до 8 МБ');
    const media = await inRestaurantTransaction(async tx => {
      const used = await tx.restaurantMedia.aggregate({ where: { restaurantId: access.branch.id }, _sum: { size: true } });
      assert((used._sum.size ?? 0) + buffer.length <= 128 * 1024 * 1024, 409, 'MEDIA_LIMIT', 'Филиал достиг лимита файлов 128 МБ');
      return tx.restaurantMedia.create({
        data: { restaurantId: access.branch.id, mimeType, size: buffer.length, content: buffer },
        select: { id: true },
      });
    });
    res.status(201).json({ data: { ref: 'media:' + media.id, kind: mimeType.startsWith('image/') ? 'IMAGE' : 'VIDEO' } });
  });

  router.get('/media/:mediaId', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
    const media = await db.restaurantMedia.findFirst({ where: { id: id.parse(req.params.mediaId), restaurantId: access.branch.id } });
    assert(media, 404, 'NOT_FOUND', 'Файл не найден');
    res.json({ data: { src: 'data:' + media.mimeType + ';base64,' + Buffer.from(media.content).toString('base64') } });
  });

  router.post('/categories', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const body = z.object({ name }).strict().parse(req.body);
    const category = await inRestaurantTransaction(async tx => {
      const where = { restaurantId: access.branch.id };
      const { _max } = await tx.restaurantCategory.aggregate({ where, _max: { sortOrder: true } });
      return tx.restaurantCategory.create({ data: { ...body, ...where, sortOrder: (_max.sortOrder ?? -1) + 1 } });
    });
    res.status(201).json({ data: { id: category.id } });
  });

  router.patch('/categories/:categoryId', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const body = z.object({ name }).strict().parse(req.body);
    const ret = await db.restaurantCategory.updateMany({ where: { id: id.parse(req.params.categoryId), restaurantId: access.branch.id }, data: body });
    assert(ret.count, 404, 'NOT_FOUND', 'Категория не найдена');
    res.json({ data: true });
  });

  router.delete('/categories/:categoryId', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const where = { id: id.parse(req.params.categoryId), restaurantId: access.branch.id };
    await inRestaurantTransaction(async tx => {
      const category = await tx.restaurantCategory.findFirst({ where, select: { _count: { select: { dishes: true } } } });
      assert(category, 404, 'NOT_FOUND', 'Категория не найдена');
      assert(!category._count.dishes, 409, 'CATEGORY_USED', 'Можно удалить только пустую категорию. Перенесите блюда в другую категорию');
      await tx.restaurantCategory.deleteMany({ where });
    });
    res.json({ data: true });
  });

  router.post('/dishes', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const { video, ...input } = dishInput.parse(req.body);
    const restaurantId = access.branch.id;
    const dish = await inRestaurantTransaction(async tx => {
      assert(await tx.restaurantCategory.findFirst({ where: { id: input.categoryId, restaurantId }, select: { id: true } }), 404, 'NOT_FOUND', 'Категория не найдена');
      await verifyMedia(tx, restaurantId, input.imageUrl, 'IMAGE');
      const created = await tx.dish.create({ data: { restaurantId, ...input } });
      await saveDishVideo(tx, access, created, video);
      await logRestaurantAction(tx, restaurantId, access.actor, 'DISH_CREATED', created.name);
      return created;
    });
    res.status(201).json({ data: { id: dish.id } });
  });

  router.patch('/dishes/:dishId', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const { video, ...input } = dishInput.parse(req.body);
    const restaurantId = access.branch.id;
    await inRestaurantTransaction(async tx => {
      assert(await tx.restaurantCategory.findFirst({ where: { id: input.categoryId, restaurantId }, select: { id: true } }), 404, 'NOT_FOUND', 'Категория не найдена');
      await verifyMedia(tx, restaurantId, input.imageUrl, 'IMAGE');
      const dishId = id.parse(req.params.dishId);
      const result = await tx.dish.updateMany({ where: { id: dishId, restaurantId, isArchived: false },
        data: { ...input, ...(input.isAvailable !== undefined ? { stopUntil: null, stopReason: null } : {}) } });
      assert(result.count, 404, 'NOT_FOUND', 'Блюдо не найдено');
      await saveDishVideo(tx, access, { ...input, id: dishId }, video);
      await logRestaurantAction(tx, restaurantId, access.actor, 'DISH_UPDATED', input.name);
    });
    res.json({ data: true });
  });

  router.post('/dishes/:dishId/availability', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER', 'OPERATOR');
    const { available, minutes, detail } = z.object({
      available: z.boolean(), minutes: z.number().int().min(5).max(10080).optional(), detail: z.string().trim().max(140).optional(),
    }).strict().parse(req.body);
    const restaurantId = access.branch.id;
    await inRestaurantTransaction(async tx => {
      const where = { id: id.parse(req.params.dishId), restaurantId, isArchived: false };
      const dish = await tx.dish.findFirst({ where, select: { id: true, name: true } });
      assert(dish, 404, 'NOT_FOUND', 'Блюдо не найдено');
      await tx.dish.update({ where: { id: dish.id }, data: {
        isAvailable: available, stopUntil: !available && minutes ? new Date(Date.now() + minutes * 60_000) : null,
        stopReason: available ? null : detail || null,
      } });
      await logRestaurantAction(tx, restaurantId, access.actor, available ? 'DISH_RESUMED' : 'DISH_STOPPED', dish.name);
    });
    res.json({ data: true });
  });

  router.delete('/dishes/:dishId', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const restaurantId = access.branch.id;
    await inRestaurantTransaction(async tx => {
      const dish = await tx.dish.findFirst({ where: { id: id.parse(req.params.dishId), restaurantId }, select: { id: true, name: true, isArchived: true } });
      assert(dish, 404, 'NOT_FOUND', 'Блюдо не найдено');
      if (dish.isArchived) return;
      await tx.dish.update({ where: { id: dish.id }, data: { isArchived: true, isAvailable: false, stopUntil: null } });
      await logRestaurantAction(tx, restaurantId, access.actor, 'DISH_ARCHIVED', dish.name);
    });
    res.json({ data: true });
  });

  async function savePost(access: BranchAccess, input: z.infer<typeof postInput>, publicationId?: string) {
    const restaurantId = access.branch.id;
    return inRestaurantTransaction(async tx => {
      await verifyMedia(tx, restaurantId, input.mediaRef, input.mediaType);
      if (input.dishId) {
        assert(await tx.dish.findFirst({ where: { id: input.dishId, restaurantId, isArchived: false }, select: { id: true } }), 404, 'NOT_FOUND', 'Выбранное блюдо не найдено');
      }
      const old = publicationId ? await tx.restaurantPublication.findFirst({ where: { id: publicationId, restaurantId } }) : null;
      if (publicationId) assert(old, 404, 'NOT_FOUND', 'Публикация не найдена');
      const { publish, ...post } = input;
      const payload = { ...post, publishedAt: publish ? old?.publishedAt ?? new Date() : null };
      const saved = old
        ? await tx.restaurantPublication.update({ where: { id: old.id }, data: payload })
        : await tx.restaurantPublication.create({ data: { ...payload, restaurantId } });
      await logRestaurantAction(tx, restaurantId, access.actor, publish ? 'POST_PUBLISHED' : 'POST_DRAFT', post.title);
      return saved.id;
    });
  }

  router.post('/publications', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    res.status(201).json({ data: { id: await savePost(access, postInput.parse(req.body)) } });
  });

  router.patch('/publications/:publicationId', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    res.json({ data: { id: await savePost(access, postInput.parse(req.body), id.parse(req.params.publicationId)) } });
  });

  router.delete('/publications/:publicationId', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const where = { id: id.parse(req.params.publicationId), restaurantId: access.branch.id };
    await inRestaurantTransaction(async tx => {
      const post = await tx.restaurantPublication.findFirst({ where, select: { publishedAt: true, _count: { select: { orders: true } } } });
      assert(post, 404, 'NOT_FOUND', 'Публикация не найдена');
      assert(!post.publishedAt && !post._count.orders, 409, 'POST_IN_USE', 'Снимите публикацию с витрины. История заказов остаётся в статистике');
      await tx.restaurantPublication.deleteMany({ where });
    });
    res.json({ data: true });
  });

  router.put('/reviews/:reviewId/reply', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const { reply } = z.object({ reply: z.string().trim().min(3).max(600) }).strict().parse(req.body);
    const result = await db.review.updateMany({
      where: { id: id.parse(req.params.reviewId), restaurantId: access.branch.id },
      data: { reply, repliedAt: new Date() },
    });
    assert(result.count, 404, 'NOT_FOUND', 'Отзыв не найден');
    res.json({ data: true });
  });

  router.get('/publications/:publicationId/statistics', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const publicationId = id.parse(req.params.publicationId);
    const publication = await db.restaurantPublication.findFirst({ where: {
      id: publicationId, restaurantId: access.branch.id, publishedAt: { not: null }, mediaType: 'VIDEO',
    }, select: { id: true } });
    assert(publication, 404, 'NOT_FOUND', 'Видео не найдено');
    res.json({ data: await publicationDetails(access.branch.id, publication.id) });
  });

  router.get('/statistics', async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const days = z.coerce.number().int().min(1).max(365).default(7).parse(req.query.days);
    res.json({ data: await restaurantStatistics(access.branch.id, days) });
  });

  router.post('/assistant', rateLimit('restaurant-assistant', 45, 300), async (req, res) => {
    const access = current(res);
    allowRestaurantRole(access, 'OWNER', 'MANAGER');
    const { question, language } = z.object({ question: z.string().trim().min(3).max(400), language: z.enum(['ru', 'uz']).default('ru') }).strict().parse(req.body);
    res.json({ data: await askRestaurantAssistant(access.branch.id, question, language) });
  });
}
