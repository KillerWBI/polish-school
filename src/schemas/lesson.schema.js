const { z } = require('zod');

// POST /lessons
const createLesson = z.object({
  groupId:     z.uuid('groupId должен быть валидным UUID'),
  date:        z.iso.date('date в формате YYYY-MM-DD'),
  time:        z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'time в формате HH:MM'),
  topic:       z.string().trim().nullish(),
  description: z.string().trim().nullish(),
  lessonLink:  z.string().trim().nullish(),
  materials:   z.array(z.any()).optional(),
});

// PUT /lessons/:id — groupId не меняем; остальное опционально
const updateLesson = z.object({
  date:        z.iso.date('date в формате YYYY-MM-DD').optional(),
  time:        z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'time в формате HH:MM').optional(),
  topic:       z.string().trim().nullish(),
  description: z.string().trim().nullish(),
  lessonLink:  z.string().trim().nullish(),
  materials:   z.array(z.any()).optional(),
});

module.exports = { createLesson, updateLesson };
