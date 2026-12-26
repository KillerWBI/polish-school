// Лимиты тарифов по роли (анти-абуз + монетизация). Ключи тарифов: free/basic/pro/school
// (Бесплатный / Базовый 29 zł / Стандартный 49 zł / Максимальный 99 zł в месяц, цены — в Paddle).
// aiPerDay — дневной лимит ИИ-запросов (роадмап/тест/карточки/оценка/источники) — главный ресурс (стоит денег).
//
// Бесплатный тариф — проба, а не рабочее место: одна группа и три ученика показывают весь цикл
// (урок → посещаемость → задание → оплата), а для настоящей практики нужен платный.
// У ученика 5 ИИ-запросов в день — ровно на одну цель: набросок + планы трёх тем (goalThemes) + тест.
// Кто уже перебрал новый лимит, ничего не теряет: проверка только при добавлении нового.
const LIMITS = {
  teacher: {
    free:   { groups: 1,   students: 3,    courses: 3,   aiPerDay: 5    },
    basic:  { groups: 5,   students: 10,   courses: 10,  aiPerDay: 40   },
    pro:    { groups: 15,  students: 30,   courses: 30,  aiPerDay: 100  },
    school: { groups: 200, students: 3000, courses: 500, aiPerDay: 1000 },
  },
  student: {
    free:   { tracks: 1,   vocab: 50,    notes: 10,   aiPerDay: 5,   goalThemes: 3,  goalsPerMonth: 1  },
    basic:  { tracks: 20,  vocab: 1000,  notes: 500,  aiPerDay: 50,  goalThemes: 10, goalsPerMonth: 6  },
    pro:    { tracks: 60,  vocab: 5000,  notes: 2000, aiPerDay: 120, goalThemes: 10, goalsPerMonth: 12 },
    school: { tracks: 200, vocab: 10000, notes: 5000, aiPerDay: 500, goalThemes: 10, goalsPerMonth: 15 },
  },
};

// goalThemes — сколько тем (треков) может быть в одной глобальной цели. Цель считается за 1 трек,
// её темы в лимит tracks не входят — иначе «Механика» на бесплатном тарифе не помещалась бы вовсе.
// goalsPerMonth — наброски целей за календарный месяц. Набросок делает сильная модель (Sonnet, ~$0.05–0.07),
// подробные планы тем — бесплатный Groq. Цели забирают до четверти месячного бюджета ИИ (config/aiBudget.js):
//   basic 6 × $0.06 ≈ $0.36 из $1.85 · pro 12 ≈ $0.72 из $3.23 · school 15 ≈ $0.90 из $6.67.
// Free — 1 в месяц, только на Groq (сильная модель бесплатному тарифу не положена).
const LABEL = {
  groups: 'групп', students: 'учеников', courses: 'индивидуальных курсов',
  tracks: 'учебных треков', goalThemes: 'тем в цели', goalsPerMonth: 'целей в месяц', vocab: 'слов в словаре', notes: 'заметок',
};

// Тариф «без лимитов» — только у админа (тестирует платформу). В БД его нет: подставляется в коде.
const UNLIMITED = 'unlimited';

const limitsFor = (role, plan) => {
  const free = LIMITS[role]?.free || LIMITS.student.free;
  if (plan === UNLIMITED) return Object.fromEntries(Object.keys(free).map(k => [k, Infinity]));
  return (LIMITS[role] && LIMITS[role][plan]) || free;
};
const limitFor  = (role, plan, resource) => limitsFor(role, plan)[resource];

// Если достигнут лимит по количеству — отправляет 403 и возвращает true (вызывающий делает `return`).
const overLimit = (res, role, plan, resource, used) => {
  const max = limitFor(role, plan, resource);
  if (used >= max) {
    res.status(403).json({
      error: `Достигнут лимит тарифа: ${max} ${LABEL[resource] || resource}. Перейдите на тариф выше, чтобы снять ограничение.`,
      code: 'PLAN_LIMIT', resource, max,
    });
    return true;
  }
  return false;
};

// Тариф, по которому считать лимиты: админу — без лимитов, остальным — из БД (me = User с plan).
const planOf = (req, me) => (req.user?.isAdmin ? UNLIMITED : me?.plan);

module.exports = { LIMITS, UNLIMITED, limitsFor, limitFor, overLimit, planOf };
