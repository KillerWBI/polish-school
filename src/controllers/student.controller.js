const sequelize = require('../config/database');
const { QueryTypes, Op } = require('sequelize');
const { Student, VocabItem, StudentLessonLog, Topic, Quiz, User } = require('../models');
const { getStudentIdsForUser, createPlaceholder } = require('../utils/students');
const { fetchChargesAndPayments } = require('./payment.controller');
const { overLimit, planOf } = require('../config/planLimits');
const { generateQuiz } = require('../services/aiQuiz');
const { enforceAi } = require('../utils/aiLimit');
const { langCodeOf, aiLanguage } = require('../utils/aiLanguage');
// FK = список 6 таблиц, где лежит ученик (см. studentFkRegistry.js). Каждый элемент —
// объект { table:'Attendances', column:'studentId', uniqueWith:[...] }. Это и есть «где искать ученика».
const FK = require('../utils/studentFkRegistry');

// POST /students — завести ученика без аккаунта вне группы (со страницы «Ученики»).
// Тот же ученик, что и добавленный внутри группы, просто пока не привязан ни к одной.
const create = async (req, res) => {
  try {
    const { name, contact } = req.body;

    const me = await User.findByPk(req.user.id, { attributes: ['plan'] });
    const usedStudents = await Student.count({ where: { teacherId: req.user.id } });
    if (overLimit(res, 'teacher', planOf(req, me), 'students', usedStudents)) return;

    const student = await createPlaceholder(req.user.id, name, contact);
    res.status(201).json({
      data: { id: student.id, name: student.name, contact: student.contact, isPlaceholder: true },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка добавления ученика' });
  }
};

// GET /students/:id/overview — всё, что учитель знает об ученике.
// Границы намеренно жёсткие: `:id` — это Student.id, который уже привязан к teacherId,
// поэтому в выборку попадают только группы, уроки, задания и оплаты ЭТОГО учителя.
// Занятия ученика у других преподавателей сюда не попадают.
const getOverview = async (req, res) => {
  try {
    const teacherId = req.user.id;

    const student = await Student.findOne({
      where: { id: req.params.id, teacherId },
      include: [{ model: User, as: 'account', attributes: ['id', 'name', 'username', 'avatar', 'email'] }],
    });
    if (!student) return res.status(404).json({ error: 'Ученик не найден' });

    const [groups, courses, attendance, homework, money] = await Promise.all([
      // Группы этого учителя, где состоит ученик
      sequelize.query(`
        SELECT g.id, g.name, g."pricePerLesson"
          FROM "GroupStudents" gs
          JOIN "Groups" g ON g.id = gs."groupId"
         WHERE gs."studentId" = :sid AND g."teacherId" = :tid
         ORDER BY g.name`,
        { replacements: { sid: student.id, tid: teacherId }, type: QueryTypes.SELECT }),

      // Индивидуальные курсы этого учителя
      sequelize.query(`
        SELECT id, name, "pricePerLesson"
          FROM "IndividualCourses"
         WHERE "studentId" = :sid AND "teacherId" = :tid
         ORDER BY "createdAt" DESC`,
        { replacements: { sid: student.id, tid: teacherId }, type: QueryTypes.SELECT }),

      // Посещаемость: только уроки этого учителя (групповые + индивидуальные)
      sequelize.query(`
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE a.present)::int AS present
          FROM "Attendances" a
          LEFT JOIN "Lessons" l           ON l.id = a."lessonId"
          LEFT JOIN "Groups" g            ON g.id = l."groupId"
          LEFT JOIN "IndividualLessons" il ON il.id = a."individualLessonId"
         WHERE a."studentId" = :sid
           AND (g."teacherId" = :tid OR il."teacherId" = :tid)`,
        { replacements: { sid: student.id, tid: teacherId }, type: QueryTypes.SELECT }),

      // Задания, которые касаются именно этого ученика: по группам, где он состоит,
      // и по его индивидуальным урокам. Задания других групп учителя сюда не входят.
      sequelize.query(`
        SELECT COUNT(*)::int AS assigned,
               COUNT(hs.id)::int AS submitted,
               COUNT(hs.grade)::int AS graded,
               COALESCE(ROUND(AVG(hs.grade)::numeric, 1), 0)::float AS "avgGrade"
          FROM "Homeworks" h
          LEFT JOIN "Lessons" l            ON l.id = h."lessonId"
          LEFT JOIN "Groups" g             ON g.id = l."groupId"
          LEFT JOIN "IndividualLessons" il ON il.id = h."individualLessonId"
          LEFT JOIN "HomeworkSubmissions" hs ON hs."homeworkId" = h.id AND hs."studentId" = :sid
         WHERE (
                 (g."teacherId" = :tid AND EXISTS (
                    SELECT 1 FROM "GroupStudents" gs
                     WHERE gs."groupId" = g.id AND gs."studentId" = :sid))
                 OR (il."teacherId" = :tid AND il."studentId" = :sid)
               )`,
        { replacements: { sid: student.id, tid: teacherId }, type: QueryTypes.SELECT }),

      fetchChargesAndPayments([student.id], teacherId),
    ]);

    const att = attendance[0] ?? { total: 0, present: 0 };
    const hw  = homework[0] ?? { assigned: 0, submitted: 0, graded: 0, avgGrade: 0 };
    const charged = money.chargedByStudent.get(student.id) ?? 0;
    const paid    = money.paidByStudent.get(student.id) ?? 0;

    res.json({
      data: {
        id:            student.id,
        name:          student.name,
        contact:       student.contact,
        isPlaceholder: !student.userId,
        username:      student.account?.username ?? null,
        avatar:        student.account?.avatar ?? null,
        email:         student.account?.email ?? null,
        since:         student.createdAt,
        groups,
        courses,
        attendance: {
          total:   att.total,
          present: att.present,
          percent: att.total ? Math.round((att.present / att.total) * 100) : 0,
        },
        homework: {
          assigned:  hw.assigned,
          submitted: hw.submitted,
          graded:    hw.graded,
          avgGrade:  hw.avgGrade,
        },
        finance: { charged, paid, debt: Math.max(charged - paid, 0) },
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения данных ученика' });
  }
};

// POST /students/:id/merge — перенести ученика без аккаунта (source) на аккаунт реального (target).
// Все записи заглушки перепривязываются на target по реестру FK (в транзакции),
// конфликты unique разрешаются «keep-target, skip-source» (дубль заглушки удаляется),
// затем заглушка удаляется. Каскад НЕ используется (5 FK = NO ACTION на delete) —
// чистим/перепривязываем явно по studentFkRegistry.
const merge = async (req, res) => {
  try {
    const teacherId = req.user.id;
    const sourceId = req.params.id;
    const { targetStudentId } = req.body;

    if (sourceId === targetStudentId) {
      return res.status(400).json({ error: 'Нельзя перенести запись саму в себя' });
    }

    // source — моя заглушка (без аккаунта)
    const source = await Student.findOne({ where: { id: sourceId, teacherId } });
    if (!source) return res.status(404).json({ error: 'Заглушка не найдена' });
    if (source.userId !== null) {
      return res.status(400).json({ error: 'Переносить можно только заглушку (без аккаунта)' });
    }

    // target — мой реальный ученик (с аккаунтом)
    const target = await Student.findOne({ where: { id: targetStudentId, teacherId } });
    if (!target) return res.status(404).json({ error: 'Целевой ученик не найден' });
    if (target.userId === null) {
      return res.status(400).json({ error: 'Переносить можно только на реального ученика (с аккаунтом)' });
    }

    let moved = 0, skipped = 0;
    // Транзакция = «всё или ничего»: если что-то упадёт посреди переноса — откатится целиком.
    await sequelize.transaction(async (t) => {
      // q — короткий помощник «выполнить SQL внутри транзакции».
      // :source / :target — это «дырки» под значения; Sequelize безопасно подставит туда
      // id заглушки и id реального ученика (вместо склейки строк руками).
      const q = (sql) => sequelize.query(sql, {
        transaction: t,
        replacements: { source: sourceId, target: targetStudentId },
      });

      // Идём по 6 таблицам и из каждой достаём 3 поля: имя таблицы, колонку, ключи уникальности.
      for (const { table, column, uniqueWith } of FK) {
        // ── ШАГ 1. Убрать дубли, иначе перенос упадёт ──
        // Пример: Вася(заглушка) и Артём(реальный) ОБА отмечены на уроке L1.
        // Если просто заменить Вася→Артём — будет две строки «L1+Артём», а база запрещает
        // (правило: один ученик = одна отметка на урок). Поэтому строку Васи на L1 сначала удаляем.
        // uniqueWith — по каким колонкам сверять «уже есть» (у посещаемости это lessonId / individualLessonId).
        for (const key of uniqueWith) {
          // cond собирает текст условия, напр.:  tgt."lessonId" = src."lessonId"
          const cond = key.map((c) => `tgt."${c}" = src."${c}"`).join(' AND ');
          // src и tgt — два ПРОЗВИЩА одной и той же таблицы: src = строки Васи, tgt = строки Артёма.
          // Смысл: «удали строки Васи, у которых у Артёма уже есть строка на том же уроке».
          const del = await q(
            `DELETE FROM "${table}" src
             WHERE src."${column}" = :source
               AND EXISTS (SELECT 1 FROM "${table}" tgt
                           WHERE tgt."${column}" = :target AND ${cond})`
          );
          skipped += del?.[1]?.rowCount ?? 0; // сколько дублей удалили
        }
        // ── ШАГ 2. Перенести остальное ──  «у всех оставшихся строк Васи поставить владельцем Артёма».
        const upd = await q(`UPDATE "${table}" SET "${column}" = :target WHERE "${column}" = :source`);
        moved += upd?.[1]?.rowCount ?? 0; // сколько строк перенесли
      }

      // Всё перевешено на Артёма → у заглушки детей не осталось, удаляем её саму.
      await Student.destroy({ where: { id: sourceId }, transaction: t });
    });

    res.json({ data: { merged: true, moved, skipped } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка переноса' });
  }
};

// DELETE /students/:id — полностью удалить заглушку из ростера вместе с её историей.
// Только свою заглушку (userId=null); реального ученика так удалить нельзя.
// Каскада на delete нет → удаляем детей явно по реестру FK, потом саму заглушку.
const remove = async (req, res) => {
  try {
    const teacherId = req.user.id;
    const studentId = req.params.id;

    const student = await Student.findOne({ where: { id: studentId, teacherId } });
    if (!student) return res.status(404).json({ error: 'Запись не найдена' });
    if (student.userId !== null) {
      return res.status(403).json({ error: 'Удалять можно только заглушку (реального ученика — нельзя)' });
    }

    await sequelize.transaction(async (t) => {
      // Пройти по всем 6 таблицам и снести строки этой заглушки
      for (const { table, column } of FK) {
        await sequelize.query(`DELETE FROM "${table}" WHERE "${column}" = :id`, {
          transaction: t, replacements: { id: studentId },
        });
      }
      await Student.destroy({ where: { id: studentId }, transaction: t });
    });

    res.json({ data: { message: 'Заглушка удалена' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка удаления' });
  }
};

// GET /students/me/progress — прогресс-центр ученика:
// streak (дней активности подряд), активность по дням (heatmap), словарь-статы, внешние занятия.
// Активность = день, когда был на уроке / сдал ДЗ / трогал словарь / записал внешнее занятие.
const getMyProgress = async (req, res) => {
  try {
    const userId = req.user.id;
    const studentIds = await getStudentIdsForUser(userId);

    // Собираем даты активности за последние 180 дней из 4 источников.
    let activityRows = [];
    if (studentIds.length) {
      activityRows = await sequelize.query(`
        SELECT day, COUNT(*)::int AS count FROM (
          SELECT l.date AS day
            FROM "Attendances" a JOIN "Lessons" l ON l.id = a."lessonId"
            WHERE a."studentId" IN (:studentIds) AND a.present = true
          UNION ALL
          SELECT il.date AS day
            FROM "Attendances" a JOIN "IndividualLessons" il ON il.id = a."individualLessonId"
            WHERE a."studentId" IN (:studentIds) AND a.present = true
          UNION ALL
          SELECT (hs."createdAt")::date AS day
            FROM "HomeworkSubmissions" hs WHERE hs."studentId" IN (:studentIds)
          UNION ALL
          SELECT (v."updatedAt")::date AS day
            FROM "VocabItems" v WHERE v."userId" = :userId
          UNION ALL
          SELECT sl.date AS day
            FROM "StudentLessonLogs" sl
            WHERE sl."userId" = :userId AND sl.date <= CURRENT_DATE
        ) src
        WHERE day >= (NOW() - INTERVAL '180 days')::date
        GROUP BY day ORDER BY day;
      `, { type: QueryTypes.SELECT, replacements: { studentIds, userId } });
    } else {
      // Нет Student-записей (не привязан к учителю) — только личные источники
      activityRows = await sequelize.query(`
        SELECT day, COUNT(*)::int AS count FROM (
          SELECT (v."updatedAt")::date AS day FROM "VocabItems" v WHERE v."userId" = :userId
          UNION ALL
          SELECT sl.date AS day
            FROM "StudentLessonLogs" sl
            WHERE sl."userId" = :userId AND sl.date <= CURRENT_DATE
        ) src
        WHERE day >= (NOW() - INTERVAL '180 days')::date
        GROUP BY day ORDER BY day;
      `, { type: QueryTypes.SELECT, replacements: { userId } });
    }

    // Нормализуем ключи в 'YYYY-MM-DD'
    const activeDays = new Set();
    const activityByDay = activityRows.map((r) => {
      const key = (r.day instanceof Date ? r.day.toISOString().slice(0, 10) : String(r.day).slice(0, 10));
      activeDays.add(key);
      return { date: key, count: r.count };
    });

    // Streak — сколько дней подряд активности заканчивая сегодня/вчера
    const dayKey = (d) => d.toISOString().slice(0, 10);
    let streak = 0;
    const cursor = new Date();
    // если сегодня активности нет — стрик может считаться от вчера
    if (!activeDays.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
    while (activeDays.has(dayKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    // Словарь-статы
    const vocab = await VocabItem.findAll({ where: { userId }, attributes: ['status'] });
    const vocabCounts = { new: 0, learning: 0, known: 0 };
    for (const v of vocab) vocabCounts[v.status] = (vocabCounts[v.status] ?? 0) + 1;

    // Свои занятия — часы и число. Только прошедшие: запланированные на будущее
    // ещё не отучены, в счётчик часов им рано
    const today = new Date().toISOString().slice(0, 10);
    const ext = await StudentLessonLog.findAll({
      where: { userId, date: { [Op.lte]: today } },
      attributes: ['durationMin'],
    });
    const extMinutes = ext.reduce((s, r) => s + (r.durationMin || 0), 0);

    res.json({
      data: {
        streak,
        activityByDay,
        vocab: { ...vocabCounts, total: vocab.length },
        external: { lessons: ext.length, hours: Math.round(extMinutes / 6) / 10 },
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения прогресса' });
  }
};

// ── Фаза 3: двусторонность (учитель видит слабые места ученика → адресный тест) ──

const WEAK_THRESHOLD = 70; // порог «слабого» обладания шагом

// Практикованные шаги трека с обладанием ниже порога
const weakStepsOf = (roadmap) =>
  (Array.isArray(roadmap) ? roadmap : []).filter(
    (s) => (s.attempts || 0) > 0 && (Number(s.mastery) || 0) < WEAK_THRESHOLD
  );

// GET /students/:id/track-insights — слабые места ученика из РАСШАРЕННЫХ им треков.
// Учитель видит только те треки, которыми ученик поделился (sharedWithTeacher=true).
const getTrackInsights = async (req, res) => {
  try {
    const teacherId = req.user.id;
    const student = await Student.findOne({ where: { id: req.params.id, teacherId } });
    if (!student) return res.status(404).json({ error: 'Ученик не найден' });
    // Заглушка без аккаунта — треков нет
    if (!student.userId) {
      return res.json({ data: { spots: [], meta: { hasAccount: false, sharing: false, sharedCount: 0, totalTracks: 0 } } });
    }

    const [shared, totalTracks] = await Promise.all([
      Topic.findAll({
        where: { userId: student.userId, sharedWithTeacher: true },
        attributes: ['id', 'title', 'roadmap'],
      }),
      Topic.count({ where: { userId: student.userId } }),
    ]);

    const spots = [];
    for (const t of shared) {
      for (const step of weakStepsOf(t.roadmap)) {
        spots.push({
          topicId: t.id, topicTitle: t.title,
          stepId: step.id, stepTitle: step.title,
          mastery: Math.round(Number(step.mastery) || 0), attempts: step.attempts || 0,
        });
      }
    }
    spots.sort((a, b) => a.mastery - b.mastery); // слабейшие первыми

    res.json({
      data: {
        spots: spots.slice(0, 30),
        meta: { hasAccount: true, sharing: shared.length > 0, sharedCount: shared.length, totalTracks },
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения слабых мест ученика' });
  }
};

// POST /students/:id/targeted-quiz — AI-тест по выбранным слабым подтемам → в библиотеку тестов учителя.
// Body { spots: [{ topicId, stepTitle }], count? }. Подтемы разрешены только из расшаренных учеником треков.
// Готовый тест учитель прикрепляет к ДЗ обычным флоу (Homework.quizId).
const generateTargetedQuiz = async (req, res) => {
  try {
    const teacherId = req.user.id;
    const student = await Student.findOne({ where: { id: req.params.id, teacherId } });
    if (!student) return res.status(404).json({ error: 'Ученик не найден' });
    if (!student.userId) return res.status(400).json({ error: 'У ученика нет аккаунта' });

    const picked = Array.isArray(req.body.spots) ? req.body.spots : [];
    if (!picked.length) return res.status(400).json({ error: 'Не выбраны слабые места' });

    // Разрешены только подтемы из расшаренных этим учеником треков
    const shared = await Topic.findAll({
      where: { userId: student.userId, sharedWithTeacher: true },
      attributes: ['id', 'title', 'roadmap'],
    });
    const allowed = new Map(shared.map((t) => [t.id, t]));

    const subtitles = [];
    for (const s of picked) {
      const t = allowed.get(s.topicId);
      if (!t) continue;
      const step = (Array.isArray(t.roadmap) ? t.roadmap : []).find((st) => st.title === s.stepTitle);
      if (step) subtitles.push(`${t.title} — ${step.title}`);
    }
    if (!subtitles.length) return res.status(400).json({ error: 'Выбранные темы недоступны' });

    if (await enforceAi(res, teacherId, 'teacher')) return; // дневной лимит ИИ

    const count = Math.min(Math.max(Number(req.body.count) || 6, 3), 12);
    // Тест учитель генерирует для своей библиотеки — на языке своего интерфейса
    const language = aiLanguage(langCodeOf(req));
    const questions = await generateQuiz({
      topic: subtitles.join('; '),
      count,
      difficulty: 'medium',
      type: 'mixed', // варианты-ловушки + «впишите ответ»: проверяет знание, а не угадывание
      language,
      userId: teacherId,
    });

    const label = `Слабые места: ${subtitles.slice(0, 6).join('; ')}`;
    const quiz = await Quiz.create({
      teacherId,
      topic: label.slice(0, 255),
      type: 'mixed',
      difficulty: 'medium',
      language,
      questions,
    });

    res.status(201).json({ data: quiz });
  } catch (err) {
    if (err.code === 'NO_AI_KEY') {
      return res.status(503).json({ error: 'AI не настроен: добавьте AI_API_KEY в .env бэкенда', code: 'NO_AI_KEY' });
    }
    console.error('generateTargetedQuiz:', err.message);
    res.status(502).json({ error: err.message || 'Не удалось сгенерировать тест', code: err.code || 'AI_ERROR' });
  }
};

module.exports = { create, getOverview, merge, remove, getMyProgress, getTrackInsights, generateTargetedQuiz };
