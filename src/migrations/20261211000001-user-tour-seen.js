'use strict';

// Какие туры по вкладкам человек уже видел: { "student.vocab": 1, "off": 1 }.
// Раньше отметка жила только в localStorage браузера — на телефоне, в установленном PWA
// и после очистки браузера тур показывался снова.
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.describeTable('Users');
    if (!t.tourSeen) {
      await queryInterface.addColumn('Users', 'tourSeen', {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: {},
      });
    }
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('Users', 'tourSeen');
  },
};
