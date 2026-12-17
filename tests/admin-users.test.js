const { token, api, resetDb, createTeacher, createStudentUser, User } = require('./helpers');

describe('админка: список пользователей без искусственных аккаунтов', () => {
  let admin, real;
  beforeEach(async () => {
    await resetDb();
    admin = await createTeacher();
    await admin.update({ role: 'admin' });
    real = await createStudentUser();
    for (const email of ['kasia@linguaflow.demo', 'demo.uczen@example.com', 'e2e-v-1@test.local']) {
      const u = await createStudentUser();
      await User.update({ email }, { where: { id: u.id } });
    }
  });
  const get = (path) => api().get(`/api/v1${path}`).set('Authorization', `Bearer ${token(admin)}`);

  it('отдаёт только настоящих, с датой регистрации', async () => {
    const res = await get('/admin/users?role=student');
    expect(res.status).toBe(200);
    expect(res.body.data.map((u) => u.id)).toEqual([real.id]);
    expect(res.body.meta.total).toBe(1);
    expect(res.body.data[0].createdAt).toBeTruthy();
  });

  it('поиск тоже не находит искусственные', async () => {
    const res = await get('/admin/users?q=demo');
    expect(res.body.meta.total).toBe(0);
  });

  it('сводка считает только настоящих', async () => {
    const res = await get('/admin/stats');
    expect(res.status).toBe(200);
    expect(res.body.data.users.students).toBe(1);
    expect(res.body.data.demoUsers).toBe(1);
  });
});
