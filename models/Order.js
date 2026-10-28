const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('Order', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  user_id: { type: DataTypes.INTEGER, allowNull: false },
  total_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  discount_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  delivery_method: { type: DataTypes.STRING(50), allowNull: false, defaultValue: 'Самовывоз' },
  // новое в день 10: адрес для доставки курьером (при самовывозе NULL)
  delivery_address: { type: DataTypes.STRING(255), allowNull: true },
  status: { type: DataTypes.STRING(50), allowNull: false, defaultValue: 'Новый' },
  payment_status: { type: DataTypes.STRING(50), allowNull: false, defaultValue: 'Ожидает оплаты' },
  // новое в день 10: чем оплачен заказ ('Карта' / 'Наличные'), пока не оплачивали NULL
  payment_method: { type: DataTypes.STRING(30), allowNull: true },
  pickup_code: { type: DataTypes.STRING(20), allowNull: true },
  created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
}, { tableName: 'orders', timestamps: false });