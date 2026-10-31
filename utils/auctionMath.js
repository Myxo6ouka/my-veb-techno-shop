// Чистая математика аукциона с падающей ценой (без базы данных, поэтому легко проверяется).
// Деньги считаем в копейках (целые числа).

const toCents = (v) => Math.round(Number(v) * 100);

// Что произошло с ценой к моменту now.
// Возвращает { price (в копейках), steps, lastDropAt, atMin }.
//   steps       сколько шагов снижения набежало с последнего снижения
//   lastDropAt  новое «время последнего снижения» (сдвигается ровно на steps интервалов,
//               чтобы ритм не «уплывал», даже если таймер сработал с опозданием)
//   atMin       цена достигла минимальной
function computeDrop(a, now = new Date()) {
  const current = toCents(a.current_price);
  const min = toCents(a.min_price);
  const step = a.price_step == null ? 0 : toCents(a.price_step);
  const last = a.last_drop_at ? new Date(a.last_drop_at) : null;

  const out = { price: current, steps: 0, lastDropAt: last, atMin: current <= min };
  if (a.status !== 'Активен' || step <= 0 || !last || out.atMin) return out;

  const interval = Number(a.interval_minutes) * 60000;
  if (!(interval > 0)) return out;

  let steps = Math.floor((now.getTime() - last.getTime()) / interval);
  if (steps <= 0) return out;

  steps = Math.min(steps, Math.ceil((current - min) / step)); // ниже минимума не опускаемся
  const price = Math.max(min, current - steps * step);

  out.steps = steps;
  out.price = price;
  out.atMin = price <= min;
  out.lastDropAt = out.atMin ? now : new Date(last.getTime() + steps * interval);
  return out;
}

// Когда будет следующее снижение (или null, если снижения больше не будет)
function nextDropAt(a, drop) {
  const step = a.price_step == null ? 0 : toCents(a.price_step);
  if (a.status !== 'Активен' || drop.atMin || step <= 0 || !drop.lastDropAt) return null;
  return new Date(drop.lastDropAt.getTime() + Number(a.interval_minutes) * 60000);
}

module.exports = { computeDrop, nextDropAt, toCents };