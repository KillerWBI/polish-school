const { z } = require('zod');

// PATCH /notifications/read-all — без ids отмечаются все, с ids — только показанные пользователю
const readAll = z.object({
  ids: z.array(z.string().uuid()).max(100).optional(),
}).optional();

module.exports = { readAll };
