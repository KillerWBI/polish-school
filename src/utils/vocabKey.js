// Ключ слова для поиска дублей: «Ticket», « ticket. » и «the ticket» — одно и то же слово.
// Диакритику НЕ убираем: в польском «sad» (сад) и «sąd» (суд) — разные слова.
// Артикль снимаем только в английском: в немецком der/die See — разные слова.
const vocabKey = (word, language) => {
  const key = String(word ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’ʼ`]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:!?"«»“”]+|[\s.,;:!?"«»“”]+$/g, '');
  return language === 'en' ? key.replace(/^(?:the|an|a) (?=\S)/, '') : key;
};

module.exports = { vocabKey };
