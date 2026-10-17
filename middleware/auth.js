const { User } = require('../models');
const { verifyToken } = require('../utils/token');

// Middleware №1: проверка, что пользователь вошёл в систему.
// Ожидает заголовок:  Authorization: Bearer <токен>
async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');

    if (scheme !== 'Bearer' || !token) {
      return res.status(401).json({ message: 'Требуется авторизация' });
    }

    let payload;
    try {
      payload = verifyToken(token);
    } catch (err) {
      return res.status(401).json({ message: 'Токен недействителен или истёк' });
    }

    // Берём актуальные данные из БД: пользователя могли удалить или сменить ему роль
    const user = await User.findByPk(payload.id);
    if (!user || user.confirmation_code) {
      return res.status(401).json({ message: 'Пользователь не найден или не подтверждён' });
    }

    req.user = { id: user.id, email: user.email, role: user.role };
    next();
  } catch (err) {
    console.error('Ошибка авторизации:', err);
    res.status(500).json({ message: 'Ошибка сервера' });
  }
}

// Middleware №2 (фабрика): пропускает только указанные роли.
// Использовать ПОСЛЕ authenticate.
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: 'Требуется авторизация' });
  }
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'Недостаточно прав' });
  }
  next();
};

// Готовый вариант только для администратора
const requireAdmin = requireRole('admin');

module.exports = { authenticate, requireRole, requireAdmin };