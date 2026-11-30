// Платные модели (OpenRouter) и их цены. Бесплатный Groq настраивается в services/aiQuiz.js.
//   fallback — та же gpt-oss-120b, что на Groq: отвечает, когда бесплатный Groq перегружен (429)
//   premium  — сильная модель для задач, где ошибка дорога (сложный тест, проверка ответов, теория)
// Оба на одном ключе OpenRouter: AI_PREMIUM_API_KEY (только в переменных Railway). Без ключа платных
// уровней нет — всё идёт через Groq, как раньше.
const OPENROUTER_URL = 'https://openrouter.ai/api/v1';

const paidProvider = (model) => ({
  baseUrl: process.env.AI_PREMIUM_BASE_URL || OPENROUTER_URL,
  apiKey: process.env.AI_PREMIUM_API_KEY,
  model,
});
const premiumProvider  = () => paidProvider(process.env.AI_PREMIUM_MODEL || 'anthropic/claude-sonnet-5.5');
const fallbackProvider = () => paidProvider(process.env.AI_FALLBACK_MODEL || 'openai/gpt-oss-120b');

// $ за 1 млн токенов [вход, выход] — с openrouter.ai/api/v1/models, 2026-11-29
const PRICE_PER_M = {
  'openai/gpt-oss-120b':         [0.05, 0.25],
  'anthropic/claude-haiku-5.5':  [0.10, 0.50],
  'anthropic/claude-sonnet-5.5': [2.00, 10.00],
};
// Модели нет в таблице (сменили в env) — считаем по самой дорогой: бюджет лучше недорасходовать
const MAX_PRICE = [2.00, 10.00];

// OpenRouter берёт 5,5 % при пополнении баланса — каждый токен на столько дороже
const OPENROUTER_FEE = 0.055;

const costUsd = (model, inputTokens, outputTokens) => {
  const [inP, outP] = PRICE_PER_M[model] || MAX_PRICE;
  return ((inputTokens * inP + outputTokens * outP) / 1e6) * (1 + OPENROUTER_FEE);
};

// Фактическая цена ответа: OpenRouter сам пишет её в usage.cost, нет — считаем по таблице
const actualCostUsd = (model, usage = {}) => (typeof usage.cost === 'number'
  ? usage.cost * (1 + OPENROUTER_FEE)
  : costUsd(model, usage.prompt_tokens || 0, usage.completion_tokens || 0));

// Оценка ДО вызова — по верхней границе: весь max_tokens и 2 символа на токен у промпта
// (кириллица дробится мельче латиницы). Так проверка бюджета не пропустит запрос, который его превысит.
const estimateCostUsd = (model, prompt, maxTokens) =>
  costUsd(model, Math.ceil(String(prompt).length / 2) + 100, maxTokens);

module.exports = { premiumProvider, fallbackProvider, costUsd, actualCostUsd, estimateCostUsd };
