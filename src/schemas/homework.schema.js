const { z } = require('zod');

// POST /homework — создание ДЗ.
// Ровно один из lessonId / individualLessonId (XOR через .refine).
// deadline опционален, но если есть — валидная дата не в прошлом.
// ⚠️ z.coerce.date() превращает null в 1970-01-01, а форма шлёт null, когда срок не задан —
// поэтому пустое значение снимаем до coerce. Форма шлёт дату без времени («2026-12-01» = полночь UTC),
// и срок «сегодня» к середине дня уже в прошлом — отсюда запас в сутки.
const DAY_MS = 24 * 60 * 60 * 1000;
const optionalDate = (schema) => z.preprocess((v) => (v === '' || v === null ? null : v), schema.nullable().optional());

const createHomework = z.object({
  description:        z.string().trim().min(1, 'Описание обязательно'),
  // Форма шлёт неиспользуемый id как null → принимаем null (XOR ниже трактует его как «нет»)
  lessonId:          z.uuid().nullable().optional(),
  individualLessonId: z.uuid().nullable().optional(),
  quizId:            z.uuid().nullable().optional(), // прикреплённый тест (необязательно)
  deadline:          optionalDate(z.coerce.date()
                       .refine(d => d.getTime() >= Date.now() - DAY_MS, 'Дата окончания должна быть в будущем')),
}).refine(d => !!d.lessonId !== !!d.individualLessonId, {
  message: 'Нужен ровно один из lessonId / individualLessonId',
});

// PUT /homework/:id — правка. Оба поля опциональны.
// На update НЕ требуем будущую дату: учитель может чинить старое ДЗ.
const updateHomework = z.object({
  description: z.string().trim().min(1, 'Описание не может быть пустым').optional(),
  deadline:    optionalDate(z.coerce.date()), // null — снять срок
  quizId:      z.uuid().nullable().optional(),
});

// POST /homework/:id/quiz-attempt — прохождение прикреплённого теста (ученик).
// Вопросы/тип берём с сервера из прикреплённого теста; клиент шлёт только ответы и результат.
const quizAttempt = z.object({
  answers: z.any().optional(),
  score:   z.number().int().nullable().optional(),
  total:   z.number().int().nullable().optional(),
});

// POST /homework/:id/submit — сдача. Можно сдать пустую (только коммент или вовсе пусто).
// nullable: фронт шлёт fileUrl:null когда файла нет — это валидное «нет файла».
const submitHomework = z.object({
  fileUrl: z.string().trim().nullable().optional(),
  comment: z.string().trim().nullable().optional(),
});

// PUT /homework/:id/submissions/:subId — оценка 0..100 (целое) или null для сброса в pending.
const gradeSubmission = z.object({
  grade: z.union([
    z.number().int().min(0, 'Оценка 0–100').max(100, 'Оценка 0–100'),
    z.null(),
  ]).optional(),
});

module.exports = { createHomework, updateHomework, submitHomework, gradeSubmission, quizAttempt };
