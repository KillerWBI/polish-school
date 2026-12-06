const router = require('express').Router();
const { goalOutline, goalCreate, createTopic, submitAttempt, generateCards, reviewCard, gradeOpen, theoryReq, sourcesReq, moduleSourcesReq, cardsFromText, shareTopic } = require('../schemas/topic.schema');
const { validate } = require('../middleware/validate');
const auth = require('../middleware/auth');
const { isStudent } = require('../middleware/role');
const { aiRateLimit } = require('../middleware/aiRateLimit');
const ctrl = require('../controllers/topic.controller');
const cards = require('../controllers/trackCard.controller');
const goals = require('../controllers/goal.controller');

// Самостоятельные темы ученика с адаптивными AI-тестами — только ученик
router.get('/',             auth, isStudent, ctrl.list);
// Глобальная цель: набросок тем (ИИ) → создание цели с треками-темами → подробный план каждой темы (ИИ)
// До '/:id' — иначе 'goals' поймался бы как id
router.post('/goals/outline', auth, isStudent, aiRateLimit, validate(goalOutline), goals.outline);
router.post('/goals',         auth, isStudent, validate(goalCreate), goals.create);
router.post('/:id/expand',    auth, isStudent, aiRateLimit, goals.expand);
router.get('/:id',          auth, isStudent, ctrl.getOne);
router.post('/',            auth, isStudent, aiRateLimit, validate(createTopic), ctrl.create); // + AI-роадмап
router.delete('/:id',       auth, isStudent, ctrl.remove);
router.patch('/:id/share',  auth, isStudent, validate(shareTopic), ctrl.share);
router.post('/:id/next',    auth, isStudent, aiRateLimit, ctrl.next);
router.post('/:id/attempt', auth, isStudent, validate(submitAttempt), ctrl.attempt);
router.post('/:id/grade-open', auth, isStudent, aiRateLimit, validate(gradeOpen), ctrl.gradeOpen);
router.get('/:id/theory/:stepId',     auth, isStudent, ctrl.theoryGet);
router.post('/:id/theory',            auth, isStudent, aiRateLimit, validate(theoryReq), ctrl.theoryCreate); // ИИ, один раз на подтему
router.get('/:id/sources',            auth, isStudent, ctrl.sourcesList);
router.post('/:id/sources',           auth, isStudent, aiRateLimit, validate(sourcesReq), ctrl.sources);
router.post('/:id/sources/module',    auth, isStudent, aiRateLimit, validate(moduleSourcesReq), ctrl.moduleSources); // все подтемы модуля, 1 вызов ИИ
router.delete('/:id/sources/:sourceId', auth, isStudent, ctrl.removeSource);

// Флеш-карточки шага + интервальное повторение (SR)
router.post('/:id/cards/generate',        auth, isStudent, aiRateLimit, validate(generateCards), cards.generate);
router.post('/:id/cards/from-text',       auth, isStudent, aiRateLimit, validate(cardsFromText), cards.fromText);
router.get('/:id/cards/due',              auth, isStudent, cards.due);
router.get('/:id/cards',                  auth, isStudent, cards.list);
router.patch('/:id/cards/:cardId/review', auth, isStudent, validate(reviewCard), cards.review);
router.delete('/:id/cards/:cardId',       auth, isStudent, cards.remove);

module.exports = router;
