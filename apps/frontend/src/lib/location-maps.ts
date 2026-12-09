export type MapCoordinates = [longitude: number, latitude: number];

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
  onSelect: (coordinates: MapCoordinates) => void;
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
  YMapDefaultSchemeLayer: new () => YandexChild;
  YMapDefaultFeaturesLayer: new () => YandexChild;
  YMapMarker: new (options: { coordinates: MapCoordinates; draggable: boolean; onDragEnd: MapOptions['onSelect'] }, element: HTMLElement) => YandexChild;
  YMapListener: new (options: { layer: string; onClick: (object: unknown, event: { coordinates: MapCoordinates }) => void }) => YandexChild;
};

let yandexPromise: Promise<YandexApi> | undefined;

function loadYandex(language: string): Promise<YandexApi> {
  const key = import.meta.env.VITE_YANDEX_MAPS_API_KEY?.trim();
  if (!key) return Promise.reject(new Error('Yandex Maps key missing'));
  yandexPromise ??= new Promise<YandexApi>((resolve, reject) => {
    const globals = window as Window & { ymaps3?: YandexApi };
    const script = document.createElement('script');
    const query = new URLSearchParams({ apikey: key, lang: language === 'en' ? 'en_US' : 'ru_RU' });
    script.src = `https://api-maps.yandex.ru/v3/?${query}`;
    script.async = true;
    script.referrerPolicy = 'origin';

    let loadedApi: YandexApi | undefined;
    let finished = false;
    function finish(api?: YandexApi) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      script.onload = script.onerror = null;
      if (api) {
        resolve(api);
        return;
      }
      script.remove();
      if (loadedApi && globals.ymaps3 === loadedApi) delete globals.ymaps3;
      reject(new Error('Yandex Maps could not load'));
    }

    const timeout = window.setTimeout(() => finish(), 15000);
    script.onload = () => {
      loadedApi = globals.ymaps3;
      if (!loadedApi?.ready) { finish(); return; }
      loadedApi.ready.then(() => finish(loadedApi), () => finish());
    };
    script.onerror = () => finish();
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    yandexPromise = undefined;
    throw error;
  });
  return yandexPromise;
}

export async function createLocationMap(container: HTMLElement, { center, language, theme, signal, onSelect }: MapOptions): Promise<LocationMap> {
  const api = await loadYandex(language);
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const map = new api.YMap(container, { location: { center, zoom: 14 }, theme });
  try {
    map.addChild(new api.YMapDefaultSchemeLayer()).addChild(new api.YMapDefaultFeaturesLayer());
    map.addChild(new api.YMapListener({ layer: 'any', onClick: (_object, event) => onSelect(event.coordinates) }));
    let marker: YandexChild | undefined;
    return {
      setPoint(coordinates) {
        if (marker) {
          marker.update({ coordinates });
          return;
        }
        const element = document.createElement('div');
        element.className = 'delivery-map-marker';
        marker = new api.YMapMarker({ coordinates, draggable: true, onDragEnd: onSelect }, element);
        map.addChild(marker);
      },
      focusPoint(coordinates) { map.update({ location: { center: coordinates, zoom: 16, duration: 400 } }); },
      destroy() { map.destroy(); },
    };
  } catch (error) {
    map.destroy();
    throw error;
  }
}
