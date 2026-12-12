const express = require('express');
const { Op, fn, col } = require('sequelize');
const { Product, Category, Manufacturer } = require('../models');

const router = express.Router();

const DEFAULT_LIMIT = 12; // товаров на странице по умолчанию
const MAX_LIMIT = 50;     // больше за один запрос отдавать нельзя

// Допустимые варианты сортировки (белый список: произвольное поле из запроса в ORDER не попадает)
const SORTS = {
  price_asc: [['price', 'ASC']],
  price_desc: [['price', 'DESC']],
  name_asc: [['name', 'ASC']],
  year_desc: [['year_of_issue', 'DESC']],
  newest: [['id', 'DESC']]
};

// ---------- Вспомогательные функции разбора параметров ----------

// параметр передан и не пустой
const has = (v) => v !== undefined && String(v).trim() !== '';

// такой вариант сортировки есть в белом списке (hasOwnProperty, иначе "constructor" и т.п. пройдут проверку)
const isSort = (v) => Object.prototype.hasOwnProperty.call(SORTS, v);

// целое число > 0 или null
function toPositiveInt(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// цена: число >= 0 или null
function toPrice(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// "true"/"1" -> true, "false"/"0" -> false, иначе null
function toBool(value) {
  const v = String(value).trim().toLowerCase();
  if (v === 'true' || v === '1') return true;
  if (v === 'false' || v === '0') return false;
  return null;
}

// список id через запятую: "1,2,3" -> [1,2,3]; при ошибке null
function toIdList(value) {
  const parts = String(value).split(',').map((s) => s.trim());
  const ids = parts.map(toPositiveInt);
  return ids.length && ids.every((id) => id !== null) ? ids : null;
}

// экранирование символов %, _ и \ в строке поиска, чтобы они искались как обычные символы
const escapeLike = (s) => s.replace(/[\\%_]/g, '\\$&');

// количество товаров по полю (category_id / manufacturer_id) -> Map(id -> count)
async function countByField(field) {
  const rows = await Product.findAll({
    attributes: [field, [fn('COUNT', col('id')), 'count']],
    group: [field],
    raw: true
  });
  return new Map(rows.map((r) => [r[field], Number(r.count)]));
}

// ---------- GET /api/categories ----------
// Список категорий с количеством товаров в каждой
router.get('/categories', async (req, res) => {
  try {
    const [categories, counts] = await Promise.all([
      Category.findAll({ order: [['name', 'ASC']] }),
      countByField('category_id')
    ]);
    res.json(categories.map((c) => ({ ...c.toJSON(), products_count: counts.get(c.id) || 0 })));
  } catch (err) {
    console.error('Ошибка получения категорий:', err);
    res.status(500).json({ message: 'Ошибка сервера' });
  }
});

// ---------- GET /api/manufacturers ----------
// Список производителей (брендов) с количеством товаров
router.get('/manufacturers', async (req, res) => {
  try {
    const [items, counts] = await Promise.all([
      Manufacturer.findAll({ order: [['name', 'ASC']] }),
      countByField('manufacturer_id')
    ]);
    res.json(items.map((m) => ({ ...m.toJSON(), products_count: counts.get(m.id) || 0 })));
  } catch (err) {
    console.error('Ошибка получения производителей:', err);
    res.status(500).json({ message: 'Ошибка сервера' });
  }
});

// Условие «товар не снят с продажи» (пустой статус тоже считается обычным товаром)
const ON_SALE = { [Op.or]: [{ [Op.is]: null }, { [Op.ne]: 'Снят с продажи' }] };

// ---------- GET /api/products ----------
// Список товаров с поиском, фильтрами, сортировкой и постраничным выводом.
// Параметры (все необязательные):
//   search        поиск по названию (часть слова, регистр не важен)
//   category      id категории или список через запятую: 1  или  1,3
//   manufacturer  id производителя или список через запятую
//   min_price     минимальная цена
//   max_price     максимальная цена
//   used          true  только б/у,  false  только новые
//   in_stock      true  только товары в наличии (quantity > 0)
//   sort          price_asc | price_desc | name_asc | year_desc | newest
//   page          номер страницы (с 1)
//   limit         товаров на странице (по умолчанию 12, максимум 50)
router.get('/products', async (req, res) => {
  try {
    const q = req.query;
    // снятые с продажи товары покупателям не показываем
    const where = { status: ON_SALE };

    // поиск по названию
    if (has(q.search)) {
      const text = String(q.search).trim().slice(0, 100);
      where.name = { [Op.like]: `%${escapeLike(text)}%` };
    }

    // категория
    if (has(q.category)) {
      const ids = toIdList(q.category);
      if (!ids) return res.status(400).json({ message: 'Параметр category: укажите id категории (или список через запятую)' });
      where.category_id = ids.length === 1 ? ids[0] : { [Op.in]: ids };
    }

    // производитель
    if (has(q.manufacturer)) {
      const ids = toIdList(q.manufacturer);
      if (!ids) return res.status(400).json({ message: 'Параметр manufacturer: укажите id производителя (или список через запятую)' });
      where.manufacturer_id = ids.length === 1 ? ids[0] : { [Op.in]: ids };
    }

    // диапазон цен
    const min = has(q.min_price) ? toPrice(q.min_price) : undefined;
    const max = has(q.max_price) ? toPrice(q.max_price) : undefined;
    if (min === null) return res.status(400).json({ message: 'Параметр min_price должен быть числом не меньше 0' });
    if (max === null) return res.status(400).json({ message: 'Параметр max_price должен быть числом не меньше 0' });
    if (min !== undefined && max !== undefined && min > max) {
      return res.status(400).json({ message: 'min_price не может быть больше max_price' });
    }
    if (min !== undefined || max !== undefined) {
      where.price = {};
      if (min !== undefined) where.price[Op.gte] = min;
      if (max !== undefined) where.price[Op.lte] = max;
    }

    // новые / б/у
    if (has(q.used)) {
      const used = toBool(q.used);
      if (used === null) return res.status(400).json({ message: 'Параметр used: true или false' });
      where.used = used;
    }

    // только в наличии
    if (has(q.in_stock)) {
      const inStock = toBool(q.in_stock);
      if (inStock === null) return res.status(400).json({ message: 'Параметр in_stock: true или false' });
      where.quantity = inStock ? { [Op.gt]: 0 } : 0;
    }

    // сортировка (+ id как вторая сортировка, чтобы страницы не «прыгали»)
    if (has(q.sort) && !isSort(q.sort)) {
      return res.status(400).json({ message: `Параметр sort: один из ${Object.keys(SORTS).join(', ')}` });
    }
    const order = [...(has(q.sort) ? SORTS[q.sort] : []), ['id', 'ASC']];

    // постраничный вывод
    let page = 1;
    let limit = DEFAULT_LIMIT;
    if (has(q.page)) {
      page = toPositiveInt(q.page);
      if (!page) return res.status(400).json({ message: 'Параметр page: целое число от 1' });
    }
    if (has(q.limit)) {
      limit = toPositiveInt(q.limit);
      if (!limit) return res.status(400).json({ message: 'Параметр limit: целое число от 1' });
      limit = Math.min(limit, MAX_LIMIT);
    }

    const { count, rows } = await Product.findAndCountAll({
      where,
      include: [
        { model: Category, attributes: ['id', 'name'] },
        { model: Manufacturer, attributes: ['id', 'name'] }
      ],
      order,
      limit,
      offset: (page - 1) * limit
    });

    res.json({
      total: count,
      page,
      limit,
      pages: Math.ceil(count / limit),
      items: rows
    });
  } catch (err) {
    console.error('Ошибка получения товаров:', err);
    res.status(500).json({ message: 'Ошибка сервера' });
  }
});

// ---------- GET /api/products/:id ----------
// Один товар с категорией и производителем
router.get('/products/:id', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ message: 'Некорректный id товара' });

    const product = await Product.findByPk(id, { include: [Category, Manufacturer] });
    if (!product) return res.status(404).json({ message: 'Товар не найден' });

    res.json(product);
  } catch (err) {
    console.error('Ошибка получения товара:', err);
    res.status(500).json({ message: 'Ошибка сервера' });
  }
});

// ---------- GET /api/suggest?q=...&limit=6 ----------
// Подсказки для поиска: начало названия, начало любого слова, часть слова,
// а если ничего не нашлось, то слова с опечаткой (1-2 буквы).
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').trim();

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[a.length][b.length];
}

router.get('/suggest', async (req, res) => {
  try {
    const q = norm(req.query.q).slice(0, 50);
    if (!q) return res.json([]);
    const limit = Math.min(toPositiveInt(req.query.limit) || 6, 10);

    const rows = await Product.findAll({ where: { status: ON_SALE }, attributes: ['id', 'name', 'price', 'image'], raw: true });
    const maxDist = q.length >= 6 ? 2 : q.length >= 3 ? 1 : 0;   // сколько опечаток допускаем
    const scored = [];

    for (const r of rows) {
      const name = norm(r.name);
      const words = name.split(/[\s\-\/(),.]+/).filter(Boolean);
      let score = null;

      if (name.startsWith(q)) score = 0;
      else if (words.some((w) => w.startsWith(q))) score = 1;
      else if (name.includes(q)) score = 2;
      else if (maxDist > 0) {
        let best = editDistance(q, name.slice(0, q.length));
        for (const w of words) {
          best = Math.min(best, editDistance(q, w), editDistance(q, w.slice(0, q.length)));
        }
        if (best <= maxDist) score = 3 + best;
      }
      if (score !== null) scored.push({ score, r });
    }

    scored.sort((a, b) => a.score - b.score || a.r.name.length - b.r.name.length);
    res.json(scored.slice(0, limit).map((x) => x.r));
  } catch (err) {
    console.error('Ошибка подсказок поиска:', err);
    res.status(500).json({ message: 'Ошибка сервера' });
  }
});

module.exports = router;