/* Загрузка картинки на сервер: TechnoUpload(file) -> Promise с адресом картинки */
window.TechnoUpload = function (file) {
  'use strict';
  if (['image/jpeg', 'image/png', 'image/webp'].indexOf(file.type) === -1) {
    return Promise.reject(new Error('Нужна картинка в формате JPG, PNG или WEBP'));
  }
  if (file.size > 3 * 1024 * 1024) return Promise.reject(new Error('Файл больше 3 МБ'));
  var token = null;
  try { token = localStorage.getItem('techno_token'); } catch (_) { /* ignore */ }
  return fetch('/api/admin/uploads', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': file.type },
    body: file
  }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (data) {
      if (!r.ok) throw new Error(data.message || 'Не удалось загрузить файл');
      return data.url;
    });
  });
};
