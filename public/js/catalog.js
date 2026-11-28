/* ==========================================================
   TechnoShop | страница каталога | фильтры + API
   Работает с:
     GET /api/products?search&category&manufacturer&min_price&max_price&used&in_stock&sort&page&limit
         -> { total, page, limit, pages, items: [...] }
     GET /api/categories, GET /api/manufacturers  (с products_count)
     POST /api/cart/items { product_id, quantity }, GET /api/cart
   Состояние фильтров хранится в адресной строке:
     catalog.html?category=2&manufacturer=1,3&min_price=500&used=false&sort=price_asc&page=2
   ========================================================== */
(function () {
  'use strict';

  /* ---------- CONFIG ---------- */
  const CONFIG = {
    productsUrl: '/api/products',
    categoriesUrl: '/api/categories',
    manufacturersUrl: '/api/manufacturers',
    cartUrl: '/api/cart',
    tokenKey: 'techno_token',
    pageSize: 12,
    suggestLimit: 6,
    minQueryLength: 1,
    debounceMs: 350,
    currency: 'Br',          // белорусский рубль (BYN)
    mfrSearchFrom: 8,         // с какого количества брендов показывать мини-поиск
    mfrVisible: 3           // сколько брендов показывать до нажатия «Ещё»
  };

  const SORTS = [
    ['', 'По умолчанию'],
    ['price_asc', 'Сначала дешёвые'],
    ['price_desc', 'Сначала дорогие'],
    ['name_asc', 'По названию'],
    ['year_desc', 'По году выпуска'],
    ['newest', 'Новинки']
  ];

  /* Состояние фильтров (копия параметров API) */
  const state = {
    search: '',
    category: '',
    manufacturer: [],
    min_price: '',
    max_price: '',
    used: '',
    in_stock: '',
    sort: '',
    page: 1
  };

  const refs = { categories: [], manufacturers: [] };
  let requestId = 0;
  let lastTotal = 0;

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

  function debounce(fn, delay) {
    let timer;
    return function () {
      const args = arguments;
      const ctx = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(ctx, args); }, delay);
    };
  }

  function getToken() {
    if (window.TechnoAuth) { return window.TechnoAuth.getToken(); }
    try { return localStorage.getItem(CONFIG.tokenKey); } catch (e) { return null; }
  }

  /* Заглушка, если у товара нет фото или ссылка не открылась */
  const PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">' +
    '<rect width="200" height="200" fill="#e2e8f0"/>' +
    '<text x="100" y="108" font-family="Arial" font-size="16" fill="#94a3b8" text-anchor="middle">Нет фото</text></svg>'
  );

  // битая ссылка на картинку -> заглушка (один раз, чтобы не зациклиться)
  document.addEventListener('error', function (e) {
    const img = e.target;
    if (img && img.tagName === 'IMG' && img.classList.contains('card__img') && !img.dataset.failed) {
      img.dataset.failed = '1';
      img.src = PLACEHOLDER;
    }
  }, true);

  async function fetchJson(url) {
    let res;
    try {
      res = await fetch(url);
    } catch (e) {
      throw new Error('Нет связи с сервером. Проверьте, что бэкенд запущен.');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* не JSON */ }
    if (!res.ok) {
      throw new Error((data && data.message) || ('Ошибка сервера: ' + res.status));
    }
    return data;
  }

  function toast(text, type) {
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' toast--' + type : '');
    el.textContent = text;
    $('toast-box').appendChild(el);
    setTimeout(function () { el.remove(); }, 3500);
  }

  /* ---------- Параметры запроса / адресная строка ---------- */
  function cleanPrice(v) {
    const s = String(v == null ? '' : v).trim().replace(',', '.');
    return /^\d+(\.\d{0,2})?$/.test(s) ? s : '';
  }

  function buildParams(withLimit) {
    const p = new URLSearchParams();
    if (state.search) { p.set('search', state.search); }
    if (state.category) { p.set('category', state.category); }
    if (state.manufacturer.length) { p.set('manufacturer', state.manufacturer.join(',')); }
    if (state.min_price) { p.set('min_price', state.min_price); }
    if (state.max_price) { p.set('max_price', state.max_price); }
    if (state.used) { p.set('used', state.used); }
    if (state.in_stock) { p.set('in_stock', state.in_stock); }
    if (state.sort) { p.set('sort', state.sort); }
    if (state.page > 1) { p.set('page', String(state.page)); }
    if (withLimit) { p.set('limit', String(CONFIG.pageSize)); }
    return p;
  }

  function readUrl() {
    const p = new URLSearchParams(location.search);
    state.search = (p.get('search') || '').trim().slice(0, 100);
    state.category = /^\d+$/.test(p.get('category') || '') ? p.get('category') : '';
    state.manufacturer = (p.get('manufacturer') || '').split(',').filter(function (x) { return /^\d+$/.test(x); });
    state.min_price = cleanPrice(p.get('min_price'));
    state.max_price = cleanPrice(p.get('max_price'));
    state.used = ['true', 'false'].indexOf(p.get('used')) !== -1 ? p.get('used') : '';
    state.in_stock = p.get('in_stock') === 'true' ? 'true' : '';
    const sort = p.get('sort');
    state.sort = SORTS.some(function (s) { return s[0] && s[0] === sort; }) ? sort : '';
    const page = parseInt(p.get('page'), 10);
    state.page = page > 0 ? page : 1;
  }

  function writeUrl(push) {
    const qs = buildParams(false).toString();
    const url = location.pathname + (qs ? '?' + qs : '');
    try { history[push ? 'pushState' : 'replaceState'](null, '', url); } catch (e) { /* ignore */ }
  }

  /* ---------- Применение фильтров ---------- */
  function apply(options) {
    const opts = options || {};
    if (opts.resetPage !== false) { state.page = 1; }
    writeUrl(opts.push !== false);
    syncControls();
    loadProducts();
  }

  function resetAll() {
    state.search = '';
    state.category = '';
    state.manufacturer = [];
    state.min_price = '';
    state.max_price = '';
    state.used = '';
    state.in_stock = '';
    state.sort = '';
    state.page = 1;
    $('search-input').value = '';
    apply();
  }

  function activeFiltersCount() {
    return (state.search ? 1 : 0) + (state.category ? 1 : 0) + state.manufacturer.length +
      (state.min_price || state.max_price ? 1 : 0) + (state.used ? 1 : 0) + (state.in_stock ? 1 : 0);
  }

  /* ---------- Боковая панель: отрисовка ---------- */
  function renderCategories() {
    const box = $('filter-categories');
    const total = refs.categories.reduce(function (a, c) { return a + (c.products_count || 0); }, 0);
    let html = '<label class="filter-opt"><input type="radio" name="category" value="">' +
      '<span class="filter-opt__name">Все категории</span>' +
      '<span class="filter-opt__count">' + total + '</span></label>';
    html += refs.categories.map(function (c) {
      return '<label class="filter-opt"><input type="radio" name="category" value="' + escapeHtml(c.id) + '">' +
        '<span class="filter-opt__name">' + escapeHtml(c.name) + '</span>' +
        '<span class="filter-opt__count">' + (c.products_count || 0) + '</span></label>';
    }).join('');
    box.innerHTML = html;
  }

    let mfrExpanded = false;

  function applyMfrCollapse() {
    const box = $('filter-manufacturers');
    const more = $('mfr-more');
    const total = refs.manufacturers.length;
    const searching = $('mfr-search').value.trim() !== '';
    const needMore = total > CONFIG.mfrVisible;
    const collapsed = needMore && !mfrExpanded && !searching;

    box.classList.toggle('is-collapsed', collapsed);
    Array.prototype.forEach.call(box.querySelectorAll('.is-extra'), function (el) {
      el.style.display = collapsed ? 'none' : '';
    });
    more.classList.toggle('hidden', !needMore || searching);
    more.textContent = mfrExpanded ? 'Свернуть' : 'Ещё ' + (total - CONFIG.mfrVisible);
  }

  function renderManufacturers() {
    const box = $('filter-manufacturers');
    if (!refs.manufacturers.length) {
      box.innerHTML = '<div class="text-muted">Нет данных</div>';
      return;
    }
    box.innerHTML = refs.manufacturers.map(function (m, i) {
      return '<label class="filter-opt' + (i >= CONFIG.mfrVisible ? ' is-extra' : '') + '" data-name="' +
        escapeHtml(String(m.name).toLowerCase()) + '">' +
        '<input type="checkbox" name="manufacturer" value="' + escapeHtml(m.id) + '">' +
        '<span class="filter-opt__name">' + escapeHtml(m.name) + '</span>' +
        '<span class="filter-opt__count">' + (m.products_count || 0) + '</span></label>';
    }).join('');

    $('mfr-search').classList.toggle('hidden', refs.manufacturers.length < CONFIG.mfrSearchFrom);

    // если выбранный бренд оказался в «скрытой» части, сразу раскрываем список
    mfrExpanded = refs.manufacturers.slice(CONFIG.mfrVisible).some(function (m) {
      return state.manufacturer.indexOf(String(m.id)) !== -1;
    });
    applyMfrCollapse();
  }

  function renderSortOptions() {
    $('sort-select').innerHTML = SORTS.map(function (s) {
      return '<option value="' + s[0] + '">' + s[1] + '</option>';
    }).join('');
  }

  /* Привести элементы управления в соответствие с state */
  function syncControls() {
    const form = $('filters-form');

    Array.prototype.forEach.call(form.querySelectorAll('input[name="category"]'), function (i) {
      i.checked = i.value === state.category;
    });
    Array.prototype.forEach.call(form.querySelectorAll('input[name="manufacturer"]'), function (i) {
      i.checked = state.manufacturer.indexOf(i.value) !== -1;
    });
    Array.prototype.forEach.call(form.querySelectorAll('input[name="used"]'), function (i) {
      i.checked = i.value === state.used;
    });
    form.querySelector('input[name="in_stock"]').checked = state.in_stock === 'true';

    // поля цены не трогаем, пока пользователь в них печатает
    if (document.activeElement !== $('price-min')) { $('price-min').value = state.min_price; }
    if (document.activeElement !== $('price-max')) { $('price-max').value = state.max_price; }

    $('sort-select').value = state.sort;
    if (document.activeElement !== $('search-input')) { $('search-input').value = state.search; }

    renderHeading();
    renderChips();

    const count = activeFiltersCount();
    const badge = $('filters-toggle-count');
    badge.textContent = count;
    badge.classList.toggle('hidden', !count);
  }

  function renderHeading() {
    let title = 'Каталог товаров';
    if (state.search) {
      title = 'Поиск: «' + state.search + '»';
    } else if (state.category) {
      const c = refs.categories.find(function (x) { return String(x.id) === state.category; });
      if (c) { title = c.name; }
    }
    $('catalog-heading').textContent = title;
    document.title = title + ' — TechnoShop';
  }

  function renderChips() {
    const chips = [];
    if (state.search) { chips.push({ key: 'search', label: 'Поиск: ' + state.search }); }
    if (state.category) {
      const c = refs.categories.find(function (x) { return String(x.id) === state.category; });
      chips.push({ key: 'category', label: c ? c.name : 'Категория №' + state.category });
    }
    state.manufacturer.forEach(function (id) {
      const m = refs.manufacturers.find(function (x) { return String(x.id) === id; });
      chips.push({ key: 'manufacturer', value: id, label: m ? m.name : 'Бренд №' + id });
    });
    if (state.min_price || state.max_price) {
      let label = 'Цена: ';
      if (state.min_price) { label += 'от ' + state.min_price + ' '; }
      if (state.max_price) { label += 'до ' + state.max_price + ' '; }
      chips.push({ key: 'price', label: label.trim() + ' ' + CONFIG.currency });
    }
    if (state.used) { chips.push({ key: 'used', label: state.used === 'true' ? 'Б/у' : 'Новые' }); }
    if (state.in_stock) { chips.push({ key: 'in_stock', label: 'В наличии' }); }

    const box = $('chips');
    if (!chips.length) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.innerHTML = chips.map(function (c) {
      return '<span class="chip">' + escapeHtml(c.label) +
        '<button class="chip__x" type="button" data-chip="' + c.key + '"' +
        (c.value ? ' data-value="' + escapeHtml(c.value) + '"' : '') +
        ' aria-label="Убрать фильтр">×</button></span>';
    }).join('') + '<button class="chips__clear" type="button" data-chip="all">Сбросить всё</button>';
    box.classList.remove('hidden');
  }

  function removeChip(key, value) {
    if (key === 'all') { resetAll(); return; }
    if (key === 'search') { state.search = ''; $('search-input').value = ''; }
    if (key === 'category') { state.category = ''; }
    if (key === 'manufacturer') {
      state.manufacturer = state.manufacturer.filter(function (id) { return id !== value; });
    }
    if (key === 'price') { state.min_price = ''; state.max_price = ''; }
    if (key === 'used') { state.used = ''; }
    if (key === 'in_stock') { state.in_stock = ''; }
    apply();
  }

  /* ---------- Загрузка и вывод товаров ---------- */
  function productCard(p) {
    const name = p.name || 'Товар #' + p.id;
    const qty = Number(p.quantity);
    const inStock = isNaN(qty) ? true : qty > 0;
    const isUsed = p.used === true || p.used === 1;
    const price = Number(p.price);
    const market = Number(p.market_price);
    const discount = market > 0 && price < market ? Math.round((1 - price / market) * 100) : 0;

    let badges = isUsed
      ? '<span class="badge badge--warning">Б/у</span>'
      : '<span class="badge badge--success">Новый</span>';
    if (!inStock) { badges += '<span class="badge badge--danger">Нет в наличии</span>'; }

    const meta = [];
    if (p.Manufacturer && p.Manufacturer.name) { meta.push(p.Manufacturer.name); }
    if (p.Category && p.Category.name) { meta.push(p.Category.name); }

    const extra = [];
    if (isUsed && p.state) { extra.push('Состояние: ' + p.state); }
    if (p.year_of_issue) { extra.push(p.year_of_issue + ' г.'); }

    const href = 'product.html?id=' + encodeURIComponent(p.id);
    const media = '<a href="' + href + '"><img class="card__img" src="' + escapeHtml(p.image || PLACEHOLDER) +
      '" alt="' + escapeHtml(name) + '" loading="lazy"></a>';

    return '<article class="card' + (inStock ? '' : ' card--out') + '">' +
      '<div class="card__media">' + media +
        (discount > 0 ? '<span class="card__sale">−' + discount + '%</span>' : '') +
      '</div>' +
      '<div class="card__body">' +
        '<div class="card__badges">' + badges + '</div>' +
        '<h3 class="card__title"><a href="' + href + '">' + escapeHtml(name) + '</a></h3>' +
        (meta.length ? '<p class="card__meta">' + escapeHtml(meta.join(' · ')) + '</p>' : '') +
        (extra.length ? '<p class="card__extra">' + escapeHtml(extra.join(' · ')) + '</p>' : '') +
        '<div class="card__price">' + formatPrice(p.price) +
          (discount > 0 ? '<del>' + formatPrice(p.market_price) + '</del>' : '') + '</div>' +
        '<button class="btn btn--sm btn--block" type="button" data-add-to-cart="' + escapeHtml(p.id) + '"' +
          (inStock ? '' : ' disabled') + '>' + (inStock ? 'В корзину' : 'Нет в наличии') + '</button>' +
      '</div>' +
    '</article>';
  }

  function emptyHtml() {
    return '<div class="catalog-empty"><span class="catalog-empty__icon" aria-hidden="true"><i class="fi fi-rs-search" aria-hidden="true"></i></span>' +
      '<p>По вашему запросу ничего не найдено.<br>Попробуйте изменить или сбросить фильтры.</p>' +
      '<button class="btn btn--outline" type="button" data-chip="all">Сбросить фильтры</button></div>';
  }

  function renderPager(page, pages) {
    const pager = $('pager');
    if (pages <= 1) { pager.innerHTML = ''; return; }

    const nums = [1, pages];
    for (let i = page - 2; i <= page + 2; i++) {
      if (i >= 1 && i <= pages) { nums.push(i); }
    }
    const list = nums.filter(function (n, i) { return nums.indexOf(n) === i; })
      .sort(function (a, b) { return a - b; });

    let html = '<button class="pager__btn" type="button" data-page="' + (page - 1) + '"' +
      (page <= 1 ? ' disabled' : '') + ' aria-label="Предыдущая страница">←</button>';
    let prev = 0;
    list.forEach(function (n) {
      if (n - prev > 1) { html += '<span class="pager__dots">…</span>'; }
      html += '<button class="pager__btn' + (n === page ? ' is-current' : '') + '" type="button" data-page="' + n + '"' +
        (n === page ? ' aria-current="page"' : '') + '>' + n + '</button>';
      prev = n;
    });
    html += '<button class="pager__btn" type="button" data-page="' + (page + 1) + '"' +
      (page >= pages ? ' disabled' : '') + ' aria-label="Следующая страница">→</button>';
    pager.innerHTML = html;
  }

  async function loadProducts() {
    const current = ++requestId;
    const grid = $('product-grid');
    const spinner = $('catalog-spinner');
    const errorBox = $('catalog-error');

    errorBox.classList.add('hidden');
    spinner.classList.remove('hidden');
    grid.classList.add('is-loading');

    try {
      const data = await fetchJson(CONFIG.productsUrl + '?' + buildParams(true).toString());
      if (current !== requestId) { return; }   // пришёл устаревший ответ

      const items = Array.isArray(data) ? data : (data.items || []);
      const total = Array.isArray(data) ? items.length : Number(data.total || 0);
      const pages = Array.isArray(data) ? 1 : Number(data.pages || 0);

      // страница вышла за пределы (например, после смены фильтра) — переходим на последнюю
      if (!items.length && total > 0 && state.page > pages && pages > 0) {
        state.page = pages;
        writeUrl(false);
        grid.classList.remove('is-loading');
        return loadProducts();
      }

      lastTotal = total;
      $('found').textContent = total
        ? 'Найдено: ' + total + ' ' + plural(total, ['товар', 'товара', 'товаров'])
        : 'Ничего не найдено';
      $('filters-apply').textContent = total
        ? 'Показать ' + total + ' ' + plural(total, ['товар', 'товара', 'товаров'])
        : 'Показать товары';

      grid.innerHTML = items.length ? items.map(productCard).join('') : emptyHtml();
      renderPager(Number(data.page || 1), pages);
    } catch (err) {
      if (current !== requestId) { return; }
      grid.innerHTML = '';
      $('pager').innerHTML = '';
      $('found').textContent = '';
      errorBox.innerHTML = 'Не удалось загрузить товары. ' + escapeHtml(err.message) +
        ' <button class="btn btn--sm btn--outline" type="button" id="catalog-retry">Повторить</button>';
      errorBox.classList.remove('hidden');
    } finally {
      if (current === requestId) {
        spinner.classList.add('hidden');
        grid.classList.remove('is-loading');
      }
    }
  }

  /* ---------- Справочники (категории, бренды) ---------- */
  async function loadRefs() {
    const results = await Promise.all([
      fetchJson(CONFIG.categoriesUrl).catch(function () { return []; }),
      fetchJson(CONFIG.manufacturersUrl).catch(function () { return []; })
    ]);
    refs.categories = Array.isArray(results[0]) ? results[0] : [];
    refs.manufacturers = Array.isArray(results[1]) ? results[1] : [];
    renderCategories();
    renderManufacturers();
  }

  /* ---------- События боковой панели ---------- */
  function initFilters() {
    const form = $('filters-form');

    form.addEventListener('change', function (e) {
      const t = e.target;
      if (t.name === 'category') {
        state.category = t.value;
      } else if (t.name === 'manufacturer') {
        state.manufacturer = Array.prototype.map.call(
          form.querySelectorAll('input[name="manufacturer"]:checked'),
          function (i) { return i.value; }
        );
      } else if (t.name === 'used') {
        state.used = t.value;
      } else if (t.name === 'in_stock') {
        state.in_stock = t.checked ? 'true' : '';
      } else {
        return;
      }
      apply();
    });

    // цена: проверяем и применяем с задержкой, пока человек печатает
    const priceError = $('price-error');
    const applyPrice = debounce(function () {
      const min = cleanPrice($('price-min').value);
      const max = cleanPrice($('price-max').value);
      const rawMin = $('price-min').value.trim();
      const rawMax = $('price-max').value.trim();

      $('price-min').classList.toggle('is-invalid', !!rawMin && !min);
      $('price-max').classList.toggle('is-invalid', !!rawMax && !max);

      let msg = '';
      if ((rawMin && !min) || (rawMax && !max)) {
        msg = 'Введите цену числом, например 1500 или 99.90';
      } else if (min && max && Number(min) > Number(max)) {
        msg = 'Цена «от» не может быть больше цены «до»';
      }
      priceError.textContent = msg;
      priceError.classList.toggle('hidden', !msg);
      if (msg) { return; }

      if (min === state.min_price && max === state.max_price) { return; }
      state.min_price = min;
      state.max_price = max;
      apply();
    }, CONFIG.debounceMs);

    $('price-min').addEventListener('input', applyPrice);
    $('price-max').addEventListener('input', applyPrice);

    // мини-поиск по брендам (только скрывает пункты списка)
    $('mfr-search').addEventListener('input', function () {
      const q = this.value.trim().toLowerCase();
      Array.prototype.forEach.call($('filter-manufacturers').querySelectorAll('.filter-opt'), function (el) {
        el.classList.toggle('hidden', !!q && el.getAttribute('data-name').indexOf(q) === -1);
      });
      applyMfrCollapse();
    });

    $('filters-reset').addEventListener('click', resetAll);

    $('sort-select').addEventListener('change', function () {
      state.sort = this.value;
      apply();
    });

    // мобильная шторка
    function setDrawer(open) {
      $('filters').classList.toggle('is-open', open);
      $('filters-overlay').classList.toggle('is-open', open);
      document.body.classList.toggle('filters-no-scroll', open);
    }
    $('filters-toggle').addEventListener('click', function () { setDrawer(true); });
    $('filters-close').addEventListener('click', function () { setDrawer(false); });
    $('filters-apply').addEventListener('click', function () { setDrawer(false); });
    $('filters-overlay').addEventListener('click', function () { setDrawer(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { setDrawer(false); }
    });
  }

  /* ---------- События области результатов ---------- */
    function initResults() {
    // пагинация, чипы, сброс, повтор, «В корзину» — делегирование
    document.addEventListener('click', function (e) {
        if (e.target.id === 'mfr-more') {
            if (e.mfrHandled) { return; }
            e.mfrHandled = true;
            mfrExpanded = !mfrExpanded;
            applyMfrCollapse();
            return;
        } 

      const pageBtn = e.target.closest('[data-page]');
      if (pageBtn && !pageBtn.disabled) {
        state.page = Number(pageBtn.getAttribute('data-page'));
        writeUrl(true);
        loadProducts();
        $('catalog-heading').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }

      const chip = e.target.closest('[data-chip]');
      if (chip) {
        removeChip(chip.getAttribute('data-chip'), chip.getAttribute('data-value'));
        return;
      }

      if (e.target.id === 'catalog-retry') {
        loadProducts();
        return;
      }

      const add = e.target.closest('[data-add-to-cart]');
      if (add) { addToCart(add); }
    });

    // кнопки «назад/вперёд» в браузере
    window.addEventListener('popstate', function () {
      readUrl();
      syncControls();
      loadProducts();
    });
  }

  /* ---------- Поиск в шапке ---------- */
  function initSearch() {
    const form = $('search-form');
    const input = $('search-input');
    const dropdown = $('search-dropdown');
    let suggestId = 0;

    function hideDropdown() {
      dropdown.classList.add('hidden');
      dropdown.innerHTML = '';
    }

    const suggest = debounce(async function () {
      const query = input.value.trim();
      if (query.length < CONFIG.minQueryLength) { hideDropdown(); return; }
      const current = ++suggestId;
      try {
        const data = await fetchJson('/api/suggest?q=' + encodeURIComponent(query) + '&limit=' + CONFIG.suggestLimit);
        if (current !== suggestId) { return; }
        const found = Array.isArray(data) ? data : [];
        dropdown.innerHTML = found.length
          ? found.map(function (p) {
              return '<a class="search__item" href="#" role="option" data-name="' + escapeHtml(p.name) + '">' +
                '<span>' + escapeHtml(p.name) + '</span><strong>' + formatPrice(p.price) + '</strong></a>';
            }).join('')
          : '<div class="search__empty">Ничего не найдено</div>';
        dropdown.classList.remove('hidden');
      } catch (e) {
        hideDropdown();
      }
    }, 300);

    function submitSearch(text) {
      suggestId++;
      hideDropdown();
      state.search = text.trim().slice(0, 100);
      apply();
    }

    input.addEventListener('input', suggest);
    input.addEventListener('keydown', function (e) { if (e.key === 'Escape') { hideDropdown(); } });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      submitSearch(input.value);
    });

    dropdown.addEventListener('click', function (e) {
      const item = e.target.closest('.search__item');
      if (!item) { return; }
      e.preventDefault();
      input.value = item.getAttribute('data-name');
      submitSearch(input.value);
    });

    document.addEventListener('click', function (e) {
      if (!e.target.closest('.search')) { hideDropdown(); }
    });
  }

  /* ---------- Мобильное меню ---------- */
  function initBurger() {
    const burger = $('burger');
    const nav = $('main-nav');
    burger.addEventListener('click', function () {
      const open = nav.classList.toggle('is-open');
      burger.setAttribute('aria-expanded', String(open));
    });
  }

  /* ---------- Корзина ---------- */
  function setCartCount(cart) {
    $('cart-count').textContent = cart && cart.items_count ? cart.items_count : 0;
  }

  function cartFetch(url, options) {
    const opts = options || {};
    opts.headers = opts.headers || {};
    if (window.TechnoAuth) { return window.TechnoAuth.fetch(url, opts); }
    opts.headers.Authorization = 'Bearer ' + getToken();
    return fetch(url, opts);
  }

  async function initCartCounter() {
    if (!getToken()) { setCartCount(null); return; }
    try {
      const res = await cartFetch(CONFIG.cartUrl);
      if (res.ok) { setCartCount(await res.json()); }
    } catch (e) { /* корзина недоступна — оставляем 0 */ }
  }

  async function addToCart(btn) {
    if (!getToken()) {
      if (window.TechnoAuth) { window.TechnoAuth.open('login'); } else { location.href = 'login.html'; }
      return;
    }
    const label = btn.textContent;
    btn.disabled = true;
    try {
      const res = await cartFetch(CONFIG.cartUrl + '/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product_id: Number(btn.getAttribute('data-add-to-cart')), quantity: 1 })
      });
      let data = {};
      try { data = await res.json(); } catch (e) { /* ignore */ }
      if (!res.ok) { throw new Error(data.message || 'Ошибка ' + res.status); }
      setCartCount(data);
      btn.textContent = 'Добавлено ✓';
      toast('Товар добавлен в корзину', 'ok');
    } catch (err) {
      btn.textContent = label;
      toast(err.message, 'err');
    }
    setTimeout(function () {
      btn.textContent = label;
      btn.disabled = false;
    }, 1200);
  }

  /* ---------- Старт ---------- */
  async function init() {
    renderSortOptions();
    initBurger();
    initFilters();
    initResults();
    initSearch();

    readUrl();
    syncControls();          // сразу показываем состояние из адресной строки
    loadProducts();          // товары грузятся параллельно со справочниками
    await loadRefs();        // после загрузки справочников рисуем списки и чипы
    syncControls();

    initCartCounter();
    document.addEventListener('auth:login', initCartCounter);
    document.addEventListener('auth:logout', function () { setCartCount(null); });
  }

  document.addEventListener('DOMContentLoaded', init);
})();