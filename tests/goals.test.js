const { api, token, resetDb, createStudentUser } = require('./helpers');
const ai = require('../src/services/aiQuiz');
const { Topic, Quiz, AiUsageLog } = require('../src/models');
const { currentMilestone, draftRoadmap } = require('../src/controllers/goal.controller');
const { buildRoadmap } = require('../src/utils/roadmap');
const { LIMITS } = require('../src/config/planLimits');

beforeEach(resetDb);
afterEach(() => vi.restoreAllMocks());

const theme = (i, n = 3) => ({ title: `Тема ${i}`, summary: `О теме ${i}`, subtopics: Array.from({ length: n }, (_, k) => `Подтема ${i}.${k}`) });
const body = (count) => ({
  title: 'Механика', level: 'university', goal: 'Понять механику',
  themes: Array.from({ length: count }, (_, i) => theme(i)),
  assessment: { summary: 'Как после 1 курса', milestones: [{ at: 25, label: 'Кинематика' }, { at: 50, label: 'Динамика' }] },
});
const post = (user, url, data) => api().post(url).set('Authorization', `Bearer ${token(user)}`).send(data);

describe('Разбор наброска цели от ИИ', () => {
  test('режет лимиты, выбрасывает дубли и мусор', () => {
    const out = ai.normalizeGoalOutline({
      goal: ' Цель ',
      themes: [
        ...Array.from({ length: 14 }, (_, i) => ({ title: `T${i}`, subtopics: Array.from({ length: 15 }, (_, k) => `s${k}`) })),
        { title: 't0' }, { title: '' }, null,
      ],
      assessment: { milestones: [{ at: 75, label: 'b' }, { at: 'x', label: 'bad' }, { at: 25, label: 'a' }, { at: 150, label: 'c' }], practice: [{ title: 'P' }, { description: 'без названия' }] },
    });
    expect(out.goal).toBe('Цель');
    expect(out.themes).toHaveLength(ai.GOAL_MAX_THEMES);
    expect(out.themes[0].subtopics).toHaveLength(ai.GOAL_MAX_SUBTOPICS);
    expect(out.assessment.milestones.map((m) => m.at)).toEqual([25, 75, 100]);
    expect(out.assessment.practice).toEqual([{ title: 'P', description: '' }]);
  });

  test('JSON из ответа: первый целый объект, текст со скобками после него не мешает', () => {
    expect(ai.extractJson('```json\n{"a":"}{","b":{"c":1}}\n```\nПояснение: {x}')).toEqual({ a: '}{', b: { c: 1 } });
    expect(() => ai.extractJson('{"a":[1,2')).toThrow(/обрезанный/);
  });

  test('уровень цели — последняя пройденная отметка', () => {
    const a = { milestones: [{ at: 25, label: 'a' }, { at: 50, label: 'b' }] };
    expect(currentMilestone(a, 10)).toBeNull();
    expect(currentMilestone(a, 60).label).toBe('b');
  });

  test('черновой план темы — подтемы наброска; у темы цели потолок шагов выше', () => {
    expect(draftRoadmap(theme(1, 4)).map((s) => s.title)).toHaveLength(4);
    const modules = Array.from({ length: 10 }, (_, i) => ({ title: `M${i}`, steps: ['a', 'b', 'c', 'd', 'e'] }));
    expect(buildRoadmap(modules)).toHaveLength(30);
    expect(buildRoadmap(modules, ai.GOAL_MAX_STEPS)).toHaveLength(ai.GOAL_MAX_STEPS);
  });
});

describe('Глобальная цель', () => {
  test('набросок: ИИ вызывается, ничего не сохраняется, отдаётся лимит тем', async () => {
    const u = await createStudentUser();
    vi.spyOn(ai, 'generateGoalOutline').mockResolvedValue({ goal: 'g', themes: [theme(1), theme(2)], assessment: {} });
    const res = await post(u, '/api/v1/topics/goals/outline', { title: 'Механика', level: 'school' });
    expect(res.status).toBe(200);
    expect(res.body.data.maxThemes).toBe(LIMITS.student.free.goalThemes);
    expect(await Topic.count()).toBe(0);
  });

  test('наброски целей за месяц ограничены тарифом (free — 1)', async () => {
    const u = await createStudentUser();
    vi.spyOn(ai, 'generateGoalOutline').mockResolvedValue({ goal: 'g', themes: [theme(1)], assessment: {} });
    await AiUsageLog.create({ userId: u.id, task: 'goal', tier: 'standard', provider: 'groq', model: 'x', ms: 1, inputTokens: 0, outputTokens: 0, costUsd: 0 });
    const res = await post(u, '/api/v1/topics/goals/outline', { title: 'Механика' });
    expect(res.status).toBe(403);
    expect(res.body.resource).toBe('goalsPerMonth');
  });

  test('админ (безлимит): maxThemes — число, а не null', async () => {
    const u = await createStudentUser();
    await u.update({ role: 'admin' });
    vi.spyOn(ai, 'generateGoalOutline').mockResolvedValue({ goal: 'g', themes: [theme(1)], assessment: {} });
    const res = await api().post('/api/v1/topics/goals/outline').set('Authorization', `Bearer ${token(u)}`)
      .set('X-Act-As', 'student').send({ title: 'Механика' });
    expect(res.body.data.maxThemes).toBe(ai.GOAL_MAX_THEMES);
  });

  test('создание: цель + темы, в лимит треков идёт только цель', async () => {
    const { goalThemes, tracks } = LIMITS.student.free;
    const u = await createStudentUser();
    const res = await post(u, '/api/v1/topics/goals', body(goalThemes));
    expect(res.status).toBe(201);
    const children = await Topic.findAll({ where: { parentId: res.body.data.id } });
    expect(children).toHaveLength(goalThemes);
    expect(children.every((c) => c.pendingExpand && c.roadmap.length === 3)).toBe(true);

    // Темы цели в лимит треков не идут: цель занимает одно место, остальное добираем обычными треками
    await Topic.bulkCreate(Array.from({ length: tracks - 1 }, (_, n) => ({ userId: u.id, title: `t${n}` })));
    const over = await post(u, '/api/v1/topics/goals', body(2));
    expect(over.status).toBe(403);
    expect(over.body.resource).toBe('tracks');
  });

  test('тем больше, чем позволяет тариф, — 403', async () => {
    const u = await createStudentUser();
    const res = await post(u, '/api/v1/topics/goals', body(LIMITS.student.free.goalThemes + 1));
    expect(res.status).toBe(403);
    expect(res.body.resource).toBe('goalThemes');
  });

  test('expand: подробный план один раз; при начатой практике план не трогается', async () => {
    const u = await createStudentUser();
    const { body: { data: goal } } = await post(u, '/api/v1/topics/goals', body(2));
    const [a, b] = await Topic.findAll({ where: { parentId: goal.id }, order: [['title', 'ASC']] });
    const spy = vi.spyOn(ai, 'generateRoadmap').mockResolvedValue({
      goal: 'x', modules: [{ title: 'M1', steps: ['s1', 's2'] }, { title: 'M2', steps: ['s3'] }],
    });

    const r1 = await post(u, `/api/v1/topics/${a.id}/expand`);
    expect(r1.status).toBe(200);
    expect(r1.body.data.pendingExpand).toBe(false);
    expect(r1.body.data.roadmap).toHaveLength(3);
    expect(spy.mock.calls[0][0].goal).toMatchObject({ title: 'Механика', level: 'university' });
    await post(u, `/api/v1/topics/${a.id}/expand`);
    expect(spy).toHaveBeenCalledTimes(1);

    await b.update({ attempts: 1 });
    const r2 = await post(u, `/api/v1/topics/${b.id}/expand`);
    expect(r2.body.data.roadmap).toHaveLength(3); // черновой
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test('GET цели — темы и прогресс; удаление цели удаляет темы и их практики', async () => {
    const u = await createStudentUser();
    const { body: { data: goal } } = await post(u, '/api/v1/topics/goals', body(2));
    const kids = await Topic.findAll({ where: { parentId: goal.id } });
    await kids[0].update({ masteryPercent: 60 });
    await Quiz.create({ userId: u.id, topicId: kids[0].id, title: 'q', questions: [], score: 1, total: 1 }).catch(() => {});

    const res = await api().get(`/api/v1/topics/${goal.id}`).set('Authorization', `Bearer ${token(u)}`);
    expect(res.body.data.themes).toHaveLength(2);
    expect(res.body.data.progress.mastery).toBe(30);
    expect(res.body.data.progress.current.label).toBe('Кинематика');

    const del = await api().delete(`/api/v1/topics/${goal.id}`).set('Authorization', `Bearer ${token(u)}`);
    expect(del.status).toBe(200);
    expect(await Topic.count()).toBe(0);
    expect(await Quiz.count({ where: { topicId: kids.map((k) => k.id) } })).toBe(0);
  });

  test('чужую цель не открыть и не развернуть', async () => {
    const u = await createStudentUser();
    const other = await createStudentUser();
    const { body: { data: goal } } = await post(u, '/api/v1/topics/goals', body(1));
    const [kid] = await Topic.findAll({ where: { parentId: goal.id } });
    expect((await post(other, `/api/v1/topics/${kid.id}/expand`)).status).toBe(404);
    expect((await api().get(`/api/v1/topics/${goal.id}`).set('Authorization', `Bearer ${token(other)}`)).status).toBe(404);
  });
});
