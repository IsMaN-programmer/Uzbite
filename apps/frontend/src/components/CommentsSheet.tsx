import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { commentOverflowIndex, type Comment, type RestaurantReview, type RestaurantSummary } from '@uzbite/shared';
import { api, friendlyError } from '../lib/api';
import type { PaginatedCollection } from '../lib/pagination';
import { useApp } from '../context/AppContext';
import { FormError, useCopy } from './AccountPrimitives';
import { RestaurantReviews } from './RestaurantReviews';
import { EmptyState, ErrorState, Modal } from './UI';
import { CharacterLimitTextarea } from './CharacterLimitTextarea';
import { Icon } from './icons/Icon';

type CommentInput = { text: string; parentId?: string; editingId?: string };
type Reply = { id: string; author: string };

export function CommentsSheet({ postId, restaurant, onClose }: { postId: string; restaurant: Pick<RestaurantSummary, 'id' | 'name'>; onClose: () => void }) {
  const { t, user, language, joinPost, leavePost } = useApp();
  const c = useCopy();
  const client = useQueryClient();
  const composer = useRef<HTMLTextAreaElement>(null);
  const [tab, setTab] = useState<'comments' | 'reviews'>('comments');
  const [draft, setDraft] = useState('');
  const [editText, setEditText] = useState('');
  const [page, setPage] = useState(1);
  const [reply, setReply] = useState<Reply | null>(null);
  const [editing, setEditing] = useState<Comment | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const commentsUrl = `/posts/${encodeURIComponent(postId)}/comments`;
  const result = useQuery({
    queryKey: ['comments', postId, page],
    queryFn: async ({ signal }) => (await api.get<PaginatedCollection<Comment>>(commentsUrl, { params: { page, pageSize: 12 }, signal })).data,
    enabled: tab === 'comments', refetchInterval: 30000,
  });
  const reviews = useQuery({
    queryKey: ['restaurant', restaurant.id],
    queryFn: async ({ signal }) => (await api.get<{ data: { reviews: RestaurantReview[] } }>(`/restaurants/${encodeURIComponent(restaurant.id)}`, { signal })).data.data,
    enabled: tab === 'reviews',
  });
  useEffect(() => { joinPost(postId); return () => leavePost(postId); }, [postId, joinPost, leavePost]);

  function refreshComments(countChanged: boolean) {
    void client.invalidateQueries({ queryKey: ['comments', postId] });
    if (countChanged) {
      void client.invalidateQueries({ queryKey: ['feed'] });
      void client.invalidateQueries({ queryKey: ['post', postId] });
    }
  }

  const save = useMutation({
    mutationFn: async ({ text, editingId, parentId }: CommentInput) => {
      if (editingId) await api.patch(`${commentsUrl}/${encodeURIComponent(editingId)}`, { text });
      else await api.post(commentsUrl, { text, parentId });
    },
    onSuccess: (_response, { editingId }) => {
      if (editingId) { setEditing(null); setEditText(''); }
      else { setDraft(''); setReply(null); setPage(1); }
      refreshComments(!editingId);
    },
  });
  const remove = useMutation({
    mutationFn: (item: Comment) => api.delete(`${commentsUrl}/${encodeURIComponent(item.id)}`),
    onSuccess: (_response, item) => {
      setConfirmDelete(null);
      if (editing?.id === item.id) { setEditing(null); setEditText(''); }
      if (reply?.id === item.id) setReply(null);
      if (!item.parentId && page > 1 && result.data?.data.length === 1) setPage(page - 1);
      refreshComments(true);
    },
  });
  const text = editing ? editText : draft;
  const canSubmit = Boolean(text.trim()) && commentOverflowIndex(text) === undefined && !save.isPending && !remove.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) save.mutate({ text, editingId: editing?.id, parentId: reply?.id });
  }

  function row(item: Comment, nested = false) {
    const own = item.user.id === user?.id;
    const actionDisabled = save.isPending || remove.isPending;
    return <article className={`comment-row${nested ? ' comment-row--reply' : ''}`}>
      <div className="comment-avatar">{item.user.avatarUrl ? <img src={item.user.avatarUrl} alt=""/> : item.user.name.slice(0, 1)}</div>
      <div className="min-w-0 flex-1">
        <div className="comment-meta">
          <strong>{item.user.name}</strong>
          <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString(language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time>
          {item.updatedAt && item.updatedAt > item.createdAt && <span>{c('Изменён', 'Tahrirlangan', 'Edited')}</span>}
        </div>
        <p className="comment-text">{item.text}</p>
        <div className="comment-actions">
          <button type="button" disabled={actionDisabled} onClick={() => {
            save.reset(); setEditing(null); setReply({ id: item.parentId ?? item.id, author: item.user.name }); composer.current?.focus();
          }}>{t('reply')}</button>
          {own && <>
            <button type="button" disabled={actionDisabled} onClick={() => {
              save.reset(); setEditing(item); setEditText(item.text); composer.current?.focus();
            }}><Icon name="edit" size={14}/>{c('Изменить', 'Tahrirlash', 'Edit')}</button>
            <button type="button" disabled={actionDisabled} onClick={() => { remove.reset(); setConfirmDelete(item.id); }}>
              <Icon name="trash" size={14}/>{c('Удалить', 'O‘chirish', 'Delete')}
            </button>
          </>}
        </div>
        {confirmDelete === item.id && <div className="comment-delete">
          <p>{c('Удалить этот комментарий?', 'Bu izoh o‘chirilsinmi?', 'Delete this comment?')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="button-secondary" disabled={remove.isPending} onClick={() => setConfirmDelete(null)}>{t('cancel')}</button>
            <button type="button" className="food-primary" disabled={remove.isPending} onClick={() => remove.mutate(item)}>{c('Удалить', 'O‘chirish', 'Delete')}</button>
          </div>
          <FormError message={remove.error ? friendlyError(remove.error) : ''}/>
        </div>}
      </div>
    </article>;
  }

  return <Modal title={c('Обсуждение', 'Muhokama', 'Discussion')} onClose={onClose}>
    <div className="comments-tabs" role="group" aria-label={c('Вид обсуждения', 'Muhokama ko‘rinishi', 'Discussion view')}>
      <button type="button" aria-pressed={tab === 'comments'} onClick={() => setTab('comments')}><Icon name="comments" size={18}/>{t('comments')}</button>
      <button type="button" aria-pressed={tab === 'reviews'} onClick={() => setTab('reviews')}><Icon name="star" size={18}/>{t('reviews')}</button>
    </div>
    {tab === 'reviews' ? <div className="comments-scroll">
      <h3 className="mb-3 text-sm font-bold">{restaurant.name}</h3>
      {reviews.isPending ? <div className="skeleton h-24" aria-busy="true"/> : reviews.isError
        ? <ErrorState message={friendlyError(reviews.error)} retry={() => void reviews.refetch()}/>
        : <RestaurantReviews reviews={reviews.data.reviews}/>}
    </div> : <>
      <div className="comments-scroll">
        {result.isPending ? <div className="skeleton h-24" aria-busy="true"/> : result.isError
          ? <ErrorState message={friendlyError(result.error)} retry={() => void result.refetch()}/>
          : result.data.data.length === 0 ? <EmptyState icon="comments" title={c('Пока нет комментариев', 'Hozircha izohlar yo‘q', 'No comments yet')}/>
          : result.data.data.map(item => <div key={item.id} className="comment-thread">{row(item)}{item.replies?.map(child => <div key={child.id}>{row(child, true)}</div>)}</div>)}
        {(page > 1 || result.data?.pagination.hasMore) && <div className="my-3 flex justify-center gap-3">
          {page > 1 && <button type="button" className="button-secondary" onClick={() => setPage(page - 1)}><Icon name="back" size={16}/>{page - 1}</button>}
          {result.data?.pagination.hasMore && <button type="button" className="button-secondary" onClick={() => setPage(page + 1)}>{t('loadMore')}<Icon name="arrow" size={16}/></button>}
        </div>}
      </div>
      <form onSubmit={submit} className="comment-composer safe-bottom">
        {(editing || reply) && <div className="comment-composer-mode">
          <span>{editing ? c('Редактирование комментария', 'Izohni tahrirlash', 'Editing comment') : `${t('reply')} · ${reply?.author}`}</span>
          <button type="button" aria-label={t('cancel')} disabled={save.isPending} onClick={() => {
            save.reset(); if (editing) { setEditing(null); setEditText(''); } else setReply(null);
          }}><Icon name="close" size={16}/></button>
        </div>}
        <FormError message={save.error ? friendlyError(save.error) : ''}/>
        <CharacterLimitTextarea inputRef={composer} rows={2} value={text} onValueChange={editing ? setEditText : setDraft}
          aria-label={t('commentPlaceholder')} placeholder={t('commentPlaceholder')} disabled={save.isPending}
          actions={<button type="submit" className="food-primary" disabled={!canSubmit}>{editing ? c('Сохранить', 'Saqlash', 'Save') : t('send')}</button>}/>
      </form>
    </>}
  </Modal>;
}
