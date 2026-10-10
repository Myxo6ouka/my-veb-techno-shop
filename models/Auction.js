const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('Auction', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  product_id: { type: DataTypes.INTEGER, allowNull: false },
  start_price: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  current_price: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  min_price: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  interval_minutes: { type: DataTypes.INTEGER, defaultValue: 10 },
  status: { type: DataTypes.STRING, defaultValue: 'Активен' }
}, { tableName: 'auctions' });