import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { commentOverflowIndex, type RestaurantDetail } from '@uzbite/shared';
import { useApp } from '../context/AppContext';
import { api, friendlyError } from '../lib/api';
import { cartLinePrice } from '../lib/cart-prices';
import { MAX_CART_LINES, type CartItem } from '../lib/cartStorage';
import { dishArtwork } from '../lib/catalogArtwork';
import { useDeliveryAddress } from '../lib/delivery';
import { CharacterLimitTextarea } from '../components/CharacterLimitTextarea';
import { Icon } from '../components/icons/Icon';
import { CheckoutPanel } from '../components/CheckoutPanel';
import { DeliveryAddressPicker } from '../components/DeliveryAddressPicker';
import { OrderCard, OrderStatusModal, orderRefetchInterval } from '../components/OrderCard';
import { OrderReviewDialog } from '../components/OrderReviewDialog';
import { FormError, LoadingCards, Modal, money, primaryClass, secondaryClass, useCopy } from '../components/AccountPrimitives';
import type { ActiveOrders, Quote, UserOrder } from '../components/AccountTypes';

export function OrdersPage() {
  const { user, cart, addItem, updateQuantity, clearCart, language, t } = useApp();
  const c = useCopy();
  const [checkout, setCheckout] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<UserOrder | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [addressesOpen, setAddressesOpen] = useState(false);
  const [orderComment, setOrderComment] = useState<string>();
  const [editedComment, setEditedComment] = useState<string | null>(null);
  const orders = useQuery({
    queryKey: ['orders', 'active'],
    queryFn: async ({ signal }) => (await api.get<ActiveOrders>('/orders', { params: { scope: 'active', pageSize: 1 }, signal })).data,
    enabled: Boolean(user),
    refetchInterval: query => orderRefetchInterval(query.state.data?.data[0]),
  });
  const active = orders.data?.data[0];
  const requiredReview = orders.data?.requiredReview;
  const shownOrder = active ?? requiredReview;
  const emptyCart = cart.length === 0 && !shownOrder && !orders.isPending;
  const quote = useQuery({
    queryKey: ['quote', cart.map(item => item.dishId + ':' + item.quantity).join(',')],
    queryFn: async ({ signal }) => (await api.post<{ data: Quote }>('/orders/quote', { items: cart.map(item => ({ dishId: item.dishId, quantity: item.quantity })) }, { signal })).data.data,
    enabled: Boolean(user) && cart.length > 0, retry: false,
  });
  const delivery = useDeliveryAddress();
  const address = delivery.data?.address;
  const restaurantId = cart[0]?.restaurantId ?? '';
  const restaurant = useQuery({
    queryKey: ['restaurants', 'cart', restaurantId, user?.id],
    queryFn: async ({ signal }) => (await api.get<{ data: RestaurantDetail }>('/restaurants/' + encodeURIComponent(restaurantId), { signal })).data.data,
    enabled: Boolean(user && restaurantId),
  });
  const menu = restaurant.data?.dishes ?? [];
  const menuById = new Map(menu.map(dish => [dish.id, dish]));
  const cartLines = cart.map(item => ({ item, price: cartLinePrice(item, quote.data?.items) }));
  const cartDishIds = new Set(cart.map(item => item.dishId));
  const sameRestaurantDishes = menu.filter(dish => dish.restaurantId === restaurantId && dish.isAvailable && !cartDishIds.has(dish.id));
  const subtotal = quote.data?.subtotal ?? cartLines.reduce((sum, line) => sum + line.price.total, 0);
  const pricesUpdated = cartLines.some(({ price }) => price.updated);
  const quoteReady = quote.isSuccess && !quote.isFetching;
  const logo = quote.data?.restaurant.logoUrl ?? restaurant.data?.logoUrl;
  const restaurantName = quote.data?.restaurant.name ?? restaurant.data?.name ?? c('Ваш ресторан', 'Restoraningiz', 'Your restaurant');
  const isOpen = restaurant.data?.isOpen ?? quote.data?.restaurant.isOpen;
  const rating = restaurant.data?.rating;
  const estimate = isOpen ? restaurant.data?.deliveryEstimate : null;
  const timing = estimate
    ? `${estimate.minMinutes}–${estimate.maxMinutes} ${c('мин', 'daq', 'min')}`
    : delivery.isPending || (address && restaurant.isPending)
      ? c('Считаем время…', 'Vaqt hisoblanmoqda…', 'Estimating time…')
      : c('Выбрать адрес', 'Manzil tanlang', 'Choose address');
  const comment = orderComment ?? address?.comment ?? '';
  const backTo = restaurantId ? '/restaurants/' + encodeURIComponent(restaurantId) : '/search';

  function changeQuantity(dishId: string, next: number) {
    if (next <= 0 && cart.length === 1) setOrderComment(undefined);
    updateQuantity(dishId, next);
  }

  if (!user) return <div className="mx-auto max-w-lg py-20 text-center"><Icon name="orders"/><h1 className="mt-4 text-3xl font-semibold">{c('Ваши заказы', 'Buyurtmalaringiz', 'Your orders')}</h1><p className="my-5 text-sm text-[var(--muted)]">{c('Войдите, чтобы оформить заказ.', 'Buyurtma qilish uchun kiring.', 'Sign in to place an order.')}</p><Link className={primaryClass} to="/auth" state={{ from: '/orders' }}>{c('Войти', 'Kirish', 'Sign in')}</Link></div>;
  const pageClass = ['orders-page', cart.length > 0 && 'orders-page--cart', shownOrder && cart.length === 0 && 'orders-page--current', active && cart.length === 0 && 'orders-page--tracking', emptyCart && orders.isSuccess && 'orders-page--empty'].filter(Boolean).join(' ');
  return <div className={pageClass}>
    <header className="cart-page-header">
      {cart.length > 0 && <Link to={backTo} aria-label={c('Назад', 'Orqaga', 'Back')}><Icon name="back" size={24}/></Link>}
      <h1>{cart.length ? c('Корзина', 'Savat', 'Your bag') : c('Заказы', 'Buyurtmalar', 'Orders')}</h1>
      {cart.length > 0 && <button type="button" className="cart-clear" onClick={() => setConfirmClear(true)} aria-label={c('Очистить корзину', 'Savatni tozalash', 'Clear bag')}><Icon name="trash" size={22}/></button>}
    </header>

    {orders.isPending ? <LoadingCards/> : orders.isError && !orders.data ? <div className="mb-6 space-y-3"><FormError message={friendlyError(orders.error)}/><button type="button" className={secondaryClass} onClick={() => void orders.refetch()}>{c('Повторить', 'Qayta urinish', 'Retry')}</button></div> : shownOrder && <section className="orders-current"><h2>{active ? c('Текущий заказ', 'Joriy buyurtma', 'Current order') : c('Последний заказ', 'Oxirgi buyurtma', 'Latest order')}</h2><OrderCard order={shownOrder} expanded checkedAt={orders.dataUpdatedAt} onOpen={setSelectedOrder}/></section>}

    {(cart.length > 0 || emptyCart) && <section className="cart-section" aria-label={c('Корзина', 'Savat', 'Your bag')}>
      {cart.length === 0 ? <div className="cart-empty"><span><Icon name="basket" size={36} strokeWidth={2.1}/></span><h2>{c('Корзина пуста', 'Savat bo‘sh', 'Your bag is empty')}</h2><p>{c('Добавьте блюда из ленты или меню ресторана.', 'Tasma yoki restoran menyusidan taom qo‘shing.', 'Add dishes from the feed or a restaurant menu.')}</p><Link to="/search" className="food-primary">{c('Выбрать блюда', 'Taom tanlash', 'Explore food')}</Link></div> : <div className="cart-layout">
        <div className="cart-layout-main">
          <div className="cart-restaurant-banner purchase-card">
            <div className="purchase-restaurant-logo">{logo ? <img src={logo} alt=""/> : <Icon name="restaurant" size={26}/>}</div>
            <div className="cart-restaurant-body">
              <h2><Link to={backTo} className="cart-restaurant-link">{restaurantName}<Icon name="chevron" size={19}/></Link></h2>
              <div className="cart-restaurant-meta">
                {rating != null && <span className="cart-restaurant-rating"><Icon name="star" size={15} filled/>{new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating)}</span>}
                {isOpen !== false && <button type="button" className="cart-restaurant-time" title={address?.addressText}
                  aria-label={restaurant.isError ? c('Повторить расчёт времени', 'Vaqtni qayta hisoblash', 'Retry delivery estimate') : c('Выбрать адрес доставки', 'Yetkazish manzilini tanlash', 'Choose delivery address')}
                  onClick={() => { if (restaurant.isError) void restaurant.refetch(); else setAddressesOpen(true); }}>
                  <Icon name="clock" size={15}/>{restaurant.isError ? c('Повторить расчёт', 'Qayta hisoblash', 'Retry estimate') : timing}
                </button>}
              </div>
              {isOpen !== undefined && <span className={`food-status${isOpen ? ' food-status--open' : ''}`}>
                <span className="food-status-dot"/>{isOpen ? c('Открыто сейчас', 'Hozir ochiq', 'Open now') : t('closed')}
              </span>}
            </div>
          </div>

          {pricesUpdated && quoteReady && <p role="status" className="cart-prices-notice">{c('Цены обновились. В корзине показана актуальная стоимость блюд.', 'Narxlar yangilandi. Savatda taomlarning joriy narxlari ko‘rsatilgan.', 'Prices have changed. Your bag shows the current dish prices.')}</p>}
          <div className="cart-items purchase-card">
            {cartLines.map(({ item, price }) => <CartItemRow key={item.dishId} item={item} price={price} description={menuById.get(item.dishId)?.description} onQuantityChange={next => changeQuantity(item.dishId, next)}/>)}
          </div>
          <Link className="cart-add-more purchase-card" to={backTo}>
            <span><Icon name="plus" size={19} strokeWidth={2.8}/></span>
            {c('Добавить ещё блюда', 'Yana taom qo‘shish', 'Add more dishes')}
          </Link>

          {(restaurant.isPending || (restaurant.isError && !restaurant.data) || sameRestaurantDishes.length > 0) && <section className="cart-restaurant-dishes" aria-labelledby="cart-suggestions-heading">
            <h2 id="cart-suggestions-heading">{c('От того же ресторана', 'Shu restorandan', 'From the same restaurant')}</h2>
            {restaurant.isPending ? <div className="skeleton h-28 rounded-2xl" aria-busy="true"/> : restaurant.isError && !restaurant.data ? <div className="space-y-2">
              <FormError message={friendlyError(restaurant.error)}/>
              <button type="button" className={secondaryClass} onClick={() => void restaurant.refetch()}>{c('Повторить', 'Qayta urinish', 'Retry')}</button>
            </div> : sameRestaurantDishes.length > 0 && <ul className="cart-suggestions">
              {sameRestaurantDishes.map(dish => {
                const imageUrl = dishArtwork(dish);
                return <li key={dish.id} className="cart-suggestion purchase-card">
                  <img src={imageUrl} alt="" loading="lazy"/>
                  <div className="cart-suggestion-info">
                    <h3>{dish.name}</h3>
                    <div><span>{money(dish.price, language)}</span><button type="button" className="food-primary purchase-action" disabled={isOpen === false || cart.length >= MAX_CART_LINES}
                      aria-label={`${t('add')} · ${dish.name}`} onClick={() => addItem({ ...dish, imageUrl })}><Icon name="plus" size={20} strokeWidth={2.7}/></button></div>
                  </div>
                </li>;
              })}
            </ul>}
          </section>}

          <div className="cart-options purchase-card">
            <div className="cart-option cart-option--unavailable"><Icon name="tag" size={20}/><span>{c('Промокод', 'Promokod', 'Promo code')}</span><small>{c('Недоступен', 'Mavjud emas', 'Unavailable')}</small></div>
            <button type="button" className="cart-option" onClick={() => setEditedComment(comment)}>
              <Icon name="comments" size={20}/><span>{c('Комментарий к заказу', 'Buyurtmaga izoh', 'Order comment')}</span>
              {comment.trim() && <small>{comment}</small>}<Icon name="chevron" size={17}/>
            </button>
          </div>
        </div>

        <div className="cart-sidebar">
          <section className="cart-summary" aria-labelledby="cart-total-heading">
            <div className="cart-total-card purchase-card">
              <h2 id="cart-total-heading">{c('Детали заказа', 'Buyurtma tafsilotlari', 'Order details')}</h2>
              <dl>
                <div><dt>{c('Стоимость блюд', 'Taomlar narxi', 'Food subtotal')}</dt><dd>{money(subtotal, language)}</dd></div>
                {quote.data?.deliveryIncluded ? <div><dt>{t('delivery')}</dt><dd>{c('Включена в цену', 'Narxga kiritilgan', 'Included in the price')}</dd></div>
                  : quote.data && <div><dt>{t('delivery')}</dt><dd>{money(quote.data.deliveryFee, language)}</dd></div>}
                <div className="cart-total-line"><dt>{quoteReady ? c('Итого', 'Jami', 'Total') : c('Предварительно', 'Taxminiy', 'Estimated total')}</dt><dd>{money(quote.data?.total ?? subtotal, language)}</dd></div>
              </dl>
            </div>
            {quote.isPending && <p className="cart-calculation" role="status">{c('Рассчитываем итог…', 'Jami summa hisoblanmoqda…', 'Calculating total…')}</p>}
            {quote.isError && <div className="my-3 space-y-2"><FormError message={friendlyError(quote.error)}/><button type="button" className="order-details-button" onClick={() => void quote.refetch()}>{c('Обновить расчёт', 'Qayta hisoblash', 'Refresh total')}</button></div>}
            {active && <p className="cart-calculation">{c('Новый заказ можно оформить после завершения текущего. Корзина сохранена.', 'Joriy buyurtma tugagach, yangisini yaratish mumkin. Savat saqlangan.', 'You can place a new order after the current one is completed. Your bag is saved.')}</p>}
          </section>
          <button type="button" className="food-primary purchase-action cart-checkout-button" onClick={() => setCheckout(true)}
            disabled={Boolean(active || requiredReview) || !quoteReady || !quote.data?.restaurant.isOpen || orders.isPending || orders.isError}>
            {c('Перейти к оформлению', 'Rasmiylashtirishga o‘tish', 'Continue to checkout')}<Icon name="chevron" size={18}/>
          </button>
        </div>
      </div>}
    </section>}

    {orders.data && orders.isError && <div className="mt-5 space-y-3"><FormError message={friendlyError(orders.error)}/><button type="button" className={secondaryClass} disabled={orders.isFetching} onClick={() => void orders.refetch()}>{c('Повторить', 'Qayta urinish', 'Retry')}</button></div>}
    {addressesOpen && <DeliveryAddressPicker onClose={() => setAddressesOpen(false)}/>}
    {checkout && quote.data && !quote.isError && !active && !requiredReview && <CheckoutPanel quote={quote.data} commentDraft={orderComment} onCommentChange={setOrderComment}
      onClose={() => setCheckout(false)} onComplete={created => { setOrderComment(undefined); setCheckout(false); setSelectedOrder(created); }}/>}
    {selectedOrder && <OrderStatusModal order={selectedOrder} allowManualReview={false} onClose={() => setSelectedOrder(null)}/>}
    {confirmClear && <Modal title={c('Очистить корзину?', 'Savatni tozalaysizmi?', 'Clear your bag?')} onClose={() => setConfirmClear(false)}><p className="mb-6 text-sm text-[var(--muted)]">{c('Все добавленные блюда будут удалены из корзины.', 'Qo‘shilgan barcha taomlar savatdan o‘chiriladi.', 'All items will be removed from your bag.')}</p><div className="flex gap-3"><button type="button" className={primaryClass + ' flex-1'} onClick={() => { clearCart(); setOrderComment(undefined); setConfirmClear(false); }}>{c('Очистить', 'Tozalash', 'Clear bag')}</button><button type="button" className={secondaryClass} onClick={() => setConfirmClear(false)}>{c('Отмена', 'Bekor qilish', 'Cancel')}</button></div></Modal>}
    {editedComment !== null && <Modal title={c('Комментарий к заказу', 'Buyurtmaga izoh', 'Order comment')} onClose={() => setEditedComment(null)}>
      <form onSubmit={event => { event.preventDefault(); if (commentOverflowIndex(editedComment) === undefined) { setOrderComment(editedComment); setEditedComment(null); } }}>
        <CharacterLimitTextarea value={editedComment} onValueChange={setEditedComment} autoGrow rows={2}
          aria-label={c('Комментарий к заказу', 'Buyurtmaga izoh', 'Order comment')}
          placeholder={c('Например, позвонить у подъезда', 'Masalan, kirishda qo‘ng‘iroq qiling', 'For example, call at the entrance')}/>
        <button type="submit" className={primaryClass + ' mt-3 w-full'} disabled={commentOverflowIndex(editedComment) !== undefined}>{c('Сохранить', 'Saqlash', 'Save')}</button>
      </form>
    </Modal>}
    {requiredReview && <OrderReviewDialog key={requiredReview.id} order={requiredReview}/>}
  </div>;
}

function CartItemRow({ item, price, description, onQuantityChange }: {
  item: CartItem;
  price: ReturnType<typeof cartLinePrice>;
  description?: string;
  onQuantityChange: (quantity: number) => void;
}) {
  const c = useCopy();
  const { language } = useApp();
  return <article className="cart-item">
    <img src={item.imageUrl} alt="" width="80" height="80"/>
    <div className="cart-item-details">
      <div className="cart-item-heading">
        <h3>{item.name}</h3>
        <button type="button" className="cart-item-remove" onClick={() => onQuantityChange(0)} aria-label={`${c('Удалить', 'O‘chirish', 'Remove')} · ${item.name}`}><Icon name="trash" size={18}/></button>
      </div>
      {description && <p className="cart-item-description" title={description}>{description}</p>}
      <div className="cart-item-controls">
        <div className="cart-item-price"><strong>{money(price.total, language)}</strong>
          {(item.quantity > 1 || price.updated) && <small>
            {price.updated && <s>{money(item.price, language)}</s>}{money(price.unitPrice, language)} {c('за шт.', 'dona uchun', 'each')}
          </small>}
        </div>
        <div className="cart-item-quantity">
          <button type="button" onClick={() => onQuantityChange(item.quantity - 1)} aria-label={`${c('Уменьшить количество', 'Sonini kamaytirish', 'Decrease quantity')} · ${item.name}`}><Icon name="minus" size={19} strokeWidth={2.8}/></button>
          <span>{item.quantity}</span>
          <button type="button" disabled={item.quantity >= 99} onClick={() => onQuantityChange(item.quantity + 1)} aria-label={`${c('Увеличить количество', 'Sonini oshirish', 'Increase quantity')} · ${item.name}`}><Icon name="plus" size={19} strokeWidth={2.8}/></button>
        </div>
      </div>
    </div>
  </article>;
}

export default OrdersPage;



