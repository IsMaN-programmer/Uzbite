import {useEffect,useState,type FormEvent,type ReactNode} from 'react';
import {Link,NavLink,Navigate,Outlet,Route,Routes,useLocation,useNavigate} from 'react-router-dom';


import {useApp} from './context/AppContext';

import {Icon} from './components/icons/Icon';
import {Wordmark} from './components/Wordmark';
import {ErrorState} from './components/UI';
import {NotificationPanel} from './components/NotificationPanel';
import FeedPage from './pages/FeedPage';
import SearchPage from './pages/SearchPage';
import RestaurantPage from './pages/RestaurantPage';
import AuthPage from './pages/AuthPage';
import ProfilePage from './pages/ProfilePage';
import OrdersPage from './pages/OrdersPage';
function Splash(){return <main className="flex min-h-dvh flex-col items-center justify-center bg-[var(--bg)]"><Wordmark/><p className="mt-5 text-xs tracking-widest text-[var(--muted)]">WATCH. CRAVE. TASTE.</p><div className="mt-8 h-1 w-24 overflow-hidden rounded-full bg-[var(--border)]"><div className="h-full w-1/2 animate-pulse rounded-full bg-brand"/></div></main>;}
function AuthUnavailable(){const{authError,refreshUser}=useApp();return <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-8 p-6"><ErrorState message={authError} retry={()=>void refreshUser()}/></main>;}
function Protected({children}:{children:ReactNode}){const{user,authLoading,authError}=useApp();const location=useLocation();if(authLoading)return <Splash/>;if(authError&&!user)return <AuthUnavailable/>;return user?<>{children}</>:<Navigate to="/auth" replace state={{from:location.pathname+location.search}}/>;}
function Shell(){
 const{t,user,cart,theme,setTheme}=useApp();const navigate=useNavigate();const location=useLocation();const[query,setQuery]=useState('');const[notifications,setNotifications]=useState(false);const[online,setOnline]=useState(navigator.onLine);
 const isFeed=location.pathname==='/feed';
 const isRestaurant=location.pathname.startsWith('/restaurants/');
 const isProfile=location.pathname==='/profile';
 const count=cart.reduce((n,i)=>n+i.quantity,0);
 const nav = [
  ['/feed', 'home', 'home'],
  ['/search', 'search', 'search'],
  ['/orders', 'orders', 'orders'],
  ['/profile', 'user', 'profile'],
 ] as const;
 useEffect(()=>{const on=()=>setOnline(true),off=()=>setOnline(false);window.addEventListener('online',on);window.addEventListener('offline',off);return()=>{window.removeEventListener('online',on);window.removeEventListener('offline',off);};},[]);
 useEffect(()=>{window.scrollTo(0,0);},[location.pathname]);
 useEffect(()=>{if(location.pathname==='/search')setQuery(new URLSearchParams(location.search).get('q')??'');},[location.pathname,location.search]);
 function search(e:FormEvent){e.preventDefault();navigate(`/search${query?'?q='+encodeURIComponent(query):''}`);}
 return <div className={`app-shell min-h-dvh ${isFeed?'mobile-feed-shell':''}`}><header className="hidden md:block sticky top-0 z-40 h-[84px] border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xl"><div className="mx-auto flex h-full max-w-[1600px] items-center gap-6 px-5 md:px-8 lg:px-10"><Link to="/feed" aria-label="UzBite" className="shrink-0 md:w-[202px]"><Wordmark/></Link><div className="hidden xl:block"><p className="mb-1 text-[9px] font-bold uppercase tracking-widest text-[var(--muted)]">{t('location')}</p><Link to="/profile?section=addresses" className="flex items-center gap-1.5 text-xs font-bold"><Icon name="location" size={16} className="text-brand"/>Tashkent, Uzbekistan<Icon name="down" size={13} className="ml-2 text-[var(--muted)]"/></Link></div><form onSubmit={search} className="mx-auto hidden h-11 max-w-[350px] flex-1 items-center gap-3 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 lg:flex"><Icon name="search" size={17} className="text-[var(--muted)]"/><input value={query} onChange={e=>setQuery(e.target.value)} aria-label={t('search')} placeholder={t('searchPlaceholder')} className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"/></form><div className="ml-auto flex items-center gap-2.5"><button className="icon-button hidden sm:flex" onClick={()=>setTheme(theme==='light'?'dark':'light')} aria-label={t(theme==='light'?'darkTheme':'lightTheme')}><Icon name={theme==='light'?'moon':'sun'} size={18}/></button>{!isProfile&&<button className="icon-button" onClick={()=>setNotifications(true)} aria-label={t('notifications')}><Icon name="notifications" size={19}/></button>}<Link to="/orders" className="relative flex h-11 items-center gap-2 rounded-full bg-[var(--soft)] px-4 text-brand" aria-label={t('basket')}><Icon name="basket" size={19}/><span className="hidden text-xs font-bold sm:block">{t('basket')}</span>{count>0&&<span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white">{count}</span>}</Link><Link to="/profile" aria-label={t('profile')} className="ml-1 hidden h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)] text-sm font-extrabold text-[var(--text)] md:flex">{user?.avatarUrl?<img src={user.avatarUrl} alt="" className="h-full w-full object-cover"/>:user?.name.slice(0,1).toUpperCase()}</Link></div></div></header>
 <div className="shell-content mx-auto flex max-w-[1600px] px-4 md:gap-8 md:px-8 lg:gap-12 lg:px-10">
  <aside className="sticky top-[84px] hidden h-[calc(100dvh-84px)] w-[202px] shrink-0 flex-col pt-9 md:flex">
   <p className="mb-4 px-4 text-[9px] font-bold uppercase tracking-[.2em] text-[var(--muted)]">{languageLabel(t('menu'))}</p>
   <nav className="space-y-2">{nav.map(([url, icon, key]) => <NavLink key={url} to={url}
    className={({isActive})=>`flex min-h-13 items-center gap-3 rounded-2xl px-4 text-sm font-bold transition ${(isActive || (isRestaurant && url === '/search')) ? 'bg-[var(--soft)] text-brand' : 'text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]'}`}>
    <Icon name={icon} size={21}/>{t(key)}{key === 'orders' && count > 0 && <span className="ml-auto text-xs">{count}</span>}
   </NavLink>)}</nav>
   <div className="mt-auto pb-8"><Link to="/profile?section=help" className="mt-5 flex items-center gap-2 px-4 text-xs text-[var(--muted)]"><Icon name="help" size={17}/>UzBite {t('profile')}</Link><p className="mt-4 px-4 text-[9px] text-[var(--muted)]">CUSTOMER EDITION · v0.1.0</p></div>
  </aside>
  <main className="shell-main min-w-0 flex-1 pb-[calc(var(--bottom-nav-height)+1.5rem)] pt-[max(1.25rem,var(--safe-area-top))] md:pb-12 md:pt-9">{!online&&<p role="status" className="mb-5 rounded-xl bg-[var(--soft)] p-3 text-center text-xs text-brand">{t('connection')}</p>}<Outlet/></main>
 </div>
 <nav aria-label={t('navigation')} className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-40 flex md:hidden">
  {nav.map(([url, icon, key]) => {
   const isCurrent = location.pathname === url || (isRestaurant && url === '/search');
   return <Link key={url} to={url} className="mobile-nav-link" aria-current={isCurrent ? 'page' : undefined}>
    <span className="mobile-nav-icon">
     <Icon name={icon} size={26} strokeWidth={2.2}/>
     {key === 'orders' && count > 0 && <span className="mobile-nav-badge">{count}</span>}
    </span>
    <span>{t(key)}</span>
   </Link>;
  })}
 </nav>{notifications&&<NotificationPanel onClose={()=>setNotifications(false)}/>}</div>;
}
const languageLabel=(value:string)=>value;
function AuthRoute(){const{user,authLoading,authError}=useApp();if(authLoading)return <Splash/>;if(authError&&!user)return <AuthUnavailable/>;return user?<Navigate to="/feed" replace/>:<AuthPage/>;}
export default function App(){return <Routes><Route path="/auth" element={<AuthRoute/>}/><Route element={<Protected><Shell/></Protected>}><Route index element={<Navigate to="/feed" replace/>}/><Route path="/feed" element={<FeedPage/>}/><Route path="/search" element={<SearchPage/>}/><Route path="/restaurants/:id" element={<RestaurantPage/>}/><Route path="/orders" element={<OrdersPage/>}/><Route path="/profile" element={<ProfilePage/>}/><Route path="*" element={<Navigate to="/feed" replace/>}/></Route></Routes>;}

