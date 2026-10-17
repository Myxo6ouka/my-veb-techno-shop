require('dotenv').config();
const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET;
if (!SECRET) {
  throw new Error('В файле .env не задан JWT_SECRET');
}

const EXPIRES_IN = process.env.JWT_EXPIRES_IN || '2h';

// Выдача токена: внутри только id и роль пользователя (пароль и email не кладём)
function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, SECRET, {
    algorithm: 'HS256',
    expiresIn: EXPIRES_IN
  });
}

// Проверка токена: бросает ошибку, если подпись неверна или срок истёк
function verifyToken(token) {
  return jwt.verify(token, SECRET, { algorithms: ['HS256'] });
}

module.exports = { signToken, verifyToken };