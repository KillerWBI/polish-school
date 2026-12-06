const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

// Личная тема ученика для самостоятельной практики (любой предмет/вопрос).
// По теме генерируются адаптивные AI-тесты; masteryPercent считается по EMA от результатов.
const Topic = sequelize.define('Topic', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  // Владелец — ученик
  userId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  title:   { type: DataTypes.STRING, allowNull: false },
  subject: { type: DataTypes.STRING, allowNull: true },
  // Учебная цель темы (одно предложение, генерируется AI вместе с роадмапом)
  goal:    { type: DataTypes.TEXT, allowNull: true },
  // Роадмап подтем (шаги от базового к продвинутому):
  // [{ id, title, order, mastery(0..100), attempts }]. Обладание считается по шагу.
  roadmap: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: [],
  },
  // % обладания темой (текущий уровень по EMA), 0..100
  masteryPercent: {
    type: DataTypes.FLOAT,
    allowNull: false,
    defaultValue: 0,
  },
  // Сколько практик пройдено
  attempts: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  lastPracticedAt: { type: DataTypes.DATE, allowNull: true },
  // Фаза 3: ученик поделился треком с учителем → учитель видит слабые места и генерит адресный тест
  sharedWithTeacher: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  // Язык контента трека (ISO-код, utils/aiLanguage). Ставится при создании по языку интерфейса;
  // NULL — трек старше 2026-11-28, его контент на русском.
  language: { type: DataTypes.STRING(5), allowNull: true },
  // Глобальная цель: трек-цель (kind 'goal') — контейнер треков-тем (parentId → цель).
  parentId: { type: DataTypes.UUID, allowNull: true },
  kind:     { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'track' }, // 'track' | 'goal'
  level:    { type: DataTypes.STRING(20), allowNull: true }, // school | university | practitioner
  // Только у цели: { summary, knowledge, skill, canDo[], practice[{title,description}], notCovered[],
  //   milestones[{at, label}] } — уровень по мере прохождения
  assessment: { type: DataTypes.JSONB, allowNull: true },
  // Тема цели создана по наброску — подробный план (модули → подтемы) ИИ составит при открытии
  pendingExpand: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
});

module.exports = Topic;
