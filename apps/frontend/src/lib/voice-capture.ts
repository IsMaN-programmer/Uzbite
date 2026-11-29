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

export function createVoiceCapture(language: string, callbacks: CaptureCallbacks) {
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
    start() {
      durationTimer = setTimeout(finish, maxCaptureMs);
      startRecognition();
    },
    finish,
    cancel,
  };
}
