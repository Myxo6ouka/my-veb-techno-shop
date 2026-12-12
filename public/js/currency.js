/* Показывает вместо «Br» знак белорусского рубля (SVG).
   Знак нарисован приближённо; в Unicode ему отведён код U+20C5, но шрифты его пока не содержат. */
(function () {
  'use strict';
  var SIGN = '<svg viewBox="0 0 24 24" width="0.9em" height="0.9em" fill="none" stroke="currentColor" ' +
    'stroke-width="2.6" role="img" aria-label="бел. руб." style="vertical-align:-0.08em">' +
    '<path d="M18 4H8V20H13.5a4.5 4.5 0 0 0 0-9H8M4 16H13"/></svg>';
  // только «Br» после числа или в подписи «Цена, Br»
  var RE = /(\d[  ]|, )Br(?![A-Za-zА-Яа-я])/;

  function fix(node) {
    var parent = node.parentNode;
    if (!parent || /^(SCRIPT|STYLE|OPTION|TEXTAREA|TITLE)$/.test(parent.nodeName)) return;
    if (!RE.test(node.nodeValue)) return;
    // во flex/grid-блоке каждый кусок текста встаёт отдельной строкой, поэтому держим подпись вместе
    if (/flex|grid/.test(getComputedStyle(parent).display)) {
      var line = document.createElement('span');
      parent.insertBefore(line, node);
      line.appendChild(node);
      parent = line;
    }
    var match;
    while ((match = RE.exec(node.nodeValue))) {
      var rest = node.splitText(match.index + match[1].length);
      rest.nodeValue = rest.nodeValue.slice(2);
      var holder = document.createElement('span');
      holder.innerHTML = SIGN;
      parent.insertBefore(holder, rest);
      node = rest;
    }
  }

  function scan(root) {
    if (root.nodeType === 3) { fix(root); return; }
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var found = [];
    while (walker.nextNode()) found.push(walker.currentNode);
    found.forEach(fix);
  }

  scan(document.body);
  // цены, которые появляются позже (из API, таймеры аукциона)
  new MutationObserver(function (list) {
    list.forEach(function (m) {
      if (m.type === 'characterData') fix(m.target);
      else Array.prototype.forEach.call(m.addedNodes, scan);
    });
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}());