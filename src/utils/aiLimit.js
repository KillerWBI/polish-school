const { Op } = require('sequelize');
const { User, AiUsageLog } = require('../models');
const { limitsFor, UNLIMITED } = require('../config/planLimits');
const { monthlyAiBudget, planPrice } = require('../config/aiBudget');

const today = () => new Date().toISOString().slice(0, 10);

// Админ тестирует платформу без лимитов — в том числе ИИ.
const planOfUser = (user) => (user?.role === 'admin' ? UNLIMITED : user?.plan);

// Списать 1 ИИ-запрос из дневного лимита пользователя. { ok, limit, used, remaining }.
const consumeAi = async (userId, role) => {
  const user = await User.findByPk(userId, { attributes: ['id', 'role', 'plan', 'aiUsageDate', 'aiUsageCount'] });
  if (!user) return { ok: false, limit: 0, used: 0, remaining: 0 };
  const d = today();
  const used = user.aiUsageDate === d ? (user.aiUsageCount || 0) : 0;
  const limit = limitsFor(role, planOfUser(user)).aiPerDay;
  if (used >= limit) return { ok: false, limit, used, remaining: 0 };
  await user.update({ aiUsageDate: d, aiUsageCount: used + 1 });
  return { ok: true, limit, used: used + 1, remaining: limit - used - 1 };
};

// Списать и, если лимит исчерпан, отправить 429. Возвращает true, если исчерпан (вызывающий делает return).
const enforceAi = async (res, userId, role) => {
  const r = await consumeAi(userId, role);
  if (!r.ok) {
    res.status(429).json({
      error: `Дневной лимит ИИ-запросов исчерпан (${r.limit} в день). Вернитесь завтра или перейдите на тариф выше.`,
      code: 'AI_LIMIT', limit: r.limit,
    });
    return true;
  }
  return false;
};

// Текущий остаток без списания (для показа на фронте).
const aiUsage = async (userId, role) => {
  const user = await User.findByPk(userId, { attributes: ['role', 'plan', 'aiUsageDate', 'aiUsageCount'] });
  const used = user?.aiUsageDate === today() ? (user.aiUsageCount || 0) : 0;
  const limit = limitsFor(role, planOfUser(user)).aiPerDay;
  return { used, limit, remaining: Math.max(0, limit - used) };
};

// Начало текущего календарного месяца (UTC) — с него считается расход платного ИИ
const monthStart = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};

// Платный ИИ пользователя в этом месяце: { plan, paid, budget, spent } в $.
// null — платить некому (вызов без пользователя): тогда только бесплатный Groq.
const aiAccount = async (userId) => {
  if (!userId) return null;
  const user = await User.findByPk(userId, { attributes: ['role', 'plan'] });
  if (!user) return null;
  const plan = planOfUser(user);
  const spent = Number(await AiUsageLog.sum('costUsd', {
    where: { userId, createdAt: { [Op.gte]: monthStart() } },
  })) || 0;
  return { plan, paid: plan === UNLIMITED || planPrice(plan) > 0, budget: monthlyAiBudget(plan), spent };
};

// Записать вызов ИИ. Без await у вызывающего: учёт не должен замедлять ответ или ронять запрос.
const logAiUsage = (row) => {
  AiUsageLog.create(row).catch((e) => console.warn('[ai] учёт расхода не записан:', e.message));
};

module.exports = { consumeAi, enforceAi, aiUsage, aiAccount, logAiUsage, monthStart };
