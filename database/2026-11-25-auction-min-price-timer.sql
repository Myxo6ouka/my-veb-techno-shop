-- Выполнить один раз в базе данных проекта.
-- Хранит момент, когда аукцион впервые достиг минимальной цены.
ALTER TABLE auctions
ADD COLUMN min_price_reached_at DATETIME NULL DEFAULT NULL;
