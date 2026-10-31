// Расчёт остаточного ресурса техники (в месяцах) и вероятности отказа.
// Модель простая и прозрачная, все коэффициенты ниже можно менять под свою методику.

// Типовой срок службы по категории (месяцы). Ищем по части названия категории.
const BASE_MONTHS = [
  ['смартфон', 60], ['телефон', 60], ['планшет', 60],
  ['ноутбук', 72], ['видеокарт', 72],
  ['монитор', 96], ['телевизор', 96]
];
const DEFAULT_BASE_MONTHS = 84; // если категория не распознана: 7 лет

// Коэффициент состояния (поле products.state). Ищем по части слова, первое совпадение.
const CONDITIONS = [
  ['как нов', 0.95], ['нов', 1.0], ['отличн', 0.9], ['хорош', 0.75],
  ['удовлетвор', 0.55], ['плох', 0.3]
];
const DEFAULT_CONDITION = 0.7; // состояние не указано или не распознано

function lookup(table, text, fallback) {
  const s = String(text || '').toLowerCase();
  const hit = table.find(([key]) => s.includes(key));
  return hit ? hit[1] : fallback;
}

// Возвращает объект с расчётом или бросает Error с полем status = 422, если не хватает данных
function calcResource(product, categoryName, now = new Date()) {
  const year = Number(product.year_of_issue);
  if (!Number.isInteger(year) || year < 1970 || year > now.getUTCFullYear() + 1) {
    const e = new Error('У товара не указан корректный год выпуска, ресурс посчитать нельзя');
    e.status = 422;
    throw e;
  }

  const base = lookup(BASE_MONTHS, categoryName, DEFAULT_BASE_MONTHS);
  const factor = lookup(CONDITIONS, product.state, DEFAULT_CONDITION);

  // выпуск считаем серединой года (1 июля)
  const age = Math.max(0, (now.getUTCFullYear() - year) * 12 + now.getUTCMonth() - 6);

  const remaining = Math.max(0, Math.round((base - age) * factor));
  const wear = Math.min(1, Math.max(0, 1 - remaining / base)); // износ 0..1
  const failure = Math.round(Math.min(0.95, 0.02 + 0.8 * wear * wear) * 1000) / 1000;

  let verdict = 'Хороший ресурс';
  if (remaining === 0) verdict = 'Ресурс исчерпан';
  else if (remaining < 12) verdict = 'Низкий ресурс (меньше года)';
  else if (remaining < 36) verdict = 'Средний ресурс';

  return {
    age_months: age,
    base_months: base,
    condition_factor: factor,
    remaining_months: remaining,
    wear_percent: Math.round(wear * 1000) / 10,
    probability_of_failure: failure,
    verdict
  };
}

module.exports = { calcResource };