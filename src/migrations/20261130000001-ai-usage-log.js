'use strict';

/**
 * Учёт вызовов ИИ: модель, токены, стоимость.
 *
 * Строка на вызов, а не счётчик в Users: по строкам видно, ЧТО съело деньги (задача, модель),
 * и месячный остаток считается суммой за текущий месяц — без крона, который обнулял бы счётчик.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('AiUsageLogs', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
        primaryKey: true,
      },
      userId: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'Users', key: 'id' },
        // Пользователь удалён — его расход остаётся в итогах платформы, без привязки к человеку
        onDelete: 'SET NULL',
      },
      task:         { type: Sequelize.STRING(40), allowNull: false },
      tier:         { type: Sequelize.STRING(10), allowNull: false },
      provider:     { type: Sequelize.STRING(20), allowNull: false },
      model:        { type: Sequelize.STRING(80), allowNull: false },
      inputTokens:  { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      outputTokens: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      costUsd:      { type: Sequelize.DECIMAL(12, 6), allowNull: false, defaultValue: 0 },
      ms:           { type: Sequelize.INTEGER, allowNull: true },
      createdAt:    { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });

    // Горячий путь: «сколько этот пользователь потратил в этом месяце» перед платным вызовом
    await queryInterface.addIndex('AiUsageLogs', ['userId', 'createdAt'], { name: 'ai_usage_logs_user_created_idx' });
    // Итоги месяца по платформе в админке
    await queryInterface.addIndex('AiUsageLogs', ['createdAt'], { name: 'ai_usage_logs_created_idx' });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('AiUsageLogs');
  },
};
