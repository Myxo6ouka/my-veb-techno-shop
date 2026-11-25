const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('Auction', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  product_id: { type: DataTypes.INTEGER, allowNull: false },
  start_price: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  current_price: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  min_price: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  interval_minutes: { type: DataTypes.INTEGER, defaultValue: 10 },
  // 'Активен' / 'Продан' / 'Отменён'
  status: { type: DataTypes.STRING, defaultValue: 'Активен' },
  // новое в день 11: на сколько рублей цена падает за один интервал
  price_step: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
  // новое в день 11: когда цена снижалась в последний раз (от этого момента идёт отсчёт интервала)
  last_drop_at: { type: DataTypes.DATE, allowNull: true },
  // Время достижения минимальной цены: после него аукцион закрывается через 30 секунд
  min_price_reached_at: { type: DataTypes.DATE, allowNull: true },
  // новое в день 11: когда аукцион закончился (продан или отменён)
  finished_at: { type: DataTypes.DATE, allowNull: true }
}, { tableName: 'auctions', timestamps: false });