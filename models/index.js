const sequelize = require('../config/database');
const User = require('./User');
const Category = require('./Category');
const Manufacturer = require('./Manufacturer');
const Product = require('./Product');
const PriceHistory = require('./PriceHistory');
const PromoCode = require('./PromoCode');
const Order = require('./Order');
const OrderItem = require('./OrderItem');
const Cart = require('./Cart');
const CartItem = require('./CartItem');
const Auction = require('./Auction');
const PriceComplaint = require('./PriceComplaint');

// 1. Товары, Категории и Производители
Category.hasMany(Product, { foreignKey: 'category_id' });
Product.belongsTo(Category, { foreignKey: 'category_id' });

Manufacturer.hasMany(Product, { foreignKey: 'manufacturer_id' });
Product.belongsTo(Manufacturer, { foreignKey: 'manufacturer_id' });

// 2. История цен
Product.hasMany(PriceHistory, { foreignKey: 'product_id' });
PriceHistory.belongsTo(Product, { foreignKey: 'product_id' });

// 3. Заказы и Состав заказа
User.hasMany(Order, { foreignKey: 'user_id' });
Order.belongsTo(User, { foreignKey: 'user_id' });

Order.hasMany(OrderItem, { foreignKey: 'order_id' });
OrderItem.belongsTo(Order, { foreignKey: 'order_id' });

Product.hasMany(OrderItem, { foreignKey: 'product_id' });
OrderItem.belongsTo(Product, { foreignKey: 'product_id' });

// 4. Корзина и Элементы корзины
User.hasOne(Cart, { foreignKey: 'user_id' });
Cart.belongsTo(User, { foreignKey: 'user_id' });

Cart.hasMany(CartItem, { foreignKey: 'cart_id' });
CartItem.belongsTo(Cart, { foreignKey: 'cart_id' });

Product.hasMany(CartItem, { foreignKey: 'product_id' });
CartItem.belongsTo(Product, { foreignKey: 'product_id' });

Order.hasMany(CartItem, { foreignKey: 'order_id' });
CartItem.belongsTo(Order, { foreignKey: 'order_id' });

// 5. Аукционы
Product.hasMany(Auction, { foreignKey: 'product_id' });
Auction.belongsTo(Product, { foreignKey: 'product_id' });

// 6. Жалобы на цену
User.hasMany(PriceComplaint, { foreignKey: 'user_id' });
PriceComplaint.belongsTo(User, { foreignKey: 'user_id' });

Product.hasMany(PriceComplaint, { foreignKey: 'product_id' });
PriceComplaint.belongsTo(Product, { foreignKey: 'product_id' });

PromoCode.hasMany(Cart, { foreignKey: 'promo_code_id' });
Cart.belongsTo(PromoCode, { foreignKey: 'promo_code_id' });

module.exports = {
  sequelize,
  User,
  Category,
  Manufacturer,
  Product,
  PriceHistory,
  PromoCode,
  Order,
  OrderItem,
  Cart,
  CartItem,
  Auction,
  PriceComplaint
};