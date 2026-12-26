const { api, token, resetDb, createTeacher } = require('./helpers');
const { User } = require('../src/models');

beforeEach(resetDb);

describe('Чужие аккаунты не видны преподавателю', () => {
  test('по id — 403, email не утекает; свой аккаунт открывается', async () => {
    const outsider = await createTeacher();
    const other = await createTeacher();
    const get = (id) => api().get(`/api/v1/users/${id}`).set('Authorization', `Bearer ${token(outsider)}`);

    const foreign = await get(other.id);
    expect(foreign.status).toBe(403);
    expect(JSON.stringify(foreign.body)).not.toContain((await User.findByPk(other.id)).email);
    expect((await get(outsider.id)).status).toBe(200);
  });

  test('общего списка учеников платформы больше нет', async () => {
    const teacher = await createTeacher();
    const res = await api().get('/api/v1/users').set('Authorization', `Bearer ${token(teacher)}`);
    expect(res.status).toBe(404);
  });
});
