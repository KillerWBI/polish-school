const crypto = require('crypto');
const { Topic, Quiz, TrackSource, TrackTheory, User } = require('../models');
const { generateQuiz, generateRoadmap, generateTheory, gradeOpenAnswers, suggestSources, suggestSourcesForSteps } = require('../services/aiQuiz');
const { buildRoadmap, stepTitleForAi } = require('../utils/roadmap');
const { verifySources } = require('../utils/verifySources');
const { overLimit, planOf } = require('../config/planLimits');
const { enforceAi } = require('../utils/aiLimit');
const { scoreQuiz } = require('../utils/quizScore');
const { langCodeOf, aiLanguage } = require('../utils/aiLanguage');
const { goalDetails, destroyGoal, refreshGoalMastery } = require('./goal.controller');

// Вес сложности: на лёгких тестах потолок обладания ниже, 100% — только на сложных.
const DIFFICULTY_WEIGHT = { easy: 0.6, medium: 0.8, hard: 1.0 };
const EMA_ALPHA = 0.35; // вес свежей попытки в скользящем среднем

// Сложность следующего теста растёт вместе с обладанием шагом.
const difficultyForMastery = (m) => (m < 40 ? 'easy' : m < 70 ? 'medium' : 'hard');

// Найти шаг в роадмапе по id
const findStep = (roadmap, stepId) =>
  (Array.isArray(roadmap) ? roadmap : []).find((s) => s.id === stepId);

// Средний % обладания темой по её шагам
const topicMasteryFromRoadmap = (roadmap) => {
  const steps = Array.isArray(roadmap) ? roadmap : [];
  if (!steps.length) return 0;
  const sum = steps.reduce((acc, s) => acc + (Number(s.mastery) || 0), 0);
  return Math.round((sum / steps.length) * 10) / 10;
};

// Пересчёт обладания ШАГОМ по результату практики (EMA, вес сложности).
// ratio — доля верного 0..1. Персистит topic. Возвращает обновлённый шаг или null.
const applyStepResult = async (topic, stepId, ratio, difficulty) => {
  const roadmap = Array.isArray(topic.roadmap) ? topic.roadmap.map((s) => ({ ...s })) : [];
  const step = roadmap.find((s) => s.id === stepId);
  if (!step) return null;

  const weight = DIFFICULTY_WEIGHT[difficulty] ?? 0.8;
  const attemptScore = ratio * weight * 100;
  const stepMastery = (step.attempts || 0) === 0
    ? attemptScore
    : (Number(step.mastery) || 0) * (1 - EMA_ALPHA) + attemptScore * EMA_ALPHA;
  step.mastery = Math.round(stepMastery * 10) / 10;
  step.attempts = (step.attempts || 0) + 1;

  await topic.update({
    roadmap,
    masteryPercent: topicMasteryFromRoadmap(roadmap),
    attempts: topic.attempts + 1,
    lastPracticedAt: new Date(),
  });
  // Тема глобальной цели — обладание целью = среднее по её темам
  if (topic.parentId) await refreshGoalMastery(topic.parentId).catch((e) => console.warn('refreshGoalMastery:', e.message));
  return step;
};

// GET /topics — мои темы (с обладанием и числом практик)
const list = async (req, res) => {
  try {
    const topics = await Topic.findAll({
      where: { userId: req.user.id },
      order: [['updatedAt', 'DESC']], // недавно практикованные/созданные — выше
    });
    res.json({ data: topics });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения тем' });
  }
};

// GET /topics/:id — тема с роадмапом + история попыток
const getOne = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });
    // Цель: вместо попыток — её темы и текущий уровень
    if (topic.kind === 'goal') return res.json({ data: { topic, ...(await goalDetails(topic)) } });

    const attempts = await Quiz.findAll({
      where: { topicId: topic.id },
      order: [['createdAt', 'DESC']],
      attributes: ['id', 'stepId', 'difficulty', 'score', 'total', 'createdAt'],
    });

    res.json({ data: { topic, attempts } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения темы' });
  }
};

// POST /topics — создать тему (+ сгенерировать роадмап подтем)
const create = async (req, res) => {
  try {
    const { title, subject } = req.body;
    const language = langCodeOf(req); // язык трека = язык интерфейса при создании

    // Лимит числа треков + дневной лимит ИИ
    const me = await User.findByPk(req.user.id, { attributes: ['plan'] });
    // Темы глобальных целей в лимит треков не входят — цель целиком считается за один трек
    const tracks = await Topic.count({ where: { userId: req.user.id, parentId: null } });
    if (overLimit(res, 'student', planOf(req, me), 'tracks', tracks)) return;
    if (await enforceAi(res, req.user.id, 'student')) return;

    let goal = null;
    let roadmap = [];
    try {
      const rm = await generateRoadmap({ title, subject, language: aiLanguage(language), userId: req.user.id });
      goal = rm.goal;
      roadmap = buildRoadmap(rm.modules);
    } catch (e) {
      console.warn('generateRoadmap fallback:', e.message);
    }
    // AI недоступен/сбой/мусор — тема всё равно рабочая: один шаг = сама тема
    if (!roadmap.length) {
      roadmap = [{ id: crypto.randomUUID(), title, order: 0, mastery: 0, attempts: 0 }];
    }

    const topic = await Topic.create({
      userId: req.user.id,
      title,
      subject: subject || null,
      goal,
      roadmap,
      language,
    });
    await seedSources(topic, req.user.id);
    res.status(201).json({ data: topic });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка создания темы' });
  }
};

// Стартовые источники: каждой подтеме — по одному ПРОВЕРЕННОМУ сразу при создании трека.
// Один вызов ИИ на весь трек (лимит ИИ не списывается отдельно — это часть создания трека).
// Не прошла проверку ни одна кандидатура — подтема остаётся без источника: выдуманная ссылка
// хуже пустого места, а кнопка «Подобрать» под подтемой доберёт. Сбой не мешает создать трек.
const seedSources = async (topic, userId) => {
  try {
    const steps = topic.roadmap;
    // Кандидатов с запасом (2 книги + 2 ссылки): с одним источник получала ~половина подтем,
    // с двумя — 14–15 из 15 (замер 2026-10-14), сохраняем первый прошедший проверку
    const suggested = await suggestSourcesForSteps({
      topic: topic.title, steps, subject: topic.subject, language: aiLanguage(topic.language), perStep: 2, userId,
    });
    const checked = await Promise.all(suggested.map((it) => verifySources(it)));
    const done = new Set();
    const rows = [];
    suggested.forEach((it, i) => {
      if (done.has(it.step.id)) return; // ИИ повторил подтему — одной хватит
      const [first] = newSourceRows(checked[i], [], { userId, topicId: topic.id, stepId: it.step.id }, 1);
      if (first) { rows.push(first); done.add(it.step.id); }
    });
    if (rows.length) await TrackSource.bulkCreate(rows);
  } catch (e) {
    console.warn('seedSources:', e.message);
  }
};

// PATCH /topics/:id/share — ученик делится треком с учителем (или отзывает доступ).
// Расшаренный трек виден учителю в разделе слабых мест ученика (Фаза 3).
const share = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });
    await topic.update({ sharedWithTeacher: !!req.body.shared });
    res.json({ data: { id: topic.id, sharedWithTeacher: topic.sharedWithTeacher } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка обновления доступа' });
  }
};

// DELETE /topics/:id — удалить тему (её попытки удалятся каскадом по FK)
const remove = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });
    if (topic.kind === 'goal') {
      await destroyGoal(topic);
      return res.json({ data: { id: topic.id } });
    }
    // ⚠️ На проде FK Quizzes.topicId — SET NULL, а не CASCADE (колонка появилась раньше миграции,
    // и миграция её пропустила). Без явного удаления практики трека теряли привязку
    // и всплывали в «Моих тестах» как обычные тесты.
    await Topic.sequelize.transaction(async (transaction) => {
      await Quiz.destroy({ where: { topicId: topic.id }, transaction });
      await topic.destroy({ transaction });
    });
    if (topic.parentId) await refreshGoalMastery(topic.parentId).catch(() => {});
    res.json({ data: { id: topic.id } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка удаления темы' });
  }
};

// POST /topics/:id/next — сгенерировать следующий тест по шагу роадмапа.
// Сложность — по обладанию шагом; анти-повтор — из текстов вопросов последних практик шага.
const next = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });

    const { stepId } = req.body || {};
    // Тип практики: открытый ответ (оценивает ИИ) или смешанный тест — варианты + «впишите ответ»
    const type = req.body?.type === 'open' ? 'open' : 'mixed';
    const step = findStep(topic.roadmap, stepId);
    if (!step) return res.status(400).json({ error: 'Шаг не найден' });

    if (await enforceAi(res, req.user.id, 'student')) return; // дневной лимит ИИ

    const difficulty = difficultyForMastery(Number(step.mastery) || 0);

    // Тексты вопросов последних 3 практик этого шага — чтобы не повторяться
    const recent = await Quiz.findAll({
      where: { topicId: topic.id, stepId },
      order: [['createdAt', 'DESC']],
      limit: 3,
      attributes: ['questions'],
    });
    const avoid = [];
    for (const q of recent) {
      for (const item of (Array.isArray(q.questions) ? q.questions : [])) {
        if (item?.question) avoid.push(item.question);
      }
    }

    // Практикуем конкретную подтему в контексте темы
    const quizTopic = stepTitleForAi(topic.title, step);
    const questions = await generateQuiz({
      topic: quizTopic,
      count: type === 'open' ? 3 : 5,
      difficulty,
      type,
      language: aiLanguage(topic.language),
      avoid: avoid.slice(0, 15),
      userId: req.user.id,
    });

    res.json({ data: { topic: quizTopic, stepId, type, difficulty, questions } });
  } catch (err) {
    if (err.code === 'NO_AI_KEY') {
      return res.status(503).json({ error: 'AI не настроен: добавьте AI_API_KEY в .env бэкенда', code: 'NO_AI_KEY' });
    }
    console.error('topic.next:', err.message);
    res.status(502).json({ error: err.message || 'Не удалось сгенерировать тест', code: err.code || 'AI_ERROR' });
  }
};

// POST /topics/:id/attempt — записать результат практики шага + пересчитать обладание (EMA)
const attempt = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });

    const { stepId, questions, answers, difficulty } = req.body;
    if (!findStep(topic.roadmap, stepId)) return res.status(400).json({ error: 'Шаг не найден' });

    // Считаем результат сами по ответам — присланный клиентом score не берём:
    // он напрямую двигает обладание темой (EMA) и виден учителю в слабых местах.
    // Тип — у каждого вопроса (kind); 'single' — для попыток старых практик без kind
    // Тип — у каждого вопроса (kind); 'single' — для попыток старых практик без kind
    const { score, total } = scoreQuiz(questions, answers, 'single');
    if (!total) return res.status(400).json({ error: 'Нет вопросов' });

    // Сохраняем практику как Quiz (история для анти-повтора + разбор ошибок)
    await Quiz.create({
      teacherId: req.user.id, // владелец = проходивший
      topicId: topic.id,
      stepId,
      topic: topic.title, type: questions.some((q) => q?.kind) ? 'mixed' : 'single', difficulty, language: aiLanguage(topic.language),
      questions, answers: answers || {}, score, total,
    });

    // Пересчёт обладания шагом (EMA)
    await applyStepResult(topic, stepId, score / total, difficulty);

    res.json({ data: topic });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сохранения результата' });
  }
};

// POST /topics/:id/grade-open — оценить открытые ответы (ИИ) + сохранить попытку + EMA
const gradeOpen = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });

    const { stepId, questions, answers, difficulty } = req.body;
    const step = findStep(topic.roadmap, stepId);
    if (!step) return res.status(400).json({ error: 'Шаг не найден' });
    const qs = Array.isArray(questions) ? questions : [];
    if (!qs.length) return res.status(400).json({ error: 'Нет вопросов' });

    if (await enforceAi(res, req.user.id, 'student')) return; // дневной лимит ИИ

    const quizTopic = stepTitleForAi(topic.title, step);
    const items = qs.map((q, i) => ({
      question: q.question,
      sampleAnswer: q.sampleAnswer || '',
      answer: (answers && answers[i]) || '',
    }));

    // ИИ-оценка каждого ответа (0..100 + фидбек)
    const results = await gradeOpenAnswers({ topic: quizTopic, language: aiLanguage(topic.language), items, userId: req.user.id });
    const total = qs.length;
    const avg = results.reduce((s, r) => s + r.score, 0) / total; // 0..100
    const score = Math.round((avg / 100) * total); // для отображения X/total

    // Сохраняем попытку: фидбек ИИ кладём в explanation каждого вопроса (виден в разборе)
    const questionsWithFeedback = qs.map((q, i) => ({
      ...q,
      explanation: results[i]?.feedback || q.explanation || '',
    }));
    await Quiz.create({
      teacherId: req.user.id,
      topicId: topic.id,
      stepId,
      topic: topic.title, type: 'open', difficulty, language: aiLanguage(topic.language),
      questions: questionsWithFeedback, answers: answers || {}, score, total,
    });

    await applyStepResult(topic, stepId, avg / 100, difficulty);

    res.json({ data: { results, avg: Math.round(avg), score, total, topic } });
  } catch (err) {
    if (err.code === 'NO_AI_KEY') {
      return res.status(503).json({ error: 'AI не настроен: добавьте AI_API_KEY в .env бэкенда', code: 'NO_AI_KEY' });
    }
    console.error('topic.gradeOpen:', err.message);
    res.status(502).json({ error: err.message || 'Не удалось оценить ответы', code: err.code || 'AI_ERROR' });
  }
};

// GET /topics/:id/theory/:stepId — сохранённая теория подтемы или null (ещё не писалась)
const theoryGet = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id }, attributes: ['id'] });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });
    const row = await TrackTheory.findOne({ where: { topicId: topic.id, stepId: req.params.stepId } });
    res.json({ data: row ? row.content : null });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения теории' });
  }
};

// POST /topics/:id/theory — написать теорию подтемы (ИИ) и сохранить навсегда. Body { stepId }.
// Уже есть — отдаём сохранённую, лимит ИИ не тратим.
const theoryCreate = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });
    const { stepId } = req.body;
    const step = findStep(topic.roadmap, stepId);
    if (!step) return res.status(400).json({ error: 'Шаг не найден' });

    const where = { topicId: topic.id, stepId };
    const existing = await TrackTheory.findOne({ where });
    if (existing) return res.json({ data: existing.content });

    if (await enforceAi(res, req.user.id, 'student')) return; // дневной лимит ИИ

    const content = await generateTheory({ title: stepTitleForAi(topic.title, step), subject: topic.subject, language: aiLanguage(topic.language), userId: req.user.id });
    try {
      await TrackTheory.create({ ...where, userId: req.user.id, content });
      res.status(201).json({ data: content });
    } catch (e) {
      // Две вкладки открыли подтему одновременно: уникальный индекс пустил только одну запись — отдаём её
      if (e.name !== 'SequelizeUniqueConstraintError') throw e;
      const row = await TrackTheory.findOne({ where });
      res.json({ data: row.content });
    }
  } catch (err) {
    if (err.code === 'NO_AI_KEY') {
      return res.status(503).json({ error: 'AI не настроен: добавьте AI_API_KEY в .env бэкенда', code: 'NO_AI_KEY' });
    }
    console.error('topic.theoryCreate:', err.message);
    res.status(502).json({ error: err.message || 'Не удалось подготовить теорию', code: err.code || 'AI_ERROR' });
  }
};

// GET /topics/:id/sources — сохранённые источники трека (?stepId= фильтр)
const sourcesList = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });

    const where = { userId: req.user.id, topicId: topic.id };
    if (req.query.stepId) where.stepId = req.query.stepId;
    const rows = await TrackSource.findAll({ where, order: [['createdAt', 'ASC']] });
    res.json({ data: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения источников' });
  }
};

// POST /topics/:id/sources — подобрать источники к шагу (ИИ + проверка), сохранить и вернуть новые.
// Body { stepId, loose? } — loose=true добавляет «менее проверенные» (по запросу пользователя).
const sources = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });

    const { stepId, loose } = req.body;
    const step = findStep(topic.roadmap, stepId);
    if (!step) return res.status(400).json({ error: 'Шаг не найден' });

    // Уже сохранённые по шагу — чтобы не предлагать повторно (анти-повтор) и не дублировать
    const existing = await TrackSource.findAll({ where: { userId: req.user.id, topicId: topic.id, stepId } });
    const avoid = existing.flatMap((s) => [s.title, s.url].filter(Boolean));

    if (await enforceAi(res, req.user.id, 'student')) return; // дневной лимит ИИ

    const title = stepTitleForAi(topic.title, step);
    const suggested = await suggestSources({ title, subject: topic.subject, language: aiLanguage(topic.language), avoid, userId: req.user.id });
    const checked = await verifySources(suggested, { loose: !!loose });

    const toSave = newSourceRows(checked, existing, { userId: req.user.id, topicId: topic.id, stepId });
    const created = toSave.length ? await TrackSource.bulkCreate(toSave) : [];
    res.json({ data: created });
  } catch (err) {
    if (err.code === 'NO_AI_KEY') {
      return res.status(503).json({ error: 'AI не настроен: добавьте AI_API_KEY в .env бэкенда', code: 'NO_AI_KEY' });
    }
    console.error('topic.sources:', err.message);
    res.status(502).json({ error: err.message || 'Не удалось подобрать источники', code: err.code || 'AI_ERROR' });
  }
};

// Сколько новых источников добавляет одно нажатие «Подобрать» (на подтему)
const SOURCES_PER_CLICK = 2;

// Отсекаем дубли по url/title (против уже сохранённых у шага и внутри новой порции) → строки TrackSource.
// max — не больше стольких новых: ИИ предлагает с запасом, часть отсеет проверка.
const newSourceRows = (checked, existing, base, max = SOURCES_PER_CLICK) => {
  const seen = new Set(existing.map((s) => (s.url || s.title).toLowerCase()));
  const rows = [];
  for (const s of checked) {
    if (rows.length === max) break;
    const key = (s.url || s.title || '').toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    rows.push({
      ...base,
      type: s.type, title: s.title, author: s.author || null, url: s.url || null,
      verified: s.verified !== false,
    });
  }
  return rows;
};

// POST /topics/:id/sources/module — подобрать источники сразу ко всем подтемам модуля.
// Один вызов ИИ на модуль (а не на каждую подтему), проверка — по каждой подтеме параллельно,
// сохраняем под stepId своей подтемы. Body { moduleId }.
const moduleSources = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });

    const steps = (Array.isArray(topic.roadmap) ? topic.roadmap : []).filter((s) => s.moduleId === req.body.moduleId);
    if (!steps.length) return res.status(400).json({ error: 'Модуль не найден' });

    if (await enforceAi(res, req.user.id, 'student')) return; // дневной лимит ИИ

    const [suggested, existing] = await Promise.all([
      suggestSourcesForSteps({
        topic: topic.title, moduleTitle: steps[0].moduleTitle, steps, subject: topic.subject, language: aiLanguage(topic.language),
        userId: req.user.id,
      }),
      TrackSource.findAll({ where: { userId: req.user.id, topicId: topic.id, stepId: steps.map((s) => s.id) } }),
    ]);
    const checked = await Promise.all(suggested.map((it) => verifySources(it)));

    // Отобранное сразу добавляем к «уже сохранённым» — если ИИ повторил подтему, дубли не пройдут
    const known = [...existing];
    const toSave = [];
    suggested.forEach((it, i) => {
      const rows = newSourceRows(checked[i], known.filter((s) => s.stepId === it.step.id),
        { userId: req.user.id, topicId: topic.id, stepId: it.step.id });
      known.push(...rows);
      toSave.push(...rows);
    });
    const created = toSave.length ? await TrackSource.bulkCreate(toSave) : [];
    res.json({ data: created });
  } catch (err) {
    if (err.code === 'NO_AI_KEY') {
      return res.status(503).json({ error: 'AI не настроен: добавьте AI_API_KEY в .env бэкенда', code: 'NO_AI_KEY' });
    }
    console.error('topic.moduleSources:', err.message);
    res.status(502).json({ error: err.message || 'Не удалось подобрать источники', code: err.code || 'AI_ERROR' });
  }
};

// DELETE /topics/:id/sources/:sourceId — удалить источник
const removeSource = async (req, res) => {
  try {
    const n = await TrackSource.destroy({
      where: { id: req.params.sourceId, topicId: req.params.id, userId: req.user.id },
    });
    if (!n) return res.status(404).json({ error: 'Источник не найден' });
    res.json({ data: { id: req.params.sourceId } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка удаления источника' });
  }
};

module.exports = { list, getOne, create, remove, share, next, attempt, gradeOpen, theoryGet, theoryCreate, sources, moduleSources, sourcesList, removeSource };
