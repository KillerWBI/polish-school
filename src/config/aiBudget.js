// Сколько платного ИИ пользователь может потратить за календарный месяц — по формуле от цены тарифа.
// Подписка должна оставаться в плюсе: на ИИ уходит только доля того, что остаётся после комиссии Paddle.
//
//   бюджет = (цена × (1 − 5 %) − $0.50) × 30 %
//   basic $1.99 → $0.42 · pro $3.99 → $0.99 · school $7.99 → $2.13
//
// ⚠️ Поменяли цену тарифа в Paddle — поменяйте её и здесь. Без правки кода: переменная Railway
// PLAN_PRICE_BASIC / PLAN_PRICE_PRO / PLAN_PRICE_SCHOOL (например 4.99) — бюджет пересчитается сам.
const { UNLIMITED } = require('./planLimits');

// Цены тарифов в $ за месяц — должны совпадать с ценами в Paddle
const PLAN_PRICE_USD = { free: 0, basic: 1.99, pro: 3.99, school: 7.99 };

// Комиссия Paddle с каждого платежа: 5 % + $0.50
const PADDLE_FEE_SHARE = 0.05;
const PADDLE_FEE_FIXED = 0.5;

// Доля чистой выручки, которую отдаём на платный ИИ. Остальное — прибыль и серверы.
const AI_SHARE = 0.3;

// У бесплатного тарифа цены нет — даём немного на запасной канал, когда бесплатный Groq перегружен
// (≈30 тестов на gpt-oss через OpenRouter). Сильная модель бесплатному тарифу не положена вовсе.
const FREE_BUDGET_USD = 0.02;

const planPrice = (plan) => {
  const fromEnv = Number(process.env[`PLAN_PRICE_${String(plan).toUpperCase()}`]);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : (PLAN_PRICE_USD[plan] ?? 0);
};

// Что остаётся с одного месячного платежа после комиссии Paddle
const planNet = (plan) => {
  const price = planPrice(plan);
  return price ? Math.max(0, price * (1 - PADDLE_FEE_SHARE) - PADDLE_FEE_FIXED) : 0;
};

// Месячный бюджет платного ИИ в $. Админ (тестирует платформу) — без потолка.
const monthlyAiBudget = (plan) => {
  if (plan === UNLIMITED) return Infinity;
  return planPrice(plan) ? planNet(plan) * AI_SHARE : FREE_BUDGET_USD;
};

// account — { paid, budget, spent } (utils/aiLimit.aiAccount) или null, если платить некому.
// Хватит ли остатка месячного бюджета на вызов стоимостью cost
const canAfford = (account, cost) => Boolean(account) && account.spent + cost <= account.budget;
// Сильная модель — только платному тарифу и только в пределах бюджета
const canUsePremium = (account, cost) => Boolean(account?.paid) && canAfford(account, cost);

module.exports = { monthlyAiBudget, planPrice, planNet, canAfford, canUsePremium, AI_SHARE };
