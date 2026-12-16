/* ===== TechnoShop | корзина и оформление заказа =====
   Корзина: GET /api/cart, PATCH|DELETE /api/cart/items/:id, DELETE /api/cart, POST|DELETE /api/cart/promo
   Заказ:   POST /api/orders, POST /api/orders/:id/pay
   Оплата открывается в модальном окне (#step-payment); если окно закрыли без оплаты, показывается #step-pending */
(function () {
  'use strict';

  var CART_API = '/api/cart';
  var ORDERS_API = '/api/orders';
  var MAX_QUANTITY = 99;

  var state = {
    cart: null,
    step: 'cart',
    order: null,
    paymentMessage: '',
    done: false // оплата прошла: кнопку «Подтвердить оплату» не включаем снова
  };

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

  function hideMessage() {
    $('cart-message').classList.add('hidden');
  }

  function showError(err) {
    if (err.status !== 401) showMessage(err.message, true);
  }

  function promoFeedback(text, success) {
    var feedback = $('promo-feedback');
    feedback.textContent = text;
    feedback.classList.toggle('is-success', !!success);
  }

  function setCount(cart) {
    $('cart-count').textContent = cart && cart.items_count ? cart.items_count : 0;
  }

  function formatCardNumber(value) {
    var digits = String(value || '').replace(/\D/g, '').slice(0, 16);
    var parts = digits.match(/.{1,4}/g);
    return parts ? parts.join(' ') : '';
  }

  function formatExpiry(value) {
    var digits = String(value || '').replace(/\D/g, '').slice(0, 4);
    if (digits.length <= 2) return digits;
    return digits.slice(0, 2) + '/' + digits.slice(2);
  }

  function formatCvv(value) {
    return String(value || '').replace(/\D/g, '').slice(0, 3);
  }

  function showAuth() {
    state.cart = null;
    state.order = null;
    state.step = 'cart';
    state.done = false;
    setCount(null);
    hideMessage();
    promoFeedback('');
    document.body.style.overflow = '';
    $('checkout-stepper').classList.add('hidden');
    $('cart-loading').classList.add('hidden');
    $('cart-content').classList.add('hidden');
    $('step-delivery').classList.add('hidden');
    $('step-payment').classList.add('hidden');
    $('step-pending').classList.add('hidden');
    $('step-success').classList.add('hidden');
    $('cart-empty').classList.add('hidden');
    $('cart-auth').classList.remove('hidden');
  }

  function api(url, options) {
    options = options || {};
    var headers = Object.assign({}, options.headers || {});
    if (options.body) headers['Content-Type'] = 'application/json';
    return window.TechnoAuth.fetch(url, Object.assign({ cache: 'no-store' }, options, { headers: headers }))
      .then(function (response) {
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

  function sendCart(url, options) {
    var result = queue.then(function () {
      if (!window.TechnoAuth.isLoggedIn()) return false;
      hideMessage();
      return api(url, options).then(function (cart) {
        state.cart = cart;
        render();
        return true;
      }).catch(function (err) {
        if (err.status === 401) return false;
        render();
        throw err;
      });
    });
    queue = result.catch(function () {});
    return result;
  }

  function maxFor(item) {
    return Math.min(MAX_QUANTITY, item.stock);
  }

  function itemHtml(item) {
    var image = item.image
      ? '<img class="cart-item__image" src="' + escapeHtml(item.image) + '" alt="' + escapeHtml(item.name) + '">'
      : '<div class="cart-item__placeholder">Нет фото</div>';
    var stockText = item.available
      ? 'В наличии: ' + item.stock + ' шт.'
      : 'Недостаточно товара на складе (доступно: ' + item.stock + ')';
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

  function previewItemsHtml(items) {
    return (items || []).map(function (item) {
      var qty = item.quantity;
      var lineTotal = item.line_total != null ? item.line_total : (Number(item.unit_price || 0) * qty);
      return '<div class="order-preview-item">' +
        '<span>' + escapeHtml(item.name) + ' × ' + qty + '</span>' +
        '<strong>' + money(lineTotal) + '</strong></div>';
    }).join('');
  }

  // Цветной бейдж статуса оплаты: жёлтый — ждёт оплаты, зелёный — оплачен, синий — оплата при получении
  function statusBadge(text, animate) {
    var cls = text === 'Оплачен' ? 'paid'
      : text === 'Оплата при получении' ? 'cash'
      : text === 'Возврат' ? 'fail' : 'wait';
    return '<span class="status-badge status-badge--' + cls + (animate ? ' is-changed' : '') + '">' + escapeHtml(text) + '</span>';
  }

  function orderMetaHtml(order) {
    var rows = [
      '<div><span>Способ получения:</span><strong>' + escapeHtml(order.delivery_method) + '</strong></div>',
      '<div><span>Статус заказа:</span><strong>' + escapeHtml(order.status) + '</strong></div>',
      '<div><span>Статус оплаты:</span>' + statusBadge(order.payment_status) + '</div>'
    ];
    if (order.delivery_address) {
      rows.push('<div><span>Адрес доставки:</span><strong>' + escapeHtml(order.delivery_address) + '</strong></div>');
    }
    if (order.pickup_code) {
      rows.push('<div><span>Код выдачи:</span><strong>' + escapeHtml(order.pickup_code) + '</strong></div>');
    }
    if (order.payment_method) {
      rows.push('<div><span>Способ оплаты:</span><strong>' + escapeHtml(order.payment_method) + '</strong></div>');
    }
    return rows.join('');
  }

  function updateStepper() {
    var stepper = $('checkout-stepper');
    if (!state.cart || (!state.cart.items.length && state.step === 'cart')) {
      stepper.classList.add('hidden');
      return;
    }
    stepper.classList.remove('hidden');

    var activeNum = state.step === 'delivery' ? 2
      : (state.step === 'payment' || state.step === 'pending' || state.step === 'success') ? 3 : 1;
    var items = stepper.querySelectorAll('[data-step-indicator]');
    items.forEach(function (el) {
      var num = Number(el.dataset.stepIndicator);
      el.classList.toggle('is-active', num === activeNum);
      el.classList.toggle('is-done', num < activeNum);
    });
  }

  function renderDeliveryStep() {
    var cart = state.cart;
    if (!cart) return;
    $('delivery-items-preview').innerHTML = previewItemsHtml(cart.items);
    $('delivery-subtotal').textContent = money(cart.subtotal);
    $('delivery-discount').textContent = '−' + money(cart.discount);
    $('delivery-total').textContent = money(cart.total);

    var methodInput = document.querySelector('input[name="delivery_method"]:checked');
    var isCourier = methodInput && methodInput.value === 'Курьер';
    $('courier-address-group').classList.toggle('hidden', !isCourier);
  }

  // animate = true: бейдж статуса «выскакивает» после смены (например, «Ожидает оплаты» -> «Оплачен»)
  function renderPaymentStep(animate) {
    var order = state.order;
    if (!order) return;
    $('pay-status').innerHTML = '<span>Статус оплаты:</span> ' + statusBadge(order.payment_status, animate === true);
    $('pay-order-btn').disabled = state.done;
    $('payment-order-id').textContent = order.id;
    $('payment-order-status').textContent = order.status;
    $('payment-order-meta').innerHTML = orderMetaHtml(order);
    $('payment-order-items').innerHTML = previewItemsHtml(order.items);
    $('payment-discount').textContent = '−' + money(order.discount_amount);
    $('payment-total').textContent = money(order.total_amount);

    var payMethodInput = document.querySelector('input[name="payment_method"]:checked');
    var isCard = !payMethodInput || payMethodInput.value === 'Карта';
    $('card-fields-group').classList.toggle('hidden', !isCard);
  }

  function renderSuccessStep() {
    var order = state.order;
    if (!order) return;
    $('success-order-id').textContent = order.id;
    $('success-message').textContent = state.paymentMessage || 'Спасибо за заказ!';
    $('success-order-meta').innerHTML = orderMetaHtml(order);
    $('success-order-items').innerHTML = previewItemsHtml(order.items);
    $('success-total').textContent = money(order.total_amount);
  }

  function setStep(nextStep) {
    state.step = nextStep;
    $('cart-loading').classList.add('hidden');
    $('cart-auth').classList.add('hidden');
    $('cart-empty').classList.add('hidden');
    $('cart-content').classList.add('hidden');
    $('step-delivery').classList.add('hidden');
    $('step-payment').classList.add('hidden');
    $('step-pending').classList.add('hidden');
    $('step-success').classList.add('hidden');
    // пока открыто модальное окно, страница под ним не прокручивается
    document.body.style.overflow = nextStep === 'payment' ? 'hidden' : '';

    if (nextStep === 'cart') {
      $('page-title').textContent = 'Корзина';
      $('page-subtitle').textContent = 'Изменяйте количество товаров и применяйте промокоды — суммы пересчитываются автоматически.';
      renderCartView();
    } else if (nextStep === 'delivery') {
      $('page-title').textContent = 'Способ получения';
      $('page-subtitle').textContent = 'Выберите самовывоз или доставку курьером.';
      renderDeliveryStep();
      $('step-delivery').classList.remove('hidden');
    } else if (nextStep === 'payment') {
      state.done = false;
      $('page-title').textContent = 'Оплата заказа';
      $('page-subtitle').textContent = 'Завершите оплату заказа картой или выберите оплату наличными при получении.';
      renderPaymentStep();
      $('step-payment').classList.remove('hidden');
      var firstRadio = document.querySelector('input[name="payment_method"]:checked');
      if (firstRadio) firstRadio.focus();
    } else if (nextStep === 'pending') {
      $('page-title').textContent = 'Заказ ожидает оплаты';
      $('page-subtitle').textContent = 'Вы можете вернуться к оплате в любой момент.';
      $('pending-order-id').textContent = state.order.id;
      $('step-pending').classList.remove('hidden');
    } else if (nextStep === 'success') {
      $('page-title').textContent = 'Заказ оформлен';
      $('page-subtitle').textContent = 'Данные заказа сохранены в системе.';
      renderSuccessStep();
      $('step-success').classList.remove('hidden');
    }

    updateStepper();
  }

  function renderCartView() {
    var cart = state.cart;
    if (!cart) return;
    var filled = cart.items.length > 0;
    setCount(cart);

    $('cart-empty').classList.toggle('hidden', filled);
    $('cart-content').classList.toggle('hidden', !filled);

    $('cart-items-count').textContent = cart.items_count;
    $('cart-items').innerHTML = cart.items.map(itemHtml).join('');
    $('subtotal').textContent = money(cart.subtotal);
    $('discount').textContent = '−' + money(cart.discount);
    $('total').textContent = money(cart.total);

    var hasUnavailable = cart.items.some(function (item) { return !item.available || item.stock < 1; });
    $('checkout-link').disabled = !filled || hasUnavailable;

    $('applied-promo').classList.toggle('hidden', !cart.promo);
    if (cart.promo) {
      $('applied-promo-text').textContent = 'Промокод ' + cart.promo.code +
        (cart.promo.valid ? ' применён (−' + cart.promo.discount_percent + '%)' : ': ' + cart.promo.reason);
    }
    var hasPromo = !!cart.promo;
    $('promo-code').placeholder = hasPromo ? 'Введите другой промокод' : 'Введите промокод';
  }

  function render() {
    if (!state.cart && state.step === 'cart') return;
    setStep(state.step);
  }

  function loadCart() {
    if (!window.TechnoAuth || !window.TechnoAuth.isLoggedIn()) { showAuth(); return; }
    hideMessage();
    $('cart-auth').classList.add('hidden');
    $('cart-loading').classList.remove('hidden');

    api(CART_API).then(function (cart) {
      $('cart-loading').classList.add('hidden');
      state.cart = cart;
      var payId = new URLSearchParams(location.search).get('pay');
      if (!/^\d+$/.test(payId || '')) { render(); return; }
      // пришли по ссылке «Оплатить»: открываем оплату уже созданного заказа
      history.replaceState(null, '', 'cart.html');
      return api(ORDERS_API + '/' + payId).then(function (order) {
        setCount(cart);
        if (order.status === 'Отменён' || order.payment_status !== 'Ожидает оплаты') {
          render();
          showMessage('Заказ №' + order.id + ' не требует оплаты.');
          return;
        }
        state.order = order;
        $('payment-error').textContent = '';
        setStep('payment');
      }, function (err) {
        render();
        showError(err);
      });
    }).catch(function (err) {
      $('cart-loading').classList.add('hidden');
      if (err.status === 401) { showAuth(); return; }
      showError(err);
    });
  }

  function updateQuantity(itemId, quantity) {
    var item = state.cart && state.cart.items.filter(function (i) { return i.id === itemId; })[0];
    if (!item) return;
    quantity = Math.max(1, Math.floor(quantity) || 1);
    var limit = maxFor(item);
    if (limit > 0) quantity = Math.min(quantity, limit);
    sendCart(CART_API + '/items/' + itemId, { method: 'PATCH', body: JSON.stringify({ quantity: quantity }) })
      .catch(showError);
  }

  $('cart-items').addEventListener('click', function (event) {
    var row = event.target.closest('[data-item-id]');
    if (!row) return;
    var id = Number(row.dataset.itemId);
    var remove = event.target.closest('[data-remove-item]');
    if (remove) {
      remove.disabled = true;
      sendCart(CART_API + '/items/' + id, { method: 'DELETE' }).catch(showError);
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
    sendCart(CART_API, { method: 'DELETE' }).then(function (ok) {
      if (!ok) return;
      promoFeedback('');
      showMessage('Корзина очищена.');
    }).catch(showError);
  });

  // Промокод. Обработчик один (раньше он дублировался внутри renderCartView и срабатывал по несколько раз)
  $('promo-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var code = $('promo-code').value.trim();
    if (!code) { promoFeedback('Введите промокод.'); return; }

    var current = state.cart && state.cart.promo;
    if (current && String(current.code).toLowerCase() === code.toLowerCase()) {
      promoFeedback('Этот промокод уже применён.');
      return;
    }
    var replacing = !!current;

    promoFeedback('');
    sendCart(CART_API + '/promo', { method: 'POST', body: JSON.stringify({ code: code }) })
      .then(function (ok) {
        if (!ok) return;
        $('promo-code').value = '';
        promoFeedback(replacing ? 'Промокод заменён.' : 'Промокод успешно применён.', true);
      })
      .catch(function (err) { promoFeedback(err.message); });
  });

  $('remove-promo').addEventListener('click', function () {
    sendCart(CART_API + '/promo', { method: 'DELETE' }).then(function (ok) {
      if (ok) promoFeedback('Промокод удалён.', true);
    }).catch(showError);
  });

  $('checkout-link').addEventListener('click', function () {
    if (!state.cart || !state.cart.items.length) return;
    hideMessage();
    $('delivery-error').textContent = '';
    setStep('delivery');
  });

  $('back-to-cart').addEventListener('click', function () {
    $('delivery-error').textContent = '';
    setStep('cart');
  });

  document.querySelectorAll('input[name="delivery_method"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      $('delivery-error').textContent = '';
      renderDeliveryStep();
    });
  });

  $('delivery-form').addEventListener('submit', function (event) {
    event.preventDefault();
    $('delivery-error').textContent = '';
    hideMessage();

    var selected = document.querySelector('input[name="delivery_method"]:checked');
    var deliveryMethod = selected ? selected.value : 'Самовывоз';
    var address = $('delivery-address').value.trim();

    if (deliveryMethod === 'Курьер' && (address.length < 5 || address.length > 255)) {
      $('delivery-error').textContent = 'Укажите адрес доставки от 5 до 255 символов.';
      return;
    }

    var btn = $('create-order-btn');
    btn.disabled = true;

    var payload = { delivery_method: deliveryMethod };
    if (deliveryMethod === 'Курьер') payload.delivery_address = address;

    api(ORDERS_API, { method: 'POST', body: JSON.stringify(payload) })
      .then(function (order) {
        state.order = order;
        setCount({ items_count: 0 });
        $('payment-error').textContent = '';
        setStep('payment');
      })
      .catch(function (err) {
        if (err.status === 401) { showAuth(); return; }
        $('delivery-error').textContent = err.message;
      })
      .finally(function () {
        btn.disabled = false;
      });
  });

  document.querySelectorAll('input[name="payment_method"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      $('payment-error').textContent = '';
      renderPaymentStep();
    });
  });

  $('card-number').addEventListener('input', function () {
    this.value = formatCardNumber(this.value);
  });

  $('card-expiry').addEventListener('input', function () {
    this.value = formatExpiry(this.value);
  });

  $('card-cvv').addEventListener('input', function () {
    this.value = formatCvv(this.value);
  });

  $('payment-form').addEventListener('submit', function (event) {
    event.preventDefault();
    if (!state.order || state.done) return;

    $('payment-error').textContent = '';
    var selected = document.querySelector('input[name="payment_method"]:checked');
    var method = selected ? selected.value : 'Карта';
    var body = { method: method };

    if (method === 'Карта') {
      var cardNumber = $('card-number').value.replace(/\D/g, '').slice(0, 16);
      var cardExpiry = formatExpiry($('card-expiry').value);
      var cardCvv = formatCvv($('card-cvv').value);

      if (cardNumber.length < 13 || cardNumber.length > 16) {
        $('payment-error').textContent = 'Введите корректный номер карты (до 16 цифр).';
        return;
      }
      if (!/^\d{2}\/\d{2}$/.test(cardExpiry)) {
        $('payment-error').textContent = 'Введите срок действия в формате ММ/ГГ.';
        return;
      }
      if (!/^\d{3}$/.test(cardCvv)) {
        $('payment-error').textContent = 'CVV должен состоять из 3 цифр.';
        return;
      }

      body.card = {
        number: cardNumber,
        expiry: cardExpiry,
        cvv: cardCvv
      };
    }

    var btn = $('pay-order-btn');
    btn.disabled = true;

    api(ORDERS_API + '/' + encodeURIComponent(state.order.id) + '/pay', {
      method: 'POST',
      body: JSON.stringify(body)
    })
      .then(function (result) {
        state.order = result.order || state.order;
        state.paymentMessage = result.message || 'Заказ оформлен.';
        state.done = true;
        $('card-cvv').value = '';
        renderPaymentStep(true); // бейдж меняется на «Оплачен» (или «Оплата при получении») с анимацией
        btn.textContent = state.order.payment_status === 'Оплачен' ? 'Оплачено ✓' : 'Заказ принят ✓';
        setTimeout(function () {
          btn.textContent = 'Подтвердить оплату';
          if (state.step === 'payment') setStep('success');
        }, 1200);
      })
      .catch(function (err) {
        if (err.status === 401) { showAuth(); return; }
        $('payment-error').textContent = err.message;
      })
      .finally(function () {
        if (!state.done) btn.disabled = false; // после успешной оплаты кнопка остаётся выключенной
      });
  });

  // Закрытие окна оплаты без оплаты: заказ остаётся «Ожидает оплаты», можно вернуться кнопкой «Оплатить»
  function closePayment() {
    if (state.done || !state.order || state.step !== 'payment') return;
    setStep('pending');
  }

  $('pay-close').addEventListener('click', closePayment);

  $('step-payment').addEventListener('mousedown', function (event) {
    if (event.target === this) closePayment(); // клик по тёмному фону
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && state.step === 'payment') closePayment();
  });

  $('pending-pay-btn').addEventListener('click', function () {
    if (state.order) setStep('payment');
  });

  $('new-order-btn').addEventListener('click', function () {
    state.order = null;
    state.paymentMessage = '';
    state.done = false;
    state.step = 'cart';
    loadCart();
  });

  $('burger').addEventListener('click', function () {
    var open = $('main-nav').classList.toggle('is-open');
    $('burger').setAttribute('aria-expanded', String(open));
  });

  document.addEventListener('DOMContentLoaded', loadCart);
  document.addEventListener('auth:login', loadCart);
  document.addEventListener('auth:logout', showAuth);
}());