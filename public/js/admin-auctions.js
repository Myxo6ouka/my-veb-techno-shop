(function () {
  'use strict';
  var TOKEN_KEY = 'techno_token';
  var USER_KEY = 'techno_user';
  var token = localStorage.getItem(TOKEN_KEY);
  var user = null;
  try { user = JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (_) {}
  var $ = function (id) { return document.getElementById(id); };
  var state = { auctions: [], products: [], editingId: null };

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]); }); }
  function money(v) { return Number(v || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Br'; }
  function date(v) { if (!v) return '—'; var d = new Date(v); return isNaN(d) ? '—' : d.toLocaleString('ru-RU'); }
  function showMessage(message, error) { var box = $('page-message'); box.textContent = message; box.classList.remove('hidden'); box.classList.toggle('notice--error', !!error); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  function request(method, url, body) {
    var headers = { 'Authorization': 'Bearer ' + token };
    if (body) headers['Content-Type'] = 'application/json';
    return fetch(url, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.text().then(function (txt) { var data = {}; try { data = txt ? JSON.parse(txt) : {}; } catch (_) { data = {}; } if (!r.ok) throw new Error(data.message || ('Ошибка ' + r.status)); return data; }); });
  }
  function checkAccess() {
    if (!token || !user || user.role !== 'admin') {
      $('access-error').textContent = 'Доступ закрыт. Войдите под учётной записью администратора.';
      $('access-error').classList.remove('hidden');
      document.querySelectorAll('#panel-auctions,#reload-btn').forEach(function (el) { el.classList.add('hidden'); });
      return false;
    }
    return true;
  }
  function loadProducts() {
    return request('GET', '/api/admin/products?limit=100').then(function (data) {
      state.products = data.products || [];
      $('product-select').innerHTML = '<option value="">Выберите товар</option>' + state.products.map(function (p) {
        return '<option value="' + p.id + '" data-price="' + esc(p.price) + '">' + esc(p.name) + ' — ' + money(p.price) + (p.used ? ' (б/у)' : '') + '</option>';
      }).join('');
    });
  }
  function loadAuctions() {
    var status = $('auction-filter').value;
    return request('GET', '/api/auctions?status=' + encodeURIComponent(status)).then(function (rows) {
      state.auctions = Array.isArray(rows) ? rows : [];
      renderAuctions();
    });
  }
  function renderAuctions() {
    $('auction-total').textContent = 'Найдено: ' + state.auctions.length;
    var rows = state.auctions;
    $('auction-table').innerHTML = rows.length ? rows.map(function (a) {
      var statusClass = a.status === 'Активен' ? 'active' : (a.status === 'Продан' ? 'sold' : 'cancelled');
      var actions = a.status === 'Активен'
        ? '<div class="row-actions"><button class="small-btn" data-edit-auction="' + a.id + '">Изменить</button><button class="small-btn small-btn--danger" data-cancel-auction="' + a.id + '">Отменить</button></div>'
        : '<span class="muted">Нет действий</span>';
      return '<tr><td>#' + a.id + '</td><td class="product-cell">' + esc(a.product && a.product.name || ('Товар #' + (a.product && a.product.id || ''))) + '<span class="sub-cell">ID товара: ' + (a.product && a.product.id || '—') + '</span></td><td>' + money(a.start_price) + '</td><td class="price-strong">' + money(a.current_price) + '</td><td>' + money(a.min_price) + '</td><td>' + money(a.price_step) + ' / ' + esc(a.interval_minutes) + ' мин.</td><td><span class="status status--' + statusClass + '">' + esc(a.status) + '</span></td><td>' + actions + '</td></tr>';
    }).join('') : '<tr><td colspan="8" class="empty-cell">Аукционы не найдены.</td></tr>';
  }
  function refresh() {
    return Promise.all([loadProducts(), loadAuctions()]).catch(function (err) { showMessage(err.message, true); });
  }
  $('product-select').addEventListener('change', function () {
    var option = this.options[this.selectedIndex];
    $('start-price').placeholder = option && option.dataset.price ? 'По умолчанию: ' + option.dataset.price + ' Br' : 'Цена товара, если пусто';
  });
  $('create-auction-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.currentTarget;
    var body = { product_id: Number(f.product_id.value), min_price: f.min_price.value, price_step: f.price_step.value, interval_minutes: Number(f.interval_minutes.value) };
    if (f.start_price.value.trim()) body.start_price = f.start_price.value;
    request('POST', '/api/auctions', body).then(function () { f.reset(); f.interval_minutes.value = 10; showMessage('Аукцион успешно создан.'); return refresh(); }).catch(function (err) { showMessage(err.message, true); });
  });
  $('auction-table').addEventListener('click', function (e) {
    var edit = e.target.closest('[data-edit-auction]');
    var cancel = e.target.closest('[data-cancel-auction]');
    if (edit) {
      var a = state.auctions.find(function (item) { return item.id === Number(edit.dataset.editAuction); });
      if (!a) return;
      state.editingId = a.id;
      $('edit-auction-id').textContent = a.id;
      $('edit-product-name').textContent = a.product && a.product.name || '';
      var form = $('edit-auction-form');
      form.min_price.value = a.min_price;
      form.price_step.value = a.price_step;
      form.interval_minutes.value = a.interval_minutes;
      $('edit-dialog').showModal();
    }
    if (cancel && window.confirm('Отменить аукцион №' + cancel.dataset.cancelAuction + '?')) {
      request('POST', '/api/auctions/' + cancel.dataset.cancelAuction + '/cancel', {}).then(function () { showMessage('Аукцион отменён.'); return refresh(); }).catch(function (err) { showMessage(err.message, true); });
    }
  });
  $('edit-auction-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.currentTarget;
    var body = { min_price: f.min_price.value, price_step: f.price_step.value, interval_minutes: Number(f.interval_minutes.value) };
    request('PATCH', '/api/auctions/' + state.editingId, body).then(function () { $('edit-dialog').close(); showMessage('Параметры аукциона обновлены.'); return refresh(); }).catch(function (err) { showMessage(err.message, true); });
  });
  function closeDialog() { $('edit-dialog').close(); }
  $('close-dialog').addEventListener('click', closeDialog);
  $('cancel-edit').addEventListener('click', closeDialog);
  $('auction-filter').addEventListener('change', function () { loadAuctions().catch(function (err) { showMessage(err.message, true); }); });
  $('reload-btn').addEventListener('click', refresh);
  if (checkAccess()) refresh();
}());
