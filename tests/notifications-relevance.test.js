const { token, api, resetDb, createStudentUser, seedTeacherGraph } = require('./helpers');
const { Notification, VocabItem, Invitation, PaymentRecord } = require('../src/models');

describe('Колокольчик: просмотренное и устаревшее уходит', () => {
  let me;
  const as = (user) => ({ Authorization: `Bearer ${token(user)}`, 'X-Lang': 'ru' });
  const bell = async (user = me) => (await api().get('/api/v1/notifications').set(as(user))).body;
  const history = async () => (await api().get('/api/v1/notifications/history').set(as(me))).body.data;
  const notif = (type, extra = {}) => Notification.create({ userId: me.id, type, title: type, params: {}, ...extra });
  const word = (nextReviewAt) => VocabItem.create({ userId: me.id, word: 'w', translation: 'x', nextReviewAt });
  const PAST = new Date(Date.now() - 60000);
  const FUTURE = new Date(Date.now() + 86400000);

  beforeEach(async () => { await resetDb(); me = await createStudentUser(); });

  test('прочитанное сразу уходит из колокольчика, но остаётся в истории', async () => {
    const n = await notif('homework_graded', { params: { grade: 5 } });
    expect((await bell()).data).toHaveLength(1);
    await api().patch(`/api/v1/notifications/${n.id}/read`).set(as(me));
    expect(await bell()).toMatchObject({ data: [], meta: { unreadCount: 0 } });
    expect(await history()).toHaveLength(1);
  });

  test('слова повторены — напоминание исчезает само, в истории его нет', async () => {
    await notif('review_due', { params: { count: 7 } });
    await word(FUTURE);
    expect(await bell()).toMatchObject({ data: [], meta: { unreadCount: 0 } });
    expect(await history()).toEqual([]);
  });

  test('из нескольких напоминаний остаётся одно, с текущим числом', async () => {
    await notif('review_due', { params: { count: 7 }, createdAt: PAST });
    const last = await notif('review_due', { params: { count: 9 } });
    await word(PAST); await word(PAST);
    const { data, meta } = await bell();
    expect(data.map((n) => n.id)).toEqual([last.id]);
    expect(data[0].title).toBe('2 карточки на повторение');
    expect(meta.unreadCount).toBe(1);
  });

  test('приглашение висит, пока ждёт ответа', async () => {
    const { teacher, group } = await seedTeacherGraph();
    const inv = await Invitation.create({ teacherId: teacher.id, groupId: group.id, inviteeUserId: me.id });
    await notif('invitation_received', { params: { group: 'G' } });
    expect((await bell()).data).toHaveLength(1);
    await inv.update({ status: 'accepted' });
    expect((await bell()).data).toEqual([]);
  });

  test('посещаемость и оплата: уходит после подтверждения', async () => {
    const { teacher, stuUser, student, att } = await seedTeacherGraph();
    await att.update({ status: 'pending_student' });
    const pay = await PaymentRecord.create({
      studentId: student.id, teacherId: teacher.id, amount: 50, source: 'student', status: 'pending',
    });
    await notif('attendance_pending', { userId: stuUser.id });
    await notif('payment_submitted', { userId: teacher.id, params: { name: 'Jan', amount: 50 } });
    expect((await bell(stuUser)).data).toHaveLength(1);
    expect((await bell(teacher)).data).toHaveLength(1);
    await att.update({ status: 'confirmed' });
    await pay.update({ status: 'approved' });
    expect((await bell(stuUser)).data).toEqual([]);
    expect((await bell(teacher)).data).toEqual([]);
  });

  test('read-all с ids отмечает только показанные и только свои', async () => {
    const shown = await notif('homework_assigned');
    const later = await notif('homework_assigned');
    const other = await createStudentUser();
    const foreign = await Notification.create({ userId: other.id, type: 'homework_assigned', title: 't' });
    const res = await api().patch('/api/v1/notifications/read-all').set(as(me)).send({ ids: [shown.id, foreign.id] });
    expect(res.status).toBe(200);
    expect((await bell()).data.map((n) => n.id)).toEqual([later.id]);
    expect((await foreign.reload()).readAt).toBeNull();
    // без тела — все, как раньше
    expect((await api().patch('/api/v1/notifications/read-all').set(as(me))).status).toBe(200);
    expect((await bell()).data).toEqual([]);
  });
});
