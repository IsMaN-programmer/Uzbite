import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CATALOG_CATEGORIES, DISCOVERY_SORTS, type DiscoverySort, type Page, type RestaurantSummary } from '@uzbite/shared';
import { api, friendlyError } from '../lib/api';
import { discoveryCategoryArtwork } from '../lib/catalogArtwork';
import { catalogCategoryLabel } from '../lib/discovery';
import { useApp } from '../context/AppContext';
import { Icon } from '../components/icons/Icon';
import { Wordmark } from '../components/Wordmark';
import { EmptyState, ErrorState, LoadingCards } from '../components/UI';
import { Modal, secondaryClass, useCopy } from '../components/AccountPrimitives';
import { DeliveryAddressPicker } from '../components/DeliveryAddressPicker';
import { useDeliveryAddress } from '../lib/delivery';
import { DiscoveryRestaurantCard } from '../components/DiscoveryRestaurantCard';

export default function SearchPage() {
  const { t, language, user } = useApp();
  const c = useCopy();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const category = CATALOG_CATEGORIES.find(value => value === params.get('category'));
  const openOnly = params.get('open') === 'true';
  const favoritesOnly = params.get('favorite') === 'true';
  const sort = DISCOVERY_SORTS.find(value => value === params.get('sort')) ?? 'all';
  const view = params.get('view') === 'list' ? 'list' : 'cards';
  const page = /^\d+$/.test(params.get('page') ?? '') ? Math.max(1, Math.min(10000, Number(params.get('page')))) : 1;
  const [debounced, setDebounced] = useState(query);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [addressesOpen, setAddressesOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => { const timer = setTimeout(() => setDebounced(query), 300); return () => clearTimeout(timer); }, [query]);

  function update(values: Record<string, string | null>, resetPage = true) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete('freeDelivery');
      if (resetPage) next.delete('page');
      for (const [key, value] of Object.entries(values)) { if (value) next.set(key, value); else next.delete(key); }
      return next;
    }, { replace: true });
  }
  const delivery = useDeliveryAddress();
  const address = delivery.data?.address;
  const addressKey = address ? [address.id, address.latitude, address.longitude] : null;
  const result = useQuery({
    queryKey: ['restaurants', 'discovery', user?.id, debounced, category, openOnly, favoritesOnly, sort, page, addressKey],
    enabled: delivery.isSuccess,
    queryFn: async ({ signal }) => (await api.get<{ data: Page<RestaurantSummary> }>('/restaurants', {
      signal, params: { q: debounced, category, open: openOnly, favorite: favoritesOnly || undefined, sort, page },
    })).data.data,
  });
  const hasFilters = openOnly || favoritesOnly || Boolean(category) || sort !== 'all';
  const emptyFavorites = favoritesOnly && !query && !category && !openOnly && page === 1;
  function resetFilters() { update({ open: null, favorite: null, category: null, sort: null }); }
  const categoryOptions = [
    { value: null, label: t('all') },
    ...CATALOG_CATEGORIES.map(value => ({ value, label: catalogCategoryLabel(value, language) })),
  ];
  const viewOptions = [
    { value: 'cards', icon: 'cardView', label: c('Карточки', 'Kartochkalar', 'Cards') },
    { value: 'list', icon: 'listView', label: c('Список', 'Ro‘yxat', 'List') },
  ] as const;
  const viewLabel = c('Вид ресторанов', 'Restoran ko‘rinishi', 'Restaurant view');
  const filterLabel = c('Фильтры и сортировка', 'Filtrlar va saralash', 'Filters and sorting');
  const filterButtonLabel = hasFilters
    ? `${filterLabel} · ${c('Есть активные фильтры', 'Faol filtrlar bor', 'Filters active')}`
    : filterLabel;
  const addressLabel = c('Выбрать адрес доставки', 'Yetkazish manzilini tanlash', 'Choose delivery address');
  const searchLabel = c('Поиск блюд и ресторанов', 'Taom va restoranlarni qidirish', 'Search dishes and restaurants');
  const resultTitle = favoritesOnly
    ? c('Избранные рестораны', 'Saralangan restoranlar', 'Favorite restaurants')
    : query || category ? c('Результаты поиска', 'Qidiruv natijalari', 'Search results') : c('Рестораны рядом', 'Yaqin restoranlar', 'Restaurants nearby');
  const sortLabels: Record<DiscoverySort, string> = {
    all: c('По умолчанию', 'Standart tartib', 'Default order'),
    'price-asc': c('Самая низкая цена', 'Eng past narx', 'Lowest price'),
    'price-desc': c('Самая высокая цена', 'Eng yuqori narx', 'Highest price'),
    popular: c('По числу подписчиков', 'Obunachilar soni bo‘yicha', 'Most followed'),
    rating: c('По высокой оценке', 'Eng yuqori baho', 'Highest rated'),
  };

  return <section className="discovery-page" aria-labelledby="search-title">
    <h1 id="search-title" className="sr-only">{t('search')}</h1>
    <header className="discovery-brand-row">
      <Wordmark withIcon/>
    </header>
    <button type="button" className="discovery-address" onClick={() => setAddressesOpen(true)} aria-label={address ? addressLabel + ' · ' + address.addressText : addressLabel} aria-haspopup="dialog">
      <Icon name="location" size={21} className="discovery-address-marker"/>
      <strong>{delivery.isPending ? c('Загружаем адрес…', 'Manzil yuklanmoqda…', 'Loading address…') : address?.addressText ?? c('Выбрать адрес доставки', 'Yetkazish manzilini tanlang', 'Choose delivery address')}</strong>
      <Icon name="down" size={16}/>
    </button>
    {delivery.isError && <button type="button" className="mb-4 text-xs text-brand" onClick={() => void delivery.refetch()}>{c('Не удалось загрузить адрес. Повторить', 'Manzil yuklanmadi. Qayta urinish', 'Could not load the address. Retry')}</button>}
    <div className="discovery-toolbar">
      <div className="discovery-search" role="search">
        <Icon name="search" size={21}/>
        <input ref={searchInput} type="search" aria-label={searchLabel} value={query} onChange={event => update({ q: event.target.value })} placeholder={searchLabel}/>
        {query && <button type="button" onClick={() => { update({ q: null }); searchInput.current?.focus(); }} aria-label={c('Очистить поиск', 'Qidiruvni tozalash', 'Clear search')}><Icon name="close" size={18}/></button>}
      </div>
      <button type="button" className="discovery-filter-button" data-filtered={hasFilters} aria-label={filterButtonLabel} aria-haspopup="dialog" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(true)}>
        <Icon name="filter" size={24} strokeWidth={2}/>
      </button>
    </div>
    <div className="discovery-categories" role="group" aria-label={c('Категории блюд', 'Taom toifalari', 'Food categories')}>
      {categoryOptions.map(({ value, label }) => <button key={value ?? 'all'} type="button" aria-pressed={(category ?? null) === value} onClick={() => update({ category: value })}>
        <img src={discoveryCategoryArtwork(value)} alt="" width={128} height={128} loading="lazy" decoding="async"/>
        <span>{label}</span>
      </button>)}
    </div>
    <div className="discovery-results-header">
      <h2>{resultTitle}</h2>
      <fieldset className="discovery-view-toggle">
        <legend className="sr-only">{viewLabel}</legend>
        {viewOptions.map(({ value, icon, label }) => <label key={value}>
          <input type="radio" className="sr-only" name="discovery-view" value={value} checked={view === value} onChange={() => update({ view: value === 'cards' ? null : value }, false)}/>
          <Icon name={icon} size={19}/><span className="sr-only">{label}</span>
        </label>)}
      </fieldset>
    </div>
    <p className="sr-only" role="status">{c('Найдено ресторанов', 'Topilgan restoranlar', 'Restaurants found')}: {result.data?.total ?? '…'}</p>
    <div aria-busy={result.isFetching} className={view === 'cards' ? 'discovery-cards' : 'discovery-list'}>
      {result.isPending ? <LoadingCards/> : result.isError ? <ErrorState message={friendlyError(result.error)} retry={() => void result.refetch()}/> : result.data.items.length
        ? result.data.items.map(restaurant => <DiscoveryRestaurantCard key={restaurant.id} restaurant={restaurant} view={view}/>)
        : emptyFavorites
          ? <EmptyState icon="heart" title={c('Пока нет избранных ресторанов', 'Hozircha saralangan restoranlar yo‘q', 'No favorite restaurants yet')}
            description={c('Нажмите на сердечко в карточке ресторана, чтобы сохранить его здесь.', 'Restoranni shu yerda saqlash uchun kartadagi yurakchani bosing.', 'Tap the heart on a restaurant card to save it here.')}>
            <Link className={secondaryClass} to="/search">{c('Посмотреть рестораны', 'Restoranlarni ko‘rish', 'Browse restaurants')}</Link>
          </EmptyState>
          : <EmptyState icon="search" title={t('noResults')} description={hasFilters ? c('Измените выбранные фильтры.', 'Tanlangan filtrlarni o‘zgartiring.', 'Try changing your filters.') : t('noResultsText')}>
            {hasFilters && <button type="button" className={secondaryClass} onClick={resetFilters}>{c('Сбросить фильтры', 'Filtrlarni tozalash', 'Reset filters')}</button>}
          </EmptyState>}
    </div>
    {(page > 1 || result.data?.hasMore) && <div className="mt-7 flex justify-center gap-4">
      {page > 1 && <button type="button" className="button-secondary" onClick={() => { update({ page: String(page - 1) }, false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><Icon name="back" size={17}/>{page - 1}</button>}
      {result.data?.hasMore && <button type="button" className="button-secondary" onClick={() => { update({ page: String(page + 1) }, false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{t('loadMore')}<Icon name="arrow" size={17}/></button>}
    </div>}
    {addressesOpen && <DeliveryAddressPicker onClose={() => setAddressesOpen(false)}/>}
    {filtersOpen && <Modal title={filterLabel} onClose={() => setFiltersOpen(false)}>
      <div className="discovery-filter-fields space-y-6">
        <div className="grid gap-1">
          <label className="discovery-filter-check">
            <Icon name="heart" size={20}/><span>{t('favorites')}</span>
            <input type="checkbox" checked={favoritesOnly} onChange={event => update({ favorite: event.target.checked ? 'true' : null })} className="size-5 accent-brand"/>
          </label>
          <label className="discovery-filter-check">
            <Icon name="clock" size={20}/><span>{c('Только открытые рестораны', 'Faqat ochiq restoranlar', 'Open restaurants only')}</span>
            <input type="checkbox" checked={openOnly} onChange={event => update({ open: event.target.checked ? 'true' : null })} className="size-5 accent-brand"/>
          </label>
        </div>
        <fieldset><legend className="mb-3 text-sm font-semibold">{c('Категория', 'Toifa', 'Category')}</legend>
          <div className="flex flex-wrap gap-2">{categoryOptions.map(({ value, label }) => <button type="button" key={value ?? 'all'} className="food-chip" aria-pressed={(category ?? null) === value} onClick={() => update({ category: value })}>{label}</button>)}</div>
        </fieldset>
        <fieldset className="discovery-sort">
          <legend><Icon name="sort" size={18} strokeWidth={2}/>{c('Сортировка', 'Saralash', 'Sort by')}</legend>
          <div className="discovery-sort-options">
            {DISCOVERY_SORTS.map(value => <label key={value}>
              <input type="radio" className="sr-only" name="discovery-sort" value={value} checked={sort === value} onChange={() => update({ sort: value === 'all' ? null : value })}/>
              <span>{sortLabels[value]}</span><span className="discovery-sort-indicator" aria-hidden="true"><Icon name="check" size={13} strokeWidth={2.5}/></span>
            </label>)}
          </div>
        </fieldset>
        <div className="flex gap-3 border-t border-[var(--border)] pt-5"><button type="button" className={secondaryClass} onClick={resetFilters}>{c('Сбросить', 'Tozalash', 'Reset')}</button><button type="button" className="food-primary flex-1" onClick={() => setFiltersOpen(false)}>{c('Показать', 'Ko‘rsatish', 'Show')}</button></div>
      </div>
    </Modal>}
  </section>;
}
