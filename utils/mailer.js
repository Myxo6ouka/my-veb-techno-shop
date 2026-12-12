const nodemailer = require('nodemailer');

const smtpConfigured = process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS;

const transporter = smtpConfigured
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    })
  : null;

// Отправка кода подтверждения.
// Если SMTP не настроен в .env, код просто выводится в консоль (режим разработки).
async function sendCode(email, code, subject, label) {
  if (!transporter) {
    console.log(`[DEV] ${label} для ${email}: ${code}`);
    return;
  }

  await transporter.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: email,
    subject,
    text: `${label}: ${code}`,
    html: `<p>${label}:</p><h2 style="letter-spacing:4px">${code}</h2>`
  });
}

const sendConfirmationCode = (email, code) =>
  sendCode(email, code, 'Код подтверждения регистрации', 'Код подтверждения');

const sendResetCode = (email, code) =>
  sendCode(email, code, 'Восстановление пароля', 'Код для смены пароля');

module.exports = { sendConfirmationCode, sendResetCode };