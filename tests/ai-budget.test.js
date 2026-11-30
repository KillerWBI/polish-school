// Бюджет платного ИИ и выбор уровня модели — без базы и без сети.
// Остаток бюджета (utils/aiLimit) подменяется через кэш require, провайдер — через global.fetch.
const account = { current: null };
const logs = [];
const aiLimitPath = require.resolve('../src/utils/aiLimit');
require.cache[aiLimitPath] = {
  id: aiLimitPath, filename: aiLimitPath, loaded: true,
  exports: { aiAccount: async () => account.current, logAiUsage: (row) => logs.push(row) },
};

const { monthlyAiBudget, canUsePremium, canAfford } = require('../src/config/aiBudget');
const { costUsd, actualCostUsd, estimateCostUsd } = require('../src/config/aiModels');
const { generateTheory, generateQuiz } = require('../src/services/aiQuiz');

describe('Бюджет ИИ по формуле от цены тарифа', () => {
  test('(цена − 5 % − $0.50) × 30 %', () => {
    expect(monthlyAiBudget('basic')).toBeCloseTo((1.99 * 0.95 - 0.5) * 0.3, 6);
    expect(monthlyAiBudget('pro')).toBeCloseTo((3.99 * 0.95 - 0.5) * 0.3, 6);
    expect(monthlyAiBudget('school')).toBeCloseTo((7.99 * 0.95 - 0.5) * 0.3, 6);
  });

  test('бесплатному — немного на запасной канал, админу — без потолка', () => {
    expect(monthlyAiBudget('free')).toBe(0.02);
    expect(monthlyAiBudget('unlimited')).toBe(Infinity);
  });

  test('новая цена из переменной окружения пересчитывает бюджет', () => {
    process.env.PLAN_PRICE_PRO = '4.99';
    try {
      expect(monthlyAiBudget('pro')).toBeCloseTo((4.99 * 0.95 - 0.5) * 0.3, 6);
    } finally {
      delete process.env.PLAN_PRICE_PRO;
    }
  });

  test('сильная модель — только платному тарифу и в пределах остатка', () => {
    const pro = { paid: true, budget: 1, spent: 0.95 };
    expect(canUsePremium(pro, 0.04)).toBe(true);
    expect(canUsePremium(pro, 0.06)).toBe(false);
    expect(canUsePremium({ paid: false, budget: 0.02, spent: 0 }, 0.01)).toBe(false);
    expect(canUsePremium(null, 0)).toBe(false);
    expect(canAfford({ paid: false, budget: 0.02, spent: 0 }, 0.01)).toBe(true);
  });
});

describe('Цена вызова', () => {
  test('по таблице: Sonnet $2/$10 за млн + 5,5 % OpenRouter', () => {
    expect(costUsd('anthropic/claude-sonnet-5.5', 1e6, 0)).toBeCloseTo(2 * 1.055, 6);
    expect(costUsd('anthropic/claude-sonnet-5.5', 0, 1e6)).toBeCloseTo(10 * 1.055, 6);
  });

  test('неизвестная модель считается по самой дорогой — бюджет не превысить', () => {
    expect(costUsd('kto-to/novaya', 1e6, 1e6)).toBe(costUsd('anthropic/claude-sonnet-5.5', 1e6, 1e6));
  });

  test('цена из ответа OpenRouter важнее таблицы', () => {
    expect(actualCostUsd('anthropic/claude-sonnet-5.5', { cost: 0.01, prompt_tokens: 1e6 })).toBeCloseTo(0.01055, 6);
  });

  test('оценка до вызова не меньше фактической цены', () => {
    const prompt = 'я'.repeat(2000);
    const estimate = estimateCostUsd('anthropic/claude-sonnet-5.5', prompt, 3000);
    expect(estimate).toBeGreaterThanOrEqual(costUsd('anthropic/claude-sonnet-5.5', 1000, 3000));
  });
});

describe('Выбор модели (chatJSON)', () => {
  const THEORY = { summary: 'S', sections: [{ title: 'T', text: 'x' }], examples: [], mistakes: [] };
  const QUIZ = { questions: [{ question: 'Q', options: ['a', 'b', 'c', 'd'], answer: ['a'], explanation: '' }] };
  const env = {};
  let calls;
  let reply; // (url, body) => { status, body }

  beforeEach(() => {
    for (const k of ['AI_API_KEY', 'AI_PREMIUM_API_KEY', 'AI_MODEL']) env[k] = process.env[k];
    process.env.AI_API_KEY = 'groq-test';
    process.env.AI_PREMIUM_API_KEY = 'openrouter-test';
    delete process.env.AI_MODEL;
    calls = [];
    logs.length = 0;
    global.fetch = async (url, opts) => {
      const body = JSON.parse(opts.body);
      calls.push({ url, model: body.model, body });
      const r = reply(url, body);
      return { ok: r.status === 200, status: r.status, json: async () => r.body };
    };
  });
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    for (const [k, v] of Object.entries(env)) (v === undefined ? delete process.env[k] : (process.env[k] = v));
  });

  const ok = (content, usage = { prompt_tokens: 100, completion_tokens: 200 }) =>
    ({ status: 200, body: { choices: [{ message: { content: JSON.stringify(content) } }], usage } });
  const isOpenRouter = (url) => url.startsWith('https://openrouter.ai');

  test('платный тариф с остатком — теорию пишет сильная модель, расход записан', async () => {
    account.current = { paid: true, budget: 1, spent: 0 };
    reply = () => ok(THEORY, { prompt_tokens: 1000, completion_tokens: 2000, cost: 0.022 });
    await generateTheory({ title: 'Дроби', userId: 'u1' });
    expect(calls).toHaveLength(1);
    expect(isOpenRouter(calls[0].url)).toBe(true);
    expect(calls[0].model).toBe('anthropic/claude-sonnet-5.5');
    expect(logs[0]).toMatchObject({ userId: 'u1', task: 'theory', tier: 'premium', provider: 'openrouter' });
    expect(logs[0].costUsd).toBeCloseTo(0.022 * 1.055, 6);
  });

  test('бюджет кончился — тихо отвечает бесплатный Groq', async () => {
    account.current = { paid: true, budget: 1, spent: 0.99 };
    reply = () => ok(THEORY);
    await generateTheory({ title: 'Дроби', userId: 'u1' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('groq.com');
    expect(logs[0]).toMatchObject({ tier: 'standard', provider: 'groq', costUsd: 0 });
  });

  test('бесплатный тариф сильную модель не получает', async () => {
    account.current = { paid: false, budget: 0.02, spent: 0 };
    reply = () => ok(THEORY);
    await generateTheory({ title: 'Дроби', userId: 'u1' });
    expect(calls[0].url).toContain('groq.com');
  });

  test('обычный тест идёт на Groq без похода в бюджет', async () => {
    account.current = { paid: true, budget: 1, spent: 0 };
    reply = () => ok(QUIZ);
    await generateQuiz({ topic: 'T', count: 1, difficulty: 'medium', type: 'single', language: 'русский', userId: 'u1' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('groq.com');
  });

  test('сильная модель упала — отвечает Groq, запрос не теряется', async () => {
    account.current = { paid: true, budget: 1, spent: 0 };
    reply = (url) => (isOpenRouter(url) ? { status: 500, body: {} } : ok(THEORY));
    await generateTheory({ title: 'Дроби', userId: 'u1' });
    expect(calls.map((c) => isOpenRouter(c.url))).toEqual([true, false]);
  });

  test('Groq перегружен — та же модель на OpenRouter за счёт бюджета', async () => {
    account.current = { paid: false, budget: 0.02, spent: 0 };
    reply = (url) => (isOpenRouter(url) ? ok(QUIZ) : { status: 429, body: {} });
    await generateQuiz({ topic: 'T', count: 1, difficulty: 'medium', type: 'single', language: 'русский', userId: 'u1' });
    const last = calls[calls.length - 1];
    expect(isOpenRouter(last.url)).toBe(true);
    expect(last.model).toBe('openai/gpt-oss-120b');
    expect(last.body.reasoning).toEqual({ effort: 'medium' }); // формат OpenRouter, а не reasoning_effort
    expect(logs[0]).toMatchObject({ tier: 'standard', provider: 'openrouter' });
  });

  test('Groq перегружен, а бюджета нет — честное «ИИ перегружен»', async () => {
    account.current = { paid: false, budget: 0.02, spent: 0.02 };
    reply = () => ({ status: 429, body: {} });
    await expect(generateQuiz({ topic: 'T', count: 1, difficulty: 'medium', type: 'single', language: 'русский', userId: 'u1' }))
      .rejects.toMatchObject({ code: 'AI_BUSY' });
    expect(calls.every((c) => !isOpenRouter(c.url))).toBe(true);
  });
});
