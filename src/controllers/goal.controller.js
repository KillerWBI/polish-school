const crypto = require('crypto');
const { Op } = require('sequelize');
const { Topic, Quiz, User, AiUsageLog } = require('../models');
// Через объект модуля, а не деструктуризацией: так тесты подменяют ИИ (vi.spyOn)
const ai = require('../services/aiQuiz');
const { buildRoadmap } = require('../utils/roadmap');
const { overLimit, planOf, limitFor } = require('../config/planLimits');
const { enforceAi, monthStart } = require('../utils/aiLimit');
const { langCodeOf, aiLanguage } = require('../utils/aiLanguage');

// Глобальная цель («Механика»): цель → темы (отдельные треки) → модули → подтемы.
//   1. POST /topics/goals/outline — ИИ предлагает темы и оценку уровня (1 запрос ИИ, ничего не сохраняет)
//   2. POST /topics/goals         — ученик выбрал темы → цель + треки-темы (без ИИ, мгновенно)
//   3. POST /topics/:id/expand    — подробный план темы, по одной (1 запрос ИИ на тему)
// Шаг 3 отдельный: 10 планов подряд — минута ожидания и обрыв запроса; по одной — видно прогресс,
// а исчерпанный дневной лимит ИИ не теряет уже готовые темы (дособерутся завтра).

const themesLimit = async (req) => {
  const me = await User.findByPk(req.user.id, { attributes: ['plan'] });
  const plan = planOf(req, me);
  // Безлимит (админ) — Infinity, а он в JSON становится null: потолок — сколько тем вообще даёт ИИ
  return { plan, max: Math.min(limitFor('student', plan, 'goalThemes'), ai.GOAL_MAX_THEMES) };
};

// Цели и одиночные треки занимают лимит tracks; темы внутри цели — нет (у них свой goalThemes)
const countTopLevel = (userId) => Topic.count({ where: { userId, parentId: null } });

// План темы до подробного: подтемы из наброска — шагами одного модуля. Трек рабочий сразу,
// даже если подробный план так и не составится (ИИ недоступен).
const draftRoadmap = (theme) => {
  const moduleId = crypto.randomUUID();
  const titles = theme.subtopics?.length ? theme.subtopics : [theme.title];
  return titles.map((title, order) => ({
    id: crypto.randomUUID(), title, order, mastery: 0, attempts: 0, moduleId, moduleTitle: theme.title,
  }));
};

// Текущий уровень по отметкам оценки: последняя пройденная (по среднему обладанию темами)
const currentMilestone = (assessment, mastery) => {
  const ms = Array.isArray(assessment?.milestones) ? assessment.milestones : [];
  return ms.filter((m) => mastery >= m.at).pop() || null;
};

const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0);

// Пересчитать обладание целью после практики в её теме (вызывает topic.controller)
const refreshGoalMastery = async (parentId) => {
  if (!parentId) return;
  const children = await Topic.findAll({ where: { parentId }, attributes: ['masteryPercent', 'attempts'] });
  await Topic.update({
    masteryPercent: avg(children.map((c) => Number(c.masteryPercent) || 0)),
    attempts: children.reduce((a, c) => a + (c.attempts || 0), 0),
    lastPracticedAt: new Date(),
  }, { where: { id: parentId, kind: 'goal' } });
};

// POST /topics/goals/outline — набросок цели: темы с подтемами + что даст прохождение
const outline = async (req, res) => {
  try {
    const { title, subject, level } = req.body;
    const { plan, max } = await themesLimit(req);
    if (overLimit(res, 'student', plan, 'tracks', await countTopLevel(req.user.id))) return;
    // Наброски за месяц — по журналу ИИ: считается каждый запрос, даже если цель так и не создали
    // (платим за набросок, а не за создание)
    const outlines = await AiUsageLog.count({
      where: { userId: req.user.id, task: 'goal', createdAt: { [Op.gte]: monthStart() } },
    });
    if (overLimit(res, 'student', plan, 'goalsPerMonth', outlines)) return;
    if (await enforceAi(res, req.user.id, 'student')) return;

    const out = await ai.generateGoalOutline({
      title, subject, level, language: aiLanguage(langCodeOf(req)), userId: req.user.id,
    });
    res.json({ data: { ...out, maxThemes: max } });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: err.message?.startsWith('ИИ') ? err.message : 'Не удалось разбить цель на темы, попробуйте ещё раз' });
  }
};

// POST /topics/goals — создать цель из выбранных тем наброска
const create = async (req, res) => {
  try {
    const { title, subject, level, goal, assessment, themes } = req.body;
    const { plan, max } = await themesLimit(req);
    if (overLimit(res, 'student', plan, 'tracks', await countTopLevel(req.user.id))) return;
    if (overLimit(res, 'student', plan, 'goalThemes', themes.length - 1)) return; // ровно max — можно

    const language = langCodeOf(req);
    const created = await Topic.sequelize.transaction(async (transaction) => {
      const parent = await Topic.create({
        userId: req.user.id, kind: 'goal', title, subject: subject || null, level,
        goal: goal || null, assessment, roadmap: [], language,
      }, { transaction });
      await Topic.bulkCreate(themes.slice(0, max).map((th) => ({
        userId: req.user.id, parentId: parent.id, kind: 'track', title: th.title,
        subject: subject || null, level, goal: th.summary || null,
        roadmap: draftRoadmap(th), pendingExpand: true, language,
      })), { transaction });
      return parent;
    });
    res.status(201).json({ data: created });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка создания цели' });
  }
};

// POST /topics/:id/expand — подробный план темы цели (модули по подтемам наброска → подтемы)
const expand = async (req, res) => {
  try {
    const topic = await Topic.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!topic) return res.status(404).json({ error: 'Тема не найдена' });
    // Уже развёрнута или в ней начата практика — план не трогаем (затёрли бы обладание шагами)
    if (!topic.pendingExpand || topic.attempts > 0) return res.json({ data: topic });

    const parent = topic.parentId ? await Topic.findByPk(topic.parentId, { attributes: ['title', 'level'] }) : null;
    if (await enforceAi(res, req.user.id, 'student')) return;

    const rm = await ai.generateRoadmap({
      title: topic.title, subject: topic.subject, language: aiLanguage(topic.language), userId: req.user.id,
      goal: {
        title: parent?.title || topic.title,
        level: topic.level || parent?.level,
        modules: (topic.roadmap || []).map((s) => s.title),
      },
    });
    const roadmap = buildRoadmap(rm.modules, ai.GOAL_MAX_STEPS);
    if (!roadmap.length) return res.status(502).json({ error: 'ИИ вернул пустой план, попробуйте ещё раз' });

    // Условное обновление: параллельный expand или первая практика за время генерации — не затираем
    const [n] = await Topic.update(
      { roadmap, pendingExpand: false, goal: topic.goal || rm.goal },
      { where: { id: topic.id, pendingExpand: true, attempts: 0 } },
    );
    res.json({ data: n ? await Topic.findByPk(topic.id) : await topic.reload() });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: 'Не удалось составить план темы, попробуйте ещё раз' });
  }
};

// Данные цели для GET /topics/:id: темы с прогрессом + текущий уровень по отметкам оценки
const goalDetails = async (goal) => {
  const children = await Topic.findAll({
    where: { parentId: goal.id },
    attributes: ['id', 'title', 'goal', 'roadmap', 'masteryPercent', 'attempts', 'pendingExpand', 'lastPracticedAt', 'createdAt'],
    order: [['createdAt', 'ASC']],
  });
  const themes = children.map((c) => ({
    id: c.id, title: c.title, summary: c.goal, pendingExpand: c.pendingExpand,
    steps: Array.isArray(c.roadmap) ? c.roadmap.length : 0,
    masteryPercent: c.masteryPercent, attempts: c.attempts, lastPracticedAt: c.lastPracticedAt,
  }));
  const mastery = avg(themes.map((t) => Number(t.masteryPercent) || 0));
  return {
    themes,
    progress: {
      mastery,
      themesDone: themes.filter((t) => (Number(t.masteryPercent) || 0) >= 70).length,
      totalSteps: themes.reduce((a, t) => a + t.steps, 0),
      current: currentMilestone(goal.assessment, mastery),
    },
  };
};

// Удалить цель вместе с практиками её тем (FK Quizzes.topicId на проде — SET NULL, см. topic.remove)
const destroyGoal = async (goal) => {
  const ids = (await Topic.findAll({ where: { parentId: goal.id }, attributes: ['id'] })).map((c) => c.id);
  await Topic.sequelize.transaction(async (transaction) => {
    await Quiz.destroy({ where: { topicId: { [Op.in]: [goal.id, ...ids] } }, transaction });
    await Topic.destroy({ where: { parentId: goal.id }, transaction });
    await goal.destroy({ transaction });
  });
};

module.exports = { outline, create, expand, goalDetails, destroyGoal, refreshGoalMastery, currentMilestone, draftRoadmap };
