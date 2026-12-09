import type { Comment, CurrentUser, RestaurantReview, SavedAddress } from '@uzbite/shared';
import type { UserOrder } from '../../components/AccountTypes';

export type LocalReview = RestaurantReview & { restaurantId: string };
export type LocalState = {
  signedIn: boolean;
  user: CurrentUser;
  credential?: { salt: string; hash: string };
  addresses: SavedAddress[];
  deliveryAddressId?: string;
  likes: string[];
  follows: string[];
  restaurantFavorites: string[];
  dishFavorites: string[];
  comments: Comment[];
  orders: UserOrder[];
  reviews: LocalReview[];
  readNotices: Record<string, string>;
};

const storageKey = 'uzbite.local.v1';
const previousStorageKey = 'uzbite.demo.v1';
export const newId = () => crypto.randomUUID();
export const timestamp = () => new Date().toISOString();
const newUsername = () => `user_${newId().replaceAll('-', '').slice(0, 16)}`;

function initialState(): LocalState {
  const username = newUsername();
  return {
    signedIn: false,
    user: {
      id: newId(), username, name: username, role: 'USER',
      email: null, avatarUrl: null, bio: '', phone: null, recipientName: null,
      usernameChangedAt: null, settings: { language: 'ru', theme: 'light' }, createdAt: timestamp(),
    },
    addresses: [], likes: [], follows: [], restaurantFavorites: [], dishFavorites: [], comments: [], orders: [], reviews: [], readNotices: {},
  };
}

function migrateRegisteredAccount(state: LocalState) {
  // The previous release could open a session without checking credentials.
  state.signedIn = false;
  const user = state.user;
  if (user.username === 'demo_user' && !user.usernameChangedAt) {
    user.name = user.username = newUsername();
    for (const comment of state.comments) Object.assign(comment.user, { name: user.name, username: user.username });
    for (const review of state.reviews) review.user.name = user.name;
  }
  if (user.phone === '+998000000000') user.phone = null;
  if (user.recipientName === 'Демо-пользователь') user.recipientName = null;
  state.addresses = state.addresses.filter(address => address.id !== 'demo-tashkent' || address.label !== 'Демо-адрес'
    || address.addressText !== 'Ташкент, площадь Амира Темура' || address.latitude !== 41.3111 || address.longitude !== 69.2797);
  if (state.addresses.length && !state.addresses.some(address => address.isDefault)) state.addresses[0].isDefault = true;
  if (!state.addresses.some(address => address.id === state.deliveryAddressId)) delete state.deliveryAddressId;
  saveState(state);
  return state;
}

export function readState(): LocalState {
  const saved = localStorage.getItem(storageKey);
  if (saved) return parseState(saved);
  const previous = localStorage.getItem(previousStorageKey);
  const registered = previous ? parseState(previous) : undefined;
  return registered?.user.email && registered.credential ? migrateRegisteredAccount(registered) : initialState();
}

function parseState(serialized: string): LocalState {
  const state = JSON.parse(serialized) as LocalState;
  state.restaurantFavorites ??= [];
  state.dishFavorites ??= [];
  return state;
}

export function saveState(state: LocalState) {
  localStorage.setItem(storageKey, JSON.stringify(state));
}
