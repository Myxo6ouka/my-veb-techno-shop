const express = require('express');
const path = require('path');
const { sequelize } = require('./models');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const catalogRoutes = require('./routes/catalog');
const cartRoutes = require('./routes/cart');
const orderRoutes = require('./routes/orders');

const app = express();
const PORT = process.env.PORT || 3000;

// Мидлвар для работы с JSON
app.use(express.json());

// Раздаем статические файлы из папки public (где лежит index.html)
app.use(express.static(path.join(__dirname, 'public')));

// ---------- API ----------
// Регистрация и вход: /api/register, /api/register/verify, /api/register/resend, /api/login, /api/me
app.use('/api', authRoutes);

// Админ-маршруты (только для роли admin): /api/admin/...
app.use('/api/admin', adminRoutes);

// Каталог: /api/categories, /api/manufacturers, /api/products, /api/products/:id
app.use('/api', catalogRoutes);

// Корзина (только для вошедших): /api/cart, /api/cart/items, /api/cart/promo
app.use('/api/cart', cartRoutes);

// Заказы и оплата (только для вошедших): /api/orders, /api/orders/:id, /api/orders/:id/pay
app.use('/api/orders', orderRoutes);

// Любой другой адрес /api/... отвечает JSON, а не HTML-страницей с ошибкой
// (этот обработчик должен стоять ПОСЛЕ всех маршрутов API)
app.use('/api', (req, res) => {
    res.status(404).json({ message: 'Маршрут не найден' });
});

// Обработка главного маршрута (отдаем index.html)
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Запуск сервера с проверкой подключения к MySQL
async function startServer() {
    try {
        await sequelize.authenticate();
        console.log('Успешное подключение к MySQL через Sequelize!');

        app.listen(PORT, () => {
            console.log(`Сервер запущен: http://localhost:${PORT}`);
        });
    } catch (error) {
        console.error('Ошибка подключения к базе данных:', error);
    }
}

startServer();