const { Product, Category } = require('../models');
const { calcResource } = require('../utils/resource');

// Пересчитывает ресурс всех б/у товаров и записывает в products.remaining_service_life
// и products.probability_of_failure. Возвращает { updated, skipped }.
async function recalcAll(now = new Date()) {
  const cats = await Category.findAll();
  const names = new Map(cats.map((c) => [c.id, c.name]));
  const products = await Product.findAll({ where: { used: true } });

  let updated = 0;
  let skipped = 0;
  for (const p of products) {
    try {
      const r = calcResource(p, names.get(p.category_id), now);
      if (p.remaining_service_life !== r.remaining_months || Number(p.probability_of_failure) !== r.probability_of_failure) {
        await p.update({
          remaining_service_life: r.remaining_months,
          probability_of_failure: r.probability_of_failure
        });
      }
      updated++;
    } catch (err) {
      if (err.status === 422) skipped++; // нет года выпуска
      else console.error(`Товар №${p.id}: ошибка расчёта ресурса:`, err);
    }
  }
  return { updated, skipped };
}

module.exports = { recalcAll };