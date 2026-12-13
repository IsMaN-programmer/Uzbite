import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RestaurantDetail, RestaurantSummary } from '@uzbite/shared';
import { api, friendlyError, money } from '../lib/api';
import { dishArtwork, restaurantPhotos } from '../lib/catalogArtwork';
import { categoryLabel } from '../lib/discovery';
import { restaurantPhoneContact, restaurantTelegramContact } from '../lib/restaurant-contacts';
import { useRestaurantFavorite } from '../lib/restaurant-favorite';
import { useApp } from '../context/AppContext';
import { Icon } from '../components/icons/Icon';
import { MapLink } from '../components/RestaurantCard';
import { useCopy } from '../components/AccountPrimitives';
import { EmptyState, ErrorState, LoadingCards } from '../components/UI';
import { RestaurantMenu } from '../components/RestaurantMenu';
import { RestaurantReviews } from '../components/RestaurantReviews';

const restaurantTabs = [
  { id: 'menu', icon: 'utensils' },
  { id: 'reviews', icon: 'comments' },
  { id: 'posts', icon: 'image' },
  { id: 'information', icon: 'info' },
] as const;
type RestaurantTab = typeof restaurantTabs[number]['id'];

function russianCountWord(value: number, one: string, few: string, many: string) {
  const rule = new Intl.PluralRules('ru').select(value);
  return rule === 'one' ? one : rule === 'few' ? few : many;
}

function scrollBehavior() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
}

export default function RestaurantPage() {
  const { id = '' } = useParams();
  return <RestaurantProfile key={id} id={id}/>;
}

function RestaurantProfile({ id }: { id: string }) {
  const { state } = useLocation();
  const discoverySearch: unknown = state?.discoverySearch;
  const searchRoute = { pathname: '/search', search: typeof discoverySearch === 'string' && discoverySearch.startsWith('?') ? discoverySearch : '' };
  const { t, language, user, notify } = useApp();
  const c = useCopy();
  const client = useQueryClient();
  const favorite = useRestaurantFavorite();
  const [tab, setTab] = useState<RestaurantTab>('menu');
  const [category, setCategory] = useState('');
  const [photoIndex, setPhotoIndex] = useState(0);
  const galleryRef = useRef<HTMLDivElement>(null);
  const sectionsRef = useRef<HTMLDivElement>(null);
  const tabButtons = useRef<Partial<Record<RestaurantTab, HTMLButtonElement | null>>>({});
  const tabsId = useId();
  const panelId = tabsId + '-panel';
  const queryKey = ['restaurant', id, user?.id] as const;
  const result = useQuery({
    queryKey,
    queryFn: async ({ signal }) => (await api.get<{ data: RestaurantDetail }>('/restaurants/' + encodeURIComponent(id), { signal })).data.data,
  });
  const follow = useMutation({
    mutationFn: async ({ restaurantId, following }: { restaurantId: string; following: boolean }) => {
      const { data } = await api.put<{ data: Pick<RestaurantSummary, 'isFollowing' | 'followerCount'> }>('/restaurants/' + encodeURIComponent(restaurantId) + '/follow', { following });
      return data.data;
    },
    onSuccess: async subscription => {
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData<RestaurantDetail>(queryKey, current => current && { ...current, ...subscription });
      void client.invalidateQueries({ queryKey: ['restaurant'] });
      void client.invalidateQueries({ queryKey: ['restaurants'] });
      void client.invalidateQueries({ queryKey: ['feed'] });
      void client.invalidateQueries({ queryKey: ['post'] });
      void client.invalidateQueries({ queryKey: ['profile'] });
    },
    onError: error => notify(friendlyError(error)),
  });

  const back = <Link to={searchRoute} className="restaurant-cover-button" aria-label={c('Вернуться к поиску', 'Qidiruvga qaytish', 'Back to search')}>
    <Icon name="back" size={18} strokeWidth={2.2}/>
  </Link>;
  if (result.isPending || result.isError) return <section className="restaurant-page">
    <header className="restaurant-topbar">{back}<span>{c('Ресторан', 'Restoran', 'Restaurant')}</span></header>
    {result.isPending ? <LoadingCards/> : <ErrorState message={friendlyError(result.error)} retry={() => void result.refetch()}/>}
  </section>;

  const r = result.data;
  const photos = restaurantPhotos(r);
  const logo = r.logoUrl || photos[0];
  const estimate = r.isOpen ? r.deliveryEstimate : null;
  const description = r.description.replace(/\s*Демонстрационный ресторан UzBite\.?\s*$/iu, '').trim();
  const address = r.addressText.replace(/\s*\(демонстрационная точка\)\s*$/iu, '').trim();
  const cuisine = (r.cuisines ?? r.categories.map(item => item.name)).slice(0, 3).map(name => categoryLabel(name, language)).join(' · ');
  const phone = restaurantPhoneContact(r.phone);
  const channel = restaurantTelegramContact(r.telegramChannel);
  const phoneDisplay = phone ?? (r.id === 'rest-basilico' ? restaurantPhoneContact('+998 (00) 000-00-00') : null);
  const callLabel = c('Позвонить', 'Qo‘ng‘iroq qilish', 'Call');
  const callUnavailable = c('Телефон недоступен', 'Telefon mavjud emas', 'Phone unavailable');
  const followPending = follow.isPending;
  const followLabel = r.isFollowing ? c('Отписаться', 'Obunani bekor qilish', 'Unfollow') : t('follow');
  const isFavorite = r.isFavorite === true;
  const favoriteLabel = isFavorite
    ? c('Убрать из избранного', 'Saralanganlardan olib tashlash', 'Remove from favorites')
    : c('Добавить в избранное', 'Saralanganlarga qo‘shish', 'Add to favorites');

  function showNextPhoto() {
    const gallery = galleryRef.current;
    if (gallery) gallery.scrollTo({ left: ((photoIndex + 1) % photos.length) * gallery.clientWidth, behavior: scrollBehavior() });
  }
  function selectTab(value: RestaurantTab) {
    if (value === tab) return;
    setTab(value);
    setCategory('');
  }
  function revealTabs(value: RestaurantTab) {
    requestAnimationFrame(() => {
      tabButtons.current[value]?.focus({ preventScroll: true });
      sectionsRef.current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
    });
  }
  function openSection(value: RestaurantTab) {
    selectTab(value);
    revealTabs(value);
  }
  function openMenuStart() {
    setTab('menu');
    setCategory('');
    revealTabs('menu');
  }
  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = restaurantTabs.length;
    const positions: Record<string, number> = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1 };
    const next = restaurantTabs[positions[event.key]];
    if (!next) return;
    event.preventDefault();
    selectTab(next.id);
    tabButtons.current[next.id]?.focus();
  }

  const number = new Intl.NumberFormat(language);
  const compactNumber = new Intl.NumberFormat(language, { notation: 'compact', maximumFractionDigits: 1 });
  const rating = r.rating === null ? t('new') : new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(r.rating);
  const distance = estimate ? new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(estimate.distanceKm) + ' ' + c('км', 'km', 'km') : '';
  const followerWord = c(russianCountWord(r.followerCount, 'подписчик', 'подписчика', 'подписчиков'), 'obunachi', r.followerCount === 1 ? 'follower' : 'followers');
  const followerLabel = number.format(r.followerCount) + ' ' + followerWord;
  const chooseAddress = c('Указать адрес доставки', 'Yetkazish manzilini kiritish', 'Set a delivery address');
  const posts = r.posts.filter(post => !category || post.dish?.categoryId === category);
  const categoriesVisible = tab === 'menu' || tab === 'posts';
  const tabStyle = {
    '--restaurant-tab-count': restaurantTabs.length,
    '--restaurant-tab-index': restaurantTabs.findIndex(item => item.id === tab),
  } as CSSProperties;
  const currency = c('сум', 'so‘m', 'UZS');

  return <section className="restaurant-page restaurant-page--loaded animate-enter" aria-labelledby="restaurant-name">
    <div className={'restaurant-cover' + (photos.length ? '' : ' restaurant-cover--empty')}>
      {photos.length > 0 && <div className="restaurant-gallery hide-scrollbar" role="region" aria-label={c('Фотографии ресторана', 'Restoran rasmlari', 'Restaurant photos')}
        ref={galleryRef} onScroll={event => {
          const { clientWidth, scrollLeft } = event.currentTarget;
          if (clientWidth) setPhotoIndex(Math.min(photos.length - 1, Math.max(0, Math.round(scrollLeft / clientWidth))));
        }}
      >
        {photos.map((photo, index) => <div className="restaurant-gallery-slide" key={photo}>
          <img src={photo} alt={r.name + ' · ' + c('фото', 'rasm', 'photo') + ' ' + (index + 1)} width="1000" height="500" loading={index === 0 ? 'eager' : 'lazy'} fetchPriority={index === 0 ? 'high' : 'auto'} draggable={false}/>
        </div>)}
      </div>}
      <div className="restaurant-cover-actions">
        {back}
        <button type="button" className="restaurant-cover-button restaurant-favorite" aria-label={t('favorites') + ' · ' + r.name} title={favoriteLabel}
          aria-pressed={isFavorite} aria-busy={favorite.isPending} disabled={favorite.isPending}
          onClick={() => favorite.mutate({ restaurantId: r.id, favorite: !isFavorite }, {
            onSuccess: saved => { if (saved.isFavorite) openMenuStart(); },
          })}>
          <Icon name="heart" size={17} filled={isFavorite} strokeWidth={2}/>
        </button>
      </div>
      <div className="restaurant-cover-footer">
        <div className="restaurant-stats">
          <button type="button" className="restaurant-cover-stat restaurant-rating" aria-label={t('reviews') + ' · ' + rating} onClick={() => openSection('reviews')}>
            <Icon name="star" size={14} filled={r.rating !== null}/><strong>{rating}</strong>
          </button>
          {estimate ? <span className="restaurant-cover-stat restaurant-delivery-time" title={c('Примерное время доставки до выбранного адреса', 'Tanlangan manzilgacha taxminiy yetkazish vaqti', 'Estimated delivery time to the selected address')}>
            <Icon name="clock" size={14}/><strong><span className="sr-only">{t('delivery')} </span>{estimate.minMinutes}–{estimate.maxMinutes} {c('мин', 'daq', 'min')}</strong>
          </span> : r.isOpen && <Link to="/profile?section=addresses" className="restaurant-cover-stat restaurant-delivery-time" aria-label={chooseAddress} title={chooseAddress}>
            <Icon name="clock" size={14}/><strong>{c('Адрес', 'Manzil', 'Address')}</strong>
          </Link>}
          <span className="restaurant-cover-stat restaurant-followers" title={followerLabel}>
            <Icon name="followers" size={14}/>
            <strong><span className="sr-only">{followerLabel}</span><span aria-hidden="true">{compactNumber.format(r.followerCount)}</span></strong>
          </span>
        </div>
        {photos.length > 1 && <button type="button" className="restaurant-gallery-counter"
          aria-label={c('Следующее фото', 'Keyingi rasm', 'Next photo') + ' · ' + (photoIndex + 1) + ' / ' + photos.length} onClick={showNextPhoto}>
          <span aria-live="polite">{photoIndex + 1} / {photos.length}</span>
        </button>}
      </div>
    </div>

    <div className="restaurant-summary">
      {logo && <img src={logo} alt="" className="restaurant-avatar" width="64" height="65"/>}
      <div className="restaurant-identity-copy">
        <h1 id="restaurant-name">{r.name}</h1>
        {cuisine && <p className="restaurant-cuisine">{cuisine}</p>}
      </div>
      <div className="restaurant-identity-meta">
        <span className={'food-status restaurant-food-status' + (r.isOpen ? ' food-status--open' : '')}>
          <span className="food-status-dot"/>{r.isOpen ? c('Открыто сейчас', 'Hozir ochiq', 'Open now') : t('closed')}
        </span>
        {distance && <MapLink restaurant={r} text={distance} icon="location" className="restaurant-distance"/>}
      </div>
      <div className="restaurant-actions">
        {phoneDisplay ? <a className="restaurant-action restaurant-call" href={phoneDisplay.href}
          aria-label={callLabel + ' ' + phoneDisplay.label} title={callLabel + ' ' + phoneDisplay.label}>
          <Icon name="phoneCall" size={22} strokeWidth={2}/>
        </a> : <button type="button" className="restaurant-action restaurant-call" aria-label={callUnavailable} title={callUnavailable} disabled>
          <Icon name="phoneCall" size={22} strokeWidth={2}/>
        </button>}
        <button type="button" className="restaurant-action restaurant-follow" aria-label={c('Подписка на ресторан', 'Restoranga obuna', 'Restaurant subscription')} title={followLabel}
          aria-pressed={r.isFollowing} aria-busy={followPending} disabled={followPending}
          onClick={() => follow.mutate({ restaurantId: r.id, following: !r.isFollowing })}>
          <span className="restaurant-follow-content" aria-hidden="true">
            <span className="restaurant-follow-icons">
              <Icon name="subscribe" size={22} strokeWidth={2} className="restaurant-follow-icon restaurant-follow-icon--subscribe"/>
              <Icon name="followed" size={22} strokeWidth={2} className="restaurant-follow-icon restaurant-follow-icon--subscribed"/>
            </span>
            <span className="restaurant-follow-spinner"/>
          </span>
        </button>
      </div>
    </div>

    <div className="restaurant-sections" ref={sectionsRef}>
      <div className="restaurant-section-header">
        <div className="restaurant-tabs" style={tabStyle} role="tablist" aria-label={c('Раздел ресторана', 'Restoran bo‘limi', 'Restaurant section')}>
          {restaurantTabs.map(({ id: value, icon }, index) => <button key={value} id={tabsId + '-' + value}
            ref={button => { tabButtons.current[value] = button; }} type="button" role="tab" aria-selected={tab === value}
            aria-controls={panelId} tabIndex={tab === value ? 0 : -1} onClick={() => selectTab(value)} onKeyDown={event => handleTabKey(event, index)}>
            <Icon name={icon} size={19}/><span>{t(value)}</span>
          </button>)}
        </div>
      </div>
      {r.categories.length > 0 && <div className="restaurant-category-row" data-visible={categoriesVisible} inert={!categoriesVisible}>
        <div className="restaurant-category-content">
          <div key={tab} className="restaurant-categories hide-scrollbar" role="group" aria-label={c('Категории блюд', 'Taom toifalari', 'Dish categories')}>
            <button type="button" className="food-chip" aria-pressed={!category} onClick={() => setCategory('')}>{t('all')}</button>
            {r.categories.map(item => <button key={item.id} type="button" className="food-chip" aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>{categoryLabel(item.name, language)}</button>)}
          </div>
        </div>
      </div>}
      <div key={tab} className="restaurant-panel" role="tabpanel" id={panelId} aria-labelledby={tabsId + '-' + tab} tabIndex={0}>
        {tab === 'menu' && <RestaurantMenu restaurant={r} category={category} queryKey={queryKey}/>}

        {tab === 'reviews' && <RestaurantReviews reviews={r.reviews}/>}

        {tab === 'posts' && (posts.length === 0 ? <EmptyState icon="video" title={category ? t('noResults') : t('noPosts')}>
          <button type="button" className="button-secondary" onClick={() => openSection('menu')}>{t('menu')}<Icon name="arrow" size={17}/></button>
        </EmptyState> : <div className="restaurant-publications">{posts.map(post => {
          const video = post.media.find(media => media.type === 'VIDEO' && media.url);
          const photo = post.media.find(media => media.type === 'IMAGE' && media.url);
          const image = post.dish && (post.dish.id === 'dish-plov' || post.dish.id === 'dish-samsa') ? dishArtwork(post.dish) : video?.posterUrl || photo?.url || post.dish?.imageUrl || r.coverUrl;
          const label = post.dish ? post.dish.name + ', ' + money(post.dish.price, language) + ' ' + currency : post.caption;
          return <Link key={post.id} to={'/feed?post=' + encodeURIComponent(post.id)} className="restaurant-publication" aria-label={video ? c('Видео', 'Video', 'Video') + ' · ' + label : label}>
            <img src={image} alt="" loading="lazy" width="570" height="400"/>
            {video && <span className="restaurant-publication-video"><Icon name="video" size={16} strokeWidth={2}/></span>}
            <span className="restaurant-post-caption"><span>{post.dish?.name ?? post.caption}</span>{post.dish && <strong>{money(post.dish.price, language)} {currency}</strong>}</span>
          </Link>;
        })}</div>)}

        {tab === 'information' && <div className="restaurant-information">
          {description && <p className="restaurant-description">{description}</p>}
          <div className="restaurant-location">
            <Icon name="location" size={21}/>
            <p>{address}</p>
            <MapLink restaurant={r} className="restaurant-map"/>
          </div>
          {phoneDisplay && <a className="restaurant-information-contact" href={phoneDisplay.href} aria-label={callLabel + ' ' + phoneDisplay.label}>
            <Icon name="phone" size={18}/>
            <span>
              <small>{phone ? c('Телефон ресторана', 'Restoran telefoni', 'Restaurant phone') : c('Пример номера', 'Telefon raqami namunasi', 'Example phone number')}</small>
              <strong dir="ltr">{phoneDisplay.label}</strong>
            </span>
          </a>}
          {channel && <a className="restaurant-information-contact" href={channel.href} target="_blank" rel="noreferrer">
            <Icon name="telegram" size={18}/>
            <span><small>{c('Новости в Telegram', 'Telegramdagi yangiliklar', 'News on Telegram')}</small><strong>{channel.label}</strong></span>
          </a>}
        </div>}
      </div>
    </div>
  </section>;
}

