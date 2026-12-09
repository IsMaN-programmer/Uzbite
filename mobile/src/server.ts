import { URL } from 'react-native-url-polyfill';

function isLocalHost(host: string) {
  if (host === 'localhost' || host === '[::1]') return true;
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
  const [first, second] = host.split('.').map(Number);
  return first === 10 || first === 127
    || (first === 192 && second === 168)
    || (first === 172 && second >= 16 && second <= 31);
}

export function serverOrigin(address: string) {
  const value = address.trim();
  if (!value || /\s/.test(value)) return null;
  try {
    const hasProtocol = /^[a-z]+:\/\//i.test(value);
    const candidate = new URL(hasProtocol ? value : 'https://' + value);
    if (candidate.username || candidate.password || candidate.pathname !== '/' || candidate.search || candidate.hash) return null;

    if (!hasProtocol && isLocalHost(candidate.hostname)) {
      return new URL('http://' + value).origin;
    }
    if (candidate.protocol === 'https:' || (candidate.protocol === 'http:' && isLocalHost(candidate.hostname))) return candidate.origin;
  } catch {
    return null;
  }
  return null;
}

export function sameServer(url: string, origin: string) {
  try { return new URL(url).origin === origin; } catch { return false; }
}

export function externalLink(url: string) {
  try { return ['https:', 'mailto:', 'tel:'].includes(new URL(url).protocol); } catch { return false; }
}
