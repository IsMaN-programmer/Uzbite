import { db } from '../config/database.js';
import { env } from '../config/env.js';
import type { RestaurantPublicationDetails } from '@uzbite/shared';

type Metrics = { id: string; views: number; likes: number; comments: number };

export async function publicationMetrics(restaurantId: string, from?: string) {
  if (env.UZBITE_SHARED_WORKSPACE !== 'true') return new Map<string, Metrics>();
  const rows = await db.$queryRaw<Metrics[]>`
    SELECT p."restaurantPublicationId" AS id,
      (SELECT COUNT(*) FROM "PostView" v WHERE v."postId" = p.id AND (${from ?? null}::date IS NULL OR v.day >= ${from ?? null}::date))::int AS views,
      (SELECT COUNT(*) FROM "Like" l WHERE l."postId" = p.id)::int AS likes,
      (SELECT COUNT(*) FROM "Comment" c WHERE c."postId" = p.id)::int AS comments
    FROM "Post" p WHERE p."restaurantId" = ${restaurantId} AND p."restaurantPublicationId" IS NOT NULL
  `;
  return new Map(rows.map(row => [row.id, row]));
}

export async function publicationDetails(restaurantId: string, publicationId: string): Promise<RestaurantPublicationDetails> {
  if (env.UZBITE_SHARED_WORKSPACE !== 'true') return { series: [], comments: [] };
  const today = new Date();
  const days = Array.from({ length: 14 }, (_, index) =>
    new Date(today.getTime() + 5 * 3_600_000 - (13 - index) * 86_400_000).toISOString().slice(0, 10));
  const [views, comments] = await Promise.all([
    db.$queryRaw<Array<{ date: string; value: number }>>`
      SELECT v.day::text AS date, COUNT(*)::int AS value
      FROM "PostView" v JOIN "Post" p ON p.id = v."postId"
      WHERE p."restaurantId" = ${restaurantId} AND p."restaurantPublicationId" = ${publicationId} AND p.published
        AND v.day BETWEEN ${days[0]}::date AND ${days.at(-1)}::date
      GROUP BY v.day
    `,
    db.$queryRaw<Array<{ id: string; author: string; text: string; createdAt: Date }>>`
      SELECT c.id, u.name AS author, c.text, c."createdAt"
      FROM "Comment" c JOIN "Post" p ON p.id = c."postId" JOIN "User" u ON u.id = c."userId"
      WHERE p."restaurantId" = ${restaurantId} AND p."restaurantPublicationId" = ${publicationId} AND p.published
      ORDER BY c."createdAt" DESC, c.id DESC LIMIT 6
    `,
  ]);
  const values = new Map(views.map(row => [row.date, row.value]));
  return {
    series: days.map(date => ({ date, value: values.get(date) ?? 0 })),
    comments: comments.map(comment => ({ ...comment, createdAt: comment.createdAt.toISOString() })),
  };
}
