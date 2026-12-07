const { Op } = require('sequelize');
const { PaymentRecord, Attendance, Lesson, IndividualLesson, Group, User, Student } = require('../models');
const { getStudentIdsForUser, getTeacherStudentIds } = require('../utils/students');
const { createNotification } = require('../utils/notify');
const { isAllowedUploadUrl } = require('../utils/cloudinary');

// Валюта преподавателя — для суммы в уведомлении об оплате
const currencyOfTeacher = async (teacherId) =>
  (await User.findByPk(teacherId, { attributes: ['currency'] }))?.currency || 'PLN';

// getTeacherStudentIds — все Student.id учителя из таблицы Student (utils/students.js).
// Раньше тут был локальный вариант через GroupStudent+IndividualCourse — он терял учеников
// с одними лишь разовыми инд.уроками (individualCourseId=null) и учеников, убранных из групп
// (но с историей долга). Таблица Student покрывает всех учеников ростера.

// Долг ученика — РАЗБИВКОЙ ПО ВАЛЮТАМ: { PLN: 500, EUR: 40 }.
// Раньше возвращалось одно число: долги всех преподавателей складывались подряд.
// Пока валюта была одна на всех, это работало; с валютой преподавателя такое
// сложение даёт бессмыслицу (100 PLN + 20 EUR = 120 «чего-то»). Свести к одной
// цифре можно только по курсу — а это уже показ, и он живёт на фронте.
const getStudentDebtTotal = async (studentId) => {
  // Начислено по каждому учителю (из посещений)
  const charged = await computeChargedByTeacher(studentId);

  const records = await PaymentRecord.findAll({
    where: { studentId, status: 'approved' },
    attributes: ['teacherId', 'amount'],
  });
  // Map: teacherId → сумма оплаченного
  const paid = new Map();
  for (const r of records) {
    paid.set(r.teacherId, (paid.get(r.teacherId) ?? 0) + parseFloat(r.amount));
  }

  const teacherIds = [...new Set([...charged.keys(), ...paid.keys()])];
  if (!teacherIds.length) return {};

  const teachers = await User.findAll({
    where: { id: teacherIds },
    attributes: ['id', 'currency'],
  });
  const currencyOf = new Map(teachers.map(t => [t.id, t.currency || 'PLN']));

  // Долг по каждому учителю → в корзину его валюты.
  // Переплата не уводит в минус на уровне ОДНОГО преподавателя: иначе аванс одному
  // маскировал бы долг другому в той же валюте.
  const byCurrency = {};
  for (const teacherId of teacherIds) {
    const amount = (charged.get(teacherId) ?? 0) - (paid.get(teacherId) ?? 0);
    if (amount <= 0) continue;
    const cur = currencyOf.get(teacherId) || 'PLN';
    byCurrency[cur] = (byCurrency[cur] ?? 0) + amount;
  }
  return byCurrency;
};

// Три пакетных запроса: начислено и оплачено по каждому ученику для данного учителя.
// Используется в getTeacherDebtTotal и getDebtsForTeacher — единый источник истины.
const fetchChargesAndPayments = async (studentIds, teacherId) => {
  const chargedByStudent = new Map();
  const add = (sid, price) =>
    chargedByStudent.set(sid, (chargedByStudent.get(sid) ?? 0) + (parseFloat(price) || 0));

  const [groupAtt, indAtt, payRecords] = await Promise.all([
    Attendance.findAll({
      where: { studentId: studentIds, present: true },
      attributes: ['studentId'],
      include: [{
        model: Lesson, required: true, attributes: ['id'],
        include: [{ model: Group, required: true, where: { teacherId }, attributes: ['pricePerLesson'] }],
      }],
    }),
    Attendance.findAll({
      where: { studentId: studentIds, present: true },
      attributes: ['studentId'],
      include: [{ model: IndividualLesson, required: true, where: { teacherId }, attributes: ['pricePerLesson'] }],
    }),
    PaymentRecord.findAll({
      where: { studentId: studentIds, teacherId, status: 'approved' },
      attributes: ['studentId', 'amount'],
    }),
  ]);

  for (const a of groupAtt) add(a.studentId, a.Lesson.Group.pricePerLesson);
  for (const a of indAtt)   add(a.studentId, a.IndividualLesson.pricePerLesson);

  const paidByStudent = new Map();
  for (const r of payRecords)
    paidByStudent.set(r.studentId, (paidByStudent.get(r.studentId) ?? 0) + (parseFloat(r.amount) || 0));

  return { chargedByStudent, paidByStudent };
};

// Сколько учителю должны ВСЕ его ученики суммарно (для KPI дашборда).
const getTeacherDebtTotal = async (teacherId) => {
  const studentIds = await getTeacherStudentIds(teacherId);
  if (!studentIds.length) return 0;

  const { chargedByStudent, paidByStudent } = await fetchChargesAndPayments(studentIds, teacherId);

  let total = 0;
  for (const sid of studentIds)
    total += Math.max((chargedByStudent.get(sid) ?? 0) - (paidByStudent.get(sid) ?? 0), 0);
  return total;
};

// Начислено студенту по каждому учителю: сумма цен подтверждённых посещений.
// Возвращает Map: teacherId → число (сумма в валюте).
const computeChargedByTeacher = async (studentId) => {
  const charged = new Map();

  // Групповые посещения: Attendance → Lesson → Group (teacherId + pricePerLesson)
  const groupAttendances = await Attendance.findAll({
    where: { studentId, present: true },
    include: [{
      model: Lesson,
      required: true,
      include: [{ model: Group, required: true, attributes: ['teacherId', 'pricePerLesson'] }],
    }],
  });
  for (const a of groupAttendances) {
    const { teacherId, pricePerLesson } = a.Lesson.Group;
    const price = parseFloat(pricePerLesson) || 0;
    charged.set(teacherId, (charged.get(teacherId) ?? 0) + price);
  }

  // Индивидуальные посещения: Attendance → IndividualLesson (teacherId + pricePerLesson)
  const indAttendances = await Attendance.findAll({
    where: { studentId, present: true },
    include: [{
      model: IndividualLesson,
      required: true,
      attributes: ['teacherId', 'pricePerLesson'],
    }],
  });
  for (const a of indAttendances) {
    const { teacherId, pricePerLesson } = a.IndividualLesson;
    const price = parseFloat(pricePerLesson) || 0;
    charged.set(teacherId, (charged.get(teacherId) ?? 0) + price);
  }

  return charged;
};

// POST /payments/record — учитель вносит оплату от ученика (вручную)
const recordPayment = async (req, res) => {
  try {
    const teacherId = req.user.id;
    const { studentId, amount, method } = req.body;

    // studentId — это Student.id; проверяем, что эта запись принадлежит учителю
    const student = await Student.findOne({ where: { id: studentId, teacherId } });
    if (!student) return res.status(403).json({ error: 'Этот ученик не в вашем ростере' });

    // source='manual' — оплату внёс учитель руками (онлайн-платёжка проставит 'online')
    const record = await PaymentRecord.create({
      studentId, teacherId, amount, method: method || 'cash', source: 'manual',
    });

    // Уведомляем ученика, что учитель зафиксировал оплату (fire-and-forget)
    if (student.userId) {
      createNotification(student.userId, {
        type: 'payment_recorded',
        params: { amount: Number(amount), currency: await currencyOfTeacher(teacherId) },
        link: '/payments',
      });
    }

    res.status(201).json({ data: record });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка записи оплаты' });
  }
};

// GET /payments/history — история оплат учителя с фильтрами (?studentId=&method=&from=&to=)
// Возвращает список записей + сводку { total, byMethod } по этому фильтру.
const getPaymentHistory = async (req, res) => {
  try {
    const teacherId = req.user.id;
    const { studentId, method, from, to, status } = req.query;

    const where = { teacherId };
    if (studentId) where.studentId = studentId;
    if (method) where.method = method;
    if (status) where.status = status; // pending | approved | rejected
    if (from || to) {
      where.paidAt = {};
      if (from) where.paidAt[Op.gte] = new Date(from);
      if (to) {
        const end = new Date(to);
        end.setHours(23, 59, 59, 999); // включаем весь день «to»
        where.paidAt[Op.lte] = end;
      }
    }

    const records = await PaymentRecord.findAll({
      where,
      order: [['paidAt', 'DESC']],
      include: [{ model: Student, as: 'student', attributes: ['id', 'name'] }],
    });

    // Сводка «поступило» — только по подтверждённым (approved) записям
    const byMethod = {};
    let total = 0;
    for (const r of records) {
      if (r.status !== 'approved') continue;
      const amt = parseFloat(r.amount) || 0;
      total += amt;
      byMethod[r.method] = (byMethod[r.method] ?? 0) + amt;
    }

    const data = records.map((r) => ({
      id: r.id,
      amount: parseFloat(r.amount) || 0,
      method: r.method,
      source: r.source,
      status: r.status,
      rejectionReason: r.rejectionReason,
      screenshotUrl: r.screenshotUrl,
      paidAt: r.paidAt,
      reviewedAt: r.reviewedAt,
      student: r.student ? { id: r.student.id, name: r.student.name } : null,
    }));

    res.json({ data, summary: { total, byMethod } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения истории оплат' });
  }
};

// GET /payments/my-history — ученик видит свою историю оплат (по всем учителям)
// Ответ: { data: [{ id, amount, method, source, paidAt, teacher }], summary: { total, byMethod } }
const getMyPaymentHistory = async (req, res) => {
  try {
    const myStudentIds = await getStudentIdsForUser(req.user.id);
    if (!myStudentIds.length) return res.json({ data: [], summary: { total: 0, byMethod: {} } });

    const { method, from, to, status } = req.query;
    const where = { studentId: myStudentIds };
    if (method) where.method = method;
    if (status) where.status = status;
    if (from || to) {
      where.paidAt = {};
      if (from) where.paidAt[Op.gte] = new Date(from);
      if (to) {
        const end = new Date(to);
        end.setHours(23, 59, 59, 999);
        where.paidAt[Op.lte] = end;
      }
    }

    const records = await PaymentRecord.findAll({
      where,
      order: [['paidAt', 'DESC']],
      include: [{ model: User, as: 'teacher', attributes: ['id', 'name'] }],
    });

    // «Оплачено» — только подтверждённые
    const byMethod = {};
    let total = 0;
    for (const r of records) {
      if (r.status !== 'approved') continue;
      const amt = parseFloat(r.amount) || 0;
      total += amt;
      byMethod[r.method] = (byMethod[r.method] ?? 0) + amt;
    }

    const data = records.map((r) => ({
      id: r.id,
      amount: parseFloat(r.amount) || 0,
      method: r.method,
      source: r.source,
      status: r.status,
      rejectionReason: r.rejectionReason,
      screenshotUrl: r.screenshotUrl,
      paidAt: r.paidAt,
      reviewedAt: r.reviewedAt,
      teacher: r.teacher ? { id: r.teacher.id, name: r.teacher.name } : null,
    }));

    res.json({ data, summary: { total, byMethod } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения истории оплат' });
  }
};

// GET /payments/debt — студент видит долг по каждому учителю
const getDebt = async (req, res) => {
  try {
    const myStudentIds = await getStudentIdsForUser(req.user.id);
    if (!myStudentIds.length) return res.json({ data: [] });

    // Три пакетных запроса вместо 3×N: по всем Student-записям пользователя сразу
    const [groupAtt, indAtt, payRecords] = await Promise.all([
      Attendance.findAll({
        where: { studentId: myStudentIds, present: true },
        attributes: ['studentId'],
        include: [{
          model: Lesson, required: true, attributes: ['id'],
          include: [{ model: Group, required: true, attributes: ['teacherId', 'pricePerLesson'] }],
        }],
      }),
      Attendance.findAll({
        where: { studentId: myStudentIds, present: true },
        attributes: ['studentId'],
        include: [{ model: IndividualLesson, required: true, attributes: ['teacherId', 'pricePerLesson'] }],
      }),
      PaymentRecord.findAll({
        where: { studentId: myStudentIds, status: 'approved' },
        attributes: ['teacherId', 'amount'],
      }),
    ]);

    const charged = new Map(); // teacherId → начислено
    const paid = new Map();    // teacherId → оплачено

    for (const a of groupAtt) {
      const { teacherId, pricePerLesson } = a.Lesson.Group;
      charged.set(teacherId, (charged.get(teacherId) ?? 0) + (parseFloat(pricePerLesson) || 0));
    }
    for (const a of indAtt) {
      const { teacherId, pricePerLesson } = a.IndividualLesson;
      charged.set(teacherId, (charged.get(teacherId) ?? 0) + (parseFloat(pricePerLesson) || 0));
    }
    for (const r of payRecords) {
      paid.set(r.teacherId, (paid.get(r.teacherId) ?? 0) + (parseFloat(r.amount) || 0));
    }

    // Объединяем все teacherId из обоих источников
    const teacherIds = [...new Set([...charged.keys(), ...paid.keys()])];
    if (teacherIds.length === 0) return res.json({ data: [] });

    const teachers = await User.findAll({
      where: { id: teacherIds },
      attributes: ['id', 'name', 'email', 'currency'],
    });
    const teacherMap = new Map(teachers.map(t => [t.id, t]));

    const data = teacherIds.map(teacherId => {
      const chargedAmt = charged.get(teacherId) ?? 0;
      const paidAmt    = paid.get(teacherId) ?? 0;
      return {
        teacher: teacherMap.get(teacherId),
        // Валюта преподавателя: суммы ниже — в ней. Ученик может учиться у двоих
        // с разными валютами, поэтому она идёт в каждой строке, а не одна на ответ.
        currency: teacherMap.get(teacherId)?.currency || 'PLN',
        charged: chargedAmt,
        paid:    paidAmt,
        balance: chargedAmt - paidAmt,
      };
    });

    res.json({ data });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения долга' });
  }
};

//[{ student: {id, name, email}, charged, paid, balance }]
const getDebtsForTeacher = async (req, res) => {
  try {
    const studentIds = await getTeacherStudentIds(req.user.id);
    if (studentIds.length === 0) {
      return res.json({ data: [] });
    }
    const teacherId = req.user.id;
    const students = await Student.findAll({
      where: { id: studentIds },
      attributes: ['id', 'name'],
      include: [{ model: User, as: 'account', attributes: ['email'] }],
    });

    const { chargedByStudent, paidByStudent } = await fetchChargesAndPayments(studentIds, teacherId);

    const data = students.map(student => {
      const charged = chargedByStudent.get(student.id) ?? 0;
      const paid    = paidByStudent.get(student.id) ?? 0;
      return {
        student: { id: student.id, name: student.name, email: student.account?.email ?? null },
        charged, paid, balance: charged - paid,
      };
    });
    res.json({ data });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения долгов' });
  }
};

// GET /payments/teacher-info/:teacherId — реквизиты учителя для страницы оплаты ученика
const getTeacherPaymentInfo = async (req, res) => {
  try {
    const { teacherId } = req.params;

    // Реквизиты (IBAN/PayPal/BLIK) видит только сам учитель и его ученики —
    // иначе любой залогиненный по UUID вытягивал бы чужие платёжные данные
    if (req.user.id !== teacherId) {
      const linked = await Student.findOne({
        where: { userId: req.user.id, teacherId },
        attributes: ['id'],
      });
      if (!linked) return res.status(403).json({ error: 'Доступ запрещён' });
    }

    const teacher = await User.findByPk(teacherId, {
      attributes: ['id', 'name', 'paymentDetails', 'currency'],
    });
    if (!teacher) return res.status(404).json({ error: 'Преподаватель не найден' });
    res.json({ data: {
      id: teacher.id,
      name: teacher.name,
      currency: teacher.currency,          // в ней ученик платит и видит суммы
      paymentDetails: teacher.paymentDetails || {},
    } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения данных' });
  }
};

// POST /payments/student-pay — ученик сам подаёт запись об оплате (со скриншотом)
const studentRecordPayment = async (req, res) => {
  try {
    const userId = req.user.id;
    // Формат/required/способ — в schemas/payment.schema.js (validate в роуте)
    const { teacherId, amount, method, screenshotUrl } = req.body;

    // Скриншот принимаем только со своего Cloudinary — иначе учителю можно подсунуть чужую ссылку
    if (!isAllowedUploadUrl(screenshotUrl)) {
      return res.status(400).json({ error: 'Недопустимая ссылка на скриншот' });
    }

    // Находим Student-запись этого пользователя у этого учителя
    const student = await Student.findOne({ where: { userId, teacherId } });
    if (!student) return res.status(403).json({ error: 'Вы не ученик этого преподавателя' });

    const safeMethod = method || 'transfer';

    // source='student' + status='pending' — оплата ждёт проверки учителя (в долг пока НЕ идёт)
    const record = await PaymentRecord.create({
      studentId: student.id,
      teacherId,
      amount: parseFloat(amount),
      method: safeMethod,
      source: 'student',
      status: 'pending',
      screenshotUrl: screenshotUrl || null,
    });

    // Уведомляем учителя о новой оплате на проверку (fire-and-forget)
    createNotification(teacherId, {
      type: 'payment_submitted',
      params: { name: student.name, amount: parseFloat(amount), currency: await currencyOfTeacher(teacherId) },
      link: '/payments',
    });

    res.status(201).json({ data: record });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка записи оплаты' });
  }
};

// GET /payments/pending — оплаты учеников на проверке у этого учителя (со скрином)
const getPendingPayments = async (req, res) => {
  try {
    const records = await PaymentRecord.findAll({
      where: { teacherId: req.user.id, status: 'pending' },
      order: [['paidAt', 'DESC']],
      include: [{ model: Student, as: 'student', attributes: ['id', 'name'] }],
    });
    const data = records.map((r) => ({
      id: r.id,
      amount: parseFloat(r.amount) || 0,
      method: r.method,
      source: r.source,
      status: r.status,
      screenshotUrl: r.screenshotUrl,
      paidAt: r.paidAt,
      student: r.student ? { id: r.student.id, name: r.student.name } : null,
    }));
    res.json({ data });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения оплат на проверке' });
  }
};

// PATCH /payments/:id/approve — учитель подтверждает оплату ученика
const approvePayment = async (req, res) => {
  try {
    const record = await PaymentRecord.findOne({
      where: { id: req.params.id, teacherId: req.user.id },
      include: [{ model: Student, as: 'student', attributes: ['id', 'name', 'userId'] }],
    });
    if (!record) return res.status(404).json({ error: 'Оплата не найдена' });
    if (record.status !== 'pending') return res.status(400).json({ error: 'Оплата уже рассмотрена' });

    await record.update({ status: 'approved', reviewedAt: new Date(), rejectionReason: null });

    if (record.student?.userId) {
      createNotification(record.student.userId, {
        type: 'payment_approved',
        params: { amount: parseFloat(record.amount), currency: await currencyOfTeacher(req.user.id) },
        link: '/payments',
      });
    }
    res.json({ data: { id: record.id, status: 'approved' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка подтверждения оплаты' });
  }
};

// PATCH /payments/:id/reject — учитель отклоняет оплату (с необязательной причиной)
const rejectPayment = async (req, res) => {
  try {
    const reason = (req.body?.reason || '').toString().trim().slice(0, 500) || null;
    const record = await PaymentRecord.findOne({
      where: { id: req.params.id, teacherId: req.user.id },
      include: [{ model: Student, as: 'student', attributes: ['id', 'name', 'userId'] }],
    });
    if (!record) return res.status(404).json({ error: 'Оплата не найдена' });
    if (record.status !== 'pending') return res.status(400).json({ error: 'Оплата уже рассмотрена' });

    await record.update({ status: 'rejected', reviewedAt: new Date(), rejectionReason: reason });

    if (record.student?.userId) {
      createNotification(record.student.userId, {
        type: 'payment_rejected',
        params: { reason, amount: parseFloat(record.amount), currency: await currencyOfTeacher(req.user.id) },
        link: '/payments',
      });
    }
    res.json({ data: { id: record.id, status: 'rejected' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка отклонения оплаты' });
  }
};

// DELETE /payments/:id — ученик отменяет свою заявку, пока она на проверке
const cancelMyPayment = async (req, res) => {
  try {
    const myStudentIds = await getStudentIdsForUser(req.user.id);
    if (!myStudentIds.length) return res.status(404).json({ error: 'Оплата не найдена' });

    const record = await PaymentRecord.findOne({
      where: { id: req.params.id, studentId: myStudentIds, source: 'student', status: 'pending' },
    });
    if (!record) return res.status(404).json({ error: 'Заявку нельзя отменить (уже рассмотрена или не ваша)' });

    await record.destroy();
    res.json({ data: { id: req.params.id, cancelled: true } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка отмены оплаты' });
  }
};

module.exports = { computeChargedByTeacher, fetchChargesAndPayments, getDebt, getMyPaymentHistory, recordPayment, getPaymentHistory, getDebtsForTeacher, getStudentDebtTotal, getTeacherDebtTotal, getTeacherPaymentInfo, studentRecordPayment, getPendingPayments, approvePayment, rejectPayment, cancelMyPayment };
