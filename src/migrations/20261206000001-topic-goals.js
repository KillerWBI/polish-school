'use strict';

// Глобальная цель («Механика»): трек-цель (kind = 'goal') объединяет треки-темы (parentId).
//   level       — желаемый уровень (school / university / practitioner)
//   assessment  — что будет знать и уметь ученик, пройдя цель, и какая нужна практика (от ИИ)
//   pendingExpand — тема цели создана по наброску, подробный план ИИ ещё не составил
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.describeTable('Topics');
    if (!t.parentId) {
      await queryInterface.addColumn('Topics', 'parentId', {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'Topics', key: 'id' },
        onDelete: 'CASCADE',
      });
      await queryInterface.addIndex('Topics', ['parentId']);
    }
    if (!t.kind) {
      await queryInterface.addColumn('Topics', 'kind', {
        type: Sequelize.STRING(10), allowNull: false, defaultValue: 'track',
      });
    }
    if (!t.level) {
      await queryInterface.addColumn('Topics', 'level', { type: Sequelize.STRING(20), allowNull: true });
    }
    if (!t.assessment) {
      await queryInterface.addColumn('Topics', 'assessment', { type: Sequelize.JSONB, allowNull: true });
    }
    if (!t.pendingExpand) {
      await queryInterface.addColumn('Topics', 'pendingExpand', {
        type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false,
      });
    }
  },
  async down(queryInterface) {
    for (const c of ['pendingExpand', 'assessment', 'level', 'kind', 'parentId']) {
      await queryInterface.removeColumn('Topics', c);
    }
  },
};
