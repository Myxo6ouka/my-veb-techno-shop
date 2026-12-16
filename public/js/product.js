/* ==========================================================
   TechnoShop | страница карточки товара | product.html?id=<id>
   Работает с:
     GET  /api/products/:id             товар (с Category и Manufacturer)
     GET  /api/auctions                 активные аукционы (ищем аукцион этого товара)
     GET  /api/auctions/:id             обновление цены аукциона
     POST /api/auctions/:id/buy         { delivery_method, delivery_address }  (нужен токен)
     GET  /api/products/:id/resource    расчёт остаточного ресурса (б/у)
     POST /api/complaints               { product_id }  (нужен токен)
     POST /api/cart/items               { product_id, quantity }  (нужен токен)
     GET  /api/cart                     счётчик корзины
   ========================================================== */
(function () {
  'use strict';

  /* ---------- CONFIG ---------- */
  const CONFIG = {
    productUrl: '/api/products',
    auctionsUrl: '/api/auctions',
    complaintsUrl: '/api/complaints',
    cartUrl: '/api/cart',
    suggestUrl: '/api/suggest',
    currency: 'Br',
    maxQty: 99,
    complaintThreshold: 3,   // сколько жалоб нужно для автоснижения цены (как THRESHOLD на сервере)
    suggestLimit: 6,
    debounceMs: 300
  };

  /* Состояние страницы */
  const S = {
    id: 0,
    product: null,
    auction: null,
    resource: null,
    resourceError: '',
    qty: 1,
    endsAt: 0,            // когда по часам браузера наступит следующее снижение цены
    timer: null,
    refreshing: false,
    reloadOnClose: false
  };

  /* ---------- Утилиты ---------- */
  const $ = (id) => document.getElementById(id);

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPrice(value) {
    const num = Number(value);
    if (value === null || value === undefined || value === '' || isNaN(num)) { return '—'; }
    return num.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      '\u00A0' + CONFIG.currency;
  }

  function plural(n, forms) {
    const m10 = n % 10;
    const m100 = n % 100;
    if (m10 === 1 && m100 !== 11) { return forms[0]; }
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) { return forms[1]; }
    return forms[2];
  }

  function formatMonths(value) {
    const m = Math.round(Number(value));
    if (!isFinite(m) || m <= 0) { return '0 мес.'; }
    const years = Math.floor(m / 12);
    const months = m % 12;
    const parts = [];
    if (years) { parts.push(years + ' ' + plural(years, ['год', 'года', 'лет'])); }
    if (months) { parts.push(months + ' мес.'); }
    return parts.join(' ');
  }

  function clock(totalSeconds) {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

  function debounce(fn, delay) {
    let timer;
    return function () {
      const args = arguments;
      const ctx = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(ctx, args); }, delay);
    };
  }

  function isLoggedIn() {
    return !!(window.TechnoAuth && window.TechnoAuth.isLoggedIn());
  }

  function openLogin() {
    if (window.TechnoAuth) { window.TechnoAuth.open('login'); } else { location.href = 'login.html'; }
  }

  function toast(text, type) {
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' toast--' + type : '');
    el.textContent = text;
    $('toast-box').appendChild(el);
    setTimeout(function () { el.remove(); }, 4200);
  }

  /* Заглушка, если у товара нет фото или ссылка не открылась */
  const PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">' +
    '<rect width="200" height="200" fill="#e2e8f0"/>' +
    '<text x="100" y="108" font-family="Arial" font-size="16" fill="#94a3b8" text-anchor="middle">Нет фото</text></svg>'
  );

  document.addEventListener('error', function (e) {
    const img = e.target;
    if (img && img.tagName === 'IMG' && img.classList.contains('product__img') && !img.dataset.failed) {
      img.dataset.failed = '1';
      img.src = PLACEHOLDER;
    }
  }, true);

  /* Запрос к API. auth=true: с токеном (при 401 TechnoAuth сам сбросит сессию).
     Всегда возвращает { ok, status, data }, ошибки сети тоже. */
  async function request(method, url, body, auth) {
    const opts = { method: method, headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let res;
    try {
      res = auth && window.TechnoAuth ? await window.TechnoAuth.fetch(url, opts) : await fetch(url, opts);
    } catch (e) {
      return { ok: false, status: 0, data: { message: 'Нет связи с сервером. Проверьте, что бэкенд запущен.' } };
    }
    let data = {};
    try { data = await res.json(); } catch (e) { /* не JSON */ }
    return { ok: res.ok, status: res.status, data: data || {} };
  }

  /* ---------- Загрузка данных ---------- */
  async function load() {
    stopTicker();
    $('product-error').classList.add('hidden');
    $('product-spinner').classList.remove('hidden');

    const pr = await request('GET', CONFIG.productUrl + '/' + S.id);
    if (!pr.ok) {
      $('product-spinner').classList.add('hidden');
      $('product-root').innerHTML = '';
      const box = $('product-error');
      box.textContent = pr.status === 404 ? 'Товар не найден.' : (pr.data.message || 'Не удалось загрузить товар.');
      box.classList.remove('hidden');
      return;
    }
    S.product = pr.data;
    if (S.product.status === 'Снят с продажи') { S.product.quantity = 0; }
    S.auction = null;
    S.resource = null;
    S.resourceError = '';

    const tasks = [loadAuction()];
    if (isUsed(S.product)) { tasks.push(loadResource()); }
    await Promise.all(tasks);

    $('product-spinner').classList.add('hidden');
    render();
  }

  // Ищем активный аукцион этого товара среди активных (сервер отдаёт до 100 последних)
  async function loadAuction() {
    const r = await request('GET', CONFIG.auctionsUrl);
    if (!r.ok || !Array.isArray(r.data)) { return; }
    S.auction = r.data.find(function (a) {
      return a.product && Number(a.product.id) === S.id;
    }) || null;
  }

  async function loadResource() {
    const r = await request('GET', CONFIG.productUrl + '/' + S.id + '/resource');
    if (r.ok) { S.resource = r.data; } else { S.resourceError = r.data.message || 'Не удалось рассчитать ресурс.'; }
  }

  function isUsed(p) { return p.used === true || p.used === 1; }

  /* ---------- Отрисовка ---------- */
  function render() {
    const p = S.product;
    const name = p.name || 'Товар #' + p.id;
    const qty = Number(p.quantity);
    const inStock = isNaN(qty) ? true : qty > 0;
    const used = isUsed(p);
    const catId = p.Category && p.Category.id ? p.Category.id : p.category_id;

    document.title = name + ' — TechnoShop';

    $('crumbs').innerHTML = '<a href="index.html">Главная</a><span aria-hidden="true">/</span>' +
      '<a href="catalog.html">Каталог</a>' +
      (p.Category && p.Category.name
        ? '<span aria-hidden="true">/</span><a href="catalog.html?category=' + encodeURIComponent(catId) + '">' +
          escapeHtml(p.Category.name) + '</a>'
        : '') +
      '<span aria-hidden="true">/</span><span>' + escapeHtml(name) + '</span>';

    let badges = used
      ? '<span class="badge badge--warning">Б/у</span>'
      : '<span class="badge badge--success">Новый</span>';
    if (S.auction) { badges += '<span class="badge"><i class="fi fi-rs-flame" aria-hidden="true"></i> Аукцион</span>'; }
    if (!inStock) { badges += '<span class="badge badge--danger">Нет в наличии</span>'; }

    const meta = [];
    if (p.Manufacturer && p.Manufacturer.name) { meta.push(p.Manufacturer.name); }
    if (p.Category && p.Category.name) { meta.push(p.Category.name); }

    const hasMarket = p.market_price !== null && p.market_price !== undefined && p.market_price !== '';
    const priceBlock = S.auction ? '' :
      '<div><div class="product__price">' + formatPrice(p.price) + '</div>' +
      (hasMarket ? '<div class="product__market">Рыночная цена: ' + formatPrice(p.market_price) + '</div>' : '') +
      '</div>';

    S.qty = 1;
    const maxQty = Math.min(isNaN(qty) ? CONFIG.maxQty : qty, CONFIG.maxQty);

    $('product-root').innerHTML =
      '<div class="product">' +
        '<div class="product__gallery"><img class="product__img" src="' + escapeHtml(p.image || PLACEHOLDER) +
          '" alt="' + escapeHtml(name) + '"></div>' +
        '<div class="product__info">' +
          '<div class="product__badges">' + badges + '</div>' +
          '<h1 class="product__title">' + escapeHtml(name) + '</h1>' +
          (meta.length ? '<p class="product__meta">' + escapeHtml(meta.join(' · ')) + '</p>' : '') +
          priceBlock +
          '<div id="auction-box"></div>' +
          '<p class="product__stock ' + (inStock ? 'is-ok' : 'is-out') + '">' +
            (inStock ? 'В наличии' + (isNaN(qty) ? '' : ': ' + qty + ' шт.') : 'Нет в наличии') + '</p>' +
          '<div class="product__buy">' +
            '<div class="qty" aria-label="Количество">' +
              '<button class="qty__btn" type="button" data-act="qty-minus" aria-label="Меньше"' + (inStock ? '' : ' disabled') + '>−</button>' +
              '<span class="qty__value" id="qty-value">1</span>' +
              '<button class="qty__btn" type="button" data-act="qty-plus" data-max="' + maxQty + '" aria-label="Больше"' + (inStock ? '' : ' disabled') + '>+</button>' +
            '</div>' +
            '<button class="btn" type="button" data-act="add-cart"' + (inStock ? '' : ' disabled') + '>В корзину</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="product-sections">' +
        descriptionHtml(p) +
        (used ? resourceHtml(p) : '') +
        complaintHtml(p) +
      '</div>';

    renderAuction(false);
    startTicker();
  }

  function descriptionHtml(p) {
    const rows = [];
    if (p.Manufacturer && p.Manufacturer.name) { rows.push(['Производитель', p.Manufacturer.name]); }
    if (p.Category && p.Category.name) { rows.push(['Категория', p.Category.name]); }
    if (p.year_of_issue) { rows.push(['Год выпуска', p.year_of_issue + ' г.']); }
    if (p.state) { rows.push(['Состояние', p.state]); }

    return '<section class="panel panel--wide">' +
      '<h2 class="panel__title">О товаре</h2>' +
      (p.description ? '<p class="product-description">' + escapeHtml(p.description) + '</p>'
                     : '<p class="text-muted">Описание пока не добавлено.</p>') +
      (rows.length
        ? '<dl class="kv">' + rows.map(function (r) {
            return '<dt>' + escapeHtml(r[0]) + '</dt><dd>' + escapeHtml(r[1]) + '</dd>';
          }).join('') + '</dl>'
        : '') +
      '</section>';
  }

  /* ----- Блок «Аукцион» ----- */
  function renderAuction(flash) {
    const box = $('auction-box');
    const a = S.auction;
    if (!box) { return; }
    if (!a) { box.innerHTML = ''; return; }

    const range = Number(a.start_price) - Number(a.min_price);
    const pct = range > 0 ? clamp(((a.start_price - a.current_price) / range) * 100, 0, 100) : 0;
    const qty = Number(S.product.quantity);
    const canBuy = isNaN(qty) ? true : qty > 0;

    let next;
    if (a.at_min_price || a.next_drop_in_seconds == null) {
      next = '<p class="auction__min">Достигнута минимальная цена: дешевле уже не будет.</p>' +
        (a.close_in_seconds == null ? ''
          : '<p class="auction__next">Аукцион закроется через</p>' +
            '<div class="auction__timer" id="auc-timer">' + clock(a.close_in_seconds) + '</div>');
    } else {
      next = '<p class="auction__next">Следующее снижение (−' + formatPrice(a.price_step) + ') через</p>' +
        '<div class="auction__timer" id="auc-timer" aria-live="off">' + clock(Math.max(0, a.next_drop_in_seconds)) + '</div>';
    }

    box.innerHTML =
      '<section class="panel auction" aria-label="Аукцион с падающей ценой">' +
        '<div class="auction__head">' +
          '<h2 class="auction__title"><i class="fi fi-rs-flame" aria-hidden="true"></i> Аукцион №' + escapeHtml(a.id) + '</h2>' +
          '<span class="auction__sale">−' + escapeHtml(a.discount_percent) + '%</span>' +
        '</div>' +
        '<div class="auction__price-row">' +
          '<span class="auction__price' + (flash ? ' is-dropped' : '') + '">' + formatPrice(a.current_price) + '</span>' +
          '<span class="auction__old">' + formatPrice(a.start_price) + '</span>' +
        '</div>' +
        '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pct) + '">' +
          '<span class="progress__fill" style="width:' + pct + '%"></span></div>' +
        '<p class="auction__hint">Минимальная цена: ' + formatPrice(a.min_price) +
          ' · шаг ' + formatPrice(a.price_step) + ' каждые ' + escapeHtml(a.interval_minutes) + ' мин</p>' +
        next +
        '<button class="btn btn--accent btn--block" type="button" data-act="buy-auction"' +
          (canBuy ? '' : ' disabled') + '>' + (canBuy ? 'Купить за ' + formatPrice(a.current_price) : 'Нет в наличии') + '</button>' +
      '</section>';
  }

  /* ----- Блок «Ресурс б/у» ----- */
  function resourceHtml(p) {
    let body;
    if (S.resourceError) {
      body = '<p class="text-muted">' + escapeHtml(S.resourceError) + '</p>';
    } else if (S.resource) {
      const r = S.resource;
      const failure = Math.round(Number(r.probability_of_failure) * 1000) / 10;
      const wear = Number(r.wear_percent);

      let verdictCls = 'verdict--ok';
      if (r.remaining_months === 0 || /Низкий|исчерпан/i.test(r.verdict || '')) { verdictCls = 'verdict--bad'; }
      else if (/Средний/i.test(r.verdict || '')) { verdictCls = 'verdict--warn'; }

      const tone = function (v, warn, bad) { return v >= bad ? 'bad' : (v >= warn ? 'warn' : 'ok'); };

      body =
        (r.verdict ? '<div class="verdict ' + verdictCls + '">' + escapeHtml(r.verdict) + '</div>' : '') +
        '<p class="resource__big">Осталось: ' + escapeHtml(formatMonths(r.remaining_months)) + '</p>' +
        '<div class="meter-row"><div class="meter-row__label"><span>Износ</span><strong>' + wear + '%</strong></div>' +
          '<div class="meter"><span class="meter__fill meter__fill--' + tone(wear, 40, 70) + '" style="width:' + clamp(wear, 0, 100) + '%"></span></div></div>' +
        '<div class="meter-row"><div class="meter-row__label"><span>Вероятность отказа</span><strong>' + failure + '%</strong></div>' +
          '<div class="meter"><span class="meter__fill meter__fill--' + tone(failure, 10, 30) + '" style="width:' + clamp(failure, 0, 100) + '%"></span></div></div>' +
        '<dl class="kv">' +
          (r.state || p.state ? '<dt>Состояние</dt><dd>' + escapeHtml(r.state || p.state) + '</dd>' : '') +
          (r.year_of_issue ? '<dt>Год выпуска</dt><dd>' + escapeHtml(r.year_of_issue) + '</dd>' : '') +
          '<dt>Возраст</dt><dd>' + escapeHtml(formatMonths(r.age_months)) + '</dd>' +
          '<dt>Типовой срок службы</dt><dd>' + escapeHtml(formatMonths(r.base_months)) + '</dd>' +
          '<dt>Коэффициент состояния</dt><dd>×' + escapeHtml(r.condition_factor) + '</dd>' +
        '</dl>' +
        '<p class="form-hint">Расчёт ориентировочный: учитываются категория, год выпуска и состояние.</p>';
    } else {
      body = '<p class="text-muted">Данные о ресурсе недоступны.</p>';
    }
    return '<section class="panel"><h2 class="panel__title">Остаточный ресурс (б/у)</h2>' + body + '</section>';
  }

  /* ----- Блок «Жалоба» ----- */
  function complaintHtml(p) {
    const hasMarket = p.market_price !== null && p.market_price !== undefined && p.market_price !== '';
    const price = Number(p.price);
    const market = Number(p.market_price);
    const over = hasMarket && price > market;
    const overPct = over && market > 0 ? Math.round(((price - market) / market) * 1000) / 10 : 0;

    let info;
    if (!hasMarket) {
      info = 'Рыночная цена для этого товара не указана.';
    } else if (over) {
      info = 'Цена магазина ' + formatPrice(price) + ' выше рыночной (' + formatPrice(market) + ') на ' + overPct + '%.';
    } else {
      info = 'Цена магазина ' + formatPrice(price) + ' не выше рыночной (' + formatPrice(market) + ').';
    }
    const canComplain = !hasMarket || over;

    return '<section class="panel">' +
      '<h2 class="panel__title">Цена кажется завышенной?</h2>' +
      '<p class="complaint__text">' + escapeHtml(info) + ' Если на цену пожалуются ' + CONFIG.complaintThreshold +
        ' покупателя, она будет автоматически снижена (но не ниже рыночной).</p>' +
      '<button class="btn btn--outline" type="button" data-act="complaint"' + (canComplain ? '' : ' disabled') + '>' +
        (canComplain ? '<i class="fi fi-rs-flag" aria-hidden="true"></i> Пожаловаться на цену' : 'Цена не выше рыночной') + '</button>' +
      '<div class="complaint__result" id="complaint-result" aria-live="polite"></div>' +
      '</section>';
  }

  /* ---------- Таймер аукциона ---------- */
  function startTicker() {
    stopTicker();
    const a = S.auction;
    const seconds = a ? secondsLeft(a) : null;
    if (seconds == null) { return; }
    S.endsAt = Date.now() + Math.max(1, seconds) * 1000;
    S.timer = setInterval(tick, 1000);
  }

  // До следующего события: снижения цены или закрытия аукциона на минимальной цене
  function secondsLeft(a) {
    return a.at_min_price ? a.close_in_seconds : a.next_drop_in_seconds;
  }

  function stopTicker() {
    if (S.timer) { clearInterval(S.timer); S.timer = null; }
  }

  function tick() {
    const el = $('auc-timer');
    if (!el || !S.auction) { return; }
    const left = Math.ceil((S.endsAt - Date.now()) / 1000);
    if (left > 0) {
      el.textContent = clock(left);
    } else {
      el.textContent = 'Обновляем цену…';
      refreshAuction();
    }
  }

  // Таймер дошёл до нуля: запрашиваем у сервера свежую цену
  async function refreshAuction() {
    if (S.refreshing || !S.auction) { return; }
    S.refreshing = true;
    await new Promise(function (resolve) { setTimeout(resolve, 600); });

    const r = await request('GET', CONFIG.auctionsUrl + '/' + S.auction.id);
    S.refreshing = false;

    if (r.status === 404) { load(); return; }
    if (!r.ok) { S.endsAt = Date.now() + 5000; return; }   // повторим через 5 с

    const a = r.data;
    if (a.status !== 'Активен') {
      toast('Аукцион завершён', '');
      load();
      return;
    }
    const dropped = Number(a.current_price) < Number(S.auction.current_price);
    S.auction = a;
    if (secondsLeft(a) != null) {
      S.endsAt = Date.now() + Math.max(1, secondsLeft(a)) * 1000;
    } else {
      stopTicker();
    }
    renderAuction(dropped);
    if (dropped) { toast('Цена снизилась до ' + formatPrice(a.current_price), 'ok'); }
  }

  // Вкладка была в фоне и таймер «заснул»: при возвращении сверяем цену
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && S.auction) { refreshAuction(); }
  });

  /* ---------- Модальное окно ---------- */
  function removeModal() {
    const el = $('pmodal');
    if (el) { el.remove(); }
    document.body.classList.remove('pmodal-open');
  }

  function closeModal() {
    removeModal();
    if (S.reloadOnClose) {
      S.reloadOnClose = false;
      load();
    }
  }

  function openModal(html) {
    removeModal();
    const el = document.createElement('div');
    el.className = 'pmodal';
    el.id = 'pmodal';
    el.innerHTML = '<div class="pmodal__dialog" role="dialog" aria-modal="true">' +
      '<button class="pmodal__close" type="button" data-act="modal-close" aria-label="Закрыть">×</button>' +
      '<div id="pmodal-body">' + html + '</div></div>';
    document.body.appendChild(el);
    document.body.classList.add('pmodal-open');
  }

  function openBuyModal() {
    const a = S.auction;
    if (!a) { return; }
    if (!isLoggedIn()) { openLogin(); return; }

    openModal(
      '<h2 class="pmodal__title">Покупка по аукциону</h2>' +
      '<p class="text-muted">' + escapeHtml(S.product.name) + '</p>' +
      '<p>Цена сейчас: <strong>' + formatPrice(a.current_price) + '</strong></p>' +
      '<p class="form-hint">Цена на аукционе только снижается: вы заплатите цену на момент подтверждения.</p>' +
      '<div id="delivery-choices">' +
        '<label class="choice is-active"><input type="radio" name="bd" value="Самовывоз" checked> Самовывоз</label>' +
        '<label class="choice"><input type="radio" name="bd" value="Курьер"> Доставка курьером</label>' +
      '</div>' +
      '<div class="form-group hidden" id="bd-address-box">' +
        '<label class="form-label" for="bd-address">Адрес доставки</label>' +
        '<input class="form-control" id="bd-address" maxlength="255" placeholder="Город, улица, дом, квартира" autocomplete="street-address">' +
      '</div>' +
      '<div class="form-error" id="buy-error"></div>' +
      '<button class="btn btn--block mt-4" type="button" data-act="do-buy">Подтвердить покупку</button>'
    );
  }

  async function doBuy(btn) {
    const a = S.auction;
    if (!a) { return; }
    const method = document.querySelector('input[name="bd"]:checked').value;
    const address = $('bd-address').value.trim();
    const err = $('buy-error');
    err.textContent = '';

    if (method === 'Курьер' && (address.length < 5 || address.length > 255)) {
      err.textContent = 'Укажите адрес доставки (от 5 до 255 символов)';
      return;
    }

    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Оформляем…';

    const r = await request('POST', CONFIG.auctionsUrl + '/' + a.id + '/buy',
      { delivery_method: method, delivery_address: address }, true);

    if (!r.ok) {
      err.textContent = r.data.message || 'Не удалось оформить покупку';
      btn.disabled = false;
      btn.textContent = label;
      if (r.status === 409) { S.reloadOnClose = true; }   // аукцион закрыт или товар закончился
      return;
    }

    const o = r.data.order || {};
    S.reloadOnClose = true;
    $('pmodal-body').innerHTML =
      '<h2 class="pmodal__title"><i class="fi fi-rs-check" aria-hidden="true"></i> Товар ваш!</h2>' +
      '<p>Заказ №' + escapeHtml(o.id) + ' на сумму <strong>' + formatPrice(o.total_amount) + '</strong> оформлен.</p>' +
      '<p>Статус оплаты: ' + escapeHtml(o.payment_status) + '.</p>' +
      (o.pickup_code ? '<p>Код получения: <strong class="pickup-code">' + escapeHtml(o.pickup_code) + '</strong></p>' : '') +
      (o.delivery_address ? '<p>Адрес доставки: ' + escapeHtml(o.delivery_address) + '</p>' : '') +
      '<a class="btn btn--block" href="cart.html?pay=' + encodeURIComponent(o.id) + '">Оплатить заказ</a>' +
      '<p class="form-hint">Оплатить можно и позже в личном кабинете.</p>' +
      '<button class="btn btn--outline btn--block" type="button" data-act="modal-close">Позже</button>';
  }

  /* ---------- Жалоба ---------- */
  async function sendComplaint(btn) {
    if (!isLoggedIn()) { openLogin(); return; }

    const box = $('complaint-result');
    box.innerHTML = '';
    btn.disabled = true;

    const r = await request('POST', CONFIG.complaintsUrl, { product_id: S.id }, true);

    if (!r.ok) {
      box.innerHTML = '<div class="alert alert--danger">' + escapeHtml(r.data.message || 'Не удалось отправить жалобу') + '</div>';
      // 409: жалоба уже подана или цена не выше рыночной: повторять бессмысленно
      if (r.status !== 409) { btn.disabled = false; }
      return;
    }

    const d = r.data;
    if (d.price_changed) {
      toast('Цена пересмотрена: было ' + formatPrice(d.old_price) + ', стало ' + formatPrice(d.price), 'ok');
      load();   // перерисуем карточку с новой ценой
      return;
    }

    const threshold = Number(d.threshold) || CONFIG.complaintThreshold;
    const count = Number(d.complaints_count) || 0;
    btn.textContent = 'Жалоба отправлена ✓';
    box.innerHTML =
      '<div class="alert alert--success">' + escapeHtml(d.message || 'Жалоба принята') + '</div>' +
      '<div class="meter-row"><div class="meter-row__label"><span>Жалоб на эту цену</span><strong>' +
        count + ' из ' + threshold + '</strong></div>' +
        '<div class="meter"><span class="meter__fill meter__fill--warn" style="width:' +
        clamp((count / threshold) * 100, 0, 100) + '%"></span></div></div>' +
      (d.note ? '<p class="form-hint">' + escapeHtml(d.note) + '</p>' : '');
  }

  /* ---------- Корзина ---------- */
  function setCartCount(cart) {
    $('cart-count').textContent = cart && cart.items_count ? cart.items_count : 0;
  }

  async function initCartCounter() {
    if (!isLoggedIn()) { setCartCount(null); return; }
    const r = await request('GET', CONFIG.cartUrl, undefined, true);
    if (r.ok) { setCartCount(r.data); }
  }

  async function addToCart(btn) {
    if (!isLoggedIn()) { openLogin(); return; }
    const label = btn.textContent;
    btn.disabled = true;

    const r = await request('POST', CONFIG.cartUrl + '/items', { product_id: S.id, quantity: S.qty }, true);
    if (r.ok) {
      setCartCount(r.data);
      btn.textContent = 'Добавлено ✓';
      toast('Товар добавлен в корзину', 'ok');
    } else {
      toast(r.data.message || 'Не удалось добавить в корзину', 'err');
    }
    setTimeout(function () {
      btn.textContent = label;
      btn.disabled = false;
    }, 1200);
  }

  function changeQty(delta, max) {
    const next = clamp(S.qty + delta, 1, max || CONFIG.maxQty);
    S.qty = next;
    $('qty-value').textContent = String(next);
  }

  /* ---------- События ---------- */
  function initEvents() {
    document.addEventListener('click', function (e) {
      if (e.target.id === 'pmodal') { closeModal(); return; }   // клик по затемнению

      const el = e.target.closest('[data-act]');
      if (!el) { return; }
      const act = el.getAttribute('data-act');

      if (act === 'qty-minus') { changeQty(-1); }
      else if (act === 'qty-plus') { changeQty(1, Number(el.getAttribute('data-max'))); }
      else if (act === 'add-cart') { addToCart(el); }
      else if (act === 'buy-auction') { openBuyModal(); }
      else if (act === 'do-buy') { doBuy(el); }
      else if (act === 'complaint') { sendComplaint(el); }
      else if (act === 'modal-close') { closeModal(); }
    });

    // переключение способа получения в окне покупки
    document.addEventListener('change', function (e) {
      if (e.target.name !== 'bd') { return; }
      const courier = e.target.value === 'Курьер';
      $('bd-address-box').classList.toggle('hidden', !courier);
      Array.prototype.forEach.call(document.querySelectorAll('#delivery-choices .choice'), function (label) {
        label.classList.toggle('is-active', label.contains(e.target));
      });
      if (courier) { $('bd-address').focus(); }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && $('pmodal')) { closeModal(); }
    });

    document.addEventListener('auth:login', initCartCounter);
    document.addEventListener('auth:logout', function () { setCartCount(null); });
  }

  /* ---------- Поиск в шапке (ведёт в каталог) ---------- */
  function initSearch() {
    const form = $('search-form');
    const input = $('search-input');
    const dropdown = $('search-dropdown');
    let suggestId = 0;

    function hideDropdown() {
      dropdown.classList.add('hidden');
      dropdown.innerHTML = '';
    }

    function goSearch(text) {
      const q = text.trim().slice(0, 100);
      location.href = 'catalog.html' + (q ? '?search=' + encodeURIComponent(q) : '');
    }

    const suggest = debounce(async function () {
      const query = input.value.trim();
      if (!query) { hideDropdown(); return; }
      const current = ++suggestId;
      const r = await request('GET', CONFIG.suggestUrl + '?q=' + encodeURIComponent(query) + '&limit=' + CONFIG.suggestLimit);
      if (current !== suggestId) { return; }
      if (!r.ok || !Array.isArray(r.data)) { hideDropdown(); return; }
      dropdown.innerHTML = r.data.length
        ? r.data.map(function (p) {
            return '<a class="search__item" href="#" role="option" data-name="' + escapeHtml(p.name) + '">' +
              '<span>' + escapeHtml(p.name) + '</span><strong>' + formatPrice(p.price) + '</strong></a>';
          }).join('')
        : '<div class="search__empty">Ничего не найдено</div>';
      dropdown.classList.remove('hidden');
    }, CONFIG.debounceMs);

    input.addEventListener('input', suggest);
    input.addEventListener('keydown', function (e) { if (e.key === 'Escape') { hideDropdown(); } });
    form.addEventListener('submit', function (e) { e.preventDefault(); goSearch(input.value); });
    dropdown.addEventListener('click', function (e) {
      const item = e.target.closest('.search__item');
      if (!item) { return; }
      e.preventDefault();
      goSearch(item.getAttribute('data-name'));
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.search')) { hideDropdown(); }
    });
  }

  function initBurger() {
    const burger = $('burger');
    const nav = $('main-nav');
    burger.addEventListener('click', function () {
      const open = nav.classList.toggle('is-open');
      burger.setAttribute('aria-expanded', String(open));
    });
  }

  /* ---------- Старт ---------- */
  function init() {
    initBurger();
    initSearch();
    initEvents();
    initCartCounter();

    const raw = new URLSearchParams(location.search).get('id') || '';
    if (!/^\d+$/.test(raw) || Number(raw) < 1) {
      $('product-spinner').classList.add('hidden');
      const box = $('product-error');
      box.innerHTML = 'Не указан товар. <a href="catalog.html">Перейти в каталог</a>';
      box.classList.remove('hidden');
      return;
    }
    S.id = Number(raw);
    load();
  }

  document.addEventListener('DOMContentLoaded', init);
})();