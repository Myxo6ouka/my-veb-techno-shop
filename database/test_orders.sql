-- Подготовка к проверке заказов (день 10). Можно запускать повторно.
-- Возвращает тестовые остатки и промокоды в исходное состояние,
-- чтобы проверки из инструкции давали одинаковый результат.

USE techno_shop;

-- остатки: товар 1 (10 шт.), товар 2 (10 шт.), товар 5 (1 шт.), товар 7 (150 шт.)
UPDATE products SET quantity = 10  WHERE id IN (1, 2);
UPDATE products SET quantity = 1   WHERE id = 5;
UPDATE products SET quantity = 150 WHERE id = 7;

-- промокоды: START10 снова с лимитом 100 и свежим сроком
UPDATE promo_codes SET expiration_date = NOW() + INTERVAL 30 DAY, usage_limit = 100 WHERE code = 'START10';

-- корзины пользователей 2 и 3 очищаются (позиции без заказа и промокод)
DELETE FROM cart_items WHERE order_id IS NULL;
UPDATE carts SET promo_code_id = NULL;

-- Проверка
SELECT id, name, quantity FROM products WHERE id IN (1, 2, 5, 7);
SELECT code, discount_percent, usage_limit FROM promo_codes WHERE code = 'START10';