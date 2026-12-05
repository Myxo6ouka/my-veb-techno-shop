/* Окна «Категории» (из GET /api/categories) и «О магазине».
   Открываются по любой ссылке, которая оканчивается на #categories или #about. */
(function () {
  'use strict';

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function createModal(title) {
    var dialog = el('dialog', 'info-modal');
    var head = el('div', 'info-modal__head');
    var close = el('button', 'info-modal__close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Закрыть');
    close.addEventListener('click', function () { dialog.close(); });
    head.appendChild(el('h2', '', title));
    head.appendChild(close);
    var body = el('div');
    dialog.appendChild(head);
    dialog.appendChild(body);
    dialog.setAttribute('aria-label', title);
    // клик по затемнению закрывает окно
    dialog.addEventListener('click', function (e) {
      var r = dialog.getBoundingClientRect();
      if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dialog.close();
    });
    document.body.appendChild(dialog);
    return { dialog: dialog, body: body };
  }

  function tile(tag, title, text) {
    var node = el(tag, 'info-modal__tile');
    node.appendChild(el('strong', '', title));
    node.appendChild(el('span', '', text));
    return node;
  }

  var categories;
  function openCategories() {
    if (!categories) categories = createModal('Категории');
    var body = categories.body;
    body.textContent = 'Загружаем категории…';
    categories.dialog.showModal();
    fetch('/api/categories').then(function (res) {
      if (!res.ok) throw new Error();
      return res.json();
    }).then(function (list) {
      body.textContent = list.length ? '' : 'Категорий пока нет.';
      var grid = el('div', 'info-modal__grid');
      list.forEach(function (c) {
        var link = tile('a', c.name, 'Товаров: ' + (c.products_count || 0));
        link.href = 'catalog.html?category=' + encodeURIComponent(c.id);
        grid.appendChild(link);
      });
      body.appendChild(grid);
    }).catch(function () {
      body.textContent = 'Не удалось загрузить категории. Проверьте, что сервер запущен.';
    });
  }

  var about;
  function openAbout() {
    if (!about) {
      about = createModal('О магазине');
      about.body.appendChild(el('p', '', 'TechnoShop — учебный проект: магазин новой и б/у техники.'));
      var grid = el('div', 'info-modal__grid');
      [['Оценка состояния', 'Для б/у техники считаем остаточный ресурс.'],
       ['Аукцион цены', 'Цена падает по шагам — успейте купить выгодно.'],
       ['Доставка и оплата', 'Самовывоз или курьер, оплата картой или наличными.'],
       ['Контакты', 'admintechnoshop@gmail.com, Пн–Пт, 9:00–18:00']
      ].forEach(function (item) { grid.appendChild(tile('div', item[0], item[1])); });
      about.body.appendChild(grid);
    }
    about.dialog.showModal();
  }

  document.addEventListener('click', function (e) {
    var link = e.target.closest && e.target.closest('a[href$="#categories"], a[href$="#about"]');
    if (!link) return;
    e.preventDefault();
    var nav = document.getElementById('main-nav');
    if (nav) nav.classList.remove('is-open'); // закрываем мобильное меню
    if (/#about$/.test(link.getAttribute('href'))) openAbout();
    else openCategories();
  });
}());
