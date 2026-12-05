/* Меню на телефоне и список категорий (GET /api/categories) */
(function () {
  'use strict';

  document.getElementById('burger').addEventListener('click', function () {
    var open = document.getElementById('main-nav').classList.toggle('is-open');
    this.setAttribute('aria-expanded', String(open));
  });

  var grid = document.getElementById('category-cards');
  if (!grid) return;
  var status = document.getElementById('categories-status');

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  fetch('/api/categories').then(function (res) {
    if (!res.ok) throw new Error();
    return res.json();
  }).then(function (list) {
    status.textContent = list.length ? '' : 'Категорий пока нет.';
    list.forEach(function (c) {
      var card = el('a', 'category-card');
      card.href = 'catalog.html?category=' + encodeURIComponent(c.id);
      var media = el('div', 'category-card__media');
      var letter = String(c.name).charAt(0);
      if (c.image) {
        var img = el('img');
        img.alt = '';
        img.onerror = function () { media.textContent = letter; };
        img.src = c.image;
        media.appendChild(img);
      } else {
        media.textContent = letter;
      }
      var body = el('div', 'category-card__body');
      body.appendChild(el('strong', '', c.name));
      body.appendChild(el('span', 'text-muted', 'Товаров: ' + (c.products_count || 0)));
      card.appendChild(media);
      card.appendChild(body);
      grid.appendChild(card);
    });
  }).catch(function () {
    status.textContent = 'Не удалось загрузить категории. Проверьте, что сервер запущен.';
  });
}());
