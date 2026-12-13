import { z } from 'zod';

export const locationSchema = z.object({
  longitude: z.number().min(-180).max(180),
  latitude: z.number().min(-90).max(90),
}).strict();

export const addressLookupSchema = locationSchema.extend({ language: z.enum(['ru', 'uz', 'en']).optional() });

const houseSchema = z.object({
  response: z.object({ GeoObjectCollection: z.object({ featureMember: z.array(z.object({
    GeoObject: z.object({
      metaDataProperty: z.object({ GeocoderMetaData: z.object({
        kind: z.string(),
        Address: z.object({ Components: z.array(z.object({ kind: z.string(), name: z.string().trim() })) }),
      }) }),
    }),
  })) }) }),
});

export async function reverseAddress(point: z.infer<typeof addressLookupSchema>, apiKey?: string) {
  if (!apiKey) return null;
  const url = new URL('https://geocode-maps.yandex.ru/v1/');
  url.search = new URLSearchParams({
    apikey: apiKey,
    geocode: `${point.longitude.toFixed(6)},${point.latitude.toFixed(6)}`,
    lang: point.language === 'en' ? 'en_US' : 'ru_RU',
    results: '5',
    format: 'json',
  }).toString();
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(4500) });
    if (!response.ok) return null;
    const parsed = houseSchema.safeParse(await response.json());
    if (!parsed.success) return null;
    for (const { GeoObject } of parsed.data.response.GeoObjectCollection.featureMember) {
      const match = GeoObject.metaDataProperty.GeocoderMetaData;
      if (match.kind !== 'house' && match.kind !== 'street') continue;
      const component = (kind: string) => match.Address.Components.find(part => part.kind === kind)?.name;
      const street = component('street') || component('district');
      if (!street) continue;
      const number = component('house');
      const streetAddress = number ? street + ', ' + number : street;
      const town = component('locality');
      const label = town ? town + ', ' + streetAddress : streetAddress;
      if (label.length >= 5 && label.length <= 240) return label;
    }
    return null;
  } catch {
    return null;
  }
}

/** Coordinates remain the delivery destination even if a house has no postal address. */
export async function pinAddress(point: z.infer<typeof locationSchema>, apiKey?: string) {
  return await reverseAddress(point, apiKey)
    ?? 'Точка на карте · ' + point.latitude.toFixed(6) + ', ' + point.longitude.toFixed(6);
}
