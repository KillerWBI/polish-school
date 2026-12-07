import { describe, it, expect, vi, beforeAll } from 'vitest';

let email;
beforeAll(async () => {
  delete process.env.RESEND_API_KEY; // режим разработки: письмо возвращается, а не уходит
  vi.spyOn(console, 'log').mockImplementation(() => {});
  email = await import('../src/services/email.js');
});

const LANGS = ['ru', 'uk', 'pl', 'en', 'de', 'es', 'fr'];

// Все письма с одинаковыми данными — на каждом языке
const all = (lang) => Promise.all([
  email.sendVerificationEmail('a@b.c', 'Anna', 'tok', lang),
  email.sendPasswordResetEmail('a@b.c', 'Anna', 'tok', lang),
  email.sendLessonRequestEmail('a@b.c', 'Anna', 'Jan', 'Math', lang),
  email.sendLessonReminderEmail('a@b.c', 'Anna', { date: '2026-12-08', time: '17:30:00', topic: 'Fractions', lessonLink: 'https://meet.example/x', teacherName: 'Jan' }, lang),
  email.sendHomeworkReminderEmail('a@b.c', 'Anna', { description: 'Ex. 5', deadline: new Date('2026-12-08T10:00:00Z'), lessonTitle: 'B1' }, lang),
  email.sendSupportReplyEmail('a@b.c', 'Anna', { subject: 'Login', reply: 'Fixed' }, lang),
  email.sendStudentInviteEmail('a@b.c', { teacherName: 'Jan', groupName: 'B1', token: 'tok' }, lang),
  email.sendTeacherInviteEmail('a@b.c', { studentName: 'Anna', subject: 'Math', token: 'tok' }, lang),
]);

describe('письма на языке получателя', () => {
  it('каждое письмо собирается на каждом языке', async () => {
    for (const lang of LANGS) {
      for (const m of await all(lang)) {
        expect(m.subject, lang).toBeTruthy();
        expect(m.html, lang).toContain(`<html lang="${lang}">`);
      }
    }
  });

  it('не на русском и украинском — без кириллицы', async () => {
    for (const lang of ['pl', 'en', 'de', 'es', 'fr']) {
      for (const m of await all(lang)) {
        expect(m.subject + m.html, lang).not.toMatch(/[А-Яа-яЁё]/);
      }
    }
  });

  it('незнакомый язык — русский; дата по языку письма', async () => {
    const [verify] = await all('xx');
    expect(verify.subject).toBe('Подтвердите email — Peravenor');
    const pl = await email.sendLessonReminderEmail('a@b.c', 'A', { date: '2026-12-08', time: '17:30:00' }, 'pl');
    expect(pl.subject).toContain('8 grudnia 2026 17:30');
  });

  it('ввод пользователей экранируется, javascript:-ссылка не становится кнопкой', async () => {
    const m = await email.sendStudentInviteEmail('a@b.c', { teacherName: '<img src=x>', groupName: 'B1', token: 't' }, 'en');
    expect(m.html).not.toContain('<img src=x>');
    expect(m.html).toContain('&lt;img src=x&gt;');
    const r = await email.sendLessonReminderEmail('a@b.c', 'A', { date: '2026-12-08', time: '10:00', lessonLink: 'javascript:alert(1)' }, 'en');
    expect(r.html).not.toContain('javascript:');
  });
});
