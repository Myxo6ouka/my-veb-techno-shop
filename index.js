const express = require('express');
const path = require('path');

const app = express();
const PORT = 3000;

// Указываем папку, где лежит ваш index.html (например, папка 'public')
app.use(express.static(path.join(__dirname, 'my-veb-techno-shop')));

// Обработка главного маршрута
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`Сервер запущен: http://localhost:${PORT}`);
});