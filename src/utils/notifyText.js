// Тексты уведомлений на языке того, кто их читает.
// Уведомление хранит тип и параметры (числа, имена), а не готовую фразу: так колокольчик
// показывает его на текущем языке интерфейса, а push уходит на языке получателя.
// Готовые title/body в строке остаются запасным вариантом — для типов, которых здесь нет.

const amount = (p) => `${Math.round(Number(p.amount))} ${p.currency || 'PLN'}`;
const invitation = (p) => p.label || (p.teacher ? `${p.teacher} — «${p.group}»` : `«${p.group}»`);

// Формы множественного числа по Intl.PluralRules: one / few / many / other
const plural = (lang, n, forms) => forms[new Intl.PluralRules(lang).select(n)] || forms.other;

// Обязательные параметры по типам: без них (старая запись) берётся сохранённый текст
const REQUIRED = {
  homework_graded: ['grade'],
  invoice_issued: ['number', 'total', 'currency'],
  payment_recorded: ['amount'],
  payment_submitted: ['name', 'amount'],
  payment_approved: ['amount'],
  review_due: ['count'],
};

const TEXTS = {
  ru: {
    attendance_pending: { title: 'Подтвердите посещение', body: () => 'Преподаватель отметил вас на уроке' },
    homework_assigned: { title: 'Новое домашнее задание' },
    homework_graded: { title: 'Ваше задание оценили', body: (p) => `Оценка: ${p.grade}` },
    invitation_received: { title: 'Приглашение в группу', body: invitation },
    invoice_issued: { title: 'Выставлен счёт на оплату', body: (p) => `№ ${p.number} · ${p.total} ${p.currency}` },
    payment_recorded: { title: 'Оплата зафиксирована', body: (p) => `Внесено ${amount(p)}` },
    payment_submitted: { title: 'Оплата на проверку', body: (p) => `${p.name}: ${amount(p)}` },
    payment_approved: { title: 'Оплата подтверждена', body: (p) => `${amount(p)} зачтено` },
    payment_rejected: { title: 'Оплата отклонена', body: (p) => (p.reason ? `Причина: ${p.reason}` : p.amount != null ? amount(p) : '') },
    review_due: {
      title: (p) => `${p.count} ${plural('ru', p.count, { one: 'карточка', few: 'карточки', many: 'карточек', other: 'карточки' })} на повторение`,
      body: () => 'Пройдите ежедневную сессию, чтобы закрепить материал.',
    },
  },
  uk: {
    attendance_pending: { title: 'Підтвердьте відвідування', body: () => 'Викладач позначив вас на уроці' },
    homework_assigned: { title: 'Нове домашнє завдання' },
    homework_graded: { title: 'Ваше завдання оцінили', body: (p) => `Оцінка: ${p.grade}` },
    invitation_received: { title: 'Запрошення до групи', body: invitation },
    invoice_issued: { title: 'Виставлено рахунок на оплату', body: (p) => `№ ${p.number} · ${p.total} ${p.currency}` },
    payment_recorded: { title: 'Оплату зафіксовано', body: (p) => `Внесено ${amount(p)}` },
    payment_submitted: { title: 'Оплата на перевірку', body: (p) => `${p.name}: ${amount(p)}` },
    payment_approved: { title: 'Оплату підтверджено', body: (p) => `${amount(p)} зараховано` },
    payment_rejected: { title: 'Оплату відхилено', body: (p) => (p.reason ? `Причина: ${p.reason}` : p.amount != null ? amount(p) : '') },
    review_due: {
      title: (p) => `${p.count} ${plural('uk', p.count, { one: 'картка', few: 'картки', many: 'карток', other: 'картки' })} на повторення`,
      body: () => 'Пройдіть щоденну сесію, щоб закріпити матеріал.',
    },
  },
  pl: {
    attendance_pending: { title: 'Potwierdź obecność', body: () => 'Nauczyciel oznaczył Cię na lekcji' },
    homework_assigned: { title: 'Nowe zadanie domowe' },
    homework_graded: { title: 'Twoje zadanie zostało ocenione', body: (p) => `Ocena: ${p.grade}` },
    invitation_received: { title: 'Zaproszenie do grupy', body: invitation },
    invoice_issued: { title: 'Wystawiono rachunek do zapłaty', body: (p) => `Nr ${p.number} · ${p.total} ${p.currency}` },
    payment_recorded: { title: 'Płatność zarejestrowana', body: (p) => `Wpłacono ${amount(p)}` },
    payment_submitted: { title: 'Płatność do sprawdzenia', body: (p) => `${p.name}: ${amount(p)}` },
    payment_approved: { title: 'Płatność potwierdzona', body: (p) => `Zaliczono ${amount(p)}` },
    payment_rejected: { title: 'Płatność odrzucona', body: (p) => (p.reason ? `Powód: ${p.reason}` : p.amount != null ? amount(p) : '') },
    review_due: {
      title: (p) => `${p.count} ${plural('pl', p.count, { one: 'fiszka', few: 'fiszki', many: 'fiszek', other: 'fiszki' })} do powtórki`,
      body: () => 'Zrób codzienną sesję, aby utrwalić materiał.',
    },
  },
  en: {
    attendance_pending: { title: 'Confirm your attendance', body: () => 'Your teacher marked you at a lesson' },
    homework_assigned: { title: 'New homework' },
    homework_graded: { title: 'Your homework has been graded', body: (p) => `Grade: ${p.grade}` },
    invitation_received: { title: 'Group invitation', body: invitation },
    invoice_issued: { title: 'New invoice issued', body: (p) => `No. ${p.number} · ${p.total} ${p.currency}` },
    payment_recorded: { title: 'Payment recorded', body: (p) => `Paid ${amount(p)}` },
    payment_submitted: { title: 'Payment to review', body: (p) => `${p.name}: ${amount(p)}` },
    payment_approved: { title: 'Payment confirmed', body: (p) => `${amount(p)} credited` },
    payment_rejected: { title: 'Payment rejected', body: (p) => (p.reason ? `Reason: ${p.reason}` : p.amount != null ? amount(p) : '') },
    review_due: {
      title: (p) => `${p.count} ${plural('en', p.count, { one: 'card', other: 'cards' })} to review`,
      body: () => 'Do your daily session to reinforce what you have learned.',
    },
  },
  de: {
    attendance_pending: { title: 'Bestätigen Sie Ihre Anwesenheit', body: () => 'Ihre Lehrkraft hat Sie bei einer Stunde eingetragen' },
    homework_assigned: { title: 'Neue Hausaufgabe' },
    homework_graded: { title: 'Ihre Hausaufgabe wurde bewertet', body: (p) => `Note: ${p.grade}` },
    invitation_received: { title: 'Einladung in eine Gruppe', body: invitation },
    invoice_issued: { title: 'Neue Rechnung ausgestellt', body: (p) => `Nr. ${p.number} · ${p.total} ${p.currency}` },
    payment_recorded: { title: 'Zahlung erfasst', body: (p) => `Eingezahlt: ${amount(p)}` },
    payment_submitted: { title: 'Zahlung zur Prüfung', body: (p) => `${p.name}: ${amount(p)}` },
    payment_approved: { title: 'Zahlung bestätigt', body: (p) => `${amount(p)} gutgeschrieben` },
    payment_rejected: { title: 'Zahlung abgelehnt', body: (p) => (p.reason ? `Grund: ${p.reason}` : p.amount != null ? amount(p) : '') },
    review_due: {
      title: (p) => `${p.count} ${plural('de', p.count, { one: 'Karte', other: 'Karten' })} zur Wiederholung`,
      body: () => 'Machen Sie Ihre tägliche Sitzung, um den Stoff zu festigen.',
    },
  },
  es: {
    attendance_pending: { title: 'Confirma tu asistencia', body: () => 'Tu profesor te ha marcado en una clase' },
    homework_assigned: { title: 'Nueva tarea' },
    homework_graded: { title: 'Tu tarea ha sido calificada', body: (p) => `Nota: ${p.grade}` },
    invitation_received: { title: 'Invitación a un grupo', body: invitation },
    invoice_issued: { title: 'Nueva factura emitida', body: (p) => `N.º ${p.number} · ${p.total} ${p.currency}` },
    payment_recorded: { title: 'Pago registrado', body: (p) => `Pagado: ${amount(p)}` },
    payment_submitted: { title: 'Pago por revisar', body: (p) => `${p.name}: ${amount(p)}` },
    payment_approved: { title: 'Pago confirmado', body: (p) => `${amount(p)} abonado` },
    payment_rejected: { title: 'Pago rechazado', body: (p) => (p.reason ? `Motivo: ${p.reason}` : p.amount != null ? amount(p) : '') },
    review_due: {
      title: (p) => `${p.count} ${plural('es', p.count, { one: 'tarjeta', other: 'tarjetas' })} para repasar`,
      body: () => 'Haz tu sesión diaria para afianzar lo aprendido.',
    },
  },
  fr: {
    attendance_pending: { title: 'Confirmez votre présence', body: () => 'Votre enseignant vous a marqué présent à un cours' },
    homework_assigned: { title: 'Nouveau devoir' },
    homework_graded: { title: 'Votre devoir a été noté', body: (p) => `Note : ${p.grade}` },
    invitation_received: { title: 'Invitation à un groupe', body: invitation },
    invoice_issued: { title: 'Nouvelle facture émise', body: (p) => `N° ${p.number} · ${p.total} ${p.currency}` },
    payment_recorded: { title: 'Paiement enregistré', body: (p) => `Versé : ${amount(p)}` },
    payment_submitted: { title: 'Paiement à vérifier', body: (p) => `${p.name} : ${amount(p)}` },
    payment_approved: { title: 'Paiement confirmé', body: (p) => `${amount(p)} crédité` },
    payment_rejected: { title: 'Paiement refusé', body: (p) => (p.reason ? `Motif : ${p.reason}` : p.amount != null ? amount(p) : '') },
    review_due: {
      title: (p) => `${p.count} ${plural('fr', p.count, { one: 'carte', other: 'cartes' })} à réviser`,
      body: () => 'Faites votre session quotidienne pour consolider ce que vous avez appris.',
    },
  },
};

const LANGS = Object.keys(TEXTS);
const normLang = (code) => {
  const c = String(code || '').slice(0, 2).toLowerCase();
  return LANGS.includes(c) ? c : 'ru';
};

// { title, body } на языке lang, или null — если тип неизвестен или у записи нет параметров
const renderNotification = (type, params, lang) => {
  const def = TEXTS[normLang(lang)][type];
  if (!def || !params) return null;
  if ((REQUIRED[type] || []).some((k) => params[k] == null)) return null;
  const title = typeof def.title === 'function' ? def.title(params) : def.title;
  // homework_assigned: тело — текст задания от преподавателя, его не переводим
  const body = def.body ? def.body(params) : (params.text || null);
  return { title, body: body || null };
};

module.exports = { renderNotification, normLang, LANGS };
