const { runDropCycle } = require('./auctionService');
const { recalcAll } = require('./resourceService');

let timers = [];

// Запускает фоновые задачи:
//   1) каждые AUCTION_TICK_SECONDS секунд (по умолчанию 60) снижает цену на аукционах;
//   2) при старте и затем раз в сутки пересчитывает остаточный ресурс б/у техники.
// Отключить всё можно переменной SCHEDULER=off в .env.
function startScheduler() {
  if (String(process.env.SCHEDULER || '').toLowerCase() === 'off') {
    console.log('Планировщик отключён (SCHEDULER=off)');
    return;
  }
  const tick = Math.max(5, Number(process.env.AUCTION_TICK_SECONDS) || 60);

  let dropping = false; // защита от наложения: новый проход не стартует, пока идёт прошлый
  const dropJob = async () => {
    if (dropping) return;
    dropping = true;
    try {
      const n = await runDropCycle();
      if (n > 0) console.log(`[аукцион] цена снижена у аукционов: ${n}`);
    } catch (err) {
      console.error('[аукцион] ошибка цикла:', err);
    } finally {
      dropping = false;
    }
  };

  const resourceJob = async () => {
    try {
      const r = await recalcAll();
      console.log(`[ресурс] пересчитано товаров: ${r.updated}, без года выпуска: ${r.skipped}`);
    } catch (err) {
      console.error('[ресурс] ошибка пересчёта:', err);
    }
  };

  dropJob();
  resourceJob();
  timers.push(setInterval(dropJob, tick * 1000));
  timers.push(setInterval(resourceJob, 24 * 60 * 60 * 1000));
  console.log(`Планировщик запущен: снижение цен каждые ${tick} с, пересчёт ресурса раз в сутки`);
}

function stopScheduler() {
  timers.forEach(clearInterval);
  timers = [];
}

module.exports = { startScheduler, stopScheduler };