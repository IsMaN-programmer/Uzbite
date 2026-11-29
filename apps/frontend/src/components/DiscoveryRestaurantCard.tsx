import { Link, useLocation } from 'react-router-dom';
import type { RestaurantSummary } from '@uzbite/shared';
import { useApp } from '../context/AppContext';
import { restaurantArtwork } from '../lib/catalogArtwork';
import { categoryLabel } from '../lib/discovery';
import { Icon } from './icons/Icon';
import { useCopy } from './AccountPrimitives';
import { MapLink } from './RestaurantCard';

export function DiscoveryRestaurantCard({ restaurant, view }: { restaurant: RestaurantSummary; view: 'cards' | 'list' }) {
  const { language, t } = useApp();
  const c = useCopy();
  const searchState = { discoverySearch: useLocation().search };
  const estimate = restaurant.deliveryEstimate;
  const hasEstimate = Boolean(restaurant.isOpen && estimate);
  const cuisine = restaurant.cuisines?.slice(0, 2).map(name => categoryLabel(name, language)).join(' · ');
  const timing = !restaurant.isOpen ? t('closed') : estimate ? estimate.minMinutes + '–' + estimate.maxMinutes + ' ' + c('мин', 'daq', 'min') : c('Укажите адрес', 'Manzil tanlang', 'Choose address');
  const approximately = c('Примерно', 'Taxminan', 'About');
  const timeDisplay = <span className="discovery-time-value">{hasEstimate && <><Icon name="approx" size={12} strokeWidth={2.3}/><span className="sr-only">{approximately} </span></>}{timing}</span>;
  const estimateHint = estimate ? c('Примерное время с учётом приготовления и расстояния до выбранного адреса.', 'Tayyorlash va tanlangan manzilgacha masofaga asoslangan taxminiy vaqt.', 'Estimated time including preparation and distance to your selected address.') : undefined;
  const path = '/restaurants/' + restaurant.id;
  const rating = <span className="discovery-rating">
    <Icon name="star" size={15} filled={restaurant.rating !== null}/>
    {restaurant.rating !== null ? new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(restaurant.rating) : t('new')}
  </span>;

  if (view === 'list') return <Link to={path} state={searchState} className="discovery-list-card" aria-label={restaurant.name + ', ' + (hasEstimate ? approximately + ' ' : '') + timing}>
    <img src={restaurantArtwork(restaurant)} alt="" loading="lazy" width="68" height="68"/>
    <div className="min-w-0 flex-1"><h3>{restaurant.name}</h3><div className="discovery-list-meta">{rating}<span className="truncate">{cuisine}</span></div></div>
    <div className="discovery-list-timing" title={estimateHint}>{timeDisplay}</div>
  </Link>;

  return <article className="discovery-restaurant-card">
    <Link to={path} state={searchState} className="discovery-restaurant-photo" aria-label={restaurant.name}><img src={restaurantArtwork(restaurant)} alt="" loading="lazy" width="564" height="560"/></Link>
    <div className="discovery-restaurant-info">
      <Link to={path} state={searchState} className="discovery-restaurant-name"><h3>{restaurant.name}</h3></Link>
      <div className="discovery-restaurant-status">{rating}<span className="discovery-status-divider"/><span className={'food-status ' + (restaurant.isOpen ? 'food-status--open' : '')}>{t(restaurant.isOpen ? 'open' : 'closed')}</span></div>
      {cuisine && <p className="discovery-restaurant-cuisine">{cuisine}</p>}
      <p className="discovery-restaurant-location"><Icon name="location" size={15}/><span>{c('Ташкент', 'Toshkent', 'Tashkent')}</span>{estimate && <span>· {new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(estimate.distanceKm)} {c('км', 'km', 'km')}</span>}</p>
      <p className="discovery-restaurant-delivery" data-estimated={hasEstimate} title={estimateHint}><Icon name="clock" size={14}/>{timeDisplay}</p>
      <div className="discovery-restaurant-actions"><MapLink restaurant={restaurant} className="discovery-card-map" icon="location"/><Link to={path} state={searchState} className="food-primary discovery-card-view" aria-label={t('view') + ': ' + restaurant.name}><Icon name="eye" size={16}/>{t('view')}</Link></div>
    </div>
  </article>;
}
