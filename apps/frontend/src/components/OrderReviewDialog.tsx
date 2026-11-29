import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { commentOverflowIndex } from '@uzbite/shared';
import { api, friendlyError } from '../lib/api';
import { useApp } from '../context/AppContext';
import { FormError, Modal, useCopy } from './AccountPrimitives';
import type { ActiveOrders, UserOrder } from './AccountTypes';
import { Icon } from './icons/Icon';
import { CharacterLimitTextarea } from './CharacterLimitTextarea';

export function OrderReviewDialog({ order, onClose }: { order: UserOrder; onClose?: () => void }) {
  const c = useCopy();
  const { notify } = useApp();
  const queryClient = useQueryClient();
  const ratingName = useId();
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const review = useMutation({
    mutationFn: () => api.post<{ data: { id: string } }>(`/restaurants/${encodeURIComponent(order.restaurantId)}/reviews`, { orderId: order.id, rating, text }),
    onSuccess: async ({ data }) => {
      await queryClient.cancelQueries({ queryKey: ['orders'] });
      queryClient.setQueryData<ActiveOrders>(['orders', 'active'], active => active?.requiredReview?.id === order.id ? { ...active, requiredReview: null } : active);
      queryClient.setQueryData<UserOrder>(['orders', 'detail', order.id], current => current && { ...current, review: data.data });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['restaurant', order.restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['restaurants'] });
      notify(c('Отзыв опубликован', 'Fikr joylandi', 'Review published'));
      onClose?.();
    },
    onError: () => { void queryClient.invalidateQueries({ queryKey: ['orders'] }); },
  });
  const canSubmit = rating > 0 && commentOverflowIndex(text) === undefined && !review.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) review.mutate();
  }

  return <Modal title={c('Оставьте оценку к заказу', 'Buyurtmani baholang', 'Rate your order')} onClose={onClose} presentation="sheet">
    <form className="order-review-form" onSubmit={submit}>
      <fieldset className="order-rating" disabled={review.isPending}>
        <legend className="sr-only">{c('Ваша оценка', 'Bahoyingiz', 'Your rating')}</legend>
        <div className="order-rating-stars">
          {[1, 2, 3, 4, 5].map(value => <label key={value} data-filled={value <= rating}>
            <input type="radio" className="sr-only" name={ratingName} value={value} aria-label={`${value} / 5`} checked={rating === value} onChange={() => setRating(value)} required/>
            <Icon name="star" size={25} strokeWidth={1.8} filled={value <= rating}/>
          </label>)}
        </div>
      </fieldset>
      <CharacterLimitTextarea label={c('Комментарий к оценке (необязательно)', 'Bahoga izoh (ixtiyoriy)', 'Comment (optional)')}
        placeholder={c('Что понравилось или что улучшить?', 'Nima yoqdi yoki nimani yaxshilash mumkin?', 'What did you like or what could be better?')}
        value={text} onValueChange={setText} rows={2} autoGrow disabled={review.isPending}
        actions={<button type="submit" className="food-primary w-full" disabled={!canSubmit}>
          {review.isPending ? c('Сохраняем…', 'Saqlanmoqda…', 'Saving…') : c('Отправить отзыв', 'Fikrni yuborish', 'Submit review')}
        </button>}/>
      <FormError message={review.error ? friendlyError(review.error) : ''}/>
    </form>
  </Modal>;
}
