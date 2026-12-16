const crypto = require('crypto');
const express = require('express');
const { sequelize, Cart, CartItem, Product, PromoCode, Order, OrderItem } = require('../models');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { cancelOrder, CANCELLED } = require('../services/orderService');

const router = express.Router();

// Все маршруты заказов доступны только вошедшим пользователям (нужен токен).
router.use(authenticate);

// Значения статусов совпадают с теми, что уже лежат в тестовых данных базы
const DELIVERY = { PICKUP: 'Самовывоз', COURIER: 'Доставка курьером' };
const STATUS = { NEW: 'Новый', ACCEPTED: 'Принят' };
const PAYMENT = { WAITING: 'Ожидает оплаты', PAID: 'Оплачен', ON_RECEIPT: 'Оплата при получении' };
const METHOD = { CARD: 'Карта', CASH: 'Наличные' };

// Тестовая карта, которую «банк» отклоняет (проверка сценария неудачной оплаты)
const DECLINED_CARD = '4000000000000002';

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
  // В журнал попадает только ошибка, но не тело запроса: данные карты нигде не пишутся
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

const toCents = (value) => Math.round(Number(value) * 100);
const money = (cents) => cents / 100;

function promoProblem(promo) {
  if (new Date(promo.expiration_date) <= new Date()) return 'Срок действия промокода истёк';
  if (promo.usage_limit <= 0) return 'Лимит использований промокода исчерпан';
  return null;
}

// «Самовывоз» / «Курьер» (в любом регистре) -> значение для базы или null
function normalizeDelivery(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (v === 'самовывоз') return DELIVERY.PICKUP;
  if (v === 'курьер' || v === 'доставка курьером') return DELIVERY.COURIER;
  return null;
}

// «Карта» / «Наличные» (в любом регистре) -> значение или null
function normalizeMethod(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (v === 'карта') return METHOD.CARD;
  if (v === 'наличные') return METHOD.CASH;
  return null;
}

// Проверка номера карты по алгоритму Луна
function luhnOk(digits) {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

// Проверяет данные карты. Возвращает { number, last4 } или бросает 400.
function checkCard(card) {
  if (!card || typeof card !== 'object' || Array.isArray(card)) {
    throw new HttpError(400, 'Для оплаты картой передайте объект card: number, expiry (ММ/ГГ), cvv');
  }
  const number = typeof card.number === 'string' || typeof card.number === 'number'
    ? String(card.number).replace(/[\s-]/g, '')
    : '';
  if (!/^\d{13,19}$/.test(number) || !luhnOk(number)) {
    throw new HttpError(400, 'Неверный номер карты');
  }

  const m = typeof card.expiry === 'string' ? card.expiry.trim().match(/^(\d{2})\s*\/\s*(\d{2})$/) : null;
  const month = m ? Number(m[1]) : 0;
  if (!m || month < 1 || month > 12) {
    throw new HttpError(400, 'Срок действия карты укажите в формате ММ/ГГ, например 08/28');
  }
  const now = new Date();
  const lastDay = new Date(2000 + Number(m[2]), month, 0, 23, 59, 59); // конец месяца срока действия
  if (lastDay < now) throw new HttpError(400, 'Срок действия карты истёк');

  const cvv = typeof card.cvv === 'string' || typeof card.cvv === 'number' ? String(card.cvv) : '';
  if (!/^\d{3,4}$/.test(cvv)) throw new HttpError(400, 'CVV: 3 или 4 цифры');

  return { number, last4: number.slice(-4) };
}

// Код для выдачи заказа при самовывозе, например CODE-7782
function makePickupCode() {
  return `CODE-${crypto.randomInt(1000, 10000)}`;
}

// Заказ + состав для ответа. Названия товаров берём отдельным запросом.
async function orderView(order, t) {
  const rows = await OrderItem.findAll({ where: { order_id: order.id }, order: [['id', 'ASC']], transaction: t });
  const ids = [...new Set(rows.map((r) => r.product_id))];
  const products = ids.length ? await Product.findAll({ where: { id: ids }, transaction: t }) : [];
  const names = new Map(products.map((p) => [p.id, p.name]));

  return {
    id: order.id,
    created_at: order.created_at,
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

// ---------- POST /api/orders ----------
// { delivery_method: "Самовывоз" | "Курьер", delivery_address }
// Оформляет заказ из корзины: проверяет остатки и промокод, списывает остатки,
// создаёт заказ и его состав, очищает корзину. Всё или ничего (одна транзакция).
router.post('/', async (req, res) => {
  try {
    const body = req.body || {};

    const delivery = normalizeDelivery(body.delivery_method);
    if (!delivery) {
      throw new HttpError(400, 'Укажите delivery_method: "Самовывоз" или "Курьер"');
    }
    let address = null;
    if (delivery === DELIVERY.COURIER) {
      address = typeof body.delivery_address === 'string' ? body.delivery_address.trim() : '';
      if (address.length < 5 || address.length > 255) {
        throw new HttpError(400, 'Для доставки курьером укажите адрес (от 5 до 255 символов) в delivery_address');
      }
    }

    const view = await sequelize.transaction(async (t) => {
      // корзина блокируется: два одновременных оформления не создадут два заказа из одних товаров
      const [found] = await Cart.findOrCreate({
        where: { user_id: req.user.id },
        defaults: { user_id: req.user.id },
        transaction: t
      });
      const cart = await Cart.findByPk(found.id, { transaction: t, lock: t.LOCK.UPDATE });

      const rows = await CartItem.findAll({
        where: { cart_id: cart.id, order_id: null },
        order: [['id', 'ASC']],
        transaction: t
      });
      if (rows.length === 0) throw new HttpError(400, 'Корзина пуста');

      // товары блокируем в порядке возрастания id (одинаковый порядок исключает взаимные блокировки)
      const sorted = [...rows].sort((a, b) => a.product_id - b.product_id);
      const lines = [];
      let subtotal = 0;
      for (const row of sorted) {
        const product = await Product.findByPk(row.product_id, { transaction: t, lock: t.LOCK.UPDATE });
        if (!product) throw new HttpError(409, 'Один из товаров корзины удалён из каталога. Уберите его из корзины');
        if (product.status === 'Снят с продажи') {
          throw new HttpError(409, `Товар «${product.name}» снят с продажи. Уберите его из корзины`);
        }
        if (product.quantity < row.quantity) {
          throw new HttpError(
            409,
            product.quantity <= 0
              ? `Товара «${product.name}» нет в наличии. Уберите его из корзины`
              : `Товара «${product.name}» осталось ${product.quantity} шт., а в корзине ${row.quantity}. Измените количество`
          );
        }
        const unit = toCents(product.price); // цена на момент оформления
        subtotal += unit * row.quantity;
        lines.push({ product, quantity: row.quantity, unit });
      }

      // промокод: проверяем заново, он мог истечь или закончиться после применения
      let discount = 0;
      if (cart.promo_code_id) {
        const promo = await PromoCode.findByPk(cart.promo_code_id, { transaction: t, lock: t.LOCK.UPDATE });
        if (promo) {
          const problem = promoProblem(promo);
          if (problem) throw new HttpError(409, `${problem}. Уберите промокод из корзины (DELETE /api/cart/promo)`);
          discount = Math.round((subtotal * promo.discount_percent) / 100);
          await promo.update({ usage_limit: promo.usage_limit - 1 }, { transaction: t }); // осталось на 1 использование меньше
        }
      }

      // списываем остатки
      for (const l of lines) {
        await l.product.update({ quantity: l.product.quantity - l.quantity }, { transaction: t });
      }

      const order = await Order.create({
        user_id: req.user.id,
        total_amount: money(subtotal - discount),
        discount_amount: money(discount),
        delivery_method: delivery,
        delivery_address: address,
        status: STATUS.NEW,
        payment_status: PAYMENT.WAITING,
        pickup_code: delivery === DELIVERY.PICKUP ? makePickupCode() : null
      }, { transaction: t });

      // состав заказа: цена за штуку фиксируется на момент покупки
      for (const l of lines) {
        await OrderItem.create({
          order_id: order.id,
          product_id: l.product.id,
          quantity: l.quantity,
          final_price: money(l.unit)
        }, { transaction: t });
      }

      // позиции корзины привязываются к заказу и перестают считаться корзиной (order_id больше не пустой)
      await CartItem.update({ order_id: order.id }, { where: { cart_id: cart.id, order_id: null }, transaction: t });
      await cart.update({ promo_code_id: null }, { transaction: t });

      return orderView(order, t);
    });

    res.status(201).json(view);
  } catch (err) {
    fail(res, err, 'оформление заказа');
  }
});

// ---------- GET /api/orders ----------
// Заказы текущего пользователя, новые сверху
router.get('/', async (req, res) => {
  try {
    const orders = await Order.findAll({
      where: { user_id: req.user.id },
      order: [['id', 'DESC']],
      limit: 100
    });
    res.json(orders.map((o) => ({
      id: o.id,
      created_at: o.created_at,
      status: o.status,
      delivery_method: o.delivery_method,
      payment_status: o.payment_status,
      payment_method: o.payment_method || null,
      total_amount: Number(o.total_amount)
    })));
  } catch (err) {
    fail(res, err, 'список заказов');
  }
});

// ---------- GET /api/orders/:id ----------
// Карточка заказа. Пользователь видит только свои заказы, админ любые.
router.get('/:id', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id заказа');

    const where = req.user.role === 'admin' ? { id } : { id, user_id: req.user.id };
    const order = await Order.findOne({ where });
    // чужой заказ отвечает так же, как несуществующий: наличие чужих заказов не раскрывается
    if (!order) throw new HttpError(404, 'Заказ не найден');

    res.json(await orderView(order));
  } catch (err) {
    fail(res, err, 'получение заказа');
  }
});

// ---------- POST /api/orders/:id/pay ----------
// Эмулятор оплаты (настоящие деньги не списываются).
//   { method: "Карта", card: { number, expiry: "ММ/ГГ", cvv } } -> оплата прошла: «Оплачен»
//   { method: "Наличные" } -> оплата при получении: «Оплата при получении»
// Тестовые карты: 4242 4242 4242 4242 успешно; 4000 0000 0000 0002 банк отклоняет.
router.post('/:id/pay', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id заказа');

    const body = req.body || {};
    const method = normalizeMethod(body.method);
    if (!method) throw new HttpError(400, 'Укажите method: "Карта" или "Наличные"');

    const card = method === METHOD.CARD ? checkCard(body.card) : null; // проверка до обращения к базе

    const result = await sequelize.transaction(async (t) => {
      // заказ блокируется: два одновременных платежа не пройдут оба
      const order = await Order.findOne({ where: { id, user_id: req.user.id }, transaction: t, lock: t.LOCK.UPDATE });
      if (!order) throw new HttpError(404, 'Заказ не найден');
      if (order.status === CANCELLED) throw new HttpError(409, 'Заказ отменён, оплатить его нельзя');
      if (order.payment_status === PAYMENT.PAID) throw new HttpError(409, 'Заказ уже оплачен');
      if (method === METHOD.CASH && order.payment_status === PAYMENT.ON_RECEIPT) {
        throw new HttpError(409, 'Для этого заказа уже выбрана оплата при получении');
      }

      if (method === METHOD.CARD) {
        // «банк»: отклоняет одну тестовую карту. Заказ при этом остаётся неоплаченным
        if (card.number === DECLINED_CARD) {
          throw new HttpError(402, 'Банк отклонил платёж. Попробуйте другую карту или оплату наличными');
        }
        await order.update({ payment_status: PAYMENT.PAID, payment_method: METHOD.CARD, status: STATUS.ACCEPTED }, { transaction: t });
      } else {
        await order.update({ payment_status: PAYMENT.ON_RECEIPT, payment_method: METHOD.CASH, status: STATUS.ACCEPTED }, { transaction: t });
      }

      return {
        message: method === METHOD.CARD ? 'Оплата прошла успешно' : 'Заказ принят, оплата при получении',
        card_last4: card ? card.last4 : null, // номер карты нигде не сохраняется, только последние 4 цифры в ответе
        order: await orderView(order, t)
      };
    });

    res.json(result);
  } catch (err) {
    fail(res, err, 'оплата заказа');
  }
});

// ---------- POST /api/orders/:id/cancel ----------
// Покупатель отменяет свой заказ, пока его не начали собирать («Новый» или «Принят»)
router.post('/:id/cancel', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id заказа');

    const view = await sequelize.transaction(async (t) => {
      const order = await Order.findOne({ where: { id, user_id: req.user.id }, transaction: t, lock: t.LOCK.UPDATE });
      if (!order) throw new HttpError(404, 'Заказ не найден');
      if (order.status !== STATUS.NEW && order.status !== STATUS.ACCEPTED) {
        throw new HttpError(409, `Заказ в статусе «${order.status}» отменить уже нельзя`);
      }
      await cancelOrder(order, t);
      return orderView(order, t);
    });

    res.json(view);
  } catch (err) {
    fail(res, err, 'отмена заказа');
  }
});

// ---------- POST /api/orders/:id/confirm-cash ----------
// Только для администратора: деньги за заказ получены при выдаче -> «Оплачен»
router.post('/:id/confirm-cash', requireAdmin, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) throw new HttpError(400, 'Некорректный id заказа');

    const view = await sequelize.transaction(async (t) => {
      const order = await Order.findOne({ where: { id }, transaction: t, lock: t.LOCK.UPDATE });
      if (!order) throw new HttpError(404, 'Заказ не найден');
      if (order.payment_status !== PAYMENT.ON_RECEIPT) {
        throw new HttpError(409, `Подтвердить можно только заказ со статусом оплаты «${PAYMENT.ON_RECEIPT}»`);
      }
      await order.update({ payment_status: PAYMENT.PAID }, { transaction: t });
      return orderView(order, t);
    });

    res.json(view);
  } catch (err) {
    fail(res, err, 'подтверждение оплаты наличными');
  }
});

module.exports = router;