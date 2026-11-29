import type { RestaurantReview } from '@uzbite/shared';
import { useApp } from '../context/AppContext';
import { Icon } from './icons/Icon';
import { EmptyState } from './UI';

export function RestaurantReviews({ reviews }: { reviews: RestaurantReview[] }) {
  const { t } = useApp();
  if (!reviews.length) return <EmptyState icon="star" title={t('noReviews')}/>;

  return <div className="restaurant-review-section">
    {reviews.map(review => <article key={review.id} className="restaurant-review">
      <div className="flex items-center justify-between gap-3">
        <strong className="min-w-0 truncate text-sm">{review.user.name}</strong>
        <span className="flex shrink-0 gap-1 text-brand" role="img" aria-label={`${review.rating} / 5`}>
          {Array.from({ length: 5 }, (_, index) => <Icon key={index} name="star" size={14} filled={index < review.rating}/>)}
        </span>
      </div>
      {review.text.trim() && <p className="restaurant-review-text">{review.text}</p>}
    </article>)}
  </div>;
}
