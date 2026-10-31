const express = require('express');
const { sequelize, PriceComplaint, Product, PriceHistory, Auction } = require('../models');
const { authenticate, requireAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

// Сколько разных пользователей должны пожаловаться на цену, чтобы система сама её пересмотрела
const THRESHOLD = 3;
// На сколько процентов снижаем цену при пересмотре (но не ниже рыночной)
const DROP_PERCENT = 5;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(res, err, action) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ message: err.message });
  }
  console.error(`Ошибка (${action}):`, err);
  return res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
}

function toPositiveInt(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

const toCents = (v) => Math.round(Number(v) * 100);

// ---------- POST /api/complaints ----------
// { product_id }  Жалоба «цена завышена». Одна жалоба от пользователя на товар.
// Когда набирается THRESHOLD жалоб, цена автоматически снижается на DROP_PERCENT %,
// но не ниже рыночной (products.market_price); изменение пишется в историю цен,
// обработанные жалобы удаляются.
router.post('/', async (req, res) => {
  try {
    const body = req.body || {};
    const productId = toPositiveInt(body.product_id);
    if (!productId) throw new HttpError(400, 'Укажите product_id товара');

    const result = await sequelize.transaction(async (t) => {
      // товар блокируется: жалобы на один товар обрабатываются по очереди
      const product = await Product.findByPk(productId, { transaction: t, lock: t.LOCK.UPDATE });
      if (!product) throw new HttpError(404, 'Товар не найден');

      const price = toCents(product.price);
      const hasMarket = product.market_price !== null && product.market_price !== undefined;
      const market = hasMarket ? toCents(product.market_price) : null;
      if (hasMarket && price <= market) {
        throw new HttpError(409, 'Цена товара не выше рыночной, жалоба не принята');
      }

      const dup = await PriceComplaint.findOne({ where: { product_id: productId, user_id: req.user.id }, transaction: t });
      if (dup) throw new HttpError(409, 'Вы уже подавали жалобу на цену этого товара');

      await PriceComplaint.create({ product_id: productId, user_id: req.user.id }, { transaction: t });
      const all = await PriceComplaint.findAll({ where: { product_id: productId }, transaction: t });
      const count = all.length;

      const out = {
        message: 'Жалоба принята',
        complaints_count: count,
        threshold: THRESHOLD,
        price_changed: false,
        price: money(price)
      };

      if (count >= THRESHOLD && hasMarket) {
        const active = await Auction.findOne({ where: { product_id: productId, status: 'Активен' }, transaction: t });
        if (active) {
          out.note = `Цену товара ведёт аукцион №${active.id}, автоматический пересмотр не выполнен`;
        } else {
          const newPrice = Math.max(market, Math.round((price * (100 - DROP_PERCENT)) / 100));
          await product.update({ price: money(newPrice) }, { transaction: t });
          await PriceHistory.create({
            product_id: productId,
            old_price: money(price),
            new_price: money(newPrice),
            reason: `Жалобы пользователей (${count})`,
            changed_at: new Date()
          }, { transaction: t });
          await PriceComplaint.destroy({ where: { product_id: productId }, transaction: t }); // жалобы обработаны
          out.message = 'Жалоба принята. Набралось достаточно жалоб: цена товара снижена';
          out.price_changed = true;
          out.old_price = money(price);
          out.price = money(newPrice);
          out.complaints_count = 0;
        }
      }
      return out;
    });

    res.status(201).json(result);
  } catch (err) {
    fail(res, err, 'подача жалобы');
  }
});

function money(c) {
  return c / 100;
}

// ---------- GET /api/complaints ----------
// Мои жалобы (ещё не обработанные)
router.get('/', async (req, res) => {
  try {
    const mine = await PriceComplaint.findAll({ where: { user_id: req.user.id }, order: [['id', 'DESC']], limit: 100 });
    const ids = [...new Set(mine.map((c) => c.product_id))];
    const products = ids.length ? await Product.findAll({ where: { id: ids } }) : [];
    const byId = new Map(products.map((p) => [p.id, p]));
    res.json(mine.map((c) => ({
      id: c.id,
      created_at: c.created_at,
      product_id: c.product_id,
      product_name: byId.get(c.product_id) ? byId.get(c.product_id).name : 'Товар удалён'
    })));
  } catch (err) {
    fail(res, err, 'мои жалобы');
  }
});

// ---------- GET /api/complaints/summary ----------  (админ)
// Сводка: по каким товарам есть необработанные жалобы, их число, цена и рыночная цена
router.get('/summary', requireAdmin, async (req, res) => {
  try {
    const all = await PriceComplaint.findAll({ order: [['id', 'ASC']] });
    const counts = new Map();
    for (const c of all) counts.set(c.product_id, (counts.get(c.product_id) || 0) + 1);

    const ids = [...counts.keys()];
    const products = ids.length ? await Product.findAll({ where: { id: ids } }) : [];
    const rows = products.map((p) => {
      const hasMarket = p.market_price !== null && p.market_price !== undefined;
      return {
        product_id: p.id,
        name: p.name,
        complaints: counts.get(p.id),
        price: Number(p.price),
        market_price: hasMarket ? Number(p.market_price) : null,
        over_market_percent: hasMarket && Number(p.market_price) > 0
          ? Math.round(((Number(p.price) - Number(p.market_price)) / Number(p.market_price)) * 1000) / 10
          : null
      };
    }).sort((a, b) => b.complaints - a.complaints);

    res.json({ threshold: THRESHOLD, products: rows });
  } catch (err) {
    fail(res, err, 'сводка жалоб');
  }
});

module.exports = router;