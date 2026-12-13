import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { asLocationPoint, createLocationMap, getDevicePoint,
  type LocationMap, type MapCoordinates, type LocationPoint } from '../lib/location-maps';
import { Icon } from './icons/Icon';
import { FormError, Modal, primaryClass, secondaryClass, useCopy } from './AccountPrimitives';

export type { LocationPoint } from '../lib/location-maps';

export function YandexLocationPicker({ initial, onConfirm, onClose }: { initial?: LocationPoint; onConfirm: (point: LocationPoint) => void; onClose: () => void }) {
  const { language, theme } = useApp();
  const c = useCopy();
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LocationMap | null>(null);
  const [selected, setSelected] = useState<LocationPoint | undefined>(initial);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [geoError, setGeoError] = useState('');
  const [locating, setLocating] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const selectedRef = useRef(initial);
  const geoRequest = useRef(0);
  function mark(point: LocationPoint, focus = false) {
    const coordinates: MapCoordinates = [point.longitude, point.latitude];
    mapRef.current?.setPoint(coordinates);
    if (focus) mapRef.current?.focusPoint(coordinates);
    selectedRef.current = point;
    setSelected(point);
    setGeoError('');
  }
  useEffect(() => {
    if (!container.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    setStatus('loading');
    setLocating(false);
    setGeoError('');
    const point = selectedRef.current;
    const center: MapCoordinates = point ? [point.longitude, point.latitude] : [69.2797, 41.3111];

    function choose(coordinates: MapCoordinates) {
      const point = asLocationPoint(coordinates);
      if (signal.aborted || !point) return;
      geoRequest.current += 1;
      setLocating(false);
      mark(point);
    }

    createLocationMap(container.current, { center, language, theme, signal, onSelect: choose }).then(map => {
      if (signal.aborted) { map.destroy(); return; }
      mapRef.current = map;
      const marker = selectedRef.current;
      if (marker) map.setPoint([marker.longitude, marker.latitude]);
      setStatus('ready');
    }).catch(() => {
      if (!signal.aborted) setStatus('failed');
    });
    return () => {
      controller.abort();
      geoRequest.current += 1;
      mapRef.current?.destroy();
      mapRef.current = null;
    };
  }, [attempt, language, theme]);

  function locate() {
    setGeoError('');
    setLocating(true);
    const request = ++geoRequest.current;
    void getDevicePoint().then(point => {
      if (request === geoRequest.current) mark(point, true);
    }).catch(() => {
      if (request === geoRequest.current) setGeoError(c('Не удалось определить местоположение. Выберите точку на карте.', 'Joylashuv aniqlanmadi. Xaritadan nuqta tanlang.', 'Could not get your location. Choose a point on the map.'));
    }).finally(() => { if (request === geoRequest.current) setLocating(false); });
  }

  return <Modal title={c('Куда доставить?', 'Qayerga yetkazamiz?', 'Where should we deliver?')} onClose={onClose} wide fullScreenOnMobile>
    <p className="mb-4 shrink-0 text-sm text-[var(--muted)]">{c('Нажмите на карту или переместите маркер.', 'Xaritani bosing yoki belgini suring.', 'Tap the map or drag the marker.')}</p>
    <div className="relative isolate min-h-48 flex-1 overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--bg)] sm:h-[min(52dvh,440px)] sm:min-h-64 sm:flex-none">
      <div ref={container} data-location-map className="absolute inset-0 z-0" aria-label={c('Карта выбора адреса', 'Manzil tanlash xaritasi', 'Delivery location map')} />
      {status === 'loading' && <div role="status" className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--bg)] text-sm text-[var(--muted)]"><span className="mr-3 size-5 animate-spin rounded-full border-2 border-orange-500 border-t-transparent" />{c('Загружаем карту', 'Xarita yuklanmoqda', 'Loading map')}</div>}
      {status === 'failed' && <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-[var(--bg)] p-6 text-center">
        <Icon name="location" />
        <p role="status" className="max-w-sm text-sm text-[var(--muted)]">{c('Не удалось загрузить Яндекс Карту.', 'Yandex xaritasi yuklanmadi.', 'Could not load Yandex Maps.')}</p>
        <button type="button" className={secondaryClass} onClick={() => { setStatus('loading'); setAttempt(value => value + 1); }}>{c('Повторить', 'Qayta urinish', 'Try again')}</button>
      </div>}
      {status === 'ready' && <button type="button" onClick={locate} disabled={locating} className="absolute bottom-16 right-4 z-10 flex min-h-12 items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--text)] shadow-lg disabled:opacity-50"><Icon name="location" />{locating ? c('Определяем…', 'Aniqlanmoqda…', 'Locating…') : c('Я здесь', 'Men shu yerdaman', 'Locate me')}</button>}
    </div>
    <div className="mt-4 shrink-0 space-y-4">
      <FormError message={geoError}/>
      {selected && status === 'ready' && <p className="text-xs tabular-nums text-[var(--muted)]">{c('Выбранная точка', 'Tanlangan nuqta', 'Selected point')}: {selected.latitude.toFixed(6)}, {selected.longitude.toFixed(6)}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={`${primaryClass} flex-1`} disabled={!selected || status !== 'ready'} onClick={() => { if (selectedRef.current) onConfirm(selectedRef.current); }}><Icon name="check" />{c('Подтвердить точку', 'Nuqtani tasdiqlash', 'Confirm location')}</button>
        <button type="button" className={secondaryClass} onClick={onClose}>{c('Отмена', 'Bekor qilish', 'Cancel')}</button>
      </div>
    </div>
  </Modal>;
}

export default YandexLocationPicker;

