-- Тестовые промокоды для проверки корзины (день 9). Можно запускать повторно.
-- Существующие данные не удаляются; у START10 и SALE20 только продлевается срок
-- (в исходных данных срок считался от даты заливки и мог уже истечь).

USE techno_shop;

-- Действующие и недействительные коды
INSERT IGNORE INTO promo_codes (id, code, discount_percent, expiration_date, usage_limit) VALUES
(3, 'WELCOME5', 5,  NOW() + INTERVAL 90 DAY, 1000),  -- действующий, 5%
(4, 'OLD30',    30, NOW() - INTERVAL 1 DAY,  10),    -- срок истёк
(5, 'USED50',   50, NOW() + INTERVAL 30 DAY, 0);     -- лимит использований исчерпан

UPDATE promo_codes
SET expiration_date = NOW() + INTERVAL 30 DAY, usage_limit = 100
WHERE code IN ('START10', 'SALE20');

-- Проверка: START10, SALE20, WELCOME5 действуют; OLD30 просрочен; USED50 исчерпан
SELECT code, discount_percent, expiration_date, usage_limit,
       IF(expiration_date > NOW() AND usage_limit > 0, 'действует', 'недействителен') AS state
FROM promo_codes ORDER BY id;