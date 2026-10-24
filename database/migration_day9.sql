-- Миграция дня 9: корзина запоминает применённый промокод.
-- ВЫПОЛНЯТЬ ОДИН РАЗ. При повторном запуске MySQL ответит "Duplicate column name" — это безвредно.

USE techno_shop;

ALTER TABLE carts
  ADD COLUMN promo_code_id BIGINT UNSIGNED NULL AFTER user_id,
  ADD CONSTRAINT fk_carts_promo_code
    FOREIGN KEY (promo_code_id) REFERENCES promo_codes(id) ON DELETE SET NULL;

-- Проверка: в списке должна появиться колонка promo_code_id
SHOW COLUMNS FROM carts;