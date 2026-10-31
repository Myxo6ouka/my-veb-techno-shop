const express = require('express');
const { Product, Category } = require('../models');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { calcResource } = require('../utils/resource');
const { recalcAll } = require('../services/resourceService');

const router = express.Router();

function toPositiveInt(value) {
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

// ---------- GET /api/products/:id/resource ----------  (открыт всем)
// Расчёт остаточного ресурса товара. Ничего не записывает, только считает.
router.get('/products/:id/resource', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ message: 'Некорректный id товара' });

    const product = await Product.findByPk(id);
    if (!product) return res.status(404).json({ message: 'Товар не найден' });

    const category = await Category.findByPk(product.category_id);
    const r = calcResource(product, category ? category.name : '', new Date());

    res.json({
      product_id: product.id,
      name: product.name,
      used: Boolean(product.used),
      year_of_issue: product.year_of_issue,
      state: product.state || null,
      category: category ? category.name : null,
      ...r
    });
  } catch (err) {
    if (err.status === 422) return res.status(422).json({ message: err.message });
    console.error('Ошибка (расчёт ресурса):', err);
    res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

// ---------- POST /api/resource/recalculate ----------  (админ)
// Пересчитать и сохранить ресурс всех б/у товаров (то же делает планировщик раз в сутки)
router.post('/resource/recalculate', authenticate, requireAdmin, async (req, res) => {
  try {
    const r = await recalcAll();
    res.json({ message: 'Ресурс б/у товаров пересчитан', ...r });
  } catch (err) {
    console.error('Ошибка (пересчёт ресурса):', err);
    res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

module.exports = router;