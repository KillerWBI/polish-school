const { User, Student, IndividualLesson } = require('../models');
const { Op } = require('sequelize');
const sequelize = require('../config/database');
const { UNLIMITED } = require('../config/planLimits');
const { monthlyAiBudget, planPrice, planNet, AI_SHARE } = require('../config/aiBudget');
const { monthStart } = require('../utils/aiLimit');

// Демо-данные seed-demo.js — их удаляет `node seed-demo.js --clean`
const DEMO_EMAIL = '%@linguaflow.demo';
// Искусственные аккаунты: демо + e2e/ручные тесты. Домены служебные, настоящей почты на них не бывает.
// В списки и цифры админки не входят.
const FAKE_EMAILS = [DEMO_EMAIL, '%@example.com', '%@test.local'];
const REAL_EMAIL = { [Op.and]: FAKE_EMAILS.map((p) => ({ [Op.notILike]: p })) };
const PLANS = ['free', 'basic', 'pro', 'school'];

// GET /admin/stats — сводка по платформе для владельца.
// Люди — только настоящие (без демо-аккаунтов и самого админа). Деньги — только подписки Paddle:
// оплаты занятий ученики платят своим учителям, выручкой платформы они не являются.
const getStats = async (req, res) => {
  try {
    const [[counts], paying, [ai], demoUsers, sources] = await Promise.all([
      sequelize.query(
        `WITH real AS (
           SELECT id, role, "createdAt" FROM "Users"
            WHERE active AND role <> 'admin' AND email NOT ILIKE ALL (ARRAY[:fake])
         )
         SELECT
           COUNT(*) FILTER (WHERE role = 'teacher')::int AS teachers,
           COUNT(*) FILTER (WHERE role = 'student')::int AS students,
           COUNT(*) FILTER (WHERE "createdAt" > now() - interval '30 days')::int AS "new30",
           (SELECT COUNT(*) FROM "Groups" WHERE "teacherId" IN (SELECT id FROM real))::int AS groups,
           ((SELECT COUNT(*) FROM "Lessons" l JOIN "Groups" g ON g.id = l."groupId"
              WHERE g."teacherId" IN (SELECT id FROM real))
            + (SELECT COUNT(*) FROM "IndividualLessons" WHERE "teacherId" IN (SELECT id FROM real)))::int AS lessons,
           (SELECT COUNT(*) FROM "Topics" WHERE "userId" IN (SELECT id FROM real))::int AS tracks
         FROM real`,
        { replacements: { fake: FAKE_EMAILS }, type: sequelize.QueryTypes.SELECT },
      ),
      // Демо-учитель держит подписку из песочницы Paddle (тест 2026-07) — это не деньги
      User.count({ where: { subscriptionStatus: 'active', role: { [Op.ne]: 'admin' }, email: REAL_EMAIL }, group: ['plan'] }),
      sequelize.query(
        'SELECT COALESCE(SUM("costUsd"), 0)::float AS spent, COUNT(*)::int AS calls FROM "AiUsageLogs" WHERE "createdAt" >= :since',
        { replacements: { since: monthStart() }, type: sequelize.QueryTypes.SELECT },
      ),
      User.count({ where: { email: { [Op.iLike]: DEMO_EMAIL } } }),
      // Откуда пришли: учителя, из них добавившие хотя бы одного ученика (начали работать), ученики.
      // NULL — набрал адрес сам или источник неизвестен (регистрации до 2026-12-11 тоже здесь).
      sequelize.query(
        `SELECT "signupSource" AS source,
                COUNT(*) FILTER (WHERE role = 'teacher')::int AS teachers,
                COUNT(*) FILTER (WHERE role = 'teacher'
                  AND EXISTS (SELECT 1 FROM "Students" s WHERE s."teacherId" = u.id))::int AS "teachersActive",
                COUNT(*) FILTER (WHERE role = 'student')::int AS students
           FROM "Users" u
          WHERE active AND role <> 'admin' AND email NOT ILIKE ALL (ARRAY[:fake])
          GROUP BY "signupSource"
          ORDER BY COUNT(*) DESC
          LIMIT 30`,
        { replacements: { fake: FAKE_EMAILS }, type: sequelize.QueryTypes.SELECT },
      ),
    ]);

    // Цены — из config/aiBudget (меняются там или переменными Railway PLAN_PRICE_*)
    const plans = PLANS.map((plan) => ({
      plan,
      price: planPrice(plan),
      paying: paying.find((p) => p.plan === plan)?.count || 0,
    }));
    const subscriptions = {
      paying: plans.reduce((n, p) => n + p.paying, 0),
      mrrGross: plans.reduce((n, p) => n + p.paying * p.price, 0),
      mrrNet: plans.reduce((n, p) => n + p.paying * planNet(p.plan), 0),
    };

    res.json({
      data: {
        users: { teachers: counts.teachers, students: counts.students, new30: counts.new30 },
        activity: { groups: counts.groups, lessons: counts.lessons, tracks: counts.tracks },
        subscriptions,
        plans,
        ai: { spent: ai.spent, calls: ai.calls },
        demoUsers,
        sources,
      },
    });
  } catch (e) {
    console.error('admin.getStats:', e);
    res.status(500).json({ error: 'Ошибка получения статистики' });
  }
};

// GET /admin/teachers — список всех учителей с KPI
const getTeachers = async (req, res) => {
  try {
    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 20);
    const offset = (page - 1) * limit;

    const { count, rows } = await User.findAndCountAll({
      where: { role: 'teacher', email: REAL_EMAIL },
      attributes: ['id', 'name', 'email', 'username', 'plan', 'active', 'createdAt', 'emailVerified'],
      order: [['createdAt', 'DESC']],
      limit,
      offset,
    });

    res.json({
      data: rows,
      meta: { total: count, page, limit, pages: Math.ceil(count / limit) },
    });
  } catch (e) {
    console.error('admin.getTeachers:', e);
    res.status(500).json({ error: 'Ошибка получения списка учителей' });
  }
};

// GET /admin/users — настоящие пользователи (без демо и тестовых) с фильтрацией по роли
const getUsers = async (req, res) => {
  try {
    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 20);
    const offset = (page - 1) * limit;

    const where = { email: REAL_EMAIL };
    if (req.query.role) where.role = req.query.role;
    if (req.query.active !== undefined) where.active = req.query.active === 'true';
    const q = String(req.query.q || '').trim().slice(0, 100);
    if (q) {
      const like = { [Op.iLike]: `%${q}%` };
      where[Op.or] = [{ name: like }, { email: like }, { username: like }];
    }

    const { count, rows } = await User.findAndCountAll({
      where,
      attributes: ['id', 'name', 'email', 'username', 'role', 'plan', 'subscriptionStatus', 'active', 'createdAt', 'emailVerified'],
      order: [['createdAt', 'DESC']],
      limit,
      offset,
    });

    res.json({
      data: rows,
      meta: { total: count, page, limit, pages: Math.ceil(count / limit) },
    });
  } catch (e) {
    console.error('admin.getUsers:', e);
    res.status(500).json({ error: 'Ошибка получения списка пользователей' });
  }
};

// PATCH /admin/users/:id/deactivate — деактивировать аккаунт
const deactivateUser = async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id, { attributes: ['id', 'role', 'active'] });
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    if (user.role === 'admin') return res.status(400).json({ error: 'Нельзя деактивировать администратора' });

    await user.update({ active: false });
    res.json({ data: { id: user.id, active: false } });
  } catch (e) {
    console.error('admin.deactivateUser:', e);
    res.status(500).json({ error: 'Ошибка деактивации' });
  }
};

// PATCH /admin/users/:id/activate — восстановить аккаунт
const activateUser = async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id, { attributes: ['id', 'active'] });
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

    await user.update({ active: true });
    res.json({ data: { id: user.id, active: true } });
  } catch (e) {
    console.error('admin.activateUser:', e);
    res.status(500).json({ error: 'Ошибка активации' });
  }
};

// PATCH /admin/users/:id/role — учитель ↔ ученик.
// Админ ровно один — тот, чей email в ADMIN_EMAIL (index.js при старте снимает роль у остальных),
// поэтому роль admin не выдаётся и не снимается отсюда.
const setUserRole = async (req, res) => {
  try {
    const { role } = req.body;
    if (!['teacher', 'student'].includes(role)) {
      return res.status(400).json({ error: 'Допустимые роли: teacher, student. Администратор задаётся переменной ADMIN_EMAIL' });
    }
    const user = await User.findByPk(req.params.id, { attributes: ['id', 'role'] });
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    if (user.role === 'admin') return res.status(400).json({ error: 'Роль администратора меняется только через ADMIN_EMAIL' });

    await user.update({ role });
    res.json({ data: { id: user.id, role } });
  } catch (e) {
    console.error('admin.setUserRole:', e);
    res.status(500).json({ error: 'Ошибка изменения роли' });
  }
};

// PATCH /admin/users/:id/plan — изменить тариф учителя
const setUserPlan = async (req, res) => {
  try {
    const { plan } = req.body;
    if (!['free', 'basic', 'pro', 'school'].includes(plan)) {
      return res.status(400).json({ error: 'Недопустимый тариф' });
    }
    const user = await User.findByPk(req.params.id, { attributes: ['id', 'role', 'plan'] });
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

    await user.update({ plan });
    res.json({ data: { id: user.id, plan } });
  } catch (e) {
    console.error('admin.setUserPlan:', e);
    res.status(500).json({ error: 'Ошибка изменения тарифа' });
  }
};

// GET /admin/ai-usage — расход ИИ за текущий месяц против выручки подписок: окупаются ли тарифы.
// Выручка — только по активным подпискам Paddle: тариф, выданный вручную из админки, денег не приносит.
const getAiUsage = async (req, res) => {
  try {
    const since = monthStart();
    const [rows, paying] = await Promise.all([
      sequelize.query(
        `SELECT l."userId", u.name, u.email, u.role, u.plan,
                SUM(l."costUsd")::float AS spent,
                COUNT(*)::int AS calls,
                COUNT(*) FILTER (WHERE l.tier = 'premium')::int AS "premiumCalls",
                COUNT(*) FILTER (WHERE l.tier = 'standard' AND l.provider = 'openrouter')::int AS "fallbackCalls"
           FROM "AiUsageLogs" l LEFT JOIN "Users" u ON u.id = l."userId"
          WHERE l."createdAt" >= :since
          GROUP BY l."userId", u.id
          ORDER BY spent DESC, calls DESC`,
        { replacements: { since }, type: sequelize.QueryTypes.SELECT },
      ),
      User.count({ where: { subscriptionStatus: 'active', role: { [Op.ne]: 'admin' }, email: REAL_EMAIL }, group: ['plan'] }),
    ]);

    const payingOf = (plan) => paying.find((p) => p.plan === plan)?.count || 0;
    const plans = PLANS.map((plan) => {
      const users = rows.filter((r) => r.plan === plan && r.role !== 'admin');
      const revenueNet = payingOf(plan) * planNet(plan);
      const spent = users.reduce((n, r) => n + r.spent, 0);
      return { plan, price: planPrice(plan), budget: monthlyAiBudget(plan), paying: payingOf(plan), revenueNet, spent, margin: revenueNet - spent };
    });
    const sum = (key) => rows.reduce((n, r) => n + r[key], 0);
    const revenueNet = plans.reduce((n, p) => n + p.revenueNet, 0);

    res.json({
      data: {
        since,
        aiShare: AI_SHARE,
        plans,
        totals: {
          spent: sum('spent'), calls: sum('calls'), premiumCalls: sum('premiumCalls'), fallbackCalls: sum('fallbackCalls'),
          revenueNet, margin: revenueNet - sum('spent'),
        },
        // Infinity в JSON не передаётся — бюджет админа отдаём как null («без потолка»)
        top: rows.slice(0, 20).map((r) => {
          const budget = monthlyAiBudget(r.role === 'admin' ? UNLIMITED : r.plan);
          return { ...r, budget: Number.isFinite(budget) ? budget : null };
        }),
      },
    });
  } catch (e) {
    console.error('admin.getAiUsage:', e);
    res.status(500).json({ error: 'Ошибка получения расходов ИИ' });
  }
};

module.exports = { getAiUsage, getStats, getTeachers, getUsers, deactivateUser, activateUser, setUserPlan, setUserRole };
