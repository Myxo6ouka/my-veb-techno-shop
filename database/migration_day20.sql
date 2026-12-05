-- День 20: имя и фото пользователя. Выполнить один раз.
USE techno_shop;
ALTER TABLE users
  ADD COLUMN name VARCHAR(50) NULL AFTER email,
  ADD COLUMN avatar MEDIUMTEXT NULL AFTER name;
