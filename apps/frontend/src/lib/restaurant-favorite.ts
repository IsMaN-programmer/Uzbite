import { useMutation, useQueryClient, type QueryFilters } from '@tanstack/react-query';
import type { Page, RestaurantDetail, RestaurantSummary } from '@uzbite/shared';
import { useApp } from '../context/AppContext';
import { api, friendlyError } from './api';

export function useRestaurantFavorite() {
  const client = useQueryClient();
  const { user, notify } = useApp();

  return useMutation({
    mutationFn: async ({ restaurantId, favorite }: { restaurantId: string; favorite: boolean }) => {
      const { data } = await api.put<{ data: { isFavorite: boolean } }>('/restaurants/' + encodeURIComponent(restaurantId) + '/favorite', { favorite });
      return data.data;
    },
    onSuccess: async ({ isFavorite }, { restaurantId }) => {
      const discovery = { queryKey: ['restaurants', 'discovery', user?.id] };
      const details: QueryFilters = {
        queryKey: ['restaurant'],
        predicate: query => query.queryKey[2] === user?.id
          && (query.state.data as RestaurantDetail | undefined)?.id === restaurantId,
      };
      await Promise.all([client.cancelQueries(discovery), client.cancelQueries(details)]);
      client.setQueriesData<RestaurantDetail>(details, current => current && { ...current, isFavorite });
      client.setQueriesData<Page<RestaurantSummary>>(discovery, current => current && {
        ...current,
        items: current.items.map(restaurant => restaurant.id === restaurantId ? { ...restaurant, isFavorite } : restaurant),
      });
      void client.invalidateQueries(details);
      void client.invalidateQueries(discovery);
    },
    onError: error => notify(friendlyError(error)),
  });
}
