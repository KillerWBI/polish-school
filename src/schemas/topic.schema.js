const { z } = require('zod');

// POST /topics — создать тему
const createTopic = z.object({
  title:   z.string().trim().min(1, 'Укажите тему').max(200),
  subject: z.string().trim().max(100).nullable().optional(),
});

// POST /topics/goals/outline — набросок глобальной цели
const GOAL_LEVELS = ['school', 'university', 'practitioner'];
const goalOutline = z.object({
  title:   z.string().trim().min(2, 'Опишите цель').max(200),
  subject: z.string().trim().max(100).nullable().optional(),
  level:   z.enum(GOAL_LEVELS).default('university'),
});

// POST /topics/goals — цель из выбранных тем наброска (то, что вернул outline, после правок ученика)
const shortList = (n, max) => z.array(z.string().trim().min(1).max(max)).max(n).default([]);
const goalCreate = z.object({
  title:   z.string().trim().min(2).max(200),
  subject: z.string().trim().max(100).nullable().optional(),
  level:   z.enum(GOAL_LEVELS).default('university'),
  goal:    z.string().trim().max(400).nullable().optional(),
  themes:  z.array(z.object({
    title:     z.string().trim().min(1, 'Пустое название темы').max(150),
    summary:   z.string().trim().max(400).optional().default(''),
    subtopics: shortList(10, 150),
  })).min(1, 'Выберите хотя бы одну тему').max(10, 'Не больше 10 тем'),
  assessment: z.object({
    summary:    z.string().max(600).default(''),
    knowledge:  z.string().max(400).default(''),
    skill:      z.string().max(400).default(''),
    canDo:      shortList(10, 200),
    practice:   z.array(z.object({ title: z.string().max(150), description: z.string().max(400).default('') })).max(8).default([]),
    notCovered: shortList(8, 200),
    milestones: z.array(z.object({ at: z.number().min(0).max(100), label: z.string().max(300) })).max(5).default([]),
  }).default({}),
});

// POST /topics/:id/attempt — записать результат практики шага
const submitAttempt = z.object({
  stepId:    z.string().min(1, 'Не указан шаг'),
  questions: z.array(z.any()).min(1, 'Нет вопросов'),
  answers:   z.record(z.any()).optional(),
  score:     z.number().int().min(0),
  total:     z.number().int().min(1),
  difficulty: z.enum(['easy', 'medium', 'hard']),
});

// POST /topics/:id/cards/generate — сгенерировать карточки шага
const generateCards = z.object({
  stepId: z.string().min(1, 'Не указан шаг'),
  count:  z.number().int().min(4).max(15).optional(),
});

// PATCH /topics/:id/cards/:cardId/review — результат повторения
const reviewCard = z.object({
  correct: z.boolean(),
});

// POST /topics/:id/grade-open — оценить открытые ответы
const gradeOpen = z.object({
  stepId:     z.string().min(1, 'Не указан шаг'),
  questions:  z.array(z.any()).min(1, 'Нет вопросов'),
  answers:    z.record(z.any()).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']),
});

// POST /topics/:id/sources — подобрать источники к шагу
const sourcesReq = z.object({
  stepId: z.string().min(1, 'Не указан шаг'),
  loose:  z.boolean().optional(),
});

// POST /topics/:id/theory — написать теорию подтемы
const theoryReq = z.object({
  stepId: z.string().min(1, 'Не указан шаг'),
});

// POST /topics/:id/sources/module — подобрать источники ко всем подтемам модуля
const moduleSourcesReq = z.object({
  moduleId: z.string().min(1, 'Не указан модуль'),
});

// POST /topics/:id/cards/from-text — карточки из текста
const cardsFromText = z.object({
  stepId: z.string().min(1, 'Не указан шаг'),
  text:   z.string().min(30, 'Слишком короткий текст').max(20000),
  count:  z.number().int().min(4).max(20).optional(),
});

// PATCH /topics/:id/share — поделиться треком с учителем / отозвать
const shareTopic = z.object({
  shared: z.boolean(),
});

module.exports = { goalOutline, goalCreate, createTopic, submitAttempt, generateCards, reviewCard, gradeOpen, theoryReq, sourcesReq, moduleSourcesReq, cardsFromText, shareTopic };
