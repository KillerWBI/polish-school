const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

// Один вызов ИИ: кто, что, какой моделью и сколько стоил. Из этих строк считается остаток
// месячного бюджета пользователя (config/aiBudget.js) и расходы в админке.
const AiUsageLog = sequelize.define('AiUsageLog', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  // null — вызов без пользователя или пользователь удалён (расход платформы остаётся в учёте)
  userId:       { type: DataTypes.UUID, allowNull: true },
  task:         { type: DataTypes.STRING(40), allowNull: false },  // quiz | theory | grade | roadmap | …
  tier:         { type: DataTypes.STRING(10), allowNull: false },  // standard | premium
  provider:     { type: DataTypes.STRING(20), allowNull: false },  // groq | openrouter
  model:        { type: DataTypes.STRING(80), allowNull: false },
  inputTokens:  { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  outputTokens: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  costUsd:      { type: DataTypes.DECIMAL(12, 6), allowNull: false, defaultValue: 0 }, // бесплатный Groq — 0
  ms:           { type: DataTypes.INTEGER, allowNull: true },      // время ответа
}, { updatedAt: false });

module.exports = AiUsageLog;
