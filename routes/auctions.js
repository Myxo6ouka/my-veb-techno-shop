const crypto = require('crypto');
const express = require('express');
const { sequelize, Auction, Product, PriceHistory, Order, OrderItem } = require('../models');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { settleAuction } = require('../services/auctionService');
const { computeDrop, nextDropAt, toCents } = require('../utils/auctionMath');

const router = express.Router();

// Просмотр аукционов открыт всем (как каталог). Покупка требует токен, создание и отмена только админ.

const ACTIVE = 'Активен';
const SOLD = 'Продан';
const CANCELLED = 'Отменён';
const FINISHED = 'Завершён';
const MAX_CENTS = 9999999999; // предел DECIMAL(10,2)

// ---------- Вспомогательные функции ----------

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

// Сумма в копейках: число или строка не больше чем с двумя знаками после точки; иначе null
function parseMoney(value) {
  let s;
  if (typeof value === 'number' && Number.isFinite(value)) s = String(value);
  else if (typeof value === 'string') s = value.trim();
  else return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents > 0 && cents <= MAX_CENTS ? cents : null;
}

const money = (cents) => cents / 100;

function normalizeDelivery(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (v === 'самовывоз') return 'Самовывоз';
  if (v === 'курьер' || v === 'доставка курьером') return 'Доставка курьером';
  return null;
}

// Аукцион + товар для ответа. Цена считается «на сейчас»: даже если таймер ещё не сработал,
// покупатель видит актуальную цену.
function auctionView(a, product, now = new Date()) {
  const drop = computeDrop(a, now);
  const next = nextDropAt(a, drop);
  const start = toCents(a.start_price);
  return {
    id: a.id,
    status: a.status,
    product: product ? { id: product.id, name: product.name, image: product.image, quantity: product.quantity } : { id: a.product_id },
    start_price: Number(a.start_price),
    current_price: a.status === ACTIVE ? money(drop.price) : Number(a.current_price),
    min_price: Number(a.min_price),
    price_step: a.price_step == null ? null : Number(a.price_step),
    interval_minutes: a.interval_minutes,
    discount_percent: start > 0 ? Math.round(((start - (a.status === ACTIVE ? drop.price : toCents(a.current_price))) / start) * 1000) / 10 : 0,
    next_drop_at: next,
    next_drop_in_seconds: next ? Math.max(0, Math.ceil((next.getTime() - now.getTime()) / 1000)) : null,
    at_min_price: a.status === ACTIVE ? drop.atMin : null,
    min_price_reached_at: a.min_price_reached_at || null,
    close_at: a.min_price_reached_at ? new Date(new Date(a.min_price_reached_at).getTime() + 30_000) : null,
    close_in_seconds: a.status === ACTIVE && a.min_price_reached_at
      ? Math.max(0, Math.ceil((new Date(a.min_price_reached_at).getTime() + 30_000 - now.getTime()) / 1000))
      : null
  };
}

// ---------- GET /api/auctions ----------
// ?status=Активен (по умолчанию) | Продан | Отменён | Завершён | all
router.get('/', async (req, res) => {
  try {
    const q = typeof req.query.status === 'string' ? req.query.status.trim() : ACTIVE;
    const where = q === 'all' ? {} : { status: [ACTIVE, SOLD, CANCELLED, FINISHED].includes(q) ? q : ACTIVE };

    const list = await Auction.findAll({ where, order: [['id', 'DESC']], limit: 100 });
    const ids = [...new Set(list.map((a) => a.product_id))];
    const products = ids.length ? await Product.findAll({ where: { id: ids } }) : [];
    const byId = new Map(products.map((p) => [p.id, p]));

    const now = new Date();
    res.json(list.map((a) => auctionView(a, byId.get(a.product_id), now)));
  } catch (err) {
    fail(res, err, 'список аукционов');
  }
});

// ---------- GET /api/auctions/:id ----------
router.get('/:id', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id аукциона');
    const a = await Auction.findByPk(id);
    if (!a) throw new HttpError(404, 'Аукцион не найден');
    const product = await Product.findByPk(a.product_id);
    res.json(auctionView(a, product));
  } catch (err) {
    fail(res, err, 'получение аукциона');
  }
});

// ---------- POST /api/auctions ----------  (админ)
// { product_id, min_price, price_step, interval_minutes (по умолчанию 10), start_price (по умолчанию цена товара) }
router.post('/', authenticate, requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const productId = toPositiveInt(body.product_id);
    if (!productId) throw new HttpError(400, 'Укажите product_id товара');

    const minCents = parseMoney(body.min_price);
    if (!minCents) throw new HttpError(400, 'min_price: положительная сумма не более чем с двумя знаками после точки');
    const stepCents = parseMoney(body.price_step);
    if (!stepCents) throw new HttpError(400, 'price_step: положительная сумма не более чем с двумя знаками после точки');

    let interval = 10;
    if (body.interval_minutes !== undefined) {
      interval = toPositiveInt(body.interval_minutes);
      if (!interval || interval > 1440) throw new HttpError(400, 'interval_minutes: целое число от 1 до 1440');
    }

    let startCents = null;
    if (body.start_price !== undefined) {
      startCents = parseMoney(body.start_price);
      if (!startCents) throw new HttpError(400, 'start_price: положительная сумма не более чем с двумя знаками после точки');
    }

    const view = await sequelize.transaction(async (t) => {
      const product = await Product.findByPk(productId, { transaction: t, lock: t.LOCK.UPDATE });
      if (!product) throw new HttpError(404, 'Товар не найден');
      if (product.status === 'Снят с продажи') throw new HttpError(409, 'Товар снят с продажи');

      const exists = await Auction.findOne({ where: { product_id: productId, status: ACTIVE }, transaction: t });
      if (exists) throw new HttpError(409, `У этого товара уже есть активный аукцион №${exists.id}`);

      const start = startCents || toCents(product.price);
      if (start <= minCents) throw new HttpError(400, 'Стартовая цена должна быть больше минимальной');
      if (stepCents > start - minCents) throw new HttpError(400, 'Шаг снижения не может быть больше разницы между стартовой и минимальной ценой');

      const now = new Date();
      const auction = await Auction.create({
        product_id: productId,
        start_price: money(start),
        current_price: money(start),
        min_price: money(minCents),
        price_step: money(stepCents),
        interval_minutes: interval,
        status: ACTIVE,
        last_drop_at: now
      }, { transaction: t });

      // цена товара в каталоге становится стартовой ценой аукциона
      const oldPrice = Number(product.price);
      if (oldPrice !== money(start)) {
        await product.update({ price: money(start) }, { transaction: t });
        await PriceHistory.create({
          product_id: productId,
          old_price: oldPrice,
          new_price: money(start),
          reason: `Аукцион №${auction.id}: старт`,
          changed_at: now
        }, { transaction: t });
      }
      return auctionView(auction, product, now);
    });

    res.status(201).json(view);
  } catch (err) {
    fail(res, err, 'создание аукциона');
  }
});

// ---------- POST /api/auctions/:id/buy ----------  (вошедший пользователь)
// { delivery_method: "Самовывоз" | "Курьер", delivery_address }
// Покупка 1 шт. по текущей цене аукциона. Создаётся заказ (дальше оплата: POST /api/orders/:id/pay).
router.post('/:id/buy', authenticate, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id аукциона');

    const body = req.body || {};
    const delivery = normalizeDelivery(body.delivery_method);
    if (!delivery) throw new HttpError(400, 'Укажите delivery_method: "Самовывоз" или "Курьер"');
    let address = null;
    if (delivery === 'Доставка курьером') {
      address = typeof body.delivery_address === 'string' ? body.delivery_address.trim() : '';
      if (address.length < 5 || address.length > 255) {
        throw new HttpError(400, 'Для доставки курьером укажите адрес (от 5 до 255 символов) в delivery_address');
      }
    }

    const result = await sequelize.transaction(async (t) => {
      // аукцион блокируется: двое одновременно не купят один и тот же товар
      const auction = await Auction.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!auction) throw new HttpError(404, 'Аукцион не найден');
      if (auction.status !== ACTIVE) throw new HttpError(409, `Аукцион уже закрыт (статус: ${auction.status})`);

      const now = new Date();
      await settleAuction(auction, t, now); // цена «на сейчас»

      const product = await Product.findByPk(auction.product_id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!product) throw new HttpError(409, 'Товар аукциона удалён из каталога');
      if (product.quantity < 1) throw new HttpError(409, 'Товара нет в наличии');
      if (product.status === 'Снят с продажи') throw new HttpError(409, 'Товар снят с продажи');

      const price = Number(auction.current_price);

      const order = await Order.create({
        user_id: req.user.id,
        total_amount: price,
        discount_amount: 0,
        delivery_method: delivery,
        delivery_address: address,
        status: 'Новый',
        payment_status: 'Ожидает оплаты',
        pickup_code: delivery === 'Самовывоз' ? `CODE-${crypto.randomInt(1000, 10000)}` : null
      }, { transaction: t });

      await OrderItem.create({ order_id: order.id, product_id: product.id, quantity: 1, final_price: price }, { transaction: t });
      await product.update({ quantity: product.quantity - 1 }, { transaction: t });
      await auction.update({ status: SOLD, finished_at: now }, { transaction: t });

      return {
        message: 'Товар куплен по цене аукциона. Оплатите заказ: POST /api/orders/' + order.id + '/pay',
        auction: auctionView(auction, product, now),
        order: {
          id: order.id,
          status: order.status,
          payment_status: order.payment_status,
          delivery_method: order.delivery_method,
          delivery_address: order.delivery_address || null,
          pickup_code: order.pickup_code || null,
          total_amount: price,
          items: [{ product_id: product.id, name: product.name, quantity: 1, unit_price: price }]
        }
      };
    });

    res.status(201).json(result);
  } catch (err) {
    fail(res, err, 'покупка на аукционе');
  }
});

// ---------- POST /api/auctions/:id/cancel ----------  (админ)
router.post('/:id/cancel', authenticate, requireAdmin, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id аукциона');

    const view = await sequelize.transaction(async (t) => {
      const auction = await Auction.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!auction) throw new HttpError(404, 'Аукцион не найден');
      if (auction.status !== ACTIVE) throw new HttpError(409, `Аукцион уже закрыт (статус: ${auction.status})`);
      const now = new Date();
      await settleAuction(auction, t, now); // фиксируем набежавшие снижения, чтобы цена в каталоге была честной
      await auction.update({ status: CANCELLED, finished_at: now }, { transaction: t });
      const product = await Product.findByPk(auction.product_id, { transaction: t });
      return auctionView(auction, product, now);
    });

    res.json(view);
  } catch (err) {
    fail(res, err, 'отмена аукциона');
  }
});

module.exports = router;