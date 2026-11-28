// Замена эмодзи на значки Flaticon Uicons. Запуск из корня проекта: node replace-icons.js
const fs = require('fs');
const path = require('path');

const CSS = 'https://cdn-uicons.flaticon.com/2.6.0/uicons-regular-straight/css/uicons-regular-straight.css';

const ICONS = {
  '⚡': 'bolt', '🛒': 'shopping-cart', '☰': 'menu-burger', '⚙': 'settings-sliders',
  '🔐': 'lock', '🔒': 'lock', '🔍': 'search', '📉': 'chart-line-down', '🚚': 'truck-side',
  '🔥': 'flame', '👁': 'eye', '🙈': 'eye-crossed', '⚑': 'flag', '🎉': 'check', '💻': 'laptop'
};
const tag = (name) => '<i class="fi fi-rs-' + name + '" aria-hidden="true"></i>';
const emoji = new RegExp('(' + Object.keys(ICONS).join('|') + ')\\uFE0F?', 'gu');

function files(dir, ext) {
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(ext)).map((f) => path.join(dir, f)) : [];
}

const list = files('public', '.html').concat(files(path.join('public', 'js'), '.js'));
if (!list.length) {
  console.log('Папка public не найдена. Запустите скрипт из корня проекта.');
  process.exit(1);
}

const used = new Set();

for (const file of list) {
  const before = fs.readFileSync(file, 'utf8');

  // кнопка «показать пароль»: тегу нужен innerHTML, а не textContent
  let text = before.replace(/btn\.textContent = show \? '🙈' : '👁';/u,
    "btn.innerHTML = '<i class=\"fi ' + (show ? 'fi-rs-eye-crossed' : 'fi-rs-eye') + '\" aria-hidden=\"true\"></i>';");
  if (text !== before) used.add('eye').add('eye-crossed');

  // значок вкладки (data:image) не трогаем: шрифт значков там не работает
  text = text.split('\n').map((line) => line.includes('data:image') ? line :
    line.replace(emoji, (m, e) => { used.add(ICONS[e]); return tag(ICONS[e]); })).join('\n');

  const hasIcons = /fi-rs-/.test(text);

  if (file.endsWith('.html') || file.endsWith('auth.js')) {
    // неверная ссылка на обычную страницу Flaticon вместо CSS
    text = text.replace(/<link[^>]*href="https:\/\/www\.flaticon\.com\/[^"]*"[^>]*>/g, '<link rel="stylesheet" href="' + CSS + '">');
  }

  if (file.endsWith('.html')) {
    // страницы со значками и все, где подключён auth.js (в его окне входа есть значок)
    if ((hasIcons || text.includes('js/auth.js')) && !text.includes('uicons-regular-straight')) {
      text = text.replace('</head>', '  <link rel="stylesheet" href="' + CSS + '">\n</head>');
    }
    if ((hasIcons || text.includes('js/auth.js')) && !text.includes('Uicons by Flaticon')) {
      const credit = '<p class="icons-credit" style="text-align:center;font-size:12px"><a href="https://www.flaticon.com/uicons">Uicons by Flaticon</a></p>\n';
      const place = text.includes('</footer>') ? '</footer>' : '</body>';
      const i = text.lastIndexOf(place);
      if (i >= 0) text = text.slice(0, i) + credit + text.slice(i);
    }
  }

  if (text !== before) {
    fs.writeFileSync(file, text, 'utf8');
    console.log('Изменён: ' + file);
  }
}

// проверяем, что все названия значков есть в подключаемом CSS
fetch(CSS)
  .then((r) => { if (!r.ok) throw new Error('код ' + r.status); return r.text(); })
  .then((css) => {
    const missing = [...used].filter((n) => !new RegExp('\\.fi-rs-' + n + ':').test(css));
    console.log(missing.length ? 'Нет в CSS (пришлите этот список): ' + missing.join(', ') : 'Проверка значков пройдена.');
  })
  .catch((e) => console.log('Не удалось проверить CSS: ' + e.message));