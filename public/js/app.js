/* ==========================================================
   TechnoShop | каркас интерфейса | День 13
   - мобильное меню
   - категории и товары из API (/api/categories, /api/products)
   - поиск с подсказками (?search=)
   - счётчик корзины
   ========================================================== */
(function () {
  'use strict';

  /* ---------- CONFIG ---------- */
  var CONFIG = {
    productsUrl: '/api/products',
    categoriesUrl: '/api/categories',
    cartUrl: '/api/cart',
    tokenKey: 'techno_token',        // ключ токена в localStorage (поменяйте, если у вас другой)
    catalogLimit: 12,         // товаров в каталоге на главной
    suggestLimit: 6,          // подсказок в выпадающем списке
    resultsLimit: 24,         // товаров в результатах поиска
    searchDelay: 300,         // задержка перед запросом, мс
    minQueryLength: 1
  };

  var PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#e2e8f0"/>' +
    '<text x="100" y="108" font-family="Arial" font-size="16" fill="#94a3b8" text-anchor="middle">Нет фото</text></svg>'
  );
  document.addEventListener('error', function (e) {
    var img = e.target;
    if (img && img.tagName === 'IMG' && img.classList.contains('card__img') && !img.dataset.failed) {
      img.dataset.failed = '1';
      img.src = PLACEHOLDER;
    }
  }, true);

  var state = { category: null, categoryName: '' };

  /* ---------- Утилиты ---------- */
  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPrice(value) {
    var num = Number(value);
    if (isNaN(num)) { return '—'; }
    return num.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '\u00A0Br';
  }

  function debounce(fn, delay) {
    var timer;
    return function () {
      var args = arguments;
      var ctx = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(ctx, args); }, delay);
    };
  }

  function getToken() {
    try { return localStorage.getItem(CONFIG.tokenKey); } catch (e) { return null; }
  }

  function fetchJson(url, options) {
    return fetch(url, options).then(function (res) {
      if (!res.ok) { throw new Error('Ошибка сервера: ' + res.status); }
      return res.json();
    });
  }

  /* Запрос товаров: params — объект {search, category, limit, ...} */
  function loadProducts(params) {
    var query = Object.keys(params || {})
      .filter(function (k) { return params[k] !== null && params[k] !== undefined && params[k] !== ''; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); })
      .join('&');
    return fetchJson(CONFIG.productsUrl + (query ? '?' + query : '')).then(function (data) {
      return Array.isArray(data) ? data : (data.items || []);
    });
  }

  /* ---------- Карточка товара ---------- */
  function productCard(p) {
    var name = p.name || 'Товар #' + p.id;
    var inStock = p.quantity === undefined || Number(p.quantity) > 0;
    var isUsed = p.used === true || p.used === 1;

    var badges = isUsed
      ? '<span class="badge badge--warning">Б/у</span>'
      : '<span class="badge badge--success">Новый</span>';
    if (!inStock) { badges += ' <span class="badge badge--danger">Нет в наличии</span>'; }

    var meta = [];
    if (p.Manufacturer && p.Manufacturer.name) { meta.push(p.Manufacturer.name); }
    if (p.Category && p.Category.name) { meta.push(p.Category.name); }

    var href = 'product.html?id=' + encodeURIComponent(p.id);
    var media = '<a href="' + href + '"><img class="card__img" src="' + escapeHtml(p.image_url || p.image) +
      '" alt="' + escapeHtml(name) + '" loading="lazy"></a>';

    return '<article class="card">' +
      '<div class="card__media">' + media + '</div>' +
      '<div class="card__body">' +
        '<div>' + badges + '</div>' +
        '<h3 class="card__title"><a href="' + href + '">' + escapeHtml(name) + '</a></h3>' +
        (meta.length ? '<p class="card__meta">' + escapeHtml(meta.join(' · ')) + '</p>' : '') +
        '<div class="card__price">' + formatPrice(p.price) + '</div>' +
        '<button class="btn btn--sm btn--block" type="button" data-add-to-cart="' + escapeHtml(p.id) + '"' +
          (inStock ? '' : ' disabled') + '>В корзину</button>' +
      '</div>' +
    '</article>';
  }

  function renderProducts(container, products) {
    container.innerHTML = products.map(productCard).join('');
  }

  /* ---------- Каталог на главной ---------- */
  function loadCatalog() {
    var grid = $('product-grid');
    var spinner = $('catalog-spinner');
    var errorBox = $('catalog-error');
    var title = $('catalog-title');
    var reset = $('catalog-reset');

    errorBox.classList.add('hidden');
    spinner.classList.remove('hidden');
    grid.innerHTML = '';

    title.textContent = state.category ? 'Категория: ' + state.categoryName : 'Популярные товары';
    reset.classList.toggle('hidden', !state.category);

    loadProducts({ category: state.category, limit: CONFIG.catalogLimit })
      .then(function (products) {
        if (!products.length) {
          grid.innerHTML = '<p class="text-muted">Товаров пока нет.</p>';
          return;
        }
        renderProducts(grid, products);
      })
      .catch(function (err) {
        errorBox.textContent = 'Не удалось загрузить товары. ' + err.message;
        errorBox.classList.remove('hidden');
      })
      .then(function () {
        spinner.classList.add('hidden');
      });
  }

  function initCatalog() {
    $('catalog-reset').addEventListener('click', function () {
      state.category = null;
      state.categoryName = '';
      loadCatalog();
    });
    loadCatalog();
  }

  /* ---------- Категории ---------- */
  function initCategories() {
    var grid = $('category-grid');

    fetchJson(CONFIG.categoriesUrl)
      .then(function (categories) {
        if (!categories.length) { return; }
        grid.innerHTML = categories.map(function (c) {
          return '<a class="category-tile" href="catalog.html" data-category="' + escapeHtml(c.id) +
            '" data-name="' + escapeHtml(c.name) + '">' +
            '<span class="category-tile__icon" aria-hidden="true">' + '<span class="category-tile__icon">' + (c.image
              ? '<img src="' + escapeHtml(c.image) + '" alt="">'
              : escapeHtml(String(c.name).charAt(0))) + '</span>' + + '</span>' +
            escapeHtml(c.name) +
            '<span class="category-tile__count">' +
            (c.products_count || 0) + ' шт.</span>' +
          '</a>';
        }).join('');
      })
      .catch(function () { /* остаются статичные плитки из HTML */ });

    grid.addEventListener('click', function (e) {
      var tile = e.target.closest('.category-tile');
      if (!tile || !tile.hasAttribute('data-category')) { return; }
      state.category = tile.getAttribute('data-category');
      state.categoryName = tile.getAttribute('data-name');
      loadCatalog();
    });
  }

  /* ---------- Поиск ---------- */
  function initSearch() {
    var form = $('search-form');
    var input = $('search-input');
    var dropdown = $('search-dropdown');
    var section = $('search-results');
    var title = $('search-title');
    var grid = $('search-grid');
    var none = $('search-none');
    var requestId = 0;

    function hideDropdown() {
      dropdown.classList.add('hidden');
      dropdown.innerHTML = '';
    }

    var suggest = debounce(function () {
      var query = input.value.trim();
      if (query.length < CONFIG.minQueryLength) { hideDropdown(); return; }
      var current = ++requestId;

      fetchJson('/api/suggest?q=' + encodeURIComponent(query) + '&limit=' + CONFIG.suggestLimit).then(function (found) {
        if (current !== requestId) { return; }
        if (!found.length) {
          dropdown.innerHTML = '<div class="search__empty">Ничего не найдено</div>';
        } else {
          dropdown.innerHTML = found.map(function (p) {
            return '<a class="search__item" href="#search-results" role="option" data-name="' +
              escapeHtml(p.name) + '"><span>' + escapeHtml(p.name) + '</span><strong>' +
              formatPrice(p.price) + '</strong></a>';
          }).join('');
        }
        dropdown.classList.remove('hidden');
      }).catch(hideDropdown);
    }, CONFIG.searchDelay);

    input.addEventListener('input', suggest);

    dropdown.addEventListener('click', function (e) {
      var item = e.target.closest('.search__item');
      if (!item) { return; }
      e.preventDefault();
      input.value = item.getAttribute('data-name');
      form.dispatchEvent(new Event('submit', { cancelable: true }));
    });

    document.addEventListener('click', function (e) {
      if (!e.target.closest('.search')) { hideDropdown(); }
    });

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { hideDropdown(); }
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var query = input.value.trim();
      requestId++;
      hideDropdown();
      if (!query) { section.classList.add('hidden'); return; }

      loadProducts({ search: query, limit: CONFIG.resultsLimit }).then(function (found) {
        title.textContent = 'Результаты по запросу «' + query + '»';
        renderProducts(grid, found);
        none.classList.toggle('hidden', found.length > 0);
        section.classList.remove('hidden');
        section.scrollIntoView({ behavior: 'smooth' });
      }).catch(function (err) {
        title.textContent = 'Ошибка поиска';
        grid.innerHTML = '';
        none.textContent = err.message;
        none.classList.remove('hidden');
        section.classList.remove('hidden');
      });
    });
  }

  /* ---------- Мобильное меню ---------- */
  function initBurger() {
    var burger = $('burger');
    var nav = $('main-nav');
    burger.addEventListener('click', function () {
      var open = nav.classList.toggle('is-open');
      burger.setAttribute('aria-expanded', String(open));
    });
  }

  /* ---------- Корзина и вход ---------- */
  function authHeaders(extra) {
    var headers = { Authorization: 'Bearer ' + getToken() };
    for (var k in (extra || {})) { headers[k] = extra[k]; }
    return headers;
  }

  function setCartCount(cart) {
    $('cart-count').textContent = cart && cart.items_count ? cart.items_count : 0;
  }

  function dropToken() {
    try { localStorage.removeItem(CONFIG.tokenKey); } catch (err) { /* ignore */ }
  }

function initCartCounter() {
  if (!getToken()) { return; }

  fetch(CONFIG.cartUrl, { headers: authHeaders() })
    .then(function (res) {
      if (res.status === 401) {
        if (window.TechnoAuth) { window.TechnoAuth.logout(); }
        return null;
      }
      return res.ok ? res.json() : null;
    })
    .then(function (cart) { if (cart) { setCartCount(cart); } })
    .catch(function () { /* корзина недоступна — оставляем 0 */ });
}

  /* Кнопка «В корзину»: POST /api/cart/items { product_id } */
  function initAddToCart() {
    document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-add-to-cart]');
    if (!btn) { return; } // <-- ЭТА СТРОЧКА ПРОПАЛА

    if (!getToken()) {
      if (window.TechnoAuth) {
        window.TechnoAuth.open('login');
      } else {
        location.href = 'login.html';
      }
      return;
    }

      var label = btn.textContent;
      btn.disabled = true;

      fetch(CONFIG.cartUrl + '/items', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ product_id: Number(btn.getAttribute('data-add-to-cart')) })
      })
        .then(function (res) {
          return res.json().then(function (data) {
            if (!res.ok) { throw new Error(data.message || 'Ошибка ' + res.status); }
            return data;
          });
        })
        .then(function (cart) {
          setCartCount(cart);
          btn.textContent = 'Добавлено ✓';
        })
        .catch(function (err) {
          btn.textContent = label;
          alert(err.message);
        })
        .then(function () {
          setTimeout(function () {
            btn.textContent = label;
            btn.disabled = false;
          }, 1200);
        });
    });
  }

  /* ---------- Старт ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    initBurger();
    initSearch();
    initCategories();
    initCatalog();
    initCartCounter();
    initAddToCart();
  });
    document.addEventListener('auth:login', initCartCounter);
  document.addEventListener('auth:logout', function () { setCartCount(null); });
})();