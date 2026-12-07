'use strict';

// Уведомления: тип + параметры вместо готовой русской фразы (utils/notifyText),
// и язык интерфейса пользователя — на нём уходит push.
// Старые записи получают параметры, разобранные из русского текста, — тогда и они
// показываются на языке интерфейса. Что не разобралось, остаётся как было.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('Notifications', 'params', { type: Sequelize.JSONB, allowNull: true });
    await queryInterface.addColumn('Users', 'uiLanguage', { type: Sequelize.STRING(5), allowNull: true });

    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`UPDATE "Notifications" SET params = '{}'::jsonb WHERE type = 'attendance_pending'`);
    await q(`UPDATE "Notifications" SET params = jsonb_build_object('text', body) WHERE type = 'homework_assigned'`);
    await q(`UPDATE "Notifications" SET params = jsonb_build_object('label', body) WHERE type = 'invitation_received' AND body IS NOT NULL`);
    await q(`UPDATE "Notifications" SET params = jsonb_build_object('count', (regexp_match(title, '^([0-9]+)'))[1]::int)
             WHERE type = 'review_due' AND title ~ '^[0-9]+'`);
    await q(`UPDATE "Notifications" SET params = jsonb_build_object('grade', (regexp_match(body, '^Оценка: (.+)$'))[1])
             WHERE type = 'homework_graded' AND body ~ '^Оценка: '`);
    await q(`UPDATE "Notifications" SET params = jsonb_build_object('amount', (regexp_match(body, '([0-9]+) zł'))[1]::int, 'currency', 'PLN')
             WHERE type IN ('payment_recorded', 'payment_approved') AND body ~ '[0-9]+ zł'`);
    await q(`UPDATE "Notifications" SET params = jsonb_build_object('name', m[1], 'amount', m[2]::int, 'currency', 'PLN')
             FROM (SELECT id AS nid, regexp_match(body, '^(.*): ([0-9]+) zł$') AS m FROM "Notifications" WHERE type = 'payment_submitted') x
             WHERE id = x.nid AND x.m IS NOT NULL`);
    await q(`UPDATE "Notifications" SET params = jsonb_build_object('reason', (regexp_match(body, '^Причина: (.*)$'))[1])
             WHERE type = 'payment_rejected' AND body ~ '^Причина: '`);
    await q(`UPDATE "Notifications" SET params = jsonb_build_object('amount', (regexp_match(body, '^([0-9]+) zł$'))[1]::int, 'currency', 'PLN')
             WHERE type = 'payment_rejected' AND body ~ '^[0-9]+ zł$'`);
    await q(`UPDATE "Notifications" SET params = jsonb_build_object('number', m[1], 'total', m[2], 'currency', m[3])
             FROM (SELECT id AS nid, regexp_match(body, '^№ ([^ ]+) · ([^ ]+) ([A-Z]{3})$') AS m FROM "Notifications" WHERE type = 'invoice_issued') x
             WHERE id = x.nid AND x.m IS NOT NULL`);
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('Users', 'uiLanguage');
    await queryInterface.removeColumn('Notifications', 'params');
  },
};
