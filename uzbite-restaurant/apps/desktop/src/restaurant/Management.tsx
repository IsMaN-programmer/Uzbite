import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RestaurantAssistantAnswer, RestaurantBranchData, RestaurantBranchOption, RestaurantGuestReview, RestaurantStatistics } from '@uzbite/shared';
import { businessRequest } from '../lib/api';
import { Icon } from './Icon';
import { OrderStatus } from './Orders';
import { InviteMember, staffLabels } from './Delivery';
import type { PublicationDraft } from './Publications';
import { BranchMap, type BranchPoint } from './BranchMap';
import { pointCaption, yandexPin } from './yandex-pin';
import { activityLabels, Badge, Button, ChooseMedia, dateTime, Empty, Field, IconButton, Media, MetricStrip, Modal, money, Notice, PageHeader, Toggle, TrendChart, uploadMedia, useOperation, type BranchCommand } from './ui';

export function Customers({ data, run, onOrder }: { data: RestaurantBranchData; run: BranchCommand; onOrder: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [id, setId] = useState('');
  const [showReviews, setShowReviews] = useState(false);
  const [reply, setReply] = useState<RestaurantGuestReview | null>(null);
  const term = query.trim().toLocaleLowerCase();
  const guests = data.guests.filter(guest => guest.name.toLocaleLowerCase().includes(term)
    || (term && data.orders.some(order => order.guestId === guest.id && order.recipientPhone?.includes(term))));
  const selected = guests.find(guest => guest.id === id) ?? guests[0];
  const recent = selected ? data.orders.filter(order => order.guestId === selected.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4) : [];
  const lastReview = data.reviews.find(review => review.customerId === selected?.id);
  return <>
    <div className="rs-tools">
      {!showReviews && <label className="rs-search"><Icon name="search" size={18}/><input type="search"
          aria-label="Поиск по покупателям" placeholder="Имя или телефон" value={query} onChange={event => setQuery(event.target.value)}/></label>}
      <Button variant="outline" icon="comment" onClick={() => setShowReviews(!showReviews)}>{showReviews ? 'К покупателям' : 'Все отзывы'}</Button>
    </div>
    {showReviews ? <div className="rs-review-grid">
      {data.reviews.map(review => <section className="rs-panel rs-form rs-review-card" key={review.id}>
        <header><div><h2>{review.customer}</h2><p>#{review.orderNumber} · {dateTime(review.createdAt)}</p></div><Stars rating={review.rating}/></header>
        <p>{review.text}</p>{review.reply && <div className="rs-inset"><strong>Ответ ресторана</strong><p>{review.reply}</p></div>}
        <Button variant="outline" onClick={() => setReply(review)}>{review.reply ? 'Изменить ответ' : 'Ответить'}</Button>
      </section>)}
      {!data.reviews.length && <Empty icon="comment" title="Отзывов пока нет"/>}
    </div> : <div className={'rs-workbench' + (selected ? ' rs-workbench--detail' : '')}>
      <section className="rs-panel rs-data-panel">
        {guests.length ? <>
          <div className="rs-table-wrap"><table className="rs-ledger">
            <thead><tr><th scope="col">Покупатель</th><th scope="col">Последний заказ</th><th scope="col">Заказы</th><th scope="col" className="rs-ledger-amount">Сумма, сум</th></tr></thead>
            <tbody>{guests.map(guest => <tr key={guest.id} data-selected={selected?.id === guest.id}>
              <th scope="row"><div className="rs-table-media"><span className="rs-avatar">{guest.name.slice(0, 1).toUpperCase()}</span>
                <button type="button" className="rs-row-link" onClick={() => setId(guest.id)} aria-pressed={selected?.id === guest.id}>{guest.name}</button></div></th>
              <td>{dateTime(guest.lastOrderAt)}</td><td>{guest.completedOrders}</td><td className="rs-ledger-amount">{guest.totalSpent.toLocaleString('ru-RU')}</td>
            </tr>)}</tbody>
          </table></div>
          <footer className="rs-table-footer">Покупатели · {guests.length}</footer>
        </> : <Empty icon="customers" title={term ? 'Покупатели не найдены' : 'Покупателей пока нет'}/>}
      </section>
      {selected && <aside className="rs-settings-column">
        <section className="rs-panel rs-form">
          <header><div><h2>{selected.name}</h2><p>Последний заказ {dateTime(selected.lastOrderAt)}</p></div></header>
          <div className="rs-pair"><span>Доставленные заказы</span><strong>{selected.completedOrders}</strong></div>
          <div className="rs-pair"><span>Сумма заказов</span><strong>{money(selected.totalSpent)}</strong></div>
          <h3 className="rs-customer-subtitle">Последние заказы</h3>
          {recent.length ? recent.map(order => <div className="rs-customer-order" key={order.id}>
            <button type="button" className="rs-row-link" onClick={() => onOrder(order.id)}>#{order.number}</button>
            <time dateTime={order.createdAt}>{dateTime(order.createdAt)}</time><OrderStatus status={order.status}/>
          </div>) : <p className="rs-muted">В списке недавних заказов нет заказов этого покупателя.</p>}
        </section>
        <section className="rs-panel rs-form">
          <h2>Последний отзыв</h2>
          {lastReview ? <>
            <div className="rs-actions"><Stars rating={lastReview.rating}/><span className="rs-muted">{dateTime(lastReview.createdAt)}</span></div>
            <p>{lastReview.text}</p>
            {lastReview.reply && <div className="rs-inset"><strong>Ответ ресторана</strong><p>{lastReview.reply}</p></div>}
            <Button variant="outline" className="rs-inline-control" onClick={() => setReply(lastReview)}>{lastReview.reply ? 'Изменить ответ' : 'Ответить'}</Button>
          </> : <p className="rs-muted">Этот покупатель пока не оставил отзыв.</p>}
        </section>
      </aside>}
    </div>}
    {reply && <ReplyReview review={reply} run={run} onClose={() => setReply(null)}/>}
  </>;
}

function Stars({ rating }: { rating: number }) {
  return <span className="rs-stars" aria-label={'Оценка ' + rating + ' из 5'}>{Array.from({ length: 5 }, (_, index) =>
    <Icon name="star" size={15} key={index} className={index < rating ? 'rs-star--filled' : undefined}/>)}</span>;
}

function ReplyReview({ review, run, onClose }: { review: RestaurantGuestReview; run: BranchCommand; onClose: () => void }) {
  const op = useOperation();
  return <Modal title="Ответ на отзыв" detail={review.customer + ' · #' + review.orderNumber} onClose={onClose}>
    <div className="rs-detail-note"><Stars rating={review.rating}/><p>{review.text}</p></div>
    <form className="rs-form" onSubmit={event => {
      event.preventDefault();
      const reply = new FormData(event.currentTarget).get('reply');
      void op.run(() => run('PUT', '/reviews/' + review.id + '/reply', { reply }), onClose);
    }}>
      <Field label="Ответ ресторана"><textarea name="reply" rows={4} minLength={3} maxLength={600} required defaultValue={review.reply ?? ''} placeholder="Поблагодарите гостя или уточните детали"/></Field>
      <Notice error={op.error}/>
      <div className="rs-form-actions"><Button variant="outline" onClick={onClose}>Отмена</Button><Button type="submit" disabled={op.busy}>Сохранить ответ</Button></div>
    </form>
  </Modal>;
}

export function Analytics({ data, run, onPublication }: { data: RestaurantBranchData; run: BranchCommand; onPublication: (id: string) => void }) {
  const [days, setDays] = useState(7);
  const [showPayments, setShowPayments] = useState(false);
  const query = useQuery({
    queryKey: ['restaurant-statistics', data.branch.id, days],
    queryFn: () => run<RestaurantStatistics>('GET', '/statistics?days=' + days), refetchInterval: 12_000,
  });
  const report = query.data;
  const [details, setDetails] = useState(false);
  const period = <div className="rs-tabs" aria-label="Период аналитики">
    {([1, 7, 30, 90, 365] as const).map((n, i) => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>
      {['Сегодня', 'Неделя', 'Месяц', '90 дней', 'Год'][i]}
    </button>)}
  </div>;
  if (showPayments) return <PaymentReconciliation report={report} period={period} error={query.error?.message} onBack={() => setShowPayments(false)}/>;
  return <>
    <div className="rs-tools rs-analytics-tools">{period}
      <Button variant="outline" icon="timer" disabled={!report} onClick={() => setDetails(true)}>Работа смены</Button>
      <Button variant="outline" icon="wallet" onClick={() => setShowPayments(true)}>Выплаты и сверка</Button>
    </div>
    {query.isError && <Notice error={query.error.message}/>}
    {!report && !query.isError && <Empty icon="analytics" title="Собираем статистику…"/>}
    {report && <>
      <MetricStrip items={[
        { label: 'Продажи блюд', value: money(report.revenue) }, { label: 'Выполнено', value: report.completed },
        { label: 'Средний чек', value: money(report.averageReceipt) }, { label: 'Отменено', value: report.cancelled },
      ]}/>
      <div className="rs-split rs-split--graph">
        <section className="rs-panel rs-analytics-panel"><header><div><h2>Продажи по дням</h2><p>Оплаченные блюда за выбранный период</p></div></header>
          {report.series.some(day => day.revenue > 0) ? <TrendChart bars points={report.series.map(day => ({ date: day.date, value: day.revenue }))}
            label="Продажи по дням" format={money}/> : <p className="rs-analytics-empty">За этот период нет оплаченных продаж.</p>}
        </section>
        <section className="rs-panel"><header><h2>Популярные блюда</h2></header>
          {report.dishes.length ? report.dishes.map((dish, i) => <div className="rs-pair rs-analytics-dish" key={dish.name + i}>
            <div className="rs-table-media"><Media branchId={data.branch.id} reference={data.dishes.find(item => item.name === dish.name)?.imageUrl ?? ''}/><strong>{dish.name}</strong></div>
            <strong>{dish.quantity.toLocaleString('ru-RU')} порц.</strong>
          </div>) : <p className="rs-analytics-empty">Продаж за период нет.</p>}
        </section>
      </div>
      {details && <Modal title="Заказы за период" onClose={() => setDetails(false)} wide>
        <div className="rs-form">
        <section className="rs-panel"><header><h2>Работа смены</h2></header>
          <div className="rs-pair"><span>Среднее время до принятия</span><strong>{report.averageAcceptanceMinutes === null ? '—' : report.averageAcceptanceMinutes + ' мин'}</strong></div>
          <div className="rs-pair"><span>Среднее время на кухне</span><strong>{report.averagePreparationMinutes === null ? '—' : report.averagePreparationMinutes + ' мин'}</strong></div>
          <div className="rs-pair"><span>Новые покупатели</span><strong>{report.newCustomers}</strong></div>
          <div className="rs-pair"><span>Повторные покупатели</span><strong>{report.returningCustomers}</strong></div>
          {report.cancellations.length > 0 && <details className="rs-cancellation-panel"><summary>Причины отмен</summary>{report.cancellations.map(item =>
            <div className="rs-pair" key={item.label}><span>{item.label}</span><strong>{item.count}</strong></div>)}</details>}
        </section>
        <section className="rs-panel"><header><h2>Заказы из публикаций</h2></header>
          {report.publications.some(post => post.orders > 0) ? report.publications.filter(post => post.orders > 0)
            .sort((first, second) => second.orders - first.orders).map(post => <div className="rs-pair" key={post.id}>
              {data.publications.some(item => item.id === post.id && item.publishedAt && item.mediaType === 'VIDEO')
                ? <button type="button" className="rs-row-link" onClick={() => onPublication(post.id)}>{post.title}</button> : <strong>{post.title}</strong>}
              <strong>{post.orders.toLocaleString('ru-RU')} зак.</strong>
            </div>) : <p className="rs-analytics-empty">Заказов из публикаций пока нет.</p>}
        </section>
        </div>
      </Modal>}
    </>}
  </>;
}

function PaymentReconciliation({ report, period, error, onBack }: {
  report?: RestaurantStatistics; period: ReactNode; error?: string; onBack: () => void;
}) {
  const [query, setQuery] = useState('');
  const totals = report?.paymentTotals;
  const term = query.trim().toLocaleLowerCase().replace(/^#/, '');
  const visible = report?.payments.filter(order => order.number.toLocaleLowerCase().includes(term)) ?? [];
  return <>
    <button type="button" className="rs-breadcrumb" onClick={onBack}>Аналитика / Оплата</button>
    <PageHeader title="Выплаты и сверка" detail="Оплата и возвраты по заказам выбранного периода">{period}</PageHeader>
    <Notice error={error}/>
    {totals && <MetricStrip columns={3} items={[
      { label: 'Оплачено всего', value: money(totals.CARD + totals.CASH) },
      { label: 'Переводы на карту', value: money(totals.CARD) },
      { label: 'Наличными', value: money(totals.CASH) },
    ]}/>}
    <section className="rs-panel rs-data-panel">
      <header><div><h2>Сверка заказов</h2><p>Подтверждённые оплаты и возвраты</p></div>
        <label className="rs-search"><Icon name="search" size={18}/><input type="search" aria-label="Поиск платежей"
          placeholder="Поиск по номеру заказа" value={query} onChange={event => setQuery(event.target.value)}/></label></header>
      {visible.length ? <div className="rs-table-wrap"><table className="rs-ledger">
        <thead><tr><th scope="col">Заказ</th><th scope="col">Дата</th><th scope="col">Способ оплаты</th><th scope="col">Состояние</th><th scope="col" className="rs-ledger-amount">Сумма</th></tr></thead>
        <tbody>{visible.map(order => <tr key={order.number}><th scope="row">#{order.number}</th><td>{dateTime(order.date)}</td>
          <td>{order.method === 'CASH' ? 'Наличные' : 'Перевод на карту'}</td>
          <td><Badge dot>{order.status === 'REFUNDED' ? 'Возврат' : 'Оплачено'}</Badge></td><td className="rs-ledger-amount">{money(order.amount)}</td></tr>)}</tbody>
      </table></div> : <Empty icon="wallet" title={term ? 'Платежи не найдены' : report ? 'За период пока нет платежей' : 'Загружаем сверку…'}/>}
      {report && report.paymentCount > report.payments.length && <footer className="rs-table-footer">Последние {report.payments.length} из {report.paymentCount} записей</footer>}
    </section>
  </>;
}

const daysOfWeek = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
type BranchContacts = { phone: string; telegram: string; telegramChannel: string };
const settingsTabs = [
  ['branch', 'Профиль'], ['payment', 'Заказы и оплата'], ['branches', 'Филиалы'],
  ['team', 'Доступ'], ['history', 'Журнал действий'],
] as const;
export type SettingsTab = typeof settingsTabs[number][0];

export function Settings({ data, run, tab, onTab, branches, onSelectBranch, onAddBranch, onBranch, sound, setSound }: {
  data: RestaurantBranchData; run: BranchCommand; tab: SettingsTab; onTab: (tab: SettingsTab) => void;
  branches: RestaurantBranchOption[]; onSelectBranch: (id: string) => void; onAddBranch?: () => void;
  onBranch: (id: string) => Promise<void>; sound: boolean; setSound: (enabled: boolean) => void;
}) {
  const [invite, setInvite] = useState(false);
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState('');
  const [pickingPoint, setPickingPoint] = useState(false);
  const [point, setPoint] = useState<BranchPoint | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [savingPayment, setSavingPayment] = useState(false);
  const op = useOperation();
  const profileSave = useOperation();
  const branch = data.branch;
  const owner = branch.role === 'OWNER';
  const shouldLookUp = Boolean(point && !pickingPoint);
  const lookup = useQuery({
    queryKey: ['branch-address-suggestion', branch.id, point?.latitude, point?.longitude],
    enabled: shouldLookUp, retry: false, gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: () => businessRequest<{ addressText: string | null }>('POST', '/restaurant/branches/' + branch.id + '/address/resolve', point),
  });
  const address = point ? lookup.data?.addressText || pointCaption(point) : branch.addressText;
  const findingAddress = shouldLookUp && lookup.isPending;
  const hasSavedPoint = branch.locationConfirmed;
  const pin = point ?? (hasSavedPoint ? branch : null);
  const [contacts, setContacts] = useState<BranchContacts>({
    phone: branch.phone ?? '', telegram: branch.telegram ?? '', telegramChannel: branch.telegramChannel ?? '',
  });
  return <>
    <div className="rs-tools rs-settings-tools">
      <div className="rs-tabs" aria-label="Раздел настроек">
        {settingsTabs.filter(([key]) => key !== 'history').map(([key, label]) =>
          <button type="button" key={key} aria-pressed={key === tab || (key === 'team' && tab === 'history')} onClick={() => onTab(key)}>{label}</button>)}
      </div>
      {tab === 'team' && <Button variant="outline" icon="history" onClick={() => onTab('history')}>Журнал действий</Button>}
      {tab === 'history' && <Button variant="outline" onClick={() => onTab('team')}>К сотрудникам</Button>}
      {tab === 'branch' && <Button type="submit" form="rs-branch-form" disabled={profileSave.busy || findingAddress}>Сохранить</Button>}
      {tab === 'payment' && <Button type="submit" form="rs-payment-form" disabled={savingPayment}>Сохранить</Button>}
      {tab === 'branches' && onAddBranch && <Button icon="plus" onClick={onAddBranch}>Добавить филиал</Button>}
      {tab === 'team' && owner && <Button icon="plus" onClick={() => setInvite(true)}>Пригласить сотрудника</Button>}
    </div>
    <form id="rs-branch-form" hidden={tab !== 'branch'} className="rs-settings-layout" onSubmit={event => {
      event.preventDefault();
      if (findingAddress) return;
      const values = new FormData(event.currentTarget);
      const contact = (field: string) => String(values.get(field) ?? '').trim() || null;
      void profileSave.run(async () => {
        const uploaded = cover ? await uploadMedia(run, cover) : null;
        return run('PATCH', '/settings', {
          name: values.get('name'), ...(address.trim() ? { addressText: address.trim() } : {}), description: values.get('description'),
          ...(point ? { location: point } : {}), ...(uploaded ? { coverUrl: uploaded.ref } : {}),
          phone: contact('phone'), telegram: contact('telegram'), telegramChannel: contact('telegramChannel'),
          opensAt: values.get('opensAt'), closesAt: values.get('closesAt'), workingDays: values.getAll('workingDays').map(Number),
          deliveryRadiusKm: Number(values.get('deliveryRadiusKm')),
        });
      }, () => { setCover(null); setPoint(null); }, 'Профиль сохранён');
    }}>
      <div className="rs-settings-column">
        <section className="rs-panel rs-form">
          <h2>Профиль филиала</h2>
          <Field label="Название"><input name="name" required minLength={2} maxLength={100} defaultValue={branch.name}/></Field>
          <div className="rs-inset rs-address-setting">
            <div className="rs-pin">
              <strong role="status">{findingAddress ? 'Определяем адрес…' : pin ? address : 'Вход в ресторан'}</strong>
              {pin ? <a href={yandexPin(pin)} target="_blank" rel="noreferrer">Открыть в Яндекс Картах</a> : <small>Здесь курьер заберёт заказ</small>}
            </div>
            <Button variant="outline" icon="pin" disabled={profileSave.busy} onClick={() => setPickingPoint(true)}>{pin ? 'Изменить точку' : 'Выбрать на карте'}</Button>
          </div>
          <Field label="Описание"><textarea name="description" rows={2} maxLength={600} defaultValue={branch.description}/></Field>
        </section>
        <Notice error={profileSave.error} success={profileSave.feedback}/>
      </div>
      <div className="rs-settings-column">
        <section className="rs-panel rs-form">
          <h2>Контакты ресторана</h2>
          <div className="rs-form-columns">
            <Field label="Номер телефона" detail="По этому номеру покупатель может позвонить из заказа.">
              <input name="phone" type="tel" maxLength={30} value={contacts.phone} onChange={event => setContacts({ ...contacts, phone: event.target.value })} placeholder="+998 71 000 00 00"/>
            </Field>
            <Field label="Telegram поддержки" detail="Откроется из кнопки «Поддержка» в заказе.">
              <input name="telegram" maxLength={90} value={contacts.telegram} onChange={event => setContacts({ ...contacts, telegram: event.target.value })} placeholder="@restaurant_support"/>
            </Field>
            <Field label="Telegram-канал" detail="Канал новостей со страницы ресторана.">
              <input name="telegramChannel" maxLength={90} value={contacts.telegramChannel} onChange={event => setContacts({ ...contacts, telegramChannel: event.target.value })} placeholder="t.me/restaurant_news"/>
            </Field>
          </div>
        </section>
        <details className="rs-panel rs-setting-disclosure">
          <summary>График и обложка</summary>
          <div className="rs-form">
            <div className="rs-form-columns rs-form-columns--three">
              <Field label="Открытие"><input name="opensAt" type="time" required defaultValue={branch.opensAt}/></Field>
              <Field label="Закрытие"><input name="closesAt" type="time" required defaultValue={branch.closesAt}/></Field>
              <Field label="Радиус, км"><input name="deliveryRadiusKm" type="number" min={0.5} max={35} step={0.1} required defaultValue={branch.deliveryRadiusKm}/></Field>
            </div>
            <fieldset className="rs-weekdays"><legend>Рабочие дни</legend>
              {daysOfWeek.map((day, index) => <label key={day}><input type="checkbox" name="workingDays" value={index + 1} defaultChecked={branch.workingDays.includes(index + 1)}/><span>{day}</span></label>)}
            </fieldset>
            {branch.coverUrl && <Media branchId={branch.id} reference={branch.coverUrl} className="rs-profile-thumbnail"/>}
            <ChooseMedia text="Загрузить обложку" file={cover} onChange={setCover}/>
            <label className="rs-check"><input type="checkbox" checked={sound} onChange={event => setSound(event.target.checked)}/>Звуковые уведомления о заказах</label>
          </div>
        </details>
      </div>
    </form>
    <PaymentSettings hidden={tab !== 'payment'} data={data} run={run} onBusy={setSavingPayment}/>
    {tab === 'branches' && <section className="rs-panel rs-data-panel">
      <header><div><h2>Ваши филиалы</h2><p>У каждого филиала свой адрес, оплата и смена.</p></div></header>
      <div className="rs-table-wrap"><table className="rs-ledger">
        <thead><tr><th scope="col">Филиал</th><th scope="col">Адрес</th><th scope="col">Витрина</th><th scope="col">Смена</th><th scope="col"><span className="rs-visually-hidden">Действия</span></th></tr></thead>
        <tbody>{branches.map(item => <tr key={item.id} data-selected={item.id === branch.id}>
          <th scope="row">{item.name}{item.id === branch.id && <small>Текущий филиал</small>}</th>
          <td>{item.addressText || 'Адрес ещё не выбран'}</td><td><Badge dot>{item.published ? 'Виден покупателям' : 'Скрыт'}</Badge></td>
          <td><Badge dot>{item.acceptingOrders ? 'Открыта' : 'Закрыта'}</Badge></td>
          <td><Button variant="outline" onClick={() => onSelectBranch(item.id)}>{item.published ? 'Открыть' : 'Настроить'}</Button></td>
        </tr>)}</tbody>
      </table></div>
      <footer className="rs-table-footer">Филиалы · {branches.length}</footer>
    </section>}
    {tab === 'team' && <div className="rs-settings-layout">
      <section className="rs-panel rs-data-panel">
        <header><div><h2>Команда филиала</h2><p>Сотрудники и их доступ к кабинету.</p></div>
          <Button variant="outline" onClick={() => setJoining(true)}>Ввести приглашение</Button></header>
        <Notice error={op.error} success={op.feedback}/>
        {data.team.length ? <div className="rs-table-wrap"><table className="rs-ledger">
          <thead><tr><th scope="col">Сотрудник</th><th scope="col">Роль</th><th scope="col">Доступ</th>{owner && <th scope="col">Действия</th>}</tr></thead>
          <tbody>{data.team.map(member => <tr key={member.id}>
            <th scope="row">{member.name}<small>{member.isDemo ? 'Тестовый профиль' : member.accountLinked ? 'Аккаунт подключён' : member.invitePending ? 'Ждёт приглашение' : 'Без приглашения'}</small></th>
            <td>{staffLabels[member.role]}</td><td><Badge dot>{member.active ? 'Активен' : 'Отключён'}</Badge></td>
            {owner && <td><div className="rs-actions">
              {member.active && !member.isDemo && !member.accountLinked && <Button variant="outline" className="rs-small-button" disabled={op.busy} onClick={() => {
                void op.run(() => run<{ inviteCode: string }>('POST', '/team/' + member.id + '/invite'), result => setCode(result.inviteCode));
              }}>Обновить код</Button>}
              {member.active && member.role === 'COURIER' && (member.isDemo || member.accountLinked) && <Button variant="outline" className="rs-small-button" disabled={op.busy} onClick={() => {
                void op.run(() => run('PATCH', '/team/' + member.id, { available: !member.available }), undefined, 'Смена курьера обновлена');
              }}>{member.available ? 'Снять со смены' : 'На смену'}</Button>}
              <Button variant="ghost" className="rs-small-button" disabled={op.busy} onClick={() => {
                void op.run(() => run('PATCH', '/team/' + member.id, { active: !member.active }), undefined, 'Доступ обновлён');
              }}>{member.active ? 'Отключить' : 'Включить'}</Button>
            </div></td>}
          </tr>)}</tbody>
        </table></div> : <Empty icon="customers" title="Команда пока пуста"/>}
      </section>
      <section className="rs-panel rs-form rs-role-guide">
        <h2>Права доступа</h2>
        <div><strong>Владелец</strong><p className="rs-muted">Управление филиалами, настройками и сотрудниками.</p></div>
        <div><strong>Управляющий</strong><p className="rs-muted">Меню, смена, настройки филиала и аналитика.</p></div>
        <div><strong>Оператор</strong><p className="rs-muted">Заказы, стоп-лист и передача заказов курьеру.</p></div>
        <div><strong>Курьер</strong><p className="rs-muted">Назначенные доставки.</p></div>
      </section>
    </div>}
    {tab === 'history' && <section className="rs-panel rs-data-panel"><header><div><h2>Журнал действий</h2><p>Изменения заказов, меню и настроек филиала.</p></div></header>
      {data.activity.length ? <div className="rs-table-wrap"><table className="rs-ledger">
        <thead><tr><th scope="col">Дата и время</th><th scope="col">Сотрудник</th><th scope="col">Действие</th><th scope="col">Подробности</th></tr></thead>
        <tbody>{data.activity.map(item => <tr key={item.id}>
          <td><time dateTime={item.createdAt}>{dateTime(item.createdAt)}</time></td><td><strong>{item.actor}</strong></td>
          <td>{activityLabels[item.action] ?? item.action}</td><td>{item.detail || '—'}</td>
        </tr>)}</tbody>
      </table></div> : <Empty icon="orders" title="Действий пока нет"/>}
    </section>}
    {invite && <InviteMember run={run} onClose={() => setInvite(false)}/>}
    {pickingPoint && <BranchMap initial={point ?? (hasSavedPoint ? branch : undefined)} close={() => setPickingPoint(false)}
      confirm={value => {
        setPoint(value);
        setPickingPoint(false);
      }}/>}
    {joining && <BranchDialog mode="join" onClose={() => setJoining(false)} onBranch={onBranch}/>}
    {code && <Modal title="Новый код приглашения" detail="Действует 7 дней." onClose={() => setCode('')}>
      <label className="rs-invite-code"><input aria-label="Код приглашения" readOnly value={code} onFocus={event => event.currentTarget.select()}/></label>
    </Modal>}
  </>;
}

function PaymentSettings({ data, run, hidden, onBusy }: { data: RestaurantBranchData; run: BranchCommand; hidden: boolean; onBusy: (busy: boolean) => void }) {
  const { branch } = data;
  const [delivery, setDelivery] = useState(String(branch.deliveryFee));
  const [cash, setCash] = useState(branch.acceptCash);
  const [card, setCard] = useState(branch.acceptCard);
  const [recipient, setRecipient] = useState(branch.paymentRecipient ?? '');
  const [number, setNumber] = useState('');
  const [removeCard, setRemoveCard] = useState(false);
  const [removeQr, setRemoveQr] = useState(false);
  const [qr, setQr] = useState<File | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const op = useOperation();
  const numberDigits = number.replace(/\D/g, '');
  const lastFour = numberDigits.length >= 16 ? numberDigits.slice(-4) : removeCard ? null : branch.paymentCardLast4;
  const existingQr = removeQr ? null : branch.paymentQrRef;
  const example = data.dishes.find(dish => dish.isAvailable);
  const base = example?.price ?? 35000;
  const perPortion = base + Number(delivery);
  return <form id="rs-payment-form" hidden={hidden} className="rs-settings-layout" onSubmit={event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void op.run(async () => {
      if (!cash && !card) throw new Error('Включите хотя бы один способ оплаты.');
      if (numberDigits && (numberDigits.length < 16 || numberDigits.length > 19)) throw new Error('Введите 16–19 цифр номера карты.');
      if (card && !lastFour && !qr && !existingQr) throw new Error('Добавьте карту для перевода или загрузите QR-код.');
      onBusy(true);
      try {
        const uploaded = qr ? await uploadMedia(run, qr) : null;
        return await run('PATCH', '/settings', {
          preparationMinutes: Number(values.get('preparationMinutes')), deliveryFee: Number(delivery),
          acceptCash: cash, acceptCard: card, paymentRecipient: recipient.trim() || null,
          ...(numberDigits ? { paymentCardNumber: numberDigits } : removeCard ? { paymentCardNumber: null } : {}),
          ...(uploaded ? { paymentQrRef: uploaded.ref } : removeQr ? { paymentQrRef: null } : {}),
        });
      } finally { onBusy(false); }
    }, () => { setQr(null); setNumber(''); setRemoveCard(false); setRemoveQr(false); if (file.current) file.current.value = ''; }, 'Настройки оплаты сохранены');
  }}>
    <div className="rs-settings-column">
      <section className="rs-panel rs-form">
        <h2>Приём заказов</h2>
        <div className="rs-form-columns">
          <Field label="Время приготовления, мин"><input name="preparationMinutes" type="number" min={5} max={120} required defaultValue={branch.preparationMinutes}/></Field>
          <Field label="Доставка на одну порцию, сум"><input name="deliveryFee" type="number" min={0} max={999999} required value={delivery} onChange={event => setDelivery(event.target.value)}/></Field>
        </div>
        <p className="rs-muted">Сумма добавляется к цене каждой порции на витрине и в корзине.</p>
      </section>
      <section className="rs-panel rs-form rs-payment-example">
        <header><div><h2>Как считается цена</h2><p>{example?.name ?? 'Пример с блюдом за 35 000 сум'}</p></div></header>
        <div className="rs-pair"><span>Цена блюда</span><strong>{money(base)}</strong></div>
        <div className="rs-pair"><span>Доставка на одну порцию</span><strong>+ {money(Number(delivery))}</strong></div>
        <div className="rs-pair rs-pair-total"><span>Цена на витрине</span><strong>{money(perPortion)}</strong></div>
        <div className="rs-inset rs-pair"><span>2 порции в корзине</span><strong>{money(perPortion * 2)}</strong></div>
      </section>
    </div>
    <div className="rs-settings-column">
      <section className="rs-panel rs-form">
        <h2>Способы оплаты</h2>
        <div className="rs-setting-toggle-row"><strong><Icon name="wallet" size={20}/>Наличными</strong>
          <Toggle checked={cash} label="Наличными" onChange={event => setCash(event.target.checked)}/></div>
        <div className="rs-setting-toggle-row"><strong><Icon name="ticket" size={20}/>Перевод на карту или по QR</strong>
          <Toggle checked={card} label="Перевод на карту или по QR" onChange={event => setCard(event.target.checked)}/></div>
        <div className="rs-form-columns">
          <Field label="Получатель"><input value={recipient} onChange={event => setRecipient(event.target.value)} maxLength={120} placeholder={branch.name}/></Field>
          <div className="rs-form">
            <Field label="Карта для перевода"><input inputMode="numeric" autoComplete="off" maxLength={24}
              aria-label="Карта для перевода" value={number}
              onChange={event => { setNumber(event.target.value.replace(/[^\d -]/g, '')); setRemoveCard(false); }}
              placeholder={lastFour ? '••••  ••••  ••••  ' + lastFour : 'Введите номер карты получателя'}/></Field>
            {branch.paymentCardLast4 && !removeCard && !number && <Button variant="ghost" className="rs-inline-control" onClick={() => setRemoveCard(true)}>Удалить номер</Button>}
          </div>
        </div>
        <div className="rs-inset rs-qr-setting">
          {existingQr?.startsWith('media:') && !qr ? <Media branchId={branch.id} reference={existingQr} alt="QR-код для перевода"/>
            : <span className="rs-neutral-icon"><Icon name="qr" size={24}/></span>}
          <div><strong>QR-код для перевода</strong><p className="rs-muted">{qr?.name || (existingQr ? 'QR-код добавлен' : 'Загрузите QR из банковского приложения · PNG или JPG')}</p></div>
          <input ref={file} type="file" hidden aria-label="Файл QR-кода" accept="image/png,image/jpeg" onChange={event => { setQr(event.target.files?.[0] ?? null); setRemoveQr(false); }}/>
          <div className="rs-actions">
            {(existingQr || qr) && <Button variant="ghost" onClick={() => { setQr(null); setRemoveQr(true); if (file.current) file.current.value = ''; }}>Удалить</Button>}
            <Button icon="upload" onClick={() => file.current?.click()} disabled={op.busy}>{existingQr || qr ? 'Заменить QR' : 'Загрузить QR'}</Button>
          </div>
        </div>
        <Notice error={op.error} success={op.feedback}/>
      </section>
    </div>
  </form>;
}

export function BranchDialog({ mode, onClose, onBranch }: { mode: 'create' | 'join'; onClose: () => void; onBranch: (id: string) => Promise<void> }) {
  const op = useOperation();
  const joining = mode === 'join';
  return <Modal title={joining ? 'Приглашение в филиал' : 'Добавить филиал'} detail={joining ? undefined : 'Адрес, контакты и меню добавите в новом филиале.'} onClose={onClose}>
    <form className="rs-form" onSubmit={event => {
      event.preventDefault();
      const body = Object.fromEntries(new FormData(event.currentTarget));
      void op.run(async () => {
        const result = await businessRequest<{ id: string }>('POST', '/restaurant/' + (joining ? 'join' : 'branches'), body);
        await onBranch(result.id);
      }, onClose);
    }}>
      {joining ? <Field label="Код приглашения"><input name="inviteCode" required minLength={12} maxLength={32} autoComplete="off"/></Field>
        : <Field label="Название филиала"><input name="name" required minLength={2} maxLength={100} autoFocus/></Field>}
      <Notice error={op.error}/>
      <div className="rs-form-actions"><Button variant="outline" onClick={onClose}>Отмена</Button><Button type="submit" disabled={op.busy}>{op.busy ? 'Сохраняем…' : joining ? 'Присоединиться' : 'Создать филиал'}</Button></div>
    </form>
  </Modal>;
}

type SpeechInstance = {
  lang: string; start: () => void; stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null; onend: (() => void) | null;
};
type SpeechBrowser = Window & { SpeechRecognition?: new () => SpeechInstance; webkitSpeechRecognition?: new () => SpeechInstance };
const promptOptions = {
  ru: ['Что сейчас в стоп-листе?', 'Почему отменяют заказы?', 'Подготовь пост о блюде', 'Какие продажи за неделю?'],
  uz: ['Stop-ro‘yxatda nima bor?', 'Buyurtmalar nega bekor qilindi?', 'Taom haqida post tayyorla', 'Haftalik savdo qancha?'],
};

export function Assistant({ run, active, branchName, onNavigate, onDraft }: {
  run: BranchCommand; active: boolean; branchName: string;
  onNavigate: (section: RestaurantAssistantAnswer['section']) => void; onDraft: (draft: PublicationDraft) => void;
}) {
  const [language, setLanguage] = useState<'ru' | 'uz'>('ru');
  const [question, setQuestion] = useState('');
  const [talk, setTalk] = useState<Array<{ question: string; answer: RestaurantAssistantAnswer }>>([]);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const voice = useRef<SpeechInstance | null>(null);
  const chat = useRef<HTMLDivElement>(null);
  const op = useOperation();
  const browser = window as SpeechBrowser;
  const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  useEffect(() => () => {
    if (!voice.current) return;
    voice.current.onend = null;
    voice.current.onerror = null;
    voice.current.onresult = null;
    voice.current.stop();
  }, []);
  useEffect(() => {
    if (!active && voice.current) voice.current.stop();
  }, [active]);
  useEffect(() => {
    if (active && chat.current) chat.current.scrollTop = chat.current.scrollHeight;
  }, [active, talk]);
  function ask(text: string) {
    if (text.trim().length < 3) return;
    void op.run(() => run<RestaurantAssistantAnswer>('POST', '/assistant', { question: text.trim(), language }), answer => {
      setTalk(current => [...current.slice(-9), { question: text, answer }]); setQuestion('');
    });
  }
  function listen() {
    if (!Speech) return;
    if (listening) { voice.current?.stop(); return; }
    setVoiceError('');
    const capture = new Speech();
    capture.lang = language === 'ru' ? 'ru-RU' : 'uz-UZ';
    capture.onresult = event => { setQuestion(event.results[0]?.[0]?.transcript ?? ''); };
    capture.onerror = () => setVoiceError('Голосовой ввод недоступен. Можно набрать вопрос.');
    capture.onend = () => { setListening(false); voice.current = null; };
    voice.current = capture;
    try { capture.start(); setListening(true); } catch { voice.current = null; setVoiceError('Не удалось включить микрофон'); }
  }
  return <div className="rs-copilot" data-empty={!talk.length} aria-label={branchName}>
    <div className="rs-between">
      <div className="rs-tabs" aria-label="Язык ответа">
          <button type="button" aria-pressed={language === 'ru'} onClick={() => setLanguage('ru')}>Русский</button>
          <button type="button" aria-pressed={language === 'uz'} onClick={() => setLanguage('uz')}>O‘zbekcha</button>
        </div>
          {talk.length > 0 && <Button variant="outline" icon="plus" disabled={op.busy} onClick={() => { setTalk([]); setQuestion(''); }}>Новый диалог</Button>}
    </div>
    {!talk.length ? <h2>{language === 'ru' ? 'Что хотите узнать о ресторане?' : 'Restoran haqida nimani bilmoqchisiz?'}</h2> :
        <div ref={chat} className="rs-chat" aria-live="polite">
          {talk.map((message, index) => <article key={index}>
            <strong className="rs-chat-question">{message.question}</strong>
            <div className="rs-chat-answer"><Icon name="assistant" size={20}/><div><p>{message.answer.text}</p>
              {message.answer.draft ? <Button variant="outline" icon="edit" onClick={() => onDraft(message.answer.draft!)}>Открыть черновик</Button>
                : <Button variant="outline" onClick={() => onNavigate(message.answer.section)}>Перейти к данным</Button>}</div></div>
          </article>)}
      </div>}
        <Notice error={op.error || voiceError}/>
    <form className="rs-composer" onSubmit={event => { event.preventDefault(); ask(question); }}>
      <input aria-label="Вопрос" required minLength={3} maxLength={400} value={question} onChange={event => setQuestion(event.target.value)}
        placeholder={language === 'ru' ? 'Задайте вопрос' : 'Savolingizni bering'}/>
          {Speech && <IconButton icon="mic" label={listening ? 'Остановить запись' : 'Голосовой ввод'} aria-pressed={listening} onClick={listen}/>}
      <Button type="submit" aria-label="Отправить" disabled={op.busy}><Icon name="send" size={22}/></Button>
    </form>
    {!talk.length && <div className="rs-starters">{promptOptions[language].map(prompt => <Button key={prompt}
      variant="outline" disabled={op.busy} onClick={() => ask(prompt)}>{prompt}</Button>)}</div>}
  </div>;
}
