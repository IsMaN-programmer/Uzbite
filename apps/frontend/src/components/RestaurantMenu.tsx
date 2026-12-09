import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { RestaurantDetail, RestaurantMenuDish } from '@uzbite/shared';
import { useApp } from '../context/AppContext';
import { api, friendlyError, money } from '../lib/api';
import { dishArtwork } from '../lib/catalogArtwork';
import { categoryLabel } from '../lib/discovery';
import { useCopy } from './AccountPrimitives';
import { Icon } from './icons/Icon';
import { EmptyState } from './UI';

export function RestaurantMenu({ restaurant, category, queryKey }: {
  restaurant: RestaurantDetail;
  category: string;
  queryKey: QueryKey;
}) {
  const { language, t } = useApp();
  const c = useCopy();
  const dishes = restaurant.dishes.filter(dish => !category || dish.categoryId === category);
  if (!dishes.length) return <EmptyState title={category ? t('noResults') : t('empty')}/>;

  const categoryOrder = new Map(restaurant.categories.map((item, index) => [item.id, index]));
  const likes = new Map<string, number>();
  const dishVideos = new Map<string, string>();
  for (const post of restaurant.posts) {
    const dishId = post.dish?.id;
    if (!dishId) continue;
    if (!category) likes.set(dishId, (likes.get(dishId) ?? 0) + post.likeCount);
    if (!dishVideos.has(dishId) && post.media.some(media => media.type === 'VIDEO' && media.url?.trim())) {
      dishVideos.set(dishId, post.id);
    }
  }
  dishes.sort((a, b) => {
    const favoritesFirst = Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite));
    const mostPopular = !category
      ? Number(b.isAvailable) - Number(a.isAvailable) || (likes.get(b.id) ?? 0) - (likes.get(a.id) ?? 0)
      : 0;
    return favoritesFirst || mostPopular
      || (categoryOrder.get(a.categoryId) ?? categoryOrder.size) - (categoryOrder.get(b.categoryId) ?? categoryOrder.size);
  });

  const selected = restaurant.categories.find(item => item.id === category);
  const title = selected ? categoryLabel(selected.name, language) : c('Все блюда', 'Barcha taomlar', 'All dishes');

  return <div className="restaurant-menu-section">
    <h2 className="restaurant-menu-title">{title}</h2>
    <div className="restaurant-menu">
      {dishes.map(dish => <RestaurantDishCard key={dish.id} dish={dish} isOpen={restaurant.isOpen} videoPostId={dishVideos.get(dish.id)} queryKey={queryKey}/>)}
    </div>
  </div>;
}

function RestaurantDishCard({ dish, isOpen, videoPostId, queryKey }: {
  dish: RestaurantMenuDish;
  isOpen: boolean;
  videoPostId?: string;
  queryKey: QueryKey;
}) {
  const { t, language, cart, addItem, notify } = useApp();
  const c = useCopy();
  const navigate = useNavigate();
  const client = useQueryClient();
  const imageUrl = dishArtwork(dish);
  const photo = <img src={imageUrl} alt="" className="restaurant-dish-photo" loading="lazy" width="570" height="400"/>;
  const inCart = cart.some(item => item.dishId === dish.id);
  const isFavorite = dish.isFavorite === true;
  const favorite = useMutation({
    mutationFn: async (next: boolean) => {
      const { data } = await api.put<{ data: { isFavorite: boolean } }>('/dishes/' + encodeURIComponent(dish.id) + '/favorite', { favorite: next });
      return data.data;
    },
    onSuccess: async ({ isFavorite }) => {
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData<RestaurantDetail>(queryKey, current => current && {
        ...current,
        dishes: current.dishes.map(item => item.id === dish.id ? { ...item, isFavorite } : item),
      });
      void client.invalidateQueries({ queryKey, exact: true });
    },
    onError: error => notify(friendlyError(error)),
  });

  return <article className="restaurant-dish">
    <div className="restaurant-dish-media">
      {videoPostId ? <Link to={'/feed?post=' + encodeURIComponent(videoPostId)} className="restaurant-dish-video"
        aria-label={c('Смотреть видео', 'Videoni ko‘rish', 'Watch video') + ' · ' + dish.name}>{photo}</Link> : photo}
      <button type="button" className="restaurant-dish-like" aria-label={t('like') + ' · ' + dish.name}
        aria-pressed={isFavorite} aria-busy={favorite.isPending} disabled={favorite.isPending}
        onClick={() => favorite.mutate(!isFavorite)}>
        <Icon name="heart" size={17} strokeWidth={2.2} filled={isFavorite}/>
      </button>
    </div>
    <div className="restaurant-dish-body">
      <h3>{dish.name}</h3>
      {!dish.isAvailable && <small className="restaurant-dish-unavailable">{t('unavailable')}</small>}
      <div className="restaurant-dish-order">
        <strong>{money(dish.price, language)} <span>{c('сум', 'so‘m', 'UZS')}</span></strong>
        <button type="button" disabled={!inCart && (!dish.isAvailable || !isOpen)}
          aria-label={t(inCart ? 'viewCart' : 'add') + ' · ' + dish.name}
          onClick={() => { if (inCart) navigate('/orders'); else addItem({ ...dish, imageUrl }); }}>
          <Icon name={inCart ? 'check' : 'plus'} size={20} strokeWidth={2}/>
        </button>
      </div>
    </div>
  </article>;
}
