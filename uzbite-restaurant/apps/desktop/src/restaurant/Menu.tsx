import { useEffect, useState } from 'react';
import type { RestaurantBranchData, RestaurantMenuDish, RestaurantPublicationItem } from '@uzbite/shared';
import { Icon } from './Icon';
import { EditPublication, type PublicationDraft } from './Publications';
import { Button, Empty, Field, IconButton, Media, Modal, money, Notice, timeOnly, Toggle, uploadMedia, useOperation, type BranchCommand } from './ui';

export function Menu({ data, run, assistantDraft, clearDraft, initialDish, onPayment, onPublication }: {
  data: RestaurantBranchData; run: BranchCommand; assistantDraft: PublicationDraft | null; clearDraft: () => void;
  initialDish?: string; onPayment?: () => void; onPublication: (id: string) => void;
}) {
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(initialDish ?? '');
  const [manageCategories, setManageCategories] = useState<'list' | 'first' | null>(null);
  const [stop, setStop] = useState<RestaurantMenuDish | null>(null);
  const [preview, setPreview] = useState(false);
  const op = useOperation();
  const canEdit = data.branch.role === 'OWNER' || data.branch.role === 'MANAGER';
  const stopped = data.dishes.filter(dish => !dish.isAvailable).length;
  const delivery = data.branch.deliveryFee;
  const search = query.trim().toLocaleLowerCase();
  const shown = data.dishes.filter(dish =>
    (category === 'all' || (category === 'stop' ? !dish.isAvailable : dish.categoryId === category)) &&
    (dish.name + ' ' + dish.description).toLocaleLowerCase().includes(search));
  const selected = data.dishes.find(dish => dish.id === (editing || assistantDraft?.dishId));
  const changeAvailability = (dish: RestaurantMenuDish) => {
    if (dish.isAvailable) setStop(dish);
    else void op.run(() => run('POST', '/dishes/' + dish.id + '/availability', { available: true }), undefined, 'Блюдо снова доступно');
  };
  return <>
    <div className="rs-catalog">
      <div className="rs-tools">
        <label className="rs-search"><Icon name="search"/><input type="search" aria-label="Поиск по меню" placeholder="Найти блюдо" value={query} onChange={event => setQuery(event.target.value)}/></label>
        <IconButton icon={preview ? 'back' : 'eye'} label={preview ? 'К управлению меню' : 'Как видит покупатель'} onClick={() => { if (category === 'stop') setCategory('all'); setPreview(!preview); }}/>
        {!preview && canEdit && <>
          <Button variant="outline" icon="grid" onClick={() => setManageCategories('list')}>Категории</Button>
          <Button icon="plus" onClick={() => data.categories.length ? setEditing('new') : setManageCategories('first')}>Добавить блюдо</Button>
        </>}
      </div>
      <div className="rs-tabs" aria-label="Категории меню">
        {[{ id: 'all', name: 'Все блюда' }, ...data.categories, ...(!preview ? [{ id: 'stop', name: 'Стоп-лист' }] : [])].map(item =>
          <button key={item.id} type="button" aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>
            {item.name}{item.id === 'stop' && stopped > 0 && <span>{stopped}</span>}
          </button>)}
      </div>
      <Notice error={op.error} success={op.feedback}/>
      {shown.length ? <div className="rs-catalog-grid" key={category}>
        {shown.map(dish => <article className="rs-product" key={dish.id}>
          <button className="rs-product-photo" type="button" aria-label={'Карточка · ' + dish.name}
            disabled={preview || !canEdit} onClick={() => setEditing(dish.id)}>
            <Media branchId={data.branch.id} reference={dish.imageUrl} alt={dish.name}/>
          </button>
          <h2 title={dish.name}>{dish.name}</h2>
          <div className="rs-between"><strong>{money(dish.price + (preview ? delivery : 0))}</strong>
            <small>{data.categories.find(item => item.id === dish.categoryId)?.name}</small></div>
          {preview ? <p className="rs-muted">{dish.isAvailable ? dish.description : 'В стоп-листе'}</p> :
            <div className="rs-product-sale">
              <Toggle label={'Доступность · ' + dish.name} checked={dish.isAvailable} disabled={op.busy} onChange={() => changeAvailability(dish)}/>
              <span title={dish.stopReason || undefined}>{dish.isAvailable ? 'В продаже' : dish.stopUntil ? 'До ' + timeOnly(dish.stopUntil) : 'В стоп-листе'}</span>
              {canEdit && <IconButton icon="edit" label={'Редактировать ' + dish.name} onClick={() => setEditing(dish.id)}/>}
            </div>}
        </article>)}
      </div> : <Empty icon="menu" title={category === 'stop' ? 'Стоп-лист пуст' : data.dishes.length ? 'Блюда не найдены' : 'Добавьте первое блюдо'}>
        {data.categories.length ? 'Добавьте блюдо или измените фильтр.' : 'Сначала создайте категорию меню.'}</Empty>}
    </div>
    {canEdit && (editing === 'new' || selected) && <DishWorkspace key={selected?.id ?? 'new'} category={category} data={data} dish={selected} run={run}
      draft={assistantDraft} clearDraft={clearDraft} onPayment={onPayment} onPublication={onPublication}
      onClose={() => { clearDraft(); setEditing(''); }}/>}
    {manageCategories && <Categories data={data} run={run} onFirst={manageCategories === 'first' ? () => {
      setManageCategories(null);
      setEditing('new');
    } : undefined} onClose={() => {
      setManageCategories(null);
      if (!['all', 'stop'].includes(category) && !data.categories.some(item => item.id === category)) setCategory('all');
    }}/>}
    {stop && <StopDish dish={stop} run={run} onClose={() => setStop(null)}/>}
  </>;
}

const nutrients = [
  ['caloriesKcal', 'Калории', 'ккал'], ['proteinGrams', 'Белки', 'г'], ['fatGrams', 'Жиры', 'г'], ['carbsGrams', 'Углеводы', 'г'],
] as const;

function useFilePreview(file: File | null) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!file) { setUrl(''); return; }
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return url;
}

function DishWorkspace({ data, dish, run, category, draft, clearDraft, onClose, onPayment, onPublication }: {
  data: RestaurantBranchData; category: string; dish?: RestaurantMenuDish; run: BranchCommand; draft: PublicationDraft | null;
  clearDraft: () => void; onClose: () => void; onPayment?: () => void; onPublication: (id: string) => void;
}) {
  const op = useOperation();
  const [post, setPost] = useState<RestaurantPublicationItem | 'new' | null>(null);
  const [price, setPrice] = useState(dish ? String(dish.price) : '');
  const [file, setFile] = useState<File | null>(null);
  const [withoutPhoto, setWithoutPhoto] = useState(false);
  const [archive, setArchive] = useState(false);
  const items = data.publications.filter(item => item.dishId === dish?.id);
  const relevantDraft = dish && draft?.dishId === dish.id ? draft : null;
  const delivery = data.branch.deliveryFee;
  const [available, setAvailable] = useState(dish?.isAvailable ?? true);
  const [video, setVideo] = useState<File | null>(null);
  const [publish, setPublish] = useState<boolean>();
  const [gallery, setGallery] = useState(false);
  const [weight, setWeight] = useState(String(dish?.weightGrams ?? ''));
  const existing = items.find(item => item.mediaType === 'VIDEO');
  const photoSrc = useFilePreview(file);
  const videoSrc = useFilePreview(video);
  const hasPhoto = !!file || (!!dish?.imageUrl && !withoutPhoto);
  return <>
    <Modal title={dish?.name ?? 'Новое блюдо'} className="rs-dish-dialog" onClose={onClose}>
      <form className="rs-dish-editor" onSubmit={event => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const number = (name: string) => values.get(name) ? Number(values.get(name)) : null;
        void op.run(async () => {
          const imageUrl = file ? (await uploadMedia(run, file)).ref : withoutPhoto ? '' : dish?.imageUrl ?? '';
          const clip = video ? await uploadMedia(run, video) : null;
          return run(dish ? 'PATCH' : 'POST', dish ? '/dishes/' + dish.id : '/dishes', {
            name: values.get('name'), categoryId: values.get('categoryId'), description: values.get('description'),
            price: Number(price), weightGrams: number('weightGrams'), imageUrl,
            ...Object.fromEntries(nutrients.map(([key]) => [key, number(key)])),
            ...(available !== dish?.isAvailable ? { isAvailable: available } : {}),
            ...(clip || (existing && publish !== undefined) ? { video: {
              ...(clip ? { mediaRef: clip.ref } : { id: existing?.id }), publish: publish ?? !!existing?.publishedAt,
            }} : {}),
          });
        }, onClose);
      }}>
        <div className="rs-editor-media">
          <label className="rs-photo-picker">
            {photoSrc ? <img src={photoSrc} alt="Основное фото"/> : hasPhoto && dish ? <Media branchId={data.branch.id} reference={dish.imageUrl} alt={dish.name}/> :
              <span><Icon name="image" size={38}/>Добавить фото</span>}
            <input aria-label="Основное фото" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => { setFile(event.target.files?.[0] ?? null); event.target.value = ''; }}/>
            {hasPhoto && <i><Icon name="edit" size={16}/></i>}
          </label>
          <div className="rs-thumbnails">
            {hasPhoto && <div className="rs-cover-mini">{photoSrc ? <img src={photoSrc} alt=""/> : dish && <Media branchId={data.branch.id} reference={dish.imageUrl}/>}
              <IconButton icon="close" label="Убрать основное фото" onClick={() => { setFile(null); setWithoutPhoto(true); }}/>
            </div>}
            {videoSrc ? <video src={videoSrc} muted playsInline controls/> : existing && <Media branchId={data.branch.id} reference={existing.mediaRef} kind="VIDEO"/>}
            <label className="rs-clip-picker"><Icon name="plus" size={16}/>Видео
              <input type="file" aria-label="Добавить видео" accept="video/mp4,video/webm" onChange={event => { setVideo(event.target.files?.[0] ?? null); setPublish(false); event.target.value = ''; }}/></label>
            {video && <IconButton icon="close" label="Убрать видео" onClick={() => { setVideo(null); setPublish(undefined); }}/>}
            {dish && <IconButton icon="grid" label="Все фото и видео" onClick={() => setGallery(true)}/>}
          </div>
          <div className="rs-between"><strong>В продаже</strong><Toggle label="В продаже" checked={available} onChange={() => setAvailable(!available)}/></div>
          <Field label="Описание"><textarea rows={2} name="description" defaultValue={dish?.description} maxLength={600} placeholder="Состав и особенности блюда"/></Field>
        </div>
        <div className="rs-editor-fields">
          <Field label="Название"><input name="name" required minLength={2} maxLength={100} defaultValue={dish?.name} placeholder="Название блюда"/></Field>
          <div className="rs-form-columns">
            <Field label="Категория"><select name="categoryId" required defaultValue={dish?.categoryId ?? data.categories.find(item => item.id === category)?.id ?? data.categories[0]?.id}>{data.categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
            <Field label="Вес порции, г"><input name="weightGrams" type="number" min={1} max={50000} value={weight} onChange={event => setWeight(event.target.value)}/></Field>
            <Field label="Цена блюда, сум"><input name="price" type="number" required min={1} max={10000000} step={1} value={price} onChange={event => setPrice(event.target.value)}/></Field>
            <div className="rs-field"><span>Доставка за порцию</span><button className="rs-fee" type="button" disabled={!onPayment} onClick={onPayment}>{money(delivery)}{onPayment && <Icon name="edit" size={16}/>}</button></div>
          </div>
          <div className="rs-between rs-final-price"><strong>Цена с доставкой</strong><b>{money(Number(price) + delivery)}</b></div>
          <fieldset className="rs-nutrition">
            <legend>Пищевая ценность на порцию{weight ? ' · ' + weight + ' г' : ''}</legend>
            <div>{nutrients.map(([key, label, unit]) => <Field key={key} label={label + ', ' + unit}>
              <input name={key} type="number" min={0} max={key === 'caloriesKcal' ? 999999 : 99999.99} step={key === 'caloriesKcal' ? 1 : 0.01} placeholder="—" defaultValue={dish?.[key] ?? ''}/>
            </Field>)}</div>
          </fieldset>
          <div className="rs-between"><strong>Показывать видео в ленте</strong>
            <Toggle label="Показывать видео в ленте" disabled={!existing && !video} checked={publish ?? !!existing?.publishedAt} onChange={event => setPublish(event.target.checked)}/></div>
        </div>
        <footer><Notice error={op.error}/>{dish && <Button variant="ghost" icon="archive" onClick={() => setArchive(true)}>В архив</Button>}
          <Button variant="outline" onClick={onClose}>Отмена</Button>
          <Button type="submit" disabled={op.busy}>{op.busy ? 'Сохраняем…' : 'Сохранить'}</Button></footer>
      </form>
    </Modal>
    {gallery && dish && <Modal title="Фото и видео" onClose={() => setGallery(false)}>
      <div className="rs-form"><Button variant="outline" icon="plus" onClick={() => setPost('new')}>Добавить медиа</Button>
        {items.map(item => <div key={item.id} className="rs-between">
          <Media branchId={data.branch.id} reference={item.mediaRef} kind={item.mediaType} alt={item.title}/>
          <div><strong>{item.title}</strong><p className="rs-muted">{item.publishedAt ? 'Опубликовано' : 'Черновик'}</p></div>
          {item.publishedAt && item.mediaType === 'VIDEO' && <Button variant="ghost" onClick={() => onPublication(item.id)}>Статистика</Button>}
          <IconButton icon="edit" label={'Изменить ' + item.title} onClick={() => setPost(item)}/>
        </div>)}
      </div>
    </Modal>}
    {dish && (post || relevantDraft) && <EditPublication key={post && post !== 'new' ? post.id : 'new'} dishId={dish.id} data={data} run={run}
      post={post && post !== 'new' ? post : undefined} draft={relevantDraft ?? undefined}
      onClose={() => { setPost(null); clearDraft(); }}/>}
    {archive && dish && <Modal title="Архивировать блюдо?" detail="Оно исчезнет из меню, а записи о покупках сохранятся в истории." onClose={() => setArchive(false)}>
      <div className="rs-form-actions"><Button variant="outline" onClick={() => setArchive(false)}>Отмена</Button>
        <Button disabled={op.busy} onClick={() => { void op.run(() => run('DELETE', '/dishes/' + dish.id), onClose); }}>В архив</Button></div>
      <Notice error={op.error}/>
    </Modal>}
  </>;
}

function Categories({ data, run, onFirst, onClose }: { onFirst?: () => void; data: RestaurantBranchData; run: BranchCommand; onClose: () => void }) {
  const [editing, setEditing] = useState('');
  const op = useOperation();
  const category = data.categories.find(item => item.id === editing);
  return <Modal title={onFirst ? 'Категория первого блюда' : 'Категории меню'} onClose={onClose}>
    <div className="rs-form">
      {data.categories.map(item => <div className="rs-category-row" key={item.id}><span>{item.name}</span>
        <IconButton icon="edit" label={'Переименовать ' + item.name} onClick={() => setEditing(item.id)}/>
        {!data.dishes.some(dish => dish.categoryId === item.id) && <IconButton icon="archive" label={'Удалить пустую категорию ' + item.name} disabled={op.busy}
          onClick={() => { void op.run(() => run('DELETE', '/categories/' + item.id), () => setEditing(''), 'Категория удалена'); }}/>}
      </div>)}
    </div>
    <form key={editing} className="rs-inline-form rs-action-box" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const name = new FormData(form).get('name');
      void op.run(() => run(editing ? 'PATCH' : 'POST', '/categories' + (editing ? '/' + editing : ''), { name }), () => {
        setEditing(''); form.reset(); onFirst?.();
      }, 'Категории обновлены');
    }}>
      <Field label={editing ? 'Новое название' : 'Название категории'}><input name="name" required minLength={2} maxLength={100} defaultValue={category?.name} placeholder="Например, десерты"/></Field>
      <Button type="submit" icon={editing ? 'check' : 'plus'} disabled={op.busy}>{editing ? 'Сохранить' : onFirst ? 'К блюду' : 'Добавить'}</Button>
    </form>
    <Notice error={op.error} success={op.feedback}/>
  </Modal>;
}

function StopDish({ dish, run, onClose }: { dish: RestaurantMenuDish; run: BranchCommand; onClose: () => void }) {
  const op = useOperation();
  return <Modal title="В стоп-лист" detail={dish.name} onClose={onClose}>
    <form className="rs-form" onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const minutes = values.get('minutes');
      void op.run(() => run('POST', '/dishes/' + dish.id + '/availability', {
        available: false, ...(minutes ? { minutes: Number(minutes) } : {}), detail: values.get('detail'),
      }), onClose);
    }}>
      <Field label="Срок"><select name="minutes" defaultValue=""><option value="">До ручного включения</option><option value="30">30 минут</option><option value="120">2 часа</option><option value="1440">24 часа</option></select></Field>
      <Field label="Причина"><input name="detail" maxLength={140} placeholder="Например, закончились продукты"/></Field>
      <Notice error={op.error}/>
      <div className="rs-form-actions"><Button variant="outline" onClick={onClose}>Отмена</Button><Button type="submit" icon="pause" disabled={op.busy}>Остановить продажи</Button></div>
    </form>
  </Modal>;
}
