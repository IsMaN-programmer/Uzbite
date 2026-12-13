import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RestaurantBranchData, RestaurantCourierAction, RestaurantCourierTask, RestaurantTeamPerson, RestaurantWorkOrder } from '@uzbite/shared';
import { yandexPin } from './yandex-pin';
import { Icon } from './Icon';
import { createLocationMap, type LocationMap, type MapCoordinates } from './location-maps';
import { OrderStatus } from './Orders';
import { Badge, Button, Empty, Field, Modal, money, Notice, timeOnly, useOperation, type BranchCommand } from './ui';

export const staffLabels = { MANAGER: 'Управляющий', OPERATOR: 'Оператор', COURIER: 'Курьер' };
const taskLabels = { OFFERED: 'Новое задание', ACCEPTED: 'Задание принято', PICKED_UP: 'Везёт заказ', DECLINED: 'Отказался', DELIVERED: 'Доставил', CANCELLED: 'Отменено' };
const openAssignments = ['OFFERED', 'ACCEPTED', 'PICKED_UP'];

export function Delivery({ data, run, initialCourier }: { data: RestaurantBranchData; run: BranchCommand; initialCourier: string }) {
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<'all' | 'ready' | 'route'>('all');
  const [queryText, setQueryText] = useState('');
  const [selectedOrder, setSelectedOrder] = useState(() => data.orders.find(order => order.assignment?.courierId === initialCourier)?.id ?? '');
  const op = useOperation();
  const courierAccount = data.branch.role === 'COURIER';
  const couriers = data.team.filter(member => member.role === 'COURIER' && member.active);
  const shipments = data.orders.filter(order => !order.pickup && (order.status === 'READY' || order.status === 'DELIVERING'));
  const ready = shipments.filter(order => order.status === 'READY').length;
  const term = queryText.trim().toLocaleLowerCase().replace(/^#/, '');
  const shown = shipments.filter(order => (filter === 'all' || (filter === 'ready' ? order.status === 'READY' : order.status === 'DELIVERING'))
    && (!term || [order.number, order.district, order.addressText, order.assignment?.courierName ?? ''].some(value => value.toLocaleLowerCase().includes(term))));
  const chosen = shown.find(order => order.id === selectedOrder) ?? shown[0];
  const demoCourier = chosen?.assignment?.isDemo ? chosen.assignment.courierId : '';
  const query = useQuery({
    queryKey: ['restaurant-courier', data.branch.id, courierAccount ? 'self' : demoCourier],
    queryFn: () => run<{ assignments: RestaurantCourierTask[]; available: boolean }>('GET', '/courier' + (courierAccount ? '' : '?as=' + encodeURIComponent(demoCourier))),
    enabled: courierAccount || Boolean(demoCourier), refetchInterval: 4500,
  });
  const selectedTask = query.data?.assignments.find(task => task.orderId === chosen?.id);
  return <>
    <div className="rs-tools">
      {!courierAccount && <label className="rs-search"><Icon name="search" size={18}/><input type="search" aria-label="Поиск отправления"
          placeholder="Номер заказа или район" value={queryText} onChange={event => setQueryText(event.target.value)}/></label>}
      {data.branch.role === 'OWNER' && <Button variant="outline" icon="plus" onClick={() => setAdding(true)}>Добавить курьера</Button>}
      {courierAccount && query.data && <Button variant="outline" icon={query.data.available ? 'pause' : 'play'} disabled={op.busy}
        onClick={() => { void op.run(() => run('PATCH', '/courier/availability', { available: !query.data?.available })); }}>
        {query.data.available ? 'Завершить смену' : 'Выйти на смену'}
      </Button>}
    </div>
    <Notice error={op.error}/>
    {courierAccount ? <section className="rs-panel">
      <header><h2>Мои задания</h2>{query.data && <Badge dot>{query.data.available ? 'На смене' : 'Вне смены'}</Badge>}</header>
      {query.isError ? <Notice error={query.error.message}/> : query.data?.assignments.length ? <div className="rs-task-grid">
        {query.data.assignments.map(task => <CourierTask key={task.orderId} task={task} run={run}/>)}
      </div> : <Empty icon="delivery" title={query.isPending ? 'Проверяем задания…' : 'Нет заданий для курьера'}/>}
    </section> : <div className={'rs-workbench' + (chosen ? ' rs-workbench--detail' : '')}>
      <section className="rs-panel rs-data-panel">
        <div className="rs-tabs rs-dispatch-tabs" aria-label="Статус отправления">
          <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Все <span>{shipments.length}</span></button>
          <button type="button" aria-pressed={filter === 'ready'} onClick={() => setFilter('ready')}>К выдаче <span>{ready}</span></button>
          <button type="button" aria-pressed={filter === 'route'} onClick={() => setFilter('route')}>В доставке <span>{shipments.length - ready}</span></button>
        </div>
        {shown.length ? <>
          <div className="rs-table-wrap"><table className="rs-ledger rs-delivery-table">
            <thead><tr><th scope="col">Заказ</th><th scope="col" className="rs-order-district">Район</th><th scope="col">Курьер</th>
              <th scope="col">Статус</th><th scope="col" className="rs-delivery-time">Обновлено</th></tr></thead>
            <tbody>{shown.map(order => <tr key={order.id} data-selected={chosen?.id === order.id}>
              <th scope="row"><button className="rs-row-link" type="button" aria-pressed={chosen?.id === order.id} onClick={() => setSelectedOrder(order.id)}>#{order.number}</button></th>
              <td className="rs-order-district">{order.district}</td>
              <td>{order.assignment && openAssignments.includes(order.assignment.stage) ? order.assignment.courierName : 'Не назначен'}</td>
              <td><OrderStatus status={order.status}/></td>
              <td className="rs-delivery-time"><time>{timeOnly(order.activity[0]?.createdAt ?? order.readyAt ?? order.createdAt)}</time></td>
            </tr>)}</tbody>
          </table></div>
          <footer className="rs-table-footer">Отправления · {shown.length}</footer>
        </> : <Empty icon="delivery" title={term ? 'Отправления не найдены' : 'Нет отправлений'}>
          {term ? 'Измените запрос или фильтр.' : 'Здесь появятся готовые заказы и заказы у курьеров.'}</Empty>}
      </section>
      {chosen && <Shipment key={chosen.id} order={chosen} data={data} run={run} couriers={couriers} task={selectedTask} taskError={query.error?.message}/>}
    </div>}
    {adding && <InviteMember run={run} defaultRole="COURIER" onClose={() => setAdding(false)}/>}
  </>;
}

function Shipment({ order, data, run, couriers, task, taskError }: {
  order: RestaurantWorkOrder; data: RestaurantBranchData; run: BranchCommand; couriers: RestaurantTeamPerson[];
  task?: RestaurantCourierTask; taskError?: string;
}) {
  const op = useOperation();
  const assignment = order.assignment && openAssignments.includes(order.assignment.stage) ? order.assignment : null;
  const free = couriers.filter(member => member.available && (member.isDemo || member.accountLinked)
    && !data.orders.some(other => other.id !== order.id && other.assignment?.courierId === member.id && openAssignments.includes(other.assignment.stage)));
  const { branch } = data;
  return <aside className="rs-panel rs-form rs-shipment">
    <header><div><h2>Заказ #{order.number}</h2><p>Курьер заберёт заказ у входа</p></div><OrderStatus status={order.status}/></header>
    {branch.locationConfirmed && order.latitude !== null && order.longitude !== null &&
      <DeliveryMap from={[branch.longitude, branch.latitude]} to={[order.longitude, order.latitude]}/>}
    {assignment && <div className="rs-detail-contact"><Icon name="delivery"/><div><strong>{assignment.courierName}</strong><small>{taskLabels[assignment.stage]}</small></div></div>}
    <div className="rs-shipment-address">
      <div><span>Откуда</span><strong>{branch.name}{branch.addressText ? ' · ' + branch.addressText : ''}</strong></div>
      <div><span>Куда</span><strong>{order.addressText || order.district}</strong>{order.addressDetails && <small>{order.addressDetails}</small>}</div>
    </div>
    {order.distanceKm !== null && <div className="rs-pair"><span>Расстояние</span><strong>{order.distanceKm.toLocaleString('ru-RU')} км</strong></div>}
    <div className="rs-pair"><span>Сумма заказа</span><strong>{money(order.total)}</strong></div>
    {assignment?.pickupCode && <div className="rs-inset rs-pair"><span>Сообщите курьеру код выдачи</span><strong>{assignment.pickupCode}</strong></div>}
    {order.status === 'READY' && (!assignment || assignment.stage === 'OFFERED') && <form className="rs-inline-form" onSubmit={event => {
      event.preventDefault();
      const courierId = new FormData(event.currentTarget).get('courierId');
      void op.run(() => run('PUT', '/orders/' + order.id + '/assignment', { courierId }), undefined, 'Курьер назначен');
    }}>
      <Field label="Курьер"><select name="courierId" defaultValue="" required>
        <option value="" disabled>{free.length ? 'Выберите курьера' : 'Нет свободных курьеров'}</option>
        {free.map(member => <option value={member.id} key={member.id}>{member.name}</option>)}
      </select></Field>
      <Button type="submit" icon="delivery" disabled={!free.length || op.busy}>{assignment ? 'Переназначить' : 'Назначить курьера'}</Button>
    </form>}
    <Notice error={op.error || taskError} success={op.feedback}/>
    {task && <details className="rs-setting-disclosure">
      <summary>Задание тестового курьера</summary>
      <CourierTask task={task} run={run} codeHint={assignment?.pickupCode}/>
    </details>}
  </aside>;
}

function DeliveryMap({ from, to }: { from: MapCoordinates; to: MapCoordinates }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [fromLng, fromLat] = from;
  const [toLng, toLat] = to;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const controller = new AbortController();
    let map: LocationMap | undefined;
    const delta = Math.max(Math.abs(fromLng - toLng), Math.abs(fromLat - toLat));
    const zoom = Math.min(16, Math.max(8, Math.floor(Math.log2(360 / Math.max(delta, .001)) - .8)));
    setState('loading');
    const building = createLocationMap(element, {
      center: [(fromLng + toLng) / 2, (fromLat + toLat) / 2], zoom, language: 'ru', theme: 'light', signal: controller.signal,
      markers: [{ point: [fromLng, fromLat], label: 'Ресторан' }, { point: [toLng, toLat], label: 'Доставка' }],
    });
    void building.then(instance => {
      if (controller.signal.aborted) instance.destroy();
      else { map = instance; setState('ready'); }
    }, () => { if (!controller.signal.aborted) setState('failed'); });
    return () => {
      controller.abort();
      map?.destroy();
    };
  }, [fromLng, fromLat, toLng, toLat]);
  const routeUrl = 'https://yandex.ru/maps/?' + new URLSearchParams({ rtext: fromLat + ',' + fromLng + '~' + toLat + ',' + toLng, rtt: 'auto' });
  return <div className="rs-shipment-map">
    <div ref={ref} className="rs-branch-map" aria-label="Ресторан и адрес доставки"/>
    {state !== 'ready' && <p className="rs-map-feedback" role="status">{state === 'loading' ? 'Загружаем карту…' : 'Встроенная карта сейчас недоступна.'}</p>}
    <a className="rs-button rs-button--outline rs-map-locate" href={routeUrl} target="_blank" rel="noreferrer">Маршрут в Яндекс Картах</a>
  </div>;
}

function CourierTask({ task, run, codeHint }: { task: RestaurantCourierTask; run: BranchCommand; codeHint?: string | null }) {
  const op = useOperation();
  const [code, setCode] = useState('');
  const [paid, setPaid] = useState(false);
  const execute = (action: RestaurantCourierAction, options?: { code?: string; cashCollected?: boolean }) =>
    void op.run(() => run('POST', '/courier/' + task.orderId + '/actions', { action, ...options }), undefined, 'Задание обновлено');
  return <article className="rs-task-detail">
    <header className="rs-between"><strong>#{task.number}</strong><Badge dark>{taskLabels[task.stage]}</Badge></header>
    <div className="rs-pair"><span>Забрать</span><strong>{task.branchPoint ? <a href={yandexPin(task.branchPoint)} target="_blank" rel="noreferrer">{task.branchAddress}</a> : task.branchAddress}</strong></div>
    <div className="rs-pair"><span>Район</span><strong>{task.district}{task.distanceKm !== null ? ' · ' + task.distanceKm + ' км' : ''}</strong></div>
    {task.address ? <div className="rs-detail-note">
      <strong>{task.address.text}</strong><p>{task.address.entrance}{task.address.note ? ' · ' + task.address.note : ''}</p>
      <small>{task.address.contact}</small>
      {task.address.point && <a className="rs-button rs-button--outline" href={yandexPin(task.address.point)} target="_blank" rel="noreferrer">
        <Icon name="pin"/>Открыть в Яндекс Картах
      </a>}
    </div> : <p className="rs-muted">Точный адрес откроется после принятия задания.</p>}
    {task.stage === 'OFFERED' && <div className="rs-actions">
      <Button disabled={op.busy} onClick={() => execute('accept')}>Принять доставку</Button>
      <Button variant="outline" disabled={op.busy} onClick={() => execute('decline')}>Отказаться</Button>
    </div>}
    {task.stage === 'ACCEPTED' && <>
      <form className="rs-inline-form" onSubmit={event => { event.preventDefault(); execute('pickup', { code }); }}>
        <Field label="Код выдачи" detail={codeHint ? 'Код со стороны ресторана ' + codeHint : undefined}>
          <input required type="text" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={code} onChange={event => setCode(event.target.value)} placeholder="4 цифры"/>
        </Field>
        <Button type="submit" icon="store" disabled={op.busy}>Забрал заказ</Button>
      </form>
      <Button variant="ghost" disabled={op.busy} onClick={() => execute('decline')}>Отказаться от задания</Button>
    </>}
    {task.stage === 'PICKED_UP' && <>
      {task.cashDue > 0 && <label className="rs-check"><input type="checkbox" checked={paid} onChange={event => setPaid(event.target.checked)}/>Наличные получены · {money(task.cashDue)}</label>}
      <Button disabled={op.busy || (task.cashDue > 0 && !paid)} onClick={() => execute('deliver', { cashCollected: paid })}>Доставил заказ</Button>
    </>}
    <Notice error={op.error} success={op.feedback}/>
  </article>;
}

export function InviteMember({ run, defaultRole, onClose }: { run: BranchCommand; defaultRole?: RestaurantTeamPerson['role']; onClose: () => void }) {
  const op = useOperation();
  const [role, setRole] = useState<RestaurantTeamPerson['role']>(defaultRole ?? 'OPERATOR');
  const [demo, setDemo] = useState(defaultRole === 'COURIER');
  const [invitation, setInvitation] = useState('');
  const [copied, setCopied] = useState(false);
  return <Modal title={invitation ? 'Код приглашения' : defaultRole === 'COURIER' ? 'Добавить курьера' : 'Пригласить сотрудника'} onClose={onClose}>
    {invitation ? <div className="rs-form">
      <p>Сотрудник введёт этот код при регистрации. Код действует 7 дней и используется один раз.</p>
      <label className="rs-invite-code"><input aria-label="Код приглашения" value={invitation} readOnly onFocus={event => event.currentTarget.select()}/></label>
      <div className="rs-form-actions"><Button variant="outline" icon="copy" onClick={() => { void navigator.clipboard?.writeText(invitation).then(() => setCopied(true), () => setCopied(false)); }}>
        {copied ? 'Скопировано' : 'Скопировать'}
      </Button><Button onClick={onClose}>Готово</Button></div>
    </div> : <form className="rs-form" onSubmit={event => {
      event.preventDefault();
      const name = new FormData(event.currentTarget).get('name');
      void op.run(() => run<{ inviteCode: string | null }>('POST', '/team', { name, role, demo: role === 'COURIER' && demo }), result => {
        if (result.inviteCode) setInvitation(result.inviteCode);
        else onClose();
      });
    }}>
      <Field label="Имя сотрудника"><input name="name" minLength={2} maxLength={100} required placeholder="Как отобразить в кабинете"/></Field>
      {!defaultRole && <Field label="Роль"><select value={role} onChange={event => setRole(event.target.value as typeof role)}>
        {Object.entries(staffLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></Field>}
      {role === 'COURIER' && !import.meta.env.VITE_UZBITE_CUSTOMER_URL && <label className="rs-check"><input type="checkbox" checked={demo} onChange={event => setDemo(event.target.checked)}/>Тестовый профиль курьера</label>}
      <Notice error={op.error}/>
      <div className="rs-form-actions"><Button variant="outline" onClick={onClose}>Отмена</Button><Button type="submit" icon="plus" disabled={op.busy}>{role === 'COURIER' && demo ? 'Добавить курьера' : 'Создать приглашение'}</Button></div>
    </form>}
  </Modal>;
}
