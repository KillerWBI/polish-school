const router = require('express').Router();
const auth = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { readAll } = require('../schemas/notification.schema');
const ctrl = require('../controllers/notification.controller');

router.get('/',            auth, ctrl.list);
router.get('/history',     auth, ctrl.history);
router.patch('/read-all',  auth, validate(readAll), ctrl.markAllRead);
router.patch('/:id/read',  auth, ctrl.markRead);

module.exports = router;
