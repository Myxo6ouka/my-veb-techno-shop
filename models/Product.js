const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('Product', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  category_id: { type: DataTypes.INTEGER, allowNull: false },
  manufacturer_id: { type: DataTypes.INTEGER, allowNull: false },
  name: { type: DataTypes.STRING, allowNull: false },
  description: { type: DataTypes.TEXT },
  price: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  market_price: { type: DataTypes.DECIMAL(10, 2) },
  year_of_issue: { type: DataTypes.INTEGER },
  state: { type: DataTypes.STRING },
  image: { type: DataTypes.STRING },
  quantity: { type: DataTypes.INTEGER, defaultValue: 0 },
  probability_of_failure: { type: DataTypes.FLOAT },
  status: { type: DataTypes.STRING },
  remaining_service_life: { type: DataTypes.INTEGER },
  used: { type: DataTypes.BOOLEAN, defaultValue: false }
}, { tableName: 'products' });