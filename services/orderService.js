const { OrderItem, Product } = require('../models');

const CANCELLED = 'Отменён';

// Отмена заказа внутри транзакции t: товары возвращаются на склад,
// у оплаченного заказа статус оплаты становится «Возврат».
// Заказ должен быть заранее заблокирован (lock), чтобы остаток не вернулся дважды.
async function cancelOrder(order, t) {
  const items = await OrderItem.findAll({ where: { order_id: order.id }, transaction: t });
  const sorted = [...items].sort((a, b) => a.product_id - b.product_id); // одинаковый порядок блокировок
  for (const it of sorted) {
    const product = await Product.findByPk(it.product_id, { transaction: t, lock: t.LOCK.UPDATE });
    if (product) await product.update({ quantity: product.quantity + it.quantity }, { transaction: t });
  }
  const vals = { status: CANCELLED };
  if (order.payment_status === 'Оплачен') vals.payment_status = 'Возврат';
  await order.update(vals, { transaction: t });
}

module.exports = { cancelOrder, CANCELLED };
