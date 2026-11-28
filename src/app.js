const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const app = express();

// За обратным прокси (Railway/Vercel) доверяем ПЕРВОМУ хопу — чтобы express-rate-limit
// видел реальный IP клиента из X-Forwarded-For (иначе ValidationError на каждый запрос).
// Только первый хоп (не `true`), чтобы клиент не мог подделать IP и обойти лимиты.
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

// Безопасные заголовки (CSP/HSTS/X-Frame и т.д.)
app.use(helmet());

// CORS — в production по списку CLIENT_URL (можно несколько через запятую),
// в dev принимаем любой localhost:* (Vite прыгает на 5174/5175/... если 5173 занят).
// Хвостовой слэш нормализуется с обеих сторон — частый источник «Не разрешено CORS».
const isDev = process.env.NODE_ENV !== 'production';
const stripSlash = (s) => (s || '').replace(/\/+$/, '');
const allowedOrigins = (process.env.CLIENT_URL || '')
  .split(',')
  .map((s) => stripSlash(s.trim()))
  .filter(Boolean);
app.use(cors({
  origin: (origin, cb) => {
    // Запросы без origin (Postman, curl, server-to-server) — разрешаем
    if (!origin) return cb(null, true);
    if (isDev && /^http:\/\/localhost:\d+$/.test(origin)) return cb(null, true);
    if (allowedOrigins.includes(stripSlash(origin))) return cb(null, true);
    // Чужой origin (боты/сканеры публичного API): не бросаем Error (иначе Sentry спамит
    // логи на каждый запрос) — просто не отдаём CORS-заголовки, браузер сам заблокирует.
    cb(null, false);
  },
  credentials: true,
}));

// Paddle webhook — тело нужно RAW (для проверки подписи), поэтому ДО express.json
app.post('/api/v1/billing/webhook',
  express.raw({ type: '*/*', limit: '512kb' }),
  require('./controllers/billing.controller').webhook);

// Ограничиваем размер JSON-payload (materials/lessonLink — обычно мелкие)
app.use(express.json({ limit: '256kb' }));

// Парсинг cookie (refresh-токен лежит в httpOnly-cookie)
app.use(cookieParser());

// Лимитеры — только в production. В dev мешают итерации (hot-reload + дашборд
// легко выбирают 300/15мин, после чего 429 прилетает и на /auth/login).
const skipInDev = () => process.env.NODE_ENV !== 'production';

// Брут-форс на логин (20 попыток / 15 мин)
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInDev,
  message: { error: 'Слишком много попыток входа. Попробуйте через 15 минут.', code: 'RATE_LIMIT' },
});
app.use('/api/v1/auth/login', loginLimiter);

// Защита от массовой регистрации (5 / 15 мин на IP)
const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInDev,
  message: { error: 'Слишком много попыток регистрации. Попробуйте позже.', code: 'RATE_LIMIT' },
});
app.use('/api/v1/auth/register',         registerLimiter);
app.use('/api/v1/auth/register-teacher', registerLimiter);

// Защита от брутфорса токенов верификации (10 попыток / 15 мин на IP)
const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInDev,
  message: { error: 'Слишком много попыток. Попробуйте через 15 минут.', code: 'RATE_LIMIT' },
});
app.use('/api/v1/auth/verify-email',       verifyLimiter);
app.use('/api/v1/auth/resend-verification', verifyLimiter);
app.use('/api/v1/auth/forgot-password',    verifyLimiter); // защита от спама письмами сброса
app.use('/api/v1/auth/reset-password',     verifyLimiter); // защита от перебора токена

// Лимит на запись оплаты и сдачу ДЗ — предотвращаем двойной submit и spam
const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInDev,
  message: { error: 'Слишком много запросов. Подождите минуту.', code: 'RATE_LIMIT' },
});
app.use('/api/v1/payments/record',    writeLimiter);
app.use('/api/v1/attendance/confirm', writeLimiter);

// Анти-всплеск на AI-эндпоинтах — middleware/aiRateLimit.js, вешается точечно на роуты,
// которые реально дёргают провайдера (не на весь префикс: повторение карточек и сохранение
// результатов идут теми же путями и под лимит попадать не должны).

// Защита от спама обращениями в поддержку (публичная форма, 3 / час на IP)
const supportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInDev,
  message: { error: 'Слишком много обращений. Попробуйте позже.', code: 'RATE_LIMIT' },
});
app.use('/api/v1/support/ticket', supportLimiter);

// Мониторинг / health check
app.get('/health', (req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

// Общий лимитер на весь API (защита от абуза/DoS сверх точечных auth-лимитов).
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000, // SPA делает много запросов на страницу; 300 упирался у активного пользователя
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInDev,
  message: { error: 'Слишком много запросов. Попробуйте позже.', code: 'RATE_LIMIT' },
});
app.use('/api/v1', apiLimiter);

// CSRF на все мутирующие запросы API (см. middleware/csrf.js — почему double-submit
// с токеном в теле ответа, а не в читаемой cookie)
app.use('/api/v1', require('./middleware/csrf').csrf);

// Роуты
app.use('/api/v1/dashboard',          require('./routes/dashboard.routes'));
app.use('/api/v1/analytics',          require('./routes/analytics.routes'));
app.use('/api/v1/auth',               require('./routes/auth.routes'));
app.use('/api/v1/users',              require('./routes/user.routes'));
app.use('/api/v1/groups',             require('./routes/group.routes'));
app.use('/api/v1/lessons',            require('./routes/lesson.routes'));
app.use('/api/v1/individual-courses', require('./routes/individualCourse.routes'));
app.use('/api/v1/individual-lessons', require('./routes/individualLesson.routes'));
app.use('/api/v1/homework',           require('./routes/homework.routes'));
app.use('/api/v1/attendance',         require('./routes/attendance.routes'));
app.use('/api/v1/payments',           require('./routes/payment.routes'));
app.use('/api/v1/invitations',        require('./routes/invitation.routes'));
app.use('/api/v1/students',           require('./routes/student.routes'));
app.use('/api/v1/ai',                 require('./routes/ai.routes'));
app.use('/api/v1/quizzes',            require('./routes/quiz.routes'));
app.use('/api/v1/admin',              require('./routes/admin.routes'));
app.use('/api/v1/support',            require('./routes/support.routes'));
app.use('/api/v1/vocab',              require('./routes/vocab.routes'));
app.use('/api/v1/my-lessons',         require('./routes/studentLessonLog.routes'));
app.use('/api/v1/student-teachers',   require('./routes/studentTeacher.routes'));
app.use('/api/v1/invoices',           require('./routes/invoice.routes'));
app.use('/api/v1/push',               require('./routes/push.routes'));
app.use('/api/v1/notes',              require('./routes/studentNote.routes'));
app.use('/api/v1/materials',          require('./routes/materials.routes'));
app.use('/api/v1/notifications',      require('./routes/notification.routes'));
app.use('/api/v1/topics',             require('./routes/topic.routes'));
app.use('/api/v1/study',              require('./routes/study.routes'));
app.use('/api/v1/billing',            require('./routes/billing.routes'));
app.use('/api/v1/calendar',           require('./routes/calendar.routes'));

// Глобальный обработчик ошибок
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

module.exports = app;
