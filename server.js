const express = require('express');
const path = require('path');
const { sequelize } = require('./models');
const authRoutes = require('./routes/auth');
const profileRoutes = require('./routes/profile');
const adminRoutes = require('./routes/admin');
const adminShopRoutes = require('./routes/admin-shop');
const adminCatalogRoutes = require('./routes/admin-catalog');
const catalogRoutes = require('./routes/catalog');
const cartRoutes = require('./routes/cart');
const orderRoutes = require('./routes/orders');
const auctionRoutes = require('./routes/auctions');
const complaintRoutes = require('./routes/complaints');
const resourceRoutes = require('./routes/product-resource');
const { startScheduler } = require('./services/scheduler');

const app = express();
const PORT = process.env.PORT || 3000;

// Мидлвар для работы с JSON
app.use(express.json());
// Запрос без тела не должен ронять обработчики (в Express 5 req.body тогда undefined)
app.use((req, res, next) => {
    if (req.body === undefined) req.body = {};
    next();
});

// Раздаем статические файлы из папки public (где лежит index.html)
app.use(express.static(path.join(__dirname, 'public')));

// ---------- API ----------
// Регистрация и вход: /api/register, /api/register/verify, /api/register/resend, /api/login, /api/me
app.use('/api', authRoutes);

// Профиль пользователя: имя и фото
app.use('/api/profile', profileRoutes);

// Админ-маршруты (только для роли admin): /api/admin/...
app.use('/api/admin', adminRoutes);

// Управление магазином (админ): /api/admin/orders, /api/admin/complaints, /api/admin/products
app.use('/api/admin', adminShopRoutes);

// Справочники и загрузка картинок (админ): /api/admin/categories, /manufacturers, /promo-codes, /uploads
app.use('/api/admin', adminCatalogRoutes);

// Каталог: /api/categories, /api/manufacturers, /api/products, /api/products/:id
app.use('/api', catalogRoutes);

// Корзина (только для вошедших): /api/cart, /api/cart/items, /api/cart/promo
app.use('/api/cart', cartRoutes);

// Заказы и оплата (только для вошедших): /api/orders, /api/orders/:id, /api/orders/:id/pay
app.use('/api/orders', orderRoutes);

// Аукцион с падающей ценой: /api/auctions, /api/auctions/:id, /api/auctions/:id/buy
app.use('/api/auctions', auctionRoutes);

// Жалобы на цену: /api/complaints
app.use('/api/complaints', complaintRoutes);

// Остаточный ресурс б/у техники: /api/products/:id/resource, /api/resource/recalculate
app.use('/api', resourceRoutes);

// Любой другой адрес /api/... отвечает JSON, а не HTML-страницей с ошибкой
// (этот обработчик должен стоять ПОСЛЕ всех маршрутов API)
app.use('/api', (req, res) => {
    res.status(404).json({ message: 'Маршрут не найден' });
});

// Ошибки разбора запроса (битый JSON, слишком большое тело) тоже отвечают JSON
app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Некорректный JSON в запросе' });
    if (err.type === 'entity.too.large') return res.status(413).json({ message: 'Слишком большой запрос' });
    console.error('Необработанная ошибка:', err);
    res.status(500).json({ message: 'Ошибка сервера. Попробуйте позже' });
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
            startScheduler(); // фоновое снижение цен на аукционах и пересчёт ресурса
        });
    } catch (error) {
        console.error('Ошибка подключения к базе данных:', error);
    }
}

startServer();