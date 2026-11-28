/* ===== TechnoShop | корзина =====
   GET /api/cart, PATCH|DELETE /api/cart/items/:id, DELETE /api/cart,
   POST|DELETE /api/cart/promo. Все суммы считает сервер. */
(function () {
  'use strict';

  var API = '/api/cart';
  var MAX_QUANTITY = 99;
  var state = { cart: null };
  var queue = Promise.resolve();
  var $ = function (id) { return document.getElementById(id); };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(value) {
    return Number(value || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Br';
  }
  function showMessage(message, error) {
    var box = $('cart-message');
    box.textContent = message;
    box.classList.remove('hidden', 'is-error');
    if (error) box.classList.add('is-error');
  }
  function hideMessage() { $('cart-message').classList.add('hidden'); }
  function showError(err) { if (err.status !== 401) showMessage(err.message, true); }
  function promoFeedback(text, success) {
    var feedback = $('promo-feedback');
    feedback.textContent = text;
    feedback.classList.toggle('is-success', !!success);
  }
  function setCount(cart) {
    $('cart-count').textContent = cart && cart.items_count ? cart.items_count : 0;
  }

  function showAuth() {
    state.cart = null;
    setCount(null);
    hideMessage();
    promoFeedback('');
    $('cart-loading').classList.add('hidden');
    $('cart-content').classList.add('hidden');
    $('cart-empty').classList.add('hidden');
    $('cart-auth').classList.remove('hidden');
  }

  // TechnoAuth.fetch сам добавляет токен, а при 401 сбрасывает сессию
  function api(url, options) {
    options = options || {};
    if (options.body) options.headers = { 'Content-Type': 'application/json' };
    return window.TechnoAuth.fetch(url, options).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (!response.ok) {
          var error = new Error(data.message || ('Ошибка ' + response.status));
          error.status = response.status;
          throw error;
        }
        return data;
      });
    }, function () {
      throw new Error('Не удалось связаться с сервером.');
    });
  }

  // Изменения уходят на сервер по очереди, чтобы ни одно действие не потерялось
  function send(url, options) {
    var result = queue.then(function () {
      if (!window.TechnoAuth.isLoggedIn()) return false;
      hideMessage();
      return api(url, options).then(function (cart) {
        state.cart = cart;
        render();
        return true;
      }).catch(function (err) {
        if (err.status === 401) return false;
        render(); // возвращаем в поля значения с сервера
        throw err;
      });
    });
    queue = result.catch(function () {});
    return result;
  }

  function maxFor(item) { return Math.min(MAX_QUANTITY, item.stock); }

  function itemHtml(item) {
    var image = item.image
      ? '<img class="cart-item__image" src="' + escapeHtml(item.image) + '" alt="' + escapeHtml(item.name) + '">'
      : '<div class="cart-item__placeholder">Нет фото</div>';
    var stockText = item.available ? 'В наличии: ' + item.stock + ' шт.' : 'Недостаточно товара на складе (доступно: ' + item.stock + ')';
    var minusOff = item.quantity <= 1 || item.stock < 1;
    var plusOff = item.quantity >= maxFor(item);
    return '<article class="cart-item" data-item-id="' + item.id + '">' + image +
      '<div class="cart-item__info"><h3 class="cart-item__name">' +
      '<a href="product.html?id=' + encodeURIComponent(item.product_id) + '">' + escapeHtml(item.name) + '</a></h3>' +
      '<div class="cart-item__price">' + money(item.unit_price) + ' за штуку</div>' +
      '<div class="cart-item__stock ' + (item.available ? '' : 'is-unavailable') + '">' + escapeHtml(stockText) + '</div>' +
      '<div class="cart-item__controls"><div class="quantity-control">' +
      '<button type="button" data-quantity="-1" aria-label="Уменьшить количество"' + (minusOff ? ' disabled' : '') + '>−</button>' +
      '<input type="text" inputmode="numeric" maxlength="2" value="' + item.quantity + '" data-quantity-input aria-label="Количество">' +
      '<button type="button" data-quantity="1" aria-label="Увеличить количество"' + (plusOff ? ' disabled' : '') + '>+</button></div>' +
      '<button class="cart-item__remove" type="button" data-remove-item>Удалить</button></div></div>' +
      '<div class="cart-item__total">' + money(item.line_total) + '</div></article>';
  }

  function render() {
    var cart = state.cart;
    if (!cart) return;
    var filled = cart.items.length > 0;
    setCount(cart);
    $('cart-loading').classList.add('hidden');
    $('cart-auth').classList.add('hidden');
    $('cart-empty').classList.toggle('hidden', filled);
    $('cart-content').classList.toggle('hidden', !filled);

    $('cart-items-count').textContent = cart.items_count;
    $('cart-items').innerHTML = cart.items.map(itemHtml).join('');
    $('subtotal').textContent = money(cart.subtotal);
    $('discount').textContent = '−' + money(cart.discount);
    $('total').textContent = money(cart.total);

    $('applied-promo').classList.toggle('hidden', !cart.promo);
    if (cart.promo) {
      $('applied-promo-text').textContent = 'Промокод ' + cart.promo.code +
        (cart.promo.valid ? ' применён (−' + cart.promo.discount_percent + '%)' : ': ' + cart.promo.reason);
    }
  }

  function loadCart() {
    if (!window.TechnoAuth.isLoggedIn()) { showAuth(); return; }
    hideMessage();
    $('cart-auth').classList.add('hidden');
    $('cart-loading').classList.remove('hidden');
    api(API).then(function (cart) { state.cart = cart; render(); }).catch(function (err) {
      $('cart-loading').classList.add('hidden');
      showError(err);
    });
  }

  function updateQuantity(itemId, quantity) {
    var item = state.cart && state.cart.items.filter(function (i) { return i.id === itemId; })[0];
    if (!item) return;
    quantity = Math.max(1, Math.floor(quantity) || 1);
    // не просим у сервера больше, чем есть на складе
    var limit = maxFor(item);
    if (limit > 0) quantity = Math.min(quantity, limit);
    send(API + '/items/' + itemId, { method: 'PATCH', body: JSON.stringify({ quantity: quantity }) })
      .catch(showError);
  }

  $('cart-items').addEventListener('click', function (event) {
    var row = event.target.closest('[data-item-id]');
    if (!row) return;
    var id = Number(row.dataset.itemId);
    var remove = event.target.closest('[data-remove-item]');
    if (remove) {
      remove.disabled = true;
      send(API + '/items/' + id, { method: 'DELETE' }).catch(showError);
      return;
    }
    var button = event.target.closest('[data-quantity]');
    if (button) {
      var input = row.querySelector('[data-quantity-input]');
      input.value = Number(input.value) + Number(button.dataset.quantity);
      updateQuantity(id, Number(input.value));
    }
  });

  $('cart-items').addEventListener('change', function (event) {
    if (!event.target.matches('[data-quantity-input]')) return;
    var row = event.target.closest('[data-item-id]');
    updateQuantity(Number(row.dataset.itemId), Number(event.target.value));
  });

  $('clear-cart').addEventListener('click', function () {
    if (!state.cart || !state.cart.items.length || !window.confirm('Очистить всю корзину?')) return;
    send(API, { method: 'DELETE' }).then(function (ok) {
      if (!ok) return;
      promoFeedback('');
      showMessage('Корзина очищена.');
    }).catch(showError);
  });

  $('promo-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var code = $('promo-code').value.trim();
    if (!code) { promoFeedback('Введите промокод.'); return; }
    promoFeedback('');
    send(API + '/promo', { method: 'POST', body: JSON.stringify({ code: code }) })
      .then(function (ok) {
        if (!ok) return;
        $('promo-code').value = '';
        promoFeedback('Промокод успешно применён.', true);
      })
      .catch(function (err) { promoFeedback(err.message); });
  });

  $('remove-promo').addEventListener('click', function () {
    send(API + '/promo', { method: 'DELETE' }).then(function (ok) {
      if (ok) promoFeedback('Промокод удалён.', true);
    }).catch(showError);
  });

  $('burger').addEventListener('click', function () {
    var open = $('main-nav').classList.toggle('is-open');
    $('burger').setAttribute('aria-expanded', String(open));
  });

  document.addEventListener('DOMContentLoaded', loadCart);
  document.addEventListener('auth:login', loadCart);
  document.addEventListener('auth:logout', showAuth);
}());