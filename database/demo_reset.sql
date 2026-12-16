-- Подготовка данных к демонстрации. Запускать прямо перед показом, можно повторно.
-- ВНИМАНИЕ: продлевает все промокоды и перезапускает аукцион на первом ноутбуке.
USE techno_shop;
SET NAMES utf8mb4;

-- Промокоды действуют ещё 30 дней
UPDATE promo_codes SET expiration_date = DATE_ADD(NOW(), INTERVAL 30 DAY), usage_limit = 100;

-- Жалоба принимается только если цена выше рыночной
UPDATE products SET price = 4500.00, market_price = 4300.00 WHERE name LIKE '%iPhone 15 Pro%';

DELETE FROM price_complaints WHERE product_id IN (SELECT id FROM products WHERE name LIKE '%iPhone 15 Pro%');

-- Б/у товар для блока «Остаточный ресурс»
INSERT INTO products (name, description, category_id, manufacturer_id, price, market_price,
                      year_of_issue, state, image, quantity, status, used)
SELECT 'Смартфон Apple iPhone 13 (б/у)', 'Проверен, аккумулятор 84%', category_id, manufacturer_id,
       1400.00, 1300.00, 2022, 'Хорошее', 'img/catalog/phone-1.svg', 3, 'В наличии', 1
FROM products
WHERE name LIKE '%iPhone 15 Pro%'
  AND NOT EXISTS (SELECT 1 FROM (SELECT name FROM products) p WHERE p.name = 'Смартфон Apple iPhone 13 (б/у)')
LIMIT 1;

-- Свежий аукцион: минус 50 Br каждые 10 минут
SET @product := (SELECT id FROM products WHERE name LIKE '%ASUS ROG%' ORDER BY id LIMIT 1);
UPDATE auctions SET status = 'Отменён', finished_at = UTC_TIMESTAMP()
WHERE product_id = @product AND status = 'Активен';
UPDATE products SET price = 4999.99, quantity = GREATEST(quantity, 5), status = 'В наличии' WHERE id = @product;
INSERT INTO auctions (product_id, start_price, current_price, min_price, interval_minutes,
                      price_step, last_drop_at, status)
SELECT id, 4999.99, 4999.99, 3999.99, 10, 50.00, UTC_TIMESTAMP(), 'Активен'
FROM products WHERE id = @product;
