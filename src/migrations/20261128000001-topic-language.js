'use strict';

// Язык трека: ИИ пишет роадмап, теорию, практику и разбор ответов на языке интерфейса ученика.
// Язык фиксируется при создании, чтобы один трек не оказался на разных языках,
// если ученик потом сменит язык интерфейса. NULL — трек создан раньше (контент на русском).
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.describeTable('Topics');
    if (!t.language) {
      await queryInterface.addColumn('Topics', 'language', {
        type: Sequelize.STRING(5),
        allowNull: true,
      });
    }
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('Topics', 'language');
  },
};
