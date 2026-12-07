'use strict';

// Язык обращения в поддержку (X-Lang формы) — на нём уходит письмо с ответом.
// У старых обращений языка нет — ответ на них придёт по-русски, как и раньше.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('SupportTickets', 'language', { type: Sequelize.STRING(5), allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('SupportTickets', 'language');
  },
};
