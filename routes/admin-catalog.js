const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const express = require('express');
const { Category, Manufacturer, Product, PromoCode, Cart } = require('../models');
const { authenticate, requireAdmin } = require('../middleware/auth');

// Справочники (категории, производители, промокоды) и загрузка картинок.
// Подключается как app.use('/api/admin', ...). Нужны токен и роль admin.
const router = express.Router();
router.use(authenticate, requireAdmin);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Обёртка: ошибки из обработчика превращаются в JSON-ответ
const handle = (action, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ message: err.message });
    console.error(`Ошибка (${action}):`, err);
    res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
};

function text(value, label, min, max) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (s.length < min || s.length > max) throw new HttpError(400, `${label}: от ${min} до ${max} символов`);
  return s;
}

function integer(value, label, min, max) {
  const n = Number(value);
  if (value === '' || value === null || !Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `${label}: целое число от ${min} до ${max}`);
  }
  return n;
}

// «ГГГГ-ММ-ДД» -> конец этого дня
function endOfDay(value) {
  const m = typeof value === 'string' && value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const date = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59) : null;
  if (!date || date.getDate() !== Number(m[3])) throw new HttpError(400, 'Укажите дату окончания');
  return date;
}

// Что можно редактировать в каждом справочнике
const RESOURCES = {
  categories: {
    model: Category,
    unique: 'name',
    values: (b) => ({
      name: text(b.name, 'Название', 2, 255),
      description: text(b.description || '', 'Описание', 0, 2000) || null,
      image: text(b.image || '', 'Картинка', 0, 255) || null
    }),
    inUse: (id) => Product.count({ where: { category_id: id } })
  },
  manufacturers: {
    model: Manufacturer,
    unique: 'name',
    values: (b) => ({ name: text(b.name, 'Название', 2, 255) }),
    inUse: (id) => Product.count({ where: { manufacturer_id: id } })
  },
  'promo-codes': {
    model: PromoCode,
    unique: 'code',
    values: (b) => {
      const code = text(b.code, 'Код', 3, 50).toUpperCase();
      if (!/^[A-ZА-ЯЁ0-9_-]+$/.test(code)) throw new HttpError(400, 'Код: только буквы, цифры, «-» и «_»');
      return {
        code,
        discount_percent: integer(b.discount_percent, 'Скидка, %', 1, 99),
        expiration_date: endOfDay(b.expiration_date),
        usage_limit: integer(b.usage_limit, 'Число использований', 0, 100000)
      };
    },
    // корзины с удаляемым промокодом просто остаются без скидки
    beforeDelete: (id) => Cart.update({ promo_code_id: null }, { where: { promo_code_id: id } })
  }
};

async function findOr404(model, id) {
  const row = /^\d+$/.test(id) ? await model.findByPk(Number(id)) : null;
  if (!row) throw new HttpError(404, 'Запись не найдена');
  return row;
}

async function checkUnique(res, values, ownId) {
  const same = await res.model.findOne({ where: { [res.unique]: values[res.unique] } });
  if (same && same.id !== ownId) throw new HttpError(409, `«${values[res.unique]}» уже есть в списке`);
}

for (const [name, res_] of Object.entries(RESOURCES)) {
  router.get(`/${name}`, handle(`список ${name}`, async (req, res) => {
    res.json(await res_.model.findAll({ order: [[res_.unique, 'ASC']] }));
  }));

  router.post(`/${name}`, handle(`добавление ${name}`, async (req, res) => {
    const values = res_.values(req.body || {});
    await checkUnique(res_, values);
    res.status(201).json(await res_.model.create(values));
  }));

  router.put(`/${name}/:id`, handle(`изменение ${name}`, async (req, res) => {
    const row = await findOr404(res_.model, req.params.id);
    const values = res_.values(req.body || {});
    await checkUnique(res_, values, row.id);
    res.json(await row.update(values));
  }));

  router.delete(`/${name}/:id`, handle(`удаление ${name}`, async (req, res) => {
    const row = await findOr404(res_.model, req.params.id);
    const used = res_.inUse ? await res_.inUse(row.id) : 0;
    if (used) throw new HttpError(409, `Удалить нельзя: товаров с этой записью — ${used}`);
    if (res_.beforeDelete) await res_.beforeDelete(row.id);
    await row.destroy();
    res.json({ message: 'Удалено', id: row.id });
  }));
}

// ---------- POST /api/admin/uploads ----------
// Тело запроса — сам файл (JPG, PNG или WEBP, до 3 МБ). Ответ: { url: "img/uploads/....jpg" }
const UPLOAD_DIR = path.join(__dirname, '..', 'public', 'img', 'uploads');

// Тип определяем по первым байтам файла, а не по имени и заголовку
function imageExtension(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

router.post(
  '/uploads',
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }),
  handle('загрузка картинки', async (req, res) => {
    const ext = Buffer.isBuffer(req.body) ? imageExtension(req.body) : null;
    if (!ext) throw new HttpError(400, 'Нужна картинка в формате JPG, PNG или WEBP');
    const file = `${crypto.randomUUID()}.${ext}`;
    await fs.mkdir(UPLOAD_DIR, { recursive: true });
    await fs.writeFile(path.join(UPLOAD_DIR, file), req.body);
    res.status(201).json({ url: `img/uploads/${file}` });
  })
);

router.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ message: 'Файл больше 3 МБ' });
  next(err);
});

module.exports = router;
