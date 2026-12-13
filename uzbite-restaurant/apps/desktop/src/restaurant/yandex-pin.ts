export function yandexPin({ latitude, longitude }: { latitude: number; longitude: number }) {
  const coords = longitude + ',' + latitude;
  return 'https://yandex.uz/maps/?' + new URLSearchParams({ ll: coords, pt: coords + ',pm2rdm', z: '18', l: 'map' });
}

export function pointCaption({ latitude, longitude }: { latitude: number; longitude: number }) {
  return 'Точка на карте · ' + latitude.toFixed(6) + ', ' + longitude.toFixed(6);
}
