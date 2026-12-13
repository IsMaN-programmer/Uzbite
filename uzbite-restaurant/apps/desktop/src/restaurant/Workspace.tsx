import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import type { RestaurantBranchData, RestaurantRole, RestaurantWorkspace } from '@uzbite/shared';
import { ApiRequestError, businessRequest, clearStoredAuth, loadStoredAuth, type StoredAuth } from '../lib/api';
import { RestaurantAuth } from './Auth';
import { Icon, RestaurantBrand, type RestaurantIconName } from './Icon';
import { Orders } from './Orders';
import { Menu } from './Menu';
import { Delivery } from './Delivery';
import { Publications, type PublicationDraft } from './Publications';
import { Customers, Analytics, Assistant, BranchDialog, Settings, type SettingsTab } from './Management';
import { Button, Empty, Field, IconButton, Modal, Notice, timeOnly, useOperation, type BranchCommand } from './ui';

const sections = [
  { id: 'orders', icon: 'orders', label: 'Заказы' },
  { id: 'menu', icon: 'menu', label: 'Меню' },
  { id: 'delivery', icon: 'delivery', label: 'Доставка' },
  { id: 'publications', icon: 'posts', label: 'Публикации' },
  { id: 'customers', icon: 'customers', label: 'Клиенты' },
  { id: 'analytics', icon: 'analytics', label: 'Аналитика' },
  { id: 'assistant', icon: 'assistant', label: 'ИИ-помощник' },
  { id: 'settings', icon: 'settings', label: 'Настройки' },
] as const satisfies ReadonlyArray<{ id: string; icon: RestaurantIconName; label: string }>;
export type WorkspaceSection = typeof sections[number]['id'];
const roleLabels: Record<RestaurantRole, string> = { OWNER: 'Владелец', MANAGER: 'Управляющий', OPERATOR: 'Оператор', COURIER: 'Курьер' };

const allows = (role: RestaurantRole, section: WorkspaceSection) =>
  role === 'COURIER' ? section === 'delivery' : role === 'OPERATOR' ? ['orders', 'menu', 'delivery'].includes(section) : true;

export default function Workspace() {
  const [auth, setAuth] = useState<StoredAuth | null | undefined>(undefined);
  const client = useQueryClient();
  useEffect(() => {
    let active = true;
    void loadStoredAuth().then(value => { if (active) setAuth(value); }, () => { if (active) setAuth(null); });
    return () => { active = false; };
  }, []);
  const signOut = useCallback(() => {
    client.clear();
    void clearStoredAuth();
    setAuth(null);
  }, [client]);
  if (auth === undefined) return <main className="rs-splash"><RestaurantBrand/><p>Загружаем кабинет…</p></main>;
  if (!auth) return <RestaurantAuth onSignedIn={value => { client.clear(); setAuth(value); }}/>;
  return <SignedInWorkspace auth={auth} key={auth.user.id} signOut={signOut}/>;
}

function SignedInWorkspace({ auth, signOut }: { auth: StoredAuth; signOut: () => void }) {
  const client = useQueryClient();
  const [selected, setSelected] = useState(auth.selectedRestaurantId);
  const [section, setSection] = useState<WorkspaceSection>('orders');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('branch');
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [addingBranch, setAddingBranch] = useState(false);
  const [availability, setAvailability] = useState(false);
  const [draft, setDraft] = useState<PublicationDraft | null>(null);
  const [focusedDish, setFocusedDish] = useState('');
  const [focusedVideo, setFocusedVideo] = useState('');
  const [focusedOrder, setFocusedOrder] = useState('');
  const [deliveryCourier, setDeliveryCourier] = useState('');
  const [sound, setSound] = useState(true);
  const [liveOrders, setLiveOrders] = useState(false);
  const [newOrder, setNewOrder] = useState('');
  const audio = useRef<AudioContext | null>(null);
  const branchPicker = useRef<HTMLDetailsElement>(null);
  const moreSections = useRef<HTMLButtonElement>(null);
  const lastPending = useRef<{ branchId: string; ids: Set<string> } | null>(null);
  const appQuery = useQuery({
    queryKey: ['restaurant-workspace', auth.user.id],
    queryFn: () => businessRequest<RestaurantWorkspace>('GET', '/restaurant/workspace'), refetchInterval: 30_000,
  });
  const active = appQuery.data?.branches.find(branch => branch.id === selected) ?? appQuery.data?.branches[0];
  const branchId = active?.id ?? '';
  const dataQuery = useQuery({
    queryKey: ['restaurant-branch', auth.user.id, branchId],
    queryFn: () => businessRequest<RestaurantBranchData>('GET', '/restaurant/branches/' + branchId),
    enabled: Boolean(branchId), refetchInterval: liveOrders ? false : 6000, staleTime: 1000,
  });
  const data = dataQuery.data;
  const rejected = appQuery.error instanceof ApiRequestError && appQuery.error.status === 401
    || dataQuery.error instanceof ApiRequestError && dataQuery.error.status === 401;
  useEffect(() => { if (rejected) signOut(); }, [rejected, signOut]);
  const refresh = useCallback(async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['restaurant-branch', auth.user.id, branchId] }),
      client.invalidateQueries({ queryKey: ['restaurant-courier', branchId] }),
      client.invalidateQueries({ queryKey: ['restaurant-statistics', branchId] }),
    ]);
  }, [client, auth.user.id, branchId]);
  useEffect(() => {
    setLiveOrders(false);
    if (!branchId) return;
    let mounted = true;
    let recovering = false;
    let attemptedRecovery = false;
    let socket: Socket | undefined;
    const sync = () => { void refresh(); };
    const recover = () => {
      if (!mounted || recovering || attemptedRecovery) return;
      recovering = true;
      attemptedRecovery = true;
      void businessRequest('GET', '/restaurant/workspace').then(() => {
        if (mounted) socket?.connect();
      }).catch(() => {}).finally(() => { recovering = false; });
    };
    async function connect() {
      const origin = window.location.protocol === 'file:' ? await window.uzbite?.api.getOrigin() : undefined;
      if (!mounted) return;
      socket = io(origin ?? window.location.origin, {
        transports: ['websocket', 'polling'],
        auth: done => {
          void loadStoredAuth().then(
            value => done({ branchId, accessToken: value?.accessToken }),
            () => done({ branchId }),
          );
        },
      });
      socket.on('connect', () => {
        attemptedRecovery = false;
        setLiveOrders(true);
        sync();
      });
      socket.on('order:changed', sync);
      socket.on('orders:sync', sync);
      socket.on('disconnect', reason => {
        if (!mounted) return;
        setLiveOrders(false);
        if (reason === 'io server disconnect') recover();
      });
      socket.on('connect_error', error => {
        setLiveOrders(false);
        if (error.message === 'Unauthorized') recover();
      });
    }
    void connect().catch(() => {});
    return () => {
      mounted = false;
      socket?.removeAllListeners();
      socket?.disconnect();
    };
  }, [branchId, refresh]);
  const run: BranchCommand = useCallback(async <T,>(method: Parameters<BranchCommand>[0], path: string, body?: unknown) => {
    const result = await businessRequest<T>(method, '/restaurant/branches/' + branchId + path, body);
    if (method !== 'GET') {
      await Promise.all([
        refresh(),
        ['/settings', '/availability'].includes(path) ? client.invalidateQueries({ queryKey: ['restaurant-workspace', auth.user.id] }) : undefined,
      ]);
    }
    return result;
  }, [branchId, refresh, client, auth.user.id]);

  const canGenerateOrders = Boolean(data?.branch.demoOrdersEnabled && data.branch.acceptingOrders && data.branch.role !== 'COURIER');
  const nextDemoOrderAt = data?.branch.nextDemoOrderAt;
  useEffect(() => {
    if (!branchId || !canGenerateOrders) return;
    let closed = false;
    let busy = false;
    const tick = async () => {
      if (busy || document.hidden || (nextDemoOrderAt && Date.parse(nextDemoOrderAt) > Date.now())) return;
      busy = true;
      try {
        const result = await businessRequest<{ created: boolean }>('POST', '/restaurant/branches/' + branchId + '/demo-orders', { automatic: true });
        if (!closed && result.created) await refresh();
      } catch {
        // Manual actions show error details and automatic arrivals retry on the next tick.
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(() => { void tick(); }, 8000);
    return () => { closed = true; window.clearInterval(timer); };
  }, [branchId, canGenerateOrders, nextDemoOrderAt, refresh]);

  useEffect(() => {
    if (!sound || !window.AudioContext) return;
    const unlock = () => {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => {});
    };
    document.addEventListener('pointerdown', unlock, { once: true });
    return () => { document.removeEventListener('pointerdown', unlock); };
  }, [sound]);
  useEffect(() => () => { void audio.current?.close().catch(() => {}); audio.current = null; }, []);
  useEffect(() => {
    if (!data) return;
    const pending = data.orders.filter(order => order.status === 'PENDING_ACCEPTANCE');
    const prior = lastPending.current;
    lastPending.current = { branchId, ids: new Set(pending.map(order => order.id)) };
    const next = prior?.branchId === branchId ? pending.find(order => !prior.ids.has(order.id)) : undefined;
    if (!next) return;
    if (section !== 'orders') setNewOrder(next.number);
    if (sound && audio.current?.state === 'running') {
      const context = audio.current;
      [510, 720].forEach((pitch, index) => {
        const start = context.currentTime + index * 0.14;
        const tone = context.createOscillator();
        const gain = context.createGain();
        tone.frequency.value = pitch;
        gain.gain.setValueAtTime(0.1, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
        tone.connect(gain).connect(context.destination);
        tone.start(start);
        tone.stop(start + 0.29);
      });
    }
  }, [branchId, data, sound, section]);
  useEffect(() => {
    if (!newOrder) return;
    const timeout = window.setTimeout(() => setNewOrder(''), 6500);
    return () => window.clearTimeout(timeout);
  }, [newOrder]);

  function selectBranch(id: string) {
    if (branchPicker.current?.open) {
      branchPicker.current.open = false;
      branchPicker.current.querySelector('summary')?.focus();
    }
    setSelected(id);
    setDraft(null);
    setFocusedDish('');
    setFocusedVideo('');
    setFocusedOrder('');
    setDeliveryCourier('');
    setAvailability(false);
    setNewOrder('');
  }
  async function refreshWorkspace(id: string) { await client.invalidateQueries({ queryKey: ['restaurant-workspace', auth.user.id] }); selectBranch(id); }
  const role = active?.role ?? 'OWNER';
  const tab = allows(role, section) ? section : role === 'COURIER' ? 'delivery' : 'orders';
  const incoming = data?.orders.filter(order => order.status === 'PENDING_ACCEPTANCE').length ?? 0;
  const canManage = role === 'OWNER' || role === 'MANAGER';
  const canAddBranch = appQuery.data?.branches.some(branch => branch.role === 'OWNER');
  const branch = data?.branch;
  const needsSetup = branch && (!branch.published || branch.manuallyPaused) && branch.setupSteps.length > 0;
  const visible = sections.filter(entry => allows(role, entry.id));
  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById('workspace-content')?.scrollTo(0, 0);
  }, [tab, branchId]);

  const navigate = (next: WorkspaceSection) => {
    if (branchPicker.current) branchPicker.current.open = false;
    if (next === 'menu') setFocusedDish('');
    if (next === 'publications') setFocusedVideo('');
    if (next === 'orders') { setFocusedOrder(''); setNewOrder(''); }
    setSection(next);
    setNavigationOpen(false);
  };
  const openSettings = (next: SettingsTab) => {
    setSettingsTab(next);
    navigate('settings');
  };
  function changeSound(enabled: boolean) {
    if (enabled && window.AudioContext) {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => {});
    }
    setSound(enabled);
  }
  const signOutAccount = () => {
    void businessRequest('POST', '/restaurant/auth/logout').catch(() => {}).finally(signOut);
  };
  const navigation = visible.map(entry => <button key={entry.id} type="button"
    aria-current={tab === entry.id ? 'page' : undefined} onClick={() => navigate(entry.id)}>
    <Icon name={entry.icon} size={21}/><span>{entry.label}</span>{entry.id === 'orders' && incoming > 0 && <b>{incoming}</b>}
  </button>);

  return <div className="rs-workspace">
    <a className="rs-button rs-button--primary rs-skip-link" href="#workspace-content">Перейти к содержимому</a>
    <aside className="rs-sidebar">
      <RestaurantBrand showCaption={false}/>
      <nav className={'rs-navigation' + (visible.length === 1 ? ' rs-navigation--single' : '')} aria-label="Разделы кабинета" onKeyDown={event => {
        if (event.key === 'Escape' && navigationOpen) { setNavigationOpen(false); moreSections.current?.focus(); }
      }}>
        {navigation.slice(0, 3)}
        {navigation.length > 3 && <>
          <button ref={moreSections} className="rs-nav-more" type="button" aria-expanded={navigationOpen} aria-controls="rs-nav-secondary"
            data-current={visible.slice(3).some(entry => entry.id === tab)} onClick={() => setNavigationOpen(!navigationOpen)}>
            <Icon name="more" size={21}/><span>Ещё</span>
          </button>
          <div className="rs-nav-secondary" id="rs-nav-secondary" data-open={navigationOpen}>
            {navigation.slice(3)}
          </div>
        </>}
      </nav>
      <button className="rs-signout" type="button" onClick={signOutAccount}><Icon name="logout" size={20}/>Выйти</button>
    </aside>
    <div className="rs-work-area">
      <header className="rs-topbar">
        <h1>{visible.find(entry => entry.id === tab)?.label}</h1>
        <div className="rs-top-context">
          {appQuery.data && active ? <details className="rs-branch-picker" ref={branchPicker} onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
          }} onKeyDown={event => {
            if (event.key === 'Escape' && event.currentTarget.open) {
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}>
            <summary>
              <span className="rs-top-store"><Icon name="store" size={19}/></span>
              <span className="rs-branch-label"><small>Филиал</small><strong>{active.name}</strong></span>
              <Icon name="down" size={15}/>
            </summary>
            <div className="rs-branch-options" aria-label="Филиалы">
              {appQuery.data.branches.map(option => <button key={option.id} type="button" aria-current={option.id === branchId ? 'true' : undefined}
                onClick={() => selectBranch(option.id)}>
                <strong>{option.name}</strong><small>{option.published ? option.addressText : 'Настройка филиала'}</small>
              </button>)}
              {canManage && <button type="button" onClick={() => openSettings('branches')}><strong>Управление филиалами</strong></button>}
              {canAddBranch && <button type="button" onClick={() => {
                if (branchPicker.current) branchPicker.current.open = false;
                setAddingBranch(true);
              }}><strong>Добавить филиал</strong></button>}
            </div>
          </details> : <span>Кабинет ресторана</span>}
        </div>
        <div className="rs-top-account">
          <span className="rs-avatar">{auth.user.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase()).join('')}</span>
        <div><strong>{auth.user.name}</strong><small>{roleLabels[role]}</small></div>
          <span className="rs-account-mobile"><IconButton icon="logout" label="Выйти из аккаунта" onClick={signOutAccount}/></span>
        </div>
        <div className="rs-top-actions">
          {branch && role !== 'COURIER' && (needsSetup || (!branch.published && !canManage)
            ? canManage ? <Button variant="outline" className="rs-status-toggle" onClick={() => navigate('orders')}>
              <span className="rs-status-dot" aria-hidden="true"/>Смена закрыта
            </Button>
              : <span className="rs-muted">Первую смену открывает владелец или управляющий</span>
            : <Button variant={branch.manuallyPaused ? 'primary' : 'outline'} className="rs-status-toggle" data-open={branch.acceptingOrders}
              onClick={() => setAvailability(true)}>
              {!branch.manuallyPaused && <span className="rs-status-dot" aria-hidden="true"/>}
              {branch.manuallyPaused ? 'Открыть смену' : branch.scheduledOpen ? 'Смена открыта' : 'Закрыто по графику'}
            </Button>)}
          {role !== 'COURIER' && <IconButton icon={sound ? 'sound' : 'mute'} label={sound ? 'Выключить звук заказов' : 'Включить звук заказов'}
            onClick={() => changeSound(!sound)}/>}
        </div>
      </header>
      <main id="workspace-content" tabIndex={-1} className="rs-content" data-section={tab} key={branchId}>
        {!data && (appQuery.isError || dataQuery.isError) && <div className="rs-state"><Notice error={(appQuery.error ?? dataQuery.error)?.message}/><Button variant="outline" icon="refresh" onClick={() => { void appQuery.refetch(); if (branchId) void dataQuery.refetch(); }}>Повторить</Button></div>}
        {!data && !appQuery.isError && !dataQuery.isError && <Empty icon="timer" title="Загружаем филиал…"/>}
        {data && <div className="rs-page" data-tab={tab}>
          {tab === 'orders' && <Orders data={data} run={run} initialOrder={focusedOrder} onSetup={canManage ? target => {
            if (target === 'menu') navigate('menu');
            else openSettings(target === 'payment' ? 'payment' : 'branch');
          } : undefined} onOpenShift={canManage ? () => setAvailability(true) : undefined} onCourier={id => { setDeliveryCourier(id); navigate('delivery'); }}/>}
          {tab === 'menu' && <Menu data={data} run={run} assistantDraft={draft} clearDraft={() => setDraft(null)}
            initialDish={focusedDish} onPayment={canManage ? () => openSettings('payment') : undefined}
            onPublication={id => { navigate('publications'); setFocusedVideo(id); }}/>}
          {tab === 'delivery' && <Delivery data={data} run={run} initialCourier={deliveryCourier}/>}
          {tab === 'publications' && <Publications data={data} run={run} initialVideo={focusedVideo} onMenu={() => navigate('menu')}
            onDish={id => { setDraft(null); navigate('menu'); setFocusedDish(id); }}/>}
          {tab === 'customers' && <Customers data={data} run={run} onOrder={id => { navigate('orders'); setFocusedOrder(id); }}/>}
          {tab === 'analytics' && <Analytics data={data} run={run} onPublication={id => { navigate('publications'); setFocusedVideo(id); }}/>}
          {tab === 'settings' && <Settings data={data} run={run} tab={settingsTab} onTab={setSettingsTab}
            branches={appQuery.data?.branches ?? []} onSelectBranch={id => {
              selectBranch(id);
              if (!appQuery.data?.branches.find(item => item.id === id)?.published) navigate('orders');
            }} onAddBranch={canAddBranch ? () => setAddingBranch(true) : undefined}
            onBranch={refreshWorkspace} sound={sound} setSound={changeSound}/>}
          {canManage && <div hidden={tab !== 'assistant'}>
            <Assistant active={tab === 'assistant'} run={run} branchName={data.branch.name} onNavigate={navigate}
              onDraft={value => { setDraft(value); navigate('menu'); }}/>
          </div>}
        </div>}
      </main>
    </div>
    {data && availability && <Availability data={data} run={run} onClose={() => setAvailability(false)}/>}
    {addingBranch && <BranchDialog mode="create" onClose={() => setAddingBranch(false)} onBranch={async id => {
      await refreshWorkspace(id);
      navigate('orders');
    }}/>}
    {newOrder && <div className="rs-toast" role="status"><Icon name="orders" size={23}/><div><strong>Новый заказ</strong><span>{newOrder}</span></div><Button variant="outline" onClick={() => { navigate('orders'); setNewOrder(''); }}>К заказам</Button></div>}
  </div>;
}

function Availability({ data, run, onClose }: { data: RestaurantBranchData; run: BranchCommand; onClose: () => void }) {
  const op = useOperation();
  const [minutes, setMinutes] = useState('30');
  const paused = data.branch.manuallyPaused;
  const detail = !data.branch.published ? 'Филиал появится в каталоге покупателей.' :
    data.branch.pauseUntil ? 'Пауза до ' + timeOnly(data.branch.pauseUntil) :
      !data.branch.scheduledOpen ? 'Заказы будут доступны в часы работы филиала.' : undefined;
  return <Modal title={paused ? 'Открыть смену' : 'Приём заказов'} detail={detail} onClose={onClose}>
    <form className="rs-form" onSubmit={event => {
      event.preventDefault();
      void op.run(() => run('POST', '/availability', paused ? { accepting: true } : { accepting: false, ...(minutes ? { minutes: Number(minutes) } : {}) }), onClose);
    }}>
      {!paused && <Field label="На сколько приостановить"><select value={minutes} onChange={event => setMinutes(event.target.value)}>
        <option value="15">15 минут</option><option value="30">30 минут</option><option value="60">1 час</option><option value="">До ручного включения</option>
      </select></Field>}
      <Notice error={op.error}/>
      <div className="rs-form-actions"><Button variant="outline" onClick={onClose}>Отмена</Button><Button type="submit" disabled={op.busy}>
        {paused ? 'Открыть смену' : 'Приостановить приём'}
      </Button></div>
    </form>
  </Modal>;
}
