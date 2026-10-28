-- Миграция дня 10: в заказе появляются адрес доставки и способ оплаты.
-- ВЫПОЛНЯТЬ ОДИН РАЗ. При повторном запуске MySQL ответит "Duplicate column name" — это безвредно.

USE techno_shop;

ALTER TABLE orders
  ADD COLUMN delivery_address VARCHAR(255) NULL AFTER delivery_method,
  ADD COLUMN payment_method   VARCHAR(30)  NULL AFTER payment_status;

-- Проверка: в списке должны появиться delivery_address и payment_method
SHOW COLUMNS FROM orders;