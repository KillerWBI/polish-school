import { describe, it, expect } from 'vitest';
import { renderNotification, LANGS } from '../src/utils/notifyText.js';

const TYPES = {
  attendance_pending: {},
  homework_assigned: { text: 'Упражнение 5' },
  homework_graded: { grade: 5 },
  invitation_received: { teacher: 'Anna', group: 'B1' },
  invoice_issued: { number: 7, total: '120.00', currency: 'EUR' },
  payment_recorded: { amount: 100, currency: 'EUR' },
  payment_submitted: { name: 'Jan', amount: 50, currency: 'PLN' },
  payment_approved: { amount: 50, currency: 'PLN' },
  payment_rejected: { reason: 'blur', amount: 50, currency: 'PLN' },
  review_due: { count: 5 },
};

describe('тексты уведомлений', () => {
  it('у каждого типа есть текст на каждом языке', () => {
    for (const lang of LANGS) {
      for (const [type, params] of Object.entries(TYPES)) {
        const r = renderNotification(type, params, lang);
        expect(r?.title, `${lang}.${type}`).toBeTruthy();
      }
    }
  });

  it('не на русском — без кириллицы (кроме текста задания)', () => {
    for (const lang of ['pl', 'en', 'de', 'es', 'fr']) {
      for (const [type, params] of Object.entries(TYPES)) {
        const r = renderNotification(type, params, lang);
        const text = r.title + ' ' + (type === 'homework_assigned' ? '' : r.body || '');
        expect(text, `${lang}.${type}`).not.toMatch(/[А-Яа-я]/);
      }
    }
  });

  it('множественное число и валюта преподавателя', () => {
    expect(renderNotification('review_due', { count: 5 }, 'ru').title).toBe('5 карточек на повторение');
    expect(renderNotification('review_due', { count: 2 }, 'pl').title).toBe('2 fiszki do powtórki');
    expect(renderNotification('review_due', { count: 1 }, 'en').title).toBe('1 card to review');
    expect(renderNotification('payment_recorded', { amount: 99.6, currency: 'EUR' }, 'en').body).toBe('Paid 100 EUR');
  });

  it('старая запись без параметров и неизвестный язык', () => {
    expect(renderNotification('review_due', null, 'pl')).toBeNull();
    expect(renderNotification('review_due', {}, 'pl')).toBeNull();
    expect(renderNotification('unknown', {}, 'pl')).toBeNull();
    expect(renderNotification('homework_graded', { grade: 4 }, 'xx').title).toBe('Ваше задание оценили');
  });
});
