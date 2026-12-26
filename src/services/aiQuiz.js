// Генерация учебного теста через OpenAI-СОВМЕСТИМЫЙ API.
// По умолчанию — Groq (бесплатно, быстро). Провайдер настраивается в .env:
//   AI_API_KEY  — ключ (без него → code='NO_AI_KEY' → контроллер отдаёт 503)
//   AI_BASE_URL — базовый URL (по умолчанию Groq)
//   AI_MODEL    — модель (по умолчанию openai/gpt-oss-120b на Groq; пробуется первой)
// Сменить провайдера (Gemini/OpenRouter/Together/локальный Ollama) = поменять эти 3 строки в .env.
// Платные уровни (OpenRouter) — config/aiModels.js, бюджет на них — config/aiBudget.js.
const { normAnswer } = require('../utils/quizScore');
const { vocabKey } = require('../utils/vocabKey');
const { premiumProvider, fallbackProvider, actualCostUsd, estimateCostUsd } = require('../config/aiModels');
const { canAfford, canUsePremium } = require('../config/aiBudget');
const { aiAccount, logAiUsage } = require('../utils/aiLimit');

const DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1';
// ⚠️ 2026-10: Groq снял llama-3.3-70b-versatile — все ИИ-функции падали с «model does not exist».
// Поэтому модели теперь цепочкой: если провайдер ответил «модели нет», берём следующую,
// а не роняем запрос. AI_MODEL из .env (если задан) пробуется первым.
const DEFAULT_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
const AI_TIMEOUT_MS = 60000;

// Модель, которая последней ответила успешно, — чтобы не стучаться в снятую на каждом запросе.
let workingModel = null;

const modelChain = () => {
  const fromEnv = process.env.AI_MODEL ? [process.env.AI_MODEL] : [];
  const chain = [...new Set([...fromEnv, ...DEFAULT_MODELS])];
  return workingModel ? [workingModel, ...chain.filter((m) => m !== workingModel)] : chain;
};

const isModelGone = (status, json) => {
  const code = json?.error?.code || '';
  const msg = json?.error?.message || '';
  return status === 404 || code === 'model_not_found' || code === 'model_decommissioned'
    || /does not exist|decommissioned|not found/i.test(msg);
};

// gpt-oss — «думающие» модели: рассуждение расходует max_tokens. Держим его коротким
// и добавляем запас, иначе JSON обрезается на середине.
const isReasoningModel = (model) => /gpt-oss/i.test(model);
// Сколько токенов добавить на рассуждение — чем выше effort, тем длиннее модель думает.
// medium на тест из 6 вопросов тратил ~1 450 токенов ответа вместе с рассуждением. Запас не раздуваем:
// провайдер может резервировать весь max_tokens из минутного лимита ключа (8 000 у бесплатного Groq).
const REASONING_BUDGET = { low: 1500, medium: 2500 };

// answer — ТЕКСТ правильного варианта, а не индекс: с индексом модель путала счёт с 0 и с 1
// («20%» — второй вариант → писала 2 → у нас это третий, 25%). Индекс находит сервер (normalizeQuestions).
const TYPE_HINT = {
  single:    'ровно 4 разных варианта, один правильный; answer — массив с ТЕКСТОМ правильного варианта, дословно как в options',
  multiple:  '4–5 разных вариантов, несколько правильных; answer — ТЕКСТЫ всех правильных вариантов, дословно как в options',
  truefalse: 'варианты строго ["Верно","Неверно"]; answer — ["Верно"] или ["Неверно"]',
  open:      'без вариантов (options: []), answer: []; добавь поле sampleAnswer с образцом ответа',
  mixed:     `смешанный тест, у каждого вопроса поле kind:
  • kind "single" — ровно 4 разных варианта, один правильный; answer — массив с ТЕКСТОМ правильного варианта, дословно как в options;
  • kind "exact" — вопрос «впишите ответ» без вариантов (options: []): ответ короткий и ОДНОЗНАЧНЫЙ — число, термин, имя, дата, формула;
    accepted — ВСЕ допустимые формы записи этого ответа (например ["25%","25","25 процентов"]);
    если ответ — число с единицей, в accepted обязательно и само число без единицы ("30 Н" → ["30 Н","30"]).
    Не задавай как exact вопросы, ответ на которые можно сформулировать по-разному или длиннее 3–4 слов`,
};

// Доля вопросов «впишите ответ» в смешанном тесте: на сложном их больше — угадать нельзя.
const EXACT_SHARE = { easy: 'примерно треть', medium: 'примерно 40%', hard: 'примерно половина' };

// Что значит уровень. Одним словом «hard» модель давала те же вопросы на воспроизведение.
const DIFFICULTY_HINT = {
  easy:   'лёгкая — проверка базовых понятий и определений',
  medium: 'средняя — применение правила к новой ситуации, а не пересказ определения',
  hard:   'сложная — задачи в 2–3 шага рассуждения, сочетание нескольких правил, частные случаи и исключения',
};

// Ложные варианты. Без этого правила модель давала заведомо абсурдные варианты — ответ угадывался
// без знания темы (30 от 150: «20%» против «3000%» и «-5%»).
const DISTRACTOR_RULES = `Неправильные варианты — правдоподобные ловушки из ТИПИЧНЫХ ошибок по этой теме
(перепутан порядок действий, не та единица, пропущен шаг, частая путаница понятий).
Они той же формы, длины и точности, что правильный; заведомо абсурдных и «шуточных» вариантов нет.
Правильный вариант не выделяется формулировкой и стоит на случайном месте.
Варианты не равны друг другу в другой записи (−12/5 и −2,4 — один и тот же ответ).`;

const buildPrompt = ({ topic, count, difficulty, type, language, avoid }) => {
  // avoid — тексты недавних вопросов, чтобы ИИ не повторял их (адаптивная практика).
  const avoidBlock = Array.isArray(avoid) && avoid.length
    ? `\nНЕ повторяй и не перефразируй эти уже заданные вопросы (придумай новые по той же теме):\n${avoid.map((q) => `- ${q}`).join('\n')}\n`
    : '';
  const hasOptions = type === 'single' || type === 'multiple' || type === 'mixed';
  const schema = type === 'mixed'
    ? '{"questions":[{"kind":"single","question":"...","options":["..."],"explanation":"...","answer":["текст правильного варианта"]},{"kind":"exact","question":"...","options":[],"explanation":"...","accepted":["ответ","другая форма записи"]}]}'
    : '{"questions":[{"question":"...","options":["..."],"explanation":"...","answer":["текст правильного варианта"],"sampleAnswer":""}]}';
  return `Составь учебный тест для любого предмета.
Тема: "${topic}".
Язык теста: ${language}.
Количество вопросов: ${count}.
Сложность: ${DIFFICULTY_HINT[difficulty] || difficulty}.
Тип вопросов: ${TYPE_HINT[type]}.${type === 'mixed' ? `\nВопросов kind "exact" — ${EXACT_SHARE[difficulty] || EXACT_SHARE.medium}, остальные kind "single"; чередуй их.` : ''}
${hasOptions ? `${DISTRACTOR_RULES}\n` : ''}${avoidBlock}
Верни СТРОГО валидный JSON без markdown, без текста вокруг, по схеме:
${schema}
- Сначала РЕШИ каждый вопрос сам. explanation — это краткое решение (1–2 предложения, с вычислением, если оно есть); answer${type === 'mixed' ? ' и accepted обязаны' : ' обязан'} следовать из этого решения. Убедись, что верный ответ ровно один.
- Формулы и выражения — обычным текстом (x² + 3x = 0, 3/4, √2), без LaTeX и markdown.
- Ничего, кроме JSON, не выводи.`;
};

const norm = (s) => String(s ?? '').trim().toLowerCase();

// Приводим вопросы от ИИ к хранимому формату { answer: [индексы с 0] }. Ответ ИИ — тексты вариантов;
// вопрос отбрасывается, если ответ не находится среди вариантов однозначно (лучше на вопрос
// меньше, чем неверный ключ: от него зависят баллы, обладание темой и оценки у учителя).
// Смешанный тест: у каждого вопроса свой kind — 'exact' (вписать ответ) или 'single' (варианты).
// Любой другой kind от ИИ считаем вопросом с вариантами — он отсеется, если вариантов нет.
const normalizeQuestions = (questions, type) => (Array.isArray(questions) ? questions : [])
  .map((q) => {
    if (type !== 'mixed') return normalizeQuestion(q, type);
    const kind = q?.kind === 'exact' ? 'exact' : 'single';
    const one = normalizeQuestion(q, kind);
    return one && { kind, ...one };
  })
  .filter(Boolean);

const normalizeQuestion = (q, type) => {
  const question = String(q?.question ?? '').trim();
  if (!question) return null;
  const base = {
    question,
    sampleAnswer: String(q.sampleAnswer ?? ''),
    explanation: String(q.explanation ?? ''),
  };
  if (type === 'open') return { ...base, options: [], answer: [] };

  // Точный ответ: все допустимые формы одного ответа. ИИ иногда кладёт их в answer — берём оттуда.
  if (type === 'exact') {
    const forms = Array.isArray(q.accepted) && q.accepted.length ? q.accepted : q.answer;
    const seen = new Set();
    const accepted = (Array.isArray(forms) ? forms : [])
      .filter((a) => typeof a === 'string' || typeof a === 'number')
      .map((a) => String(a).trim())
      .filter((a) => a && !seen.has(normAnswer(a)) && seen.add(normAnswer(a)));
    return accepted.length ? { ...base, sampleAnswer: '', options: [], answer: [], accepted } : null;
  }

  const options = (Array.isArray(q.options) ? q.options : []).map((o) => String(o).trim());
  const keys = options.map(norm);
  if (options.length < 2 || keys.some((k) => !k) || new Set(keys).size !== keys.length) return null;
  if (type === 'truefalse' && options.length !== 2) return null;

  // Число в answer не принимаем: неизвестно, считала модель с 0 или с 1.
  const given = Array.isArray(q.answer) ? q.answer : [];
  if (!given.length || given.some((a) => typeof a !== 'string')) return null;
  const answer = [...new Set(given.map((a) => keys.indexOf(norm(a))))];
  if (answer.includes(-1)) return null;
  if (type !== 'multiple' && answer.length !== 1) return null;

  return { ...base, options, answer: answer.sort((a, b) => a - b) };
};

// Достаём JSON даже если модель обернула его в ```json ... ``` или добавила текст.
// Берём ПЕРВЫЙ целый объект по балансу скобок (с учётом строк): «от первой { до последней }» ломалось,
// когда после JSON шёл текст с фигурными скобками — платный ответ сильной модели выбрасывался.
const extractJson = (text) => {
  const start = text.indexOf('{');
  if (start === -1) throw new Error('AI вернул неразборчивый ответ');
  let depth = 0; let inStr = false; let esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw new Error('AI вернул обрезанный ответ'); // не закрылся — упёрлись в max_tokens
};

// Ошибка ИИ с машинным кодом: фронт показывает её на языке интерфейса (common.json → errors.*),
// текст — запасной, для русского интерфейса и логов.
const aiError = (message, code) => Object.assign(new Error(message), { code });

// Один запрос к OpenAI-совместимому API. Возвращает { json, ms } или бросает aiError.
// err.modelGone — провайдер снял модель: вызывающий пробует следующую.
// paid — OpenRouter: усилие «думающей» модели передаётся объектом reasoning, цена ответа приходит в usage.cost.
const callModel = async ({ baseUrl, apiKey, model, paid = false, user, maxTokens, temperature, effort }) => {
  const reasoning = isReasoningModel(model);
  const started = Date.now();
  let resp;
  try {
    resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: reasoning ? maxTokens + REASONING_BUDGET[effort] : maxTokens,
        temperature,
        ...(reasoning ? (paid ? { reasoning: { effort } } : { reasoning_effort: effort }) : {}),
        ...(paid ? { usage: { include: true } } : {}),
        messages: [
          // Задания написаны по-русски — без этого правила модель местами сбивалась на русский
          // (пояснения, названия подтем), хотя язык ответа в задании другой.
          { role: 'system', content: 'Ты — помощник преподавателя. Отвечай только валидным JSON. Весь текст для пользователя пиши строго на языке, который указан в задании, даже если само задание написано по-русски.' },
          { role: 'user', content: user },
        ],
      }),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
  } catch (e) {
    throw e.name === 'TimeoutError'
      ? aiError('ИИ не ответил вовремя, попробуйте ещё раз', 'AI_TIMEOUT')
      : aiError('ИИ-сервис недоступен', 'AI_UNAVAILABLE');
  }

  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    if (isModelGone(resp.status, json)) {
      throw Object.assign(aiError('ИИ временно недоступен', 'AI_UNAVAILABLE'), { modelGone: true });
    }
    if (resp.status === 429) throw aiError('ИИ перегружен, попробуйте через минуту', 'AI_BUSY');
    console.error(`[ai] ${model}: ${resp.status} ${json?.error?.message}`);
    throw aiError('Ошибка ИИ-сервиса, попробуйте ещё раз', 'AI_ERROR');
  }
  return { json, ms: Date.now() - started };
};

// Бесплатный Groq: модели по цепочке. Снятую провайдером или не ответившую — пропускаем.
const callGroq = async (req) => {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) throw aiError('AI не настроен', 'NO_AI_KEY');
  const baseUrl = process.env.AI_BASE_URL || DEFAULT_BASE_URL;

  let lastError = null;
  for (const model of modelChain()) {
    try {
      const out = await callModel({ ...req, baseUrl, apiKey, model });
      workingModel = model;
      return { ...out, model };
    } catch (e) {
      if (e.modelGone) {
        console.warn(`[ai] модель ${model} недоступна у провайдера, пробуем следующую`);
        if (workingModel === model) workingModel = null;
      } else if (e.code !== 'AI_TIMEOUT' && e.code !== 'AI_UNAVAILABLE') {
        throw e;
      }
      lastError = e;
    }
  }
  throw lastError || aiError('ИИ временно недоступен', 'AI_UNAVAILABLE');
};

// Groq не ответил не по вине запроса (перегружен, молчит) — отвечает платный запасной канал
const FALLBACK_ON = ['AI_BUSY', 'AI_TIMEOUT', 'AI_UNAVAILABLE'];

// Один запрос к ИИ с ожиданием JSON в ответе. Возвращает распарсенный объект.
//   tier   — 'premium' просят задачи, где ошибка дорога (сложный тест, развёрнутые ответы, теория).
//            Сильная модель отвечает, только если тариф платный и месячного бюджета хватает, иначе — Groq.
//   userId — чей бюджет: тариф и остаток решают, можно ли платный вызов (config/aiBudget.js).
//            Без userId — только бесплатный Groq.
//   task   — что за задача, для учёта расходов (AiUsageLog).
const chatJSON = async ({ user, maxTokens = 3000, temperature = 0.7, effort = 'low', tier = 'standard', task = 'other', userId = null }) => {
  const req = { user, maxTokens, temperature, effort };
  const premium = premiumProvider();
  const fallback = fallbackProvider();
  let account; // остаток бюджета грузится, только когда дело дошло до платного вызова

  // Ответ получен — провайдер уже взял деньги, поэтому учёт идёт до разбора JSON
  const answer = ({ json, ms, model, tier: usedTier, provider }) => {
    const usage = json.usage || {};
    logAiUsage({
      userId, task, tier: usedTier, provider, model, ms,
      inputTokens: usage.prompt_tokens || 0,
      outputTokens: usage.completion_tokens || 0,
      costUsd: provider === 'groq' ? 0 : actualCostUsd(model, usage),
    });
    return extractJson(json.choices?.[0]?.message?.content ?? '');
  };

  if (tier === 'premium' && premium.apiKey) {
    account = await aiAccount(userId);
    if (canUsePremium(account, estimateCostUsd(premium.model, user, maxTokens))) {
      try {
        const out = await callModel({ ...req, ...premium, paid: true });
        return answer({ ...out, model: premium.model, tier: 'premium', provider: 'openrouter' });
      } catch (e) {
        console.warn(`[ai] premium ${premium.model}: ${e.message} — отвечаем стандартным уровнем`);
      }
    }
  }

  try {
    const out = await callGroq(req);
    return answer({ ...out, tier: 'standard', provider: 'groq' });
  } catch (e) {
    if (!FALLBACK_ON.includes(e.code) || !fallback.apiKey) throw e;
    if (account === undefined) account = await aiAccount(userId);
    const reserve = maxTokens + (isReasoningModel(fallback.model) ? REASONING_BUDGET[effort] : 0);
    if (!canAfford(account, estimateCostUsd(fallback.model, user, reserve))) throw e;
    const out = await callModel({ ...req, ...fallback, paid: true });
    return answer({ ...out, model: fallback.model, tier: 'standard', provider: 'openrouter' });
  }
};

const generateQuiz = async ({ userId, ...params }) => {
  // Насколько долго модель думает. На low она ошибалась в самом ключе сложных задач (замер 2026-10-18:
  // «доход 120 000 под 7% за 9 мес.» → отмечено 5 600 вместо 6 300) — неверный ключ хуже лёгкого теста.
  // medium + правило «сначала реши» в промпте: в замерах 18/18 ключей верны, ~2 100 токенов, ~4–13 с.
  // high точнее на многошаговых задачах, но ~9 500 токенов на тест — больше всего минутного лимита
  // бесплатного Groq (8 000 TPM на ключ, общий для всех пользователей): на проде был бы сплошной 429.
  // Перейти на high имеет смысл только на платном тарифе провайдера.
  // Сложный тест — сильной модели: на многошаговых задачах gpt-oss чаще ошибается в самом ключе
  const tier = params.difficulty === 'hard' ? 'premium' : 'standard';
  const parsed = await chatJSON({ user: buildPrompt(params), effort: 'medium', tier, task: 'quiz', userId });
  const questions = normalizeQuestions(parsed.questions, params.type);
  if (!questions.length) {
    throw new Error('AI вернул некорректную структуру теста');
  }
  return questions;
};

// Разбить тему на модули и подтемы (от базового к продвинутому) + учебную цель.
// Ширину выбирает ИИ: узкая тема — один модуль, широкая — несколько.
// Возвращает { goal, modules: [{ title, steps: ['...'] }] } — в плоский roadmap собирает utils/roadmap.
// goal — тема входит в глобальную цель: { title, level, modules: ['подтема из наброска', ...] }.
//   Тогда план крупнее и опирается на набросок цели, а не на догадку о ширине темы.
const generateRoadmap = async ({ title, subject, language = 'русский', userId, goal = null }) => {
  const width = goal
    ? `Это одна из тем большой цели "${goal.title}" (уровень: ${LEVEL_NAME[goal.level] || LEVEL_NAME.university}).
${goal.modules?.length ? `Возьми за модули эти подтемы (можно уточнить названия, порядок сохрани):\n${goal.modules.map((m) => `- ${m}`).join('\n')}\n` : ''}Сделай 3–10 модулей по 3–6 подтем; всего не больше ${GOAL_MAX_STEPS} подтем. Глубина — под указанный уровень.`
    : 'Оцени ширину темы. Узкая тема — 1 модуль из 4–6 подтем. Широкая — 2–6 модулей по 3–6 подтем; всего не больше 30 подтем.';
  const prompt = `Составь учебный план для самостоятельного изучения темы.
Тема: "${title}".${subject ? `\nПредмет: ${subject}.` : ''}
Язык ответа: ${language}.
${width}
Модули и подтемы — от базовых к продвинутым, логичная последовательность изучения.
Каждая подтема — конкретная и проверяемая тестом (не «Введение», не «Повторение»).
Если модуль один, назови его так же, как тему.
Также сформулируй краткую учебную цель темы (1 предложение).
Верни СТРОГО валидный JSON без markdown, без текста вокруг, по схеме:
{"goal":"...","modules":[{"title":"модуль","steps":["подтема 1","подтема 2"]}]}
Ничего, кроме JSON, не выводи.`;
  const parsed = await chatJSON({ user: prompt, maxTokens: goal ? 4000 : 2500, temperature: 0.5, task: 'roadmap', userId });
  const modules = Array.isArray(parsed.modules) ? parsed.modules : [];
  if (!modules.length) throw new Error('AI вернул пустой роадмап');
  return { goal: typeof parsed.goal === 'string' ? parsed.goal.trim() : null, modules };
};

// ── Глобальная цель ─────────────────────────────────────────────────────────────────────────────
// Уровни цели: от него зависит глубина плана и оценка «что будете знать».
const LEVEL_NAME = {
  school:       'школьный — понимание основ, решение типовых задач',
  university:   'университетский — уровень 1–2 курса технического вуза',
  practitioner: 'практик — применение в реальной работе и проектах',
};
const GOAL_MAX_THEMES = 10;     // тем у цели (каждая — отдельный трек)
const GOAL_MAX_SUBTOPICS = 10;  // подтем у темы в наброске (станут модулями трека)
const GOAL_MAX_STEPS = 40;      // подтем-шагов в треке темы цели

const gStr = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const gList = (v, n, max = 200) => (Array.isArray(v) ? v : []).map((x) => gStr(x, max)).filter(Boolean).slice(0, n);

// Ответ ИИ → набросок цели. Мусор отбрасывается, лимиты режутся здесь, а не доверяются промпту.
const normalizeGoalOutline = (parsed) => {
  const seen = new Set();
  const themes = [];
  for (const th of Array.isArray(parsed?.themes) ? parsed.themes : []) {
    const title = gStr(th?.title, 150);
    const key = title.toLowerCase();
    if (!title || seen.has(key)) continue; // дубли тем между собой
    seen.add(key);
    themes.push({ title, summary: gStr(th?.summary, 400), subtopics: gList(th?.subtopics, GOAL_MAX_SUBTOPICS, 150) });
    if (themes.length === GOAL_MAX_THEMES) break;
  }
  const a = parsed?.assessment || {};
  const milestones = (Array.isArray(a.milestones) ? a.milestones : [])
    .map((x) => ({ at: Math.max(0, Math.min(100, Math.round(Number(x?.at)))), label: gStr(x?.label, 300) }))
    .filter((x) => Number.isFinite(x.at) && x.label)
    .sort((x, y) => x.at - y.at)
    .slice(0, 5);
  return {
    goal: gStr(parsed?.goal, 400) || null,
    themes,
    assessment: {
      summary:    gStr(a.summary, 600),
      knowledge:  gStr(a.knowledge, 400),
      skill:      gStr(a.skill, 400),
      canDo:      gList(a.canDo, 10),
      practice:   (Array.isArray(a.practice) ? a.practice : [])
        .map((p) => ({ title: gStr(p?.title, 150), description: gStr(p?.description, 400) }))
        .filter((p) => p.title).slice(0, 8),
      notCovered: gList(a.notCovered, 8),
      milestones,
    },
  };
};

// Глобальная цель («Механика») → до 10 тем, у каждой до 10 подтем + оценка итогового уровня.
// Один вызов: подробные планы тем составляются потом, по одному на тему (generateRoadmap с goal).
const generateGoalOutline = async ({ title, subject, level = 'university', language = 'русский', userId }) => {
  const prompt = `Разбей большую учебную цель на темы для самостоятельного изучения.
Цель: "${title}".${subject ? `\nОбласть: ${subject}.` : ''}
Желаемый уровень: ${LEVEL_NAME[level] || LEVEL_NAME.university}.
Язык ответа: ${language}.
- themes — 4–${GOAL_MAX_THEMES} тем в порядке изучения (каждая станет отдельным треком). Сколько нужно по объёму цели, не больше.
  Широкая цель (наука, язык, профессия) — 8–10 тем; узкая — меньше.
  У темы: title, summary (до 15 слов), subtopics — 6–${GOAL_MAX_SUBTOPICS} подтем от базовых к продвинутым, каждая до 6 слов.
  Темы не повторяют друг друга; без «Введение», «Повторение», «Итоги».
- assessment — честная оценка того, что даст прохождение ВСЕХ тем:
  summary — уровень одним-двумя предложениями с ориентиром (например «как после 1-го курса технического вуза»);
  knowledge — уровень знаний; skill — уровень навыка (что сможет делать сам);
  canDo — 5–8 конкретных задач, которые человек сможет решать;
  practice — 3–6 практических проектов/упражнений, без которых знание останется теорией (title, description);
  notCovered — 2–5 вещей, которых этот план НЕ даст (куда расти дальше);
  milestones — 4 отметки прогресса: at 25, 50, 75, 100 и label — что человек уже умеет на этой отметке.
Верни СТРОГО валидный JSON без markdown по схеме:
{"goal":"цель одним предложением","themes":[{"title":"...","summary":"...","subtopics":["..."]}],"assessment":{"summary":"...","knowledge":"...","skill":"...","canDo":["..."],"practice":[{"title":"...","description":"..."}],"notCovered":["..."],"milestones":[{"at":25,"label":"..."}]}}
Ничего, кроме JSON.`;
  // Структура всей цели — ошибка дорогая (на ней строятся до 10 треков): сильной модели, если тариф позволяет
  // 9000: полная цель (10×10 + оценка) на польском/русском — ~5–7 тыс. токенов; на 6000 ответ обрезался
  // (замер 2026-12-06: 6000/6000, JSON не разобрался, $0.06 впустую). Цена ~$0.04–0.07 за набросок.
  const parsed = await chatJSON({ user: prompt, maxTokens: 9000, temperature: 0.4, tier: 'premium', task: 'goal', userId });
  const outline = normalizeGoalOutline(parsed);
  if (outline.themes.length < 2) throw new Error('ИИ не смог разбить цель на темы, попробуйте сформулировать иначе');
  return outline;
};

// Сгенерировать флеш-карточки (front/back) по подтеме шага трека для интервального повторения.
const generateFlashcards = async ({ title, subject, language = 'русский', count = 8, userId }) => {
  const prompt = `Составь набор флеш-карточек для запоминания по подтеме.
Подтема: "${title}".${subject ? `\nПредмет: ${subject}.` : ''}
Язык: ${language}.
Количество карточек: ${count}.
Каждая карточка: front — короткий вопрос/термин/понятие; back — краткий ответ/определение (1–2 предложения).
Верни СТРОГО валидный JSON без markdown, без текста вокруг, по схеме:
{"cards":[{"front":"...","back":"..."}]}
Ничего, кроме JSON, не выводи.`;
  const parsed = await chatJSON({ user: prompt, maxTokens: 2000, temperature: 0.5, task: 'cards', userId });
  const cards = (Array.isArray(parsed.cards) ? parsed.cards : [])
    .map((c) => ({ front: String(c.front || '').trim(), back: String(c.back || '').trim() }))
    .filter((c) => c.front && c.back);
  if (!cards.length) throw new Error('AI вернул пустой набор карточек');
  return cards;
};

// Сколько символов ответов ученика считать развёрнутым ответом
const LONG_ANSWERS_CHARS = 400;

// Оценить открытые ответы ученика. items — [{ question, sampleAnswer, answer }].
// Возвращает [{ score(0..100), feedback }] в том же порядке.
const gradeOpenAnswers = async ({ topic, language = 'русский', items, userId }) => {
  const list = (Array.isArray(items) ? items : []).map((it, i) =>
    `#${i + 1}\nВопрос: ${it.question}\nОбразец ответа: ${it.sampleAnswer || '(нет)'}\nОтвет ученика: ${it.answer || '(пусто)'}`
  ).join('\n\n');
  const prompt = `Оцени ответы ученика по теме "${topic}". Язык: ${language}.
Для каждого ответа поставь оценку 0–100 (насколько верно и полно) и краткий фидбек (1 предложение: что верно/чего не хватает).
Пустой ответ — оценка 0.
Верни СТРОГО валидный JSON без markdown по схеме (по одному объекту на каждый вопрос, в том же порядке):
{"results":[{"score":0,"feedback":"..."}]}

${list}

Ничего, кроме JSON, не выводи.`;
  // Развёрнутые ответы — сильной модели: от оценки зависят баллы и обладание темой. Короткие проверит и gpt-oss
  const answered = (Array.isArray(items) ? items : []).reduce((n, it) => n + String(it.answer || '').length, 0);
  const tier = answered > LONG_ANSWERS_CHARS ? 'premium' : 'standard';
  const parsed = await chatJSON({ user: prompt, maxTokens: 1500, temperature: 0.2, tier, task: 'grade', userId });
  const results = Array.isArray(parsed.results) ? parsed.results : [];
  // Нормализуем и добиваем до длины items (на случай, если ИИ вернул меньше)
  return items.map((_, i) => {
    const r = results[i] || {};
    let score = Math.round(Number(r.score));
    if (!Number.isFinite(score)) score = 0;
    score = Math.min(100, Math.max(0, score));
    return { score, feedback: String(r.feedback || '').trim() };
  });
};

// Сделать флеш-карточки из произвольного текста (импорт конспекта/материала).
const generateFlashcardsFromText = async ({ text, language = 'русский', count = 10, userId }) => {
  const clipped = String(text || '').slice(0, 8000); // ограничиваем объём промпта
  const prompt = `На основе ТЕКСТА ниже сделай флеш-карточки для запоминания.
Язык карточек: ${language}. Максимум карточек: ${count}.
front — короткий вопрос/термин по тексту; back — краткий ответ строго из текста (1–2 предложения).
Бери только то, что есть в тексте, не выдумывай.
Верни СТРОГО валидный JSON без markdown: {"cards":[{"front":"...","back":"..."}]}

ТЕКСТ:
"""
${clipped}
"""

Ничего, кроме JSON.`;
  const parsed = await chatJSON({ user: prompt, maxTokens: 2500, temperature: 0.3, task: 'cards', userId });
  const cards = (Array.isArray(parsed.cards) ? parsed.cards : [])
    .map((c) => ({ front: String(c.front || '').trim(), back: String(c.back || '').trim() }))
    .filter((c) => c.front && c.back);
  if (!cards.length) throw new Error('Не удалось извлечь карточки из текста');
  return cards;
};

// Какие ссылки просить. Проверку проходит только существующее, а угадать адрес небольшого сайта
// ИИ почти не может (замер 2026-10-14: «ещё» по подтеме давал 7 выдуманных из 7). Статья Википедии
// проходит почти всегда — неточное название verifySources доводит до настоящей статьи поиском.
// Поэтому — статьи о КОНКРЕТНЫХ понятиях подтемы: их много, и «ещё» не упирается в одну статью.
const LINKS_HINT = `Ссылки — прежде всего статьи Википедии на языке названий о КОНКРЕТНЫХ понятиях подтемы
(каждая ссылка — отдельное понятие, термин, закон, личность или событие), затем официальная документация и
крупнейшие учебные ресурсы. Адреса небольших сайтов не угадывай.`;

// Приводим теорию от ИИ к хранимому виду. Хранится навсегда — пустые и битые части отбрасываем.
// null — сохранять нечего (нет ни одного раздела с содержанием).
const str = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const normalizeTheory = (raw) => {
  const list = (v) => (Array.isArray(v) ? v : []);
  const sections = list(raw?.sections)
    .map((s) => ({ title: str(s?.title), text: str(s?.text), points: list(s?.points).map(str).filter(Boolean) }))
    .filter((s) => s.title && (s.text || s.points.length));
  if (!sections.length) return null;
  return {
    summary: str(raw?.summary),
    sections,
    examples: list(raw?.examples).map((e) => ({ task: str(e?.task), solution: str(e?.solution) })).filter((e) => e.task && e.solution),
    mistakes: list(raw?.mistakes).map(str).filter(Boolean),
  };
};

// Теория к подтеме — всё важное, что нужно знать: понятия, правила, разобранные примеры, ошибки.
// Сильной модели: пишется один раз, читается всегда — ошибка в ней живёт вечно.
// Генерируется при первом открытии подтемы и хранится (TrackTheory) — ~2 000 токенов один раз,
// а не при создании трека: 15–30 подтем сразу не помещаются в минутный лимит провайдера.
const generateTheory = async ({ title, subject, language = 'русский', userId }) => {
  const prompt = `Напиши учебную теорию по подтеме "${title}"${subject ? ` (предмет: ${subject})` : ''}.
Язык: ${language}. Это главный материал для самостоятельного изучения: дай всё важное по подтеме, а не пересказ в двух строках.
- summary — о чём подтема и зачем она нужна (2–3 предложения).
- sections — 3–6 разделов: ключевые понятия и определения, правила, формулы, закономерности, частные случаи.
  У раздела: title, text (связное объяснение, 2–5 предложений) и points (короткие ключевые факты или формулы).
- examples — 2–3 разобранных примера: task (условие) и solution (решение по шагам).
- mistakes — 3–5 типичных ошибок и как их избежать.
Сначала проверь каждое утверждение и вычисление — ошибка в теории хуже её отсутствия.
Формулы и выражения — обычным текстом (x² + 3x = 0, 3/4, √2), без LaTeX и markdown.
Верни СТРОГО валидный JSON без текста вокруг, по схеме:
{"summary":"...","sections":[{"title":"...","text":"...","points":["..."]}],"examples":[{"task":"...","solution":"..."}],"mistakes":["..."]}`;
  const parsed = await chatJSON({ user: prompt, maxTokens: 3500, temperature: 0.4, effort: 'medium', tier: 'premium', task: 'theory', userId });
  const theory = normalizeTheory(parsed);
  if (!theory) throw new Error('ИИ вернул пустую теорию, попробуйте ещё раз');
  return theory;
};

// Предложить источники (книги + ссылки) для изучения подтемы. Существование проверяется отдельно.
// avoid — уже показанные (названия/URL), чтобы «подобрать ещё» давало НОВЫЕ.
const suggestSources = async ({ title, subject, language = 'русский', avoid = [], userId }) => {
  const avoidBlock = avoid.length
    ? `\nНЕ предлагай уже показанные (дай ДРУГИЕ):\n${avoid.slice(0, 30).map((a) => `- ${a}`).join('\n')}\n`
    : '';
  const prompt = `Предложи учебные источники по подтеме "${title}"${subject ? ` (предмет: ${subject})` : ''}.
Язык названий: ${language}.
До 3 известных книг (с автором) и до 5 надёжных ссылок.
${LINKS_HINT}
Предлагай только то, что вероятно существует. Не выдумывай книги и URL — лучше меньше, но реальные.
${avoidBlock}Верни СТРОГО валидный JSON без markdown по схеме:
{"books":[{"title":"...","author":"..."}],"links":[{"title":"...","url":"https://..."}]}
Ничего, кроме JSON.`;
  // Чуть выше температура при «ещё» (есть avoid) — для разнообразия.
  const parsed = await chatJSON({ user: prompt, maxTokens: 1200, temperature: avoid.length ? 0.8 : 0.4, task: 'sources', userId });
  return {
    books: Array.isArray(parsed.books) ? parsed.books : [],
    links: Array.isArray(parsed.links) ? parsed.links : [],
  };
};

// Источники сразу на несколько подтем — один вызов ИИ вместо одного на подтему.
// Модуль целиком (кнопка модуля) или весь трек (стартовые источники при создании).
// steps — подтемы [{ id, title, moduleTitle? }]. ИИ размечает ответ НОМЕРОМ подтемы (с 1, как в
// списке промпта); номер вне списка отбрасываем. Возвращает [{ step, books, links }] — формат,
// который принимает verifySources. perStep — сколько книг и ссылок просить на подтему.
const suggestSourcesForSteps = async ({ topic, moduleTitle, steps, subject, language = 'русский', perStep = 2, userId }) => {
  // Весь трек: подтемы из разных модулей — модуль в строке, иначе «Основные понятия» неоднозначны
  const list = steps.map((s, i) => `${i + 1}. ${!moduleTitle && s.moduleTitle ? `${s.moduleTitle} — ` : ''}${s.title}`).join('\n');
  const scope = moduleTitle ? `модуля "${moduleTitle}" темы "${topic}"` : `темы "${topic}"`;
  const prompt = `Подбери учебные источники для ${scope}${subject ? ` (предмет: ${subject})` : ''}.
Подтемы:
${list}
Для КАЖДОЙ подтемы: до ${perStep} известных книг (с автором) и до ${perStep} надёжных ссылок.
${LINKS_HINT}
Язык названий: ${language}. Предлагай только то, что вероятно существует. Не выдумывай книги и URL — лучше меньше, но реальные.
Верни СТРОГО валидный JSON без markdown, где step — номер подтемы из списка:
{"items":[{"step":1,"books":[{"title":"...","author":"..."}],"links":[{"title":"...","url":"https://..."}]}]}
Ничего, кроме JSON.`;
  // ~50 токенов на источник: 30 подтем × 2 источника не должны обрезать JSON на середине
  const parsed = await chatJSON({ user: prompt, maxTokens: Math.max(3000, steps.length * perStep * 2 * 60), temperature: 0.4, task: 'sources', userId });
  return (Array.isArray(parsed.items) ? parsed.items : [])
    .map((it) => ({
      step: steps[Number(it?.step) - 1],
      books: Array.isArray(it?.books) ? it.books : [],
      links: Array.isArray(it?.links) ? it.links : [],
    }))
    .filter((it) => it.step);
};

// Подсказка по уровню для промпта: под какой уровень подбирать лексику.
const LEVEL_HINT = {
  beginner:     'начальный уровень (A1–A2): частотные, базовые, повседневные слова',
  intermediate: 'средний уровень (B1–B2): слова средней частотности, полезные в живой речи',
  advanced:     'продвинутый уровень (C1–C2): более редкие, точные, продвинутые слова',
};

const VOCAB_AVOID_MAX = 300;          // сколько слов анти-повтора помещаем в промпт
const VOCAB_MAX_ROUNDS = 3;           // первый запрос + до двух доборов вместо дублей
const VOCAB_TOPUP_DEADLINE_MS = 45000; // позже добор не начинаем: клиент ждёт ответ 120 с

// Сгенерировать НАБОР слов для изучения языка.
// Просьбе «без повторов» в промпте верить нельзя (модель отдавала одно слово 10–15 раз),
// поэтому дубли отсеиваем кодом, а недостающее добираем повторным запросом.
//   language       — ISO-код изучаемого языка (слова будут на нём), напр. 'pl'
//   nativeLanguage — ISO-код родного (перевод будет на нём), напр. 'ru'
//   topic          — тема набора («еда», «для работы официантом», «школа»…)
//   count          — сколько слов (1..100)
//   level          — beginner|intermediate|advanced
//   avoid          — ВСЕ слова, которые уже есть у ученика, свежие первыми (не повторять их)
// Возвращает массив уникальных новых слов [{ word, translation, example }] — может быть меньше count.
const generateVocab = async ({ language, nativeLanguage, topic, count = 20, level = 'beginner', avoid = [], userId }) => {
  const n = Math.min(100, Math.max(1, Number(count) || 20)); // страхуемся: держим 1..100
  const levelHint = LEVEL_HINT[level] || LEVEL_HINT.beginner;

  const existing = Array.isArray(avoid) ? avoid : [];
  const seen = new Set(existing.map((w) => vocabKey(w, language))); // словарь ученика + уже набранное
  const words = [];
  const rejected = new Map();   // дубли, которые модель уже предлагала: ключ → слово
  const startedAt = Date.now();
  let gotAny = false;

  for (let round = 0; round < VOCAB_MAX_ROUNDS && words.length < n; round++) {
    if (round > 0 && Date.now() - startedAt > VOCAB_TOPUP_DEADLINE_MS) break;

    // В промпт влезает не весь словарь — первыми идут слова, на которых модель уже повторилась
    const avoidNow = [...new Set([...rejected.values(), ...words.map((w) => w.word), ...existing])];
    let batch;
    try {
      batch = await requestVocab({
        language, nativeLanguage, topic, levelHint, userId,
        count: n - words.length,
        avoid: avoidNow.slice(0, VOCAB_AVOID_MAX),
        temperature: round === 0 ? 0.4 : 0.8, // при доборе нужно больше разнообразия
      });
    } catch (e) {
      if (!words.length) throw e;
      console.warn(`[ai] vocab: добор не удался (${e.message}), отдаём ${words.length} из ${n}`);
      break;
    }
    if (batch.length) gotAny = true;

    for (const w of batch) {
      const key = vocabKey(w.word, language);
      if (!key) continue;
      if (seen.has(key)) { rejected.set(key, w.word); continue; }
      if (words.length >= n) break;
      seen.add(key);
      words.push(w);
    }
  }

  if (!words.length) {
    throw gotAny
      ? aiError('Новых слов по этой теме не нашлось — всё уже есть в словаре. Уточните тему или смените уровень.', 'NO_NEW_WORDS')
      : new Error('AI вернул пустой набор слов');
  }
  return words;
};

// Один запрос к ИИ за словами. Ответ нормализован, но НЕ проверен на дубли — это делает generateVocab.
const requestVocab = async ({ language, nativeLanguage, topic, levelHint, count, avoid, temperature, userId }) => {
  const avoidBlock = avoid.length
    ? `\nЭти слова у ученика УЖЕ ЕСТЬ — не повторяй их, дай другие:\n${avoid.join(', ')}\n`
    : '';

  const prompt = `Подбери набор слов для изучения языка.
Язык слов (ISO-код): "${language}" — ВСЕ слова строго на этом языке.
Язык перевода (ISO-код): "${nativeLanguage}" — перевод каждого слова на этот язык.
Тема набора: "${topic}".
Уровень: ${levelHint}.
Количество слов: ровно ${count}. Каждое слово — только ОДИН раз, все слова разные.
Для каждого слова добавь короткий пример-предложение на языке "${language}" (естественное употребление слова).
${avoidBlock}Верни СТРОГО валидный JSON без markdown, без текста вокруг, по схеме:
{"words":[{"word":"...","translation":"...","example":"..."}]}
Ничего, кроме JSON, не выводи.`;

  // maxTokens растёт с числом слов (каждое слово + перевод + пример ≈ 55 токенов).
  // Модель изредка возвращает битый JSON — делаем одну повторную попытку (кроме случая «нет ключа»).
  const opts = { user: prompt, maxTokens: Math.min(8000, 400 + count * 60), temperature, task: 'vocab', userId };
  let parsed;
  try {
    parsed = await chatJSON(opts);
  } catch (e) {
    if (e.code === 'NO_AI_KEY') throw e; // отсутствие ключа ретраить бессмысленно
    parsed = await chatJSON(opts);       // вторая попытка на случай кривого JSON
  }

  return (Array.isArray(parsed.words) ? parsed.words : [])
    .map((w) => ({
      word:        String(w?.word || '').trim(),
      translation: String(w?.translation || '').trim(),
      example:     String(w?.example || '').trim() || null, // пустой пример → null
    }))
    .filter((w) => w.word && w.translation); // выкидываем неполные пары
};

module.exports = { extractJson, generateGoalOutline, normalizeGoalOutline, GOAL_MAX_THEMES, GOAL_MAX_SUBTOPICS, GOAL_MAX_STEPS, generateQuiz, normalizeQuestions, generateRoadmap, generateTheory, normalizeTheory, generateFlashcards, generateFlashcardsFromText, gradeOpenAnswers, suggestSources, suggestSourcesForSteps, generateVocab };
