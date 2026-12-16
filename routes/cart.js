const express = require('express');
const { sequelize, Cart, CartItem, Product, PromoCode } = require('../models');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// Все маршруты корзины доступны только вошедшим пользователям (нужен токен).
// Корзина всегда определяется по req.user.id из токена, поэтому чужую корзину открыть нельзя.
router.use(authenticate);

const MAX_QUANTITY = 99; // максимум штук одного товара в корзине

// ---------- Вспомогательные функции ----------

// Ошибка с HTTP-кодом: бросаем её там, где нашли проблему, а ответ отправляет fail()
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

// целое число > 0 или null. Принимает число или строку из цифр ("5"), всё остальное отклоняет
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

// Деньги считаем в копейках (целые числа), чтобы не накапливать ошибки дробных чисел
const toCents = (value) => Math.round(Number(value) * 100);
const money = (cents) => cents / 100;

// Почему промокод нельзя использовать (или null, если можно)
function promoProblem(promo) {
  if (new Date(promo.expiration_date) <= new Date()) return 'Срок действия промокода истёк';
  if (promo.usage_limit <= 0) return 'Лимит использований промокода исчерпан';
  return null;
}

// Можно ли держать в корзине столько штук товара
function checkStock(product, wanted, alreadyInCart = 0) {
  if (product.status === 'Снят с продажи') throw new HttpError(409, 'Товар снят с продажи');
  const limit = Math.min(product.quantity, MAX_QUANTITY);
  if (limit <= 0) throw new HttpError(409, 'Товара нет в наличии');
  if (wanted > limit) {
    throw new HttpError(409, `Можно не более ${limit} шт. этого товара (в корзине уже ${alreadyInCart})`);
  }
}

// Выполняет work(cart, t) в транзакции. Корзина пользователя создаётся, если её ещё нет,
// и блокируется до конца транзакции: два одновременных запроса не перемешают данные.
function withCart(userId, work) {
  return sequelize.transaction(async (t) => {
    const [found] = await Cart.findOrCreate({
      where: { user_id: userId },
      defaults: { user_id: userId },
      transaction: t
    });
    const cart = await Cart.findByPk(found.id, { transaction: t, lock: t.LOCK.UPDATE });
    return work(cart, t);
  });
}

// Собирает ответ: позиции, суммы и применённый промокод.
// Активные позиции корзины это строки cart_items, у которых order_id пустой
// (после оформления заказа позиция привязывается к заказу и из корзины пропадает).
async function buildCart(cart, t) {
  const rows = await CartItem.findAll({
    where: { cart_id: cart.id, order_id: null },
    include: [Product],
    order: [['id', 'ASC']],
    transaction: t
  });

  let subtotal = 0;
  let itemsCount = 0;
  const items = [];

  for (const row of rows) {
    const product = row.Product;
    if (!product) continue;

    // цена в корзине всегда актуальная: если цена товара изменилась, обновляем строку
    if (toCents(row.price) !== toCents(product.price)) {
      await row.update({ price: product.price }, { transaction: t });
    }

    const unit = toCents(product.price);
    const line = unit * row.quantity;
    subtotal += line;
    itemsCount += row.quantity;

    items.push({
      id: row.id,
      product_id: product.id,
      name: product.name,
      image: product.image,
      unit_price: money(unit),
      quantity: row.quantity,
      line_total: money(line),
      // снятый с продажи товар показываем как отсутствующий
      stock: product.status === 'Снят с продажи' ? 0 : product.quantity,
      available: product.status !== 'Снят с продажи' && product.quantity >= row.quantity
    });
  }

  let promo = null;
  let discount = 0;
  if (cart.promo_code_id) {
    const found = await PromoCode.findByPk(cart.promo_code_id, { transaction: t });
    if (found) {
      const problem = promoProblem(found);
      promo = {
        code: found.code,
        discount_percent: found.discount_percent,
        valid: !problem,
        reason: problem
      };
      if (!problem) discount = Math.round((subtotal * found.discount_percent) / 100);
    }
  }

  return {
    id: cart.id,
    items,
    items_count: itemsCount,
    subtotal: money(subtotal),
    discount: money(discount),
    total: money(subtotal - discount),
    promo
  };
}

// ---------- GET /api/cart ----------
// Текущая корзина пользователя (создаётся автоматически при первом обращении)
router.get('/', async (req, res) => {
  try {
    const cart = await withCart(req.user.id, (c, t) => buildCart(c, t));
    res.json(cart);
  } catch (err) {
    fail(res, err, 'получение корзины');
  }
});

// ---------- POST /api/cart/items ----------
// { product_id, quantity }  quantity необязателен (по умолчанию 1).
// Если товар уже в корзине, количество увеличивается.
router.post('/items', async (req, res) => {
  try {
    const body = req.body || {}; // в Express 5 без тела запроса req.body равен undefined
    const productId = toPositiveInt(body.product_id);
    if (!productId) throw new HttpError(400, 'Укажите product_id товара');

    const quantity = body.quantity === undefined ? 1 : toPositiveInt(body.quantity);
    if (!quantity || quantity > MAX_QUANTITY) {
      throw new HttpError(400, `Количество: целое число от 1 до ${MAX_QUANTITY}`);
    }

    const { created, cart } = await withCart(req.user.id, async (c, t) => {
      const product = await Product.findByPk(productId, { transaction: t });
      if (!product) throw new HttpError(404, 'Товар не найден');

      const item = await CartItem.findOne({
        where: { cart_id: c.id, product_id: productId, order_id: null },
        transaction: t
      });
      const inCart = item ? item.quantity : 0;
      checkStock(product, inCart + quantity, inCart);

      if (item) {
        await item.update({ quantity: inCart + quantity, price: product.price }, { transaction: t });
      } else {
        await CartItem.create(
          { cart_id: c.id, product_id: productId, quantity, price: product.price },
          { transaction: t }
        );
      }
      return { created: !item, cart: await buildCart(c, t) };
    });

    res.status(created ? 201 : 200).json(cart);
  } catch (err) {
    fail(res, err, 'добавление в корзину');
  }
});

// ---------- PATCH /api/cart/items/:id ----------
// { quantity }  Устанавливает новое количество позиции (id позиции из ответа GET /api/cart)
router.patch('/items/:id', async (req, res) => {
  try {
    const itemId = toPositiveInt(req.params.id);
    if (!itemId) throw new HttpError(400, 'Некорректный id позиции');

    const body = req.body || {};
    const quantity = toPositiveInt(body.quantity);
    if (!quantity || quantity > MAX_QUANTITY) {
      throw new HttpError(400, `Количество: целое число от 1 до ${MAX_QUANTITY} (чтобы убрать товар, используйте DELETE)`);
    }

    const cart = await withCart(req.user.id, async (c, t) => {
      // ищем позицию только в корзине текущего пользователя
      const item = await CartItem.findOne({
        where: { id: itemId, cart_id: c.id, order_id: null },
        include: [Product],
        transaction: t
      });
      if (!item) throw new HttpError(404, 'Позиция не найдена в вашей корзине');

      checkStock(item.Product, quantity, item.quantity);
      await item.update({ quantity, price: item.Product.price }, { transaction: t });
      return buildCart(c, t);
    });

    res.json(cart);
  } catch (err) {
    fail(res, err, 'изменение количества');
  }
});

// ---------- DELETE /api/cart/items/:id ----------
// Убрать одну позицию из корзины
router.delete('/items/:id', async (req, res) => {
  try {
    const itemId = toPositiveInt(req.params.id);
    if (!itemId) throw new HttpError(400, 'Некорректный id позиции');

    const cart = await withCart(req.user.id, async (c, t) => {
      const removed = await CartItem.destroy({
        where: { id: itemId, cart_id: c.id, order_id: null },
        transaction: t
      });
      if (!removed) throw new HttpError(404, 'Позиция не найдена в вашей корзине');
      return buildCart(c, t);
    });

    res.json(cart);
  } catch (err) {
    fail(res, err, 'удаление позиции');
  }
});

// ---------- DELETE /api/cart ----------
// Очистить корзину (вместе с применённым промокодом)
router.delete('/', async (req, res) => {
  try {
    const cart = await withCart(req.user.id, async (c, t) => {
      await CartItem.destroy({ where: { cart_id: c.id, order_id: null }, transaction: t });
      await c.update({ promo_code_id: null }, { transaction: t });
      return buildCart(c, t);
    });

    res.json(cart);
  } catch (err) {
    fail(res, err, 'очистка корзины');
  }
});

// ---------- POST /api/cart/promo ----------
// { code }  Применить промокод. Одновременно действует один промокод: новый заменяет прежний.
router.post('/promo', async (req, res) => {
  try {
    const body = req.body || {};
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (!code || code.length > 50) throw new HttpError(400, 'Введите промокод');

    const cart = await withCart(req.user.id, async (c, t) => {
      const promo = await PromoCode.findOne({ where: { code }, transaction: t });
      if (!promo) throw new HttpError(404, 'Промокод не найден');

      const problem = promoProblem(promo);
      if (problem) throw new HttpError(400, problem);

      await c.update({ promo_code_id: promo.id }, { transaction: t });
      return buildCart(c, t);
    });

    res.json(cart);
  } catch (err) {
    fail(res, err, 'применение промокода');
  }
});

// ---------- DELETE /api/cart/promo ----------
// Убрать применённый промокод
router.delete('/promo', async (req, res) => {
  try {
    const cart = await withCart(req.user.id, async (c, t) => {
      await c.update({ promo_code_id: null }, { transaction: t });
      return buildCart(c, t);
    });

    res.json(cart);
  } catch (err) {
    fail(res, err, 'удаление промокода');
  }
});

module.exports = router;