import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, Linking, PermissionsAndroid, Pressable, StatusBar, StyleSheet, Text, ToastAndroid, View,
} from 'react-native';
import { requireOptionalNativeModule, type NativeModuleType } from 'expo';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { externalLink, sameServer, serverOrigin } from './server';

type SpeechEvent = { id: string; type: 'ready' | 'text' | 'result' | 'error'; text?: string; error?: string };
type DeviceModule = NativeModuleType<{ onSpeech: (event: SpeechEvent) => void }> & {
  startLocalSite(): Promise<string | null>;
  dial(phone: string): Promise<void>;
  startSpeech(id: string, language: string): Promise<void>;
  finishSpeech(id: string): Promise<void>;
  cancelSpeech(id: string): Promise<void>;
};

const device = requireOptionalNativeModule<DeviceModule>('UzBiteDevice');
const networkOrigin = serverOrigin(process.env.EXPO_PUBLIC_UZBITE_URL || '');
const orange = '#f8781d';

function openExternal(url: string) {
  if (url.startsWith('tel:')) {
    const number = url.slice(4);
    if (!/^\+?[0-9]{5,20}$/.test(number)) return;
    void (device ? device.dial(number) : Linking.openURL(url)).catch(() => {
      ToastAndroid.show('Не удалось открыть приложение «Телефон».', ToastAndroid.SHORT);
    });
    return;
  }
  if (externalLink(url)) void Linking.openURL(url).catch(() => undefined);
}

function CustomerApp() {
  const webView = useRef<WebView>(null);
  const canGoBack = useRef(false);
  const speechRequest = useRef<string | null>(null);
  const [origin, setOrigin] = useState<string | null>();
  const [bootAttempt, setBootAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let active = true;
    (device?.startLocalSite() ?? Promise.resolve(null)).then(local => {
      if (active) setOrigin(local ?? networkOrigin);
    }, () => { if (active) setOrigin(null); });
    return () => { active = false; };
  }, [bootAttempt]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack.current || !webView.current) return false;
      webView.current.goBack();
      return true;
    });
    return () => subscription.remove();
  }, []);

  function sendSpeech(event: SpeechEvent) {
    if (event.id !== speechRequest.current) return;
    if (event.type === 'result' || event.type === 'error') speechRequest.current = null;
    webView.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent('uzbite-speech', {detail:${JSON.stringify(event)}}));true;`);
  }

  useEffect(() => {
    const listener = device?.addListener('onSpeech', sendSpeech);
    return () => {
      listener?.remove();
      const id = speechRequest.current;
      speechRequest.current = null;
      if (id) void device?.cancelSpeech(id).catch(() => undefined);
    };
  }, []);

  async function startSpeech(id: string, language: string) {
    const previous = speechRequest.current;
    speechRequest.current = id;
    if (!device) { sendSpeech({ id, type: 'error', error: 'unsupported' }); return; }
    try {
      if (previous) await device.cancelSpeech(previous);
      const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
      const granted = await PermissionsAndroid.check(permission)
        || await PermissionsAndroid.request(permission) === PermissionsAndroid.RESULTS.GRANTED;
      if (speechRequest.current !== id) return;
      if (!granted) { sendSpeech({ id, type: 'error', error: 'not-allowed' }); return; }
      await device.startSpeech(id, language);
    } catch {
      sendSpeech({ id, type: 'error', error: 'unavailable' });
    }
  }

  function handleMessage({ nativeEvent }: WebViewMessageEvent) {
    if (!origin || !sameServer(nativeEvent.url, origin) || nativeEvent.data.length > 1024) return;
    let message: { type?: unknown; phone?: unknown; id?: unknown; language?: unknown };
    try { message = JSON.parse(nativeEvent.data); } catch { return; }
    if (!message || typeof message !== 'object') return;
    if (message.type === 'dial' && typeof message.phone === 'string') {
      openExternal('tel:' + message.phone);
      return;
    }
    const id = message.id;
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) return;
    const language = message.language;
    if (message.type === 'speech-start' && typeof language === 'string' && ['ru-RU', 'uz-UZ', 'en-US'].includes(language)) {
      void startSpeech(id, language);
    } else if (id === speechRequest.current && message.type === 'speech-finish') {
      void device?.finishSpeech(id).catch(() => sendSpeech({ id, type: 'error', error: 'unavailable' }));
    } else if (id === speechRequest.current && message.type === 'speech-cancel') {
      speechRequest.current = null;
      void device?.cancelSpeech(id).catch(() => undefined);
    }
  }

  if (origin === undefined) return <View style={styles.connection}>
    <ActivityIndicator color={orange} size="large" accessibilityLabel="Открываем UzBite"/>
  </View>;

  if (!origin || loadFailed) return <View style={styles.connection}>
    <Text accessibilityRole="header" style={styles.heading}>Не удалось открыть UzBite</Text>
    <Text accessibilityLiveRegion="polite" style={styles.helper}>
      Попробуйте открыть приложение ещё раз.
    </Text>
    <Pressable accessibilityRole="button" onPress={() => {
      setLoadFailed(false);
      if (!origin) { setOrigin(undefined); setBootAttempt(value => value + 1); }
    }} style={styles.button}>
      <Text style={styles.buttonText}>Повторить</Text>
    </Pressable>
  </View>;

  return <WebView
    ref={webView}
    style={styles.flex}
    source={{ uri: origin + '/auth', headers: { Referer: origin + '/' } }}
    applicationNameForUserAgent="UzBiteAndroid/1"
    originWhitelist={['http://*', 'https://*', 'tel:*', 'mailto:*']}
    mixedContentMode="never"
    domStorageEnabled
    allowsInlineMediaPlayback
    mediaPlaybackRequiresUserAction={false}
    setSupportMultipleWindows
    onMessage={handleMessage}
    onNavigationStateChange={navigation => { canGoBack.current = navigation.canGoBack; }}
    onShouldStartLoadWithRequest={request => {
      if (sameServer(request.url, origin)) return true;
      if (request.isTopFrame === false) return request.url.startsWith('https://');
      openExternal(request.url);
      return false;
    }}
    onOpenWindow={event => {
      const url = event.nativeEvent.targetUrl;
      if (sameServer(url, origin)) webView.current?.injectJavaScript('window.location.assign(' + JSON.stringify(url) + ');true;');
      else openExternal(url);
    }}
    onError={() => {
      canGoBack.current = false;
      setLoadFailed(true);
    }}
    startInLoadingState
    renderLoading={() => <View style={styles.webLoading}><ActivityIndicator color={orange} size="large"/></View>}
  />;
}

export function App() {
  return <SafeAreaProvider>
    <StatusBar barStyle="dark-content"/>
    <SafeAreaView style={styles.flex}>
      <CustomerApp/>
    </SafeAreaView>
  </SafeAreaProvider>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#fff' },
  webLoading: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff' },
  connection: { flex: 1, justifyContent: 'center', width: '100%', maxWidth: 480, alignSelf: 'center', padding: 24, gap: 12 },
  heading: { fontSize: 23, fontWeight: '700', color: '#242521' },
  helper: { fontSize: 14, color: '#62635c', lineHeight: 20 },
  button: { minHeight: 51, alignItems: 'center', justifyContent: 'center', backgroundColor: orange, borderRadius: 14, marginTop: 4 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
