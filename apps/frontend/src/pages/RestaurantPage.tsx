import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { RestaurantSummary, Dish, Post, RestaurantReview } from '@uzbite/shared';
import { api, friendlyError, money } from '../lib/api';
import { dishArtwork, restaurantPhotos } from '../lib/catalogArtwork';
import { categoryLabel } from '../lib/discovery';
import { restaurantPhoneContact } from '../lib/restaurant-contacts';
import { useApp } from '../context/AppContext';
import { Icon } from '../components/icons/Icon';
import { MapLink } from '../components/RestaurantCard';
import { useCopy } from '../components/AccountPrimitives';
import { EmptyState, ErrorState, LoadingCards } from '../components/UI';
import { RestaurantReviews } from '../components/RestaurantReviews';

interface RestaurantDetail extends RestaurantSummary { categories: { id: string; name: string }[]; dishes: Dish[]; posts: Post[]; reviews: RestaurantReview[] }
const restaurantTabs = ['posts', 'menu', 'reviews'] as const;
type RestaurantTab = typeof restaurantTabs[number];

function russianCountWord(value: number, one: string, few: string, many: string) {
  const rule = new Intl.PluralRules('ru').select(value);
  return rule === 'one' ? one : rule === 'few' ? few : many;
}

export default function RestaurantPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const discoverySearch: unknown = state?.discoverySearch;
  const searchRoute = { pathname: '/search', search: typeof discoverySearch === 'string' && discoverySearch.startsWith('?') ? discoverySearch : '' };
  const { t, language, cart, addItem, notify } = useApp();
  const c = useCopy();
  const client = useQueryClient();
  const [tab, setTab] = useState<RestaurantTab>('posts');
  const [category, setCategory] = useState('');
  const [photoIndex, setPhotoIndex] = useState(0);
  const galleryRef = useRef<HTMLDivElement>(null);
  const sectionsRef = useRef<HTMLDivElement>(null);
  const tabButtons = useRef<Partial<Record<RestaurantTab, HTMLButtonElement | null>>>({});
  const tabsId = useId();
  const panelId = tabsId + '-panel';
  useEffect(() => { setTab('posts'); setCategory(''); setPhotoIndex(0); galleryRef.current?.scrollTo({ left: 0 }); }, [id]);
  const result = useQuery({ queryKey: ['restaurant', id], queryFn: async ({ signal }) => (await api.get('/restaurants/' + id, { signal })).data.data as RestaurantDetail });
  const follow = useMutation({
    mutationFn: async ({ restaurantId, following }: { restaurantId: string; following: boolean }) => {
      const { data } = await api.put<{ data: Pick<RestaurantSummary, 'isFollowing' | 'followerCount'> }>(`/restaurants/${restaurantId}/follow`, { following });
      return data.data;
    },
    onSuccess: async (subscription, { restaurantId }) => {
      const queryKey = ['restaurant', restaurantId];
      await client.cancelQueries({ queryKey });
      client.setQueryData<RestaurantDetail>(queryKey, current => current && { ...current, ...subscription });
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: ['restaurants'] });
      void client.invalidateQueries({ queryKey: ['feed'] });
      void client.invalidateQueries({ queryKey: ['post'] });
      void client.invalidateQueries({ queryKey: ['profile'] });
    },
    onError: error => notify(friendlyError(error)),
  });

  const topbar = <header className="restaurant-topbar">
    <Link to={searchRoute} className="restaurant-back" aria-label={c('Вернуться к поиску', 'Qidiruvga qaytish', 'Back to search')}><Icon name="back" size={22}/></Link>
    <span>{c('Ресторан', 'Restoran', 'Restaurant')}</span>
  </header>;
  if (result.isPending || result.isError) return <section className="restaurant-page">
    {topbar}
    {result.isPending ? <LoadingCards/> : <ErrorState message={friendlyError(result.error)} retry={() => void result.refetch()}/>}
  </section>;

  const r = result.data;
  const photos = restaurantPhotos(r);
  const description = r.description.replace(/\s*Демонстрационный ресторан UzBite\.?\s*$/iu, '').trim();
  const address = r.addressText.replace(/\s*\(демонстрационная точка\)\s*$/iu, '').trim();
  const phone = restaurantPhoneContact(r.phone);
  const phoneDisplay = phone ?? (r.id === 'rest-basilico' ? restaurantPhoneContact('+998 (00) 000-00-00') : null);
  const callLabel = c('Позвонить', 'Qo‘ng‘iroq qilish', 'Call');
  const estimate = r.isOpen ? r.deliveryEstimate : null;
  const followForRestaurant = follow.variables?.restaurantId === r.id;
  const followPending = followForRestaurant && follow.isPending;
  const followConfirmed = followForRestaurant && follow.isSuccess && follow.data.isFollowing === r.isFollowing;

  function showPhoto(index: number) {
    const gallery = galleryRef.current;
    if (!gallery) return;
    gallery.scrollTo({ left: index * gallery.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  function selectTab(value: RestaurantTab) {
    if (value === tab) return;
    setTab(value);
    setCategory('');
  }
  function openSection(value: RestaurantTab) {
    selectTab(value);
    tabButtons.current[value]?.focus({ preventScroll: true });
    sectionsRef.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = restaurantTabs.length;
    const positions: Record<string, number> = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1 };
    const next = restaurantTabs[positions[event.key]];
    if (!next) return;
    event.preventDefault();
    selectTab(next);
    tabButtons.current[next]?.focus();
  }
  const dishes = r.dishes.filter(dish => !category || dish.categoryId === category);
  const posts = r.posts.filter(post => !category || post.dish?.categoryId === category);
  const currency = language === 'en' ? 'UZS' : language === 'uz' ? 'so‘m' : 'сум';
  const number = (value: number) => new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value);
  const reviewWord = c(russianCountWord(r.reviewCount, 'отзыв', 'отзыва', 'отзывов'), 'ta sharh', r.reviewCount === 1 ? 'review' : 'reviews');
  const followerWord = c(russianCountWord(r.followerCount, 'подписчик', 'подписчика', 'подписчиков'), 'obunachi', r.followerCount === 1 ? 'follower' : 'followers');

  return <section className="restaurant-page animate-enter" aria-labelledby="restaurant-name">
    {topbar}
    {photos.length > 0 && <div className="restaurant-cover" role="region" aria-label={c('Фотографии ресторана', 'Restoran rasmlari', 'Restaurant photos')}>
      <div className="restaurant-gallery hide-scrollbar" ref={galleryRef} onScroll={event => {
        const { clientWidth, scrollLeft } = event.currentTarget;
        if (clientWidth) setPhotoIndex(Math.min(photos.length - 1, Math.max(0, Math.round(scrollLeft / clientWidth))));
      }}>
        {photos.map((photo, index) => <div className="restaurant-gallery-slide" key={photo}>
          <img src={photo} alt={r.name + ' · ' + c('фото', 'rasm', 'photo') + ' ' + (index + 1)} width="1000" height="500" loading={index === 0 ? 'eager' : 'lazy'} fetchPriority={index === 0 ? 'high' : 'auto'} draggable={false}/>
        </div>)}
      </div>
      {photos.length > 1 && <>
        <span className="restaurant-gallery-counter" aria-live="polite">{photoIndex + 1} / {photos.length}</span>
        <button type="button" className="restaurant-gallery-arrow restaurant-gallery-arrow--previous" aria-label={c('Предыдущее фото', 'Oldingi rasm', 'Previous photo')} disabled={photoIndex === 0} onClick={() => showPhoto(photoIndex - 1)}><Icon name="back" size={19}/></button>
        <button type="button" className="restaurant-gallery-arrow restaurant-gallery-arrow--next" aria-label={c('Следующее фото', 'Keyingi rasm', 'Next photo')} disabled={photoIndex === photos.length - 1} onClick={() => showPhoto(photoIndex + 1)}><Icon name="chevron" size={19}/></button>
        <div className="restaurant-gallery-dots" role="group" aria-label={c('Выбор фотографии', 'Rasmni tanlash', 'Choose a photo')}>
          {photos.map((photo, index) => <button key={photo} type="button" aria-label={c('Фото', 'Rasm', 'Photo') + ' ' + (index + 1)} aria-pressed={index === photoIndex} onClick={() => showPhoto(index)}><span/></button>)}
        </div>
      </>}
    </div>}
    <div className="restaurant-summary">
      <div className="restaurant-identity">
        {r.logoUrl && <img src={r.logoUrl} alt="" className="restaurant-avatar" width="56" height="56"/>}
        <h1 id="restaurant-name">{r.name}</h1>
        <span className={'food-status restaurant-food-status' + (r.isOpen ? ' food-status--open' : '')}><span className="food-status-dot"/>{t(r.isOpen ? 'open' : 'closed')}</span>
      </div>
      {description && <p className="restaurant-description">{description}</p>}
      <div className="restaurant-stats">
        <button type="button" className="restaurant-reviews-link" onClick={() => openSection('reviews')}>
          <Icon name="star" size={18} filled={r.rating !== null}/>
          <span className="restaurant-stat-copy"><strong>{r.rating !== null ? number(r.rating) : t('new')}</strong><small>{number(r.reviewCount)} {reviewWord}</small></span>
          <Icon name="chevron" size={15} className="restaurant-stat-arrow"/>
        </button>
        <div className="restaurant-followers">
          <Icon name="followers" size={18}/>
          <span className="restaurant-stat-copy"><strong>{number(r.followerCount)}</strong><small>{followerWord}</small></span>
        </div>
      </div>
      <div className="restaurant-location">
        <Icon name="location" size={19} className="restaurant-location-icon"/>
        <div className="restaurant-location-details">
          <p>{address}</p>
          {estimate && <p className="restaurant-delivery-time" title={c('Примерное время доставки до выбранного адреса', 'Tanlangan manzilgacha taxminiy yetkazish vaqti', 'Estimated delivery time to the selected address')}>
            <Icon name="clock" size={14}/>≈ {estimate.minMinutes}–{estimate.maxMinutes} {c('мин', 'daq', 'min')}
          </p>}
        </div>
        <MapLink restaurant={r} className="restaurant-map"/>
      </div>
      {phoneDisplay && <div className="restaurant-contact">
        <span className="restaurant-contact-copy">
          <small>{phone ? c('Телефон ресторана', 'Restoran telefoni', 'Restaurant phone') : c('Пример номера', 'Telefon raqami namunasi', 'Example phone number')}</small>
          <strong dir="ltr">{phoneDisplay.label}</strong>
        </span>
        <a className="restaurant-call" href={phoneDisplay.href} aria-label={`${callLabel} ${phoneDisplay.label}`} title={callLabel}>
          <Icon name="phone" size={21} strokeWidth={2}/>
        </a>
      </div>}
      <button type="button" className="food-primary restaurant-follow" onClick={() => follow.mutate({ restaurantId: r.id, following: !r.isFollowing })} aria-pressed={r.isFollowing} aria-busy={followPending} disabled={followPending}>
        <span className={'restaurant-follow-content' + (followConfirmed ? ' restaurant-follow-content--confirmed' : '')}>
          {followPending ? <span className="restaurant-follow-spinner" aria-hidden="true"/> : <Icon name={r.isFollowing ? 'check' : 'plus'} size={18}/>}
          {followPending ? c('Подождите…', 'Kuting…', 'Please wait…') : t(r.isFollowing ? 'unfollow' : 'follow')}
        </span>
      </button>
    </div>

    <div className="restaurant-sections" ref={sectionsRef}>
      <div className="restaurant-tabs" role="tablist" aria-label={c('Раздел ресторана', 'Restoran bo‘limi', 'Restaurant section')}>
        {restaurantTabs.map((value, index) => <button key={value} id={tabsId + '-' + value} ref={button => { tabButtons.current[value] = button; }} type="button" role="tab" aria-selected={tab === value} aria-controls={panelId} tabIndex={tab === value ? 0 : -1} onClick={() => selectTab(value)} onKeyDown={event => handleTabKey(event, index)}>{t(value)}</button>)}
      </div>
      <div className="restaurant-panel" role="tabpanel" id={panelId} aria-labelledby={tabsId + '-' + tab} tabIndex={0}>
        {tab !== 'reviews' && r.categories.length > 0 && <div className="restaurant-categories hide-scrollbar" role="group" aria-label={c('Категории блюд', 'Taom toifalari', 'Dish categories')}>
          <button type="button" className="food-chip" aria-pressed={!category} onClick={() => setCategory('')}>{t('all')}</button>
          {r.categories.map(item => <button key={item.id} type="button" className="food-chip" aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>{categoryLabel(item.name, language)}</button>)}
        </div>}

        {tab === 'posts' && (posts.length === 0 ? <EmptyState icon="video" title={category ? t('noResults') : t('noPosts')}>
          <button type="button" className="button-secondary" onClick={() => openSection('menu')}>{t('menu')}<Icon name="arrow" size={17}/></button>
        </EmptyState> : <div className="restaurant-publications">{posts.map(post => {
          const video = post.media.find(media => media.type === 'VIDEO' && media.url);
          const photo = post.media.find(media => media.type === 'IMAGE' && media.url);
          const image = post.dish && (post.dish.id === 'dish-plov' || post.dish.id === 'dish-samsa') ? dishArtwork(post.dish) : video?.posterUrl || photo?.url || post.dish?.imageUrl || r.coverUrl;
          return <Link key={post.id} to={'/feed?post=' + post.id} className="restaurant-publication" aria-label={post.dish ? post.dish.name + ', ' + money(post.dish.price, language) + ' ' + currency : post.caption}>
            <img src={image} alt="" loading="lazy" width="570" height="400"/>
            {video && <span className="restaurant-play"><Icon name="play" size={18} filled/></span>}
            <span className="restaurant-post-caption"><span>{post.dish?.name ?? post.caption}</span>{post.dish && <strong>{money(post.dish.price, language)} {currency}</strong>}</span>
          </Link>;
        })}</div>)}

        {tab === 'menu' && (dishes.length === 0 ? <EmptyState title={category ? t('noResults') : t('empty')}/> : <div className="restaurant-menu">
          {dishes.map(dish => {
            const inCart = cart.some(item => item.dishId === dish.id);
            const imageUrl = dishArtwork(dish);
            return <article key={dish.id} className="restaurant-dish">
              <img src={imageUrl} alt="" className="restaurant-dish-photo" loading="lazy" width="570" height="400"/>
              <div className="restaurant-dish-body">
                <h2>{dish.name}</h2><p>{dish.description}</p>
                <div className="restaurant-dish-order">
                  <strong>{money(dish.price, language)} <span>{currency}</span></strong>
                  <button type="button" disabled={!inCart && (!dish.isAvailable || !r.isOpen)}
                    aria-label={`${t(inCart ? 'viewCart' : 'add')} · ${dish.name}`}
                    onClick={() => { if (inCart) navigate('/orders'); else addItem({ ...dish, imageUrl }); }}>
                    <Icon name={inCart ? 'check' : 'plus'} size={21} strokeWidth={2}/>
                  </button>
                </div>
                {!dish.isAvailable && <small className="restaurant-dish-unavailable">{t('unavailable')}</small>}
              </div>
            </article>;
          })}
        </div>)}

        {tab === 'reviews' && <RestaurantReviews reviews={r.reviews}/>}
      </div>
    </div>
  </section>;
}

