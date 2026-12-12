/* Панель администратора: CRUD товаров.
 * API (routes/admin-shop.js, нужна роль admin):
 *   GET    /api/admin/products?search=&category_id=&manufacturer_id=&used=&page=&limit=  -> {products,total,pages,page}
 *   POST   /api/admin/products            -> 201 товар
 *   PATCH  /api/admin/products/:id        -> товар (только изменённые поля)
 *   DELETE /api/admin/products/:id        -> 409, если товар уже в заказах
 * Справочники (публичные): GET /api/categories, GET /api/manufacturers
 */
(function () {
  'use strict';

  var TOKEN_KEY = 'techno_token';
  var USER_KEY = 'techno_user';
  var PAGE_SIZE = 10;
  var PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="52" height="52"><rect width="52" height="52" fill="#e2e8f0"/>' +
    '<text x="26" y="32" font-size="18" text-anchor="middle" fill="#94a3b8">?</text></svg>');

  var token = null;
  var user = null;
  try { token = localStorage.getItem(TOKEN_KEY); user = JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (_) { /* ignore */ }

  var $ = function (id) { return document.getElementById(id); };
  var state = { page: 1, pages: 1, total: 0, products: [], categories: [], manufacturers: [], editing: null, deleting: null };

  /* ---------- утилиты ---------- */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) { return Number(v || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Br'; }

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
    var headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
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
  function denyAccess(text) {
    $('access-error').textContent = text;
    $('access-error').classList.remove('hidden');
    $('content').classList.add('hidden');
    $('add-btn').classList.add('hidden');
  }
  function onError(err) {
    if (err.status === 401 || err.status === 403) return denyAccess('Доступ закрыт: нужна роль администратора. Войдите заново.');
    showMessage(err.message, true);
  }

  /* ---------- справочники ---------- */
  function optionsHtml(list, first) {
    return '<option value="">' + first + '</option>' + list.map(function (i) {
      return '<option value="' + i.id + '">' + esc(i.name) + '</option>';
    }).join('');
  }
  function loadRefs() {
    return Promise.all([request('GET', '/api/categories'), request('GET', '/api/manufacturers')]).then(function (r) {
      state.categories = r[0] || [];
      state.manufacturers = r[1] || [];
      var category = $('f-category').value;
      var manufacturer = $('f-manufacturer').value;
      $('f-category').innerHTML = optionsHtml(state.categories, 'Все категории');
      $('f-manufacturer').innerHTML = optionsHtml(state.manufacturers, 'Все производители');
      $('f-category').value = category;
      $('f-manufacturer').value = manufacturer;
      var f = $('product-form');
      f.category_id.innerHTML = optionsHtml(state.categories, 'Выберите…');
      f.manufacturer_id.innerHTML = optionsHtml(state.manufacturers, 'Выберите…');
    });
  }
  function nameById(list, id) {
    var x = list.filter(function (i) { return i.id === id; })[0];
    return x ? x.name : '—';
  }

  /* ---------- список ---------- */
  function query() {
    var q = ['page=' + state.page, 'limit=' + PAGE_SIZE];
    var s = $('f-search').value.trim();
    if (s) q.push('search=' + encodeURIComponent(s));
    if ($('f-category').value) q.push('category_id=' + $('f-category').value);
    if ($('f-manufacturer').value) q.push('manufacturer_id=' + $('f-manufacturer').value);
    if ($('f-used').value) q.push('used=' + $('f-used').value);
    return q.join('&');
  }
  function loadProducts() {
    return request('GET', '/api/admin/products?' + query()).then(function (d) {
      state.products = d.products || [];
      state.total = d.total || 0;
      state.pages = d.pages || 1;
      state.page = d.page || 1;
      // страница могла опустеть после удаления
      if (!state.products.length && state.page > 1) { state.page -= 1; return loadProducts(); }
      renderTable();
    }).catch(onError);
  }

  function renderTable() {
    $('total').textContent = 'Найдено: ' + state.total;
    $('products-count').textContent = state.total;
    $('table').innerHTML = state.products.length ? state.products.map(function (p) {
      var qty = p.quantity > 0 ? p.quantity : '<span class="low">0</span>';
      return '<tr>' +
        '<td><img class="thumb" src="' + esc(p.image || PLACEHOLDER) + '" alt="" loading="lazy" data-fallback></td>' +
        '<td class="product-cell"><span class="prod-name">' + esc(p.name) + '</span>' +
          '<span class="sub-cell">ID ' + p.id + (p.used ? ' · <span class="tag tag--gray">б/у</span>' : '') + (p.year_of_issue ? ' · ' + p.year_of_issue : '') + '</span></td>' +
        '<td>' + esc(nameById(state.categories, p.category_id)) + '<span class="sub-cell">' + esc(nameById(state.manufacturers, p.manufacturer_id)) + '</span></td>' +
        '<td class="num"><b>' + money(p.price) + '</b>' + (p.market_price != null ? '<span class="sub-cell">рыночная ' + money(p.market_price) + '</span>' : '') + '</td>' +
        '<td>' + qty + '</td>' +
        '<td><span class="pill ' + (p.status === 'В наличии' ? 'pill--ok' : 'pill--work') + '">' + esc(p.status || '—') + '</span></td>' +
        '<td><div class="row-actions">' +
          '<button class="small-btn" data-edit="' + p.id + '">Изменить</button>' +
          '<button class="small-btn small-btn--danger" data-delete="' + p.id + '">Удалить</button>' +
        '</div></td></tr>';
    }).join('') : '<tr><td colspan="7" class="empty-cell">Товаров по заданным условиям нет</td></tr>';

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
    $('pager').innerHTML = html;
  }

  /* ---------- форма ---------- */
  var FIELDS = ['name', 'category_id', 'manufacturer_id', 'price', 'market_price', 'quantity', 'year_of_issue', 'status', 'state', 'image', 'description'];

  function setErr(name, text) {
    var el = document.querySelector('[data-err="' + name + '"]');
    if (el) el.textContent = text || '';
    var input = $('product-form')[name];
    if (input && input.classList) input.classList.toggle('is-invalid', !!text);
  }
  function clearErrors() {
    FIELDS.forEach(function (n) { setErr(n, ''); });
    $('form-error').classList.add('hidden');
  }
  function updatePreview() {
    var url = $('product-form').image.value.trim();
    var img = $('img-preview');
    if (!url) return img.classList.add('hidden');
    img.src = url;
    img.classList.remove('hidden');
  }

  function openForm(product) {
    state.editing = product || null;
    var f = $('product-form');
    f.reset();
    clearErrors();
    $('upload-status').textContent = '';
    $('form-eyebrow').textContent = product ? 'Товар №' + product.id : 'Новый товар';
    $('form-title').textContent = product ? 'Редактировать товар' : 'Добавить товар';
    $('form-submit').textContent = product ? 'Сохранить изменения' : 'Добавить товар';
    if (product) {
      FIELDS.forEach(function (n) { if (f[n]) f[n].value = product[n] == null ? '' : product[n]; });
      f.used.checked = !!product.used;
    } else {
      f.quantity.value = 0;
      f.status.value = 'В наличии';
    }
    updatePreview();
    $('product-dialog').showModal();
    f.name.focus();
  }
  function closeForm() { $('product-dialog').close(); }

  // Парсинг денег: до двух знаков, > 0 (как parseMoney на сервере). Возвращает строку или null.
  function parseMoney(v) {
    var s = String(v).trim().replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
    var n = Number(s);
    return n > 0 && n <= 99999999.99 ? n : null;
  }

  // Проверка формы. Возвращает {values, ok}; values содержит только корректные значения (null = очистить)
  function readForm() {
    var f = $('product-form');
    var ok = true;
    var v = {};
    function bad(n, msg) { setErr(n, msg); ok = false; }
    clearErrors();

    var name = f.name.value.trim();
    if (name.length < 2 || name.length > 255) bad('name', 'Название: от 2 до 255 символов'); else v.name = name;

    ['category_id', 'manufacturer_id'].forEach(function (n) {
      if (!f[n].value) bad(n, 'Выберите значение'); else v[n] = Number(f[n].value);
    });

    var price = parseMoney(f.price.value);
    if (price === null) bad('price', 'Положительная сумма, не больше двух знаков после точки'); else v.price = price;

    var mp = f.market_price.value.trim();
    if (mp === '') v.market_price = null;
    else if (parseMoney(mp) === null) bad('market_price', 'Положительная сумма или пустое поле'); else v.market_price = parseMoney(mp);

    var qraw = f.quantity.value.trim();
    var q = Number(qraw);
    if (qraw === '' || !Number.isInteger(q) || q < 0 || q > 100000) bad('quantity', 'Целое число от 0 до 100000'); else v.quantity = q;

    var y = f.year_of_issue.value.trim();
    if (y === '') v.year_of_issue = null;
    else {
      var yn = Number(y);
      if (!Number.isInteger(yn) || yn < 1970 || yn > new Date().getFullYear() + 1) bad('year_of_issue', 'Год от 1970 до ' + (new Date().getFullYear() + 1));
      else v.year_of_issue = yn;
    }

    [['status', 50], ['state', 100], ['image', 255]].forEach(function (p) {
      var s = f[p[0]].value.trim();
      if (s.length > p[1]) bad(p[0], 'Не длиннее ' + p[1] + ' символов'); else v[p[0]] = s === '' ? null : s;
    });
    if (v.status === null) v.status = 'В наличии';

    var d = f.description.value.trim();
    if (d.length > 5000) bad('description', 'Не длиннее 5000 символов'); else v.description = d === '' ? null : d;

    v.used = f.used.checked;
    return { ok: ok, values: v };
  }

  // Что изменилось относительно исходного товара (для PATCH)
  function diff(orig, v) {
    var out = {};
    Object.keys(v).forEach(function (k) {
      var a = orig[k] == null ? null : orig[k];
      var b = v[k] == null ? null : v[k];
      if (['price', 'market_price'].indexOf(k) !== -1 && a !== null && b !== null) { a = Number(a); b = Number(b); }
      if (a !== b) out[k] = v[k];
    });
    return out;
  }

  function submitForm(e) {
    e.preventDefault();
    var r = readForm();
    if (!r.ok) {
      var first = document.querySelector('#product-form .is-invalid');
      if (first) first.focus();
      return;
    }
    var btn = $('form-submit');
    var editing = state.editing;
    var body = r.values;
    if (editing) {
      body = diff(editing, r.values);
      if (!Object.keys(body).length) {
        $('form-error').textContent = 'Нет изменений: поменяйте хотя бы одно поле.';
        $('form-error').classList.remove('hidden');
        return;
      }
    }
    btn.disabled = true;
    var p = editing
      ? request('PATCH', '/api/admin/products/' + editing.id, body)
      : request('POST', '/api/admin/products', body);
    p.then(function (saved) {
      closeForm();
      showMessage(editing ? 'Товар «' + saved.name + '» сохранён.' : 'Товар «' + saved.name + '» добавлен (ID ' + saved.id + ').');
      if (!editing) { state.page = 1; }
      return loadProducts();
    }).catch(function (err) {
      if (err.status === 401 || err.status === 403) { closeForm(); return onError(err); }
      $('form-error').textContent = err.message;   // например, 409: цену ведёт активный аукцион
      $('form-error').classList.remove('hidden');
    }).then(function () { btn.disabled = false; });
  }

  /* ---------- удаление ---------- */
  function openDelete(p) {
    state.deleting = p;
    $('del-text').innerHTML = 'Товар <b>' + esc(p.name) + '</b> (ID ' + p.id + ') будет удалён без возможности восстановления.';
    $('del-error').classList.add('hidden');
    $('del-archive').classList.add('hidden');
    $('del-confirm').disabled = false;
    $('del-confirm').classList.remove('hidden');
    $('del-text').classList.remove('hidden');
    $('del-text').nextElementSibling.classList.remove('hidden');
    $('del-archive').classList.add('btn--outline');
    $('delete-dialog').showModal();
  }
  function doDelete() {
    var p = state.deleting;
    $('del-confirm').disabled = true;
    request('DELETE', '/api/admin/products/' + p.id).then(function () {
      $('delete-dialog').close();
      showMessage('Товар «' + p.name + '» удалён.');
      return loadProducts();
    }).catch(function (err) {
      if (err.status === 401 || err.status === 403) { $('delete-dialog').close(); return onError(err); }
      $('del-error').textContent = err.message;
      $('del-error').classList.remove('hidden');
      // 409: товар есть в заказах -> удалить нельзя, оставляем только «Снять с продажи»
      if (err.status === 409) {
        $('del-confirm').classList.add('hidden');
        $('del-text').classList.add('hidden');
        $('del-text').nextElementSibling.classList.add('hidden');
        $('del-archive').classList.remove('hidden', 'btn--outline');
      }
      $('del-confirm').disabled = false;
    });
  }
  function archive() {
    var p = state.deleting;
    request('PATCH', '/api/admin/products/' + p.id, { quantity: 0, status: 'Снят с продажи' }).then(function () {
      $('delete-dialog').close();
      showMessage('Товар «' + p.name + '» снят с продажи (остаток 0).');
      return loadProducts();
    }).catch(function (err) {
      $('del-error').textContent = err.message;
      $('del-error').classList.remove('hidden');
    });
  }

  /* ---------- события ---------- */
  function byId(id) { return state.products.filter(function (p) { return p.id === Number(id); })[0]; }

  function bind() {
    document.addEventListener('refs:changed', function () { loadRefs().then(loadProducts).catch(onError); });
    $('add-btn').onclick = function () { openForm(null); };
    $('product-form').addEventListener('submit', submitForm);
    $('form-close').onclick = closeForm;
    $('form-cancel').onclick = closeForm;
    $('product-form').image.addEventListener('input', updatePreview);
    $('image-file').addEventListener('change', function () {
      var file = this.files[0];
      if (!file) return;
      $('form-submit').disabled = true;
      $('upload-status').textContent = 'Загружаем…';
      window.TechnoUpload(file).then(function (url) {
        $('product-form').image.value = url;
        setErr('image', '');
        updatePreview();
        $('upload-status').textContent = 'Файл загружен. Нажмите «Сохранить».';
      }).catch(function (err) { $('upload-status').textContent = err.message; })
        .then(function () { $('form-submit').disabled = false; });
    });
    $('img-preview').addEventListener('error', function () { this.classList.add('hidden'); });
    $('product-form').addEventListener('input', function (e) {
      if (e.target.classList && e.target.classList.contains('is-invalid')) setErr(e.target.name, '');
    });

    $('del-close').onclick = $('del-cancel').onclick = function () { $('delete-dialog').close(); };
    $('del-confirm').onclick = doDelete;
    $('del-archive').onclick = archive;

    $('table').addEventListener('click', function (e) {
      var ed = e.target.closest('[data-edit]');
      if (ed) { var p = byId(ed.dataset.edit); if (p) openForm(p); return; }
      var del = e.target.closest('[data-delete]');
      if (del) { var d = byId(del.dataset.delete); if (d) openDelete(d); }
    });
    // картинка не загрузилась -> заглушка
    $('table').addEventListener('error', function (e) {
      if (e.target.matches && e.target.matches('img[data-fallback]') && e.target.src !== PLACEHOLDER) e.target.src = PLACEHOLDER;
    }, true);

    $('pager').addEventListener('click', function (e) {
      var b = e.target.closest('[data-page]');
      if (!b || b.disabled) return;
      state.page = Number(b.dataset.page);
      loadProducts();
    });

    var t;
    $('f-search').addEventListener('input', function () {
      clearTimeout(t);
      t = setTimeout(function () { state.page = 1; loadProducts(); }, 300);
    });
    ['f-category', 'f-manufacturer', 'f-used'].forEach(function (id) {
      $(id).addEventListener('change', function () { state.page = 1; loadProducts(); });
    });
  }

  function init() {
    if (!token || !user || user.role !== 'admin') {
      return denyAccess('Доступ закрыт. Войдите под учётной записью администратора.');
    }
    bind();
    loadRefs().then(loadProducts).catch(onError);
  }
  document.addEventListener('DOMContentLoaded', init);
})();