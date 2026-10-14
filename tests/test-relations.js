const { Order, OrderItem, Product, User, Category } = require('../models');

(async () => {
  const orders = await Order.findAll({
    include: [User, { model: OrderItem, include: [Product] }]
  });
  console.log(JSON.stringify(orders, null, 2));

  const products = await Product.findAll({ include: [Category] });
  console.log(products.map(p => `${p.name} → ${p.Category?.name}`));
  process.exit();
})().catch(e => { console.error(e.message); process.exit(1); });