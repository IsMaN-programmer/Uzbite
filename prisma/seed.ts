import 'dotenv/config';
import { CatalogCategory, MediaType, PrismaClient } from '@prisma/client';
import { demoDishCategories, demoDishPortions, demoFeedOrder, demoGalleries, demoGalleryRoot, demoPastaNutrition, demoRestaurants } from '@uzbite/shared/demo-catalog';

const prisma = new PrismaClient();
const photo = (source: number | string, width = 1200) => typeof source === 'number'
  ? `https://images.pexels.com/photos/${source}/pexels-photo-${source}.jpeg?auto=compress&cs=tinysrgb&w=${width}`
  : source;

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEVELOPMENT_SEED !== 'true') {
    throw new Error('Development seed is disabled in production.');
  }

  const orderedRestaurants = [...demoRestaurants].sort((a, b) => demoFeedOrder.indexOf(a.id) - demoFeedOrder.indexOf(b.id));
  for (const [index, entry] of orderedRestaurants.entries()) {
    const { dishes, cover, ...restaurant } = entry;
    const galleryUrls = (demoGalleries[restaurant.id] ?? []).map(image => demoGalleryRoot + image);
    await prisma.restaurant.upsert({
      where: { id: restaurant.id },
      create: { ...restaurant, logoUrl: photo(cover, 160), coverUrl: galleryUrls[0] ?? photo(cover), galleryUrls },
      update: { ...restaurant, logoUrl: photo(cover, 160), coverUrl: galleryUrls[0] ?? photo(cover), galleryUrls },
    });
    for (const [dishIndex, dish] of dishes.entries()) {
      const categoryId = `${restaurant.id}-category-${dish.category}`;
      await prisma.restaurantCategory.upsert({
        where: { id: categoryId },
        create: { id: categoryId, restaurantId: restaurant.id, name: dish.category, sortOrder: dishIndex },
        update: { name: dish.category },
      });
      const dishData = {
        categoryId,
        catalogCategory: demoDishCategories[dish.id] ?? CatalogCategory.OTHER,
        ...demoDishPortions[dish.id],
        name: dish.name,
        description: dish.description,
        price: dish.price,
        imageUrl: photo(dish.photo),
        isAvailable: true,
      };
      await prisma.dish.upsert({
        where: { id: dish.id },
        create: {
          id: dish.id,
          restaurantId: restaurant.id,
          ...dishData,
          ...(dish.id === 'dish-pasta' && demoPastaNutrition),
        },
        update: dishData,
      });
    }

    const postId = `post-${restaurant.id}`;
    const publishedAt = new Date(new Date('2026-11-08T08:00:00Z').getTime() - index * 60_000);
    // Captions disclose stock footage rather than implying it came from a real partner kitchen.
    const isPasta = restaurant.id === 'rest-basilico';
    const isNoodles = restaurant.id === 'rest-mori';
    const hasVideo = isPasta || isNoodles;
    const caption = hasVideo
      ? 'Искусство вкусной еды. Демонстрационный ролик из открытой медиатеки Pexels; не съёмка этого ресторана.'
      : `${dishes[0].name} — найдите своё новое любимое блюдо. Демонстрационная публикация со стоковой фотографией.`;
    await prisma.post.upsert({
      where: { id: postId },
      create: { id: postId, restaurantId: restaurant.id, dishId: dishes[0].id, caption, createdAt: publishedAt },
      update: { caption, createdAt: publishedAt },
    });
    const videoUrl = isPasta
      ? '/media/pasta-making-720p.mp4'
      : '/media/noodles-cooking-720p.mp4';
    await prisma.postMedia.upsert({
      where: { id: `media-${postId}` },
      create: {
        id: `media-${postId}`, postId,
        url: hasVideo ? videoUrl : photo(dishes[0].photo), posterUrl: photo(dishes[0].photo),
        type: hasVideo ? MediaType.VIDEO : MediaType.IMAGE,
        width: hasVideo ? (isPasta ? 720 : 1280) : 1200,
        height: hasVideo ? (isPasta ? 1280 : 720) : 800,
        duration: hasVideo ? (isPasta ? 13 : 28) : null,
        size: hasVideo ? (isPasta ? 3352517 : 10634587) : null,
      },
      update: {
        url: hasVideo ? videoUrl : photo(dishes[0].photo), posterUrl: photo(dishes[0].photo), type: hasVideo ? MediaType.VIDEO : MediaType.IMAGE,
        width: hasVideo ? (isPasta ? 720 : 1280) : 1200, height: hasVideo ? (isPasta ? 1280 : 720) : 800,
        duration: hasVideo ? (isPasta ? 13 : 28) : null, size: hasVideo ? (isPasta ? 3352517 : 10634587) : null,
      },
    });
  }
  console.info(`Seed completed: ${demoRestaurants.length} fictional restaurants, ${demoRestaurants.reduce((sum, restaurant) => sum + restaurant.dishes.length, 0)} dishes. No accounts or payment details were created.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Seed failed');
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
