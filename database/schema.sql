-- Таблица Пользователи
CREATE TABLE IF NOT EXISTS users 
(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    confirmation_code VARCHAR(100) NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'клиент'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Таблица Категории
CREATE TABLE IF NOT EXISTS categories 
(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    image VARCHAR(255) NULL,
    description TEXT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Таблица Производители
CREATE TABLE IF NOT EXISTS manufacturers
(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Таблица Товары
CREATE TABLE IF NOT EXISTS products
(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    description TEXT NULL,
    category_id BIGINT UNSIGNED NOT NULL,
    manufacturer_id BIGINT UNSIGNED NOT NULL,
    price DECIMAL(12, 2) NOT NULL,
    market_price DECIMAL(12, 2) NULL,
    year_of_issue DATETIME NULL,
    state TEXT NULL,
    image VARCHAR(255) NULL,
    quantity INT NOT NULL DEFAULT 0,
    probability_of_failure DECIMAL(5, 2) NULL, -- Шанс выхода из строя в % (например, 12.50)
    status VARCHAR(50) NOT NULL DEFAULT 'В наличии',
    remaining_service_life INT NULL, -- Сколько прослужит (в % или часах)
    used TINYINT(1) NOT NULL DEFAULT 0, -- Логический тип (0 - Новый, 1 - Б/У)
    
    -- Внешние ключи для связи таблиц
    CONSTRAINT fk_products_category 
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT,
    CONSTRAINT fk_products_manufacturer 
        FOREIGN KEY (manufacturer_id) REFERENCES manufacturers(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Таблица История цен
CREATE TABLE IF NOT EXISTS price_history
(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id BIGINT UNSIGNED NOT NULL,
    old_price DECIMAL(12, 2) NOT NULL,
    new_price DECIMAL(12, 2) NOT NULL,
    reason VARCHAR(255) NULL, -- 'Жалобы', 'Аукцион', 'Корректировка'
    changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    -- Внешний ключ: при удалении товара удаляется и его история цен
    CONSTRAINT fk_price_history_product 
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;




-- Таблицы Заказы
-- Таблицы Состав заказа
-- Таблицы Корзины
-- Таблицы Состав корзины
-- Таблицы Промокоды
-- Таблицы Аукционы
-- Таблицы Жалобы
