export type MapCoordinates = [longitude: number, latitude: number];
export type LocationPoint = { latitude: number; longitude: number };

const yandexSdkUrl = 'https://api-maps.yandex.ru/v3/';
const mapLoadTimeout = 20_000;

export class MapLoadError extends Error {
  constructor(readonly code: 'configuration' | 'origin' | 'request' | 'timeout' | 'sdk' | 'render', readonly status?: number) {
    super(`Yandex Maps: ${code}${status ? ` (HTTP ${status})` : ''}`);
    this.name = 'MapLoadError';
  }
}

export function asLocationPoint([longitude, latitude]: MapCoordinates): LocationPoint | undefined {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return;
  return { latitude, longitude };
}

export function getDevicePoint(): Promise<LocationPoint> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) { reject(new Error('Geolocation unavailable')); return; }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const point = asLocationPoint([coords.longitude, coords.latitude]);
      if (point) resolve(point);
      else reject(new Error('Invalid position'));
    }, reject, { timeout: 10_000, maximumAge: 60_000, enableHighAccuracy: true });
  });
}

export type LocationMap = {
  setPoint: (coordinates: MapCoordinates) => void;
  focusPoint: (coordinates: MapCoordinates) => void;
  destroy: () => void;
};

type MapOptions = {
  center: MapCoordinates;
  language: string;
  theme: 'dark' | 'light';
  signal: AbortSignal;
  onSelect?: (coordinates: MapCoordinates) => void;
  zoom?: number;
  markers?: Array<{ point: MapCoordinates; label: string }>;
};

type YandexChild = { update: (props: Record<string, unknown>) => void };
type YandexMap = {
  addChild: (child: YandexChild) => YandexMap;
  update: (props: Record<string, unknown>) => void;
  destroy: () => void;
};
type YandexApi = {
  ready: Promise<void>;
  YMap: new (element: HTMLElement, options: Record<string, unknown>) => YandexMap;
  YMapDefaultSchemeLayer: new (options: { theme: MapOptions['theme'] }) => YandexChild;
  YMapDefaultFeaturesLayer: new () => YandexChild;
  YMapMarker: new (options: { coordinates: MapCoordinates; draggable: boolean; onDragEnd?: MapOptions['onSelect'] }, element: HTMLElement) => YandexChild;
  YMapListener: new (options: { layer: string; onClick: (object: unknown, event: { coordinates?: MapCoordinates }) => void }) => YandexChild;
};

let yandexPromise: Promise<YandexApi> | undefined;

function getResponseStatus(url: string, startedAt: number) {
  const entry = performance.getEntriesByName(url, 'resource').filter(entry => entry.startTime >= startedAt).at(-1) as
    (PerformanceResourceTiming & { responseStatus?: number }) | undefined;
  return entry?.responseStatus || undefined;
}

function loadYandex(language: string): Promise<YandexApi> {
  const key = import.meta.env.VITE_YANDEX_MAPS_API_KEY?.trim();
  if (!key) return Promise.reject(new MapLoadError('configuration'));
  if (!/^https?:$/.test(location.protocol)) return Promise.reject(new MapLoadError('origin'));
  yandexPromise ??= new Promise<YandexApi>((resolve, reject) => {
    const globals = window as Window & { ymaps3?: YandexApi };
    const script = document.createElement('script');
    const query = new URLSearchParams({ apikey: key, lang: language === 'en' ? 'en_US' : 'ru_RU' });
    script.src = `${yandexSdkUrl}?${query}`;
    script.async = true;
    script.referrerPolicy = 'origin';

    let loadedApi: YandexApi | undefined;
    let finished = false;
    function finish(result: YandexApi | MapLoadError) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      script.onload = script.onerror = null;
      if (!(result instanceof MapLoadError)) {
        resolve(result);
        return;
      }
      script.remove();
      // Some SDK versions expose a non-configurable global. Cleanup must still settle the load.
      if (loadedApi && globals.ymaps3 === loadedApi) Reflect.deleteProperty(globals, 'ymaps3');
      reject(result);
    }

    const startedAt = performance.now();
    const timeout = window.setTimeout(() => finish(new MapLoadError('timeout')), mapLoadTimeout);
    script.onload = async () => {
      try {
        loadedApi = globals.ymaps3;
        if (!loadedApi?.ready) { finish(new MapLoadError('sdk')); return; }
        await loadedApi.ready;
        finish(typeof loadedApi.YMap === 'function' ? loadedApi : new MapLoadError('sdk'));
      } catch {
        finish(new MapLoadError('sdk'));
      }
    };
    script.onerror = () => finish(new MapLoadError('request', getResponseStatus(script.src, startedAt)));
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    yandexPromise = undefined;
    throw error;
  });
  return yandexPromise;
}

export async function createLocationMap(container: HTMLElement, { center, language, theme, signal, onSelect, zoom = 14, markers = [] }: MapOptions): Promise<LocationMap> {
  signal.throwIfAborted();
  const api = await loadYandex(language);
  signal.throwIfAborted();
  let map: YandexMap | undefined;
  try {
    map = new api.YMap(container, { location: { center, zoom } });
    map.addChild(new api.YMapDefaultSchemeLayer({ theme })).addChild(new api.YMapDefaultFeaturesLayer());
    if (onSelect) map.addChild(new api.YMapListener({ layer: 'any', onClick: (_object, event) => {
      if (event.coordinates) onSelect(event.coordinates);
    } }));
    for (const entry of markers) {
      const element = document.createElement('span');
      element.className = 'rs-route-marker';
      element.textContent = entry.label;
      map.addChild(new api.YMapMarker({ coordinates: entry.point, draggable: false }, element));
    }
  } catch {
    map?.destroy();
    throw new MapLoadError('render');
  }
  const currentMap = map;
  let marker: YandexChild | undefined;
  return {
    setPoint(coordinates) {
      if (marker) {
        marker.update({ coordinates });
        return;
      }
      const element = document.createElement('div');
      element.className = 'delivery-map-marker';
      marker = new api.YMapMarker({ coordinates, draggable: Boolean(onSelect), onDragEnd: onSelect }, element);
      currentMap.addChild(marker);
    },
    focusPoint(coordinates) { currentMap.update({ location: { center: coordinates, zoom: 16, duration: 400 } }); },
    destroy() { currentMap.destroy(); },
  };
}
