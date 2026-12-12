const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { User } = require('../models');
const { sendConfirmationCode, sendResetCode } = require('../utils/mailer');
const { signToken } = require('../utils/token');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

// Ограничитель неверных попыток (в памяти сервера, сбрасывается при перезапуске)
function createLimiter() {
  const map = new Map();
  return {
    isBlocked(key) {
      const item = map.get(key);
      if (!item) return false;
      if (Date.now() - item.first > ATTEMPT_WINDOW_MS) {
        map.delete(key);
        return false;
      }
      return item.count >= MAX_ATTEMPTS;
    },
    fail(key) {
      const item = map.get(key);
      if (!item || Date.now() - item.first > ATTEMPT_WINDOW_MS) {
        map.set(key, { count: 1, first: Date.now() });
      } else {
        item.count += 1;
      }
    },
    reset(key) {
      map.delete(key);
    }
  };
}

const verifyLimiter = createLimiter(); // для ввода кода подтверждения
const loginLimiter = createLimiter();  // для входа

// Фиктивный хеш: сравниваем пароль с ним, если пользователя нет,
// чтобы время ответа не выдавало существование email
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 10);

// 6-значный код, генерируется криптостойким генератором
const generateCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();

// ---------- Регистрация (день 6) ----------

// POST /api/register  { email, password }
router.post('/register', async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || '');

    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ message: 'Некорректный email' });
    }
    if (password.length < 8) {
      return res.status(400).json({ message: 'Пароль должен быть не короче 8 символов' });
    }

    const existing = await User.findOne({ where: { email } });

    // confirmation_code = NULL означает, что email уже подтверждён
    if (existing && !existing.confirmation_code) {
      return res.status(409).json({ message: 'Пользователь с таким email уже зарегистрирован' });
    }

    const code = generateCode();
    const hash = await bcrypt.hash(password, 10);

    if (existing) {
      await existing.update({ password: hash, confirmation_code: code });
    } else {
      await User.create({ email, password: hash, confirmation_code: code, role: 'user' });
    }

    await sendConfirmationCode(email, code);

    return res.status(201).json({ message: 'Код подтверждения отправлен на email' });
  } catch (err) {
    console.error('Ошибка регистрации:', err);
    return res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

// POST /api/register/verify  { email, code }
router.post('/register/verify', async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const code = String(req.body.code || '').trim();

    if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ message: 'Укажите email и 6-значный код' });
    }
    if (verifyLimiter.isBlocked(email)) {
      return res.status(429).json({ message: 'Слишком много попыток. Повторите через 15 минут' });
    }

    const user = await User.findOne({ where: { email } });

    if (user && !user.confirmation_code) {
      return res.status(400).json({ message: 'Email уже подтверждён' });
    }
    if (!user || user.confirmation_code !== code) {
      verifyLimiter.fail(email);
      return res.status(400).json({ message: 'Неверный email или код' });
    }

    await user.update({ confirmation_code: null });
    verifyLimiter.reset(email);

    return res.json({ message: 'Email подтверждён. Регистрация завершена' });
  } catch (err) {
    console.error('Ошибка подтверждения:', err);
    return res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

// POST /api/register/resend  { email }
router.post('/register/resend', async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ message: 'Некорректный email' });
    }

    const user = await User.findOne({ where: { email } });
    if (user && user.confirmation_code) {
      const code = generateCode();
      await user.update({ confirmation_code: code });
      verifyLimiter.reset(email);
      await sendConfirmationCode(email, code);
    }

    return res.json({ message: 'Если регистрация ожидает подтверждения, новый код отправлен' });
  } catch (err) {
    console.error('Ошибка повторной отправки:', err);
    return res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

// ---------- Восстановление пароля ----------
// Коды хранятся в памяти сервера: после перезапуска нужно запросить новый.
const RESET_TTL_MS = 15 * 60 * 1000;
const RESET_PAUSE_MS = 60 * 1000;
const resetCodes = new Map(); // email -> { code, created, attempts }

// POST /api/password/forgot  { email }
router.post('/password/forgot', async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ message: 'Некорректный email' });
    }

    const user = await User.findOne({ where: { email } });
    const previous = resetCodes.get(email);
    if (user && !user.confirmation_code && (!previous || Date.now() - previous.created > RESET_PAUSE_MS)) {
      const code = generateCode();
      resetCodes.set(email, { code, created: Date.now(), attempts: 0 });
      // не ждём отправку: по времени ответа нельзя понять, есть ли такой email
      sendResetCode(email, code).catch((err) => console.error('Ошибка отправки письма:', err));
    }

    return res.json({ message: 'Если такой аккаунт есть, код отправлен на email' });
  } catch (err) {
    console.error('Ошибка восстановления пароля:', err);
    return res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

// POST /api/password/reset  { email, code, password }
router.post('/password/reset', async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const code = String(req.body.code || '').trim();
    const password = String(req.body.password || '');

    if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ message: 'Укажите email и 6-значный код' });
    }
    if (password.length < 8) {
      return res.status(400).json({ message: 'Пароль должен быть не короче 8 символов' });
    }

    const item = resetCodes.get(email);
    if (!item || Date.now() - item.created > RESET_TTL_MS || item.attempts >= MAX_ATTEMPTS) {
      return res.status(400).json({ message: 'Код недействителен. Запросите новый' });
    }
    if (item.code !== code) {
      item.attempts += 1;
      return res.status(400).json({ message: 'Неверный код' });
    }

    resetCodes.delete(email); // код одноразовый
    const user = await User.findOne({ where: { email } });
    if (!user) return res.status(400).json({ message: 'Код недействителен. Запросите новый' });

    await user.update({ password: await bcrypt.hash(password, 10) });
    loginLimiter.reset(email);

    return res.json({ message: 'Пароль изменён' });
  } catch (err) {
    console.error('Ошибка смены пароля:', err);
    return res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

// ---------- Авторизация (день 7) ----------

// POST /api/login  { email, password }  ->  { token, user }
router.post('/login', async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || '');

    if (!EMAIL_RE.test(email) || !password) {
      return res.status(400).json({ message: 'Укажите email и пароль' });
    }
    if (loginLimiter.isBlocked(email)) {
      return res.status(429).json({ message: 'Слишком много попыток входа. Повторите через 15 минут' });
    }

    const user = await User.findOne({ where: { email } });
    const passwordOk = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);

    if (!user || !passwordOk) {
      loginLimiter.fail(email);
      return res.status(401).json({ message: 'Неверный email или пароль' });
    }

    // пароль верный, но email не подтверждён кодом
    if (user.confirmation_code) {
      return res.status(403).json({ message: 'Email не подтверждён. Введите код из письма' });
    }

    loginLimiter.reset(email);
    const token = signToken(user);

    return res.json({
      token,
      user: { id: user.id, email: user.email, role: user.role }
    });
  } catch (err) {
    console.error('Ошибка входа:', err);
    return res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

// GET /api/me  (нужен токен)  ->  данные текущего пользователя
router.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;