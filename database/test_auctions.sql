-- Подготовка к проверке дня 11. Можно запускать повторно.
-- Цены и состояние тестовых товаров, чистые аукционы и жалобы, одна «чужая» жалоба.

USE techno_shop;

DELETE FROM auctions;
DELETE FROM price_complaints;

-- Товар 3: для аукциона (цена 1600, шаг 50, минимум 1500 -> два снижения до минимума)
UPDATE products SET price = 1600.00, quantity = 10 WHERE id = 3;

-- Товар 2: для жалоб (цена 4200 выше рыночной 3900)
UPDATE products SET price = 4200.00, market_price = 3900.00, quantity = 10 WHERE id = 2;

-- Товар 5: б/у ноутбук для расчёта ресурса
UPDATE products SET used = 1, year_of_issue = 2021, state = 'Хорошее', quantity = 1 WHERE id = 5;

-- Одна жалоба на товар 2 уже подана пользователем 2 (он не подтверждён и войти не может).
-- Пользователь 3 станет второй, админ третьей: на третьей жалобе цена снизится.
INSERT INTO price_complaints (product_id, user_id, created_at) VALUES (2, 2, UTC_TIMESTAMP());

-- Проверка
SELECT id, name, price, market_price, quantity, used, year_of_issue, state FROM products WHERE id IN (2, 3, 5);
SELECT * FROM price_complaints;