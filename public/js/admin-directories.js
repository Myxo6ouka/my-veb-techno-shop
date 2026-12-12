/* Управление магазином: вкладки и разделы «Категории», «Производители», «Промокоды».
 * API (routes/admin-catalog.js): GET/POST /api/admin/<раздел>, PUT/DELETE /api/admin/<раздел>/:id */
(function () {
  'use strict';

  var token = null;
  var user = null;
  try { token = localStorage.getItem('techno_token'); user = JSON.parse(localStorage.getItem('techno_user') || 'null'); } catch (_) { /* ignore */ }

  var $ = function (id) { return document.getElementById(id); };
  var rows = {};
  var current = null; // { section, id }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // дата из базы -> «ГГГГ-ММ-ДД» по местному времени (для поля type="date")
  function dateValue(value) {
    var d = new Date(value);
    if (isNaN(d)) return '';
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  var SECTIONS = {
    'categories': {
      one: 'категорию',
      fields: [
        { name: 'name', label: 'Название *' },
        { name: 'description', label: 'Описание', area: true },
        { name: 'image', label: 'Ссылка на картинку', upload: true }
      ],
      cells: function (r) {
        return [r.image ? '<img class="thumb" src="' + esc(r.image) + '" alt="">' : '—', esc(r.name), esc(r.description || '—')];
      }
    },
    'manufacturers': {
      one: 'производителя',
      fields: [{ name: 'name', label: 'Название *' }],
      cells: function (r) { return [esc(r.name)]; }
    },
    'promo-codes': {
      one: 'промокод',
      fields: [
        { name: 'code', label: 'Код *' },
        { name: 'discount_percent', label: 'Скидка, % (1–99) *', type: 'number' },
        { name: 'expiration_date', label: 'Действует по *', type: 'date' },
        { name: 'usage_limit', label: 'Сколько раз можно использовать *', type: 'number' }
      ],
      cells: function (r) {
        var expired = new Date(r.expiration_date) <= new Date();
        return [esc(r.code), r.discount_percent + '%',
          esc(new Date(r.expiration_date).toLocaleDateString('ru-RU')) + (expired ? ' <span class="tag tag--gray">истёк</span>' : ''),
          r.usage_limit];
      }
    }
  };

  function request(method, url, body) {
    var headers = { Authorization: 'Bearer ' + token };
    if (body) headers['Content-Type'] = 'application/json';
    return fetch(url, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) {
          var e = new Error(data.message || 'Ошибка ' + r.status);
          e.status = r.status;
          throw e;
        }
        return data;
      });
    });
  }

  function denyAccess() {
    $('access-error').textContent = 'Доступ закрыт. Войдите под учётной записью администратора.';
    $('access-error').classList.remove('hidden');
    $('content').classList.add('hidden');
  }

  var timer;
  function showMessage(text, error) {
    var box = $('page-message');
    box.textContent = text;
    box.classList.remove('hidden');
    box.classList.toggle('notice--error', !!error);
    clearTimeout(timer);
    timer = setTimeout(function () { box.classList.add('hidden'); }, 5000);
  }

  function load(key) {
    return request('GET', '/api/admin/' + key).then(function (list) {
      rows[key] = list;
      $(key + '-count').textContent = list.length;
      var columns = SECTIONS[key].cells({ expiration_date: 0 }).length + 1;
      $('table-' + key).innerHTML = list.length ? list.map(function (r) {
        return '<tr><td>' + SECTIONS[key].cells(r).join('</td><td>') + '</td><td><div class="row-actions">' +
          '<button class="small-btn" type="button" data-edit="' + r.id + '">Изменить</button>' +
          '<button class="small-btn small-btn--danger" type="button" data-delete="' + r.id + '">Удалить</button>' +
          '</div></td></tr>';
      }).join('') : '<tr><td class="empty-cell" colspan="' + columns + '">Пока пусто</td></tr>';
    }).catch(function (err) {
      if (err.status === 401 || err.status === 403) return denyAccess();
      // вместо вечной «Загрузки…» показываем причину прямо в таблице
      var hint = err.status === 404 ? ' Перезапустите сервер (npm start) и обновите страницу.' : '';
      $('table-' + key).innerHTML = '<tr><td class="empty-cell" colspan="' + (SECTIONS[key].cells({ expiration_date: 0 }).length + 1) +
        '">Не удалось загрузить: ' + esc(err.message) + '.' + hint + '</td></tr>';
    });
  }

  // после изменения справочника обновляем списки в товарах
  function changed(key) {
    document.dispatchEvent(new CustomEvent('refs:changed'));
    return load(key);
  }

  /* ---------- вкладки ---------- */
  function setTab(name) {
    document.querySelectorAll('.tab').forEach(function (b) {
      var on = b.dataset.tab === name;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on);
      $('panel-' + b.dataset.tab).classList.toggle('is-active', on);
    });
  }
  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () {
      setTab(b.dataset.tab);
      history.replaceState(null, '', '#' + b.dataset.tab); // вкладка сохраняется после обновления страницы
    });
  });
  var saved = location.hash.slice(1);
  if (saved === 'products' || SECTIONS[saved]) setTab(saved);

  function formError(text) {
    $('dir-error').textContent = text || '';
    $('dir-error').classList.toggle('hidden', !text);
  }

  function openForm(key, row) {
    current = { section: key, id: row && row.id };
    formError('');
    $('dir-title').textContent = (row ? 'Изменить ' : 'Добавить ') + SECTIONS[key].one;
    $('dir-fields').innerHTML = SECTIONS[key].fields.map(function (f) {
      var value = row ? (f.type === 'date' ? dateValue(row[f.name]) : row[f.name]) : '';
      var input = f.area
        ? '<textarea class="control" name="' + f.name + '" rows="3">' + esc(value) + '</textarea>'
        : '<input class="control" name="' + f.name + '" type="' + (f.type || 'text') + '" value="' + esc(value) + '">';
      var html = '<label class="field pf-wide">' + f.label + input + '</label>';
      if (f.upload) {
        html += '<label class="field pf-wide">Или загрузите файл' +
          '<input class="control" type="file" data-upload="' + f.name + '" accept="image/jpeg,image/png,image/webp"></label>';
      }
      return html;
    }).join('');
    $('dir-dialog').showModal();
  }

  $('dir-fields').addEventListener('change', function (e) {
    var target = e.target.getAttribute('data-upload');
    if (!target || !e.target.files[0]) return;
    $('dir-submit').disabled = true;
    formError('');
    window.TechnoUpload(e.target.files[0]).then(function (url) {
      $('dir-form').elements[target].value = url;
    }).catch(function (err) { formError(err.message); })
      .then(function () { $('dir-submit').disabled = false; });
  });

  $('dir-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var key = current.section;
    var body = {};
    SECTIONS[key].fields.forEach(function (f) { body[f.name] = $('dir-form').elements[f.name].value; });
    $('dir-submit').disabled = true;
    request(current.id ? 'PUT' : 'POST', '/api/admin/' + key + (current.id ? '/' + current.id : ''), body).then(function () {
      $('dir-dialog').close();
      showMessage('Сохранено.');
      return changed(key);
    }).catch(function (err) { formError(err.message); })
      .then(function () { $('dir-submit').disabled = false; });
  });

  document.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { $('dir-dialog').close(); });
  });

  $('content').addEventListener('click', function (e) {
    var add = e.target.closest('[data-add]');
    if (add) return openForm(add.getAttribute('data-add'));
    var btn = e.target.closest('[data-edit], [data-delete]');
    var section = btn && btn.closest('[data-section]');
    if (!section) return; // кнопки товаров обрабатывает admin-products.js
    var key = section.getAttribute('data-section');
    var id = Number(btn.getAttribute('data-edit') || btn.getAttribute('data-delete'));
    var row = rows[key].filter(function (r) { return r.id === id; })[0];
    if (btn.hasAttribute('data-edit')) return openForm(key, row);
    if (!window.confirm('Удалить «' + (row.name || row.code) + '»?')) return;
    request('DELETE', '/api/admin/' + key + '/' + id).then(function () {
      showMessage('Удалено.');
      return changed(key);
    }).catch(function (err) { showMessage(err.message, true); });
  });

  if (!token || !user || user.role !== 'admin') return denyAccess();
  Object.keys(SECTIONS).forEach(load);
})();
