-- Миграция дня 11: аукциону нужны шаг снижения цены, время последнего снижения и время закрытия.
-- ВЫПОЛНЯТЬ ОДИН РАЗ. При повторном запуске MySQL ответит "Duplicate column name" — это безвредно.

USE techno_shop;

ALTER TABLE auctions
  ADD COLUMN price_step    DECIMAL(10,2) NULL AFTER interval_minutes,
  ADD COLUMN last_drop_at  DATETIME      NULL AFTER price_step,
  ADD COLUMN finished_at   DATETIME      NULL AFTER last_drop_at;

-- Уже существующие аукционы (из тестовых данных) получают шаг = 1/10 разницы цен
-- и отсчёт времени с текущего момента (время хранится в UTC, как пишет Sequelize).
UPDATE auctions
SET price_step = ROUND((start_price - min_price) / 10, 2),
    last_drop_at = UTC_TIMESTAMP()
WHERE price_step IS NULL AND start_price > min_price;

-- Проверка: должны появиться price_step, last_drop_at, finished_at
SHOW COLUMNS FROM auctions;