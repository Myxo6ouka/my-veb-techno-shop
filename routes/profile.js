// Профиль текущего пользователя: GET /api/profile, PATCH /api/profile { name, avatar }
const express = require('express');
const { User } = require('../models');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

const AVATAR_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const AVATAR_MAX = 90000; // символов; больше не пропустит и express.json (100 КБ)

const view = (u) => ({ id: u.id, email: u.email, role: u.role, name: u.name || null, avatar: u.avatar || null });

router.get('/', async (req, res) => {
  try {
    const user = await User.findByPk(req.user.id);
    res.json({ user: view(user) });
  } catch (err) {
    console.error('Ошибка получения профиля:', err);
    res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

router.patch('/', async (req, res) => {
  try {
    const body = req.body || {};
    const changes = {};

    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || body.name.trim().length > 50) {
        return res.status(400).json({ message: 'Имя: не длиннее 50 символов' });
      }
      changes.name = body.name.trim() || null;
    }
    if (body.avatar !== undefined) {
      const a = body.avatar;
      if (a !== null && (typeof a !== 'string' || a.length > AVATAR_MAX || !AVATAR_RE.test(a))) {
        return res.status(400).json({ message: 'Фото не подходит: нужен JPG, PNG или WebP небольшого размера' });
      }
      changes.avatar = a;
    }

    const user = await User.findByPk(req.user.id);
    await user.update(changes);
    res.json({ user: view(user) });
  } catch (err) {
    console.error('Ошибка изменения профиля:', err);
    res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
  }
});

module.exports = router;
