import { useEffect, useRef, useState } from 'react';
import { Button, Modal, Notice } from './ui';
import { asLocationPoint, createLocationMap, getDevicePoint,
  type LocationMap, type LocationPoint, type MapCoordinates } from './location-maps';

export type BranchPoint = LocationPoint;

export function BranchMap({ initial, confirm, close, delivery = false }: { delivery?: boolean; initial?: BranchPoint; confirm: (point: BranchPoint) => void; close: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LocationMap>(null);
  const selected = useRef(initial);
  const geoRequest = useRef(0);
  const [point, setPoint] = useState(initial);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [locationError, setLocationError] = useState('');
  const [locating, setLocating] = useState(false);

  function choose(next: BranchPoint, focus = false) {
    selected.current = next;
    setPoint(next);
    setLocationError('');
    const coordinates: MapCoordinates = [next.longitude, next.latitude];
    map.current?.setPoint(coordinates);
    if (focus) map.current?.focusPoint(coordinates);
  }

  useEffect(() => {
    if (!container.current) return;
    const controller = new AbortController();
    const last = selected.current;
    const center: MapCoordinates = last ? [last.longitude, last.latitude] : [69.2797, 41.3111];
    setStatus('loading');
    setLocating(false);
    setLocationError('');
    void createLocationMap(container.current, {
      center, language: 'ru', theme: 'light', signal: controller.signal,
      onSelect: coordinates => {
        const next = asLocationPoint(coordinates);
        if (controller.signal.aborted || !next) return;
        geoRequest.current += 1;
        setLocating(false);
        choose(next);
      },
    }).then(value => {
      if (controller.signal.aborted) { value.destroy(); return; }
      map.current = value;
      const pin = selected.current;
      if (pin) value.setPoint([pin.longitude, pin.latitude]);
      setStatus('ready');
    }).catch(() => {
      if (!controller.signal.aborted) setStatus('failed');
    });
    return () => {
      controller.abort();
      geoRequest.current += 1;
      map.current?.destroy();
      map.current = null;
    };
  }, [attempt]);

  function locate() {
    const request = ++geoRequest.current;
    setLocating(true);
    setLocationError('');
    void getDevicePoint().then(next => {
      if (request === geoRequest.current) choose(next, true);
    }).catch(() => {
      if (request === geoRequest.current) setLocationError('Не удалось определить местоположение. Выберите точку на карте.');
    }).finally(() => { if (request === geoRequest.current) setLocating(false); });
  }

  return <Modal title={delivery ? "Куда доставить?" : "Точка ресторана"} detail={delivery ? "Отметьте вход в здание." : "Поставьте метку у входа, где курьер будет забирать заказы."} className="rs-dialog--map" onClose={close}>
    <div className="rs-form">
      <div className="rs-map-shell">
        <div className="rs-branch-map" ref={container} aria-label="Яндекс Карта"/>
        {status === 'loading' && <span className="rs-map-feedback" role="status">Загружаем карту…</span>}
        {status === 'failed' && <div className="rs-map-feedback">
          <p role="status">Не удалось загрузить Яндекс Карту.</p>
          <Button variant="outline" onClick={() => { setStatus('loading'); setAttempt(value => value + 1); }}>Повторить</Button>
        </div>}
        {status === 'ready' && <Button className="rs-map-locate" variant="outline" icon="geo" disabled={locating} onClick={locate}>
          {locating ? 'Определяем…' : 'Я здесь'}
        </Button>}
      </div>
      <Notice error={locationError}/>
      <div className="rs-form-actions">
        <Button variant="outline" onClick={close}>Отмена</Button>
        <Button disabled={!point || status !== 'ready'} onClick={() => { if (point) confirm({ latitude: point.latitude, longitude: point.longitude }); }}>Подтвердить точку</Button>
      </div>
    </div>
  </Modal>;
}
