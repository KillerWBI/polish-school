const { Resend } = require('resend');
const { EMAIL_TEXTS } = require('./emailText');
const { normLang } = require('../utils/notifyText');

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

const FROM       = process.env.EMAIL_FROM    || 'onboarding@resend.dev';
const CLIENT_URL = process.env.CLIENT_URL    || 'http://localhost:5173';

// Письма — на языке получателя. Каждая функция принимает последним аргументом код языка
// (ru/uk/pl/en/de/es/fr); незнакомый или пустой → русский. Кто какой язык передаёт — см. вызовы:
// подтверждение и сброс — язык запроса (X-Lang), напоминания — User.uiLanguage,
// приглашения — язык приглашающего, ответ поддержки — язык обращения.
const textsFor = (lang) => {
  const code = normLang(lang);
  return { code, T: EMAIL_TEXTS[code] };
};

// Имена, группы, темы — ввод пользователей: в HTML письма только экранированными
const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// Общий каркас всех писем: заголовок, приветствие, текст, кнопка, запасная ссылка, подпись.
// Стиль — как у сайта: светлый фон, бирюзовая кнопка.
const layout = ({ lang, title, hello, lead, cta, url, note, extra = '', footer }) => `
<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8" /><title>${title} — Peravenor</title></head>
<body style="margin:0;padding:0;background:#F7FAFB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F7FAFB;">
    <tr><td align="center" style="padding:40px 20px;">
      <table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
        <tr><td style="padding:28px 32px 8px;">
          <div style="color:#2BB0AE;font-size:15px;font-weight:700;letter-spacing:0.2px;">Peravenor</div>
          <h1 style="color:#0F172A;font-size:22px;font-weight:600;margin:16px 0 12px;">${title}</h1>
          <p style="color:#475569;font-size:15px;line-height:1.6;margin:0;">${hello ? `${hello}<br/>` : ''}${lead}</p>
          ${extra}
        </td></tr>
        <tr><td style="padding:16px 32px 28px;">
          ${cta && url ? `<a href="${url}" style="display:inline-block;padding:12px 28px;background:#2BB0AE;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;border-radius:10px;">${cta}</a>` : ''}
          ${note ? `<p style="color:#64748b;font-size:12px;margin:20px 0 0;line-height:1.5;">${note}${url ? `<br/><span style="color:#2BB0AE;word-break:break-all;">${url}</span>` : ''}</p>` : ''}
        </td></tr>
        ${footer ? `<tr><td style="padding:16px 32px;border-top:1px solid #f1f5f9;"><p style="color:#94a3b8;font-size:12px;margin:0;line-height:1.5;">${footer}</p></td></tr>` : ''}
      </table>
    </td></tr>
  </table>
</body></html>`;

// Отправка через Resend. Без ключа (локальная разработка) — печатаем ссылку в консоль.
// Resend v3+ возвращает { data, error } — НЕ бросает на ошибках API.
const send = async ({ to, subject, html, devLabel, devUrl }) => {
  if (!resend) {
    console.log('\n┌─────────────────────────────────────────────');
    console.log(`│ EMAIL DEV MODE (RESEND_API_KEY не задан) — ${devLabel}`);
    console.log(`│ Кому: ${to}`);
    console.log(`│ Тема: ${subject}`);
    if (devUrl) console.log(`│ ${devUrl}`);
    console.log('└─────────────────────────────────────────────\n');
    return { id: 'dev-mode', dev: true, subject, html }; // письмо целиком — для тестов и просмотра
  }
  const result = await resend.emails.send({ from: FROM, to, subject, html });
  if (result.error) {
    console.error(`❌ Resend отклонил отправку (${devLabel}): ${result.error.name} — ${result.error.message}; from ${FROM}`);
    throw new Error(`Resend: ${result.error.message}`);
  }
  return result.data;
};

// Дата урока 'YYYY-MM-DD' и срок ДЗ (Date) — в формате языка письма
const fmtDay = (value, lang) => {
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value || '');
  return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
};
const fmtTime = (t) => String(t || '').slice(0, 5);

// Подтверждение email
const sendVerificationEmail = async (to, name, token, lang) => {
  const { code, T } = textsFor(lang);
  const url = `${CLIENT_URL}/verify-email?token=${token}`;
  return send({
    to, subject: T.verify.subject, devLabel: 'подтверждение email', devUrl: url,
    html: layout({ lang: code, title: T.verify.title, hello: T.hello(esc(name)), lead: T.verify.lead,
      cta: T.verify.cta, url, note: `${T.verify.note} ${T.linkFallback}`, footer: T.verify.footer }),
  });
};

// Восстановление пароля (ссылка живёт 1 час)
const sendPasswordResetEmail = async (to, name, token, lang) => {
  const { code, T } = textsFor(lang);
  const url = `${CLIENT_URL}/reset-password?token=${token}`;
  return send({
    to, subject: T.reset.subject, devLabel: 'сброс пароля', devUrl: url,
    html: layout({ lang: code, title: T.reset.title, hello: T.hello(esc(name)), lead: T.reset.lead,
      cta: T.reset.cta, url, note: `${T.reset.note} ${T.linkFallback}`, footer: T.reset.footer }),
  });
};

// Учителю — новая заявка на обучение (соц-слой запаркован; best-effort у вызывающего)
const sendLessonRequestEmail = async (to, teacherName, studentName, language, lang) => {
  const { code, T } = textsFor(lang);
  const url = `${CLIENT_URL}/students`;
  return send({
    to, subject: T.lessonRequest.subject, devLabel: 'заявка на обучение', devUrl: url,
    html: layout({ lang: code, title: T.lessonRequest.title, hello: T.hello(esc(teacherName)),
      lead: T.lessonRequest.lead(esc(studentName), esc(language)), cta: T.lessonRequest.cta, url }),
  });
};

// Ученику — напоминание об уроке (за ~24 часа)
const sendLessonReminderEmail = async (to, studentName, { date, time, topic, lessonLink, teacherName }, lang) => {
  const { code, T } = textsFor(lang);
  const L = T.lessonReminder;
  const day = fmtDay(date, code);
  const hm = fmtTime(time);
  const row = (label, value, bold) =>
    `<tr><td style="padding:6px 0;color:#64748b;width:120px;">${label}</td><td style="color:#0F172A;${bold ? 'font-weight:600;' : ''}">${value}</td></tr>`;
  const extra = `<table style="border-collapse:collapse;width:100%;margin:16px 0 0;">
    ${row(L.date, day, true)}${row(L.time, hm, true)}${topic ? row(L.topic, esc(topic)) : ''}</table>
    <p style="margin:12px 0 0;font-size:13px;"><a href="${CLIENT_URL}/calendar" style="color:#2BB0AE;">${L.schedule}</a></p>`;
  // Кнопка «войти в урок» — только на http(s)-ссылку преподавателя (javascript: и прочее — нет)
  const joinUrl = /^https?:\/\//i.test(lessonLink || '') ? esc(lessonLink) : null;
  return send({
    to, subject: L.subject(day, hm), devLabel: 'напоминание об уроке',
    html: layout({ lang: code, title: L.title, hello: T.hello(esc(studentName)),
      lead: L.lead(teacherName ? esc(teacherName) : null), extra, cta: L.join, url: joinUrl }),
  });
};

// Ученику — срок сдачи ДЗ завтра
const sendHomeworkReminderEmail = async (to, studentName, { description, deadline, lessonTitle }, lang) => {
  const { code, T } = textsFor(lang);
  const H = T.hwReminder;
  const extra = `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin:16px 0 0;">
    <div style="color:#0F172A;font-weight:600;font-size:15px;">${esc(description)}</div>
    ${lessonTitle ? `<div style="color:#64748b;font-size:13px;margin-top:4px;">${esc(lessonTitle)}</div>` : ''}
    <div style="color:#dc2626;font-size:13px;margin-top:8px;">${H.deadline}: ${fmtDay(deadline, code)}</div></div>`;
  return send({
    to, subject: H.subject, devLabel: 'срок сдачи ДЗ',
    html: layout({ lang: code, title: H.title, hello: T.hello(esc(studentName)), lead: H.lead, extra,
      cta: H.cta, url: `${CLIENT_URL}/homework`, footer: H.footer }),
  });
};

// Ответ поддержки на обращение (best-effort — вызывающий с .catch())
const sendSupportReplyEmail = async (to, name, { subject, reply }, lang) => {
  const { code, T } = textsFor(lang);
  const S = T.support;
  const extra = `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin:16px 0 0;color:#0F172A;font-size:15px;line-height:1.6;white-space:pre-wrap;">${esc(reply)}</div>`;
  return send({
    to, subject: S.subject(subject), devLabel: 'ответ поддержки',
    html: layout({ lang: code, title: S.title, hello: T.hello(esc(name)), lead: S.lead(esc(subject)), extra, footer: S.footer }),
  });
};

/* ─────────────────────────────────────────────────────────────────────────────
   Приглашения — обе виральные петли.

   Оба письма ведут на регистрацию с токеном в адресе: человек нажимает кнопку,
   заводит аккаунт и СРАЗУ оказывается там, куда его звали. Без токена пришлось бы
   делать второй шаг («теперь найдите приглашение и примите его»), а каждый лишний
   шаг между письмом и результатом теряет часть людей.
   Получатель ещё не на платформе — письмо идёт на языке того, кто приглашает.
   ───────────────────────────────────────────────────────────────────────────── */

// Учитель → ученику: «вас пригласили в группу»
const sendStudentInviteEmail = async (to, { teacherName, groupName, token }, lang) => {
  const { code, T } = textsFor(lang);
  const I = T.studentInvite;
  const url = `${CLIENT_URL}/register-student?invite=${token}`;
  return send({
    to, subject: I.subject(teacherName, groupName), devLabel: 'приглашение ученику', devUrl: url,
    html: layout({ lang: code, title: I.title, lead: I.lead(esc(teacherName), esc(groupName)),
      cta: I.cta, url, note: `${I.note} ${T.linkFallback}` }),
  });
};

// Ученик → преподавателю: «ваш ученик зовёт вас на платформу»
const sendTeacherInviteEmail = async (to, { studentName, subject, token }, lang) => {
  const { code, T } = textsFor(lang);
  const I = T.teacherInvite;
  const url = `${CLIENT_URL}/register?invite=${token}`;
  return send({
    to, subject: I.subject(studentName || null), devLabel: 'приглашение преподавателю', devUrl: url,
    html: layout({ lang: code, title: I.title(studentName ? esc(studentName) : null),
      lead: I.lead(subject ? esc(subject) : null), cta: I.cta, url, note: T.linkFallback }),
  });
};

// Новое обращение в поддержку → владельцу платформы. Без письма обращение видно только в админке.
const sendSupportTicketAlert = async (to, { name, email, subject, category, message }) => send({
  to, subject: `[Peravenor] ${category}: ${subject}`, devLabel: 'обращение в поддержку',
  html: layout({ lang: 'ru', title: 'Новое обращение', lead: `${esc(name)} &lt;${esc(email)}&gt;`,
    extra: `<p style="color:#0F172A;font-size:15px;line-height:1.6;white-space:pre-wrap;">${esc(message)}</p>`,
    cta: 'Ответить в админке', url: `${CLIENT_URL.split(',')[0]}/admin` }),
});

module.exports = { sendSupportTicketAlert, sendVerificationEmail, sendPasswordResetEmail, sendLessonRequestEmail, sendLessonReminderEmail, sendHomeworkReminderEmail, sendSupportReplyEmail, sendStudentInviteEmail, sendTeacherInviteEmail };
