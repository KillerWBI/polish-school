const { createHomework, updateHomework } = require('../src/schemas/homework.schema');

const lessonId = '8982f419-08b4-4b58-a89c-7e1c60ceffc7';
const isoDay = (offsetDays) => new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);

describe('Схема создания задания: срок сдачи', () => {
  test('без срока (форма шлёт null) — задание создаётся', () => {
    const r = createHomework.safeParse({ description: 'x', lessonId, deadline: null });
    expect(r.success).toBe(true);
    expect(r.data.deadline).toBeNull();
  });

  test('пустая строка вместо срока — тоже «без срока»', () => {
    const r = createHomework.safeParse({ description: 'x', lessonId, deadline: '' });
    expect(r.success).toBe(true);
    expect(r.data.deadline).toBeNull();
  });

  test('срок «сегодня» (дата без времени) принимается', () => {
    expect(createHomework.safeParse({ description: 'x', lessonId, deadline: isoDay(0) }).success).toBe(true);
  });

  test('срок в прошлом отклоняется', () => {
    expect(createHomework.safeParse({ description: 'x', lessonId, deadline: isoDay(-3) }).success).toBe(false);
  });

  test('битая дата отклоняется', () => {
    expect(createHomework.safeParse({ description: 'x', lessonId, deadline: 'завтра' }).success).toBe(false);
  });
});

describe('Схема правки задания: срок сдачи', () => {
  test('null снимает срок, а не ставит 1970 год', () => {
    const r = updateHomework.safeParse({ deadline: null });
    expect(r.success).toBe(true);
    expect(r.data.deadline).toBeNull();
  });

  test('без поля — срок не трогаем', () => {
    expect(updateHomework.safeParse({ description: 'y' }).data.deadline).toBeUndefined();
  });
});
