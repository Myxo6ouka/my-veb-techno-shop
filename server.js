const express = require('express');
const path = require('path');
const { sequelize, Product, Category, User } = require('./models');

const app = express();
const PORT = 3000;

// Мидлвар для работы с JSON
app.use(express.json());

// Раздаем статические файлы из текущей папки (где лежит index.html)
app.use(express.static(__dirname));

// Обработка главного маршрута (отдаем index.html)
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// API-эндпоинт: получение списка товаров с категориями из БД
app.get('/api/products', async (req, res) => {
    try {
        const products = await Product.findAll({
            include: [Category] // Автоматическое объединение с таблицей категорий
        });
        res.json(products);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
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