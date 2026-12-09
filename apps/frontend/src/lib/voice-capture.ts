import { androidBridge } from './android-bridge';

type SpeechResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
interface SpeechResultEvent { results: ArrayLike<SpeechResult> }

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechConstructor = new () => BrowserSpeechRecognition;
type CaptureCallbacks = {
  onListening: () => void;
  onText: (text: string) => void;
  onFinish: (text: string, error?: string) => void;
};

const followUpPauseMs = 2800;
const initialSilenceMs = 10000;
const maxCaptureMs = 45000;

function createAndroidVoiceCapture(bridge: NonNullable<ReturnType<typeof androidBridge>>, language: string, callbacks: CaptureCallbacks) {
  const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8, '0')).join('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let text = '';
  let closed = false;
  let stopping = false;
  function send(type: string) { bridge.postMessage(JSON.stringify({ type, id, language })); }
  function cancel() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    window.removeEventListener('uzbite-speech', receive);
    send('speech-cancel');
  }
  function complete(error?: string) {
    if (closed) return;
    cancel();
    callbacks.onFinish(text, error ?? (text ? undefined : 'no-speech'));
  }
  function receive(event: Event) {
    const speech = (event as CustomEvent<{ id: string; type: string; text?: string; error?: string }>).detail;
    if (speech?.id !== id || closed) return;
    if (speech.type === 'ready') callbacks.onListening();
    if (speech.type === 'text' || speech.type === 'result') {
      text = speech.text?.trim() || text;
      callbacks.onText(text);
    }
    if (speech.type === 'result') complete();
    if (speech.type === 'error') complete(stopping && text ? undefined : speech.error ?? 'unavailable');
  }
  return {
    native: true,
    start() {
      window.addEventListener('uzbite-speech', receive);
      timer = setTimeout(() => complete(text ? undefined : 'unavailable'), maxCaptureMs + 15000);
      send('speech-start');
    },
    finish() {
      if (closed || stopping) return;
      stopping = true;
      clearTimeout(timer);
      timer = setTimeout(() => complete(), 1800);
      send('speech-finish');
    },
    cancel,
  };
}
export function createVoiceCapture(language: string, callbacks: CaptureCallbacks) {
  const bridge = androidBridge();
  if (bridge) return createAndroidVoiceCapture(bridge, language, callbacks);
  const browser = window as Window & {
    SpeechRecognition?: SpeechConstructor;
    webkitSpeechRecognition?: SpeechConstructor;
  };
  const SpeechRecognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  if (!SpeechRecognition) return null;

  const recognition = new SpeechRecognition();
  recognition.lang = language;
  recognition.continuous = true;
  recognition.interimResults = true;

  let pauseTimer: ReturnType<typeof setTimeout> | undefined;
  let durationTimer: ReturnType<typeof setTimeout> | undefined;
  let finalTimer: ReturnType<typeof setTimeout> | undefined;
  let previousText = '';
  let currentText = '';
  let speaking = false;
  let running = false;
  let stopping = false;
  let closed = false;

  function transcript() {
    return [previousText, currentText].filter(Boolean).join(' ');
  }

  function cancel() {
    if (closed) return;
    closed = true;
    clearTimeout(pauseTimer);
    clearTimeout(durationTimer);
    clearTimeout(finalTimer);
    recognition.onstart = recognition.onspeechstart = recognition.onspeechend = recognition.onend = null;
    recognition.onresult = recognition.onerror = null;
    if (running) {
      try { recognition.abort(); }
      catch { /* The browser may already have ended the session. */ }
    }
  }

  function complete(error?: string) {
    if (closed) return;
    const text = transcript();
    cancel();
    callbacks.onFinish(text, error ?? (text ? undefined : 'no-speech'));
  }

  function finish() {
    if (closed || stopping) return;
    stopping = true;
    clearTimeout(pauseTimer);
    clearTimeout(durationTimer);
    if (!running) {
      complete();
      return;
    }
    // Let the recognizer finalize its last interim words before submitting.
    finalTimer = setTimeout(() => complete(), 1200);
    try { recognition.stop(); }
    catch { complete(); }
  }

  function schedulePause() {
    clearTimeout(pauseTimer);
    pauseTimer = setTimeout(finish, transcript() ? followUpPauseMs : initialSilenceMs);
  }

  function startRecognition() {
    running = true;
    try {
      recognition.start();
    } catch {
      running = false;
      if (!previousText) complete('unavailable');
    }
  }

  recognition.onstart = () => {
    callbacks.onListening();
    if (!previousText) schedulePause();
  };
  recognition.onspeechstart = () => {
    speaking = true;
    clearTimeout(pauseTimer);
  };
  recognition.onspeechend = () => {
    speaking = false;
    if (!stopping) schedulePause();
  };
  recognition.onresult = event => {
    currentText = Array.from(event.results, result => result[0]?.transcript.trim() ?? '').filter(Boolean).join(' ');
    callbacks.onText(transcript());
    if (!stopping && (!speaking || event.results[event.results.length - 1]?.isFinal)) schedulePause();
  };
  recognition.onerror = event => {
    if (event.error === 'no-speech' && previousText) return;
    if (stopping && transcript()) complete();
    else complete(event.error);
  };
  recognition.onend = () => {
    running = false;
    speaking = false;
    if (stopping || !transcript()) {
      complete();
    } else if (currentText) {
      // Some mobile browsers end a continuous session after one phrase.
      previousText = transcript();
      currentText = '';
      schedulePause();
      startRecognition();
    }
  };

  return {
    native: false,
    start() {
      durationTimer = setTimeout(finish, maxCaptureMs);
      startRecognition();
    },
    finish,
    cancel,
  };
}
