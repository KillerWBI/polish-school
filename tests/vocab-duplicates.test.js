const { token, api, resetDb, createStudentUser } = require('./helpers');
const { VocabItem } = require('../src/models');
const { vocabKey } = require('../src/utils/vocabKey');

// ИИ-набор слов: в словарь не должны попадать ни повторы внутри набора, ни уже имеющиеся слова
describe('Генерация слов без дублей', () => {
  const realFetch = global.fetch;
  const realKey = process.env.AI_API_KEY;
  let student; let prompts;

  // Каждый запрос к ИИ получает следующий набор из списка (последний — для всех остальных)
  const aiAnswers = (...batches) => {
    prompts = [];
    global.fetch = async (_url, opts) => {
      const batch = batches[Math.min(prompts.length, batches.length - 1)];
      prompts.push(JSON.parse(opts.body).messages[1].content);
      if (batch instanceof Error) return new Response('{}', { status: 500 });
      const words = batch.map((word) => ({ word, translation: `п-${word}`, example: '' }));
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ words }) } }] }), { status: 200 });
    };
  };
  const generate = (count) => api().post('/api/v1/vocab/generate')
    .set('Authorization', `Bearer ${token(student)}`)
    .send({ language: 'en', nativeLanguage: 'ru', topic: 'аэропорт', count });
  const have = (word, language = 'en') => VocabItem.create({ userId: student.id, word, translation: 'x', language });
  const saved = async () => (await VocabItem.findAll({ where: { userId: student.id } })).map((v) => v.word).sort();

  beforeEach(async () => {
    process.env.AI_API_KEY = 'test';
    await resetDb();
    student = await createStudentUser();
  });
  afterAll(() => {
    global.fetch = realFetch;
    if (realKey === undefined) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = realKey;
  });

  test('повторы внутри ответа отброшены, недостающее добрано', async () => {
    aiAnswers(['airport', 'ticket', 'ticket', 'Ticket', 'the ticket'], ['gate', 'luggage', 'pilot']);
    const res = await generate(5);
    expect(res.status).toBe(201);
    expect(res.body.meta.added).toBe(5);
    expect(await saved()).toEqual(['airport', 'gate', 'luggage', 'pilot', 'ticket']);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('ровно 3');
  });

  test('слова из словаря не добавляются повторно, в том числе старые без языка', async () => {
    await have('Ticket');
    await have('gate', null);
    aiAnswers(['ticket', 'gate', 'airport'], ['pilot', 'visa']);
    const res = await generate(3);
    expect(res.status).toBe(201);
    expect(await saved()).toEqual(['Ticket', 'airport', 'gate', 'pilot', 'visa']);
  });

  const fillDictionary = async () => {
    await student.update({ plan: 'pro' });
    await VocabItem.bulkCreate(Array.from({ length: 301 }, (_, i) => ({
      userId: student.id, word: i ? `w${i}` : 'oldest', translation: 'x', language: 'en',
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
    })));
  };

  test('слово дальше первых 300 в словаре тоже считается дублем', async () => {
    await fillDictionary();
    aiAnswers(['oldest'], ['fresh']);
    const res = await generate(1);
    expect(res.status).toBe(201);
    expect(res.body.data.map((v) => v.word)).toEqual(['fresh']);
  });
  test('добор упал — сохраняем то, что уже набрали', async () => {
    aiAnswers(['airport', 'airport'], new Error('500'));
    const res = await generate(2);
    expect(res.status).toBe(201);
    expect(await saved()).toEqual(['airport']);
  });

  test('ИИ даёт только известные слова — понятная ошибка, не больше трёх запросов', async () => {
    await have('ticket');
    aiAnswers(['ticket']);
    const res = await generate(5);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NO_NEW_WORDS');
    expect(prompts).toHaveLength(3);
    expect(await saved()).toEqual(['ticket']);
  });

  test('ключ: польская диакритика различает слова', () => {
    expect(vocabKey('sad', 'pl')).not.toBe(vocabKey('sąd', 'pl'));
    expect(vocabKey(' The  Ticket. ', 'en')).toBe('ticket');
    expect(vocabKey('a', 'en')).toBe('a');
  });
});
