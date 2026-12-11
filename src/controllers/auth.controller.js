const bcrypt = require('bcryptjs');
const jwt    = require('jsonwebtoken');
const crypto = require('crypto');
const { User } = require('../models');
const { sendVerificationEmail, sendPasswordResetEmail } = require('../services/email');
const { LANGS } = require('../utils/notifyText');
// Язык интерфейса из заголовка X-Lang ('pl', 'en', …) или null
const reqLang = (req) => { const c = String(req.get('x-lang') || '').slice(0, 2).toLowerCase(); return LANGS.includes(c) ? c : null; };
const { validateEmail } = require('../services/emailValidator');
const { generateUsername } = require('../utils/username');
const { issueCsrfToken, clearCsrfToken } = require('../middleware/csrf');
const { acceptInviteToken } = require('../utils/acceptInvite');

// access-токен (короткоживущий, в теле ответа → localStorage/Bearer).
// Дефолт 1ч: при XSS-краже окно мало, refresh-cookie (30д) продлевает сессию.
// Без дефолта пустой JWT_EXPIRES_IN давал БЕССРОЧНЫЙ токен.
const signToken = (user) =>
  jwt.sign(
    { id: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '1h' }
  );

// refresh-токен (30 дней, кладём в httpOnly-cookie; отдельный секрет, fallback на JWT_SECRET)
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
const signRefreshToken = (user) =>
  jwt.sign({ id: user.id, type: 'refresh' }, REFRESH_SECRET, { expiresIn: '30d' });

const isProd = process.env.NODE_ENV === 'production';
const REFRESH_COOKIE = 'refreshToken';
const ACCESS_COOKIE  = 'access_token';

const refreshCookieOpts = {
  httpOnly: true,                        // JS на фронте не видит → защита от XSS-кражи
  secure:   isProd,                      // по HTTPS только в проде (в dev http)
  sameSite: isProd ? 'none' : 'lax',     // 'none' для кросс-доменного прода (нужен secure)
  path:     '/api/v1/auth',              // cookie шлётся только на auth-эндпоинты
  maxAge:   30 * 24 * 60 * 60 * 1000,    // 30 дней
};

// Access-token cookie (httpOnly): JS не может его прочитать → XSS не получит токен.
// Параллельно токен ещё возвращается в теле ответа для фронта (localStorage/in-memory).
const accessCookieOpts = {
  httpOnly: true,
  secure:   isProd,
  sameSite: isProd ? 'none' : 'lax',
  path:     '/',                         // шлётся на все эндпоинты API
  maxAge:   7 * 24 * 60 * 60 * 1000,    // 7 дней (соответствует JWT_EXPIRES_IN)
};

// Ставит refresh-cookie рядом с выдачей access — вызывается в login/register.
const setRefreshCookie = (res, user) => {
  res.cookie(REFRESH_COOKIE, signRefreshToken(user), refreshCookieOpts);
};

// Ставит access-token httpOnly cookie (дополнительно к телу ответа).
const setAccessCookie = (res, token) => {
  res.cookie(ACCESS_COOKIE, token, accessCookieOpts);
};

// Генерирует токен подтверждения email (24ч TTL)
const generateVerificationToken = () => ({
  token:     crypto.randomBytes(32).toString('hex'),
  expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
});

// Базовая логика создания пользователя + отправки письма верификации
// lang — язык интерфейса, с которого регистрируются (X-Lang): на нём письмо и будущие push/напоминания
const createUserWithVerification = async ({ name, email, password, role, lang, source }) => {
  const uiLanguage = LANGS.includes(lang) ? lang : null;
  const hash = await bcrypt.hash(password, 10);
  const { token, expiresAt } = generateVerificationToken();
  const username = await generateUsername(name);
  const user = await User.create({
    name,
    username,
    email,
    password: hash,
    role,
    emailVerified: false,
    emailVerificationToken: token,
    emailVerificationExpiresAt: expiresAt,
    uiLanguage,
    signupSource: source || null,
  });
  // Не блокируем регистрацию если письмо упало — логируем и продолжаем
  try {
    await sendVerificationEmail(email, name, token, uiLanguage);
  } catch (err) {
    console.error('Не удалось отправить письмо верификации:', err);
  }
  return user;
};

const userResponse = (user) => ({
  id:            user.id,
  name:          user.name,
  username:      user.username,
  email:         user.email,
  role:          user.role,
  plan:          user.plan,
  currency:      user.currency, // валюта преподавателя — в ней все его суммы
  emailVerified: user.emailVerified,
  avatar:        user.avatar,
  tourSeen:      user.tourSeen || {}, // увиденные туры — иначе после входа тур шёл бы заново
});

const register = async (req, res) => {
  try {
    // Формат/required/нормализация email — в schemas/auth.schema.js (validate в роуте)
    const { name, email, password } = req.body;

    const check = await validateEmail(email);
    if (!check.valid) return res.status(400).json({ error: check.reason, code: check.code });

    const existing = await User.findOne({ where: { email } });
    if (existing) {
      return res.status(400).json({ error: 'Аккаунт с таким email уже существует', code: 'EMAIL_TAKEN' });
    }

    const user  = await createUserWithVerification({ name, email, password, role: 'student', lang: reqLang(req), source: req.body.ref });
    // Пришёл по ссылке из письма — сразу оказывается в группе, куда его звали,
    // без второго шага «найдите приглашение и примите».
    await acceptInviteToken(user, req.body.invite);
    const token = signToken(user);
    setRefreshCookie(res, user);
    setAccessCookie(res, token);
    res.status(201).json({ data: { token, csrfToken: issueCsrfToken(res), user: userResponse(user) } });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') {
      return res.status(400).json({ error: 'Аккаунт с таким email уже существует', code: 'EMAIL_TAKEN' });
    }
    console.error(err);
    res.status(500).json({ error: 'Ошибка регистрации' });
  }
};

const login = async (req, res) => {
  try {
    const { email, password } = req.body; // нормализован схемой loginSchema

    const user = await User.findOne({ where: { email } });
    // Всегда вызываем bcrypt.compare — иначе «нет юзера» быстрее «неверный пароль»,
    // и можно угадать email-базу по времени ответа (timing attack).
    const dummyHash = '$2a$10$abcdefghijklmnopqrstuvuXXXXXXXXXXXXXXXXXXXXXXXXXXX';
    const valid = await bcrypt.compare(password, user ? user.password : dummyHash);
    if (!user || !valid) {
      return res.status(401).json({ error: 'Неверный email или пароль', code: 'INVALID_CREDENTIALS' });
    }

    const token = signToken(user);
    setRefreshCookie(res, user);
    setAccessCookie(res, token);
    res.json({ data: { token, csrfToken: issueCsrfToken(res), user: userResponse(user) } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка входа' });
  }
};

// POST /auth/refresh — читает refresh из httpOnly-cookie, выдаёт НОВЫЙ access.
// Access истёк → фронт дёргает refresh → если refresh валиден, отдаём свежий access
// (в теле, фронт кладёт в localStorage) + продлеваем refresh-cookie → фронт повторяет запрос.
const refresh = async (req, res) => {
  try {
    // 1) достаём refresh-токен из httpOnly-cookie
    const refreshToken = req.cookies?.[REFRESH_COOKIE];
    if (!refreshToken) return res.status(401).json({ error: 'Нет refresh-токена' });

    // 2) проверяем его подпись/срок
    let payload;
    try {
      payload = jwt.verify(refreshToken, REFRESH_SECRET);
    } catch {
      return res.status(401).json({ error: 'Refresh-токен недействителен' });
    }
    if (payload.type !== 'refresh') return res.status(401).json({ error: 'Неверный тип токена' });

    const user = await User.findByPk(payload.id, { attributes: ['id', 'role', 'passwordChangedAt'] });
    if (!user) return res.status(401).json({ error: 'Пользователь не найден' });

    // Токены, выданные до последней смены пароля, считаются отозванными:
    // сменил пароль → украденный 30-дневный refresh перестаёт работать.
    if (user.passwordChangedAt && payload.iat * 1000 < new Date(user.passwordChangedAt).getTime()) {
      return res.status(401).json({ error: 'Сессия устарела, войдите заново', code: 'SESSION_EXPIRED' });
    }

    // 3) генерим НОВЫЙ access-токен (то же, что при login) — вернём его в теле
    const accessToken = signToken(user);
    // 4) продлеваем refresh-cookie (скользящее окно) — активный юзер не разлогинится через 30д
    setRefreshCookie(res, user);
    setAccessCookie(res, accessToken);

    res.json({ data: { token: accessToken, csrfToken: issueCsrfToken(res) } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка обновления токена' });
  }
};

// POST /auth/logout — гасит refresh и access httpOnly-cookie.
const logout = (req, res) => {
  res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOpts, maxAge: undefined });
  res.clearCookie(ACCESS_COOKIE,  { ...accessCookieOpts,  maxAge: undefined });
  clearCsrfToken(res);
  res.json({ data: { message: 'Выход выполнен' } });
};

const me = async (req, res) => {
  try {
    const user = await User.findByPk(req.user.id, {
      attributes: [
        'id', 'name', 'username', 'email', 'role', 'plan', 'currency', 'emailVerified',
        'avatar', 'coverImage', 'bio',
        'socialTelegram', 'socialWhatsApp', 'socialLinkedIn', 'socialInstagram', 'phone',
        'languages', 'paymentDetails', 'contentLanguage', 'tourSeen',
      ],
    });
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    // Перевыдаём CSRF-токен: /auth/me зовётся при загрузке приложения, поэтому сессия,
    // открытая до появления защиты, получит токен на первом же заходе, а не через 7 дней.
    res.json({ data: user, csrfToken: issueCsrfToken(res) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения профиля' });
  }
};

const registerTeacher = async (req, res) => {
  try {
    // Формат/required/нормализация email — в schemas/auth.schema.js (validate в роуте)
    const { name, email, password } = req.body;

    const check = await validateEmail(email);
    if (!check.valid) return res.status(400).json({ error: check.reason, code: check.code });

    const existing = await User.findOne({ where: { email } });
    if (existing) {
      return res.status(400).json({ error: 'Аккаунт с таким email уже существует', code: 'EMAIL_TAKEN' });
    }

    const user  = await createUserWithVerification({ name, email, password, role: 'teacher', lang: reqLang(req), source: req.body.ref });
    // Преподавателя мог позвать его ученик — связываем карточку с новым аккаунтом
    await acceptInviteToken(user, req.body.invite);
    const token = signToken(user);
    setRefreshCookie(res, user);
    setAccessCookie(res, token);
    res.status(201).json({ data: { token, csrfToken: issueCsrfToken(res), user: userResponse(user) } });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') {
      return res.status(400).json({ error: 'Аккаунт с таким email уже существует', code: 'EMAIL_TAKEN' });
    }
    console.error(err);
    res.status(500).json({ error: 'Ошибка регистрации учителя' });
  }
};

// Подтверждение email по токену из письма
const verifyEmail = async (req, res) => {
  try {
    const { token } = req.query;
    if (!token) return res.status(400).json({ error: 'Токен обязателен' });

    const user = await User.findOne({ where: { emailVerificationToken: token } });
    if (!user) return res.status(400).json({ error: 'Неверный или устаревший токен', code: 'LINK_INVALID' });

    if (user.emailVerified) {
      return res.json({ data: { message: 'Email уже подтверждён', alreadyVerified: true } });
    }

    if (user.emailVerificationExpiresAt && new Date(user.emailVerificationExpiresAt) < new Date()) {
      return res.status(400).json({ error: 'Срок действия ссылки истёк. Запросите новое письмо.', code: 'LINK_EXPIRED' });
    }

    await user.update({
      emailVerified: true,
      emailVerificationToken: null,
      emailVerificationExpiresAt: null,
    });

    res.json({ data: { message: 'Email подтверждён' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка подтверждения email' });
  }
};

// Повторная отправка письма (требует auth)
const resendVerification = async (req, res) => {
  try {
    const user = await User.findByPk(req.user.id);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    if (user.emailVerified) return res.status(400).json({ error: 'Email уже подтверждён', code: 'EMAIL_ALREADY_VERIFIED' });

    const { token, expiresAt } = generateVerificationToken();
    await user.update({
      emailVerificationToken: token,
      emailVerificationExpiresAt: expiresAt,
    });

    await sendVerificationEmail(user.email, user.name, token, reqLang(req) || user.uiLanguage);
    res.json({ data: { message: 'Письмо отправлено' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка отправки письма' });
  }
};

const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body; // required/min 6 — в changePasswordSchema

    const user = await User.findByPk(req.user.id);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) return res.status(400).json({ error: 'Текущий пароль неверен', code: 'WRONG_PASSWORD' });

    const hash = await bcrypt.hash(newPassword, 10);
    await user.update({ password: hash, passwordChangedAt: new Date() });

    res.json({ data: { message: 'Пароль изменён' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка смены пароля' });
  }
};

// Токен сброса пароля живёт 1 час (короче verify — чувствительнее)
const generateResetToken = () => ({
  token:     crypto.randomBytes(32).toString('hex'),
  expiresAt: new Date(Date.now() + 60 * 60 * 1000),
});

// POST /auth/forgot-password — запрос ссылки на сброс.
// Всегда 200 (не палим, существует ли email). Письмо — best-effort.
const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body; // нормализован схемой
    const user = await User.findOne({ where: { email } });

    if (user) {
      const { token, expiresAt } = generateResetToken();
      await user.update({ passwordResetToken: token, passwordResetExpiresAt: expiresAt });
      try {
        await sendPasswordResetEmail(user.email, user.name, token, reqLang(req) || user.uiLanguage);
      } catch (mailErr) {
        console.error('Не удалось отправить письмо сброса:', mailErr);
        // не раскрываем ошибку клиенту — отвечаем как обычно
      }
    }

    res.json({ data: { message: 'Если такой email зарегистрирован — мы отправили ссылку для сброса.' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка запроса сброса пароля' });
  }
};

// POST /auth/reset-password — задать новый пароль по токену из письма
const resetPassword = async (req, res) => {
  try {
    const { token, password } = req.body;

    const user = await User.findOne({ where: { passwordResetToken: token } });
    if (!user) return res.status(400).json({ error: 'Неверная или устаревшая ссылка', code: 'LINK_INVALID' });

    if (user.passwordResetExpiresAt && new Date(user.passwordResetExpiresAt) < new Date()) {
      return res.status(400).json({ error: 'Срок действия ссылки истёк. Запросите новую.', code: 'LINK_EXPIRED' });
    }

    const hash = await bcrypt.hash(password, 10);
    await user.update({
      password: hash,
      passwordChangedAt: new Date(),
      passwordResetToken: null,
      passwordResetExpiresAt: null,
    });

    res.json({ data: { message: 'Пароль обновлён. Теперь войдите с новым паролем.' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сброса пароля' });
  }
};

module.exports = {
  register, registerTeacher, login, me, refresh, logout,
  verifyEmail, resendVerification, changePassword,
  forgotPassword, resetPassword,
};
