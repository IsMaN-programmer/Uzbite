export function yandexPin({ latitude, longitude }: { latitude: number; longitude: number }) {
  const coords = longitude + ',' + latitude;
  return 'https://yandex.uz/maps/?' + new URLSearchParams({ ll: coords, pt: coords + ',pm2rdm', z: '18', l: 'map' });
}
