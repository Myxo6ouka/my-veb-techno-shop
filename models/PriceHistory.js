const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('PriceHistory', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  product_id: { type: DataTypes.INTEGER, allowNull: false },
  old_price: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  new_price: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  reason: { type: DataTypes.STRING },
  changed_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW }
}, { tableName: 'price_history' });