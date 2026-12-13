import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RestaurantBranchData, RestaurantMediaKind, RestaurantPublicationDetails, RestaurantPublicationItem } from '@uzbite/shared';
import { Icon } from './Icon';
import { Button, ChooseMedia, dateTime, Empty, Field, Media, MetricStrip, Modal, money, Notice, PageHeader, TrendChart, uploadMedia, useOperation, type BranchCommand } from './ui';

export type PublicationDraft = { title: string; caption: string; dishId: string };

const formatCount = new Intl.NumberFormat('ru-RU');

export function Publications({ data, run, initialVideo, onMenu, onDish }: {
  data: RestaurantBranchData; run: BranchCommand; initialVideo?: string; onMenu: () => void; onDish: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState(initialVideo ?? '');
  const [days, setDays] = useState('30');
  const chosen = data.publications.find(post => post.id === preview && post.publishedAt && post.mediaType === 'VIDEO');
  const term = query.trim().toLocaleLowerCase();
  const since = days === 'all' ? 0 : Date.now() - Number(days) * 86_400_000;
  const list = data.publications.filter(post => post.publishedAt && post.mediaType === 'VIDEO' && Date.parse(post.publishedAt) >= since)
    .filter(post => {
      const dish = data.dishes.find(item => item.id === post.dishId);
      return (post.title + ' ' + (dish?.name ?? '')).toLocaleLowerCase().includes(term);
    });
  if (chosen) return <PublicationDetails key={chosen.id} post={chosen} data={data} run={run} onDish={onDish} onBack={() => setPreview('')}/>;
  return <>
    <div className="rs-tools">
      <label className="rs-search"><Icon name="search" size={18}/><input type="search" aria-label="Поиск по видео или блюду"
        placeholder="Найти видео или блюдо" value={query} onChange={event => setQuery(event.target.value)}/></label>
      <label className="rs-toolbar-select"><Icon name="calendar" size={17}/><select aria-label="Период публикации" value={days} onChange={event => setDays(event.target.value)}>
        <option value="7">Последние 7 дней</option><option value="30">Последние 30 дней</option><option value="all">За всё время</option>
      </select></label>
      <Button variant="outline" icon="menu" onClick={onMenu}>К блюдам в меню</Button>
    </div>
    <section className="rs-panel rs-data-panel">
      {list.length ? <div className="rs-table-wrap"><table className="rs-ledger rs-video-table">
        <thead><tr><th scope="col">Видео</th><th scope="col" className="rs-video-date">Опубликовано</th><th scope="col">Просмотры</th>
          <th scope="col" className="rs-video-like">Лайки</th><th scope="col" className="rs-video-comment">Комментарии</th><th scope="col">Заказы</th>
          <th scope="col"><span className="rs-visually-hidden">Действия</span></th></tr></thead>
        <tbody>{list.map(post => {
          const dish = data.dishes.find(item => item.id === post.dishId);
          return <tr key={post.id}>
            <th scope="row"><div className="rs-table-media">
              <Media branchId={data.branch.id} reference={dish?.imageUrl || data.branch.coverUrl}/>
              <div><button className="rs-row-link" type="button" onClick={() => setPreview(post.id)}>{post.title}</button>{dish && dish.name !== post.title && <small>{dish.name}</small>}</div>
            </div></th>
            <td className="rs-video-date">{dateTime(post.publishedAt!)}</td><td>{formatCount.format(post.views)}</td>
            <td className="rs-video-like">{formatCount.format(post.likes)}</td><td className="rs-video-comment">{formatCount.format(post.comments)}</td>
            <td>{formatCount.format(post.orders)}</td><td><Button variant="outline" onClick={() => setPreview(post.id)}>Статистика</Button></td>
          </tr>;
        })}</tbody>
      </table></div> : <Empty icon="posts" title={term ? 'Видео не найдено' : 'За этот период нет видео'}>
        {term ? 'Измените запрос или период.' : 'Новые видео добавляются в карточке блюда.'}</Empty>}
      {list.length > 0 && <footer className="rs-table-footer">Видео · {list.length}</footer>}
    </section>
  </>;
}

export function EditPublication({ data, post, draft, dishId, run, onClose }: {
  data: RestaurantBranchData; post?: RestaurantPublicationItem; draft?: PublicationDraft; dishId: string; run: BranchCommand; onClose: () => void;
}) {
  const op = useOperation();
  const [file, setFile] = useState<File | null>(null);
  const [resetMedia, setResetMedia] = useState(false);
  const [removing, setRemoving] = useState(false);
  return <Modal title={post ? 'Редактировать публикацию' : 'Новая публикация'} onClose={onClose}>
    <form className="rs-form" onSubmit={event => {
      event.preventDefault();
      const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      const publish = button?.value === 'publish';
      const values = new FormData(event.currentTarget);
      void op.run(async () => {
        const upload = file ? await uploadMedia(run, file) : null;
        const mediaRef = upload?.ref ?? (resetMedia ? '' : post?.mediaRef ?? '');
        const mediaType: RestaurantMediaKind = upload?.kind ?? (mediaRef ? post?.mediaType ?? 'IMAGE' : 'IMAGE');
        return run(post ? 'PATCH' : 'POST', post ? '/publications/' + post.id : '/publications', {
          title: values.get('title'), caption: values.get('caption'), dishId,
          mediaRef, mediaType, publish,
        });
      }, onClose);
    }}>
      <Field label="Заголовок"><input name="title" required minLength={2} maxLength={100} defaultValue={post?.title ?? draft?.title} placeholder="Например, новое обеденное меню"/></Field>
      <Field label="Текст"><textarea name="caption" rows={4} required minLength={2} maxLength={800} defaultValue={post?.caption ?? draft?.caption} placeholder="Расскажите, что нового"/></Field>
      <Field label="Блюдо из меню"><input readOnly value={data.dishes.find(item => item.id === dishId)?.name ?? ''} /></Field>
      <ChooseMedia text="Добавить файл" file={file} onChange={setFile} video/>
      {post?.mediaRef && !resetMedia && !file && <div className="rs-photo-control"><Media branchId={data.branch.id} reference={post.mediaRef} kind={post.mediaType}/>
        <Button variant="ghost" onClick={() => setResetMedia(true)}>Убрать файл</Button></div>}
      <Notice error={op.error}/>
      <div className="rs-form-actions"><Button type="submit" value="draft" variant="outline" disabled={op.busy}>{post?.publishedAt ? 'Снять с публикации' : 'В черновики'}</Button>
        <Button type="submit" value="publish" disabled={op.busy}>{post?.publishedAt ? 'Сохранить публикацию' : 'Опубликовать'}</Button></div>
    </form>
    {post && !post.publishedAt && <div className="rs-action-box">
      <Button variant="ghost" icon="archive" onClick={() => setRemoving(!removing)}>Удалить черновик</Button>
      {removing && <Button variant="outline" disabled={op.busy} onClick={() => { void op.run(() => run('DELETE', '/publications/' + post.id), onClose); }}>Подтвердить удаление</Button>}
    </div>}
  </Modal>;
}

function PublicationDetails({ post, data, run, onBack, onDish }: {
  post: RestaurantPublicationItem; data: RestaurantBranchData; run: BranchCommand; onBack: () => void; onDish: (id: string) => void;
}) {
  const dish = data.dishes.find(item => item.id === post.dishId);
  const query = useQuery({
    queryKey: ['restaurant-publication-details', data.branch.id, post.id],
    queryFn: () => run<RestaurantPublicationDetails>('GET', '/publications/' + post.id + '/statistics'),
  });
  const stats = [
    { label: 'Просмотры', value: post.views }, { label: 'Лайки', value: post.likes },
    { label: 'Комментарии', value: post.comments }, { label: 'Заказы из видео', value: post.orders },
  ].map(item => ({ ...item, value: formatCount.format(item.value) }));
  return <>
    <button type="button" className="rs-breadcrumb" onClick={onBack}>Публикации / Видео</button>
    <PageHeader title={post.title} detail={'Опубликовано ' + dateTime(post.publishedAt ?? post.createdAt)}>
      {dish && <Button variant="outline" icon="menu" onClick={() => onDish(dish.id)}>Открыть блюдо</Button>}
    </PageHeader>
    <div className="rs-publication-detail">
      <section className="rs-panel rs-form rs-publication-player">
        <Media branchId={data.branch.id} reference={post.mediaRef} kind="VIDEO" alt={post.title}/>
        {dish && <div><h2>{dish.name}</h2><p className="rs-muted">{money(dish.price + data.branch.deliveryFee)} с доставкой</p></div>}
        <p className="rs-muted">{post.caption}</p>
      </section>
      <div className="rs-settings-column">
        <MetricStrip items={stats}/>
        <section className="rs-panel">
          <header><div><h2>Просмотры по дням</h2><p>Последние 14 дней</p></div></header>
          {query.isError ? <Notice error={query.error.message}/> : query.isPending ? <p className="rs-muted">Загружаем статистику…</p>
            : query.data?.series.some(item => item.value > 0) ? <TrendChart points={query.data.series} label="Просмотры по дням" format={formatCount.format}/>
              : <p className="rs-analytics-empty">За этот период просмотров пока нет.</p>}
        </section>
        <section className="rs-panel">
          <header><h2>Последние комментарии</h2></header>
          {query.data?.comments.length ? query.data.comments.map(comment => <article className="rs-publication-comment" key={comment.id}>
            <span className="rs-avatar">{comment.author.slice(0, 1).toUpperCase()}</span>
            <div><strong>{comment.author}</strong><p>{comment.text}</p></div><time dateTime={comment.createdAt}>{dateTime(comment.createdAt)}</time>
          </article>) : !query.isPending && <p className="rs-analytics-empty">{query.isError ? 'Комментарии не удалось загрузить.' : 'К этому видео пока нет комментариев.'}</p>}
        </section>
      </div>
    </div>
  </>;
}
