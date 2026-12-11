'use strict';

// Откуда пришёл человек при регистрации: метка ?ref=/utm_source= из ссылки (fb-korepetycje)
// или сайт, с которого перешли (facebook.com). Пусто — набрал адрес сам или источник неизвестен.
// Нужна, чтобы видеть, какой канал продвижения приносит регистрации, а не только клики.
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.describeTable('Users');
    if (!t.signupSource) {
      await queryInterface.addColumn('Users', 'signupSource', { type: Sequelize.STRING(60), allowNull: true });
    }
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('Users', 'signupSource');
  },
};
