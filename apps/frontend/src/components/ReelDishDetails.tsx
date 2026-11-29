import { useId, type CSSProperties } from 'react';
import type { Dish } from '@uzbite/shared';
import { useApp } from '../context/AppContext';
import { catalogCategoryLabel } from '../lib/discovery';
import { money, useCopy } from './AccountPrimitives';

export function ReelDishDetails({ dish, canOrder }: { dish: Dish; canOrder: boolean }) {
  const { language } = useApp();
  const c = useCopy();
  const nutritionTitleId = useId();
  const rows: [string, string][] = [];

  if (dish.weightGrams != null) rows.push([c('Вес порции', 'Porsiya vazni', 'Serving weight'), `${dish.weightGrams} ${c('г', 'g', 'g')}`]);
  if (dish.volumeMl != null) rows.push([c('Объём', 'Hajm', 'Volume'), `${dish.volumeMl} ${c('мл', 'ml', 'ml')}`]);
  if (dish.piecesPerPortion != null) rows.push([c('Количество в порции', 'Porsiyadagi soni', 'Pieces per serving'), `${dish.piecesPerPortion} ${c('шт.', 'dona', 'pcs')}`]);
  if (dish.diameterCm != null) rows.push([c('Диаметр', 'Diametr', 'Diameter'), `${dish.diameterCm} ${c('см', 'sm', 'cm')}`]);
  if (!rows.length) rows.push([c('Размер порции', 'Porsiya hajmi', 'Serving size'), c('Не указан', 'Ko‘rsatilmagan', 'Not specified')]);

  rows.push(
    [c('Категория', 'Toifa', 'Category'), catalogCategoryLabel(dish.catalogCategory ?? 'OTHER', language)],
    [c('Цена', 'Narx', 'Price'), money(dish.price, language)],
    [c('Доступность', 'Holat', 'Availability'), canOrder ? c('Можно заказать', 'Buyurtma berish mumkin', 'Available') : c('Сейчас недоступно', 'Hozir mavjud emas', 'Currently unavailable')],
  );

  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 0 });
  const grams = c('г', 'g', 'g');
  const macros = [dish.proteinGrams, dish.fatGrams, dish.carbsGrams];
  const macroTotal = macros.every(value => value != null && value >= 0) ? macros.reduce<number>((sum, value) => sum + (value ?? 0), 0) : 0;
  const nutrition = [
    { key: 'calories', label: c('Калории', 'Kaloriya', 'Calories'), value: dish.caloriesKcal, unit: c('ккал', 'kkal', 'kcal') },
    { key: 'protein', label: c('Белки', 'Oqsillar', 'Protein'), value: dish.proteinGrams, unit: grams },
    { key: 'fat', label: c('Жиры', 'Yog‘lar', 'Fat'), value: dish.fatGrams, unit: grams },
    { key: 'carbs', label: c('Углеводы', 'Uglevodlar', 'Carbs'), value: dish.carbsGrams, unit: grams },
  ];

  return <>
    <table className="reel-dish-specs" aria-label={c('Информация о блюде', 'Taom haqida ma’lumot', 'Dish information')}>
      <tbody>
        {rows.map(([label, value]) => <tr key={label}>
          <th scope="row">{label}</th>
          <td>{value}</td>
        </tr>)}
      </tbody>
    </table>
    <section className="reel-nutrition" aria-labelledby={nutritionTitleId}>
      <h3 id={nutritionTitleId}>{c('Пищевая ценность на порцию', 'Bir porsiyaning ozuqaviy qiymati', 'Nutrition per serving')}</h3>
      <dl className="reel-nutrition-grid">
        {nutrition.map(({ key, label, value, unit }) => {
          const share = key !== 'calories' && value != null && macroTotal > 0 ? value / macroTotal : undefined;
          return <div key={key} className="reel-nutrition-item" data-nutrient={key} data-meter={value == null ? 'missing' : share === undefined ? 'value' : 'share'}>
            <dt>{label}</dt>
            <dd className="reel-nutrition-meter" style={share === undefined ? undefined : { '--nutrient-share': `${share * 100}%` } as CSSProperties}>
              {value == null ? <>
                <strong aria-hidden="true">—</strong>
                <span className="sr-only">{c('Не указано', 'Ko‘rsatilmagan', 'Not provided')}</span>
              </> : <div className="reel-nutrition-value"><strong>{number.format(value)}</strong><small>{unit}</small></div>}
              {share !== undefined && <span className="sr-only">{c(`${percent.format(share)} от массы БЖУ`, `BJU vaznidagi ulushi ${percent.format(share)}`, `${percent.format(share)} of macronutrients by weight`)}</span>}
            </dd>
          </div>;
        })}
      </dl>
      {macroTotal > 0 && <small className="reel-nutrition-note">{c('Дуги БЖУ показывают доли по массе.', 'Yoylar BJU tarkibidagi vazn ulushlarini ko‘rsatadi.', 'Macro arcs show shares by weight.')}</small>}
    </section>
  </>;
}
