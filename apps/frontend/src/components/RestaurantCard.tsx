import {Link} from 'react-router-dom';
import type {RestaurantSummary} from '@uzbite/shared';
import {Icon} from './icons/Icon';
import {useApp} from '../context/AppContext';
export function MapLink({ restaurant, compact = false, className = '', icon = 'map', text }: {
  restaurant: Pick<RestaurantSummary, 'latitude' | 'longitude' | 'name'>;
  compact?: boolean;
  className?: string;
  icon?: string;
  text?: string;
}) {
  const { t } = useApp();
  const mapLabel = t('map') + ': ' + restaurant.name;
  return <a
    href={`https://yandex.uz/maps/?pt=${restaurant.longitude},${restaurant.latitude}&z=16&l=map`}
    target="_blank" rel="noopener noreferrer" aria-label={text ? text + ' · ' + mapLabel : mapLabel}
    className={`${compact ? 'icon-button' : 'button-secondary'} ${className}`}
  >
    <Icon name={icon} size={18}/>{text ?? (!compact && t('map'))}
  </a>;
}
export function RestaurantCard({restaurant,compact=false}:{restaurant:RestaurantSummary;compact?:boolean}){
 const{t}=useApp();
 if(compact)return <Link to={`/restaurants/${restaurant.id}`} className="group flex items-center gap-3 rounded-2xl p-2 transition hover:bg-[var(--bg)]"><img src={restaurant.coverUrl} alt="" className="h-16 w-16 rounded-2xl object-cover" loading="lazy"/><div className="min-w-0 flex-1"><h3 className="truncate text-sm font-extrabold group-hover:text-brand">{restaurant.name}</h3><p className="mt-1 truncate text-xs text-[var(--muted)]">{restaurant.description}</p><p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold"><Icon name="star" size={12} filled={restaurant.rating !== null} className="text-brand"/>{restaurant.rating?.toFixed(1)??t('new')}<span className="mx-1 text-[var(--border)]">·</span><span className={restaurant.isOpen?'text-[#5d875a]':'text-[var(--muted)]'}>{t(restaurant.isOpen?'open':'closed')}</span></p></div><Icon name="chevron" size={16} className="text-[var(--muted)]"/></Link>;
 return <article className="surface group overflow-hidden p-3 sm:flex sm:gap-6 sm:p-4"><Link to={`/restaurants/${restaurant.id}`} className="block shrink-0"><img src={restaurant.coverUrl} alt={restaurant.name} loading="lazy" className="aspect-[16/9] w-full rounded-[20px] object-cover transition duration-500 group-hover:brightness-105 sm:aspect-[4/3] sm:h-full sm:max-h-48 sm:w-52"/></Link><div className="flex min-w-0 flex-1 flex-col px-2 pb-2 pt-4 sm:px-0 sm:py-2"><div className="flex items-start justify-between gap-3"><Link to={`/restaurants/${restaurant.id}`} className="text-xl font-extrabold tracking-tight hover:text-brand">{restaurant.name}</Link><span className="flex items-center gap-1 rounded-lg bg-[var(--bg)] px-2 py-1 text-xs font-bold"><Icon name="star" size={13} filled={restaurant.rating !== null} className="text-brand"/>{restaurant.rating?.toFixed(1)??t('new')}</span></div><p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[var(--muted)]">{restaurant.description}</p><p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--muted)]"><Icon name="location" size={15}/>{restaurant.addressText}</p><div className="mt-4 flex flex-wrap items-center justify-between gap-3"><span className={`flex items-center gap-1.5 text-xs font-semibold ${restaurant.isOpen?'text-[#5d875a]':'text-[var(--muted)]'}`}><span className="h-1.5 w-1.5 rounded-full bg-current"/>{t(restaurant.isOpen?'open':'closed')}</span><div className="flex gap-2"><MapLink restaurant={restaurant} compact/><Link to={`/restaurants/${restaurant.id}`} className="button-primary min-h-11 px-4 py-2 text-xs"><Icon name="eye" size={16}/>{t('view')}</Link></div></div></div></article>;
}
