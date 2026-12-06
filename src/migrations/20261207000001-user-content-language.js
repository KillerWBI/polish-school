'use strict';

// Язык материалов пользователя: на нём ИИ пишет новые треки, теорию, тесты и разбор ответов.
// NULL — как язык интерфейса (заголовок X-Lang), так было до этой настройки.
// Уже созданное не переводится: язык трека зафиксирован в Topics.language.
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.describeTable('Users');
    if (!t.contentLanguage) {
      await queryInterface.addColumn('Users', 'contentLanguage', {
        type: Sequelize.STRING(5),
        allowNull: true,
      });
    }
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('Users', 'contentLanguage');
  },
};
