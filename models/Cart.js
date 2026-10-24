const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('Cart', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.INTEGER, allowNull: false, unique: true },
  // применённый к корзине промокод (NULL, если промокод не применён)
  promo_code_id: { type: DataTypes.INTEGER, allowNull: true }
}, { tableName: 'carts' });