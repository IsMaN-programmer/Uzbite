import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { api, friendlyError } from '../lib/api';
import { useApp } from '../context/AppContext';
import { Icon } from '../components/icons/Icon';
import { Wordmark } from '../components/Wordmark';
import { Field, FormError, Modal, useCopy } from '../components/AccountPrimitives';

const languages = [
  { value: 'ru', label: 'Русский' },
  { value: 'uz', label: 'O‘zbekcha' },
  { value: 'en', label: 'English' },
] as const;

export function AuthPage() {
  const { language, theme, setLanguage, refreshUser } = useApp();
  const c = useCopy();
  const navigate = useNavigate();
  const location = useLocation();
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const languageLabel = c('Язык интерфейса', 'Interfeys tili', 'Interface language');
  const passwordLabel = c('Пароль', 'Parol', 'Password');
  const signInLabel = c('Войти', 'Kirish', 'Sign in');
  const registerLabel = c('Создать аккаунт', 'Hisob yaratish', 'Create an account');
  const welcomePhrases = [
    c('Любимое блюдо рядом', 'Sevimli taomingiz yaqin', 'Your favorite dish is nearby'),
    c('Вкусное начинается здесь', 'Mazali lahzalar shu yerdan boshlanadi', 'Good food starts here'),
    c('Откройте новые вкусы', 'Yangi ta’mlarni kashf eting', 'Discover new flavors'),
  ];
  const auth = useMutation({
    mutationFn: () => api.post(register ? '/auth/register' : '/auth/login', register ? { email: email.trim(), password, language, theme } : { email: email.trim(), password }),
    onSuccess: async () => {
      await refreshUser();
      const state = location.state as { from?: string } | null;
      navigate(state?.from?.startsWith('/') ? state.from : '/feed', { replace: true });
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!auth.isPending) auth.mutate();
  }

  function switchMode() {
    setRegister(value => !value);
    auth.reset();
    setPassword('');
    setShowPassword(false);
  }

  return <main className="auth-page">
    <div className="auth-layout">
      <header className="auth-intro">
        <img
          className="auth-intro-photo" src="/images/uzbite/auth-burger-hero.jpg" alt=""
          width={1634} height={963} fetchPriority="high"
        />
        <button
          type="button"
          className="auth-language-button"
          aria-label={languageLabel}
          aria-haspopup="dialog"
          aria-expanded={languageOpen}
          onClick={() => setLanguageOpen(true)}
        >
          <Icon name="globe" size={22} strokeWidth={2}/>
        </button>
        <Wordmark withIcon className="auth-brand"/>
        <p className="sr-only">{welcomePhrases[0]}</p>
        <div className="auth-phrases" aria-hidden="true" key={language}>
          {welcomePhrases.map(phrase => <span key={phrase}>{phrase}</span>)}
        </div>
      </header>

      <section className="auth-account" aria-labelledby="auth-title">
        <h1 id="auth-title">{register ? registerLabel : c('Добро пожаловать!', 'Xush kelibsiz!', 'Welcome!')}</h1>
        {!register && <p className="auth-subtitle">
          {c('Войдите в свой аккаунт, чтобы продолжить', 'Davom etish uchun hisobingizga kiring', 'Sign in to your account to continue')}
        </p>}
        <form onSubmit={submit} className="auth-form">
          <Field label="Email">
            <span className="auth-field">
              <Icon name="mail" size={20} className="auth-field-icon"/>
              <input
                type="email" name="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
                className="auth-input" required maxLength={254} placeholder="user@example.com"
                value={email} onChange={event => setEmail(event.target.value)} disabled={auth.isPending}
              />
            </span>
          </Field>
          <Field label={passwordLabel}>
            <span className="auth-field auth-password">
              <Icon name="lock" size={20} className="auth-field-icon"/>
              <input
                type={showPassword ? 'text' : 'password'} name="password" aria-label={passwordLabel}
                autoComplete={register ? 'new-password' : 'current-password'}
                className="auth-input" required minLength={register ? 8 : 1} maxLength={72}
                value={password} onChange={event => setPassword(event.target.value)} disabled={auth.isPending}
                placeholder={register ? c('Не менее 8 символов', 'Kamida 8 ta belgi', 'At least 8 characters') : '••••••••'}
              />
              <button
                type="button" onClick={() => setShowPassword(value => !value)} aria-pressed={showPassword}
                aria-label={showPassword ? c('Скрыть пароль', 'Parolni yashirish', 'Hide password') : c('Показать пароль', 'Parolni ko‘rsatish', 'Show password')}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={22}/>
              </button>
            </span>
          </Field>
          {register && <p className="auth-password-hint">{c('Никнейм можно выбрать позже в настройках.', 'Taxallusni keyinroq sozlamalarda tanlashingiz mumkin.', 'You can choose a nickname later in settings.')}</p>}
          <FormError message={auth.error ? friendlyError(auth.error) : ''}/>
          <button className="food-primary auth-submit" type="submit" disabled={auth.isPending}>
            {auth.isPending ? c('Подождите…', 'Kuting…', 'Please wait…') : register ? registerLabel : signInLabel}
          </button>
        </form>
        {!register && <div className="auth-social">
          <div className="auth-divider" aria-hidden="true">{c('Или', 'Yoki', 'Or')}</div>
          <button type="button" className="auth-google" disabled>
            <svg width="22" height="22" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.79 7.18l7.73 6c4.5-4.17 7.1-10.33 7.1-17.65Z"/>
              <path fill="#FBBC05" d="M10.53 28.59A14.8 14.8 0 0 1 9.75 24c0-1.59.27-3.13.75-4.59l-7.98-6.19A24 24 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78Z"/>
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.17 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/>
            </svg>
            {c('Продолжить с Google', 'Google orqali davom etish', 'Continue with Google')}
          </button>
        </div>}
        <p className="auth-switch">
          <span>{register ? c('Уже есть аккаунт?', 'Hisobingiz bormi?', 'Already have an account?') : c('Нет аккаунта?', 'Hisobingiz yo‘qmi?', 'No account yet?')}</span>
          <button type="button" disabled={auth.isPending} onClick={switchMode}>{register ? signInLabel : registerLabel}</button>
        </p>
      </section>
    </div>

    {languageOpen && <Modal title={languageLabel} onClose={() => setLanguageOpen(false)} presentation="sheet">
      <div className="auth-language-options" role="group" aria-label={languageLabel}>
        {languages.map(({ value, label }) => <button
          key={value} type="button" lang={value} aria-pressed={language === value}
          onClick={() => { setLanguage(value); setLanguageOpen(false); }}
        >
          {label}{language === value && <Icon name="check" size={20} strokeWidth={2}/>}
        </button>)}
      </div>
    </Modal>}
  </main>;
}

export default AuthPage;
