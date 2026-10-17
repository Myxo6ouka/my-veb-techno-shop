const express = require('express');
const { User } = require('../models');
const { authenticate, requireAdmin } = require('../middleware/auth');

const router = express.Router();

// Все маршруты этого файла доступны только администратору:
// сначала проверяется токен (401), затем роль (403)
router.use(authenticate, requireAdmin);

const ROLES = ['user', 'admin'];

// GET /api/admin/users  ->  список пользователей (без паролей и кодов)
router.get('/users', async (req, res) => {
  try {
    const users = await User.findAll({
      attributes: ['id', 'email', 'role', 'confirmation_code'],
      order: [['id', 'ASC']]
    });

    res.json(
      users.map((u) => ({
        id: u.id,
        email: u.email,
        role: u.role,
        confirmed: !u.confirmation_code
      }))
    );
  } catch (err) {
    console.error('Ошибка получения пользователей:', err);
    res.status(500).json({ message: 'Ошибка сервера' });
  }
});

// PATCH /api/admin/users/:id/role  { role: 'user' | 'admin' }
router.patch('/users/:id/role', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const role = String(req.body.role || '');

    if (!Number.isInteger(id) || !ROLES.includes(role)) {
      return res.status(400).json({ message: `Роль должна быть одной из: ${ROLES.join(', ')}` });
    }
    // защита от случайной потери доступа: свою роль менять нельзя
    if (id === req.user.id) {
      return res.status(400).json({ message: 'Нельзя изменить собственную роль' });
    }

    const user = await User.findByPk(id);
    if (!user) {
      return res.status(404).json({ message: 'Пользователь не найден' });
    }

    await user.update({ role });
    res.json({ message: 'Роль обновлена', user: { id: user.id, email: user.email, role: user.role } });
  } catch (err) {
    console.error('Ошибка смены роли:', err);
    res.status(500).json({ message: 'Ошибка сервера' });
  }
});

module.exports = router;