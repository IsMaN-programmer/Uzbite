import { yandexPin } from '../lib/yandex-pin';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ACTIVE_ORDER_STATUSES, ORDER_STATUSES, type Notification, type RestaurantDetail } from '@uzbite/shared';
import { useApp } from '../context/AppContext';
import { api, friendlyError } from '../lib/api';
import { discoveryRestaurantArtwork } from '../lib/catalogArtwork';
import { useDeliveryAddress } from '../lib/delivery';
import { categoryLabel } from '../lib/discovery';
import { Icon } from './icons/Icon';
import { FormError, Modal, money, useCopy } from './AccountPrimitives';
import type { OrderItem, UserOrder } from './AccountTypes';
import { RestaurantSupportDialog } from './RestaurantSupportDialog';
import { OrderNotificationsButton, useOrderNotices } from './OrderNotificationsButton';
import { OrderReviewDialog } from './OrderReviewDialog';

const stages: readonly UserOrder['status'][] = ORDER_STATUSES.filter(status => status !== 'CANCELLED' && status !== 'READY');
const stageIndex = (status: UserOrder['status']) => stages.indexOf(status === 'READY' ? 'PREPARING' : status);
export function isActiveOrder(order: UserOrder) { return ACTIVE_ORDER_STATUSES.some(status => status === order.status); }
export function orderRefetchInterval(order?: UserOrder) {
  if (!order || !isActiveOrder(order)) return false;
  return order.demoProgress ? 2500 : 15000;
}

function useOrderPresentation(order: UserOrder) {
  const c = useCopy();
  const { language } = useApp();
  const stage = stageIndex(order.status);
  const labels: Record<UserOrder['status'], string> = {
    PENDING_ACCEPTANCE: c('Ожидание', 'Kutilmoqda', 'Waiting'),
    ACCEPTED: c('Принят', 'Qabul qilindi', 'Accepted'),
    PREPARING: c('Готовится', 'Tayyorlanmoqda', 'Preparing'),
    READY: c('Готов к выдаче', 'Olib ketishga tayyor', 'Ready for pickup'),
    DELIVERING: c('Доставляется', 'Yetkazilmoqda', 'On the way'),
    DELIVERED: c('Доставлено', 'Yetkazildi', 'Delivered'),
    CANCELLED: c('Отменён', 'Bekor qilindi', 'Cancelled'),
  };
  const descriptions: Record<UserOrder['status'], string> = {
    PENDING_ACCEPTANCE: c('Ждём подтверждения ресторана', 'Restoran tasdig‘i kutilmoqda', 'Waiting for the restaurant to confirm'),
    ACCEPTED: c('Ресторан принял ваш заказ', 'Restoran buyurtmangizni qabul qildi', 'The restaurant accepted your order'),
    PREPARING: c('Ресторан готовит ваш заказ', 'Restoran buyurtmangizni tayyorlamoqda', 'The restaurant is preparing your order'),
    READY: c('Ресторан собрал заказ и передаст его курьеру', 'Restoran buyurtmani kuryerga topshiradi', 'Your order is ready for the courier'),
    DELIVERING: c('Курьер везёт ваш заказ', 'Kuryer buyurtmangizni olib kelmoqda', 'Your courier is on the way'),
    DELIVERED: c('Ваш заказ доставлен', 'Buyurtmangiz yetkazildi', 'Your order has arrived'),
    CANCELLED: '',
  };
  const locale = language === 'en' ? 'en-GB' : language === 'uz' ? 'uz-UZ' : 'ru-RU';
  const updated = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(order.updatedAt));
  const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(order.createdAt));
  const restaurantName = order.restaurantName || order.restaurant?.name || c('Ресторан', 'Restoran', 'Restaurant');
  const paymentLabel = ({
    PENDING: c('Ожидает оплаты', 'To‘lov kutilmoqda', 'Awaiting payment'),
    AWAITING_PAYMENT: c('Ожидает оплаты', 'To‘lov kutilmoqda', 'Awaiting payment'),
    PENDING_CONFIRMATION: c('На проверке', 'Tekshirilmoqda', 'Being verified'),
    AWAITING_CONFIRMATION: c('На проверке', 'Tekshirilmoqda', 'Being verified'),
    PAID: c('Оплачено', 'To‘landi', 'Paid'),
    REJECTED: c('Оплата отклонена', 'To‘lov rad etildi', 'Payment rejected'),
    REFUNDED: c('Оплата возвращена', 'To‘lov qaytarildi', 'Payment refunded'),
  } as Record<string, string>)[order.payment?.status ?? ''] || c('Не указано', 'Ko‘rsatilmagan', 'Not specified');
  return { c, language, locale, stage, labels, descriptions, label: labels[order.status], description: descriptions[order.status], updated, date, restaurantName, paymentLabel };
}

function useOrderRestaurant(order: UserOrder) {
  const { user } = useApp();
  const { data: restaurant } = useQuery({
    queryKey: ['restaurant', order.restaurantId, user?.id],
    queryFn: async ({ signal }) => (await api.get<{ data: RestaurantDetail }>('/restaurants/' + encodeURIComponent(order.restaurantId), { signal })).data.data,
    staleTime: 60000,
  });
  const delivery = useDeliveryAddress();
  const address = order.addressSnapshot;
  const destination = delivery.data?.address;
  const estimate = address && destination && address.latitude === destination.latitude && address.longitude === destination.longitude
    ? restaurant?.deliveryEstimate : null;
  const cover = discoveryRestaurantArtwork(restaurant ?? { id: order.restaurantId, coverUrl: '' })
    || order.restaurant?.coverUrl || order.restaurant?.imageUrl;
  const logo = restaurant?.logoUrl || order.restaurant?.logoUrl;
  return { restaurant, estimate, cover, logo };
}

function ActiveOrderOverview({ order, checkedAt }: { order: UserOrder; checkedAt: number }) {
  const { c, language, locale, stage, labels, descriptions, label, description, updated, restaurantName } = useOrderPresentation(order);
  const { restaurant, estimate, cover, logo } = useOrderRestaurant(order);
  const cuisines = (restaurant?.cuisines ?? restaurant?.categories?.map(category => category.name) ?? [])
    .slice(0, 2).map(name => categoryLabel(name, language)).join(' · ');
  const createdAt = Date.parse(order.createdAt);
  const latestArrival = estimate ? createdAt + estimate.maxMinutes * 60000 : 0;
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const arrival = estimate && latestArrival > Math.max(checkedAt, Date.parse(order.updatedAt))
    ? `${time.format(createdAt + estimate.minMinutes * 60000)}–${time.format(latestArrival)}` : null;
  const icons = ['clock', 'check', 'utensils', 'delivery'];
  return <>
    <Link className="order-active-cover" to={'/restaurants/' + encodeURIComponent(order.restaurantId)}>
      {cover && <img className="order-active-cover-photo" src={cover} alt=""/>}
      <span className="order-active-cover-caption">
        <span className="order-active-cover-logo">{logo ? <img src={logo} alt=""/> : <Icon name="restaurant" size={24}/>}</span>
        <span><strong>{restaurantName}</strong>{cuisines && <small>{cuisines}</small>}</span>
      </span>
    </Link>
    <div className="order-active-body">
      <div className="order-active-status">
        <div className="order-active-status-main">
          <span className="order-preview-icon"><Icon name={icons[stage]} size={22} strokeWidth={2}/></span>
          <div className="order-active-status-copy">
            <div><h3 aria-live="polite">{label}</h3><p>{description}</p></div>
            {/* Reserve enough room for the longest active status in the current language. */}
            {ACTIVE_ORDER_STATUSES.map(status => <div key={status} className="order-active-status-placeholder" aria-hidden="true">
              <strong>{labels[status]}</strong><p>{descriptions[status]}</p>
            </div>)}
          </div>
        </div>
        <div className="order-active-arrival">
          <Icon name="clock" size={16}/><div>
            <small>{arrival ? c('Примерно в', 'Taxminiy vaqt', 'Estimated arrival') : c('Обновлено в', 'Yangilandi', 'Updated at')}</small>
            <strong>{arrival || updated}</strong>
          </div>
        </div>
      </div>
      <OrderTimeline order={order}/>
      <OrderPreview order={order}/>
    </div>
  </>;
}

function OrderTimeline({ order }: { order: UserOrder }) {
  const c = useCopy();
  const stage = stageIndex(order.status);
  const labels = [c('Оформлен', 'Buyurtma', 'Placed'), c('Принят', 'Qabul qilindi', 'Accepted'), c('Готовится', 'Tayyorlash', 'Preparing'), c('В пути', 'Yo‘lda', 'On the way'), c('Доставлено', 'Yetkazildi', 'Delivered')];
  return <ol className="order-timeline" aria-label={c('Этапы заказа', 'Buyurtma bosqichlari', 'Order progress')}>{labels.map((label, index) => <li key={stages[index]} className={index < stage ? 'is-complete' : index === stage ? 'is-current' : ''} aria-current={index === stage ? 'step' : undefined}>
    <span className="order-step-dot" aria-hidden="true">{index < stage && <Icon name="check" size={12} strokeWidth={2.7}/>}</span><span className="order-step-label">{label}</span>
  </li>)}</ol>;
}

function OrderPreview({ order }: { order: UserOrder }) {
  const c = useCopy();
  const address = order.addressSnapshot?.addressText;
  const previewItems = order.items.slice(0, 2);
  const remaining = order.items.length - previewItems.length;
  return <div className="order-card-preview">
    {previewItems.length > 0 && <div className="order-preview-row">
      <span className="order-preview-icon"><Icon name="dish" size={20} strokeWidth={2}/></span>
      <div><h4>{c('Состав заказа', 'Buyurtma tarkibi', 'Order items')}</h4>
        <ul>{previewItems.map(item => <li key={item.id}>{item.dishName || item.nameSnapshot || item.name} <small>× {item.quantity}</small></li>)}</ul>
        {remaining > 0 && <small>{c('Ещё позиций', 'Yana taomlar', 'More items')} · {remaining}</small>}
      </div>
    </div>}
    {address && <div className="order-preview-row">
      <span className="order-preview-icon"><Icon name="location" size={20} strokeWidth={2}/></span>
      <div><h4>{c('Адрес доставки', 'Yetkazish manzili', 'Delivery address')}</h4><p>{address}</p></div>
    </div>}
  </div>;
}

export function OrderCard({ order, expanded = false, checkedAt = 0, onOpen }: { order: UserOrder; expanded?: boolean; checkedAt?: number; onOpen: (order: UserOrder) => void }) {
  const { c, language, label, date, restaurantName } = useOrderPresentation(order);
  const [reviewOpen, setReviewOpen] = useState(false);
  const active = isActiveOrder(order);
  const tracking = expanded && active;
  const total = money(order.total, language);
  return <>
    <article className={'order-card ' + (tracking ? 'order-card--active' : '')}>
      {tracking ? <ActiveOrderOverview order={order} checkedAt={checkedAt}/> : <header className="order-history-header"><div><p>#{order.number || order.id.slice(-8).toUpperCase()} · {date}</p><Link to={'/restaurants/' + order.restaurantId}>{restaurantName}</Link></div><span className={'order-status-badge ' + (order.status === 'DELIVERED' ? 'is-delivered' : '')}>{label}</span></header>}
      <div className="order-card-bottom">
        {tracking ? <div className="order-active-total"><small>{c('Сумма заказа', 'Buyurtma summasi', 'Order total')}</small><strong>{total}</strong></div> : <strong>{total}</strong>}
        <button type="button" className={tracking ? 'food-primary purchase-action order-track-button' : active ? 'food-primary' : 'order-details-button'} onClick={() => onOpen(order)}>
          {tracking && <Icon name="location" size={18} strokeWidth={2}/>}
          {active ? c('Отследить заказ', 'Buyurtmani kuzatish', 'Track order') : c('Подробнее', 'Batafsil', 'View details')}<Icon name="chevron" size={17}/>
        </button>
      </div>
      {!expanded && order.status === 'DELIVERED' && !order.review && <button type="button" className="order-review-button" onClick={() => setReviewOpen(true)}><Icon name="star" size={17}/>{c('Оценить заказ', 'Buyurtmani baholash', 'Rate your order')}</button>}
      {order.review && <p className="order-review-published"><Icon name="check" size={15}/>{c('Отзыв опубликован', 'Fikr joylandi', 'Review published')}</p>}
    </article>
    {reviewOpen && <OrderReviewDialog order={order} onClose={() => setReviewOpen(false)}/>}
  </>;
}

export function OrderStatusModal({ order, onClose, allowManualReview = true }: { order: UserOrder; onClose: () => void; allowManualReview?: boolean }) {
  const { t } = useApp();
  const result = useQuery({
    queryKey: ['orders', 'detail', order.id], initialData: order,
    queryFn: async ({ signal }) => (await api.get<{ data: UserOrder }>('/orders/' + encodeURIComponent(order.id), { signal })).data.data,
    refetchInterval: query => orderRefetchInterval(query.state.data),
  });
  const current = result.data;
  const { c, language, locale, restaurantName, paymentLabel } = useOrderPresentation(current);
  const notices = useOrderNotices(current.id, orderRefetchInterval(current) || 15000);
  const { restaurant, estimate, cover, logo } = useOrderRestaurant(current);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [details, setDetails] = useState<'address' | 'payment' | null>(null);
  const address = current.addressSnapshot;
  const elapsedMinutes = Math.max(0, result.dataUpdatedAt - Date.parse(current.createdAt)) / 60000;
  const remainingMinutes = estimate && isActiveOrder(current)
    ? Math.ceil((estimate.minMinutes + estimate.maxMinutes) / 2 - elapsedMinutes) : 0;
  const minutes = c('мин', 'daq', 'min');
  const rating = restaurant?.rating;
  const thumbnail = cover || logo;
  const orderNumber = current.number || current.id.slice(-8).toUpperCase();
  const addressTitle = c('Адрес доставки', 'Yetkazish manzili', 'Delivery address');
  const paymentTitle = c('Оплата', 'To‘lov', 'Payment');
  const addressText = address?.addressText || c('Не указан', 'Ko‘rsatilmagan', 'Not specified');
  const addressDetails = [
    address?.entrance && c(`Подъезд ${address.entrance}`, `${address.entrance}-kirish`, `Entrance ${address.entrance}`),
    address?.floor && c(`этаж ${address.floor}`, `${address.floor}-qavat`, `floor ${address.floor}`),
    address?.apartment && c(`кв. ${address.apartment}`, `${address.apartment}-xonadon`, `apt. ${address.apartment}`),
  ].filter(Boolean).join(', ');
  const cash = current.payment?.method === 'CASH';
  const paymentMethod = current.payment
    ? cash ? c('Наличными', 'Naqd pul', 'Cash') : c('Картой', 'Karta', 'Card')
    : c('Не указана', 'Ko‘rsatilmagan', 'Not specified');
  const onDelivery = cash && isActiveOrder(current) && ['PENDING', 'AWAITING_PAYMENT'].includes(current.payment?.status ?? '');
  const paymentSummary = onDelivery ? c('При получении', 'Qabul qilganda', 'On delivery') : paymentLabel;
  return <>
    <Modal title={`${c('Заказ', 'Buyurtma', 'Order')} #${orderNumber}`} onClose={onClose} presentation="screen" compactHeader
      headerAction={<OrderNotificationsButton key={current.id} order={current} notices={notices}/>}>
      <div className="order-status-screen">
        <div className="order-status-content">
          {result.isError && <div className="space-y-2"><FormError message={friendlyError(result.error)}/><button type="button" className="order-details-button" onClick={() => void result.refetch()}>{c('Обновить статус', 'Holatni yangilash', 'Refresh status')}</button></div>}
          <OrderTrackingHero order={current} remainingMinutes={remainingMinutes}/>

          <Link className="order-tracking-restaurant" to={'/restaurants/' + encodeURIComponent(current.restaurantId)} onClick={onClose}>
            <span className="order-tracking-restaurant-image">{thumbnail ? <img src={thumbnail} alt=""/> : <Icon name="restaurant" size={23}/>}</span>
            <span className="order-tracking-restaurant-info">
              <strong>{restaurantName}</strong>
              {(rating != null || estimate) && <span className="order-tracking-restaurant-meta">
                {rating != null && <span><Icon className="order-tracking-star" name="star" size={16} filled/>{new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating)}</span>}
                {estimate && <span><Icon name="clock" size={17}/>{estimate.minMinutes}–{estimate.maxMinutes} {minutes}</span>}
              </span>}
            </span>
            <Icon name="chevron" size={20}/>
          </Link>

          {current.status !== 'CANCELLED' && <OrderTrackingTimeline order={current} notices={notices.data?.pages.flatMap(page => page.data) ?? []}/>}
          {allowManualReview && current.status === 'DELIVERED' && !current.review && <button type="button" className="order-review-button" onClick={() => setReviewOpen(true)}><Icon name="star" size={18}/>{c('Оценить заказ', 'Buyurtmani baholash', 'Rate your order')}</button>}
          {current.review && <p className="order-review-published"><Icon name="check" size={16}/>{c('Отзыв опубликован', 'Fikr joylandi', 'Review published')}</p>}
          {current.items.length > 0 && <OrderComposition items={current.items}/>}

          <div className="order-tracking-details">
            <button type="button" className="order-tracking-detail purchase-card" onClick={() => setDetails('address')}>
              <Icon name="location" size={19}/>
              <span><span>{addressTitle}</span><strong>{addressText}</strong>{addressDetails && <small>{addressDetails}</small>}</span>
              <Icon name="chevron" size={16}/>
            </button>
            <button type="button" className="order-tracking-detail purchase-card" onClick={() => setDetails('payment')}>
              <Icon name={cash ? 'cash' : 'card'} size={19}/>
              <span><span>{paymentTitle}</span><strong>{paymentMethod}</strong>{current.payment && <small className={current.payment.status === 'REJECTED' ? 'order-payment-reason' : undefined}>{paymentSummary}</small>}</span>
              <Icon name="chevron" size={16}/>
            </button>
          </div>

          <button type="button" className="order-support-button purchase-card" onClick={() => setSupportOpen(true)}><Icon name="comments" size={22} strokeWidth={2}/>{c('Связаться с поддержкой', 'Yordam bilan bog‘lanish', 'Contact support')}</button>
        </div>
      </div>
    </Modal>
    {details === 'address' && <Modal title={addressTitle} onClose={() => setDetails(null)}>
      <dl className="order-tracking-dialog-details">
        <div><dt>{c('Адрес', 'Manzil', 'Address')}</dt><dd>{addressText}{addressDetails && <small>{addressDetails}</small>}</dd></div>
        <div><dt>{c('Получатель', 'Qabul qiluvchi', 'Recipient')}</dt><dd>{current.recipientName}<small>{current.recipientPhone}</small></dd></div>
        {address?.comment && <div><dt>{c('Комментарий курьеру', 'Kuryerga izoh', 'Note for the courier')}</dt><dd>{address.comment}</dd></div>}
      </dl>
      {address && Number.isFinite(address.latitude) && Number.isFinite(address.longitude) &&
        <a className="mt-4 flex items-center gap-2 text-sm font-semibold text-brand" href={yandexPin(address)} target="_blank" rel="noreferrer">
          <Icon name="location"/>{c('Открыть в Яндекс Картах', 'Yandex Xaritalarda ochish', 'Open in Yandex Maps')}
        </a>}
    </Modal>}
    {details === 'payment' && <Modal title={paymentTitle} onClose={() => setDetails(null)}>
      <dl className="order-tracking-dialog-details">
        <div><dt>{c('Способ оплаты', 'To‘lov usuli', 'Payment method')}</dt><dd>{paymentMethod}
          {current.payment && <small>{paymentSummary}</small>}
          {current.payment?.rejectionReason && <small className="order-payment-reason">{current.payment.rejectionReason}</small>}
        </dd></div>
      </dl>
      <dl className="order-tracking-total">
        <div><dt>{c('Стоимость блюд', 'Taomlar narxi', 'Food subtotal')}</dt><dd>{money(current.subtotal, language)}</dd></div>
        <div><dt>{t('delivery')}</dt><dd>{current.addressSnapshot?.deliveryIncluded
          ? c('Включена в цену', 'Narxga kiritilgan', 'Included in the price') : money(current.deliveryFee, language)}</dd></div>
        <div><dt>{c('Итого', 'Jami', 'Total')}</dt><dd>{money(current.total, language)}</dd></div>
      </dl>
    </Modal>}
    {reviewOpen && <OrderReviewDialog order={current} onClose={() => setReviewOpen(false)}/>}
    {supportOpen && <RestaurantSupportDialog order={current} onClose={() => setSupportOpen(false)}/>}
  </>;
}

function OrderTrackingHero({ order, remainingMinutes }: { order: UserOrder; remainingMinutes: number }) {
  const { c, label, description, updated } = useOrderPresentation(order);
  const active = isActiveOrder(order);
  return <section className="order-tracking-hero" data-status={order.status} data-active={active}>
    <div className="order-tracking-hero-copy">
      <h3 aria-live="polite">{label}</h3>
      {description && <p>{description}</p>}
      <span className="order-tracking-time"><Icon name="clock" size={17} strokeWidth={2}/>
        {remainingMinutes > 0
          ? c(`Осталось около ${remainingMinutes} мин`, `Taxminan ${remainingMinutes} daqiqa qoldi`, `About ${remainingMinutes} min left`)
          : <time dateTime={order.updatedAt}>{c('Обновлено в', 'Yangilandi', 'Updated at')} {updated}</time>}
      </span>
    </div>
  </section>;
}

function OrderTrackingTimeline({ order, notices }: { order: UserOrder; notices: Notification[] }) {
  const { c, stage, locale } = useOrderPresentation(order);
  const labels = [
    c('Заказ оформлен', 'Buyurtma rasmiylashtirildi', 'Order placed'),
    c('Принят рестораном', 'Restoran qabul qildi', 'Accepted by the restaurant'),
    c('Готовится', 'Tayyorlanmoqda', 'Preparing'),
    c('Курьер в пути', 'Kuryer yo‘lda', 'Courier on the way'),
    c('Доставлено', 'Yetkazildi', 'Delivered'),
  ];
  const times = new Map([[order.status === 'READY' ? 'PREPARING' : order.status, order.updatedAt], [stages[0], order.createdAt]]);
  for (const notice of notices) {
    const status = notice.metadata?.status;
    if (notice.type === 'ORDER_STATUS' && status) times.set(status, notice.createdAt);
  }
  const timeFormat = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  return <ol className="order-tracking-timeline purchase-card" aria-label={c('Этапы заказа', 'Buyurtma bosqichlari', 'Order progress')}>
    {stages.map((status, index) => {
      const now = index === stage && isActiveOrder(order);
      const done = index < stage || index === stage && order.status === 'DELIVERED';
      const time = index <= stage ? times.get(status) : undefined;
      return <li key={status} className={now ? 'is-current' : done ? 'is-complete' : undefined} aria-current={index === stage ? 'step' : undefined}>
        <span className="order-tracking-marker" aria-hidden="true">{done && <Icon name="check" size={14} strokeWidth={2.7}/>}</span>
        <span className="order-tracking-step"><strong>{labels[index]}</strong>
          {now && index > 0 ? <small>{c('Сейчас', 'Hozir', 'Now')}</small> : time && <time dateTime={time}>{timeFormat.format(new Date(time))}</time>}
        </span>
      </li>;
    })}
  </ol>;
}

function OrderComposition({ items }: { items: OrderItem[] }) {
  const c = useCopy();
  const { language } = useApp();
  return <section className="order-composition purchase-card" aria-labelledby="order-composition-heading">
    <ul>{items.map((item, index) => <li key={item.id}>
      <span className="order-composition-photo">{item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy"/> : <Icon name="dish" size={22}/>}</span>
      <div>
        {index === 0 && <h3 id="order-composition-heading">{c('Состав заказа', 'Buyurtma tarkibi', 'Order items')}</h3>}
        <div className="order-composition-line"><span>{item.dishName || item.nameSnapshot || item.name} <small>×{item.quantity}</small></span><strong>{money(item.total ?? Number(item.unitPrice) * item.quantity, language)}</strong></div>
      </div>
    </li>)}</ul>
  </section>;
}
