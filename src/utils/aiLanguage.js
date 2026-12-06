// Язык, на котором ИИ пишет контент (треки, теорию, тесты, разбор ответов).
// Фронт шлёт язык интерфейса в заголовке X-Lang (api/client.js). Раньше язык был жёстко «русский»
// в 13 местах — польский или английский пользователь получал трек на русском.
// Промпты в aiQuiz.js написаны по-русски, поэтому и название языка для модели — по-русски.

const AI_LANG_NAMES = {
  ru: 'русский',
  uk: 'украинский',
  pl: 'польский',
  en: 'английский',
  de: 'немецкий',
  es: 'испанский',
  fr: 'французский',
};

const DEFAULT_LANG = 'ru';

// Код языка новых материалов: язык материалов из настроек (req.user.contentLanguage),
// не задан — язык интерфейса из X-Lang ('pl-PL' → 'pl'); неизвестный или пустой → 'ru'.
const langCodeOf = (req) => {
  const code = String(req?.user?.contentLanguage || req?.get?.('x-lang') || '').slice(0, 2).toLowerCase();
  return AI_LANG_NAMES[code] ? code : DEFAULT_LANG;
};

// Название языка для промпта по коду. Темы, созданные до 2026-11-28, языка не хранят — они на русском.
const aiLanguage = (code) => AI_LANG_NAMES[code] || AI_LANG_NAMES[DEFAULT_LANG];

module.exports = { AI_LANG_NAMES, langCodeOf, aiLanguage };
