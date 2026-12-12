/* ===== День 14: клиентская авторизация / регистрация =====
   Подключение на любой странице: <script src="auth.js"></script>

   Бэкенд:
     POST /api/register         { email, password }   -> на почту уходит 6-значный код
     POST /api/register/verify  { email, code }       -> email подтверждён
     POST /api/register/resend  { email }             -> новый код
     POST /api/login            { email, password }   -> { token, user }
     GET  /api/me               (Bearer)              -> { user }

   Сессия: localStorage (techno_token, techno_user). Токен живёт 2 часа (JWT_EXPIRES_IN).
   Шапка: [data-auth-guest] — гостю, [data-auth-user] — вошедшему,
          [data-auth-username] — email, [data-auth-logout] — выход.
   Открытие модалки: любой элемент с [data-auth-open="login"] или [data-auth-open="register"].
*/
(function () {
  'use strict';

  var API_URL = '';               // тот же origin, что и сайт; для другого сервера: 'http://localhost:3000'
  var TOKEN_KEY = 'techno_token';
  var USER_KEY = 'techno_user';

  /* ---------- Сессия ---------- */
  function safeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function safeSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }

  var Session = {
    get token() { return safeGet(TOKEN_KEY); },
    get user() {
      var raw = safeGet(USER_KEY);
      try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
    },
    save: function (token, user) {
      if (token) safeSet(TOKEN_KEY, token);
      if (user) safeSet(USER_KEY, JSON.stringify(user));
    },
    clear: function () {
      try {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
      } catch (e) { /* ignore */ }
    },
    isLoggedIn: function () { return !!this.token; }
  };

  /* ---------- Запросы к API ---------- */
  function api(method, path, body) {
    var headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (Session.token) headers['Authorization'] = 'Bearer ' + Session.token;

    return fetch(API_URL + path, {
      method: method,
      headers: headers,
      credentials: 'include',
      body: body ? JSON.stringify(body) : undefined
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { message: text }; }
        if (!res.ok) {
          var err = new Error(data.message || 'Ошибка сервера (' + res.status + ')');
          err.status = res.status;
          throw err;
        }
        return data;
      });
    }, function () {
      var err = new Error('Не удалось связаться с сервером. Проверьте, что бэкенд запущен.');
      err.status = 0;
      throw err;
    });
  }

  /* ---------- Валидация (совпадает с правилами сервера) ---------- */
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  var validators = {
    email: function (v) {
      if (!v.trim()) return 'Введите email';
      if (!EMAIL_RE.test(v.trim())) return 'Некорректный email';
      return '';
    },
    password: function (v) {                       // регистрация: минимум 8 символов
      if (!v) return 'Введите пароль';
      if (v.length < 8) return 'Пароль должен быть не короче 8 символов';
      return '';
    },
    passwordLogin: function (v) {                  // вход: только проверка на пустоту
      return v ? '' : 'Введите пароль';
    },
    password2: function (v, form) {
      if (!v) return 'Повторите пароль';
      if (v !== form.elements['password'].value) return 'Пароли не совпадают';
      return '';
    },
    code: function (v) {
      if (!/^\d{6}$/.test(v.trim())) return 'Введите 6 цифр из письма';
      return '';
    }
  };

  function qsa(root, sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); }

  function setFieldError(input, message) {
    var box = input.closest('.auth-field');
    var err = box && box.querySelector('.auth-field__error');
    input.classList.toggle('is-invalid', !!message);
    if (err) err.textContent = message || '';
  }

  function validateForm(form) {
    var ok = true;
    qsa(form, '[data-validate]').forEach(function (input) {
      var rule = validators[input.getAttribute('data-validate')];
      var msg = rule ? rule(input.value, form) : '';
      setFieldError(input, msg);
      if (msg) ok = false;
    });
    return ok;
  }

  function showAlert(form, type, text) {
    var box = form.querySelector('.auth-alert');
    if (!box) return;
    box.className = 'auth-alert' + (type ? ' is-' + type : '');
    box.textContent = text || '';
  }

  /* ---------- HTML-шаблоны форм ---------- */
  function fieldHtml(id, label, type, rule, name, autocomplete, placeholder, extraClass) {
    var pass = type === 'password';
    var input = '<input class="auth-input' + (extraClass ? ' ' + extraClass : '') + '" id="' + id + '" name="' + name +
      '" type="' + type + '" data-validate="' + rule + '" autocomplete="' + autocomplete + '"' +
      ' placeholder="' + (placeholder || '') + '"' +
      (rule === 'code' ? ' inputmode="numeric" maxlength="6"' : '') + '>';
    return '' +
      '<div class="auth-field">' +
        '<label for="' + id + '">' + label + '</label>' +
        (pass
          ? '<div class="auth-password">' + input +
            '<button type="button" class="auth-password__toggle" aria-label="Показать пароль"><i class="fi fi-rs-eye"></i></button></div>'
          : input) +
        '<span class="auth-field__error"></span>' +
      '</div>';
  }

  function loginFormHtml(p) {
    return '' +
      '<form class="auth-form" data-auth-form="login" novalidate>' +
        fieldHtml(p + 'login-email', 'Email', 'email', 'email', 'email', 'email', 'you@example.com') +
        fieldHtml(p + 'login-password', 'Пароль', 'password', 'passwordLogin', 'password', 'current-password', '••••••••') +
        '<div class="auth-alert" role="alert"></div>' +
        '<button type="submit" class="auth-btn">Войти</button>' +
        '<p class="auth-switch"><button type="button" data-auth-forgot>Забыли пароль?</button></p>' +
      '</form>';
  }

  function forgotFormHtml(p) {
    return '' +
      '<form class="auth-form" data-auth-form="forgot" novalidate>' +
        '<p class="auth-hint">Введите email аккаунта, мы отправим код для смены пароля.</p>' +
        fieldHtml(p + 'forgot-email', 'Email', 'email', 'email', 'email', 'email', 'you@example.com') +
        '<div class="auth-alert" role="alert"></div>' +
        '<button type="submit" class="auth-btn">Отправить код</button>' +
        '<p class="auth-switch"><button type="button" data-auth-to-login>Назад ко входу</button></p>' +
      '</form>';
  }

  function resetFormHtml(p) {
    return '' +
      '<form class="auth-form" data-auth-form="reset" novalidate>' +
        '<p class="auth-hint" data-reset-hint></p>' +
        fieldHtml(p + 'reset-code', 'Код из письма', 'text', 'code', 'code', 'one-time-code', '000000', 'auth-input--code') +
        fieldHtml(p + 'reset-password', 'Новый пароль', 'password', 'password', 'password', 'new-password', 'Минимум 8 символов') +
        fieldHtml(p + 'reset-password2', 'Повторите пароль', 'password', 'password2', 'password2', 'new-password', '') +
        '<div class="auth-alert" role="alert"></div>' +
        '<button type="submit" class="auth-btn">Сменить пароль</button>' +
        '<p class="auth-switch"><button type="button" data-auth-to-login>Назад ко входу</button></p>' +
      '</form>';
  }

  function registerFormHtml(p) {
    return '' +
      '<form class="auth-form" data-auth-form="register" novalidate>' +
        fieldHtml(p + 'reg-email', 'Email', 'email', 'email', 'email', 'email', 'you@example.com') +
        fieldHtml(p + 'reg-password', 'Пароль', 'password', 'password', 'password', 'new-password', 'Минимум 8 символов') +
        fieldHtml(p + 'reg-password2', 'Повторите пароль', 'password', 'password2', 'password2', 'new-password', '') +
        '<div class="auth-alert" role="alert"></div>' +
        '<button type="submit" class="auth-btn">Зарегистрироваться</button>' +
      '</form>';
  }

  function verifyFormHtml(p) {
    return '' +
      '<form class="auth-form" data-auth-form="verify" novalidate>' +
        '<p class="auth-hint" data-verify-hint></p>' +
        fieldHtml(p + 'verify-code', 'Код подтверждения', 'text', 'code', 'code', 'one-time-code', '000000', 'auth-input--code') +
        '<div class="auth-alert" role="alert"></div>' +
        '<button type="submit" class="auth-btn">Подтвердить</button>' +
        '<p class="auth-switch">' +
          '<button type="button" data-auth-resend>Отправить код ещё раз</button> · ' +
          '<button type="button" data-auth-back>Назад</button>' +
        '</p>' +
      '</form>';
  }

  /* ---------- Панели (вход / регистрация / код) внутри «области» ---------- */
  // Область = модальное окно или карточка на отдельной странице ([data-auth-scope])
    function showPane(scope, name) {
    qsa(scope, '.auth-pane').forEach(function (p) {
        p.classList.toggle('is-active', p.getAttribute('data-pane') === name);
    });
    qsa(scope, '.auth-tabs__tab').forEach(function (t) {
        t.classList.toggle('is-active', t.getAttribute('data-tab') === name);
    });
    // Сбрасываем старые сообщения и ошибки при смене вкладки
    qsa(scope, '.auth-alert').forEach(function (a) {
        a.className = 'auth-alert';
        a.textContent = '';
    });
    qsa(scope, '.auth-input').forEach(function (i) {
        setFieldError(i, '');
    });

    scope.classList.toggle('is-verifying', name === 'verify' || name === 'forgot' || name === 'reset');
    var first = scope.querySelector('.auth-pane.is-active input');
    if (first) setTimeout(function () { first.focus(); }, 0);
    }

  function ensureExtraPanes(scope) {
    var panes = { verify: verifyFormHtml, forgot: forgotFormHtml, reset: resetFormHtml };
    Object.keys(panes).forEach(function (name) {
      if (scope.querySelector('[data-pane="' + name + '"]')) return;
      var pane = document.createElement('div');
      pane.className = 'auth-pane';
      pane.setAttribute('data-pane', name);
      pane.innerHTML = panes[name]('s-');
      scope.appendChild(pane);
    });
  }

  // Данные, которые нужны на шаге подтверждения (пароль только в памяти страницы)
  var pending = { email: '', password: '', from: 'login' };

  function openVerify(scope, text) {
    var hint = scope.querySelector('[data-verify-hint]');
    if (hint) hint.textContent = text;
    var form = scope.querySelector('[data-auth-form="verify"]');
    if (form) {
      form.reset();
      showAlert(form, '', '');
      qsa(form, '.auth-input').forEach(function (i) { setFieldError(i, ''); });
    }
    showPane(scope, 'verify');
  }

  /* ---------- Привязка форм ---------- */
  function bindScope(scope, onSuccess) {
    qsa(scope, 'form[data-auth-form]').forEach(function (form) {
      bindForm(scope, form, onSuccess);
    });
  }

  function bindForm(scope, form, onSuccess) {
    var type = form.getAttribute('data-auth-form');

    // живая валидация
    qsa(form, '[data-validate]').forEach(function (input) {
      input.addEventListener('blur', function () {
        if (!input.value.trim()) return; // не ругаемся на пустое поле при простом уходе фокуса
        var rule = validators[input.getAttribute('data-validate')];
        setFieldError(input, rule ? rule(input.value, form) : '');
        });
      input.addEventListener('input', function () {
        if (input.classList.contains('is-invalid')) {
          var rule = validators[input.getAttribute('data-validate')];
          setFieldError(input, rule ? rule(input.value, form) : '');
        }
      });
    });

        // показать/скрыть пароль
    qsa(form, '.auth-password__toggle').forEach(function (btn) {
      var input = btn.parentNode.querySelector('input');

      function drawIcon() {
        var visible = input.type === 'text';
        btn.innerHTML =
          '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="2" aria-hidden="true">' +
            '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/>' +
            '<circle cx="12" cy="12" r="3"/>' +
            (visible ? '<path d="M4 4l16 16"/>' : '') +
          '</svg>';
        btn.setAttribute('aria-label', visible ? 'Скрыть пароль' : 'Показать пароль');
      }

      drawIcon();
      btn.addEventListener('click', function () {
        input.type = input.type === 'password' ? 'text' : 'password';
        drawIcon();
      });
    });

    // кнопки шага подтверждения
    var resend = form.querySelector('[data-auth-resend]');
    if (resend) {
      resend.addEventListener('click', function () {
        showAlert(form, '', '');
        resend.disabled = true;
        api('POST', '/api/register/resend', { email: pending.email })
          .then(function () { showAlert(form, 'success', 'Новый код отправлен на ' + pending.email); })
          .catch(function (err) { showAlert(form, 'error', err.message); })
          .then(function () { resend.disabled = false; });
      });
    }
    var back = form.querySelector('[data-auth-back]');
    if (back) {
      back.addEventListener('click', function () { showPane(scope, pending.from || 'login'); });
    }

    var forgot = form.querySelector('[data-auth-forgot]');
    if (forgot) {
      forgot.addEventListener('click', function () {
        var email = form.elements['email'].value.trim();
        showPane(scope, 'forgot');
        scope.querySelector('[data-auth-form="forgot"]').elements['email'].value = email;
      });
    }
    var toLogin = form.querySelector('[data-auth-to-login]');
    if (toLogin) {
      toLogin.addEventListener('click', function () { showPane(scope, 'login'); });
    }

    function complete(data) {
      Session.save(data.token, data.user);
      pending = { email: '', password: '', from: 'login' };
      showAlert(form, 'success', 'Вы вошли в аккаунт!');
      updateHeader();
      refreshSession(); // подгружаем имя и фото
      document.dispatchEvent(new CustomEvent('auth:login', { detail: data.user }));
      setTimeout(function () { onSuccess(data.user); }, 600);
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      showAlert(form, '', '');
      if (!validateForm(form)) return;

      var btn = form.querySelector('button[type="submit"]');
      var label = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Подождите…';

      var promise;

      if (type === 'login') {
        var lEmail = form.elements['email'].value.trim().toLowerCase();
        var lPass = form.elements['password'].value;
        promise = api('POST', '/api/login', { email: lEmail, password: lPass })
          .then(complete)
          .catch(function (err) {
            if (err.status === 403) {           // пароль верный, но email не подтверждён
              pending = { email: lEmail, password: lPass, from: 'login' };
              openVerify(scope, 'Email не подтверждён. Введите код из письма, отправленного на ' + lEmail +
                '. Если письма нет — нажмите «Отправить код ещё раз».');
            } else {
              showAlert(form, 'error', err.message);
            }
          });
      }

      if (type === 'register') {
        var rEmail = form.elements['email'].value.trim().toLowerCase();
        var rPass = form.elements['password'].value;
        promise = api('POST', '/api/register', { email: rEmail, password: rPass })
          .then(function () {
            pending = { email: rEmail, password: rPass, from: 'register' };
            openVerify(scope, 'Мы отправили 6-значный код на ' + rEmail + '. Введите его ниже.');
          })
          .catch(function (err) { showAlert(form, 'error', err.message); });
      }

      if (type === 'verify') {
        var code = form.elements['code'].value.trim();
        promise = api('POST', '/api/register/verify', { email: pending.email, code: code })
          .then(function () {                    // email подтверждён — сразу входим
            return api('POST', '/api/login', { email: pending.email, password: pending.password });
          })
          .then(complete)
          .catch(function (err) { showAlert(form, 'error', err.message); });
      }

      if (type === 'forgot') {
        var fEmail = form.elements['email'].value.trim().toLowerCase();
        promise = api('POST', '/api/password/forgot', { email: fEmail })
          .then(function () {
            pending = { email: fEmail, password: '', from: 'login' };
            var resetForm = scope.querySelector('[data-auth-form="reset"]');
            resetForm.reset();
            resetForm.querySelector('[data-reset-hint]').textContent =
              'Если аккаунт ' + fEmail + ' есть, на него отправлен 6-значный код. Он действует 15 минут.';
            showPane(scope, 'reset');
          })
          .catch(function (err) { showAlert(form, 'error', err.message); });
      }

      if (type === 'reset') {
        promise = api('POST', '/api/password/reset', {
          email: pending.email,
          code: form.elements['code'].value.trim(),
          password: form.elements['password'].value
        })
          .then(function () {
            form.reset();
            showPane(scope, 'login');
            var loginForm = scope.querySelector('[data-auth-form="login"]');
            loginForm.elements['email'].value = pending.email;
            showAlert(loginForm, 'success', 'Пароль изменён. Войдите с новым паролем.');
          })
          .catch(function (err) { showAlert(form, 'error', err.message); });
      }

      promise.then(function () {
        btn.disabled = false;
        btn.textContent = label;
      });
    });
  }

  /* ---------- Шапка: гость / пользователь ---------- */
  function updateHeader() {
    var user = Session.user;
    var logged = Session.isLoggedIn();

    qsa(document, '[data-auth-guest]').forEach(function (el) {
      el.classList.toggle('is-hidden', logged);
    });
    qsa(document, '[data-auth-user]').forEach(function (el) {
      el.classList.toggle('is-visible', logged);
    });
    qsa(document, '[data-auth-username]').forEach(function (el) {
      var email = user && user.email ? user.email : '';
      el.textContent = email.split('@')[0];
      el.title = email;
    });

    // Кружок профиля: фото, а без него первая буква имени
    qsa(document, '[data-auth-avatar]').forEach(function (el) {
      var name = (user && (user.name || user.email)) || '';
      el.textContent = '';
      el.title = name ? name + ' — личный кабинет' : 'Личный кабинет';
      if (user && user.avatar) {
        var img = document.createElement('img');
        img.src = user.avatar;
        img.alt = '';
        el.appendChild(img);
      } else {
        el.textContent = name.charAt(0).toUpperCase();
      }
    });

    // Ссылка на административную панель показывается только администратору.
    qsa(document, '.auth-user').forEach(function (container) {
      var adminLink = container.querySelector('[data-admin-auctions-link]');
      if (user && user.role === 'admin') {
        if (!adminLink) {
          adminLink = document.createElement('a');
          adminLink.href = 'admin-auctions.html';
          adminLink.className = 'auth-user__admin';
          adminLink.setAttribute('data-admin-auctions-link', '');
          adminLink.textContent = 'Админ';
          adminLink.title = 'Аукционы и жалобы';
          var logoutButton = container.querySelector('[data-auth-logout]');
          container.insertBefore(adminLink, logoutButton || null);
        }
        adminLink.classList.remove('is-hidden');
      } else if (adminLink) {
        adminLink.classList.add('is-hidden');
      }
    });
  }

  function logout() {
    Session.clear();
    updateHeader();
    document.dispatchEvent(new CustomEvent('auth:logout'));
  }

  // Проверяем при загрузке, что токен ещё действителен (живёт 2 часа)
  function refreshSession() {
    if (!Session.token) return;
    api('GET', '/api/profile').then(function (data) {
      if (data && data.user) {
        safeSet(USER_KEY, JSON.stringify(data.user));
        updateHeader();
      }
    }).catch(function (err) {
      if (err.status === 401) {
        logout();
      }
    });
  }

  /* ---------- Модальное окно ---------- */
  var modal = null;
  var dialog = null;

  function buildModal() {
    modal = document.createElement('div');
    modal.className = 'auth-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = '' +
      '<div class="auth-modal__dialog" data-auth-scope>' +
        '<button type="button" class="auth-modal__close" aria-label="Закрыть">&times;</button>' +
        '<div class="auth-tabs">' +
        '<button type="button" class="auth-tabs__tab" data-tab="login">Вход</button>' +
        '<button type="button" class="auth-tabs__tab" data-tab="register">Регистрация</button>' +
        '</div>' +
        '<div class="auth-pane" data-pane="login">' + loginFormHtml('m-') + '</div>' +
        '<div class="auth-pane" data-pane="register">' + registerFormHtml('m-') + '</div>' +
        '<div class="auth-pane" data-pane="verify">' + verifyFormHtml('m-') + '</div>' +
        '<div class="auth-pane" data-pane="forgot">' + forgotFormHtml('m-') + '</div>' +
        '<div class="auth-pane" data-pane="reset">' + resetFormHtml('m-') + '</div>' +
      '</div>';
    document.body.appendChild(modal);
    dialog = modal.querySelector('[data-auth-scope]');

    modal.addEventListener('click', function (e) {
      if (e.target === modal) closeModal();                       // клик по затемнению
    });
    modal.querySelector('.auth-modal__close').addEventListener('click', closeModal);
    qsa(modal, '.auth-tabs__tab').forEach(function (t) {
      t.addEventListener('click', function () { showPane(dialog, t.getAttribute('data-tab')); });
    });
    bindScope(dialog, closeModal);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modal.classList.contains('is-open')) closeModal();
    });
  }

  function openModal(tab) {
    if (!modal) buildModal();
    showPane(dialog, tab === 'register' ? 'register' : 'login');
    modal.classList.add('is-open');
    document.body.classList.add('auth-no-scroll');
  }

  function closeModal() {
    if (!modal) return;
    modal.classList.remove('is-open');
    document.body.classList.remove('auth-no-scroll');
  }

  /* ---------- Инициализация ---------- */
  function init() {
    document.addEventListener('click', function (e) {
    // 1. Переключение вкладок
    var tab = e.target.closest && e.target.closest('[data-tab]');
    if (tab) {
        e.preventDefault();
        var scope = tab.closest('[data-auth-scope]');
        if (scope) showPane(scope, tab.getAttribute('data-tab'));
        return;
    }

    // 2. Открытие модалки (игнорируем клики внутри самой модалки)
    if (!e.target.closest('.auth-modal')) {
        var opener = e.target.closest && e.target.closest('[data-auth-open]');
        if (opener) {
        e.preventDefault();
        openModal(opener.getAttribute('data-auth-open'));
        return;
        }
    }

    // 3. Выход
    var out = e.target.closest && e.target.closest('[data-auth-logout]');
    if (out) {
        e.preventDefault();
        logout();
    }
    });

    // отдельные страницы login.html / register.html
    qsa(document, '[data-auth-scope]').forEach(function (scope) {
      ensureExtraPanes(scope);
      bindScope(scope, function () {
        var next = new URLSearchParams(location.search).get('next');
        location.href = /^[\w-]+\.html(\?.*)?$/.test(next || '') ? next : 'index.html';
      });
    });

    updateHeader();
    refreshSession();
  }

  // публичный объект для остальных страниц (корзина, заказы и т.д.)
  window.TechnoAuth = {
    open: openModal,
    close: closeModal,
    logout: logout,
    isLoggedIn: function () { return Session.isLoggedIn(); },
    getUser: function () { return Session.user; },
    getToken: function () { return Session.token; },
    setUser: function (user) { Session.save(null, user); updateHeader(); },
    /* fetch с заголовком Authorization; при 401 (токен истёк) сессия сбрасывается */
    fetch: function (url, options) {
      options = options || {};
      options.headers = options.headers || {};
      var hadToken = !!Session.token;
      if (hadToken) options.headers['Authorization'] = 'Bearer ' + Session.token;
      options.credentials = 'include';
      return fetch(API_URL + url, options).then(function (res) {
        if (res.status === 401 && hadToken) {
          logout();
          document.dispatchEvent(new CustomEvent('auth:expired'));
        }
        return res;
      });
    }
  };

  // при возврате кнопкой «Назад» перезагружаем страницу, чтобы данные были свежими
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) location.reload();
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();