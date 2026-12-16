/* ===== TechnoShop | личный кабинет (день 20) =====
   GET /api/me          — данные профиля
   GET /api/orders      — история заказов из БД
   GET /api/orders/:id  — состав заказа (по кнопке «Подробнее»)
   Статусы обновляются сами: раз в 15 секунд, пока вкладка открыта. */
(function () {
  'use strict';

  var REFRESH_MS = 15000;
  var CANCELLED = 'Отменён';
  var FINISHED = ['Выдан', CANCELLED];

  var state = { orders: [], details: {}, open: {}, changed: {}, filter: 'all', loaded: false, loading: false, session: 0 };
  var $ = function (id) { return document.getElementById(id); };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function money(value) {
    return Number(value || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Br';
  }

  function formatDate(value) {
    var d = new Date(value);
    return isNaN(d) ? '' : d.toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function api(url, options) {
    return window.TechnoAuth.fetch(url, Object.assign({ cache: 'no-store' }, options)).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error(data.message || 'Ошибка сервера (' + res.status + ')');
          err.status = res.status;
          throw err;
        }
        return data;
      });
    }, function () {
      throw new Error('Не удалось связаться с сервером.');
    });
  }

  function showError(message) {
    $('orders-error').textContent = message || '';
    $('orders-error').classList.toggle('hidden', !message);
  }

  /* ---------- Профиль ---------- */
  // newPhoto: undefined — фото не меняли, null — удалить, строка — новое
  var newPhoto;
  var savedUser = {};

  function drawAvatar(src, name) {
    var box = $('profile-avatar');
    box.textContent = '';
    if (src) {
      var img = document.createElement('img');
      img.src = src;
      img.alt = '';
      box.appendChild(img);
    } else {
      box.textContent = name.charAt(0).toUpperCase();
    }
    $('profile-photo-remove').classList.toggle('hidden', !src);
  }

  function renderProfile(user) {
    savedUser = user || {};
    newPhoto = undefined;
    var email = savedUser.email || '';
    var name = savedUser.name || email.split('@')[0];
    $('profile-name').textContent = name;
    $('profile-name-input').value = savedUser.name || '';
    $('profile-photo').value = '';
    drawAvatar(savedUser.avatar, name);
    $('profile-email').textContent = email;
    $('profile-role').textContent = user && user.role === 'admin' ? 'Администратор' : 'Покупатель';
    $('profile-id').textContent = user && user.id ? '#' + user.id : '—';
  }

  function renderStats() {
    var active = 0;
    var paid = 0;
    state.orders.forEach(function (o) {
      if (FINISHED.indexOf(o.status) === -1) active += 1;
      if (o.payment_status === 'Оплачен') paid += Math.round(o.total_amount * 100);
    });
    $('stat-count').textContent = state.orders.length;
    $('stat-active').textContent = active;
    $('stat-paid').textContent = money(paid / 100);
  }

  /* ---------- Заказы ---------- */
  function orderBadge(status) {
    var cls = status === CANCELLED ? ' badge--danger' : status === 'Выдан' ? ' badge--success' : '';
    return cls;
  }

  function paymentBadge(status) {
    if (status === 'Оплачен') return ' badge--success';
    if (status === 'Возврат') return ' badge--danger';
    if (status === 'Ожидает оплаты') return ' badge--warning';
    return '';
  }

  // Шкала этапов. Для самовывоза этапа «Доставляется» нет
  function trackHtml(order) {
    if (order.status === CANCELLED) return '';
    var steps = ['Новый', 'Принят', 'Собран', 'Доставляется', 'Выдан'];
    if (order.delivery_method === 'Самовывоз' && order.status !== 'Доставляется') steps.splice(3, 1);
    var current = steps.indexOf(order.status);
    if (current === -1) return '';
    return '<ol class="order-track">' + steps.map(function (s, i) {
      var cls = (i <= current ? 'is-done' : '') + (i === current ? ' is-current' : '');
      return '<li class="' + cls + '"' + (i === current ? ' aria-current="step"' : '') + '>' + s + '</li>';
    }).join('') + '</ol>';
  }

  function detailsHtml(id) {
    var d = state.details[id];
    if (!d) return '<p class="text-muted">Загружаем состав заказа…</p>';
    if (d.error) return '<p class="form-error">' + escapeHtml(d.error) + '</p>';
    var info = '';
    function row(label, value) {
      if (value) info += '<p>' + label + ': <strong>' + escapeHtml(value) + '</strong></p>';
    }
    row('Адрес доставки', d.delivery_address);
    row('Код выдачи', d.pickup_code);
    row('Способ оплаты', d.payment_method);
    if (d.discount_amount > 0) info += '<p>Скидка: <strong>−' + money(d.discount_amount) + '</strong></p>';
    return info + '<ul>' + d.items.map(function (item) {
      return '<li><span><a href="product.html?id=' + encodeURIComponent(item.product_id) + '">' + escapeHtml(item.name) + '</a> × ' +
        escapeHtml(item.quantity) + '</span><strong>' + money(item.line_total) + '</strong></li>';
    }).join('') + '</ul>';
  }

  function cardHtml(o) {
    var open = !!state.open[o.id];
    var changed = state.changed[o.id] ? ' is-changed' : '';
    return '<article class="panel order-card">' +
      '<div class="order-card__top"><div><h3>Заказ #' + o.id + '</h3>' +
      '<span class="text-muted">' + escapeHtml(formatDate(o.created_at)) + ' · ' + escapeHtml(o.delivery_method) + '</span></div>' +
      '<span class="order-card__sum">' + money(o.total_amount) + '</span></div>' +
      '<div class="order-card__badges">' +
      '<span class="badge' + orderBadge(o.status) + changed + '">Заказ: ' + escapeHtml(o.status) + '</span>' +
      '<span class="badge' + paymentBadge(o.payment_status) + changed + '">Оплата: ' + escapeHtml(o.payment_status) + '</span></div>' +
      trackHtml(o) +
      '<button class="btn btn--outline btn--sm" type="button" data-order="' + o.id + '" aria-expanded="' + open + '">' +
      (open ? 'Свернуть' : 'Подробнее') + '</button>' +
      (o.status !== CANCELLED && o.payment_status === 'Ожидает оплаты'
        ? ' <a class="btn btn--sm" href="cart.html?pay=' + o.id + '">Оплатить</a>'
        : '') +
      (o.status === 'Новый' || o.status === 'Принят'
        ? ' <button class="btn btn--outline btn--sm" type="button" data-cancel="' + o.id + '">Отменить заказ</button>'
        : '') +
      (open ? '<div class="order-details">' + detailsHtml(o.id) + '</div>' : '') +
      '</article>';
  }

  function render() {
    var list = state.orders.filter(function (o) {
      if (state.filter === 'all') return true;
      return (FINISHED.indexOf(o.status) !== -1) === (state.filter === 'done');
    });
    var focused = document.activeElement && document.activeElement.getAttribute('data-order');
    $('orders-list').innerHTML = list.map(cardHtml).join('');
    if (focused) {
      var btn = $('orders-list').querySelector('[data-order="' + focused + '"]');
      if (btn) btn.focus({ preventScroll: true });
    }
    state.changed = {};
    $('orders-empty').classList.toggle('hidden', !state.loaded || list.length > 0);
    $('orders-empty-text').textContent = state.orders.length ? 'В этом разделе заказов нет.' : 'У вас пока нет заказов.';
    if (state.loaded) renderStats();
  }

  function loadDetails(id) {
    var session = state.session;
    api('/api/orders/' + id).then(function (data) {
      if (session !== state.session) return;
      state.details[id] = data;
      render();
    }).catch(function (err) {
      if (session !== state.session || err.status === 401) return;
      state.details[id] = { error: err.message };
      render();
    });
  }

  function loadOrders() {
    if (state.loading || !window.TechnoAuth.isLoggedIn()) return;
    state.loading = true;
    var session = state.session;
    api('/api/orders').then(function (orders) {
      if (session !== state.session) return;
      var old = {};
      state.orders.forEach(function (o) { old[o.id] = o.status + '|' + o.payment_status; });
      var dirty = !state.loaded || orders.length !== state.orders.length;
      orders.forEach(function (o) {
        if (old[o.id] !== o.status + '|' + o.payment_status) {
          dirty = true;
          if (old[o.id]) {
            state.changed[o.id] = true;
            delete state.details[o.id];
            if (state.open[o.id]) loadDetails(o.id);
          }
        }
      });
      state.orders = orders;
      state.loaded = true;
      showError('');
      $('orders-updated').textContent = 'Обновлено в ' + new Date().toLocaleTimeString('ru-RU');
      if (dirty) render(); // без изменений список не перерисовываем
    }).catch(function (err) {
      if (session === state.session && err.status !== 401) showError(err.message);
    }).then(function () {
      if (session !== state.session) return;
      state.loading = false;
      $('orders-loading').classList.add('hidden');
    });
  }

  /* ---------- Отмена заказа ---------- */
  function cancelOrder(button) {
    var id = Number(button.getAttribute('data-cancel'));
    if (!window.confirm('Отменить заказ #' + id + '? Вернуть его будет нельзя.')) return;
    var session = state.session;
    button.disabled = true;
    api('/api/orders/' + id + '/cancel', { method: 'POST' }).then(function (order) {
      if (session !== state.session) return;
      state.details[id] = order;
      state.orders.forEach(function (o) {
        if (o.id === id) { o.status = order.status; o.payment_status = order.payment_status; }
      });
      showError('');
      render();
    }).catch(function (err) {
      button.disabled = false;
      if (session === state.session && err.status !== 401) showError(err.message);
    });
  }

  /* ---------- Редактирование профиля ---------- */
  function message(text) { $('profile-message').textContent = text; }

  // Обрезаем фото до квадрата 256×256, чтобы в базу попадал маленький файл
  function resizePhoto(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var side = Math.min(img.width, img.height);
        var canvas = document.createElement('canvas');
        canvas.width = canvas.height = 256;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 256, 256);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Не удалось открыть изображение.'));
      };
      img.src = url;
    });
  }

  // Форма скрыта, пока не нажата кнопка «Изменить» рядом с аватаркой
  function showForm(open) {
    $('profile-form').classList.toggle('hidden', !open);
    $('profile-edit').setAttribute('aria-expanded', String(open));
  }

  $('profile-edit').addEventListener('click', function () {
    var open = $('profile-form').classList.contains('hidden');
    renderProfile(savedUser); // несохранённые правки сбрасываются
    message('');
    showForm(open);
  });

  $('profile-photo').addEventListener('change', function () {
    var file = this.files[0];
    if (!file) return;
    $('profile-save').disabled = true;
    resizePhoto(file).then(function (data) {
      newPhoto = data;
      drawAvatar(data, $('profile-name').textContent);
      message('Нажмите «Сохранить», чтобы применить фото.');
    }).catch(function (err) { message(err.message); })
      .then(function () { $('profile-save').disabled = false; });
  });

  $('profile-photo-remove').addEventListener('click', function () {
    newPhoto = null;
    $('profile-photo').value = '';
    drawAvatar(null, $('profile-name').textContent);
    message('Нажмите «Сохранить», чтобы удалить фото.');
  });

  $('profile-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var body = { name: $('profile-name-input').value.trim() };
    if (newPhoto !== undefined) body.avatar = newPhoto;
    var session = state.session;
    $('profile-save').disabled = true;
    api('/api/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (data) {
        if (session !== state.session) return;
        window.TechnoAuth.setUser(data.user);
        renderProfile(data.user);
        message('Изменения сохранены.');
      })
      .catch(function (err) { if (err.status !== 401) message(err.message); })
      .then(function () { $('profile-save').disabled = false; });
  });

  /* ---------- Вход / выход ---------- */
  function reset() {
    state.session += 1; // ответы на старые запросы будут проигнорированы
    state.orders = [];
    state.details = {};
    state.open = {};
    state.changed = {};
    state.loaded = false;
    state.loading = false;
    $('orders-list').innerHTML = '';
    $('orders-updated').textContent = '';
    ['stat-count', 'stat-active', 'stat-paid'].forEach(function (id) { $(id).textContent = '—'; });
    showError('');
    $('orders-empty').classList.add('hidden');
  }

  function start() {
    reset();
    var logged = window.TechnoAuth.isLoggedIn();
    $('profile-guest').classList.toggle('hidden', logged);
    $('profile-content').classList.toggle('hidden', !logged);
    if (!logged) return;
    var session = state.session;
    renderProfile(window.TechnoAuth.getUser());
    $('profile-message').textContent = '';
    showForm(false);
    api('/api/profile').then(function (data) {
      if (session !== state.session) return;
      window.TechnoAuth.setUser(data.user);
      renderProfile(data.user);
    }).catch(function () { /* остаются данные из сессии */ });
    $('orders-loading').classList.remove('hidden');
    loadOrders();
  }

  $('orders-list').addEventListener('click', function (event) {
    var cancel = event.target.closest('[data-cancel]');
    if (cancel) return cancelOrder(cancel);
    var btn = event.target.closest('[data-order]');
    if (!btn) return;
    var id = Number(btn.getAttribute('data-order'));
    state.open[id] = !state.open[id];
    if (state.open[id] && (!state.details[id] || state.details[id].error)) {
      delete state.details[id];
      loadDetails(id);
    }
    render();
  });

  $('orders-filter').addEventListener('click', function (event) {
    var btn = event.target.closest('[data-filter]');
    if (!btn) return;
    state.filter = btn.getAttribute('data-filter');
    this.querySelectorAll('[data-filter]').forEach(function (b) {
      b.classList.toggle('is-active', b === btn);
      b.setAttribute('aria-pressed', String(b === btn));
    });
    render();
  });

  $('orders-refresh').addEventListener('click', loadOrders);
  $('burger').addEventListener('click', function () {
    var open = $('main-nav').classList.toggle('is-open');
    $('burger').setAttribute('aria-expanded', String(open));
  });

  setInterval(function () { if (!document.hidden) loadOrders(); }, REFRESH_MS);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) loadOrders(); });
  document.addEventListener('auth:login', start);
  document.addEventListener('auth:logout', start);
  document.addEventListener('DOMContentLoaded', start);
}());
