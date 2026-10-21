-- Дополнительные тестовые данные для проверки каталога (день 8).
-- Добавляют товары, которых нет в test_date.sql: другие производители и категории,
-- б/у техника, товар не в наличии. Существующие данные НЕ удаляются.
-- Можно запускать повторно: уже существующие строки пропускаются (INSERT IGNORE).

USE techno_shop;

-- Новые производители
INSERT IGNORE INTO manufacturers (id, name) VALUES
(4, 'MSI'),
(5, 'Xiaomi');

-- Новые товары (id 4-10)
INSERT IGNORE INTO products (id, category_id, manufacturer_id, name, description,
                             price, market_price, year_of_issue, state, image,
                             quantity, probability_of_failure, status, remaining_service_life, used) VALUES
(4, 1, 4, 'Ноутбук MSI Katana 15', 'Игровой ноутбук, RTX 4060, 16 ГБ ОЗУ',
 3200.00, 3500.00, 2024, 'Новый', 'https/image/НоутбукMSIKatana15', 5, 1.00, 'В наличии', 99, 0),
(5, 1, 1, 'Ноутбук ASUS VivoBook 15 (б/у)', 'Б/у, 2 года эксплуатации, состояние хорошее',
 1100.00, 2000.00, 2022, 'Б/у', 'https/image/НоутбукASUSVivoBook15', 1, 12.50, 'В наличии', 60, 1),
(6, 2, 2, 'Смартфон Apple iPhone 13 (б/у)', 'Б/у, аккумулятор 87%, без царапин',
 1500.00, 2300.00, 2021, 'Б/у', 'https/image/СмартфонAppleiPhone13', 2, 9.00, 'В наличии', 55, 1),
(7, 2, 5, 'Смартфон Xiaomi Redmi Note 13', 'AMOLED 120 Гц, 8/256 ГБ',
 650.00, 700.00, 2024, 'Новый', 'https/image/СмартфонXiaomiRedmiNote13', 20, 1.50, 'В наличии', 99, 0),
(8, 3, 4, 'Видеокарта MSI GeForce RTX 4070 Ventus', '12 ГБ GDDR6X, два вентилятора',
 2400.00, 2600.00, 2023, 'Новый', 'https/image/ВидеокартаMSIRTX4070', 0, 1.00, 'Нет в наличии', 99, 0),
(9, 3, 1, 'Материнская плата ASUS PRIME B650-PLUS', 'Сокет AM5, DDR5',
 520.00, 560.00, 2023, 'Новый', 'https/image/МатеринскаяПлатаASUSB650', 8, 1.00, 'В наличии', 99, 0),
(10, 3, 3, 'SSD Samsung 980 PRO 1 ТБ', 'NVMe PCIe 4.0, скорость чтения до 7000 МБ/с',
 380.00, 400.00, 2022, 'Новый', 'https/image/SSDSamsung980PRO', 15, 1.00, 'В наличии', 99, 0);

-- Проверка: сколько товаров в каждой категории (ожидается 3, 4, 3)
SELECT c.name AS category, COUNT(p.id) AS products
FROM categories c LEFT JOIN products p ON p.category_id = c.id
GROUP BY c.id, c.name ORDER BY c.id;