const { Notification } = require('../models');
const { Op } = require('sequelize');
const { renderNotification } = require('../utils/notifyText');
const { dropStale } = require('../utils/notifyRelevance');

// Текст уведомления — на языке интерфейса читателя (X-Lang), а не на том, на котором его сохранили
const localize = (req, rows) => rows.map((n) => {
  const json = n.toJSON();
  const text = renderNotification(json.type, json.params, req.get('x-lang'));
  if (text) Object.assign(json, text);
  delete json.params;
  return json;
});

// GET /notifications — лента колокольчика: только непрочитанное и ещё актуальное.
// Просмотренное сюда не попадает, всё остальное живёт в «Истории событий».
const list = async (req, res) => {
  try {
    const where = { userId: req.user.id, readAt: null };
    const unread = await Notification.findAll({ where, order: [['createdAt', 'DESC']], limit: 50 });
    const rows = await dropStale(req.user.id, unread);
    const unreadCount = await Notification.count({ where });

    res.json({ data: localize(req, rows), meta: { unreadCount } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения уведомлений' });
  }
};

// GET /notifications/history?page=&limit= — история событий, включая прочитанные.
// Ежедневных напоминаний о повторении здесь нет: это не событие, задним числом оно бесполезно.
const history = async (req, res) => {
  try {
    const page  = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));

    const { rows, count } = await Notification.findAndCountAll({
      where: { userId: req.user.id, type: { [Op.ne]: 'review_due' } },
      order: [['createdAt', 'DESC']],
      limit,
      offset: (page - 1) * limit,
    });

    res.json({ data: localize(req, rows), meta: { page, limit, total: count, pages: Math.ceil(count / limit) } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения истории событий' });
  }
};

// PATCH /notifications/:id/read — отметить одно прочитанным
const markRead = async (req, res) => {
  try {
    const n = await Notification.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!n) return res.status(404).json({ error: 'Уведомление не найдено' });
    if (!n.readAt) await n.update({ readAt: new Date() });
    res.json({ data: { id: n.id, readAt: n.readAt } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка' });
  }
};

// PATCH /notifications/read-all — отметить прочитанными все или только body.ids
// (показанные в колокольчике: пришедшее, пока он был открыт, не должно пропасть непрочитанным)
const markAllRead = async (req, res) => {
  try {
    const ids = req.body?.ids;
    await Notification.update(
      { readAt: new Date() },
      { where: { userId: req.user.id, readAt: null, ...(ids && { id: ids }) } }
    );
    res.json({ data: { ok: true } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка' });
  }
};

module.exports = { list, history, markRead, markAllRead };
