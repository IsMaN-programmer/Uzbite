import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { commentOverflowIndex } from '@uzbite/shared';
import { api, friendlyError } from '../lib/api';
import { invalidateDeliveryContext, useDeliveryAddress, useSelectDeliveryAddress } from '../lib/delivery';
import { useApp } from '../context/AppContext';
import { Icon } from './icons/Icon';
import { AddressEditor } from './AddressEditor';
import { CharacterLimitTextarea } from './CharacterLimitTextarea';
import { Field, FormError, inputClass, Modal, money, secondaryClass, useCopy } from './AccountPrimitives';
import type { Quote, SavedAddress, UserOrder } from './AccountTypes';

export function CheckoutPanel({ quote, commentDraft, onCommentChange, onClose, onComplete }: {
  quote: Quote;
  commentDraft?: string;
  onCommentChange: (value: string) => void;
  onClose: () => void;
  onComplete: (order: UserOrder) => void;
}) {
  const c = useCopy();
  const { user, cart, language, clearCart, refreshUser } = useApp();
  const queryClient = useQueryClient();
  const [choosingAddress, setChoosingAddress] = useState(false);
  const [addressEditor, setAddressEditor] = useState(false);
  const [addressToEdit, setAddressToEdit] = useState<SavedAddress>();
  const [recipientName, setRecipientName] = useState(user?.recipientName || user?.name || '');
  const [recipientPhone, setRecipientPhone] = useState(user?.phone || '');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'CARD'>(quote.restaurant.cashPaymentAvailable === false ? 'CARD' : 'CASH');
  const [receipt, setReceipt] = useState<{ id: string; name: string; restaurantId: string; total: number } | null>(null);
  const [cardCopied, setCardCopied] = useState(false);
  const addresses = useQuery({ queryKey: ['addresses'], queryFn: async () => (await api.get<{ data: SavedAddress[] }>('/addresses')).data.data });
  const delivery = useDeliveryAddress();
  const deliverySelection = useSelectDeliveryAddress(() => setChoosingAddress(false));

  const selectedAddress = addresses.data?.find(item => item.id === delivery.data?.address?.id)
    ?? addresses.data?.find(item => item.isDefault) ?? addresses.data?.[0];
  const addressDetails = selectedAddress && [
    selectedAddress.entrance && c(`Подъезд ${selectedAddress.entrance}`, `${selectedAddress.entrance}-kirish`, `Entrance ${selectedAddress.entrance}`),
    selectedAddress.floor && c(`этаж ${selectedAddress.floor}`, `${selectedAddress.floor}-qavat`, `floor ${selectedAddress.floor}`),
    selectedAddress.apartment && c(`кв. ${selectedAddress.apartment}`, `${selectedAddress.apartment}-xonadon`, `apt. ${selectedAddress.apartment}`),
  ].filter(Boolean).join(', ');
  const comment = commentDraft ?? selectedAddress?.comment ?? '';
  const publicationId = cart.find(item => item.publicationId)?.publicationId;

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const { restaurant, total } = quote;
      const data = new FormData(); data.append('file', file);
      const result = await api.post<{ data: { id: string } }>('/uploads/receipt', data, { params: { restaurantId: restaurant.id } });
      return { id: result.data.data.id, name: file.name, restaurantId: restaurant.id, total };
    },
    onSuccess: setReceipt,
  });
  const validReceipt = receipt?.restaurantId === quote.restaurant.id && receipt.total === quote.total ? receipt : null;
  const order = useMutation({
    mutationFn: (addressId: string) => api.post<{ data: UserOrder }>('/orders', {
      items: cart.map(item => ({ dishId: item.dishId, quantity: item.quantity })),
      addressId, recipientName, recipientPhone, paymentMethod, comment, expectedTotal: quote.total,
      ...(publicationId ? { publicationId } : {}),
      ...(paymentMethod === 'CARD' ? { receiptId: validReceipt?.id } : {}),
    }),
    onSuccess: response => {
      const created = response.data.data;
      queryClient.setQueryData(['orders', 'detail', created.id], created);
      onComplete(created);
      clearCart();
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void invalidateDeliveryContext(queryClient);
      void refreshUser();
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['quote'] });
    },
  });
  const quantity = cart.reduce((sum, item) => sum + item.quantity, 0);
  const rule = new Intl.PluralRules('ru').select(quantity);
  const itemWord = c(rule === 'one' ? 'блюдо' : rule === 'few' ? 'блюда' : 'блюд', 'ta taom', quantity === 1 ? 'item' : 'items');
  const canSubmit = Boolean(selectedAddress && quote.restaurant.isOpen && !delivery.isPending && !deliverySelection.isPending
    && !order.isPending && !upload.isPending && (paymentMethod === 'CASH'
      ? quote.restaurant.cashPaymentAvailable !== false : quote.restaurant.cardPaymentAvailable && validReceipt) && commentOverflowIndex(comment) === undefined);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit && selectedAddress) order.mutate(selectedAddress.id);
  }
  function openNewAddress() { setAddressToEdit(undefined); setAddressEditor(true); }
  function savedAddress(value: SavedAddress) {
    queryClient.setQueryData<SavedAddress[]>(['addresses'], previous => previous?.some(item => item.id === value.id) ? previous.map(item => item.id === value.id ? value : item) : [...(previous ?? []), value]);
    deliverySelection.mutate(value.id);
    setAddressEditor(false);
  }

  if (addressEditor) return <AddressEditor address={addressToEdit} onClose={() => setAddressEditor(false)} onSaved={savedAddress}/>;
  return <>
    <Modal title={c('Оформление заказа', 'Buyurtmani rasmiylashtirish', 'Checkout')}
      onClose={() => { if (!order.isPending) onClose(); }} presentation="screen" compactHeader>
      <form onSubmit={submit} className="checkout-form" aria-busy={order.isPending}>
        <div className="checkout-content">
          <section className="checkout-restaurant purchase-card" aria-label={c('Ваш заказ', 'Buyurtmangiz', 'Your order')}>
            <div className="purchase-restaurant-logo">{quote.restaurant.logoUrl ? <img src={quote.restaurant.logoUrl} alt=""/> : <Icon name="restaurant" size={26}/>}</div>
            <div><h3>{quote.restaurant.name}</h3><p>{quantity} {itemWord} · {money(quote.total, language)}</p></div>
            <button type="button" onClick={onClose} disabled={order.isPending}>{c('Изменить заказ', 'Buyurtmani o‘zgartirish', 'Edit order')}</button>
          </section>

          <section className="checkout-section purchase-card">
            <h3><Icon name="location" size={22}/>{c('Адрес доставки', 'Yetkazish manzili', 'Delivery address')}</h3>
            {addresses.isPending ? <div className="skeleton h-16 rounded-xl"/> : addresses.isError ? <><FormError message={friendlyError(addresses.error)}/><button type="button" className={secondaryClass} onClick={() => void addresses.refetch()}>{c('Повторить', 'Qayta urinish', 'Retry')}</button></> : selectedAddress ? <button type="button" className="checkout-address"
              disabled={deliverySelection.isPending || order.isPending} onClick={() => setChoosingAddress(true)}
              aria-label={`${c('Изменить адрес доставки', 'Yetkazish manzilini o‘zgartirish', 'Change delivery address')} · ${selectedAddress.addressText}`}>
              <Icon name="location" size={19}/>
              <span className="checkout-address-info"><strong>{selectedAddress.addressText}</strong><small>{addressDetails || selectedAddress.label}</small></span>
              <span className="checkout-address-art" aria-hidden="true">
                <svg viewBox="0 0 100 64" preserveAspectRatio="xMidYMid slice"><rect width="100" height="64" fill="#e9ebe7"/><path d="M0 13l26 6 7 23-33 9zM3 64l37-11 8 11z" fill="#c9ddc1"/><path d="M80 0h20v64H61l-11-18z" fill="#d4e3df"/><path d="M13-6 49 72M-8 53l118-38M49-2l16 69M-3 9l43 10" fill="none" stroke="#fdfaf5" strokeWidth="7"/><path d="M55 31a10 10 0 1 0-20 0c0 8 10 18 10 18s10-10 10-18" fill="#f86e0a"/><circle cx="45" cy="31" r="3.6" fill="white"/></svg>
                <Icon name="chevron" size={17}/>
              </span>
            </button> : <button type="button" className="checkout-address-add" onClick={openNewAddress} disabled={deliverySelection.isPending || order.isPending}><Icon name="plus" size={19}/>{c('Добавить адрес', 'Manzil qo‘shish', 'Add an address')}</button>}
            <FormError message={deliverySelection.error ? friendlyError(deliverySelection.error) : ''}/>
          </section>

          <section className="checkout-section purchase-card">
            <h3><Icon name="user" size={21}/>{c('Получатель', 'Qabul qiluvchi', 'Recipient')}</h3>
            <div className="checkout-recipient">
              <label className="checkout-field"><span>{c('Имя', 'Ism', 'Name')}</span>
                <input name="recipientName" autoComplete="name" required minLength={2} maxLength={80} value={recipientName} onChange={event => setRecipientName(event.target.value)} placeholder={c('Как к вам обращаться', 'Ismingiz', 'Your name')} disabled={order.isPending}/>
              </label>
              <label className="checkout-field checkout-field--phone"><span>{c('Телефон', 'Telefon', 'Phone')}</span>
                <input name="recipientPhone" type="tel" autoComplete="tel" required pattern="\+?[0-9 \(\)\-]{9,20}" maxLength={25} value={recipientPhone} onChange={event => setRecipientPhone(event.target.value)} placeholder="+998 90 123 45 67" disabled={order.isPending}/><Icon name="phone" size={17}/>
              </label>
            </div>
          </section>

          <section className="checkout-section purchase-card">
            <h3 id="checkout-payment-heading"><Icon name="card" size={22}/>{c('Способ оплаты', 'To‘lov usuli', 'Payment method')}</h3>
            <div className="checkout-payment" role="group" aria-labelledby="checkout-payment-heading">
              <button type="button" aria-pressed={paymentMethod === 'CASH'} disabled={quote.restaurant.cashPaymentAvailable === false || order.isPending} onClick={() => setPaymentMethod('CASH')}>
                <Icon name="cash" size={27}/>{c('Наличными', 'Naqd pul', 'Cash')}{paymentMethod === 'CASH' && <span className="checkout-payment-check"><Icon name="check" size={12}/></span>}
              </button>
              <button type="button" aria-pressed={paymentMethod === 'CARD'} disabled={!quote.restaurant.cardPaymentAvailable || order.isPending} onClick={() => setPaymentMethod('CARD')}>
                <Icon name="card" size={25}/>{c('Картой', 'Karta', 'Card')}{paymentMethod === 'CARD' && <span className="checkout-payment-check"><Icon name="check" size={12}/></span>}
              </button>
            </div>
            {!quote.restaurant.cardPaymentAvailable && <p className="checkout-hint">{c('Оплата картой пока недоступна.', 'Karta orqali to‘lash hozircha mavjud emas.', 'Card payment is currently unavailable.')}</p>}
            {paymentMethod === 'CARD' && quote.restaurant.cardPaymentAvailable && <div className="checkout-transfer">
              {quote.restaurant.paymentRecipient && <p className="break-words text-sm font-semibold">{quote.restaurant.paymentRecipient}</p>}
              {quote.restaurant.paymentDetails && <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="break-words text-sm font-semibold">{quote.restaurant.paymentDetails.replace(/^(\d{4})(\d{4})(\d{4})(\d{4,7})$/, '$1 $2 $3 $4')}</span>
                {navigator.clipboard && /^\d{16,19}$/.test(quote.restaurant.paymentDetails) && <button type="button" className={secondaryClass}
                  onClick={() => { void navigator.clipboard.writeText(quote.restaurant.paymentDetails!).then(() => setCardCopied(true), () => setCardCopied(false)); }}>
                  {cardCopied ? c('Скопировано', 'Nusxalandi', 'Copied') : c('Скопировать номер', 'Raqamni nusxalash', 'Copy number')}
                </button>}
              </div>}
              {quote.restaurant.paymentQrUrl && <img src={quote.restaurant.paymentQrUrl} alt={c('QR-код для оплаты', 'To‘lov QR kodi', 'Payment QR code')} className="mx-auto size-36 rounded-xl bg-white object-contain p-2"/>}
              <p className="text-xs leading-relaxed text-[var(--muted)]">{quote.restaurant.paymentInstructions || c('Оплатите в банковском приложении и приложите чек. Оплату подтвердит ресторан.', 'Bank ilovasida to‘lang va chekni yuklang. To‘lovni restoran tasdiqlaydi.', 'Pay in your banking app and upload a receipt. The restaurant will verify the payment.')}</p>
              <Field label={c('Чек об оплате', 'To‘lov cheki', 'Payment receipt')}><input className={inputClass} type="file" accept="image/jpeg,image/png,image/webp" disabled={upload.isPending || order.isPending} onChange={event => { const file = event.target.files?.[0]; setReceipt(null); if (file) upload.mutate(file); }}/></Field>
              {upload.isPending && <p role="status" className="checkout-hint">{c('Загружаем чек…', 'Chek yuklanmoqda…', 'Uploading receipt…')}</p>}
              {validReceipt && <p className="flex items-center gap-2 break-all text-xs text-emerald-600"><Icon name="check" size={16}/>{validReceipt.name}</p>}
              {receipt && !validReceipt && <FormError message={c('Сумма изменилась. Уточните перевод у ресторана и приложите актуальный чек.', 'Summa o‘zgardi. To‘lovni restoran bilan aniqlashtiring va amaldagi chekni yuklang.', 'The total changed. Check the transfer with the restaurant and upload the current receipt.')}/>}
              <FormError message={upload.error ? friendlyError(upload.error) : ''}/>
            </div>}
          </section>

          <section className="checkout-section checkout-comment purchase-card">
            <h3><Icon name="comments" size={22}/>{c('Комментарий курьеру', 'Kuryerga izoh', 'Note for the courier')}</h3>
            <CharacterLimitTextarea name="comment" autoGrow rows={1} value={comment} onValueChange={onCommentChange}
              aria-label={c('Комментарий курьеру', 'Kuryerga izoh', 'Note for the courier')}
              placeholder={c('Например, позвонить у подъезда', 'Masalan, kirishda qo‘ng‘iroq qiling', 'For example, call at the entrance')} disabled={order.isPending}/>
          </section>
          <FormError message={order.error ? friendlyError(order.error) : ''}/>
        </div>
        <footer className="checkout-footer">
          <div><span>{c('Итого к оплате', 'To‘lash uchun jami', 'Total to pay')}</span><strong>{money(quote.total, language)}</strong></div>
          <button type="submit" className="food-primary purchase-action" disabled={!canSubmit}>{order.isPending ? c('Оформляем…', 'Yaratilmoqda…', 'Placing order…') : c('Подтвердить заказ', 'Buyurtmani tasdiqlash', 'Place order')}</button>
        </footer>
      </form>
    </Modal>
    {choosingAddress && <Modal title={c('Адрес доставки', 'Yetkazish manzili', 'Delivery address')} onClose={() => setChoosingAddress(false)}>
      <div className="space-y-3">{addresses.data?.map(address => <button key={address.id} type="button" disabled={deliverySelection.isPending} aria-pressed={address.id === selectedAddress?.id} className="checkout-address-option" onClick={() => deliverySelection.mutate(address.id)}><Icon name="location" size={21}/><span><strong>{address.label}</strong><span>{address.addressText}</span></span>{address.id === selectedAddress?.id && <Icon name="check" size={18}/>}</button>)}</div>
      <FormError message={deliverySelection.error ? friendlyError(deliverySelection.error) : ''}/>
      <div className="mt-5 flex flex-wrap gap-3"><button type="button" className={secondaryClass} onClick={() => { setChoosingAddress(false); openNewAddress(); }}><Icon name="plus" size={17}/>{c('Добавить адрес', 'Manzil qo‘shish', 'Add address')}</button>{selectedAddress && <button type="button" className={secondaryClass} onClick={() => { setAddressToEdit(selectedAddress); setAddressEditor(true); setChoosingAddress(false); }}><Icon name="edit" size={17}/>{c('Редактировать', 'Tahrirlash', 'Edit')}</button>}</div>
    </Modal>}
  </>;
}

