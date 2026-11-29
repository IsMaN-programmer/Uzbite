import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, KeyboardAvoidingView, Linking, Pressable, ScrollView, StatusBar,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { checkServer, externalLink, sameServer, serverOrigin } from './server';

const defaultOrigin = serverOrigin(process.env.EXPO_PUBLIC_UZBITE_URL || '');
const savedOriginKey = 'uzbite.customer.server';
const orange = '#f8781d';
const connectionError = 'Не удалось подключиться. Проверьте адрес сервера и убедитесь, что UzBite запущен на компьютере, а телефон подключён к той же сети.';

function CustomerApp() {
  const webView = useRef<WebView>(null);
  const history = useRef(false);
  const [origin, setOrigin] = useState<string | null>(null);
  const [address, setAddress] = useState(defaultOrigin ?? '');
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [settings, setSettings] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void (async () => {
      const saved = await AsyncStorage.getItem(savedOriginKey).catch(() => null);
      const initial = serverOrigin(saved ?? '') ?? defaultOrigin;
      if (initial && active) setAddress(initial);
      const available = initial ? await checkServer(initial) : false;
      if (!active) return;
      if (available) setOrigin(initial);
      else if (initial) setError(connectionError);
      setLoading(false);
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (settings && origin) {
        setSettings(false);
        return true;
      }
      if (!origin) return false;
      if (history.current) webView.current?.goBack();
      else {
        setError('');
        setAddress(origin);
        setSettings(true);
      }
      return true;
    });
    return () => subscription.remove();
  }, [origin, settings]);

  async function connect() {
    if (connecting) return;
    const next = serverOrigin(address);
    if (!next) {
      setError('Укажите HTTPS-адрес или локальный адрес компьютера с портом 8080.');
      return;
    }
    setConnecting(true);
    setError('');
    try {
      if (!await checkServer(next)) {
        setError(connectionError);
        return;
      }
      await AsyncStorage.setItem(savedOriginKey, next).catch(() => undefined);
      history.current = false;
      setAddress(next);
      setOrigin(next);
      setSettings(false);
    } finally {
      setConnecting(false);
    }
  }

  const openExternal = useCallback((url: string) => {
    if (externalLink(url)) void Linking.openURL(url).catch(() => undefined);
  }, []);

  if (loading) return <View style={styles.loading}><ActivityIndicator color={orange} size="large"/><Text style={styles.helper}>Подключаем UzBite…</Text></View>;

  if (!origin || settings) return <KeyboardAvoidingView style={styles.flex} behavior="height">
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.connection}>
      <Text accessibilityRole="header" style={styles.brand}>Uz<Text style={styles.accent}>Bite</Text></Text>
      <Text style={styles.heading}>Подключение к UzBite</Text>
      <Text style={styles.helper}>Укажите адрес компьютера, на котором запущен UzBite.</Text>
      <Text style={styles.label}>Адрес сервера</Text>
      <TextInput
        accessibilityLabel="Адрес сервера"
        autoCapitalize="none"
        autoCorrect={false}
        editable={!connecting}
        inputMode="url"
        onChangeText={setAddress}
        onSubmitEditing={() => void connect()}
        placeholder="http://192.168.1.10:8080"
        placeholderTextColor="#8c8c87"
        returnKeyType="go"
        style={styles.input}
        value={address}
      />
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      <Pressable accessibilityRole="button" disabled={connecting} onPress={() => void connect()} style={[styles.button, connecting && styles.dim]}>
        {connecting ? <ActivityIndicator color="white"/> : <Text style={styles.buttonText}>Подключить</Text>}
      </Pressable>
      {origin && <Pressable accessibilityRole="button" onPress={() => { setError(''); setSettings(false); }} style={styles.cancel}><Text style={styles.cancelText}>Назад в UzBite</Text></Pressable>}
    </ScrollView>
  </KeyboardAvoidingView>;

  return <WebView
    ref={webView}
    style={styles.flex}
    source={{ uri: origin }}
    originWhitelist={['http://*', 'https://*']}
    mixedContentMode="never"
    domStorageEnabled
    allowsInlineMediaPlayback
    mediaPlaybackRequiresUserAction={false}
    setSupportMultipleWindows
    onNavigationStateChange={navigation => { history.current = navigation.canGoBack; }}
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
      setOrigin(null);
      setError(connectionError);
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
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14 },
  webLoading: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff' },
  connection: { flexGrow: 1, justifyContent: 'center', width: '100%', maxWidth: 480, alignSelf: 'center', padding: 24, gap: 12 },
  brand: { fontSize: 35, fontWeight: '800', color: '#242521', letterSpacing: -1.6 },
  accent: { color: orange },
  heading: { fontSize: 23, fontWeight: '700', color: '#242521' },
  helper: { fontSize: 14, color: '#62635c', lineHeight: 20 },
  label: { marginTop: 8, fontSize: 13, color: '#242521', fontWeight: '600' },
  input: { minHeight: 52, paddingHorizontal: 13, borderWidth: 1, borderColor: '#e2e2df', borderRadius: 14, color: '#242521', fontSize: 15 },
  error: { color: '#a8341e', lineHeight: 19, fontSize: 13 },
  button: { minHeight: 51, alignItems: 'center', justifyContent: 'center', backgroundColor: orange, borderRadius: 14, marginTop: 4 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  dim: { opacity: 0.65 },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontSize: 14, color: '#62635c', fontWeight: '600' },
});
