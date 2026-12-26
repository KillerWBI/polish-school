const { Op } = require('sequelize');
const { Notification, TrackCard, VocabItem, Attendance, Invitation, PaymentRecord } = require('../models');
const { getStudentIdsForUser } = require('./students');

// Сколько дел ещё ждёт пользователя — по типу уведомления.
// 0 → уведомление устарело: слова повторены, посещение подтверждено, приглашение принято, оплата проверена.
// Остальные типы (оценка, новое ДЗ, счёт) — просто новости, они уходят после просмотра.
const PENDING = {
  review_due: async (userId) => {
    const where = { userId, status: { [Op.ne]: 'known' }, nextReviewAt: { [Op.lte]: new Date() } };
    const [cards, words] = await Promise.all([TrackCard.count({ where }), VocabItem.count({ where })]);
    return cards + words;
  },
  attendance_pending: async (userId) => Attendance.count({
    where: { studentId: await getStudentIdsForUser(userId), status: 'pending_student' },
  }),
  invitation_received: (userId) => Invitation.count({
    where: {
      inviteeUserId: userId,
      status: 'pending',
      expiresAt: { [Op.or]: [null, { [Op.gt]: new Date() }] },
    },
  }),
  payment_submitted: (userId) => PaymentRecord.count({
    where: { teacherId: userId, source: 'student', status: 'pending' },
  }),
};

// Текст у них всегда одинаковый (отличается разве что число) — достаточно одного, самого свежего
const SINGLE = ['review_due', 'attendance_pending'];

// Из непрочитанных (свежие первыми) оставить актуальные. Устаревшие отмечаются прочитанными,
// поэтому из колокольчика уходят, а в «Истории событий» остаются.
const dropStale = async (userId, rows) => {
  const types = [...new Set(rows.map((n) => n.type))].filter((type) => PENDING[type]);
  const pending = new Map(await Promise.all(types.map(async (type) => [type, await PENDING[type](userId)])));

  const seen = new Set();
  const stale = [];
  const fresh = rows.filter((n) => {
    const old = pending.get(n.type) === 0 || (SINGLE.includes(n.type) && seen.has(n.type));
    seen.add(n.type);
    if (old) stale.push(n.id);
    return !old;
  });

  if (stale.length) {
    await Notification.update({ readAt: new Date() }, { where: { id: stale, userId, readAt: null } });
  }
  // В напоминании — сколько осталось сейчас, а не сколько было утром (в базе число не меняем)
  for (const n of fresh) {
    if (n.type === 'review_due') n.params = { ...n.params, count: pending.get('review_due') };
  }
  return fresh;
};

module.exports = { dropStale };
