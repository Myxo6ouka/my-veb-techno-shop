/* Панель администратора: заказы и жалобы.
 * API (routes/admin-shop.js):
 *   GET   /api/admin/orders?status=&payment_status=&delivery_method=&page=&limit=   -> {orders,total,pages,page}
 *   GET   /api/admin/orders/:id                                                      -> карточка с позициями
 *   PATCH /api/admin/orders/:id/status {status}                                      -> карточка
 *   GET   /api/admin/complaints?limit=100                                            -> {complaints,total}
 *   DELETE /api/admin/complaints/:id  и  /api/admin/complaints/product/:productId
 */
(function () {
  'use strict';

  var TOKEN_KEY = 'techno_token';
  var USER_KEY = 'techno_user';
  var PAGE_SIZE = 10;
  var FLOW = ['Новый', 'Принят', 'Собран', 'Доставляется', 'Выдан'];
  var CANCELLED = 'Отменён';
  var FINAL = ['Выдан', CANCELLED];

  var token = null;
  var user = null;
  try { token = localStorage.getItem(TOKEN_KEY); user = JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (_) { /* ignore */ }

  var $ = function (id) { return document.getElementById(id); };
  var state = { page: 1, pages: 1, total: 0, orders: [], complaints: [], complaintsTotal: 0, openId: null };

  /* ---------- утилиты ---------- */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) { return Number(v || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Br'; }
  function date(v) { if (!v) return '—'; var d = new Date(v); return isNaN(d) ? '—' : d.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }); }

  var msgTimer;
  function showMessage(text, error) {
    var box = $('page-message');
    box.textContent = text;
    box.classList.remove('hidden');
    box.classList.toggle('notice--error', !!error);
    clearTimeout(msgTimer);
    msgTimer = setTimeout(function () { box.classList.add('hidden'); }, 5000);
  }

  function request(method, url, body) {
    var headers = { Authorization: 'Bearer ' + token };
    if (body) headers['Content-Type'] = 'application/json';
    return fetch(url, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) {
        return r.text().then(function (txt) {
          var data = {};
          try { data = txt ? JSON.parse(txt) : {}; } catch (_) { data = {}; }
          if (!r.ok) {
            var e = new Error(data.message || ('Ошибка ' + r.status));
            e.status = r.status;
            throw e;
          }
          return data;
        });
      });
  }
  function onError(err) {
    if (err.status === 401 || err.status === 403) return denyAccess('Доступ закрыт: нужна роль администратора. Войдите заново.');
    showMessage(err.message, true);
  }
  function denyAccess(text) {
    $('access-error').textContent = text;
    $('access-error').classList.remove('hidden');
    ['kpis', 'panel-orders', 'panel-complaints', 'reload-btn'].forEach(function (id) { $(id).classList.add('hidden'); });
    document.querySelector('.tabs').classList.add('hidden');
  }

  /* ---------- статусы ---------- */
  function statusClass(s) {
    if (s === 'Новый') return 'pill--new';
    if (s === 'Выдан' || s === 'Оплачен') return 'pill--ok';
    if (s === CANCELLED || s === 'Возврат') return 'pill--bad';
    if (s === 'Ожидает оплаты') return 'pill--work';
    return 'pill--work';
  }
  function pill(s) { return '<span class="pill ' + statusClass(s) + '">' + esc(s || '—') + '</span>'; }

  // какие статусы можно выставить из текущего (только вперёд + отмена)
  function allowedNext(cur) {
    if (FINAL.indexOf(cur) !== -1) return [];
    var i = FLOW.indexOf(cur);
    return FLOW.slice(i + 1).concat([CANCELLED]);
  }
  function statusSelect(order) {
    var next = allowedNext(order.status);
    if (!next.length) return pill(order.status);
    return '<select class="control status-select" data-order="' + order.id + '" aria-label="Сменить статус заказа ' + order.id + '">' +
      '<option value="" selected>' + esc(order.status) + '</option>' +
      next.map(function (s) { return '<option value="' + esc(s) + '">→ ' + esc(s) + '</option>'; }).join('') +
      '</select>';
  }

  function changeStatus(id, status) {
    if (status === CANCELLED &&
        !confirm('Отменить заказ №' + id + '?\nТовары вернутся на склад, оплаченный заказ получит статус «Возврат». Отмену нельзя откатить.')) {
      return Promise.resolve(false);
    }
    return request('PATCH', '/api/admin/orders/' + id + '/status', { status: status })
      .then(function (card) {
        showMessage('Заказ №' + id + ': «' + card.status + '».');
        return Promise.all([loadOrders(), state.openId === id ? openOrder(id) : null]);
      })
      .catch(function (err) { onError(err); return loadOrders(); });
  }

  /* ---------- заказы ---------- */
  function filters() {
    var q = ['page=' + state.page, 'limit=' + PAGE_SIZE];
    [['f-status', 'status'], ['f-payment', 'payment_status'], ['f-delivery', 'delivery_method']].forEach(function (f) {
      var v = $(f[0]).value;
      if (v) q.push(f[1] + '=' + encodeURIComponent(v));
    });
    return q.join('&');
  }

  function loadOrders() {
    return request('GET', '/api/admin/orders?' + filters()).then(function (data) {
      state.orders = data.orders || [];
      state.total = data.total || 0;
      state.pages = data.pages || 1;
      state.page = data.page || 1;
      renderOrders();
      renderKpis();
    }).catch(onError);
  }

  function renderOrders() {
    $('orders-count').textContent = state.total;
    $('orders-total').textContent = 'Найдено: ' + state.total;
    $('orders-table').innerHTML = state.orders.length ? state.orders.map(function (o) {
      return '<tr>' +
        '<td><button class="link-btn" data-open="' + o.id + '">#' + o.id + '</button></td>' +
        '<td>' + date(o.created_at) + '</td>' +
        '<td>' + esc(o.user && o.user.email || 'Пользователь удалён') + '</td>' +
        '<td>' + esc(o.delivery_method) + '</td>' +
        '<td>' + pill(o.payment_status) + (o.payment_method ? '<span class="sub-cell">' + esc(o.payment_method) + '</span>' : '') + '</td>' +
        '<td class="num"><b>' + money(o.total_amount) + '</b></td>' +
        '<td>' + statusSelect(o) + '</td>' +
        '<td><div class="row-actions"><button class="small-btn" data-open="' + o.id + '">Подробнее</button></div></td>' +
        '</tr>';
    }).join('') : '<tr><td colspan="8" class="empty-cell">Заказов по заданным условиям нет</td></tr>';
    renderPager();
  }

  function renderPager() {
    var html = '<span class="muted">Страница ' + state.page + ' из ' + state.pages + '</span><div class="pager__btns">';
    html += '<button data-page="' + (state.page - 1) + '"' + (state.page <= 1 ? ' disabled' : '') + ' aria-label="Назад">‹</button>';
    for (var i = 1; i <= state.pages; i++) {
      if (state.pages > 7 && i !== 1 && i !== state.pages && Math.abs(i - state.page) > 1) {
        if (i === 2 || i === state.pages - 1) html += '<button disabled>…</button>';
        continue;
      }
      html += '<button data-page="' + i + '" class="' + (i === state.page ? 'is-active' : '') + '">' + i + '</button>';
    }
    html += '<button data-page="' + (state.page + 1) + '"' + (state.page >= state.pages ? ' disabled' : '') + ' aria-label="Вперёд">›</button></div>';
    $('orders-pager').innerHTML = html;
  }

  function renderKpis() {
    var isNew = state.orders.filter(function (o) { return o.status === 'Новый'; }).length;
    var unpaid = state.orders.filter(function (o) { return o.payment_status === 'Ожидает оплаты' && o.status !== CANCELLED; }).length;
    $('kpi-orders').textContent = $('f-status').value || $('f-payment').value || $('f-delivery').value ? state.total + ' (по фильтру)' : state.total;
    $('kpi-new').textContent = isNew;
    $('kpi-unpaid').textContent = unpaid;
  }

  /* ---------- карточка заказа ---------- */
  function openOrder(id) {
    return request('GET', '/api/admin/orders/' + id).then(function (o) {
      state.openId = o.id;
      var idx = FLOW.indexOf(o.status);
      var steps = '<div class="steps' + (o.status === CANCELLED ? ' steps--cancel' : '') + '">' +
        FLOW.map(function (_, i) { return '<span class="' + (idx >= i ? 'is-done' : '') + '"></span>'; }).join('') + '</div>';
      var next = allowedNext(o.status);
      var main = next.filter(function (s) { return s !== CANCELLED; })[0];

      var items = (o.items || []).map(function (i) {
        return '<tr><td>' + esc(i.name) + '<span class="sub-cell">' + i.quantity + ' × ' + money(i.unit_price) + '</span></td><td>' + money(i.line_total) + '</td></tr>';
      }).join('') || '<tr><td class="muted">Позиций нет</td><td></td></tr>';

      $('drawer-title').textContent = 'Заказ №' + o.id;
      $('drawer-body').innerHTML =
        '<dl class="kv">' +
        '<dt>Статус</dt><dd>' + pill(o.status) + steps + '</dd>' +
        '<dt>Оплата</dt><dd>' + pill(o.payment_status) + (o.payment_method ? ' ' + esc(o.payment_method) : '') + '</dd>' +
        '<dt>Дата</dt><dd>' + date(o.created_at) + '</dd>' +
        '<dt>Клиент</dt><dd>' + esc(o.user && o.user.email || 'Пользователь удалён') + '</dd>' +
        '<dt>Получение</dt><dd>' + esc(o.delivery_method) + '</dd>' +
        (o.delivery_address ? '<dt>Адрес</dt><dd>' + esc(o.delivery_address) + '</dd>' : '') +
        (o.pickup_code ? '<dt>Код выдачи</dt><dd><b>' + esc(o.pickup_code) + '</b></dd>' : '') +
        '</dl>' +
        '<div class="sec-title">Состав заказа</div><table class="items">' + items + '</table>' +
        (Number(o.discount_amount) > 0 ? '<div class="total-row"><span class="muted">Скидка (промокод)</span><span>−' + money(o.discount_amount) + '</span></div>' : '') +
        '<div class="total-row"><span>Итого</span><span>' + money(o.total_amount) + '</span></div>' +
        (o.payment_status === 'Оплата при получении' && o.status !== CANCELLED
          ? '<div class="drawer-actions"><button class="btn" data-cash="' + o.id + '">Наличные получены</button></div>'
          : '') +
        (next.length
          ? '<div class="drawer-actions">' +
            (main ? '<button class="btn" data-set="' + esc(main) + '" data-id="' + o.id + '">→ ' + esc(main) + '</button>' : '') +
            '<button class="btn btn--danger" data-set="' + CANCELLED + '" data-id="' + o.id + '">Отменить заказ</button></div>'
          : '<p class="footnote">Заказ завершён, статус менять нельзя.</p>');
      $('drawer').classList.remove('hidden');
      $('drawer-bg').classList.remove('hidden');
    }).catch(onError);
  }
  function closeDrawer() {
    state.openId = null;
    $('drawer').classList.add('hidden');
    $('drawer-bg').classList.add('hidden');
  }

  /* ---------- жалобы ---------- */
  function loadComplaints() {
    return request('GET', '/api/admin/complaints?limit=100').then(function (data) {
      state.complaints = data.complaints || [];
      state.complaintsTotal = data.total || state.complaints.length;
      renderComplaints();
    }).catch(onError);
  }

  function renderComplaints() {
    var perProduct = {};
    state.complaints.forEach(function (c) { var k = c.product && c.product.id; perProduct[k] = (perProduct[k] || 0) + 1; });

    $('complaints-count').textContent = state.complaintsTotal;
    $('kpi-complaints').textContent = state.complaintsTotal;
    $('complaints-total').textContent = 'Необработанных: ' + state.complaintsTotal;

    $('complaints-table').innerHTML = state.complaints.length ? state.complaints.map(function (c) {
      var p = c.product || {};
      var diff = '—';
      if (p.market_price != null && Number(p.market_price) > 0) {
        var pct = (Number(p.price) - Number(p.market_price)) / Number(p.market_price) * 100;
        diff = '<span class="' + (pct > 0 ? 'diff-up' : 'diff-ok') + '">' + (pct > 0 ? '+' : '') + pct.toFixed(1) + '%</span>';
      }
      var cnt = perProduct[p.id] || 1;
      return '<tr>' +
        '<td>#' + c.id + '</td>' +
        '<td class="product-cell">' + esc(p.name) + '<span class="sub-cell">ID товара: ' + esc(p.id) + '</span></td>' +
        '<td class="num">' + (p.price != null ? money(p.price) : '—') + '</td>' +
        '<td class="num">' + (p.market_price != null ? money(p.market_price) : 'Не указана') + '</td>' +
        '<td>' + diff + '</td>' +
        '<td>' + cnt + '</td>' +
        '<td>' + esc(c.user && c.user.email || 'Пользователь удалён') + '</td>' +
        '<td>' + date(c.created_at) + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="small-btn small-btn--danger" data-reject="' + c.id + '">Отклонить</button>' +
          (cnt > 1 ? '<button class="small-btn small-btn--danger" data-reject-product="' + esc(p.id) + '">Все по товару</button>' : '') +
        '</div></td></tr>';
    }).join('') : '<tr><td colspan="9" class="empty-cell">Необработанных жалоб нет</td></tr>';
  }

  /* ---------- вкладки и события ---------- */
  function setTab(name) {
    ['orders', 'complaints'].forEach(function (t) {
      var on = t === name;
      $(t + '-tab').classList.toggle('is-active', on);
      $(t + '-tab').setAttribute('aria-selected', on);
      $(t + '-tab').tabIndex = on ? 0 : -1;
      $('panel-' + t).classList.toggle('is-active', on);
    });
  }
  function reloadAll() { return Promise.all([loadOrders(), loadComplaints()]); }

  function bind() {
    document.querySelectorAll('.tab').forEach(function (b) { b.onclick = function () { setTab(b.dataset.tab); }; });
    $('reload-btn').onclick = function () { reloadAll().then(function () { showMessage('Данные обновлены.'); }); };

    ['f-status', 'f-payment', 'f-delivery'].forEach(function (id) {
      $(id).onchange = function () { state.page = 1; loadOrders(); };
    });
    $('find-form').onsubmit = function (e) {
      e.preventDefault();
      var v = parseInt($('find-id').value, 10);
      if (v > 0) openOrder(v);
    };

    $('orders-pager').onclick = function (e) {
      var b = e.target.closest('[data-page]');
      if (!b || b.disabled) return;
      state.page = Number(b.dataset.page);
      loadOrders();
    };

    document.addEventListener('click', function (e) {
      var open = e.target.closest('[data-open]');
      if (open) return openOrder(Number(open.dataset.open));
      var cash = e.target.closest('[data-cash]');
      if (cash) {
        cash.disabled = true;
        var cashId = Number(cash.dataset.cash);
        return request('POST', '/api/orders/' + cashId + '/confirm-cash')
          .then(function () {
            showMessage('Заказ №' + cashId + ': оплата получена.');
            return Promise.all([loadOrders(), openOrder(cashId)]);
          }).catch(onError);
      }
      var set = e.target.closest('[data-set]');
      if (set) return changeStatus(Number(set.dataset.id), set.dataset.set);
      var rej = e.target.closest('[data-reject]');
      if (rej) {
        return request('DELETE', '/api/admin/complaints/' + rej.dataset.reject)
          .then(function () { showMessage('Жалоба отклонена.'); return loadComplaints(); }).catch(onError);
      }
      var rejP = e.target.closest('[data-reject-product]');
      if (rejP) {
        if (!confirm('Отклонить все жалобы на этот товар?')) return;
        return request('DELETE', '/api/admin/complaints/product/' + rejP.dataset.rejectProduct)
          .then(function (r) { showMessage('Отклонено жалоб: ' + (r.removed || 0) + '.'); return loadComplaints(); }).catch(onError);
      }
    });

    // смена статуса из выпадающего списка в строке
    $('orders-table').addEventListener('change', function (e) {
      var s = e.target.closest('.status-select');
      if (!s || !s.value) return;
      changeStatus(Number(s.dataset.order), s.value);
    });

    $('drawer-close').onclick = closeDrawer;
    $('drawer-bg').onclick = closeDrawer;
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });
  }

  /* ---------- старт ---------- */
  function init() {
    if (!token || !user || user.role !== 'admin') {
      return denyAccess('Доступ закрыт. Войдите под учётной записью администратора.');
    }
    bind();
    reloadAll();
  }
  document.addEventListener('DOMContentLoaded', init);
})();