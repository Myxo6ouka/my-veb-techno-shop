const express = require('express');
const { Op } = require('sequelize');
const {
  sequelize, User, Category, Manufacturer, Product, PriceHistory, PriceComplaint,
  Auction, Order, OrderItem, CartItem
} = require('../models');
const { authenticate, requireAdmin } = require('../middleware/auth');

// Управление магазином для администратора. Подключается как app.use('/api/admin', ...).
// Все маршруты: нужен токен и роль admin.
const router = express.Router();
router.use(authenticate, requireAdmin);

// Статусы заказа по порядку. Назад двигаться нельзя; «Выдан» и «Отменён» конечные.
const ORDER_FLOW = ['Новый', 'Принят', 'Собран', 'Доставляется', 'Выдан'];
const CANCELLED = 'Отменён';
const FINAL = ['Выдан', CANCELLED];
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

// целое >= 0 или null
function toNonNegInt(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

// Сумма в копейках (число или строка максимум с двумя знаками после точки), иначе null
function parseMoney(value) {
  let s;
  if (typeof value === 'number' && Number.isFinite(value)) s = String(value);
  else if (typeof value === 'string') s = value.trim();
  else return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents > 0 && cents <= MAX_CENTS ? cents : null;
}

const toCents = (v) => Math.round(Number(v) * 100);
const money = (c) => c / 100;

// страница и размер страницы из query
function paging(query) {
  const page = toPositiveInt(query.page) || 1;
  const limit = Math.min(toPositiveInt(query.limit) || 20, 100);
  return { page, limit, offset: (page - 1) * limit };
}

// строка из query (первое значение) или ''
const qs = (v) => (typeof v === 'string' ? v.trim() : '');

// Подготавливает строку для LIKE: символы % _ \ ищутся как обычные
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);

// boolean из true/false/1/0/"true"/"false", иначе undefined
function toBool(v) {
  if (v === true || v === 1 || v === '1' || v === 'true') return true;
  if (v === false || v === 0 || v === '0' || v === 'false') return false;
  return undefined;
}

// ================= ЗАКАЗЫ =================

async function orderCard(order, t) {
  const rows = await OrderItem.findAll({ where: { order_id: order.id }, order: [['id', 'ASC']], transaction: t });
  const pids = [...new Set(rows.map((r) => r.product_id))];
  const products = pids.length ? await Product.findAll({ where: { id: pids }, transaction: t }) : [];
  const names = new Map(products.map((p) => [p.id, p.name]));
  const user = await User.findByPk(order.user_id, { transaction: t });

  return {
    id: order.id,
    created_at: order.created_at,
    user: { id: order.user_id, email: user ? user.email : null },
    status: order.status,
    delivery_method: order.delivery_method,
    delivery_address: order.delivery_address || null,
    pickup_code: order.pickup_code || null,
    payment_status: order.payment_status,
    payment_method: order.payment_method || null,
    discount_amount: Number(order.discount_amount),
    total_amount: Number(order.total_amount),
    items: rows.map((r) => ({
      product_id: r.product_id,
      name: names.get(r.product_id) || 'Товар удалён',
      quantity: r.quantity,
      unit_price: Number(r.final_price),
      line_total: money(toCents(r.final_price) * r.quantity)
    }))
  };
}

// ---------- GET /api/admin/orders ----------
// ?status= &payment_status= &delivery_method= &user_id= &page= &limit=
router.get('/orders', async (req, res) => {
  try {
    const where = {};
    const status = qs(req.query.status);
    const pay = qs(req.query.payment_status);
    const delivery = qs(req.query.delivery_method);
    if (status) where.status = status;
    if (pay) where.payment_status = pay;
    if (delivery) where.delivery_method = delivery;
    if (req.query.user_id !== undefined) {
      const uid = toPositiveInt(req.query.user_id);
      if (!uid) throw new HttpError(400, 'user_id: целое число больше 0');
      where.user_id = uid;
    }

    const { page, limit, offset } = paging(req.query);
    const { rows, count } = await Order.findAndCountAll({ where, order: [['id', 'DESC']], limit, offset });

    const uids = [...new Set(rows.map((o) => o.user_id))];
    const users = uids.length ? await User.findAll({ where: { id: uids } }) : [];
    const emails = new Map(users.map((u) => [u.id, u.email]));

    res.json({
      page,
      limit,
      total: count,
      pages: Math.max(1, Math.ceil(count / limit)),
      orders: rows.map((o) => ({
        id: o.id,
        created_at: o.created_at,
        user: { id: o.user_id, email: emails.get(o.user_id) || null },
        status: o.status,
        delivery_method: o.delivery_method,
        payment_status: o.payment_status,
        payment_method: o.payment_method || null,
        total_amount: Number(o.total_amount)
      }))
    });
  } catch (err) {
    fail(res, err, 'список заказов (админ)');
  }
});

// ---------- GET /api/admin/orders/:id ----------
router.get('/orders/:id', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id заказа');
    const order = await Order.findByPk(id);
    if (!order) throw new HttpError(404, 'Заказ не найден');
    res.json(await orderCard(order));
  } catch (err) {
    fail(res, err, 'карточка заказа (админ)');
  }
});

// ---------- PATCH /api/admin/orders/:id/status ----------
// { status: "Принят" | "Собран" | "Доставляется" | "Выдан" | "Отменён" }
// Только вперёд по цепочке Новый -> Принят -> Собран -> Доставляется -> Выдан.
// «Отменён» возможен из любого незавершённого статуса: товары возвращаются на склад,
// оплаченный заказ получает статус оплаты «Возврат».
router.patch('/orders/:id/status', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id заказа');

    const body = req.body || {};
    const next = typeof body.status === 'string' ? body.status.trim() : '';
    if (!ORDER_FLOW.includes(next) && next !== CANCELLED) {
      throw new HttpError(400, `status: один из ${[...ORDER_FLOW, CANCELLED].join(', ')}`);
    }

    const view = await sequelize.transaction(async (t) => {
      const order = await Order.findOne({ where: { id }, transaction: t, lock: t.LOCK.UPDATE });
      if (!order) throw new HttpError(404, 'Заказ не найден');
      if (FINAL.includes(order.status)) throw new HttpError(409, `Заказ уже завершён (статус: ${order.status}), изменить нельзя`);
      if (next === order.status) throw new HttpError(409, `Заказ уже имеет статус «${next}»`);

      if (next === CANCELLED) {
        const items = await OrderItem.findAll({ where: { order_id: order.id }, transaction: t });
        const sorted = [...items].sort((a, b) => a.product_id - b.product_id); // одинаковый порядок блокировок
        for (const it of sorted) {
          const product = await Product.findByPk(it.product_id, { transaction: t, lock: t.LOCK.UPDATE });
          if (product) await product.update({ quantity: product.quantity + it.quantity }, { transaction: t });
        }
        const vals = { status: CANCELLED };
        if (order.payment_status === 'Оплачен') vals.payment_status = 'Возврат';
        await order.update(vals, { transaction: t });
      } else {
        const from = ORDER_FLOW.indexOf(order.status);
        const to = ORDER_FLOW.indexOf(next);
        if (from !== -1 && to < from) throw new HttpError(409, `Назад по статусам нельзя: «${order.status}» -> «${next}»`);
        await order.update({ status: next }, { transaction: t });
      }
      return orderCard(order, t);
    });

    res.json(view);
  } catch (err) {
    fail(res, err, 'смена статуса заказа');
  }
});

// ================= ЖАЛОБЫ =================

// ---------- GET /api/admin/complaints ----------
// ?product_id= &page= &limit=  Необработанные жалобы на цену
router.get('/complaints', async (req, res) => {
  try {
    const where = {};
    if (req.query.product_id !== undefined) {
      const pid = toPositiveInt(req.query.product_id);
      if (!pid) throw new HttpError(400, 'product_id: целое число больше 0');
      where.product_id = pid;
    }
    const { page, limit, offset } = paging(req.query);
    const { rows, count } = await PriceComplaint.findAndCountAll({ where, order: [['id', 'DESC']], limit, offset });

    const pids = [...new Set(rows.map((c) => c.product_id))];
    const uids = [...new Set(rows.map((c) => c.user_id))];
    const products = pids.length ? await Product.findAll({ where: { id: pids } }) : [];
    const users = uids.length ? await User.findAll({ where: { id: uids } }) : [];
    const pById = new Map(products.map((p) => [p.id, p]));
    const uById = new Map(users.map((u) => [u.id, u]));

    res.json({
      page,
      limit,
      total: count,
      complaints: rows.map((c) => {
        const p = pById.get(c.product_id);
        const hasMarket = p && p.market_price !== null && p.market_price !== undefined;
        return {
          id: c.id,
          created_at: c.created_at,
          product: p
            ? { id: p.id, name: p.name, price: Number(p.price), market_price: hasMarket ? Number(p.market_price) : null }
            : { id: c.product_id, name: 'Товар удалён' },
          user: { id: c.user_id, email: uById.get(c.user_id) ? uById.get(c.user_id).email : null }
        };
      })
    });
  } catch (err) {
    fail(res, err, 'список жалоб (админ)');
  }
});

// ---------- DELETE /api/admin/complaints/:id ----------
// Отклонить одну жалобу
router.delete('/complaints/:id', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id жалобы');
    const removed = await PriceComplaint.destroy({ where: { id } });
    if (!removed) throw new HttpError(404, 'Жалоба не найдена');
    res.json({ message: 'Жалоба отклонена', id });
  } catch (err) {
    fail(res, err, 'отклонение жалобы');
  }
});

// ---------- DELETE /api/admin/complaints/product/:productId ----------
// Отклонить все жалобы на товар
router.delete('/complaints/product/:productId', async (req, res) => {
  try {
    const pid = toPositiveInt(req.params.productId);
    if (!pid) throw new HttpError(400, 'Некорректный id товара');
    const removed = await PriceComplaint.destroy({ where: { product_id: pid } });
    if (!removed) throw new HttpError(404, 'Жалоб на этот товар нет');
    res.json({ message: 'Жалобы отклонены', product_id: pid, removed });
  } catch (err) {
    fail(res, err, 'отклонение жалоб на товар');
  }
});

// ================= ТОВАРЫ (CRUD) =================

function productView(p) {
  const num = (v) => (v === null || v === undefined ? null : Number(v));
  return {
    id: p.id,
    category_id: p.category_id,
    manufacturer_id: p.manufacturer_id,
    name: p.name,
    description: p.description || null,
    price: Number(p.price),
    market_price: num(p.market_price),
    year_of_issue: p.year_of_issue === undefined ? null : p.year_of_issue,
    state: p.state || null,
    image: p.image || null,
    quantity: p.quantity,
    status: p.status || null,
    used: Boolean(p.used),
    remaining_service_life: num(p.remaining_service_life),
    probability_of_failure: num(p.probability_of_failure)
  };
}

// Проверяет и очищает поля товара. isCreate=true: обязательны name, category_id, manufacturer_id, price.
// Возвращает объект только с переданными и корректными полями (цены в рублях, не в копейках).
function cleanProduct(body, isCreate) {
  const out = {};
  const has = (k) => body[k] !== undefined;

  if (isCreate || has('name')) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 255) throw new HttpError(400, 'name: от 2 до 255 символов');
    out.name = name;
  }
  for (const k of ['category_id', 'manufacturer_id']) {
    if (isCreate || has(k)) {
      const v = toPositiveInt(body[k]);
      if (!v) throw new HttpError(400, `${k}: целое число больше 0`);
      out[k] = v;
    }
  }
  if (isCreate || has('price')) {
    const c = parseMoney(body.price);
    if (!c) throw new HttpError(400, 'price: положительная сумма не более чем с двумя знаками после точки');
    out.price = money(c);
  }
  if (has('market_price')) {
    if (body.market_price === null) out.market_price = null;
    else {
      const c = parseMoney(body.market_price);
      if (!c) throw new HttpError(400, 'market_price: положительная сумма (или null, чтобы очистить)');
      out.market_price = money(c);
    }
  }
  if (has('description')) {
    if (body.description !== null && (typeof body.description !== 'string' || body.description.length > 5000)) {
      throw new HttpError(400, 'description: текст до 5000 символов');
    }
    out.description = body.description === null ? null : body.description.trim();
  }
  if (has('year_of_issue')) {
    if (body.year_of_issue === null) out.year_of_issue = null;
    else {
      const y = toPositiveInt(body.year_of_issue);
      if (!y || y < 1970 || y > new Date().getUTCFullYear() + 1) throw new HttpError(400, 'year_of_issue: год от 1970 до следующего года (или null)');
      out.year_of_issue = y;
    }
  }
  for (const [k, max] of [['state', 100], ['status', 50], ['image', 255]]) {
    if (has(k)) {
      if (body[k] === null) out[k] = null;
      else if (typeof body[k] !== 'string' || body[k].trim().length > max) throw new HttpError(400, `${k}: строка до ${max} символов (или null)`);
      else out[k] = body[k].trim() || null;
    }
  }
  if (has('quantity')) {
    const q = toNonNegInt(body.quantity);
    if (q === null || q > 100000) throw new HttpError(400, 'quantity: целое число от 0 до 100000');
    out.quantity = q;
  }
  if (has('used')) {
    const b = toBool(body.used);
    if (b === undefined) throw new HttpError(400, 'used: true или false');
    out.used = b;
  }
  return out;
}

async function checkRefs(fields, t) {
  if (fields.category_id !== undefined && !(await Category.findByPk(fields.category_id, { transaction: t }))) {
    throw new HttpError(400, 'Категория с таким category_id не найдена');
  }
  if (fields.manufacturer_id !== undefined && !(await Manufacturer.findByPk(fields.manufacturer_id, { transaction: t }))) {
    throw new HttpError(400, 'Производитель с таким manufacturer_id не найден');
  }
}

// ---------- GET /api/admin/products ----------
// ?search= &category_id= &manufacturer_id= &used=true|false &page= &limit=
// В отличие от публичного каталога показывает все товары, в том числе с нулевым остатком.
router.get('/products', async (req, res) => {
  try {
    const where = {};
    const search = qs(req.query.search);
    if (search) where.name = { [Op.like]: `%${likeEscape(search.slice(0, 100))}%` };
    for (const k of ['category_id', 'manufacturer_id']) {
      if (req.query[k] !== undefined) {
        const v = toPositiveInt(req.query[k]);
        if (!v) throw new HttpError(400, `${k}: целое число больше 0`);
        where[k] = v;
      }
    }
    if (req.query.used !== undefined) {
      const b = toBool(req.query.used);
      if (b === undefined) throw new HttpError(400, 'used: true или false');
      where.used = b;
    }
    const { page, limit, offset } = paging(req.query);
    const { rows, count } = await Product.findAndCountAll({ where, order: [['id', 'DESC']], limit, offset });
    res.json({ page, limit, total: count, pages: Math.max(1, Math.ceil(count / limit)), products: rows.map(productView) });
  } catch (err) {
    fail(res, err, 'список товаров (админ)');
  }
});

// ---------- GET /api/admin/products/:id ----------
router.get('/products/:id', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id товара');
    const p = await Product.findByPk(id);
    if (!p) throw new HttpError(404, 'Товар не найден');
    res.json(productView(p));
  } catch (err) {
    fail(res, err, 'карточка товара (админ)');
  }
});

// ---------- POST /api/admin/products ----------
// { name, category_id, manufacturer_id, price, [market_price, description, year_of_issue, state, image, quantity, status, used] }
router.post('/products', async (req, res) => {
  try {
    const fields = cleanProduct(req.body || {}, true);
    const product = await sequelize.transaction(async (t) => {
      await checkRefs(fields, t);
      if (fields.quantity === undefined) fields.quantity = 0;
      if (fields.status === undefined) fields.status = 'В наличии';
      return Product.create(fields, { transaction: t });
    });
    res.status(201).json(productView(product));
  } catch (err) {
    fail(res, err, 'добавление товара');
  }
});

// ---------- PATCH /api/admin/products/:id ----------
// Любые поля из списка выше (передаются только те, что меняются).
// Изменение цены пишется в историю цен. Пока у товара активный аукцион, цену менять нельзя.
router.patch('/products/:id', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id товара');

    const body = req.body || {};
    const fields = cleanProduct(body, false);
    if (Object.keys(fields).length === 0) throw new HttpError(400, 'Передайте хотя бы одно изменяемое поле');

    const result = await sequelize.transaction(async (t) => {
      const product = await Product.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!product) throw new HttpError(404, 'Товар не найден');
      await checkRefs(fields, t);

      const priceChanged = fields.price !== undefined && toCents(fields.price) !== toCents(product.price);
      if (priceChanged) {
        const active = await Auction.findOne({ where: { product_id: id, status: 'Активен' }, transaction: t });
        if (active) throw new HttpError(409, `Цену ведёт активный аукцион №${active.id}. Сначала отмените его`);
      }

      const oldPrice = Number(product.price);
      await product.update(fields, { transaction: t });

      if (priceChanged) {
        await PriceHistory.create({
          product_id: id,
          old_price: oldPrice,
          new_price: fields.price,
          reason: 'Изменено администратором',
          changed_at: new Date()
        }, { transaction: t });
      }
      return product;
    });

    res.json(productView(result));
  } catch (err) {
    fail(res, err, 'изменение товара');
  }
});

// ---------- DELETE /api/admin/products/:id ----------
// Удаляет товар вместе с его историей цен, жалобами, аукционами и позициями в корзинах.
// Если товар уже есть в заказах, удалить нельзя (409): история заказов должна сохраниться.
// В этом случае поставьте quantity = 0 и status = "Снят с продажи" через PATCH.
router.delete('/products/:id', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id товара');

    await sequelize.transaction(async (t) => {
      const product = await Product.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!product) throw new HttpError(404, 'Товар не найден');

      const inOrders = await OrderItem.findOne({ where: { product_id: id }, transaction: t });
      if (inOrders) {
        throw new HttpError(409, 'Этот товар есть в заказах, поэтому удалить его нельзя. Снимите его с продажи: он пропадёт из каталога, а история заказов сохранится.');
      }

      await CartItem.destroy({ where: { product_id: id }, transaction: t });
      await PriceComplaint.destroy({ where: { product_id: id }, transaction: t });
      await Auction.destroy({ where: { product_id: id }, transaction: t });
      await PriceHistory.destroy({ where: { product_id: id }, transaction: t });
      await product.destroy({ transaction: t });
    });

    res.json({ message: 'Товар удалён', id });
  } catch (err) {
    fail(res, err, 'удаление товара');
  }
});

module.exports = router;