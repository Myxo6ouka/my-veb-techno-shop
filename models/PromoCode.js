const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('PromoCode', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  code: { type: DataTypes.STRING, allowNull: false, unique: true },
  discount_percent: { type: DataTypes.INTEGER, allowNull: false },
  expiration_date: { type: DataTypes.DATE, allowNull: false },
  usage_limit: { type: DataTypes.INTEGER, defaultValue: 1 }
}, { tableName: 'promo_codes' });