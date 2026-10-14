const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { User } = require('../models');
const { sendConfirmationCode } = require('../utils/mailer');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

// Счётчик неверных попыток ввода кода (в памяти сервера, сбрасывается при перезапуске)
const attempts = new Map();

function isBlocked(email) {
  const item = attempts.get(email);
  if (!item) return false;
  if (Date.now() - item.first > ATTEMPT_WINDOW_MS) {
    attempts.delete(email);
    return false;
  }
  return item.count >= MAX_ATTEMPTS;
}

function registerFail(email) {
  const item = attempts.get(email);
  if (!item || Date.now() - item.first > ATTEMPT_WINDOW_MS) {
    attempts.set(email, { count: 1, first: Date.now() });
  } else {
    item.count += 1;
  }
}

// 6-значный код, генерируется криптостойким генератором
const generateCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();

// POST /api/register  { email, password }
// Создаёт пользователя с кодом подтверждения и отправляет код на почту.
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
      // регистрация не была завершена: обновляем пароль и код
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
// Проверяет код. При успехе очищает confirmation_code (аккаунт подтверждён).
router.post('/register/verify', async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const code = String(req.body.code || '').trim();

    if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ message: 'Укажите email и 6-значный код' });
    }
    if (isBlocked(email)) {
      return res.status(429).json({ message: 'Слишком много попыток. Повторите через 15 минут' });
    }

    const user = await User.findOne({ where: { email } });

    if (user && !user.confirmation_code) {
      return res.status(400).json({ message: 'Email уже подтверждён' });
    }
    if (!user || user.confirmation_code !== code) {
      registerFail(email);
      return res.status(400).json({ message: 'Неверный email или код' });
    }

    await user.update({ confirmation_code: null });
    attempts.delete(email);

    return res.json({ message: 'Email подтверждён. Регистрация завершена' });
  } catch (err) {
    console.error('Ошибка подтверждения:', err);
    return res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

// POST /api/register/resend  { email }
// Отправляет новый код, если регистрация ещё не подтверждена.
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
      attempts.delete(email);
      await sendConfirmationCode(email, code);
    }

    // одинаковый ответ в любом случае, чтобы нельзя было узнать, есть ли такой email
    return res.json({ message: 'Если регистрация ожидает подтверждения, новый код отправлен' });
  } catch (err) {
    console.error('Ошибка повторной отправки:', err);
    return res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

module.exports = router;