/* ==========================================================
   TechnoShop | страница аукционов | auctions.html
   Работает с:
     GET /api/auctions        активные аукционы (ответ: массив)
     GET /api/auctions/:id    свежая цена одного аукциона
     GET /api/cart            счётчик корзины
   Страница только для вошедших: гостю показывается приглашение
   зарегистрироваться или войти (кнопки с data-auth-open открывают окно из auth.js).
   ========================================================== */
(function () {
  'use strict';

  /* ---------- CONFIG ---------- */
  const CONFIG = {
    auctionsUrl: '/api/auctions',
    cartUrl: '/api/cart',
    suggestUrl: '/api/suggest',
    currency: 'Br',
    listRefreshMs: 30000,    // как часто сверять список (новые и завершённые аукционы)
    suggestLimit: 6,
    debounceMs: 300
  };

  /* Состояние страницы */
  const S = {
    items: new Map(),        // id -> { data, endsAt }  endsAt: когда по часам браузера снизится цена
    timer: null,
    poll: null,
    refreshing: new Set(),   // id аукционов, у которых уже идёт обновление цены
    loadId: 0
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
      ' ' + CONFIG.currency;
  }

  function plural(n, forms) {
    const m10 = n % 10;
    const m100 = n % 100;
    if (m10 === 1 && m100 !== 11) { return forms[0]; }
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) { return forms[1]; }
    return forms[2];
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

  /* Заглушка, если у товара нет фото или ссылка не открылась */
  const PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">' +
    '<rect width="200" height="200" fill="#e2e8f0"/>' +
    '<text x="100" y="108" font-family="Arial" font-size="16" fill="#94a3b8" text-anchor="middle">Нет фото</text></svg>'
  );

  document.addEventListener('error', function (e) {
    const img = e.target;
    if (img && img.tagName === 'IMG' && img.classList.contains('auction-card__img') && !img.dataset.failed) {
      img.dataset.failed = '1';
      img.src = PLACEHOLDER;
    }
  }, true);

  /* Запрос к API. Всегда возвращает { ok, status, data }, ошибки сети тоже. */
  async function request(url, auth) {
    let res;
    try {
      res = auth && window.TechnoAuth ? await window.TechnoAuth.fetch(url, {}) : await fetch(url);
    } catch (e) {
      return { ok: false, status: 0, data: { message: 'Нет связи с сервером. Проверьте, что бэкенд запущен.' } };
    }
    let data = {};
    try { data = await res.json(); } catch (e) { /* не JSON */ }
    return { ok: res.ok, status: res.status, data: data };
  }

  /* ---------- Карточка аукциона ---------- */
  function cardHtml(a, flash) {
    const p = a.product || {};
    const name = p.name || 'Товар №' + p.id;
    const href = 'product.html?id=' + encodeURIComponent(p.id);
    const range = Number(a.start_price) - Number(a.min_price);
    const pct = range > 0 ? clamp(((a.start_price - a.current_price) / range) * 100, 0, 100) : 0;
    const out = p.quantity !== undefined && Number(p.quantity) <= 0;

    let timer;
    if (a.at_min_price) {
      const seconds = a.close_in_seconds == null ? 30 : Math.max(0, a.close_in_seconds);
      timer = '<p class="auction-card__min">Минимальная цена достигнута. Аукцион закроется через</p>' +
        '<div class="auction-card__timer" data-timer="' + escapeHtml(a.id) + '">' + clock(seconds) + '</div>';
    } else if (a.next_drop_in_seconds == null) {
      timer = '<p class="auction-card__min">Аукцион скоро завершится</p>';
    } else {
      timer = '<p class="auction-card__next">Следующее снижение (−' + formatPrice(a.price_step) + ') через</p>' +
        '<div class="auction-card__timer" data-timer="' + escapeHtml(a.id) + '">' +
        clock(Math.max(0, a.next_drop_in_seconds)) + '</div>';
    }

    return '<article class="card auction-card" data-id="' + escapeHtml(a.id) + '">' +
      '<a class="auction-card__media auction-card__media-link" href="' + href + '" tabindex="-1" aria-hidden="true">' +
        '<img class="auction-card__img" src="' + escapeHtml(p.image || PLACEHOLDER) + '" alt="" loading="lazy">' +
        '<span class="auction-card__sale">−' + escapeHtml(a.discount_percent) + '%</span>' +
        (out ? '<span class="auction-card__out">Нет в наличии</span>' : '') +
      '</a>' +
      '<div class="card__body">' +
        '<h3 class="card__title"><a href="' + href + '">' + escapeHtml(name) + '</a></h3>' +
        '<div class="auction-card__price-row">' +
          '<span class="auction-card__price' + (flash ? ' is-dropped' : '') + '">' + formatPrice(a.current_price) + '</span>' +
          '<span class="auction-card__old">' + formatPrice(a.start_price) + '</span>' +
        '</div>' +
        '<div class="auction-card__bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
          Math.round(pct) + '"><span style="width:' + pct + '%"></span></div>' +
        '<p class="auction-card__hint">Минимальная цена: ' + formatPrice(a.min_price) + '</p>' +
        timer +
        '<a class="btn btn--accent btn--block" href="' + href + '">' + (out ? 'Подробнее' : 'Смотреть и купить') + '</a>' +
      '</div>' +
    '</article>';
  }

  function setItem(a) {
    const seconds = a.at_min_price ? a.close_in_seconds : a.next_drop_in_seconds;
    const live = seconds != null;
    S.items.set(a.id, {
      data: a,
      endsAt: live ? Date.now() + Math.max(1, seconds) * 1000 : 0
    });
  }

  function findCard(id) {
    return document.querySelector('.auction-card[data-id="' + id + '"]');
  }

  function replaceCard(a, flash) {
    const el = findCard(a.id);
    if (!el) { return; }
    const tmp = document.createElement('div');
    tmp.innerHTML = cardHtml(a, flash);
    el.replaceWith(tmp.firstElementChild);
  }

  function removeCard(id) {
    const el = findCard(id);
    if (el) { el.remove(); }
    S.items.delete(id);
    updateMeta();
  }

  function renderGrid() {
    const list = Array.from(S.items.values()).map(function (it) { return it.data; });
    $('auction-grid').innerHTML = list.map(function (a) { return cardHtml(a, false); }).join('');
    updateMeta();
  }

  function updateMeta() {
    const n = S.items.size;
    $('auctions-count').textContent = n
      ? 'Активных аукционов: ' + n
      : '';
    $('auctions-empty').classList.toggle('hidden', n > 0 || !$('auctions-error').classList.contains('hidden'));
  }

  /* ---------- Загрузка списка ---------- */
  async function loadList(initial) {
    const current = ++S.loadId;
    const spinner = $('auctions-spinner');
    const errorBox = $('auctions-error');

    if (initial) {
      errorBox.classList.add('hidden');
      $('auctions-empty').classList.add('hidden');
      spinner.classList.remove('hidden');
    }

    const r = await request(CONFIG.auctionsUrl);
    if (current !== S.loadId || !isLoggedIn()) { return; }   // устаревший ответ или уже вышли
    spinner.classList.add('hidden');

    if (!r.ok || !Array.isArray(r.data)) {
      if (initial) {
        S.items.clear();
        $('auction-grid').innerHTML = '';
        errorBox.innerHTML = 'Не удалось загрузить аукционы. ' +
          escapeHtml((r.data && r.data.message) || 'Ошибка ' + r.status) +
          ' <button class="btn btn--sm btn--outline" type="button" id="auctions-retry">Повторить</button>';
        errorBox.classList.remove('hidden');
        updateMeta();
      }
      return;
    }
    errorBox.classList.add('hidden');

    const fresh = r.data;
    const oldIds = Array.from(S.items.keys()).join(',');
    const newIds = fresh.map(function (a) { return a.id; }).join(',');

    if (initial || oldIds !== newIds) {
      // набор аукционов изменился: перерисовываем сетку целиком
      S.items.clear();
      fresh.forEach(setItem);
      renderGrid();
      return;
    }

    // набор тот же: обновляем только карточки, у которых изменилась цена
    fresh.forEach(function (a) {
      const prev = S.items.get(a.id);
      const dropped = prev && Number(a.current_price) < Number(prev.data.current_price);
      const changed = prev && (a.current_price !== prev.data.current_price ||
        a.at_min_price !== prev.data.at_min_price || a.close_in_seconds !== prev.data.close_in_seconds);
      setItem(a);
      if (changed) { replaceCard(a, dropped); }
    });
  }

  /* ---------- Живые таймеры ---------- */
  function tick() {
    const now = Date.now();
    S.items.forEach(function (it, id) {
      if (!it.endsAt) { return; }
      const left = Math.ceil((it.endsAt - now) / 1000);
      const el = document.querySelector('[data-timer="' + id + '"]');
      if (left > 0) {
        if (el) { el.textContent = clock(left); }
      } else {
        if (el) { el.textContent = 'Обновляем цену…'; }
        refreshOne(id);
      }
    });
  }

  // Таймер одной карточки дошёл до нуля: берём у сервера свежую цену
  async function refreshOne(id) {
    if (S.refreshing.has(id)) { return; }
    S.refreshing.add(id);
    await new Promise(function (resolve) { setTimeout(resolve, 600); });

    const r = await request(CONFIG.auctionsUrl + '/' + id);
    S.refreshing.delete(id);

    const it = S.items.get(id);
    if (!it || !isLoggedIn()) { return; }

    if (r.status === 404 || (r.ok && r.data.status !== 'Активен')) {
      removeCard(id);   // аукцион куплен или отменён
      return;
    }
    if (!r.ok) {
      it.endsAt = Date.now() + 5000;   // повторим через 5 с
      return;
    }
    const dropped = Number(r.data.current_price) < Number(it.data.current_price);
    setItem(r.data);
    replaceCard(r.data, dropped);
  }

  /* ---------- Гость или вошедший ---------- */
  function stop() {
    clearInterval(S.timer);
    clearInterval(S.poll);
    S.timer = null;
    S.poll = null;
    S.items.clear();
    S.refreshing.clear();
    S.loadId++;
  }

  function sync() {
    stop();
    if (isLoggedIn()) {
      $('auctions-gate').classList.add('hidden');
      $('auctions-content').classList.remove('hidden');
      loadList(true);
      S.timer = setInterval(tick, 1000);
      S.poll = setInterval(function () { loadList(false); }, CONFIG.listRefreshMs);
    } else {
      $('auction-grid').innerHTML = '';
      $('auctions-content').classList.add('hidden');
      $('auctions-gate').classList.remove('hidden');
    }
  }

  /* ---------- Корзина ---------- */
  function setCartCount(cart) {
    $('cart-count').textContent = cart && cart.items_count ? cart.items_count : 0;
  }

  async function initCartCounter() {
    if (!isLoggedIn()) { setCartCount(null); return; }
    const r = await request(CONFIG.cartUrl, true);
    if (r.ok) { setCartCount(r.data); }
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
      const r = await request(CONFIG.suggestUrl + '?q=' + encodeURIComponent(query) + '&limit=' + CONFIG.suggestLimit);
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

    document.addEventListener('click', function (e) {
      if (e.target.id === 'auctions-retry') { loadList(true); }
    });

    // вошёл / вышел / истёк токен: сразу переключаем гостевое приглашение и сетку
    document.addEventListener('auth:login', function () { sync(); initCartCounter(); });
    document.addEventListener('auth:logout', function () { sync(); setCartCount(null); });
    document.addEventListener('auth:expired', sync);

    // вкладка была в фоне и таймеры «заснули»: при возвращении сверяем цены
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && isLoggedIn()) { loadList(false); }
    });

    sync();
    initCartCounter();
  }

  document.addEventListener('DOMContentLoaded', init);
})();