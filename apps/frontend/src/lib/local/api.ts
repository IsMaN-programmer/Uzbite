import { AxiosError, AxiosHeaders, CanceledError, type InternalAxiosRequestConfig } from 'axios';
import { FEED_DISH_QUERY_MAX, type Comment, type Page, type RestaurantDetail, type SavedAddress } from '@uzbite/shared';
import { signIn, updateAvatar, updateProfile } from './account';
import { catalog, deliverySelection, postDetails, restaurantSummary, searchRestaurants, searchVideos, type CatalogEntry } from './catalog';
import { activeOrder, createOrder, currentOrders, orderNotices, quoteCart, requiredReview, submitReview } from './orders';
import { newId, readState, saveState, timestamp, type LocalState } from './state';
import { commentText, LocalApiError, field, requireValue } from './validation';

type Values = Record<string, unknown>;
type Request = { method: string; path: string[]; params: Values; input: Values; body: unknown; now: number };
const data = <T>(value: T) => ({ data: value });
const result = <T>(body: T, save = false) => ({ body, save });
const deleted = () => result(data({ deleted: true }), true);

function pageOf<T>(items: T[], params: Values): Page<T> {
  const page = Math.max(1, Math.floor(Number(params.page) || 1));
  const pageSize = Math.max(1, Math.min(50, Math.floor(Number(params.pageSize) || 12)));
  const total = items.length;
  return { items: items.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total, hasMore: page * pageSize < total };
}

function collect<T>(items: T[], params: Values) {
  const { items: page, ...pagination } = pageOf(items, params);
  return { data: page, pagination };
}

function comments(state: LocalState, entry: CatalogEntry, request: Request) {
  const { method, input, params } = request;
  const commentId = request.path[3];
  const postId = entry.publication.id;
  const all = state.comments.filter(comment => comment.postId === postId);
  if (method === 'get' && !commentId) {
    const roots = all.filter(comment => !comment.parentId).map(comment => ({
      ...comment, replies: all.filter(reply => reply.parentId === comment.id).reverse(),
    }));
    return result(collect(roots, params));
  }
  if (method === 'post' && !commentId) {
    const parentId = typeof input.parentId === 'string' && input.parentId ? input.parentId : null;
    requireValue(!parentId || all.some(comment => comment.id === parentId && !comment.parentId), 'INVALID_REPLY');
    const { id, name, username, avatarUrl } = state.user;
    const comment: Comment = {
      id: newId(), postId, parentId, text: commentText(input.text, true),
      user: { id, name, username, avatarUrl }, createdAt: timestamp(),
    };
    state.comments.unshift(comment);
    return result(data(comment), true);
  }
  const comment = all.find(item => item.id === commentId);
  requireValue(comment, 'NOT_FOUND', 404);
  if (method === 'patch') {
    comment.text = commentText(input.text, true);
    comment.updatedAt = timestamp();
    return result(data(comment), true);
  }
  if (method === 'delete') {
    state.comments = state.comments.filter(item => item.id !== comment.id);
    for (const reply of state.comments) if (reply.parentId === comment.id) reply.parentId = null;
    return deleted();
  }
}

function saveAddress(state: LocalState, input: Values, existing?: SavedAddress) {
  const latitude = input.latitude ?? existing?.latitude;
  const longitude = input.longitude ?? existing?.longitude;
  requireValue(typeof latitude === 'number' && Math.abs(latitude) <= 90 && typeof longitude === 'number' && Math.abs(longitude) <= 180);
  const address: SavedAddress = {
    id: existing?.id ?? newId(), latitude, longitude,
    addressText: field(input.addressText ?? existing?.addressText, 500, 5),
    label: field(input.label ?? existing?.label, 80, 1),
    entrance: field(input.entrance ?? existing?.entrance, 30),
    floor: field(input.floor ?? existing?.floor, 20),
    apartment: field(input.apartment ?? existing?.apartment, 30),
    comment: commentText(input.comment ?? existing?.comment),
    isDefault: Boolean(input.isDefault ?? existing?.isDefault) || state.addresses.length === 0,
    createdAt: existing?.createdAt ?? timestamp(), updatedAt: timestamp(),
  };
  state.addresses = state.addresses.filter(item => item.id !== address.id);
  if (address.isDefault) state.addresses.forEach(item => { item.isDefault = false; });
  state.addresses.push(address);
  if (!state.addresses.some(item => item.isDefault)) state.addresses[0].isDefault = true;
  if (input.isDefault === true) state.deliveryAddressId = address.id;
  return result(data(address), true);
}

function addresses(state: LocalState, request: Request) {
  const { method, input } = request;
  const id = request.path[1];
  if (id === 'delivery') {
    if (method === 'get') return result(data(deliverySelection(state)));
    requireValue(method === 'put' && state.addresses.some(item => item.id === input.addressId), 'ADDRESS_REQUIRED');
    state.deliveryAddressId = input.addressId as string;
    return result(data(deliverySelection(state)), true);
  }
  if (!id && method === 'get') {
    return result(data([...state.addresses].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.createdAt.localeCompare(b.createdAt))));
  }
  if (!id && method === 'post') {
    requireValue(state.addresses.length < 20, 'ADDRESS_LIMIT');
    return saveAddress(state, input);
  }
  const address = state.addresses.find(item => item.id === id);
  requireValue(address, 'NOT_FOUND', 404);
  if (method === 'patch') return saveAddress(state, input, address);
  if (method === 'delete') {
    state.addresses = state.addresses.filter(item => item.id !== address.id);
    if (address.isDefault && state.addresses.length) state.addresses[0].isDefault = true;
    if (state.deliveryAddressId === id) state.deliveryAddressId = undefined;
    return deleted();
  }
}

function orders(state: LocalState, request: Request) {
  const { method, params, input, now } = request;
  const id = request.path[1];
  if (method === 'post' && id === 'quote') return result(data(quoteCart(input.items)));
  if (method === 'post' && !id) return result(data(createOrder(state, input, now)), true);
  if (method !== 'get') return;
  const orders = currentOrders(state, now);
  if (id) {
    const order = orders.find(item => item.id === id);
    requireValue(order, 'NOT_FOUND', 404);
    return result(data(order));
  }
  if (params.scope === 'active') {
    const active = orders.filter(activeOrder);
    return result({ ...collect(active, params), requiredReview: active.length ? null : requiredReview(orders) });
  }
  return result(collect(params.scope === 'history' ? orders.filter(order => !activeOrder(order)) : orders, params));
}

async function route(state: LocalState, request: Request) {
  const { method, path, params, input, body, now } = request;
  const [section, id, action] = path;
  if (section === 'auth' && method === 'post' && (id === 'register' || id === 'login')) {
    return result(data(await signIn(state, id, input)), true);
  }
  requireValue(state.signedIn && state.credential, 'UNAUTHORIZED', 401);
  if (section === 'auth' && id === 'me' && method === 'get') return result(data(state.user));
  if (section === 'auth' && id === 'logout' && method === 'post') {
    state.signedIn = false;
    return result(data({ success: true }), true);
  }

  if (section === 'feed') {
    if (method === 'post' && id === 'dish-search') return result(data(searchVideos(field(input.query, FEED_DISH_QUERY_MAX, 1), state)));
    if (method === 'get' && !id) {
      const posts = catalog.filter(entry => entry.hasVideo && (!params.following || state.follows.includes(entry.restaurant.id)));
      return result(data(pageOf(posts.map(entry => postDetails(entry, state)), params)));
    }
  }
  if (section === 'restaurants') {
    if (method === 'get' && !id) return result(data(pageOf(searchRestaurants(params, state), params)));
    const entry = catalog.find(item => item.restaurant.id === id || item.restaurant.slug === id);
    requireValue(entry, 'NOT_FOUND', 404);
    const restaurantId = entry.restaurant.id;
    if (method === 'get' && !action) {
      return result(data<RestaurantDetail>({
        ...restaurantSummary(entry, state), categories: entry.categories,
        dishes: [...entry.dishes].sort((a, b) => a.name.localeCompare(b.name, 'ru')).map(dish => ({
          ...dish, isFavorite: state.dishFavorites.includes(dish.id),
        })),
        posts: [postDetails(entry, state)], reviews: state.reviews.filter(review => review.restaurantId === restaurantId).slice(0, 50),
      }));
    }
    if (method === 'put' && action === 'follow') {
      requireValue(typeof input.following === 'boolean');
      state.follows = state.follows.filter(id => id !== restaurantId);
      if (input.following) state.follows.unshift(restaurantId);
      return result(data({ isFollowing: input.following, followerCount: Number(input.following) }), true);
    }
    if (method === 'put' && action === 'favorite') {
      requireValue(typeof input.favorite === 'boolean');
      state.restaurantFavorites = state.restaurantFavorites.filter(id => id !== restaurantId);
      if (input.favorite) state.restaurantFavorites.unshift(restaurantId);
      return result(data({ isFavorite: input.favorite }), true);
    }
    if (method === 'post' && action === 'reviews') return result(data(submitReview(state, restaurantId, input, now)), true);
  }
  if (section === 'dishes' && method === 'put' && action === 'favorite') {
    requireValue(typeof input.favorite === 'boolean' && Object.keys(input).length === 1);
    requireValue(id && catalog.some(entry => entry.dishes.some(dish => dish.id === id)), 'NOT_FOUND', 404);
    state.dishFavorites = state.dishFavorites.filter(dishId => dishId !== id);
    if (input.favorite) state.dishFavorites.push(id);
    return result(data({ isFavorite: input.favorite }), true);
  }
  if (section === 'posts') {
    const entry = catalog.find(item => item.publication.id === id);
    requireValue(entry, 'NOT_FOUND', 404);
    if (method === 'get' && !action) return result(data(postDetails(entry, state)));
    if (method === 'put' && action === 'like') {
      requireValue(typeof input.liked === 'boolean');
      state.likes = state.likes.filter(postId => postId !== id);
      if (input.liked) state.likes.unshift(id);
      return result(data({ isLiked: input.liked, likeCount: Number(input.liked) }), true);
    }
    if (action === 'comments') return comments(state, entry, request);
  }

  if (section === 'profile') {
    if (method === 'patch' && !id) return result(data(await updateProfile(state, input)), true);
    if (method === 'get' && !id) {
      return result(data({
        ...state.user, nickname: state.user.username,
        counts: { likes: state.likes.length, follows: state.follows.length, orders: state.orders.length },
      }));
    }
    if (method === 'get' && id === 'likes') {
      const entries = state.likes.map(postId => catalog.find(item => item.publication.id === postId)).filter(Boolean) as CatalogEntry[];
      return result(collect(entries.map(entry => postDetails(entry, state)), params));
    }
    if (method === 'get' && id === 'follows') {
      const entries = state.follows.map(restaurantId => catalog.find(item => item.restaurant.id === restaurantId)).filter(Boolean) as CatalogEntry[];
      return result(collect(entries.map(entry => restaurantSummary(entry, state)), params));
    }
  }
  if (section === 'uploads' && id === 'avatar' && method === 'post') return result(data(await updateAvatar(state, body)), true);
  if (section === 'addresses') return addresses(state, request);
  if (section === 'orders') return orders(state, request);
  if (section === 'notifications') {
    if (method === 'get') {
      const notices = orderNotices(state, now, params.orderId);
      return result({ ...collect(notices, params), unreadCount: notices.filter(item => !item.readAt).length });
    }
    if (method === 'patch' && (id === 'read' || action === 'read')) {
      const notices = orderNotices(state, now, input.orderId);
      const selected = id === 'read' ? notices : notices.filter(item => item.id === id);
      for (const item of selected) state.readNotices[item.id] ??= timestamp();
      return result(data({ read: true }), true);
    }
  }
}

let queue: Promise<unknown> = Promise.resolve();

async function request(config: InternalAxiosRequestConfig) {
  const headers = new AxiosHeaders({ 'Content-Type': 'application/json' });
  try {
    if (config.signal?.aborted) throw new CanceledError();
    const state = readState();
    const body: unknown = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
    const input = body && typeof body === 'object' && !(body instanceof FormData) ? body as Values : {};
    const path = (config.url ?? '').split('/').filter(Boolean).map(decodeURIComponent);
    const response = await route(state, { method: config.method ?? 'get', path, params: config.params ?? {}, input, body, now: Date.now() });
    requireValue(response, 'NOT_FOUND', 404);
    if (config.signal?.aborted) throw new CanceledError();
    if (response.save) saveState(state);
    return { config, headers, status: 200, statusText: 'OK', data: response.body };
  } catch (failure) {
    if (failure instanceof CanceledError) throw failure;
    const error = failure instanceof LocalApiError ? failure : new LocalApiError(500, 'INTERNAL');
    throw new AxiosError(error.code, AxiosError.ERR_BAD_REQUEST, config, undefined, {
      config, headers, status: error.status, statusText: error.code,
      data: { error: { code: error.code, ...(error.message && { message: error.message }) } },
    });
  }
}

export function localRequest(config: InternalAxiosRequestConfig) {
  const next = queue.then(() => request(config));
  queue = next.catch(() => undefined);
  return next;
}
