export const isAndroidWebView = navigator.userAgent.includes('UzBiteAndroid/');

export function androidBridge() {
  if (!isAndroidWebView) return undefined;
  const bridge = (window as Window & { ReactNativeWebView?: { postMessage: (message: string) => void } }).ReactNativeWebView;
  return bridge;
}
