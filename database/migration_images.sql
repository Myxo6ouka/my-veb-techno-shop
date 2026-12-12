-- Заменяет нерабочие ссылки вида https/image/... на картинки из public/img/catalog.
-- Можно запускать повторно; товары с рабочими картинками не меняются.

USE techno_shop;
SET NAMES utf8mb4;

UPDATE categories SET image = 'img/catalog/laptops.svg'     WHERE name = 'Ноутбуки'      AND (image IS NULL OR image LIKE 'https/image/%');
UPDATE categories SET image = 'img/catalog/smartphones.svg' WHERE name = 'Смартфоны'     AND (image IS NULL OR image LIKE 'https/image/%');
UPDATE categories SET image = 'img/catalog/components.svg'  WHERE name = 'Комплектующие' AND (image IS NULL OR image LIKE 'https/image/%');

UPDATE products SET image = 'img/catalog/laptop-1.svg' WHERE image LIKE 'https/image/%' AND name LIKE '%Ноутбук%';
UPDATE products SET image = 'img/catalog/phone-1.svg'  WHERE image LIKE 'https/image/%' AND name LIKE '%iPhone%';
UPDATE products SET image = 'img/catalog/phone-2.svg'  WHERE image LIKE 'https/image/%' AND name LIKE '%Смартфон%';
