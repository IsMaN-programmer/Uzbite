import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '../context/AppContext';
import { api, friendlyError } from '../lib/api';
import { Icon } from '../components/icons/Icon';
import { AddressBook } from '../components/AddressBook';
import { ProfileEditor, type EditableProfile } from '../components/ProfileEditor';
import { ProfileFollowing, ProfileLikes } from '../components/ProfileCollections';
import { OrderHistory } from '../components/OrderHistory';
import { FormError, Modal, secondaryClass, useCopy } from '../components/AccountPrimitives';

interface Profile extends EditableProfile {
  id: string;
  avatarUrl: string | null;
  counts: { likes: number; follows: number; orders: number };
}

const detailSections = ['orders', 'likes', 'follows', 'language', 'appearance'] as const;
type DetailSection = typeof detailSections[number];
type ProfileSection = DetailSection | 'addresses' | 'help';
type MenuEntry = { icon: string; label: string; value?: string | number };

export function ProfilePage() {
  const { user, language, setLanguage, theme, setTheme, refreshUser } = useApp();
  const c = useCopy();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const avatarInput = useRef<HTMLInputElement>(null);
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const previousDetail = useRef<DetailSection>(undefined);
  const menuLinks = useRef<Partial<Record<ProfileSection, HTMLAnchorElement | null>>>({});
  const [editing, setEditing] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const section = new URLSearchParams(location.search).get('section');
  const languages = { ru: 'Русский', uz: 'O‘zbekcha', en: 'English' };
  const light = c('Светлое', 'Yorug‘', 'Light');
  const dark = c('Тёмное', 'Tungi', 'Dark');
  const profile = useQuery({
    queryKey: ['profile'],
    queryFn: async ({ signal }) => (await api.get<{ data: Profile }>('/profile', { signal })).data.data,
    enabled: Boolean(user),
  });
  const entries: Record<ProfileSection | 'support', MenuEntry> = {
    orders: { icon: 'history', label: c('История заказов', 'Buyurtmalar tarixi', 'Order history') },
    addresses: { icon: 'location', label: c('Мои адреса', 'Manzillarim', 'My addresses') },
    likes: { icon: 'heart', label: c('Понравившиеся', 'Yoqtirilganlar', 'Liked'), value: profile.data?.counts.likes },
    follows: { icon: 'restaurant', label: c('Подписки', 'Obunalar', 'Following'), value: profile.data?.counts.follows },
    language: { icon: 'globe', label: c('Язык', 'Til', 'Language'), value: languages[language] },
    appearance: { icon: theme === 'dark' ? 'moon' : 'sun', label: c('Оформление', 'Ko‘rinish', 'Appearance'), value: theme === 'dark' ? dark : light },
    support: { icon: 'telegram', label: c('Поддержка в Telegram', 'Telegram orqali yordam', 'Support on Telegram') },
    help: { icon: 'shield', label: c('FAQ и документы', 'FAQ va hujjatlar', 'FAQ & documents') },
  };
  const groups = [
    { id: 'delivery', title: c('Заказы и доставка', 'Buyurtma va yetkazish', 'Orders & delivery'), items: ['orders', 'addresses'] },
    { id: 'favorites', title: c('Избранное', 'Saralanganlar', 'Favorites'), items: ['likes', 'follows'] },
    { id: 'settings', title: c('Настройки', 'Sozlamalar', 'Settings'), items: ['language', 'appearance'] },
    { id: 'help', title: c('Помощь', 'Yordam', 'Help'), items: ['support', 'help'] },
  ] as const;
  const detail = detailSections.find(value => value === section);

  useEffect(() => {
    if (detail) {
      window.scrollTo(0, 0);
      detailTitle.current?.focus({ preventScroll: true });
    } else if (previousDetail.current) {
      menuLinks.current[previousDetail.current]?.focus();
    }
    previousDetail.current = detail;
  }, [detail]);

  const avatar = useMutation({
    mutationFn: (file: File) => {
      const data = new FormData();
      data.append('file', file);
      return api.post('/uploads/avatar', data);
    },
    onSuccess: async () => {
      await refreshUser();
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
    },
  });
  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSuccess: async () => {
      queryClient.clear();
      await refreshUser();
      navigate('/auth', { replace: true });
    },
  });

  function backToProfile() {
    if (location.state?.fromProfileMenu === true) navigate(-1);
    else navigate('/profile', { replace: true });
  }

  if (!user) return <div className="mx-auto max-w-lg px-6 py-20 text-center">
    <h1 className="text-3xl font-semibold">{c('Ваш профиль', 'Profilingiz', 'Your profile')}</h1>
    <p className="my-5 text-sm text-[var(--muted)]">{c('Войдите, чтобы сохранять любимое и управлять заказами.', 'Sevimlilarni saqlash va buyurtmalarni boshqarish uchun kiring.', 'Sign in to save your favorites and manage your orders.')}</p>
    <Link className="food-primary" to="/auth" state={{ from: '/profile' }}>{c('Войти', 'Kirish', 'Sign in')}</Link>
  </div>;

  if (detail) return <section className="profile-page profile-detail" aria-labelledby="profile-detail-title">
    <header className="profile-detail-header">
      <button type="button" className="food-primary profile-back" onClick={backToProfile} aria-label={c('Вернуться в профиль', 'Profilga qaytish', 'Back to profile')}><Icon name="back" size={26} strokeWidth={2}/></button>
      <h1 id="profile-detail-title" ref={detailTitle} tabIndex={-1}>{entries[detail].label}</h1>
    </header>
    <div className="profile-detail-content">
      {detail === 'likes' && <ProfileLikes/>}
      {detail === 'follows' && <ProfileFollowing/>}
      {detail === 'orders' && <OrderHistory/>}
      {detail === 'language' && <div className="profile-options" role="group" aria-labelledby="profile-detail-title">
        {(['ru', 'uz', 'en'] as const).map(value => <button key={value} type="button" aria-pressed={language === value} onClick={() => setLanguage(value)}>
          <span>{languages[value]}</span>{language === value && <Icon name="check" size={24} strokeWidth={2}/>}
        </button>)}
      </div>}
      {detail === 'appearance' && <div className="profile-options" role="group" aria-labelledby="profile-detail-title">
        {([{ value: 'light', label: light, icon: 'sun' }, { value: 'dark', label: dark, icon: 'moon' }] as const).map(option => <button key={option.value} type="button" aria-pressed={theme === option.value} onClick={() => setTheme(option.value)}>
          <Icon name={option.icon} size={24} strokeWidth={2}/><span>{option.label}</span>{theme === option.value && <Icon name="check" size={24} strokeWidth={2}/>}
        </button>)}
      </div>}
    </div>
  </section>;

  const fromMenu = { fromProfileMenu: true };
  const person = profile.data ?? user;
  const username = person.username;
  const hasLegacyUsername = !person.usernameChangedAt && /^user_[a-f0-9]{20}$/.test(username);
  const visibleUsername = hasLegacyUsername ? `${username.slice(0, 9)}…${username.slice(-4)}` : username;
  const editLabel = c('Изменить профиль', 'Profilni tahrirlash', 'Edit profile');
  return <div className="profile-page profile-overview">
    <header className="profile-page-header"><h1>{c('Профиль', 'Profil', 'Profile')}</h1></header>
    <section className="profile-identity" aria-labelledby="profile-username">
      <div className="profile-identity-main">
        <button type="button" className="profile-avatar" disabled={avatar.isPending} onClick={() => avatarInput.current?.click()} aria-label={c('Изменить фото', 'Rasmni o‘zgartirish', 'Change profile photo')}>
          {person.avatarUrl ? <img src={person.avatarUrl} alt="" width="88" height="88"/> : username.slice(0, 1).toUpperCase()}
          <span className="profile-avatar-camera"><Icon name="camera" size={16} strokeWidth={2}/></span>
        </button>
        <input ref={avatarInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={event => {
          const file = event.target.files?.[0];
          if (file) avatar.mutate(file);
          event.target.value = '';
        }}/>
        <div className="profile-identity-copy">
          <h2 id="profile-username" title={username} aria-label={hasLegacyUsername ? username : undefined}>{visibleUsername}</h2>
          {person.bio && <p className="profile-bio">{person.bio}</p>}
        </div>
        <button type="button" className="food-primary profile-edit" disabled={!profile.data} onClick={() => setEditing(true)} aria-label={editLabel} title={editLabel}>
          <Icon name="edit" size={17} strokeWidth={2}/><span>{c('Изменить', 'Tahrirlash', 'Edit')}</span>
        </button>
      </div>
      {avatar.isPending && <p role="status" className="profile-upload-status">{c('Загружаем фото…', 'Rasm yuklanmoqda…', 'Uploading photo…')}</p>}
      {avatar.error && <div className="mt-3"><FormError message={friendlyError(avatar.error)}/></div>}
    </section>
    {profile.isError && <div className="profile-load-error">
      <FormError message={friendlyError(profile.error)}/>
      <button type="button" className="food-primary" disabled={profile.isFetching} onClick={() => void profile.refetch()}>
        {c('Повторить', 'Qayta urinish', 'Retry')}
      </button>
    </div>}
    <nav className="profile-menu" aria-label={c('Разделы профиля', 'Profil bo‘limlari', 'Profile sections')}>
      {groups.map(group => <section key={group.id} className="profile-menu-group" aria-labelledby={`profile-group-${group.id}`}>
        <h2 id={`profile-group-${group.id}`}>{group.title}</h2>
        <ul className="profile-menu-list">
          {group.items.map(id => {
            const entry = entries[id];
            const content = <>
              <span className="profile-menu-icon"><Icon name={entry.icon} size={26} strokeWidth={2}/></span>
              <span className="profile-menu-label">{entry.label}</span>
              {entry.value !== undefined && <span className="profile-menu-value">{entry.value}</span>}
              <Icon name={id === 'support' ? 'arrow' : 'chevron'} size={16} className={id === 'support' ? 'profile-menu-chevron profile-menu-external' : 'profile-menu-chevron'}/>
            </>;
            return <li key={id}>
              {id === 'support' ?
                <a className="profile-menu-row" href="https://t.me/skillworkdiscussion" target="_blank" rel="noopener noreferrer">{content}</a> :
                <Link
                  className="profile-menu-row"
                  to={`/profile?section=${id}`}
                  state={fromMenu}
                  ref={link => { menuLinks.current[id] = link; }}
                >{content}</Link>}
            </li>;
          })}
        </ul>
      </section>)}
    </nav>
    <button type="button" className="food-primary profile-sign-out" onClick={() => setLogoutOpen(true)}>
      <Icon name="logout" size={24} strokeWidth={2}/>{c('Выйти из аккаунта', 'Hisobdan chiqish', 'Sign out')}
    </button>
    {editing && profile.data && <ProfileEditor profile={profile.data} onClose={() => setEditing(false)}/>}
    {section === 'addresses' && <AddressBook onClose={backToProfile}/>}
    {section === 'help' && <FaqDialog onClose={backToProfile}/>}
    {logoutOpen && <Modal title={c('Выйти из аккаунта?', 'Hisobdan chiqasizmi?', 'Sign out?')} onClose={() => setLogoutOpen(false)}>
      <p className="mb-6 text-sm text-[var(--muted)]">{c('Вы сможете войти снова с тем же email и паролем.', 'Shu email va parol bilan qayta kirishingiz mumkin.', 'You can sign back in with your email and password.')}</p>
      <FormError message={logout.error ? friendlyError(logout.error) : ''}/>
      <div className="mt-5 flex gap-3">
        <button type="button" className="food-primary flex-1" disabled={logout.isPending} onClick={() => logout.mutate()}>{c('Выйти', 'Chiqish', 'Sign out')}</button>
        <button type="button" className={secondaryClass} onClick={() => setLogoutOpen(false)}>{c('Остаться', 'Qolish', 'Stay here')}</button>
      </div>
    </Modal>}
  </div>;
}

function FaqDialog({ onClose }: { onClose: () => void }) {
  const c = useCopy();
  const sections = [
    { title: c('Как оформить заказ?', 'Qanday buyurtma beraman?', 'How do I place an order?'), text: c('Добавьте блюда одного ресторана в корзину, выберите сохранённый адрес или отметьте точку на карте, укажите контакты и подтвердите заказ.', 'Bitta restoran taomlarini savatga qo‘shing, saqlangan manzilni yoki xaritadagi nuqtani tanlang, kontaktlarni kiriting va buyurtmani tasdiqlang.', 'Add dishes from one restaurant, choose a saved address or a map location, enter your contact details and confirm your order.') },
    { title: c('Как меняется статус заказа?', 'Buyurtma holati qanday o‘zgaradi?', 'How does my order status change?'), text: c('Заказ сначала ожидает принятия. В демо-режиме заказ с оплатой наличными автоматически проходит этапы до доставки. После доставки можно оставить отзыв.', 'Buyurtma dastlab qabul qilinishini kutadi. Demo rejimida naqd to‘lovli buyurtma avtomatik ravishda yetkazishgacha bo‘lgan bosqichlardan o‘tadi. Yetkazilgach fikr qoldirish mumkin.', 'An order starts by awaiting acceptance. In demo mode, cash orders advance automatically through delivery. You can leave a review after delivery.') },
    { title: c('Кто может оставить отзыв?', 'Kim fikr qoldirishi mumkin?', 'Who can leave a review?'), text: c('Подтверждённый отзыв доступен владельцу доставленного заказа — один отзыв на заказ. Обычные комментарии не влияют на рейтинг.', 'Tasdiqlangan fikrni yetkazilgan buyurtma egasi qoldirishi mumkin — har buyurtmaga bitta. Oddiy izohlar reytingga ta’sir qilmaydi.', 'The owner of a delivered order can leave one verified review per order. Regular comments do not affect ratings.') },
    { title: c('Правила UzBite', 'UzBite qoidalari', 'UzBite rules'), text: c('Используйте свой аккаунт, указывайте верные контакты и адрес. Общайтесь уважительно, не публикуйте чужие личные данные. В одной корзине — блюда одного ресторана; одновременно доступен один активный заказ.', 'O‘z hisobingizdan foydalaning, to‘g‘ri kontakt va manzil kiriting. Hurmat bilan muloqot qiling, boshqalarning shaxsiy ma’lumotlarini joylamang. Bir savatda bitta restoran taomlari va bir vaqtda bitta faol buyurtma bo‘lishi mumkin.', 'Use your own account and accurate contact and address information. Be respectful and do not publish other people’s personal data. A bag contains dishes from one restaurant, and only one order can be active at a time.') },
    { title: c('Пользовательское соглашение — проект', 'Foydalanuvchi kelishuvi — loyiha', 'User agreement — draft'), text: c('Текущая версия предназначена для тестирования пользовательского сценария. Каталог содержит тестовые данные. Само сохранение заказа ещё не означает принятие рестораном или обещание доставки. Перед публичным запуском соглашение требует юридической проверки и утверждения.', 'Joriy versiya foydalanuvchi jarayonlarini sinash uchun. Katalogda test ma’lumotlari mavjud. Buyurtma saqlanishi restoran uni qabul qilganini yoki yetkazish kafolatini anglatmaydi. Ommaviy ishga tushirishdan oldin kelishuv huquqiy tekshiruv va tasdiqdan o‘tishi kerak.', 'This version is intended for testing customer workflows. The catalog contains test data. Saving an order does not mean a restaurant has accepted it or promised delivery. The agreement requires legal review and approval before public launch.') },
    { title: c('Конфиденциальность — проект', 'Maxfiylik — loyiha', 'Privacy policy — draft'), text: c('Приложение сохраняет данные аккаунта, адреса, заказы и социальные действия. Адреса и контакты доступны через защищённые API владельца. Чеки предназначены для приватного объектного хранилища. Итоговые сроки хранения, права пользователей и сведения об операторе должны быть утверждены до публичного запуска.', 'Ilova hisob, manzil, buyurtma va ijtimoiy harakatlarni saqlaydi. Manzil va kontaktlar egasining himoyalangan API’lari orqali ochiladi. Cheklar shaxsiy obyekt xotirasi uchun mo‘ljallangan. Saqlash muddatlari, foydalanuvchi huquqlari va operator ma’lumotlari ommaviy ishga tushirishgacha tasdiqlanishi kerak.', 'The app stores account data, addresses, orders and social activity. Addresses and contact details are accessed through owner-protected APIs. Receipts use private object storage. Retention periods, user rights and operator information must be approved before public launch.') },
  ];
  return <Modal title={c('FAQ и документы', 'FAQ va hujjatlar', 'FAQ & documents')} onClose={onClose}><div className="space-y-3">{sections.map((section) => <details key={section.title} className="rounded-2xl border border-[var(--border)] p-4"><summary className="cursor-pointer text-sm font-semibold">{section.title}</summary><p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">{section.text}</p></details>)}<p className="pt-2 text-[11px] leading-relaxed text-[var(--muted)]">{c('Юридические документы представлены как проекты и не утверждены для production.', 'Huquqiy hujjatlar loyiha holatida va production uchun tasdiqlanmagan.', 'Legal documents are drafts and have not been approved for production use.')}</p></div></Modal>;
}

export default ProfilePage;


