import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { FEED_DISH_QUERY_MAX, type FeedDishSearchResult } from '@uzbite/shared';
import { useApp } from '../context/AppContext';
import { api, friendlyError } from '../lib/api';
import { createVoiceCapture } from '../lib/voice-capture';
import { Field, FormError, inputClass, Modal, useCopy } from './AccountPrimitives';
import { Icon } from './icons/Icon';

export interface VoiceDishSearchHandle { open(): void }

type Phase = 'closed' | 'input' | 'searching' | 'empty' | 'failed';
type Recording = 'starting' | 'listening' | null;
const voiceLanguages = { ru: 'ru-RU', uz: 'uz-UZ', en: 'en-US' };

export function VoiceDishSearch({ ref, onActiveChange, onResult }: {
  ref: Ref<VoiceDishSearchHandle>;
  onActiveChange: (active: boolean) => void;
  onResult: (result: FeedDishSearchResult) => void;
}) {
  const { language } = useApp();
  const c = useCopy();
  const [phase, setPhase] = useState<Phase>('closed');
  const [recording, setRecording] = useState<Recording>(null);
  const [query, setQuery] = useState('');
  const [speechError, setSpeechError] = useState('');
  const [searchError, setSearchError] = useState('');
  const capture = useRef<ReturnType<typeof createVoiceCapture>>(null);
  const pending = useRef<AbortController>(null);

  useEffect(() => {
    function onVisibilityChange() {
      if (!document.hidden || !capture.current || capture.current.native) return;
      capture.current.cancel();
      capture.current = null;
      setRecording(null);
    }

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      capture.current?.cancel();
      pending.current?.abort();
    };
  }, []);

  function stopCapture() {
    capture.current?.cancel();
    capture.current = null;
    setRecording(null);
  }

  function close() {
    stopCapture();
    pending.current?.abort();
    setPhase('closed');
    onActiveChange(false);
  }

  async function search(text: string) {
    const phrase = text.trim();
    if (!phrase) return;
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setPhase('searching');
    setSearchError('');
    try {
      const { data } = await api.post<{ data: FeedDishSearchResult | null }>('/feed/dish-search', { query: phrase }, { signal: request.signal });
      if (request.signal.aborted) return;
      if (data.data) {
        close();
        onResult(data.data);
      } else {
        setPhase('empty');
      }
    } catch (error) {
      if (!request.signal.aborted) {
        setSearchError(friendlyError(error));
        setPhase('failed');
      }
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }

  function listen(draft: string) {
    stopCapture();
    setSpeechError('');
    const withDraft = (text: string) => [draft.trim(), text].filter(Boolean).join(' ').slice(0, FEED_DISH_QUERY_MAX);
    const session = createVoiceCapture(voiceLanguages[language], {
      onListening: () => setRecording('listening'),
      onText: text => setQuery(withDraft(text)),
      onFinish: (text, error) => {
        capture.current = null;
        setRecording(null);
        const phrase = withDraft(text);
        setQuery(phrase);
        if (error) setSpeechError(error);
        else void search(phrase);
      },
    });
    if (!session) {
      setSpeechError('unsupported');
      return;
    }
    capture.current = session;
    setRecording('starting');
    session.start();
  }

  useImperativeHandle(ref, () => ({
    open() {
      pending.current?.abort();
      setQuery('');
      setPhase('input');
      onActiveChange(true);
      listen('');
    },
  }));

  if (phase === 'closed') return null;
  if (phase === 'searching') return <div className="voice-dish-progress" role="status">
    <span className="voice-dish-spinner" aria-hidden="true"/>
    {c('Ищем видео…', 'Video qidirilmoqda…', 'Finding a video…')}
  </div>;

  if (phase === 'empty' || phase === 'failed') {
    const empty = phase === 'empty';
    return <Modal
      title={empty ? c('Видео не найдено', 'Video topilmadi', 'No video found') : c('Не удалось найти видео', 'Qidiruv bajarilmadi', 'Search unavailable')}
      onClose={close}
    >
      <div className="voice-dish-result">
        <span className="voice-dish-symbol"><Icon name={empty ? 'search' : 'refresh'} size={30}/></span>
        <p>{empty
          ? c('Попробуйте другое название блюда или цену.', 'Boshqa taom nomi yoki narxni sinab ko‘ring.', 'Try a different dish name or price.')
          : searchError}</p>
        <button type="button" className="food-primary" onClick={() => { setSpeechError(''); setPhase('input'); }}>
          {c('Изменить запрос', 'So‘rovni o‘zgartirish', 'Edit request')}
        </button>
      </div>
    </Modal>;
  }

  const example = c('Хочу плов за 60 тысяч', '60 ming so‘mga osh xohlayman', 'I want pilaf for 60,000 UZS');
  const message = speechError === 'no-speech'
    ? c('Речь не разобрали. Повторите или напишите запрос.', 'Ovoz aniqlanmadi. Takrorlang yoki so‘rovni yozing.', 'We didn’t catch that. Try again or type your request.')
    : ['not-allowed', 'service-not-allowed', 'audio-capture'].includes(speechError)
      ? c('Микрофон недоступен. Проверьте разрешение или напишите запрос.', 'Mikrofon ishlamayapti. Ruxsatni tekshiring yoki so‘rovni yozing.', 'The microphone is unavailable. Check permissions or type your request.')
      : c('Распознавание речи недоступно. Напишите запрос.', 'Ovozni tanish ishlamayapti. So‘rovni yozing.', 'Speech recognition is unavailable. Type your request.');

  return <Modal title={c('Голосовой поиск', 'Ovozli qidiruv', 'Voice search')} onClose={close}>
    <form className="voice-dish-form" onSubmit={event => {
      event.preventDefault();
      if (capture.current) capture.current.finish();
      else void search(query);
    }}>
      <div className="voice-dish-listener">
        <button type="button" className="voice-dish-mic" data-listening={recording === 'listening'}
          aria-label={recording ? c('Завершить запись', 'Yozishni yakunlash', 'Finish recording') : c('Начать голосовой ввод', 'Ovozli kiritishni boshlash', 'Start speaking')}
          onClick={() => { if (capture.current) capture.current.finish(); else listen(query); }}>
          <Icon name="mic" size={32} strokeWidth={2}/>
        </button>
        <p role="status">
          {recording === 'listening' ? c('Слушаю…', 'Eshityapman…', 'Listening…')
            : recording === 'starting' ? c('Включаем микрофон…', 'Mikrofon yoqilmoqda…', 'Starting the microphone…')
              : c('Назовите блюдо и цену', 'Taom va narxni ayting', 'Say a dish and a price')}
        </p>
        {recording === 'listening' && <small>{c('После паузы поиск начнётся сам.', 'Pauzadan so‘ng qidiruv boshlanadi.', 'Search starts after a pause.')}</small>}
      </div>
      {speechError && <FormError message={message}/>}
      <Field label={c('Что хотите найти?', 'Nimani qidiryapsiz?', 'What would you like to find?')}>
        <input type="search" className={inputClass} placeholder={example} value={query} maxLength={FEED_DISH_QUERY_MAX}
          onChange={event => { stopCapture(); setSpeechError(''); setQuery(event.target.value); }}/>
      </Field>
      <button type="submit" className="food-primary w-full" disabled={!query.trim()}>
        <Icon name="search" size={20}/>{c('Найти видео', 'Video topish', 'Find a video')}
      </button>
    </form>
  </Modal>;
}
