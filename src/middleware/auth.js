const jwt = require('jsonwebtoken');
const { User } = require('../models');
const { LANGS } = require('../utils/notifyText');

// Проверяет JWT и убеждается, что аккаунт не деактивирован администратором.
// Добавляет req.user = { id, role }
// Читает токен из httpOnly-cookie access_token (приоритет) или Bearer-заголовка (fallback).
const auth = async (req, res, next) => {
  const cookieToken = req.cookies?.access_token;
  const header = req.headers.authorization;

  if (!cookieToken && (!header || !header.startsWith('Bearer '))) {
    return res.status(401).json({ error: 'Токен не предоставлен' });
  }

  const token = cookieToken || header.slice(7);
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Токен недействителен' });
  }

  // Проверяем active в БД — деактивация вступает в силу немедленно
  try {
    const user = await User.findByPk(payload.id, { attributes: ['id', 'role', 'active', 'contentLanguage', 'uiLanguage'] });
    if (!user || !user.active) {
      return res.status(401).json({ error: 'Аккаунт деактивирован' });
    }
    // Запоминаем язык интерфейса — на нём уходят push-уведомления. Пишем только при смене.
    const uiLang = String(req.headers['x-lang'] || '').slice(0, 2).toLowerCase();
    if (LANGS.includes(uiLang) && uiLang !== user.uiLanguage) {
      User.update({ uiLanguage: uiLang }, { where: { id: user.id } }).catch(() => {});
    }
    // contentLanguage — язык ответов ИИ (utils/aiLanguage.langCodeOf)
    req.user = { id: user.id, role: user.role, contentLanguage: user.contentLanguage };
    // Админ работает в кабинете учителя или ученика (для тестирования). Режим выбирается
    // на фронте и приходит заголовком X-Act-As; в БД роль остаётся 'admin'.
    if (user.role === 'admin') {
      req.user = { ...req.user, role: req.headers['x-act-as'] === 'student' ? 'student' : 'teacher', isAdmin: true };
    }
    next();
  } catch (e) {
    return res.status(500).json({ error: 'Ошибка проверки аккаунта' });
  }
};

module.exports = auth;
