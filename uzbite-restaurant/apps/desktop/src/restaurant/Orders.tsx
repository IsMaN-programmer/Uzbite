import { useRef, useState } from 'react';
import type { RestaurantBranchData, RestaurantOrderAction, RestaurantOrderStage, RestaurantWorkOrder } from '@uzbite/shared';
import { Icon } from './Icon';
import { restaurantPhoneContact } from './contact-links';
import { activityLabels, Badge, Button, dateTime, Empty, Field, IconButton, Media, Modal, money, Notice, timeOnly, useOperation, type BranchCommand } from './ui';
import { BranchMap, type BranchPoint } from './BranchMap';
import { yandexPin } from './yandex-pin';

const lanes = [
  { id: 'new', name: 'Новые', stages: ['PENDING_ACCEPTANCE'] },
  { id: 'kitchen', name: 'На кухне', stages: ['ACCEPTED', 'PREPARING'] },
  { id: 'ready', name: 'К выдаче', stages: ['READY'] },
  { id: 'delivery', name: 'В доставке', stages: ['DELIVERING'] },
] as const;
type Filter = 'active' | 'history' | typeof lanes[number]['id'];
const statuses: Record<RestaurantOrderStage, { label: string; tone: string }> = {
  PENDING_ACCEPTANCE: { label: 'Новый', tone: 'new' },
  ACCEPTED: { label: 'Принят', tone: 'info' },
  PREPARING: { label: 'На кухне', tone: 'info' },
  READY: { label: 'К выдаче', tone: 'success' },
  DELIVERING: { label: 'В доставке', tone: 'violet' },
  DELIVERED: { label: 'Доставлен', tone: 'success' },
  CANCELLED: { label: 'Отменён', tone: 'danger' },
};
export function OrderStatus({ status }: { status: RestaurantOrderStage }) {
  const { label, tone } = statuses[status];
  return <span className="rs-order-status" data-tone={tone}><i aria-hidden="true"/>{label}</span>;
}
const paymentLabels = {
  AWAITING_PAYMENT: 'Ожидает оплаты', AWAITING_CONFIRMATION: 'Чек на проверке', PAID: 'Оплачен',
  REJECTED: 'Платёж отклонён', REFUNDED: 'Возврат оформлен',
};
const courierLabels = { OFFERED: 'Ждём принятия', ACCEPTED: 'Принял задание', PICKED_UP: 'Забрал заказ', DECLINED: 'Отказался', DELIVERED: 'Доставил', CANCELLED: 'Отменено' };

const steps = [
  { id: 'location', icon: 'pin', title: 'Точка на карте', detail: 'Адрес и вход для курьера', action: 'Выбрать', target: 'settings' },
  { id: 'contact', icon: 'phone', title: 'Контакты', detail: 'Телефон или Telegram поддержки', action: 'Заполнить', target: 'settings' },
  { id: 'menu', icon: 'menu', title: 'Первое доступное блюдо', detail: 'Название, цена и наличие', action: 'Добавить', target: 'menu' },
  { id: 'payment', icon: 'wallet', title: 'График и способы оплаты', detail: 'Время работы, наличные или перевод', action: 'Настроить', target: 'payment' },
] as const;
type SetupTarget = typeof steps[number]['target'];
const isFinished = (o: RestaurantWorkOrder) => o.status === 'DELIVERED' || o.status === 'CANCELLED';
const amount = new Intl.NumberFormat('ru-RU');
const inLane = (order: RestaurantWorkOrder, lane: typeof lanes[number]) => lane.stages.some(status => status === order.status);

export function Orders({ data, run, onCourier, onSetup, onOpenShift, initialOrder }: {
  data: RestaurantBranchData; run: BranchCommand; onCourier: (id: string) => void;
  onSetup?: (target: SetupTarget) => void; onOpenShift?: () => void; initialOrder?: string;
}) {
  const [filter, setFilter] = useState<Filter>(() => data.orders.some(order => order.id === initialOrder && isFinished(order)) ? 'history' : 'active');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(initialOrder ?? '');
  const [creating, setCreating] = useState(false);
  const [kitchen, setKitchen] = useState(false);
  const details = useRef<HTMLElement>(null);
  const branch = data.branch;
  const storefront = import.meta.env.VITE_UZBITE_CUSTOMER_URL;
  const active = data.orders.filter(order => !isFinished(order));
  const lane = lanes.find(entry => entry.id === filter);
  const history = filter === 'history';
  const term = query.trim().toLocaleLowerCase().replace(/^#/, '');
  const shown = (history ? data.orders.filter(isFinished) : active).filter(order =>
    (!lane || inLane(order, lane)) && (!term || [order.number, order.recipient, order.district, order.recipientPhone ?? '', ...order.items.map(item => item.name)]
      .some(value => value.toLocaleLowerCase().includes(term))));
  const chosen = shown.find(order => order.id === selectedId) ?? (history ? undefined : shown[0]);
  const needsSetup = !branch.published || (branch.manuallyPaused && branch.setupSteps.length > 0);
  const select = (id: string) => {
    setSelectedId(id);
    if (window.matchMedia('(max-width: 900px)').matches) requestAnimationFrame(() => details.current?.scrollIntoView({ block: 'nearest' }));
  };
  const changeFilter = (next: Filter) => { setFilter(next); setSelectedId(''); };

  if (needsSetup) return <div className="rs-setup">
      <section className="rs-panel">
        <header><div><h2>Подготовьте филиал к открытию</h2><p>После открытия смены покупатели смогут оформить заказ.</p></div></header>
        {steps.map(step => {
          const missing = branch.setupSteps.includes(step.id);
          return <div className="rs-onboard-row" key={step.id}>
            <span className="rs-neutral-icon"><Icon name={step.icon}/></span>
            <div><strong>{step.title}</strong><small>{step.detail}</small></div>
            {missing && onSetup ? <Button variant="outline" onClick={() => onSetup(step.target)}>{step.action}</Button>
              : <Badge dot>{missing ? 'Нужно заполнить' : 'Готово'}</Badge>}
          </div>;
        })}
        <footer className="rs-between">
          <span className="rs-muted">Готово {steps.length - branch.setupSteps.length} из {steps.length}</span>
          <Button disabled={branch.setupSteps.length > 0 || !onOpenShift} onClick={onOpenShift}>Открыть смену</Button>
        </footer>
      </section>
    </div>;
  return <>
    <div className="rs-desk-orders" data-detail={!!chosen}>
      <section className="rs-queue">
        <div className="rs-tools">
          <label className="rs-search"><Icon name="search"/><input type="search" aria-label="Поиск заказов"
            placeholder="Номер заказа, телефон или блюдо" value={query} onChange={event => setQuery(event.target.value)}/></label>
          <IconButton icon="timer" label="Загрузка кухни" onClick={() => setKitchen(true)}/>
          <Button icon={history ? 'back' : 'history'} variant="outline" onClick={() => changeFilter(history ? 'active' : 'history')}>{history ? 'К заказам' : 'История'}</Button>
          {branch.acceptCash || !storefront ? <Button icon="plus" onClick={() => setCreating(true)} disabled={!branch.acceptingOrders}>Новый заказ</Button> :
            <a className="rs-button rs-button--primary" href={storefront + '/restaurants/' + encodeURIComponent(branch.id)} target="_blank" rel="noreferrer">Оформить на витрине</a>}
        </div>
        {history ? <h2>История заказов</h2> : <div className="rs-tabs" aria-label="Список заказов">
          <button type="button" aria-pressed={filter === 'active'} onClick={() => changeFilter('active')}>Все <span>{active.length}</span></button>
          {lanes.map(item => <button type="button" key={item.id} aria-pressed={filter === item.id} onClick={() => changeFilter(item.id)}>
            {item.name} <span>{active.filter(order => inLane(order, item)).length}</span>
          </button>)}
        </div>}
        {shown.length ? <div className="rs-tickets" key={filter}>
          {shown.map(order => <button className="rs-order-ticket" key={order.id} type="button" aria-pressed={chosen?.id === order.id} onClick={() => select(order.id)}>
            <span className="rs-between"><b>#{order.number}</b><time dateTime={order.createdAt}>{history ? dateTime(order.createdAt) : timeOnly(order.createdAt)}</time></span>
            <OrderStatus status={order.status}/>
            <span className="rs-ticket-lines">
              {order.items.slice(0, 2).map((item, index) => <span key={index}>{item.quantity} × {item.name}</span>)}
              {order.items.length > 2 && <small>Ещё {order.items.length - 2}</small>}
            </span>
            <span className="rs-between"><strong>{money(order.total)}</strong><small>{order.pickup ? 'Самовывоз' : 'Доставка'}</small></span>
          </button>)}
        </div> : <Empty icon={history ? 'archive' : 'orders'} title={term ? 'Заказы не найдены' : history ? 'История пока пуста' : 'Заказов пока нет'}>
          {term ? 'Попробуйте другой номер или название блюда.' : !history && branch.manuallyPaused ? 'Откройте смену, чтобы принимать заказы.' : undefined}
        </Empty>}
        </section>
        {chosen && <aside ref={details} className="rs-receipt" key={chosen.id} aria-label={'Заказ ' + chosen.number}>
          <OrderDetails key={chosen.id} order={chosen} data={data} run={run} onCourier={onCourier} onClose={history ? () => setSelectedId('') : undefined}/>
        </aside>}
      </div>
    {creating && <CreateOrder data={data} run={run} onClose={() => setCreating(false)} onCreated={id => { changeFilter('active'); setQuery(''); select(id); }}/>}
    {kitchen && <KitchenLoad minutes={branch.preparationMinutes} run={run} close={() => setKitchen(false)}/>}
  </>;
}

function KitchenLoad({ minutes, run, close }: { minutes: number; run: BranchCommand; close: () => void }) {
  const op = useOperation();
  return <Modal title="Загрузка кухни" detail="Оценка приготовления для новых заказов." onClose={close}>
    <form className="rs-form" onSubmit={event => {
      event.preventDefault();
      const preparationMinutes = Number(new FormData(event.currentTarget).get('minutes'));
      void op.run(() => run('PATCH', '/kitchen', { preparationMinutes }), close);
    }}>
      <Field label="Время приготовления, мин"><input name="minutes" type="number" min={5} max={120} required defaultValue={minutes}/></Field>
      <Notice error={op.error}/>
      <div className="rs-form-actions"><Button variant="outline" onClick={close}>Отмена</Button><Button type="submit" disabled={op.busy}>Применить</Button></div>
    </form>
  </Modal>;
}

function CreateOrder({ data, run, onClose, onCreated }: { data: RestaurantBranchData; run: BranchCommand; onClose: () => void; onCreated: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [pickup, setPickup] = useState(true);
  const [picking, setPicking] = useState(false);
  const [point, setPoint] = useState<BranchPoint>();
  const [requestId] = useState(() => crypto.randomUUID());
  const op = useOperation();
  const dishes = data.dishes.filter(item => item.isAvailable);
  const selected = dishes.filter(item => qty[item.id]);
  const unit = (price: number) => price + (pickup ? 0 : data.branch.deliveryFee);
  const total = selected.reduce((sum, item) => sum + unit(item.price) * qty[item.id], 0);
  const change = (id: string, count: number) => setQty(prev => ({ ...prev, [id]: Math.max(0, Math.min(99, (prev[id] || 0) + count)) }));
  return <>
    <Modal title="Новый заказ" className="rs-counter-dialog" onClose={onClose}>
      <form className="rs-counter" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void op.run(() => run<{ id: string }>('POST', '/orders', {
          requestId, pickup, phone: String(form.get('phone')).replace(/[^+0-9]/g, ''), note: form.get('note'), expectedTotal: total,
          ...(!pickup && point ? { location: point } : {}), items: selected.map(dish => ({ dishId: dish.id, quantity: qty[dish.id] })),
        }), result => { onClose(); onCreated(result.id); });
      }}>
        <div className="rs-counter-picker">
          <label className="rs-search"><Icon name="search"/><input type="search" aria-label="Поиск блюд" placeholder="Найти блюдо" value={query} onChange={e => setQuery(e.target.value)}/></label>
          <div>{dishes.filter(dish => dish.name.toLowerCase().includes(query.trim().toLowerCase())).map(dish =>
            <button key={dish.id} type="button" onClick={() => change(dish.id, 1)}>
              <Media branchId={data.branch.id} reference={dish.imageUrl}/><strong>{dish.name}</strong><small>{money(unit(dish.price))}</small>
            </button>)}</div>
        </div>
        <div className="rs-form">
          <div className="rs-tabs"><button type="button" aria-pressed={pickup} onClick={() => setPickup(true)}>Самовывоз</button>
            <button type="button" aria-pressed={!pickup} onClick={() => setPickup(false)}>Доставка</button></div>
          <Field label="Телефон"><input name="phone" type="tel" required autoComplete="off" defaultValue="+998" maxLength={20}/></Field>
          {!pickup && <Button variant="outline" icon="pin" onClick={() => setPicking(true)}>{point ? 'Изменить точку доставки' : 'Выбрать на карте'}</Button>}
          <Field label="Комментарий"><input name="note" maxLength={500} placeholder="Пожелания к заказу"/></Field>
          <div className="rs-counter-lines">
            {!selected.length && <p className="rs-muted">Выберите блюда в меню</p>}
            {selected.map(item => <div key={item.id} className="rs-between"><strong>{item.name}</strong>
              <IconButton icon="minus" label={'Убавить ' + item.name} onClick={() => change(item.id, -1)}/>{qty[item.id]}
              <IconButton icon="plus" label={'Добавить ' + item.name} onClick={() => change(item.id, 1)}/></div>)}
          </div>
          <div className="rs-between"><span>Наличными</span><strong>{money(total)}</strong></div>
          <Notice error={op.error}/>
          <Button type="submit" disabled={op.busy || !total || (!pickup && !point)}>Создать заказ</Button>
        </div>
      </form>
    </Modal>
    {picking && <BranchMap delivery initial={point} close={() => setPicking(false)} confirm={value => { setPoint(value); setPicking(false); }}/>}
  </>;
}

function OrderDetails({ order, data, run, onClose, onCourier }: { order: RestaurantWorkOrder; data: RestaurantBranchData; run: BranchCommand; onClose?: () => void; onCourier: (id: string) => void }) {
  const op = useOperation();
  const [reasonAction, setReasonAction] = useState<'cancel' | 'reject-payment' | 'refund' | null>(null);
  const [support, setSupport] = useState(false);
  const [receiptSrc, setReceiptSrc] = useState('');
  const base = '/orders/' + order.id;
  const crew = data.team.filter(member => member.role === 'COURIER' && member.active && member.available && (member.isDemo || member.accountLinked)
    && !data.orders.some(other => other.id !== order.id && other.assignment?.courierId === member.id && ['OFFERED', 'ACCEPTED', 'PICKED_UP'].includes(other.assignment.stage)));
  const cardWaiting = order.payment?.status === 'AWAITING_CONFIRMATION';
  const canCancel = ['PENDING_ACCEPTANCE', 'ACCEPTED', 'PREPARING', 'READY'].includes(order.status);
  const canRefund = ['OWNER', 'MANAGER'].includes(data.branch.role) && order.payment?.status === 'PAID' && ['DELIVERED', 'CANCELLED'].includes(order.status);
  const action = (key: RestaurantOrderAction, options?: { minutes?: number; reason?: string }, after?: () => void) =>
    void op.run(() => run('POST', base + '/actions', { action: key, ...options }), after, 'Заказ обновлён');

  const phone = restaurantPhoneContact(order.recipientPhone);
  const [more, setMore] = useState(false);
  const [collect, setCollect] = useState(false);
  const pin = order.latitude !== null && order.longitude !== null ? yandexPin({ latitude: order.latitude, longitude: order.longitude }) : null;
  return <>
    <header className="rs-order-detail-heading">
      <div><h2>Заказ #{order.number}</h2><p>{dateTime(order.createdAt)} · {order.pickup ? 'Самовывоз' : order.distanceKm === null ? 'Доставка' : 'Доставка · ' + order.distanceKm + ' км'}</p></div>
      <OrderStatus status={order.status}/>
      <IconButton icon="more" label="Действия с заказом" onClick={() => setMore(true)}/>
      {onClose && <IconButton icon="close" label="Закрыть карточку" onClick={onClose}/>}
    </header>
    <div className="rs-receipt-scroll">
    <section className="rs-order-detail-section rs-detail-address" aria-label="Покупатель и адрес">
      <div className="rs-detail-contact"><Icon name="customers" size={19}/><div><strong>{order.recipient}</strong>
        {phone && <small>{phone.label}</small>}</div>
        {phone && <a className="rs-icon-button" href={phone.href} aria-label="Позвонить покупателю"><Icon name="phone" size={19}/></a>}
      </div>
      <div className="rs-detail-contact"><Icon name="pin" size={19}/><div><strong>{pin ? <a href={pin} target="_blank" rel="noreferrer">{order.addressText || order.district} · Открыть в Яндекс Картах</a> : order.addressText || order.district}</strong>
        {order.addressDetails && <small>{order.addressDetails}</small>}</div></div>
      {order.note && <p className="rs-detail-note">{order.note}</p>}
    </section>
    <section className="rs-order-detail-section rs-order-items" aria-label="Позиции заказа">
      {order.items.map((item, index) => <div className="rs-order-item" key={index}>
        <Media branchId={data.branch.id} reference={item.imageUrl}/>
        <div><strong>{item.name}</strong><small>{item.quantity} × {amount.format(item.price)}</small></div>
        <strong>{money(item.price * item.quantity)}</strong>
      </div>)}
      {order.deliveryFee > 0 && <div className="rs-pair"><span>Доставка</span><strong>{money(order.deliveryFee)}</strong></div>}
      {order.deliveryIncluded && <p className="rs-muted">Доставка включена в цену порций</p>}
    </section>
    </div>
    <section className="rs-order-detail-section">
      {order.payment && <>
        <div className="rs-detail-payment"><span><Icon name="wallet" size={19}/>{order.payment.method === 'CARD' ? 'Перевод на карту' : order.pickup ? 'Наличные' : 'Наличными курьеру'}</span>
          <Badge>{paymentLabels[order.payment.status]}</Badge></div>
        {order.payment.hasReceipt && <Button variant="outline" className="rs-inline-control" disabled={op.busy} onClick={() => {
          void op.run(() => run<{ src: string }>('GET', base + '/receipt'), result => setReceiptSrc(result.src));
        }}>Посмотреть чек</Button>}
        {order.payment.reason && <p className="rs-detail-note">{order.payment.reason}</p>}
      </>}
      {order.cancellationReason && <p className="rs-detail-note">{order.cancellationReason}</p>}
      <div className="rs-pair rs-pair-total"><span>Итого</span><strong>{money(order.total)}</strong></div>
    </section>
    <div className="rs-order-detail-section rs-order-operations">
      <Notice error={op.error}/>
    {order.status === 'PENDING_ACCEPTANCE' && (cardWaiting ? <div className="rs-actions rs-action-box">
      <Button icon="wallet" disabled={op.busy} onClick={() => action('confirm-payment')}>Подтвердить оплату</Button>
      <Button variant="outline" onClick={() => setReasonAction('reject-payment')}>Отклонить оплату</Button>
    </div> : order.payment?.status !== 'REJECTED' && <form className="rs-inline-form rs-action-box" onSubmit={event => {
      event.preventDefault();
      action('accept', { minutes: Number(new FormData(event.currentTarget).get('minutes')) });
    }}><Field label="Готовка, мин"><input required type="number" min={5} max={120} name="minutes" defaultValue={data.branch.preparationMinutes}/></Field>
      <Button type="submit" disabled={op.busy}>Принять заказ</Button>
    </form>)}
    {order.status === 'ACCEPTED' && <Button icon="timer" disabled={op.busy} onClick={() => action('prepare')}>Начать приготовление</Button>}
    {order.status === 'PREPARING' && <Button disabled={op.busy} onClick={() => action('ready')}>Готов к выдаче</Button>}
    {order.assignment && <div className="rs-detail-box">
      <div className="rs-between"><div><h3>{order.assignment.courierName}</h3><small>{courierLabels[order.assignment.stage]}</small></div>
        {order.assignment.pickupCode && <Badge>Код выдачи {order.assignment.pickupCode}</Badge>}
      </div>
      {order.assignment.isDemo && ['OFFERED', 'ACCEPTED', 'PICKED_UP'].includes(order.assignment.stage) &&
        <Button variant="outline" icon="delivery" onClick={() => onCourier(order.assignment!.courierId)}>Открыть задание курьера</Button>}
    </div>}
    {order.status === 'READY' && order.pickup && <Button onClick={() => setCollect(true)}>Выдать заказ</Button>}
    {collect && <Modal title="Подтвердите оплату" detail={'Получено наличными ' + money(order.total) + '?'} onClose={() => setCollect(false)}>
      <Notice error={op.error}/><div className="rs-form-actions"><Button variant="outline" onClick={() => setCollect(false)}>Отмена</Button>
        <Button disabled={op.busy} onClick={() => action('collect', {}, () => setCollect(false))}>Подтвердить выдачу</Button></div>
    </Modal>}
    {order.status === 'READY' && !order.pickup && <form className="rs-inline-form rs-action-box" onSubmit={event => {
      event.preventDefault();
      const courierId = new FormData(event.currentTarget).get('courierId');
      void op.run(() => run('PUT', base + '/assignment', { courierId }), undefined, 'Курьер назначен');
    }}>
      <Field label="Свой курьер"><select name="courierId" defaultValue="" required>
        <option value="" disabled>{crew.length ? 'Выберите свободного курьера' : 'Нет свободных курьеров'}</option>
        {crew.map(member => <option value={member.id} key={member.id}>{member.name}</option>)}
      </select></Field>
      <Button type="submit" icon="delivery" disabled={op.busy || !crew.length}>{order.assignment ? 'Переназначить' : 'Назначить курьера'}</Button>
    </form>}
    </div>
    {(more || reasonAction) && <Modal title={'Заказ #' + order.number} onClose={() => { setMore(false); setReasonAction(null); }}>
    <div className="rs-actions rs-order-secondary">
      {canCancel && <Button variant="outline" onClick={() => setReasonAction('cancel')}>Отменить заказ</Button>}
      {canRefund && <Button variant="outline" icon="wallet" onClick={() => setReasonAction('refund')}>Оформить возврат</Button>}
      <Button variant="ghost" icon="ticket" onClick={() => setSupport(!support)}>Поддержка{order.tickets.length > 0 ? ' · ' + order.tickets.length : ''}</Button>
    </div>
    {reasonAction && <form className="rs-detail-box rs-form" onSubmit={event => {
      event.preventDefault();
      action(reasonAction, { reason: String(new FormData(event.currentTarget).get('reason')) }, () => setReasonAction(null));
    }}>
      <Field label="Причина"><input required name="reason" minLength={3} maxLength={250} placeholder="Опишите причину"/></Field>
      <Notice error={op.error}/>
      <div className="rs-actions"><Button type="submit" disabled={op.busy}>Подтвердить</Button><Button variant="ghost" onClick={() => setReasonAction(null)}>Назад</Button></div>
    </form>}
    {support && <div className="rs-detail-box">
      <h3>Обращения по заказу</h3>
      {order.tickets.map(ticket => <div className="rs-ticket" key={ticket.id}><p>{ticket.text}</p>
        {ticket.resolvedAt ? <Badge>Решено</Badge> : <Button variant="outline" disabled={op.busy} onClick={() => { void op.run(() => run('PATCH', base + '/tickets/' + ticket.id)); }}>Отметить решённым</Button>}</div>)}
      <form className="rs-form" onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const text = new FormData(form).get('text');
        void op.run(() => run('POST', base + '/tickets', { text }), () => form.reset(), 'Обращение сохранено');
      }}><Field label="Новое обращение"><textarea name="text" rows={2} required minLength={4} maxLength={1000} placeholder="Что произошло?"/></Field>
        <Button type="submit" variant="outline" icon="ticket" disabled={op.busy}>Создать обращение</Button>
      </form>
    </div>}
    {order.activity.length > 0 && <details className="rs-order-timeline"><summary>История действий</summary><ol className="rs-timeline">
      {order.activity.map(item => <li key={item.id}><span><strong>{activityLabels[item.action] ?? item.action}</strong><small>{item.actor}{item.detail ? ' · ' + item.detail : ''}</small></span><time>{timeOnly(item.createdAt)}</time></li>)}
    </ol></details>}
    </Modal>}
    {receiptSrc && <Modal title={'Чек по заказу #' + order.number} onClose={() => setReceiptSrc('')} wide>
      <img className="rs-order-receipt" src={receiptSrc} alt="Чек об оплате"/>
    </Modal>}
  </>;
}
