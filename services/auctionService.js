const { sequelize, Auction, Product, PriceHistory } = require('../models');
const { computeDrop } = require('../utils/auctionMath');

// Применяет к аукциону все набежавшие снижения цены. Вызывать ВНУТРИ транзакции t,
// аукцион уже должен быть загружен с блокировкой. Возвращает { changed, drop }.
async function settleAuction(auction, t, now = new Date()) {
  const drop = computeDrop(auction, now);
  if (drop.steps === 0) return { changed: false, drop };

  const newPrice = drop.price / 100;
  const product = await Product.findByPk(auction.product_id, { transaction: t, lock: t.LOCK.UPDATE });

  await auction.update({ current_price: newPrice, last_drop_at: drop.lastDropAt }, { transaction: t });

  if (product) {
    const oldPrice = Number(product.price);
    await product.update({ price: newPrice }, { transaction: t }); // цена в каталоге = цена аукциона
    if (oldPrice !== newPrice) {
      await PriceHistory.create({
        product_id: product.id,
        old_price: oldPrice,
        new_price: newPrice,
        reason: `Аукцион №${auction.id}: снижение цены (шагов: ${drop.steps})`,
        changed_at: now
      }, { transaction: t });
    }
  }
  return { changed: true, drop };
}

// Один проход таймера: все активные аукционы. Каждый в своей транзакции,
// ошибка в одном аукционе не мешает остальным. Возвращает число аукционов с новой ценой.
async function runDropCycle(now = new Date()) {
  const active = await Auction.findAll({ where: { status: 'Активен' } });
  let changed = 0;
  for (const a of active) {
    try {
      const res = await sequelize.transaction(async (t) => {
        const fresh = await Auction.findByPk(a.id, { transaction: t, lock: t.LOCK.UPDATE });
        if (!fresh || fresh.status !== 'Активен') return { changed: false };
        return settleAuction(fresh, t, now);
      });
      if (res.changed) changed++;
    } catch (err) {
      console.error(`Аукцион №${a.id}: ошибка снижения цены:`, err);
    }
  }
  return changed;
}

module.exports = { settleAuction, runDropCycle };