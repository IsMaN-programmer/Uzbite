import { Link, useLocation } from 'react-router-dom';
import type { RestaurantSummary } from '@uzbite/shared';
import { useApp } from '../context/AppContext';
import { discoveryRestaurantArtwork } from '../lib/catalogArtwork';
import { categoryLabel } from '../lib/discovery';
import { useRestaurantFavorite } from '../lib/restaurant-favorite';
import { Icon } from './icons/Icon';
import { useCopy } from './AccountPrimitives';
import { MapLink } from './RestaurantCard';

export function DiscoveryRestaurantCard({ restaurant, view }: { restaurant: RestaurantSummary; view: 'cards' | 'list' }) {
  const { language, t } = useApp();
  const c = useCopy();
  const favorite = useRestaurantFavorite();
  const location = useLocation();
  const path = '/restaurants/' + encodeURIComponent(restaurant.id);
  const searchState = { discoverySearch: location.search };
  const photo = discoveryRestaurantArtwork(restaurant);
  const cuisine = restaurant.cuisines?.slice(0, 3).map(name => categoryLabel(name, language)).join(' · ');
  const estimate = restaurant.isOpen ? restaurant.deliveryEstimate : null;
  const timing = estimate ? estimate.minMinutes + '–' + estimate.maxMinutes + ' ' + c('мин', 'daq', 'min') : null;
  const estimateHint = c('Примерное время с учётом приготовления и расстояния до выбранного адреса.', 'Tayyorlash va tanlangan manzilgacha masofaga asoslangan taxminiy vaqt.', 'Estimated time including preparation and distance to your selected address.');
  const distance = estimate && new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(estimate.distanceKm) + ' ' + c('км', 'km', 'km');
  const status = restaurant.isOpen ? c('Открыто', 'Ochiq', 'Open') : c('Закрыто', 'Yopiq', 'Closed');
  const openLabel = c('Открыть', 'Ochish', 'Open');
  const isFavorite = restaurant.isFavorite === true;
  const heart = <button
    type="button" className="discovery-favorite" aria-label={t('favorites') + ' · ' + restaurant.name}
    title={isFavorite ? c('Убрать из избранного', 'Saralanganlardan olib tashlash', 'Remove from favorites') : c('Добавить в избранное', 'Saralanganlarga qo‘shish', 'Add to favorites')}
    aria-pressed={isFavorite} aria-busy={favorite.isPending} disabled={favorite.isPending}
    onClick={() => favorite.mutate({ restaurantId: restaurant.id, favorite: !isFavorite })}
  ><Icon name="heart" size={17} strokeWidth={2} filled={isFavorite}/></button>;
  const rating = <span className="discovery-rating">
    <Icon name="star" size={15} filled={restaurant.rating !== null}/>
    {restaurant.rating === null
      ? t('new')
      : new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(restaurant.rating)}
    {restaurant.reviewCount > 0 && <span>({new Intl.NumberFormat(language, { notation: 'compact', maximumFractionDigits: 1 }).format(restaurant.reviewCount)})</span>}
  </span>;

  if (view === 'list') return <article className="discovery-list-card">
    <Link to={path} state={searchState} className="discovery-list-link" aria-label={restaurant.name + (timing ? ', ' + timing : ', ' + status)}>
      <img src={photo} alt="" loading="lazy" decoding="async" width={64} height={58}/>
      <div className="min-w-0 flex-1">
        <h3>{restaurant.name}</h3>
        <div className="discovery-list-meta">{rating}{cuisine && <span className="truncate">{cuisine}</span>}</div>
      </div>
      <span className="discovery-list-timing" title={timing ? estimateHint : undefined}>{timing ?? status}</span>
    </Link>
    {heart}
  </article>;

  return <article className="discovery-restaurant-card">
    <div className="discovery-card-media">
      <Link to={path} state={searchState} className="discovery-restaurant-photo" aria-label={restaurant.name}>
        <img src={photo} alt="" loading="lazy" decoding="async" width={830} height={310}/>
      </Link>
      <div className="discovery-photo-badges">
        {rating}
        {timing && <span className="discovery-delivery-badge" title={estimateHint}>
          <Icon name="clock" size={15} strokeWidth={2}/>
          <span className="sr-only">{c('Примерно', 'Taxminan', 'About')} </span>{timing}
        </span>}
      </div>
      {heart}
    </div>
    <div className="discovery-restaurant-info">
      <div className="discovery-restaurant-copy">
        <Link to={path} state={searchState} className="discovery-restaurant-name"><h3>{restaurant.name}</h3></Link>
        {cuisine && <p className="discovery-restaurant-cuisine">{cuisine}</p>}
        <div className="discovery-restaurant-status">
          <MapLink restaurant={restaurant} text={distance || undefined} className="discovery-location-link" icon="location"/>
          <span className={'food-status ' + (restaurant.isOpen ? 'food-status--open' : '')}>
            <span className="food-status-dot"/>{status}
          </span>
        </div>
      </div>
      <Link to={path} state={searchState} className="food-primary discovery-card-view" aria-label={openLabel + ': ' + restaurant.name}>
        {openLabel}<Icon name="arrow" size={16} strokeWidth={2}/>
      </Link>
    </div>
  </article>;
}
