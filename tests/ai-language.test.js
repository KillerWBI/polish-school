const { langCodeOf, aiLanguage } = require('../src/utils/aiLanguage');

// Заголовок X-Lang приходит от фронта; req.get — как у Express
const req = (lang) => ({ get: (h) => (h.toLowerCase() === 'x-lang' ? lang : undefined) });

describe('Язык, на котором пишет ИИ', () => {
  test('берётся из заголовка X-Lang', () => {
    expect(langCodeOf(req('pl'))).toBe('pl');
    expect(aiLanguage(langCodeOf(req('pl')))).toBe('польский');
  });

  test('региональный код сводится к языку', () => {
    expect(langCodeOf(req('en-US'))).toBe('en');
  });

  test('нет заголовка или неизвестный язык — русский', () => {
    expect(langCodeOf(req(undefined))).toBe('ru');
    expect(langCodeOf(req('xx'))).toBe('ru');
    expect(langCodeOf(undefined)).toBe('ru');
  });

  test('трек без сохранённого языка (создан раньше) — русский', () => {
    expect(aiLanguage(null)).toBe('русский');
  });
});

describe('Язык материалов из настроек пользователя', () => {
  const withUser = (contentLanguage, lang) => ({ ...req(lang), user: { contentLanguage } });

  test('важнее языка интерфейса', () => {
    expect(langCodeOf(withUser('de', 'pl'))).toBe('de');
  });

  test('не задан — язык интерфейса', () => {
    expect(langCodeOf(withUser(null, 'pl'))).toBe('pl');
  });
});
