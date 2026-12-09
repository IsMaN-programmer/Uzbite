import type { CurrentUser } from '@uzbite/shared';
import { newId, timestamp, type LocalState } from './state';
import { field, phonePattern, requireValue } from './validation';

type Input = Record<string, unknown>;

async function passwordHash(password: string, salt: string) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', bytes.encode(password), 'PBKDF2', false, ['deriveBits']);
  const digest = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: bytes.encode(salt), iterations: 210000, hash: 'SHA-256' }, key, 256);
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
}

async function verifyPassword(state: LocalState, value: unknown) {
  return Boolean(state.credential && typeof value === 'string' && value.length <= 72
    && state.credential.hash === await passwordHash(value, state.credential.salt));
}

async function setPassword(state: LocalState, value: unknown) {
  requireValue(typeof value === 'string' && value.length >= 8 && value.length <= 72);
  const salt = newId();
  state.credential = { salt, hash: await passwordHash(value, salt) };
}

function emailAddress(value: unknown) {
  const email = field(value, 254, 3).toLowerCase();
  requireValue(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  return email;
}

function settings(input: Input, current: CurrentUser['settings']): CurrentUser['settings'] {
  const { language, theme } = input;
  return {
    language: language === 'ru' || language === 'uz' || language === 'en' ? language : current.language,
    theme: theme === 'light' || theme === 'dark' ? theme : current.theme,
  };
}

export async function signIn(state: LocalState, kind: 'register' | 'login', input: Input) {
  if (kind === 'register') {
    requireValue(!state.credential, 'CONFLICT', 409, 'На этом устройстве уже создан аккаунт. Войдите с его почтой и паролем.');
    const email = emailAddress(input.email);
    await setPassword(state, input.password);
    state.user.email = email;
    state.user.settings = settings(input, state.user.settings);
  } else {
    requireValue(emailAddress(input.email) === state.user.email && await verifyPassword(state, input.password), 'INVALID_CREDENTIALS', 401);
  }
  state.signedIn = true;
  return state.user;
}

export async function updateProfile(state: LocalState, input: Input) {
  const user = state.user;
  const email = input.email === undefined ? user.email : emailAddress(input.email);
  const username = input.nickname === undefined ? user.username : field(input.nickname, 30, 3).toLowerCase();
  requireValue(/^[a-z0-9_]+$/.test(username));
  if (username !== user.username) {
    requireValue(!user.usernameChangedAt || Date.now() - Date.parse(user.usernameChangedAt) >= 30 * 86400000, 'USERNAME_COOLDOWN', 409);
    user.usernameChangedAt = timestamp();
  }
  if (email !== user.email || input.newPassword !== undefined) {
    if (state.credential) {
      requireValue(input.currentPassword, 'PASSWORD_REQUIRED');
      requireValue(await verifyPassword(state, input.currentPassword), 'INVALID_CREDENTIALS', 401);
    }
    if (input.newPassword !== undefined) await setPassword(state, input.newPassword);
  }
  const phone = input.phone === undefined ? user.phone : input.phone === null ? null : field(input.phone, 25).replace(/[\s()-]/g, '');
  requireValue(!phone || phonePattern.test(phone));
  Object.assign(user, {
    username, name: username, email, phone, bio: input.bio === undefined ? user.bio : field(input.bio, 300),
    settings: settings(input, user.settings),
  });
  for (const comment of state.comments) Object.assign(comment.user, { name: user.name, username });
  for (const review of state.reviews) review.user.name = user.name;
  return { ...user, nickname: username };
}

export async function updateAvatar(state: LocalState, body: unknown) {
  const image = body instanceof FormData ? body.get('file') : null;
  requireValue(image instanceof File && image.size > 0, 'FILE_REQUIRED');
  requireValue(image.size <= 5 * 1024 * 1024, 'FILE_TOO_LARGE');
  requireValue(['image/jpeg', 'image/png', 'image/webp'].includes(image.type), 'FILE_TYPE');
  const source = URL.createObjectURL(image);
  try {
    const bitmap = new Image();
    bitmap.src = source;
    await bitmap.decode();
    const ratio = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext('2d');
    requireValue(context, 'UPLOAD_INVALID');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    state.user.avatarUrl = canvas.toDataURL('image/webp', 0.82);
    for (const comment of state.comments) comment.user.avatarUrl = state.user.avatarUrl;
    return { avatarUrl: state.user.avatarUrl };
  } catch {
    requireValue(false, 'UPLOAD_INVALID');
  } finally {
    URL.revokeObjectURL(source);
  }
}
