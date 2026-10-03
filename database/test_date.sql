-- 1. Отключаем проверку внешних ключей
SET FOREIGN_KEY_CHECKS = 0;

-- 2. Очистка таблиц через DELETE FROM (чтобы избежать ошибки #1701 из-за TRUNCATE)
DELETE FROM price_complaints;
DELETE FROM auctions;
DELETE FROM cart_items;
DELETE FROM carts;
DELETE FROM order_items;
DELETE FROM orders;
DELETE FROM promo_codes;
DELETE FROM price_history;
DELETE FROM products;
DELETE FROM manufacturers;
DELETE FROM categories;
DELETE FROM users;

-- 3. Сброс счетчиков AUTO_INCREMENT
ALTER TABLE price_complaints AUTO_INCREMENT = 1;
ALTER TABLE auctions AUTO_INCREMENT = 1;
ALTER TABLE cart_items AUTO_INCREMENT = 1;
ALTER TABLE carts AUTO_INCREMENT = 1;
ALTER TABLE order_items AUTO_INCREMENT = 1;
ALTER TABLE orders AUTO_INCREMENT = 1;
ALTER TABLE promo_codes AUTO_INCREMENT = 1;
ALTER TABLE price_history AUTO_INCREMENT = 1;
ALTER TABLE products AUTO_INCREMENT = 1;
ALTER TABLE manufacturers AUTO_INCREMENT = 1;
ALTER TABLE categories AUTO_INCREMENT = 1;
ALTER TABLE users AUTO_INCREMENT = 1;

-- 4. Включаем обратно проверку внешних ключей
SET FOREIGN_KEY_CHECKS = 1;

-- 1. Пользователи
INSERT INTO users (id, email, password, confirmation_code, role) VALUES
(1, 'admintechnoshop@gmail.com', 'admin12345', NULL, 'admin'),
(2, 'petrov@gmail.com', 'r0b10x10ve', '784920', 'user'),
(3, 'timurd@gmail.com', 'mIlAnALOVE', NULL, 'user');

-- 2. Категории
INSERT INTO categories (id, name, image, description) VALUES
(1, 'Ноутбуки', 'https/image/ноутбуки', 'Портативные компьютеры для работы и игр'),
(2, 'Смартфоны', 'https/image/смартфоны', 'Мобильные телефоны и аксессуары'),
(3, 'Комплектующие', 'https/image/комплектующие', 'Железо для сборки ПК');

-- 3. Производители
INSERT INTO manufacturers (id, name) VALUES
(1, 'ASUS'),
(2, 'Apple'),
(3, 'Samsung');

-- 4. Товары
INSERT INTO products (id, category_id, manufacturer_id, name, description, 
                        price, market_price, year_of_issue, state, image, 
                        quantity, probability_of_failure, status, remaining_service_life, used) VALUES
(1, 1, 1, 'Ноутбук ASUS ROG Strix G16', 'Мощный игровой ноутбук с RTX 4070', 
4999.99, 5500.00, 2023, 'Новый', 'https/image/НоутбукASUSROGStrixG16', 10, 1.00, 'В наличии', 99, 0),
(2, 2, 2, 'Смартфон Apple iPhone 15 Pro', 'Титановый корпус, чип A17 Pro', 
4200.00, 4300.00, 2023, 'Новый', 'https/image/СмартфонAppleiPhone15Pro', 10, 1.00, 'В наличии', 99, 0),
(3, 2, 3, 'Смартфон Samsung Galaxy S24', 'Флагман на базе AI технологий', 
1600.00, 1600.00, 2024, 'Новый', 'https/image/СмартфонSamsungGalaxyS24', 10, 1.00, 'В наличии', 99, 0);

-- 5. История цен
INSERT INTO price_history (id, product_id, old_price, new_price, reason, changed_at) VALUES
(1, 1, 5500.00, 4999.99, 'Скидка', NOW() - INTERVAL 7 DAY),
(2, 2, 4300.00, 4200.00, 'Просто', NOW() - INTERVAL 3 DAY);

-- 6. Промокоды
INSERT INTO promo_codes (id, code, discount_percent, expiration_date, usage_limit) VALUES
(1, 'START10', 10, NOW() + INTERVAL 30 DAY, 100),
(2, 'SALE20', 20, NOW() + INTERVAL 7 DAY, 50);

-- 7. Заказы (исправлен формат даты YYYY-MM-DD HH:MM:SS)
INSERT INTO orders (id, user_id, total_amount, discount_amount, delivery_method, status, payment_status, pickup_code, created_at) VALUES
(1, 2, 134991.00, 14999.00, 'Доставка курьером', 'Принят', 'Оплачен', 'CODE-7782', '2026-10-01 10:00:00'),
(2, 3, 89990.00, 0.00, 'Самовывоз', 'Новый', 'Ожидает оплаты', 'CODE-1234', '2026-10-02 12:00:00');

-- 8. Состав заказа
INSERT INTO order_items (id, order_id, product_id, quantity, final_price) VALUES
(1, 1, 1, 1, 134991.00),
(2, 2, 3, 1, 89990.00);

-- 9. Корзины
INSERT INTO carts (id, user_id) VALUES
(1, 2),
(2, 3);

-- 10. Состав корзины
INSERT INTO cart_items (id, cart_id, order_id, product_id, quantity, price) VALUES
(1, 1, 1, 1, 1, 4999.99),
(2, 2, NULL, 2, 1, 4200.00);

-- 11. Аукционы
INSERT INTO auctions (id, product_id, start_price, current_price, min_price, interval_minutes, status) VALUES
(1, 1, 149990.00, 139990.00, 74995.00, 10, 'Активен');

-- 12. Жалобы на цену (исправлена передача даты через NOW())
INSERT INTO price_complaints (id, product_id, user_id, created_at) VALUES
(1, 2, 2, NOW());