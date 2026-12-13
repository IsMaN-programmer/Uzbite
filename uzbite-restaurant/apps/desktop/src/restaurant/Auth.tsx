import { useState } from 'react';
import type { BusinessLoginResponse } from '@uzbite/shared';
import { businessRequest, saveStoredAuth, type StoredAuth } from '../lib/api';
import { Icon, RestaurantBrand } from './Icon';
import { Button, Field, IconButton, Notice, useOperation } from './ui';

type Mode = 'login' | 'owner' | 'team';

export function RestaurantAuth({ onSignedIn }: { onSignedIn: (auth: StoredAuth) => void }) {
  const [mode, setMode] = useState<Mode>('login');
  return <main className="rs-auth">
    <div className="rs-auth-panel">
      <div className="rs-auth-brand"><RestaurantBrand caption="Для ресторанов"/></div>
      <section className="rs-auth-card" aria-label="Вход и регистрация">
        <AuthForm key={mode} mode={mode} onSignedIn={onSignedIn}/>
        {mode === 'login' ? <p className="rs-auth-links">
          Ещё нет аккаунта? <button type="button" className="rs-text-button" onClick={() => setMode('owner')}>Создать аккаунт</button>
        </p> : <div className="rs-auth-links">
          <button type="button" className="rs-text-button" onClick={() => setMode('login')}>Вернуться ко входу</button>
          <button type="button" className="rs-text-button" onClick={() => setMode(mode === 'team' ? 'owner' : 'team')}>
            {mode === 'team' ? 'Создать аккаунт ресторана' : 'У меня есть приглашение'}
          </button>
        </div>}
      </section>
    </div>
    <figure className="rs-auth-visual" aria-hidden="true">
      <img className="rs-auth-background" src={import.meta.env.BASE_URL + 'brand/login-background.png'} alt="" fetchPriority="high"/>
      <RestaurantBrand showCaption={false}/>
    </figure>
  </main>;
}

function AuthForm({ mode, onSignedIn }: { mode: Mode; onSignedIn: (auth: StoredAuth) => void }) {
  const op = useOperation();
  const [visible, setVisible] = useState(false);
  const signingIn = mode === 'login';
  return <form className="rs-form" onSubmit={event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    void op.run(async () => {
      const data = await businessRequest<BusinessLoginResponse>('POST', '/restaurant/auth/' + (signingIn ? 'login' : 'register'), fields);
      const auth = { ...data, selectedRestaurantId: data.user.restaurantId };
      await saveStoredAuth(auth);
      return auth;
    }, onSignedIn);
  }}>
    <h1 className="rs-auth-heading">{signingIn ? 'Кабинет ресторана' : mode === 'team' ? 'Присоединиться к команде' : 'Создать аккаунт'}</h1>
    <div className="rs-auth-fields">
      {!signingIn && <Field label="Ваше имя"><input required minLength={2} maxLength={80} name="name" autoComplete="name" placeholder="Имя и фамилия"/></Field>}
      {mode === 'owner' && <Field label="Название ресторана"><input required minLength={2} maxLength={100} name="restaurantName" autoComplete="organization" placeholder="Название ресторана"/></Field>}
      {mode === 'team' && <Field label="Код приглашения"><input required name="inviteCode" minLength={12} maxLength={32} autoComplete="off" placeholder="Код из кабинета владельца"/></Field>}
      <Field label="Электронная почта">
        <span className="rs-auth-input"><Icon name="mail" size={21}/><input required type="email" name="email" maxLength={254}
          autoComplete="username" placeholder="restaurant@example.com"/></span>
      </Field>
      <Field label="Пароль" detail={signingIn ? undefined : 'Минимум 8 символов'}>
        <span className="rs-auth-input rs-auth-password"><Icon name="lock" size={21}/><input required type={visible ? 'text' : 'password'} name="password" minLength={signingIn ? 1 : 8} maxLength={72}
          autoComplete={signingIn ? 'current-password' : 'new-password'} placeholder="Введите пароль"/>
          <IconButton icon={visible ? 'hide' : 'eye'} label={visible ? 'Скрыть пароль' : 'Показать пароль'} aria-pressed={visible} onClick={() => setVisible(!visible)}/></span>
      </Field>
    </div>
    <Notice error={op.error}/>
    <Button type="submit" className="rs-auth-submit" disabled={op.busy}>
      {op.busy ? (signingIn ? 'Входим…' : 'Готовим кабинет…') : signingIn ? 'Войти' : mode === 'owner' ? 'Создать аккаунт' : 'Присоединиться'}
    </Button>
  </form>;
}
