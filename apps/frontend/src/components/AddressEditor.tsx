import { yandexPin } from '../lib/yandex-pin';
import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { commentOverflowIndex } from '@uzbite/shared';
import { api, friendlyError } from '../lib/api';
import { invalidateDeliveryContext } from '../lib/delivery';
import { Icon } from './icons/Icon';
import { Field, FormError, inputClass, Modal, primaryClass, useCopy } from './AccountPrimitives';
import { YandexLocationPicker, type LocationPoint } from './YandexLocationPicker';
import type { SavedAddress } from './AccountTypes';
import { CharacterLimitTextarea } from './CharacterLimitTextarea';
import { useApp } from '../context/AppContext';

export function AddressEditor({ address, onClose, onSaved }: { address?: SavedAddress; onClose: () => void; onSaved: (address: SavedAddress) => void }) {
  const c = useCopy();
  const { language } = useApp();
  const queryClient = useQueryClient();
  const [mapOpen, setMapOpen] = useState(true);
  const [point, setPoint] = useState<LocationPoint | undefined>(address ? { latitude: Number(address.latitude), longitude: Number(address.longitude) } : undefined);
  const labels = [c('Дом', 'Uy', 'Home'), c('Работа', 'Ish', 'Work'), c('Другое', 'Boshqa', 'Other')];
  if (address?.label && !labels.includes(address.label)) labels.push(address.label);
  const [label, setLabel] = useState(address?.label || '');
  const [entrance, setEntrance] = useState(address?.entrance || '');
  const [floor, setFloor] = useState(address?.floor || '');
  const [apartment, setApartment] = useState(address?.apartment || '');
  const [comment, setComment] = useState(address?.comment || '');
  const [isDefault, setIsDefault] = useState(address?.isDefault || false);
  const shouldLookUp = Boolean(point && !mapOpen);
  const lookup = useQuery({
    queryKey: ['address-suggestion', point?.latitude, point?.longitude, language],
    enabled: shouldLookUp, retry: false, gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => (await api.post<{ data: { addressText: string | null } }>('/addresses/resolve', { ...point, language }, { signal })).data.data,
  });
  const unchanged = address && point && Number(address.latitude) === point.latitude && Number(address.longitude) === point.longitude;
  const pinLabel = point ? c('Точка на карте', 'Xaritadagi nuqta', 'Map pin') + ' · ' + point.latitude.toFixed(6) + ', ' + point.longitude.toFixed(6) : '';
  const addressText = lookup.data?.addressText || (unchanged && address.addressText) || pinLabel;
  const findingAddress = shouldLookUp && lookup.isPending;
  const save = useMutation({
    mutationFn: async () => {
      if (!point) throw new Error(c('Выберите точку на карте', 'Xaritadan nuqta tanlang', 'Select a point on the map'));
      const payload = { ...point, label: label.trim() || c('Мой адрес', 'Mening manzilim', 'My address'), addressText: addressText.trim(), entrance, floor, apartment, comment, isDefault };
      const response = address ? await api.patch<{ data: SavedAddress }>(`/addresses/${address.id}`, payload) : await api.post<{ data: SavedAddress }>('/addresses', payload);
      return response.data.data;
    },
    onSuccess: (saved) => { void queryClient.invalidateQueries({ queryKey: ['addresses'] }); void invalidateDeliveryContext(queryClient); onSaved(saved); },
  });
  const commentTooLong = commentOverflowIndex(comment) !== undefined;
  function submit(event: FormEvent) { event.preventDefault(); if (!save.isPending && !findingAddress && !commentTooLong) save.mutate(); }
  if (mapOpen) return <YandexLocationPicker initial={point} onClose={() => point ? setMapOpen(false) : onClose()} onConfirm={value => {
    setPoint(value);
    setMapOpen(false);
  }} />;
  return <Modal title={address ? c('Изменить адрес', 'Manzilni tahrirlash', 'Edit address') : c('Новый адрес', 'Yangi manzil', 'New address')} onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <section className="space-y-3 rounded-2xl border border-[var(--border)] p-4">
        <div className="flex items-center gap-2" role="status"><Icon name="location" className="shrink-0 text-brand"/>
          <strong className="text-sm">{findingAddress ? c('Определяем адрес…', 'Manzil aniqlanmoqda…', 'Finding address…') : addressText}</strong>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
          <button type="button" onClick={() => setMapOpen(true)}>{c('Изменить точку', 'Nuqtani o‘zgartirish', 'Change pin')}</button>
          {point && <a className="text-brand" href={yandexPin(point)} target="_blank" rel="noreferrer">{c('Открыть в Яндекс Картах', 'Yandex Xaritalarda ochish', 'Open in Yandex Maps')}</a>}
        </div>
      </section>
      <div className="flex flex-wrap gap-2" role="group" aria-label={c('Название адреса', 'Manzil nomi', 'Address label')}>
        {labels.map(item => <button type="button" key={item} aria-pressed={label === item}
          className={'min-h-10 rounded-xl border px-4 text-sm font-medium ' + (label === item ? 'border-brand bg-brand text-white' : 'border-[var(--border)]')}
          onClick={() => setLabel(label === item ? '' : item)}>{item}</button>)}
      </div>
      <div className="grid grid-cols-3 gap-3"><Field label={c('Подъезд', 'Kirish', 'Entrance')}><input className={inputClass} value={entrance} onChange={(event) => setEntrance(event.target.value)} maxLength={30} /></Field><Field label={c('Этаж', 'Qavat', 'Floor')}><input className={inputClass} value={floor} onChange={(event) => setFloor(event.target.value)} maxLength={20} /></Field><Field label={c('Квартира', 'Xonadon', 'Apartment')}><input className={inputClass} value={apartment} onChange={(event) => setApartment(event.target.value)} maxLength={30} /></Field></div>
      <CharacterLimitTextarea label={c('Комментарий к доставке', 'Yetkazish uchun izoh', 'Delivery instructions')} value={comment} onValueChange={setComment} rows={2} disabled={save.isPending}/>
      <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="size-4 accent-orange-600" checked={isDefault} onChange={(event) => setIsDefault(event.target.checked)} />{c('Основной адрес доставки', 'Asosiy yetkazish manzili', 'Default delivery address')}</label>
      <FormError message={save.error ? friendlyError(save.error) : ''} />
      <button type="submit" disabled={save.isPending || !point || findingAddress || commentTooLong} className={`${primaryClass} w-full`}>{save.isPending ? c('Сохраняем…', 'Saqlanmoqda…', 'Saving…') : c('Сохранить адрес', 'Manzilni saqlash', 'Save address')}</button>
    </form>
  </Modal>;
}

