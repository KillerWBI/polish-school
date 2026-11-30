const { User, Student, Group, Lesson, IndividualLesson, PaymentRecord } = require('../models');
const { Op } = require('sequelize');
const sequelize = require('../config/database');
const { UNLIMITED } = require('../config/planLimits');
const { monthlyAiBudget, planPrice, planNet, AI_SHARE } = require('../config/aiBudget');
const { monthStart } = require('../utils/aiLimit');

// GET /admin/stats — сводка по платформе
const getStats = async (req, res) => {
  try {
    const [teachers, students, groups, lessons, revenue] = await Promise.all([
      User.count({ where: { role: 'teacher', active: true } }),
      User.count({ where: { role: 'student', active: true } }),
      Group.count(),
      Lesson.count(),
      PaymentRecord.sum('amount', { where: { status: 'approved' } }),
    ]);
    res.json({
      data: {
        teachers,
        students,
        groups,
        lessons,
        revenue: parseFloat(revenue) || 0,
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
      where: { role: 'teacher' },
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

// GET /admin/users — все пользователи с фильтрацией по роли
const getUsers = async (req, res) => {
  try {
    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 20);
    const offset = (page - 1) * limit;

    const where = {};
    if (req.query.role) where.role = req.query.role;
    if (req.query.active !== undefined) where.active = req.query.active === 'true';

    const { count, rows } = await User.findAndCountAll({
      where,
      attributes: ['id', 'name', 'email', 'username', 'role', 'plan', 'active', 'createdAt', 'emailVerified'],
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

// PATCH /admin/users/:id/role — изменить роль пользователя (включая повышение в admin)
const setUserRole = async (req, res) => {
  try {
    const { role } = req.body;
    if (!['teacher', 'student', 'admin'].includes(role)) {
      return res.status(400).json({ error: 'Допустимые роли: teacher, student, admin' });
    }
    // Нельзя понизить самого себя — защита от случайного самоудаления прав
    if (req.params.id === req.user.id && role !== 'admin') {
      return res.status(400).json({ error: 'Нельзя снять с себя роль admin' });
    }
    const user = await User.findByPk(req.params.id, { attributes: ['id', 'role'] });
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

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
const PLANS = ['free', 'basic', 'pro', 'school'];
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
      User.count({ where: { subscriptionStatus: 'active' }, group: ['plan'] }),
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
