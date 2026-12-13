import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RestaurantMediaKind, RestaurantOrderStage } from '@uzbite/shared';
import { businessRequest } from '../lib/api';
import { Icon, type RestaurantIconName } from './Icon';

export const money = (value: number) => new Intl.NumberFormat('ru-RU').format(value) + ' сум';
export const dateTime = (value: string) => new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent',
}).format(new Date(value));
export const timeOnly = (value: string) => new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' }).format(new Date(value));
export const todayKey = (date: Date) => new Date(date.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
export const orderLabels: Record<RestaurantOrderStage, string> = {
  PENDING_ACCEPTANCE: 'Новый', ACCEPTED: 'Принят', PREPARING: 'Готовится', READY: 'Готов к выдаче',
  DELIVERING: 'В доставке', DELIVERED: 'Доставлен', CANCELLED: 'Отменён',
};
export const activityLabels: Record<string, string> = {
  BRANCH_CREATED: 'Создан филиал', SETTINGS_UPDATED: 'Обновлены настройки', ORDERS_RESUMED: 'Приём включён', ORDERS_PAUSED: 'Приём на паузе',
  KITCHEN_TIME_UPDATED: 'Обновлено время приготовления',
  BRANCH_PUBLISHED: 'Филиал опубликован',
  ORDER_CREATED: 'Поступил заказ', ORDER_COLLECTED: 'Выдан покупателю', ORDER_ACCEPTED: 'Заказ принят', ORDER_PREPARING: 'Готовится', ORDER_READY: 'Готов к выдаче', ORDER_CANCELLED: 'Заказ отменён',
  PAYMENT_PAID: 'Оплата подтверждена', PAYMENT_REJECTED: 'Оплата отклонена', PAYMENT_REFUNDED: 'Возврат оформлен',
  COURIER_ASSIGNED: 'Курьер назначен', COURIER_REASSIGNED: 'Курьер заменён', COURIER_ACCEPTED: 'Курьер принял задание',
  COURIER_DECLINED: 'Курьер отказался', COURIER_PICKED_UP: 'Курьер забрал заказ', COURIER_DELIVERED: 'Заказ доставлен',
  TEAM_INVITED: 'Сотрудник приглашён', TEAM_JOINED: 'Сотрудник присоединился', TEAM_UPDATED: 'Доступ сотрудника обновлён',
  SUPPORT_CREATED: 'Обращение открыто', SUPPORT_RESOLVED: 'Обращение решено', POST_PUBLISHED: 'Пост опубликован', POST_DRAFT: 'Пост сохранён как черновик',
  DISH_CREATED: 'Блюдо добавлено', DISH_UPDATED: 'Блюдо изменено', DISH_ARCHIVED: 'Блюдо в архиве', DISH_STOPPED: 'Блюдо в стоп-листе', DISH_RESUMED: 'Блюдо доступно',
};

export type BranchCommand = <T = true>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown) => Promise<T>;

export function useOperation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const pending = useRef(false);
  async function run<T>(action: () => Promise<T>, after?: (result: T) => void, success?: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const result = await action();
      after?.(result);
      if (success) setFeedback(success);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Действие не выполнено');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { busy, error, feedback, run };
}

export function Button({ icon, variant = 'primary', children, className = '', ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { icon?: RestaurantIconName; variant?: 'primary' | 'outline' | 'ghost' }) {
  return <button type="button" className={'rs-button rs-button--' + variant + ' ' + className} {...props}>{icon && <Icon name={icon} size={17}/>} {children}</button>;
}

export function IconButton({ icon, label, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: RestaurantIconName; label: string }) {
  return <button type="button" className="rs-icon-button" aria-label={label} title={label} {...props}><Icon name={icon} size={19}/></button>;
}

export function Badge({ children, dark = false, dot = false }: { children: ReactNode; dark?: boolean; dot?: boolean }) {
  return <span className={'rs-badge' + (dark ? ' rs-badge--dark' : '')}>{dot && <i/>}{children}</span>;
}

export function MetricStrip({ items, columns = 4 }: { items: ReadonlyArray<{ label: string; value: string | number; detail?: string }>; columns?: 3 | 4 }) {
  return <dl className="rs-metric-strip" data-columns={columns}>
    {items.map(item => <div key={item.label}>
      <dt>{item.label}</dt><dd>{item.value}</dd>{item.detail && <small>{item.detail}</small>}
    </div>)}
  </dl>;
}

export function Toggle({ label, className = '', ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className={'rs-toggle ' + className}>
    <input {...props} type="checkbox" role="switch" aria-label={label}/>
    <span aria-hidden="true"/>
  </label>;
}

const compactNumber = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Asia/Tashkent' });
export function TrendChart({ points, label, format, bars = false }: {
  bars?: boolean;
  points: Array<{ date: string; value: number }>;
  label: string;
  format: (value: number) => string;
}) {
  const [index, setIndex] = useState<number | null>(null);
  if (!points.length) return null;
  const height = 160, width = 640;
  const high = Math.max(1, ...points.map(item => item.value));
  const divisor = Math.max(1, points.length - 1);
  const coordinates = points.map((item, i) => [i * width / divisor, height - item.value / high * height]);
  const line = coordinates.map(([x, y]) => x + ',' + y).join(' ');
  const stride = Math.max(1, Math.floor(points.length / 6));
  const marks = points.filter((_item, i) => i % stride === 0 || (i === points.length - 1 && i % stride > stride / 2));
  const active = index === null ? undefined : points[index];
  return <div className="rs-trend" aria-label={label}>
    <span className="rs-trend-value" aria-live="polite">
      {active ? shortDate.format(new Date(active.date)) + ' · ' + format(active.value) : '\u00a0'}
    </span>
    <div className="rs-trend-body">
      <div className="rs-trend-scale" aria-hidden="true">{[1, .75, .5, .25, 0].map(fraction => <span key={fraction}>{compactNumber.format(high * fraction)}</span>)}</div>
      <div className="rs-trend-graph">
        <svg viewBox={'0 0 ' + width + ' ' + height} preserveAspectRatio="none" aria-hidden="true">
          {bars ? coordinates.map(([,y], i) => {
            const step = width / points.length;
            const bar = Math.min(step * .62, 66);
            return <rect key={points[i].date} x={step * (i + .5) - bar / 2} y={y} width={bar} height={height - y}
              rx={Math.min(5, bar / 4)} fill="var(--rs-action)" opacity={index === null || index === i ? 1 : .5}/>;
          }) : <>
          <polygon points={'0,' + height + ' ' + line + ' ' + coordinates.at(-1)![0] + ',' + height} className="rs-trend-area"/>
          <polyline points={line} className="rs-trend-line" vectorEffect="non-scaling-stroke"/>
          {index !== null && coordinates[index] && <line x1={coordinates[index][0]} x2={coordinates[index][0]} y1={coordinates[index][1]} y2={height} className="rs-trend-guide" vectorEffect="non-scaling-stroke"/>}
          </>}
        </svg>
        <div className="rs-trend-controls" onMouseLeave={() => setIndex(null)}>
          {points.map((item, i) => <button key={item.date} type="button" onMouseEnter={() => setIndex(i)}
            onFocus={() => setIndex(i)} onClick={() => setIndex(i)} aria-label={shortDate.format(new Date(item.date)) + ' · ' + format(item.value)}/>)}
        </div>
      </div>
      <div className="rs-trend-dates">{marks.map(item => <time key={item.date} dateTime={item.date}>{shortDate.format(new Date(item.date))}</time>)}</div>
    </div>
  </div>;
}

export function Notice({ error, success }: { error?: string; success?: string }) {
  if (error) return <p className="rs-notice rs-notice--error" role="alert"><Icon name="info" size={17}/>{error}</p>;
  if (success) return <p className="rs-notice" role="status"><Icon name="check" size={17}/>{success}</p>;
  return null;
}

export function Empty({ icon, title, children }: { icon: RestaurantIconName; title: string; children?: ReactNode }) {
  return <div className="rs-empty"><span><Icon name={icon} size={23}/></span><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}

export function PageHeader({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return <header className="rs-page-heading"><div><h1>{title}</h1>{detail && <p>{detail}</p>}</div>{children && <div className="rs-actions">{children}</div>}</header>;
}

export function Field({ label, children, detail }: { label: string; children: ReactNode; detail?: string }) {
  return <label className="rs-field"><span>{label}</span>{children}{detail && <small>{detail}</small>}</label>;
}

export function Modal({ title, detail, onClose, children, wide = false, className = '' }: {
  title: string; detail?: string; onClose: () => void; children: ReactNode; wide?: boolean; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog className={'rs-dialog' + (wide ? ' rs-dialog--wide' : '') + ' ' + className} ref={ref} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="rs-dialog-inner"><header className="rs-dialog-header">
      <div><h2 id={titleId}>{title}</h2>{detail && <p>{detail}</p>}</div><IconButton icon="close" label="Закрыть" onClick={onClose}/>
    </header><div className="rs-dialog-body">{children}</div></div>
  </dialog>;
}

export function Media({ branchId, reference, kind = 'IMAGE', alt = '', className = '' }: {
  branchId: string; reference: string; kind?: RestaurantMediaKind; alt?: string; className?: string;
}) {
  const mediaId = reference.startsWith('media:') ? reference.slice(6) : '';
  const uploaded = useQuery({
    queryKey: ['restaurant-media', branchId, mediaId], enabled: Boolean(mediaId), staleTime: 300_000, gcTime: 120_000,
    queryFn: () => businessRequest<{ src: string }>('GET', '/restaurant/branches/' + branchId + '/media/' + mediaId),
  });
  const source = mediaId ? uploaded.data?.src : reference.startsWith('demo/') ? import.meta.env.BASE_URL + reference : '';
  return <div className={'rs-media ' + className}>
    {source ? kind === 'VIDEO' ? <video src={source} controls playsInline preload="metadata" aria-label={alt || 'Видео публикации'}/>
      : <img src={source} alt={alt} loading="lazy" decoding="async"/>
      : <span className="rs-media-placeholder" title={uploaded.isError ? 'Не удалось загрузить файл' : undefined}><Icon name="image" size={25}/></span>}
  </div>;
}

export function ChooseMedia({ text, file, onChange, video = false }: {
  text: string; file: File | null; onChange: (file: File | null) => void; video?: boolean;
}) {
  return <div className="rs-choose">
    <label className="rs-button rs-button--outline">
      <Icon name="upload" size={18}/>{file ? 'Заменить' : text}
      <input type="file" aria-label={text} accept={'image/jpeg,image/png,image/webp' + (video ? ',video/mp4,video/webm' : '')}
        onChange={event => { onChange(event.target.files?.[0] ?? null); event.target.value = ''; }}/>
    </label>
    <small>{file?.name ?? (video ? 'Фото или видео до 8 МБ' : 'JPG, PNG или WebP до 8 МБ')}</small>
    {file && <IconButton icon="close" label="Отменить выбор" onClick={() => onChange(null)}/>}
  </div>;
}

export async function uploadMedia(run: BranchCommand, file: File) {
  if (file.size > 8 * 1024 * 1024) throw new Error('Файл должен быть не больше 8 МБ');
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(file);
  });
  return run<{ ref: string; kind: RestaurantMediaKind }>('POST', '/media', { mimeType: file.type, content: base64 });
}
