import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, friendlyError } from '../lib/api';
import { useApp } from '../context/AppContext';
import { Field, FormError, inputClass, Modal, useCopy } from './AccountPrimitives';

export interface EditableProfile {
  name: string;
  email: string | null;
  username: string;
  nickname?: string;
  bio: string;
  phone?: string | null;
  usernameChangedAt?: string | null;
}

export function ProfileEditor({ profile, onClose }: { profile: EditableProfile; onClose: () => void }) {
  const c = useCopy();
  const { refreshUser } = useApp();
  const queryClient = useQueryClient();
  const nicknameHintId = useId();
  const passwordHintId = useId();
  const newPasswordHintId = useId();
  const [nickname, setNickname] = useState(profile.nickname || profile.username);
  const [bio, setBio] = useState(profile.bio || '');
  const [email, setEmail] = useState(profile.email || '');
  const [phone, setPhone] = useState(profile.phone || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const nicknameLocked = Boolean(profile.usernameChangedAt && Date.now() - new Date(profile.usernameChangedAt).getTime() < 30 * 86400000);
  const emailValue = email.trim();
  const needsCurrentPassword = Boolean(newPassword || (emailValue && emailValue.toLowerCase() !== profile.email?.toLowerCase()));
  const save = useMutation({
    mutationFn: () => api.patch('/profile', {
      nickname,
      bio,
      ...(emailValue ? { email: emailValue } : {}),
      phone: phone.trim() || null,
      ...(currentPassword ? { currentPassword } : {}),
      ...(newPassword ? { newPassword } : {}),
    }),
    onSuccess: async () => {
      await refreshUser();
      await queryClient.invalidateQueries({ queryKey: ['profile'] });
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return <Modal title={c('Редактировать профиль', 'Profilni tahrirlash', 'Edit profile')} onClose={onClose} fullScreenOnMobile>
    <form onSubmit={submit} className="profile-editor">
      <fieldset className="profile-editor-group">
        <legend>{c('Публичный профиль', 'Ochiq profil', 'Public profile')}</legend>
        <div>
          <Field label={c('Никнейм', 'Taxallus', 'Username')}>
            <input className={inputClass} autoComplete="username" autoCapitalize="none" spellCheck={false}
              required minLength={3} maxLength={30} pattern="[a-zA-Z0-9_]+" disabled={nicknameLocked}
              value={nickname} aria-describedby={nicknameHintId} onChange={event => setNickname(event.target.value)}/>
          </Field>
          <p className="profile-field-hint" id={nicknameHintId}>
            {nicknameLocked
              ? c('Никнейм уже изменён. Следующее изменение доступно через 30 дней после предыдущего.', 'Taxallus o‘zgartirilgan. Keyingi o‘zgarish avvalgisidan 30 kun o‘tgach mumkin.', 'Your username was changed recently. You can change it again 30 days after the last change.')
              : c('Никнейм можно менять один раз в 30 дней.', 'Taxallusni har 30 kunda bir marta o‘zgartirish mumkin.', 'You can change your username once every 30 days.')}
          </p>
        </div>
        <Field label={c('О себе', 'O‘zim haqimda', 'About you')}>
          <textarea className={inputClass + ' min-h-20 resize-y'} maxLength={300} value={bio} onChange={event => setBio(event.target.value)}/>
        </Field>
      </fieldset>
      <fieldset className="profile-editor-group">
        <legend>{c('Контакты', 'Aloqa ma’lumotlari', 'Contact details')}</legend>
        <div className="profile-editor-contacts">
          <Field label="Email">
            <input className={inputClass} type="email" autoComplete="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)}/>
          </Field>
          <Field label={c('Телефон', 'Telefon', 'Phone')}>
            <input className={inputClass} type="tel" autoComplete="tel" pattern="\+?[0-9 \(\)\-]{7,22}" value={phone} onChange={event => setPhone(event.target.value)}/>
          </Field>
        </div>
      </fieldset>
      <fieldset className="profile-editor-group">
        <legend>{c('Пароль', 'Parol', 'Password')}</legend>
        <div>
          <Field label={c('Текущий пароль', 'Joriy parol', 'Current password')}>
            <input className={inputClass} type="password" autoComplete="current-password" required={needsCurrentPassword}
              maxLength={72} value={currentPassword} aria-describedby={passwordHintId} onChange={event => setCurrentPassword(event.target.value)}/>
          </Field>
          <p className="profile-field-hint" id={passwordHintId}>{c('Нужен для изменения email или пароля.', 'Email yoki parolni o‘zgartirish uchun kerak.', 'Required to change your email or password.')}</p>
        </div>
        <div>
          <Field label={c('Новый пароль', 'Yangi parol', 'New password')}>
            <input className={inputClass} type="password" autoComplete="new-password" minLength={8} maxLength={72}
              value={newPassword} aria-describedby={newPasswordHintId} onChange={event => setNewPassword(event.target.value)}/>
          </Field>
          <p className="profile-field-hint" id={newPasswordHintId}>{c('Оставьте пустым, чтобы сохранить текущий пароль.', 'Joriy parolni saqlash uchun bo‘sh qoldiring.', 'Leave blank to keep your current password.')}</p>
        </div>
      </fieldset>
      <FormError message={save.error ? friendlyError(save.error) : ''}/>
      <button type="submit" className="food-primary w-full" disabled={save.isPending}>
        {save.isPending ? c('Сохраняем…', 'Saqlanmoqda…', 'Saving…') : c('Сохранить изменения', 'O‘zgarishlarni saqlash', 'Save changes')}
      </button>
    </form>
  </Modal>;
}

