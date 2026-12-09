import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { createLocationMap, type LocationMap, type MapCoordinates } from '../lib/location-maps';
import { Icon } from './icons/Icon';
import { FormError, Modal, primaryClass, secondaryClass, useCopy } from './AccountPrimitives';

export type LocationPoint = { latitude: number; longitude: number };

export function YandexLocationPicker({ initial, onConfirm, onClose }: { initial?: LocationPoint; onConfirm: (point: LocationPoint) => void; onClose: () => void }) {
  const { language, theme } = useApp();
  const c = useCopy();
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LocationMap | null>(null);
  const chooseRef = useRef<((point: MapCoordinates) => void) | null>(null);
  const [selected, setSelected] = useState<LocationPoint | undefined>(initial);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [geoError, setGeoError] = useState('');
  const [locating, setLocating] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const selectedRef = useRef(initial);
  const geoRequest = useRef(0);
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
      const [longitude, latitude] = coordinates;
      if (signal.aborted || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return;
      const location = { latitude, longitude };
      mapRef.current?.setPoint(coordinates);
      selectedRef.current = location;
      setSelected(location);
    }

    createLocationMap(container.current, { center, language, theme, signal, onSelect: choose }).then(map => {
      if (signal.aborted) { map.destroy(); return; }
      mapRef.current = map;
      chooseRef.current = choose;
      if (point) map.setPoint(center);
      setStatus('ready');
    }).catch(() => {
      if (!signal.aborted) setStatus('failed');
    });
    return () => {
      controller.abort();
      geoRequest.current += 1;
      chooseRef.current = null;
      mapRef.current?.destroy();
      mapRef.current = null;
    };
  }, [attempt, language, theme]);

  function locate() {
    setGeoError('');
    if (!navigator.geolocation || !window.isSecureContext) { setGeoError(c('Геолокация недоступна. Выберите точку на карте вручную.', 'Joylashuvni aniqlab bo‘lmaydi. Xaritadan nuqta tanlang.', 'Location is unavailable. Choose a point on the map.')); return; }
    setLocating(true);
    const request=++geoRequest.current;
    navigator.geolocation.getCurrentPosition((position) => {
      if(request!==geoRequest.current)return;
      const coordinates: MapCoordinates = [position.coords.longitude, position.coords.latitude];
      chooseRef.current?.(coordinates);
      mapRef.current?.focusPoint(coordinates);
      setLocating(false);
    }, () => {
      if(request!==geoRequest.current)return;
      setLocating(false);
      setGeoError(c('Не удалось определить местоположение. Можно выбрать точку вручную.', 'Joylashuv aniqlanmadi. Nuqtani qo‘lda tanlashingiz mumkin.', 'Could not get your location. You can select a point manually.'));
    }, { timeout: 10000, maximumAge: 60000 });
  }

  return <Modal title={c('Куда доставить?', 'Qayerga yetkazamiz?', 'Where should we deliver?')} onClose={onClose} wide fullScreenOnMobile>
    <p className="mb-4 shrink-0 text-sm text-[var(--muted)]">{c('Нажмите на карту или переместите маркер. Адрес вы укажете на следующем шаге.', 'Xaritani bosing yoki belgini suring. Manzilni keyingi qadamda kiriting.', 'Tap the map or drag the marker. You can enter the address in the next step.')}</p>
    <div className="relative isolate min-h-48 flex-1 overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--bg)] sm:h-[min(52dvh,440px)] sm:min-h-64 sm:flex-none">
      <div ref={container} data-location-map className="relative z-0 h-full w-full" aria-label={c('Карта выбора адреса', 'Manzil tanlash xaritasi', 'Delivery location map')} />
      {status === 'loading' && <div role="status" className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--bg)] text-sm text-[var(--muted)]"><span className="mr-3 size-5 animate-spin rounded-full border-2 border-orange-500 border-t-transparent" />{c('Загружаем карту', 'Xarita yuklanmoqda', 'Loading map')}</div>}
      {status === 'failed' && <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-[var(--bg)] p-6 text-center">
        <Icon name="location" />
        <p className="max-w-sm text-sm text-[var(--muted)]">{c('Не удалось загрузить Яндекс Карту. Проверьте подключение к интернету.', 'Yandex xaritasi yuklanmadi. Internetga ulanishni tekshiring.', 'Could not load Yandex Maps. Check your internet connection.')}</p>
        <button className={secondaryClass} onClick={() => setAttempt((value) => value + 1)}>{c('Повторить', 'Qayta urinish', 'Try again')}</button>
      </div>}
      {status === 'ready' && <button onClick={locate} disabled={locating} className="absolute bottom-16 right-4 z-10 flex min-h-12 items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--text)] shadow-lg disabled:opacity-50"><Icon name="location" />{locating ? c('Определяем…', 'Aniqlanmoqda…', 'Locating…') : c('Я здесь', 'Men shu yerdaman', 'Locate me')}</button>}
    </div>
    <div className="mt-4 shrink-0 space-y-4"><FormError message={geoError} />{selected && <p className="text-xs tabular-nums text-[var(--muted)]">{c('Выбранная точка', 'Tanlangan nuqta', 'Selected point')}: {selected.latitude.toFixed(6)}, {selected.longitude.toFixed(6)}</p>}<div className="flex flex-wrap gap-3"><button className={`${primaryClass} flex-1`} disabled={!selected || status !== 'ready'} onClick={() => { if (selectedRef.current) onConfirm(selectedRef.current); }}><Icon name="check" />{c('Подтвердить точку', 'Nuqtani tasdiqlash', 'Confirm location')}</button><button className={secondaryClass} onClick={onClose}>{c('Отмена', 'Bekor qilish', 'Cancel')}</button></div></div>
  </Modal>;
}

export default YandexLocationPicker;

