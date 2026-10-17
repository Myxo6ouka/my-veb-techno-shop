// Одноразовый скрипт: превращает пароли тестовых пользователей, хранящиеся
// открытым текстом, в хеши bcrypt (иначе вход через /api/login невозможен).
// Запуск из корня проекта:  node scripts/hash-passwords.js
const bcrypt = require('bcryptjs');
const { sequelize, User } = require('../models');

(async () => {
  const users = await User.findAll();
  let changed = 0;

  for (const user of users) {
    // хеши bcrypt начинаются с $2a$, $2b$ или $2y$ — такие пропускаем
    if (!/^\$2[aby]\$/.test(user.password)) {
      await user.update({ password: await bcrypt.hash(user.password, 10) });
      changed += 1;
    }
  }

  console.log(`Захешировано паролей: ${changed} из ${users.length}`);
  await sequelize.close();
})().catch((err) => {
  console.error('Ошибка:', err.message);
  process.exit(1);
});