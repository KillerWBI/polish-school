# API Reference

Base URL: `/api/v1`

Auth header: `Authorization: Bearer <token>`

Response format:
- Success: `{ "data": ... }`
- Error: `{ "error": "сообщение" }` — частые ошибки дополнительно несут машинный `code` (2026-11-28):
  `VALIDATION`, `RATE_LIMIT`, `EMAIL_TAKEN`, `INVALID_CREDENTIALS`, `SESSION_EXPIRED`, `WRONG_PASSWORD`,
  `LINK_INVALID`, `LINK_EXPIRED`, `EMAIL_ALREADY_VERIFIED`, `EMAIL_INVALID`, `EMAIL_DISPOSABLE`, `EMAIL_NO_MX`,
  `NO_AI_KEY`, `AI_ERROR`, `AI_TIMEOUT`, `AI_UNAVAILABLE`, `AI_BUSY`, `AI_LIMIT` (+ `limit`), `PLAN_LIMIT` (+ `resource`, `max`).
  Текст `error` — по-русски; фронт переводит по `code` (`common.json → errors.*`).

Заголовок **`X-Lang`** (код языка интерфейса, `pl`/`en`/…; шлёт фронт в каждом запросе) — на этом языке ИИ пишет
контент. Трек запоминает язык при создании (`Topic.language`); нет заголовка или язык неизвестен — русский.

---

## Auth

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| POST | `/auth/register` | — | — | Регистрация студента (access в теле + refresh-cookie) |
| POST | `/auth/register-teacher` | — | — | **Открытая** регистрация учителя (без `teacherSecret`) |
| POST | `/auth/login` | — | — | Вход: access-JWT в теле + refresh в httpOnly-cookie |
| POST | `/auth/refresh` | cookie | — | Refresh-cookie → **новый access** (скользящее окно) |
| POST | `/auth/logout` | — | — | Гасит refresh-cookie |
| GET | `/auth/me` | ✅ | any | Текущий пользователь |
| PUT | `/auth/password` | ✅ | any | Смена пароля |
| GET | `/auth/verify-email?token=` | — | — | Подтверждение email (24ч TTL) |
| POST | `/auth/resend-verification` | ✅ | any | Повторная отправка письма верификации |
| POST | `/auth/forgot-password` | — | — | Отправить ссылку сброса пароля (всегда 200) |
| POST | `/auth/reset-password` | — | — | Новый пароль по токену (TTL 1ч) |

> **Токены (2026-07-01):** access-JWT **7д** — в теле ответа (`data.token`), фронт хранит в localStorage и шлёт `Authorization: Bearer`. Refresh-JWT **30д** — в **httpOnly-cookie** (`path=/api/v1/auth`), JS его не видит. Access истёк → фронт зовёт `/auth/refresh` (с `withCredentials`) → новый access → повторяет запрос. `/auth/logout` чистит cookie.

### POST /auth/register
```json
// Body
{ "name": "Анна", "email": "anna@mail.com", "password": "123456", "invite"?: "<токен>", "ref"?: "fb-korepetycje" }
// ref — источник регистрации (так же у /register-teacher) → User.signupSource, сводка в GET /admin/stats → sources

// Response 201
{ "data": { "token": "...", "user": { "id", "name", "email", "role": "student" } } }
```

### POST /auth/register-teacher
**Открытая** регистрация учителя (после разворота — без `teacherSecret`).

```json
// Body
{ "name": "Учитель", "email": "teacher@mail.com", "password": "пароль" }

// Response 201 — + ставит refresh-cookie
{ "data": { "token": "<access>", "user": { "id", "name", "username", "email", "role": "teacher" } } }
```

### POST /auth/login
```json
// Body
{ "email": "anna@mail.com", "password": "123456" }

// Response 200 — access в теле, refresh в httpOnly-cookie
{ "data": { "token": "<access>", "user": { "id", "name", "username", "email", "role" } } }
```

### POST /auth/refresh
```
// Refresh-токен берётся из httpOnly-cookie (тело пустое, нужен withCredentials).
// Response 200
{ "data": { "token": "<новый access>" } }
// Response 401 — нет/невалиден refresh → фронт разлогинивает
```

### PUT /auth/password
```json
// Body
{ "currentPassword": "старый", "newPassword": "новый" }

// Response 200
{ "data": { "message": "Пароль изменён" } }
```

---

## Analytics

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/analytics/teacher/:userId` | ✅ | any | Аналитика учителя (публичная) |
| GET | `/analytics/student/:id` | ✅ | own / связанный teacher | Аналитика студента |

### GET /analytics/teacher/:userId

Query: `?period=day|week|month` (default `month`)

Возвращает агрегаты для графиков:
- `revenueByPeriod` — два ряда `paid` (реальные деньги из `PaymentRecord` по `paidAt`) и `charged` (начислено/оборот из подтверждённых посещений по дате урока). `day` → 30 точек, `week` → 12, `month` → 6
- `studentsByMonth` — активные студенты по месяцам (последние 6). «Активен» = был на подтверждённом посещении (present=true) в этом месяце
- `avgAttendance` — общий % посещаемости по всем урокам учителя (число 0-100)
- `totals` — `{ students, groups, lessons }` для статов в профиле

```json
// Response 200
{
  "data": {
    "revenueByPeriod": [
      { "bucket": "2026-04", "paid": 1500, "charged": 1800 },
      { "bucket": "2026-05", "paid": 1200, "charged": 1600 }
    ],
    "studentsByMonth": [
      { "bucket": "2026-04", "count": 15 },
      { "bucket": "2026-05", "count": 17 }
    ],
    "avgAttendance": 87,
    "totals": { "students": 18, "groups": 5, "lessons": 234 }
  },
  "meta": { "period": "month" }
}

// Response 404 — если userId не существует или не teacher
{ "error": "Учитель не найден" }
```

### GET /analytics/student/:id

Доступ: сам студент ИЛИ его учитель (проверяется через GroupStudent/IndividualCourse).

```json
// Response 200
{
  "data": {
    "attendanceByMonth": [{ "bucket": "2026-04", "percent": 92 }],
    "homeworkStats":     { "submitted": 23, "total": 28, "percent": 82 },
    "grades": [
      { "at": "2026-05-14T10:23:00.000Z", "grade": 5, "homework": "Падежи: упражнения 1-5" }
    ],
    "totals": { "attendance": 91, "gradesAvg": 4.6, "lessonsAttended": 45 }
  }
}

// Response 403 — если запрашивающий не сам и не его учитель
{ "error": "Доступ запрещён" }
```

**`homeworkStats.percent`** считается только по ДЗ с прошедшим дедлайном — будущие задания не портят процент.

---

## Users

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/users` | ✅ | teacher | Список всех студентов |
| GET | `/users/:id` | ✅ | teacher / own | Профиль пользователя |
| PUT | `/users/:id` | ✅ | teacher / own | Обновить имя (email не меняется) |
| **PUT** | **`/users/me/profile`** | ✅ | any | **Обновить свой профиль (Instagram-поля)** |
| PUT | `/users/me/tour-seen` | ✅ | any | Отметить тур вкладки увиденным: `{ key: "student.vocab" | "off" }` → `tourSeen` |
| **GET** | **`/users/search?username=`** | ✅ | teacher | **C3: поиск учеников по ПОХОЖЕМУ нику/имени для приглашения** |

> ⏸️ `GET /users/@:username/profile` и `/:id/follow` — **размонтированы** (соц-слой запаркован, security H3). `GET /users` теперь **без email** (PII).

### GET /users/search?username=
Учитель ищет учеников по **похожему** нику ИЛИ имени (iLike `%q%`), `role='student'`, лимит 10, мин. 3 символа. Email **не** отдаётся. Возвращает **массив** (было точное совпадение/объект — изменено фиксом H1, 2026-07-01).

```
GET /users/search?username=stud

// Response 200 — список; alreadyMine:true если уже свой реальный ученик (Student{userId})
{ "data": [ { "id", "name", "username", "avatar", "alreadyMine": false } ] }
```

### PUT /users/me/profile
Обновляет поля профиля текущего пользователя. Принимаются только перечисленные поля; остальное (email, password, role) игнорируется.

```json
// Body — все поля опциональны
{
  "name": "Иван Петров",
  "username": "ivan_petrov",
  "avatar": "https://res.cloudinary.com/.../avatar.jpg",
  "coverImage": "https://res.cloudinary.com/.../cover.jpg",
  "bio": "Преподаю польский 5 лет",
  "socialTelegram": "ivan_pl",
  "socialWhatsApp": "+48123456789",
  "socialLinkedIn": "ivan-petrov",
  "languages": [{ "code": "pl", "level": "C1" }, { "code": "en", "level": "B2" }],
  "contentLanguage": "pl"   // язык материалов и ответов ИИ (ru/uk/pl/en/de/es/fr) или null — как интерфейс
}

// Response 200 — публичный профиль с новыми значениями
{ "data": { "id", "name", "username", "role", "avatar", "coverImage", "bio", "socialTelegram", "socialWhatsApp", "socialLinkedIn", "languages", "createdAt" } }
```

**Валидация:**
- `username`: `/^[a-z0-9_]{3,40}$/`, уникальность проверяется
- `bio`: до 300 символов
- `languages`: массив объектов с обязательным `code`; `level` опционален (для учителя — пусто)
- `contentLanguage`: один из языков `utils/aiLanguage` или `null`. Язык новых треков, тестов и ответов ИИ
  (`langCodeOf`: настройка → `X-Lang` → `ru`). Готовое не переводится — язык трека в `Topic.language`.
  `POST /ai/quiz` без `language` берёт его же. Отдаётся в `GET /auth/me`.

### GET /users/@:username/profile
Возвращает публичный профиль любого пользователя. Доступ — все авторизованные. Аналитика отдаётся отдельным endpoint (Sprint B).

```
GET /users/@ivan_petrov/profile

// Response 200
{ "data": { "id", "name", "username", "role", "avatar", "coverImage", "bio", "socialTelegram", "socialWhatsApp", "socialLinkedIn", "languages", "createdAt" } }

// Response 404
{ "error": "Профиль не найден" }
```

### GET /users
```json
// Response 200
{ "data": [{ "id", "name", "email", "role": "student" }] }
```

### PUT /users/:id
```json
// Body — только name; email изменить нельзя
{ "name": "Новое имя" }
```

---

## Groups

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/groups` | ✅ | teacher/student | Список групп (teacher — все свои; student — свои) |
| POST | `/groups` | ✅ | teacher | Создать группу |
| GET | `/groups/:id` | ✅ | teacher / member | Группа + список студентов |
| PUT | `/groups/:id` | ✅ | teacher | Редактировать группу |
| DELETE | `/groups/:id` | ✅ | teacher | Удалить группу |
| POST | `/groups/:id/students` | ✅ | teacher | Добавить реального ученика (вход — `User.id`, гейт `TeacherStudent`) |
| POST | `/groups/:id/placeholder` | ✅ | teacher | Добавить заглушку (ученик без аккаунта) |
| DELETE | `/groups/:id/students/:studentId` | ✅ | teacher | Убрать ученика из группы (`studentId` = `Student.id`) |
| POST | `/groups/:id/generate-lessons` | ✅ | teacher | Массовая генерация уроков по расписанию |
| POST | `/groups/:id/invitations` | ✅ | teacher | C3: пригласить студента в группу (см. секцию Invitations) |

> **C1/C2:** ученик в группе — это запись **`Student`** (см. секцию Students). `GET /groups/:id` отдаёт `students[]` с полями `{ id (=Student.id), name, isPlaceholder, contact, email, username, avatar }` — для заглушки `isPlaceholder:true`, контакты из `contact`; для реального — из привязанного аккаунта.

### POST /groups
```json
// Body
{
  "name": "Группа A1",
  "schedule": [{ "day": 1, "time": "18:00" }, { "day": 3, "time": "18:00" }],
  "lessonLink": "https://zoom.us/j/xxx",
  "chatLink": "https://t.me/mygroup",
  "pricePerLesson": 300
}
// day: 0=Вс, 1=Пн, 2=Вт, 3=Ср, 4=Чт, 5=Пт, 6=Сб
// chatLink — ссылка на внешний чат группы (TG/WA), опционально; PUT /groups/:id принимает то же

// Response 201
{ "data": { "id", "name", "schedule", "lessonLink", "chatLink", "pricePerLesson", "teacherId" } }
```

> **Уникальность урока:** `POST /lessons` и `POST /individual-lessons` отклоняют дубль по `(group/course, date, time)` с **409** «Урок на эту дату и время уже существует» (unique-индекс на уровне БД).

### POST /groups/:id/students
```json
// Body — studentId это User.id аккаунта (резолвится в Student-запись учителя)
{ "studentId": "uuid-аккаунта" }
```

### POST /groups/:id/placeholder
```json
// Body — заглушка (ученик без аккаунта), без гейта
{ "name": "Вася", "contact": "@vasya" }   // contact опционален
// Response 201: { "data": { "id", "name", "contact", "isPlaceholder": true } }
```

### POST /groups/:id/generate-lessons
Создаёт записи `Lesson` для каждого слота `Group.schedule` в диапазоне `[from, to]`.  
Идемпотентно: дубли по `(groupId, date, time)` не создаются — повторный вызов безопасен.  
Максимальный диапазон: 365 дней.

```json
// Body
{ "from": "2026-05-18", "to": "2026-06-15" }

// Response 200
{ "data": { "created": 9, "lessons": [{ "id", "groupId", "date", "time" }] } }
```

---

## Students (ученики-записи: заглушки + перенос)

**Модель (C1):** ученик — единая запись **`Student`** `{ id, teacherId, userId (nullable), name, contact }`, принадлежит учителю (per-teacher). `userId=null` → **заглушка** (только для учителя); `userId` заполнен → **реальный** (привязан к аккаунту). Все «студенческие» FK (`GroupStudent`/`IndividualCourse`/`IndividualLesson`/`Attendance`/`PaymentRecord`/`HomeworkSubmission`.`studentId`) ссылаются на `Student.id`.

Заглушки создаются через `POST /groups/:id/placeholder` (или ветка `placeholder` в `POST /individual-courses` и `/individual-lessons`). Посещаемость заглушки авто-`confirmed` (подтверждать некому). Долг/посещаемость считаются как у реального.

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| POST | `/students` | ✅ | teacher | Завести ученика без аккаунта вне группы (страница «Ученики») |
| GET | `/students/:id/overview` | ✅ | teacher | Карточка ученика: группы, курсы, посещаемость, задания, долг — **только у этого учителя** |
| POST | `/students/:id/merge` | ✅ | teacher | Перенести ученика без аккаунта на реального (история переезжает, карточка удаляется) |
| DELETE | `/students/:id` | ✅ | teacher | Полностью удалить ученика без аккаунта (с историей); реального — нельзя (403) |

### POST /students
Создаёт ученика без аккаунта, не привязанного ни к одной группе — то же, что `POST /groups/:id/placeholder`, но без членства в группе. Лимит тарифа на число учеников проверяется так же (403 с `code: 'PLAN_LIMIT'`).
```json
// Body
{ "name": "Иван", "contact": "+48 123 456 789" }   // contact необязателен
// Response 201: { "data": { "id": "uuid", "name": "Иван", "contact": "...", "isPlaceholder": true } }
```

### GET /students/:id/overview
`:id` — `Student.id`, а он уже привязан к `teacherId`, поэтому граница жёсткая: в выборку попадают только группы, уроки, задания и оплаты **текущего** учителя. Если ученик занимается ещё у кого-то, те данные сюда не входят. Задания считаются лишь по группам, где ученик состоит, и по его индивидуальным урокам.
```json
// Response 200
{ "data": {
  "id": "uuid", "name": "Анна", "contact": null, "isPlaceholder": false,
  "username": "anna_k", "avatar": "...", "email": "...", "since": "2026-03-01T...",
  "groups":  [{ "id": "uuid", "name": "B1 вечер", "pricePerLesson": "60.00" }],
  "courses": [{ "id": "uuid", "name": "Разговорный", "pricePerLesson": "90.00" }],
  "attendance": { "total": 24, "present": 22, "percent": 92 },
  "homework":   { "assigned": 12, "submitted": 11, "graded": 10, "avgGrade": 87.5 },
  "finance":    { "charged": 1320, "paid": 1200, "debt": 120 }
} }

// Ошибки: 404 ученик не найден или принадлежит другому учителю
```

> ⚠️ Не путать с `GET /analytics/student/:id`: тот считает **по всем учителям сразу** (`getStudentIdsForUser`) и предназначен для самого ученика. Для показа учителю используйте только `overview`.

### POST /students/:id/merge
`:id` — заглушка (своя, `userId=null`). Все её записи в 6 таблицах перепривязываются на `targetStudentId` (реальный, свой), конфликты unique разрешаются «оставить target, отбросить дубль заглушки», затем заглушка удаляется. Всё в транзакции.
```json
// Body
{ "targetStudentId": "uuid-реального-Student" }
// Response 200: { "data": { "merged": true, "moved": 5, "skipped": 1 } }
```

### DELETE /students/:id
Удаляет заглушку и всю её историю (явный снос детей по реестру FK + сама запись, в транзакции). Защита: только `userId IS NULL` — реального ученика так удалить нельзя (403).

---

## Lessons (групповые уроки)

Все уроки — одинаковые записи независимо от способа создания (массово или вручную).  
Любой урок можно отдельно редактировать или удалить.

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/lessons` | ✅ | teacher/student | Уроки (teacher — все своих групп; student — своих групп) |
| POST | `/lessons` | ✅ | teacher | Создать одиночный урок |
| GET | `/lessons/:id` | ✅ | teacher / member | Урок + материалы |
| PUT | `/lessons/:id` | ✅ | teacher | Редактировать |
| DELETE | `/lessons/:id` | ✅ | teacher | Удалить |

### POST /lessons
```json
// Body
{
  "groupId": "uuid",
  "date": "2026-05-20",
  "time": "18:00",
  "topic": "Глагол być",
  "description": "Разбираем спряжение",
  "lessonLink": null,
  "materials": [
    { "type": "link", "url": "https://...", "title": "Грамматика" },
    { "type": "text", "content": "Домашнее задание: стр. 15" },
    { "type": "file", "url": "https://cloudinary...", "title": "Worksheet.pdf" }
  ]
}
```

---

## Individual Courses (расписание индивидуальных занятий)

Контракт между учителем и студентом: расписание + цена + ссылка.  
Из него генерируются `IndividualLesson` по тому же принципу, что `Group` → `Lesson`.

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/individual-courses` | ✅ | teacher/student | Список (teacher: свои; student: свои) |
| POST | `/individual-courses` | ✅ | teacher | Создать курс |
| GET | `/individual-courses/:id` | ✅ | teacher / own student | Курс |
| PUT | `/individual-courses/:id` | ✅ | teacher | Редактировать |
| DELETE | `/individual-courses/:id` | ✅ | teacher | Удалить (уроки остаются с `individualCourseId = null`) |
| POST | `/individual-courses/:id/generate-lessons` | ✅ | teacher | Массовая генерация уроков |

### POST /individual-courses
```json
// Body
{
  "studentId": "uuid",
  "name": "Анна — Польский B1",
  "schedule": [{ "day": 2, "time": "17:00" }],
  "lessonLink": "https://zoom.us/j/yyy",
  "pricePerLesson": 500
}

// Response 201
{ "data": { "id", "teacherId", "studentId", "name", "schedule", "lessonLink", "pricePerLesson" } }
```

### POST /individual-courses/:id/generate-lessons
Идемпотентно. Дубли по `(individualCourseId, date, time)` не создаются.  
Сгенерированные уроки наследуют `teacherId`, `studentId`, `lessonLink`, `pricePerLesson` из курса.  
Максимальный диапазон: 365 дней.

```json
// Body
{ "from": "2026-05-18", "to": "2026-06-15" }

// Response 200
{ "data": { "created": 4, "lessons": [...] } }
```

---

## Individual Lessons (индивидуальные уроки)

Отдельная запись урока — создаётся вручную или автоматически через `generate-lessons` курса.  
Любой урок можно отдельно редактировать или удалить.

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/individual-lessons` | ✅ | teacher/student | Список (teacher: свои; student: свои) |
| POST | `/individual-lessons` | ✅ | teacher | Создать разовый урок |
| GET | `/individual-lessons/:id` | ✅ | teacher / own student | Урок |
| PUT | `/individual-lessons/:id` | ✅ | teacher | Редактировать |
| DELETE | `/individual-lessons/:id` | ✅ | teacher | Удалить |

### POST /individual-lessons
```json
// Body — individualCourseId необязателен (null для разовых уроков)
{
  "studentId": "uuid",
  "individualCourseId": null,
  "date": "2026-05-21",
  "time": "17:00",
  "topic": "Подготовка к экзамену",
  "description": "Работа над ошибками",
  "lessonLink": "https://zoom.us/j/yyy",
  "pricePerLesson": 500,
  "materials": [
    { "type": "link", "url": "https://...", "title": "Упражнения" }
  ]
}
```

### PUT /individual-lessons/:id
```json
// Body — любое поле опционально
{
  "topic": "Новая тема",
  "time": "18:00",
  "materials": [{ "type": "text", "content": "Правило падежей" }]
}
```

---

## Homework

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/homework` | ✅ | teacher/student | Список заданий |
| POST | `/homework` | ✅ | teacher | Создать задание |
| GET | `/homework/:id` | ✅ | teacher/student | Задание |
| PUT | `/homework/:id` | ✅ | teacher | Редактировать |
| DELETE | `/homework/:id` | ✅ | teacher | Удалить |
| POST | `/homework/:id/submit` | ✅ | **student** | Сдать ДЗ |
| GET | `/homework/:id/submissions` | ✅ | teacher | Все сдачи по заданию |
| PUT | `/homework/:id/submissions/:subId` | ✅ | teacher | Выставить оценку |
| POST | `/homework/:id/quiz-attempt` | ✅ | student/teacher | Пройти прикреплённый тест (ответы+результат; вопросы с сервера) |
| GET | `/homework/:id/quiz-attempts` | ✅ | teacher | Прохождения теста учениками (с ответами) |

> ДЗ может иметь прикреплённый тест: `POST/PUT /homework` принимают `quizId` (тест из библиотеки учителя, `Quiz` c `!taken`). `GET /homework` и `/homework/:id` возвращают `quiz` (id/topic/type/questions). Прохождение сохраняется как `Quiz`-строка (владелец=проходивший, `homeworkId` set) → видно в «Мои тесты» ученика и в `quiz-attempts` учителя.

> **Контекст задания (2026-07-30).** `GET /homework` дополнительно возвращает связи, чтобы на странице было видно, к чему относится задание: `Lesson` (id/date/time/topic) → `Group` (id/name) → `teacher` (id/name) для группового и `IndividualLesson` (id/date/time/topic) → `teacher` (id/name) для индивидуального. Раньше в ответе был только текст задания.

### POST /homework
```json
// Body — указывается одно из двух: lessonId или individualLessonId
{
  "lessonId": "uuid",
  "description": "Упражнение 3, стр. 20",
  "deadline": "2026-05-25T23:59:00Z"
}
```

### POST /homework/:id/submit
```json
// Body — fileUrl загружается на Cloudinary на фронте, бэкенд получает готовый URL
{ "fileUrl": "https://res.cloudinary.com/...", "comment": "Сделала все задания" }
```

### PUT /homework/:id/submissions/:subId
```json
// Body
{ "grade": 5 }
// Устанавливает status = 'graded'
```

---

## Attendance

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/attendance` | ✅ | teacher/student | Журнал (student — только своя) |
| POST | `/attendance` | ✅ | teacher | Выставить посещаемость (bulk) |
| PUT | `/attendance/:id` | ✅ | teacher | Исправить запись |

### POST /attendance
```json
// Body — указывается lessonId или individualLessonId
{
  "lessonId": "uuid",
  "records": [
    { "studentId": "uuid-1", "present": true },
    { "studentId": "uuid-2", "present": false }
  ]
}
```

### PUT /attendance/:id
```json
// Body
{ "present": true }
```

---

## Payments

Новая модель (с 2026-06-22): помесячная система `Payment` удалена. **Долг считается живьём** из подтверждённых посещений (`charged`), факт оплаты — отдельные строки в `PaymentRecord` (`paid`). `balance = charged − paid`.

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/payments/debt` | ✅ | student | Мой долг по каждому учителю (только approved засчитаны) |
| GET | `/payments/my-history` | ✅ | student | Моя история оплат (`?status=pending\|approved\|rejected`) + сводка |
| DELETE | `/payments/:id` | ✅ | student | Отменить свою заявку, пока `pending` (source='student') |
| GET | `/payments/debts` | ✅ | teacher | Долг каждого моего ученика |
| GET | `/payments/history` | ✅ | teacher | История оплат (`?status=`) + детали (скрин/причина/статус) |
| GET | `/payments/pending` | ✅ | teacher | Оплаты учеников на проверке (со скрином) |
| PATCH | `/payments/:id/approve` | ✅ | teacher | Подтвердить оплату (идёт в долг) |
| PATCH | `/payments/:id/reject` | ✅ | teacher | Отклонить оплату (body `{reason?}`) |
| POST | `/payments/record` | ✅ | teacher | Внести оплату от ученика (сразу approved) |
| POST | `/payments/student-pay` | ✅ | student | Ученик подаёт оплату со скрином (создаётся `pending`) |

### GET /payments/debt (студент)
```json
// studentId берётся из токена
// Response 200 — массив по каждому учителю
{ "data": [{ "teacher": { "id", "name", "email" }, "charged", "paid", "balance" }] }
// charged — сумма цен подтверждённых посещений (present=true)
// paid    — сумма PaymentRecord от этого студента этому учителю
```

### GET /payments/my-history (студент)
```json
// Query (все опциональны): ?method=cash|card|transfer|online&from=YYYY-MM-DD&to=YYYY-MM-DD
// studentId(ы) берутся из токена (getStudentIdsForUser); сортировка по paidAt DESC
// Response 200
{
  "data": [{ "id", "amount", "method", "source", "paidAt", "teacher": { "id", "name" } }],
  "summary": { "total": 450, "byMethod": { "cash": 300, "transfer": 150 } }
}
// Показывает КОМУ платил (teacher), в отличие от учительской /history (показывает student)
```

### GET /payments/debts (учитель)
```json
// teacherId берётся из токена
// Response 200 — массив по каждому ученику
{ "data": [{ "student": { "id", "name", "email" }, "charged", "paid", "balance" }] }
```

### GET /payments/history (учитель)
```json
// Query (все опциональны): ?studentId=<uuid>&method=cash|card|transfer|online&from=YYYY-MM-DD&to=YYYY-MM-DD
// teacherId берётся из токена; список только своих оплат, сортировка по paidAt DESC
// Response 200
{
  "data": [{ "id", "amount", "method", "source", "paidAt", "student": { "id", "name" } }],
  "summary": { "total": 450, "byMethod": { "cash": 300, "card": 150 } }
}
// summary считается в рамках текущего фильтра
```

### Модерация оплат ученика (2026-07-11)
`PaymentRecord.status`: `pending` → `approved` / `rejected`. **В долг засчитываются только `approved`** (все агрегации `paid` фильтруют по статусу: `getDebt`, `fetchChargesAndPayments`, `getStudentDebtTotal`, analytics revenue).
- Ученик `POST /payments/student-pay` → создаётся `status='pending'` (source='student', со `screenshotUrl`), долг **не** уменьшается; учителю летит уведомление `payment_submitted`.
- Учитель `GET /payments/pending` видит очередь со скрином; `PATCH /:id/approve` → `approved` (долг уменьшается, уведомление `payment_approved`); `PATCH /:id/reject {reason?}` → `rejected` (`rejectionReason`, уведомление `payment_rejected`).
- Ученик `DELETE /:id` отменяет свою заявку, пока `pending`.
- История (обе роли) принимает `?status=` и отдаёт `screenshotUrl`/`status`/`rejectionReason`/`reviewedAt`.

**Способы оплаты (2026-07-12):** ENUM `method` расширен — базовые `cash/card/transfer` + доп.каналы `blik/paypal/revolut/other` (`online` — легаси). Ученик при оплате видит только каналы, которые учитель заполнил в `paymentDetails` (iban→transfer, blik, paypal, revolut, customLabel→other). Разбивка «по способам» на странице финансов = базовые 3 + доп.каналы учителя + всё, где реально были оплаты. Миграция `20260712000001` (`ALTER TYPE ADD VALUE`). BLIK — отдельный способ (польская специфика), не «карта».

### POST /payments/record (учитель)
```json
// Body (Zod recordPaymentSchema)
{ "studentId": "<uuid>", "amount": 150, "method": "cash" }
// amount > 0; method ∈ cash|card|transfer|online (опц., по умолчанию cash); source='manual' (сервер)
// Проверка: studentId должен быть учеником ростера учителя (Student.teacherId).
// teacherId и paidAt проставляет сервер.

// Response 201
{ "data": { "id", "studentId", "teacherId", "amount", "method", "source", "paidAt" } }
```

---

## AI-тесты (генератор + сохранённые тесты)

Генерация — через OpenAI-совместимый провайдер (по умолчанию Groq, ключ `AI_API_KEY` в .env; нет ключа → 503). Сохранённые тесты — модель `Quiz` (JSONB `questions`), только свои.

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| POST | `/ai/quiz` | ✅ | teacher | Сгенерировать тест по теме (не сохраняет) |
| GET | `/quizzes` | ✅ | teacher | Мои сохранённые тесты (мета + count) |
| GET | `/quizzes/:id` | ✅ | teacher | Полный тест (с вопросами), только свой |
| POST | `/quizzes` | ✅ | teacher | Сохранить тест |
| DELETE | `/quizzes/:id` | ✅ | teacher | Удалить свой тест |

```json
// POST /ai/quiz — Body (Zod quizSchema)
{ "topic": "Дроби", "count": 5, "difficulty": "medium", "type": "single", "language": "русский" }
// type ∈ single|multiple|truefalse|open|mixed. Response 200:
{ "data": { "topic","type",..., "questions": [ { "question","options":[],"answer":[0],"sampleAnswer","explanation" } ] } }
// answer — индексы правильных вариантов с 0. ИИ присылает ТЕКСТ варианта, индекс находит сервер
// (normalizeQuestions в services/aiQuiz.js); вопрос с неоднозначным ответом в ответ не попадает.
// mixed — смешанный тест, тип у вопроса:
//   { "kind":"single", "question","options":[…],"answer":[0],"explanation" }
//   { "kind":"exact",  "question","options":[],"answer":[],"accepted":["25%","25"],"explanation" }
// accepted — допустимые формы ОДНОГО ответа, засчитывается любая (utils/quizScore.exactMatch:
// регистр, ё/е, ударение, запятая/точка, пробелы в числах и перед единицей, концевая пунктуация).
// Вопросы без kind (старые тесты) считаются по type теста. POST /quizzes принимает kind/accepted.

// POST /quizzes — Body: { topic, type, difficulty?, language?, questions:[...] } → 201 { data: <Quiz> }
```

## Invitations (приглашения в группу, C3 механика B)
> Приглашение **учитель→ученик** в группу. Направление противоположно запаркованному `LessonRequest` (там ученик→учитель), поэтому отдельная модель.

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| POST | `/groups/:id/invitations` | ✅ | teacher | Пригласить студента (по `User.id`) в группу |
| POST | `/groups/:id/invitations/bulk` | ✅ | teacher | Позвать по email до 50 человек, которых ещё нет на платформе |
| GET | `/invitations` | ✅ | teacher/student | Список (роль-свитч: учитель — исходящие, студент — входящие); фильтр `?status=` |
| PATCH | `/invitations/:id` | ✅ | student | Принять (`accepted`) или отклонить (`declined`) приглашение |
| DELETE | `/invitations/:id` | ✅ | teacher | Отменить своё ещё не принятое приглашение |

### POST /groups/:id/invitations
```json
// Body
{ "inviteeUserId": "<uuid>" }   // приглашаемый студент (User.id)

// Если ученик УЖЕ свой реальный (есть Student{userId} у этого учителя) —
// добавляется в группу напрямую, без Invitation:
// Response 201
{ "data": { "directAdd": true, "message": "Студент уже ваш — добавлен в группу без приглашения" } }

// Иначе создаётся приглашение:
// Response 201
{ "data": { "id", "teacherId", "groupId", "inviteeUserId", "status": "pending" } }

// Ошибки: 404 группа не найдена / не студент; 403 чужая группа;
//         400 уже в группе / приглашение уже отправлено (анти-дубль pending)
```

### POST /groups/:id/invitations/bulk
Виральная петля «учитель → класс»: позвать по email тех, у кого ещё нет аккаунта.
Обычный `POST /invitations` умеет звать только зарегистрированных (пишет `inviteeUserId`);
здесь приглашение живёт по `inviteeEmail` + `token`, а `inviteeUserId` проставится при регистрации.
```json
// Body (Zod bulkInvitation): адреса приводятся к нижнему регистру и дедуплицируются схемой
{ "emails": ["anna@example.com", "piotr@example.com"] }   // 1..50

// Response 201 — итог ПО КАЖДОМУ адресу, а не «ок/не ок» на всю пачку:
// из десяти адресов один почти всегда с опечаткой, и учителю нужно видеть — какой.
{ "data": [
  { "email": "anna@example.com",  "status": "sent" },      // письмо ушло
  { "email": "piotr@example.com", "status": "notified" },  // уже на платформе → уведомление в приложении
  { "email": "old@example.com",   "status": "already" },   // приглашение уже висит
  { "email": "typo@nowhere",      "status": "failed" },    // письмо не доставлено
  { "email": "extra@example.com", "status": "limit" }      // упёрлись в лимит тарифа
] }

// Лимит тарифа считается ОДИН раз до рассылки (ученики + pending-приглашения)
// и уменьшается по ходу: иначе письма ушли бы, а мест не осталось — отозвать их уже нельзя.
// Токен живёт 14 дней, ссылка → CLIENT_URL/register-student?invite=TOKEN
// Ошибки: 404 группа не найдена; 403 чужая группа
```

### GET /invitations
```json
// Учитель видит исходящие (include invitee+Group), студент — входящие (include teacher+Group)
// У приглашений по email invitee = null, вместо имени показывается inviteeEmail
// ?status=pending|accepted|declined|revoked — опциональный фильтр
{ "data": [{ "id", "teacherId", "groupId", "inviteeUserId", "status", "teacher"|"invitee", "Group" }] }
```

### PATCH /invitations/:id
```json
// Body (Zod patchInvitation)
{ "status": "accepted" }   // или "declined"

// Только сам приглашённый (inviteeUserId === me) и только из статуса pending.
// accept в транзакции: resolveStudent → членство в группе (GroupStudent) →
//   связь TeacherStudent (гейт оставлен параллельно).
// Response 200
{ "data": { "id", "status": "accepted", ... } }

// Ошибки: 404 не найдено; 403 не своё приглашение / не student;
//         400 уже обработано (status != pending)
```

### DELETE /invitations/:id
Учитель отзывает приглашение, пока ученик не ответил (блок «Отправленные приглашения» на странице «Ученики»).
```json
// Response 200
{ "data": { "message": "Приглашение отменено" } }

// Ошибки: 404 не найдено; 403 чужое приглашение / не teacher;
//         400 уже обработано (accepted/declined — это история, её не удаляем)
```

---

## Admin ✅ (2026-07-09)

Все эндпоинты за `auth + isAdmin`. `isTeacher` пропускает admin.

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/admin/stats` | ✅ | admin | KPI платформы: только настоящие пользователи (без демо/тестовых аккаунтов и админа), подписки Paddle (MRR), ИИ за месяц, число демо-аккаунтов |
| GET | `/admin/ai-usage` | ✅ | admin | Расход ИИ за календарный месяц против чистой выручки подписок (по тарифам + топ-20 пользователей) |
| GET | `/admin/teachers` | ✅ | admin | Список учителей с тарифом и статусом |
| GET | `/admin/users` | ✅ | admin | Настоящие пользователи (без `@linguaflow.demo`, `@example.com`, `@test.local`); `?role=&active=&q=` (`q` — поиск по имени/email/нику по всей базе); в ответе `subscriptionStatus` |
| PATCH | `/admin/users/:id/deactivate` | ✅ | admin | Деактивировать пользователя (нельзя другого admin) |
| PATCH | `/admin/users/:id/activate` | ✅ | admin | Восстановить доступ |
| PATCH | `/admin/users/:id/role` | ✅ | admin | Учитель ↔ ученик. Роль admin не выдаётся и не снимается (админ один — `ADMIN_EMAIL`) |
| PATCH | `/admin/users/:id/plan` | ✅ | admin | Сменить тариф (только для teacher); free/pro/school |
| GET | `/admin/support` | ✅ | admin | Обращения в поддержку; фильтр `?status=&category=`; `meta.counts` по статусам |
| PATCH | `/admin/support/:id` | ✅ | admin | Ответить (email автору) + сменить статус |

```json
// GET /admin/stats → Response 200
{ "data": {
  "users": { "teachers": 9, "students": 4, "new30": 6 },
  "activity": { "groups": 3, "lessons": 0, "tracks": 2 },
  "subscriptions": { "paying": 0, "mrrGross": 0, "mrrNet": 0 },
  "plans": [{ "plan": "pro", "price": 3.99, "paying": 0 }],
  "ai": { "spent": 0.023, "calls": 1 },
  "demoUsers": 7
} }

// GET /admin/ai-usage → Response 200 (суммы в $; выручка — только активные подписки Paddle)
{ "data": {
  "since": "2026-11-01T00:00:00.000Z", "aiShare": 0.3,
  "plans": [{ "plan": "pro", "price": 3.99, "budget": 0.987, "paying": 1, "revenueNet": 3.29, "spent": 0.02, "margin": 3.27 }],
  "totals": { "spent": 0.02, "calls": 40, "premiumCalls": 1, "fallbackCalls": 2, "revenueNet": 3.29, "margin": 3.27 },
  "top": [{ "userId": "…", "name": "…", "email": "…", "role": "student", "plan": "pro",
            "spent": 0.02, "calls": 12, "premiumCalls": 1, "fallbackCalls": 0, "budget": 0.987 }]
} }
// budget: null — без потолка (админ); userId: null — пользователь удалён

// PATCH /admin/users/:id/role — Body
{ "role": "admin" }

// PATCH /admin/users/:id/plan — Body
{ "plan": "pro" }

// PATCH /admin/support/:id — Body (Zod updateTicket)
{ "status": "resolved", "adminReply": "Текст ответа" }
// adminReply (опц.) → шлёт письмо на email автора (best-effort) + ставит repliedAt;
// если задан adminReply без status → статус ставится 'resolved'.
```

---

## Support (обращения в поддержку)

Публичная форма (гость или залогиненный) + ответ из админки по email.

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| POST | `/support/ticket` | — (optionalAuth) | — | Создать обращение (rate-limit 3/час на IP) |

```json
// POST /support/ticket — Body (Zod createTicket)
{ "name": "Аня", "email": "anna@mail.com", "subject": "Не приходит письмо", "category": "problem", "message": "..." }
// category ∈ question|problem|billing (опц., по умолчанию question)
// optionalAuth: если запрос авторизован — привяжется userId; гость тоже может писать.
// Response 201
{ "data": { "id": "<uuid>" } }
```

Модель `SupportTicket`: `{ id, userId?, name, email, subject, category, message, status(open|in_progress|resolved), adminReply?, repliedAt?, createdAt }`.

---

## Notifications (in-app уведомления)

Создаются автоматически на события (новое ДЗ, оценка, оплата, приглашение, посещаемость). Email-канал — позже (нужен домен).

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/notifications` | ✅ | any | Лента колокольчика: только непрочитанные и ещё актуальные (последние 50), устаревшие отмечаются прочитанными; `meta.unreadCount` |
| GET | `/notifications/history` | ✅ | any | История событий (без напоминаний `review_due`) с пагинацией: `?page=&limit=` (limit ≤ 100); `meta: { page, limit, total, pages }` |
| PATCH | `/notifications/:id/read` | ✅ | any | Отметить одно прочитанным |
| PATCH | `/notifications/read-all` | ✅ | any | Отметить все прочитанными; с телом `{ ids: [...] }` — только их |

> `title`/`body` в ответах — на языке интерфейса (`X-Lang`): сервер собирает их из `type` + параметров
> события (`utils/notifyText.js`). Для типов без перевода — сохранённый текст.

```json
// GET /notifications → Response 200
{ "data": [{ "id","type","title","body","link","readAt","createdAt" }], "meta": { "unreadCount": 3 } }
```

Типы: `homework_assigned` (студентам группы при создании ДЗ), `homework_graded` (ученику при оценке), `attendance_pending` (студентам при отметке посещения), `invitation_received` (приглашённому), `payment_recorded` (ученику при внесении оплаты). Хелпер `utils/notify.js` (`createNotification`, `notifyMany`) — best-effort, не блокирует основной поток.

## Student self-service (личный кабинет ученика)

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/vocab` | ✅ | student | Словарь (фильтр `?status=`, пагинация) + `meta.counts` |
| GET | `/vocab/due` | ✅ | student | Слова к повторению сегодня (SR). `?language=<ISO>` / `?language=none` — только этот язык (лимит 50 — внутри языка). `meta.languages: [{ language, count }]` — сколько к повторению по каждому языку |
| POST | `/vocab` | ✅ | student | Добавить слово |
| PUT | `/vocab/:id` | ✅ | student | Редактировать |
| PATCH | `/vocab/:id/review` | ✅ | student | Результат повторения `{correct}` (SR-интервал) |
| DELETE | `/vocab/:id` | ✅ | student | Удалить |
| GET | `/my-lessons` | ✅ | student | Свои занятия (фильтры `?type=&subject=&from=&to=`), с карточкой преподавателя |
| GET | `/my-lessons/stats` | ✅ | student | Сводка: занятий/часов/долг/оплачено + разбивка по предметам |
| POST/PUT/DELETE | `/my-lessons/:id?` | ✅ | student | CRUD записей |
| PATCH | `/my-lessons/:id/pay` | ✅ | student | Отметить оплаченным |
| GET | `/student-teachers` | ✅ | student | «Мои преподаватели» + сводка `lessons`/`debt` по каждому |
| POST/PUT/DELETE | `/student-teachers/:id?` | ✅ | student | CRUD карточек |
| POST | `/student-teachers/:id/invite` | ✅ | student | Позвать своего офлайн-преподавателя на платформу |

### POST /student-teachers/:id/invite
Виральная петля «ученик → учитель». Email спрашивается в момент отправки, а не хранится в карточке:
он не нужен тем, кто завёл карточку «самостоятельные занятия».
```json
// Body: { "email": "teacher@example.com" }

// Response 200
{ "data": { "status": "sent" } }     // письмо ушло, в карточке inviteToken + inviteSentAt
{ "data": { "status": "linked" } }   // такой преподаватель уже есть → карточка связана, письма нет

// Токен перевыпускается на каждую отправку (старая ссылка перестаёт работать) и гасится
// при регистрации: utils/acceptInvite.js ставит StudentTeacher.linkedUserId и User.invitedByUserId.
// История занятий преподавателю НЕ переносится — это записи ученика о своих деньгах.
// Ошибки: 404 карточка не найдена; 403 чужая карточка; 400 преподаватель уже на платформе
```
| GET/POST | `/notes` | ✅ | student | Заметки (фильтр `?lessonId=`) |
| PUT/DELETE | `/notes/:id` | ✅ | student | Редактировать/удалить заметку |
| GET | `/students/me/progress` | ✅ | student | Прогресс-центр: streak, активность по дням, словарь, внешние занятия |
| GET | `/materials` | ✅ | any | Материалы уроков (role-switch: свои/доступные) |

> **«Мои преподаватели» (2026-07-30).** Ученик, который занимается офлайн или сам, заводит карточки тех, кого нет на платформе — зеркало ученика без аккаунта у преподавателя. Карточка хранит имя, предмет, цену и контакт; занятие ссылается на неё через `studentTeacherId`, а имя дублируется в `teacherLabel` — чтобы история пережила удаление карточки (`ON DELETE SET NULL`). Раньше преподаватель и предмет вписывались строкой заново при каждой записи.
>
> `POST /my-lessons` принимает `repeatWeekly: true` — создаёт **3 занятия** подряд по неделям (это и две следующие). Каждое — отдельная запись, лишнее удаляется по одному.
>
> Свои занятия учитываются наравне с платформенными: попадают в календарь (`?from=&to=`), в KPI «занятий на неделе» и ближайшие уроки `GET /dashboard`, в долг ученика и в `GET /students/me/progress`. **В streak и часы прогресса идут только прошедшие** (`date <= CURRENT_DATE`) — иначе план на три недели вперёд накрутил бы серию.
>
> ⚠️ **Прод-миграция `20260730000001-student-teachers`** (таблица `StudentTeachers` + `StudentLessonLogs.studentTeacherId`).

## Learning Tracks / Темы (адаптивное самообучение)
> Личный учебный трек ученика по любой теме. При создании AI строит роадмап подтем; практика идёт по шагам, обладание (EMA) считается по каждому шагу. Попытки сохраняются как `Quiz` (с `topicId`+`stepId`) — они исключены из `GET /quizzes`.

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/topics` | ✅ | student | Мои треки (с `masteryPercent`, `roadmap`, `attempts`) |
| GET | `/topics/:id` | ✅ | student | Трек + роадмап + история попыток. Для цели (`kind:'goal'`) — `{topic, themes, progress: {mastery, themesDone, totalSteps, current}}` |
| POST | `/topics` | ✅ | student | Создать трек (AI генерит `goal` + модули с подтемами по ширине темы: 1 модуль × 4–6 для узкой, 2–6 × 3–6 для широкой, потолок 30 подтем → плоский `roadmap`; фолбэк = 1 шаг). **Сразу подбирает каждой подтеме по 1 проверенному источнику** — один вызов ИИ на весь трек, отдельно лимит ИИ не списывается; создание ~13 с |
| DELETE | `/topics/:id` | ✅ | student | Удалить трек (попытки каскадом) |
| POST | `/topics/goals/outline` | ✅ | student | **Глобальная цель**: Body `{title, subject?, level: school\|university\|practitioner}` → ИИ (premium, 1 запрос) даёт до 10 тем × до 10 подтем + `assessment` (уровень знаний/навыка, `canDo`, `practice`, `notCovered`, `milestones` 25/50/75/100). Ничего не сохраняет; в ответе `maxThemes` по тарифу |
| POST | `/topics/goals` | ✅ | student | Создать цель из выбранных тем (без ИИ): трек `kind:'goal'` + треки-темы (`parentId`, `pendingExpand:true`, черновой roadmap из подтем). Цель = 1 трек в лимите `tracks`, темы — в лимите `goalThemes` (4/6/10/10) |
| POST | `/topics/:id/expand` | ✅ | student | Подробный план темы цели (1 запрос ИИ, до 40 подтем). Повторно / после начала практики — план не трогается |
| POST | `/topics/:id/next` | ✅ | student | Сгенерировать практику по шагу (Body `{stepId, type?}` — `single` тест / `open` открытый ответ); сложность по mastery, анти-повтор |
| POST | `/topics/:id/attempt` | ✅ | student | Записать результат теста (Body `{stepId,questions,answers,score,total,difficulty}`) → EMA |
| POST | `/topics/:id/grade-open` | ✅ | student | ИИ-оценка открытых ответов (Body `{stepId,questions,answers,difficulty}`) → `{results:[{score,feedback}],avg,score,total,topic}`; сохраняет попытку `type=open`, EMA |
| GET | `/topics/:id/theory/:stepId` | ✅ | student | Сохранённая теория подтемы → `{summary, sections:[{title,text,points}], examples:[{task,solution}], mistakes}` или `null` (ещё не писалась) |
| POST | `/topics/:id/theory` | ✅ | student | Написать теорию подтемы ИИ (Body `{stepId}`) и сохранить навсегда (`TrackTheory`, уникально на подтему). Уже есть — отдаёт сохранённую, лимит ИИ не тратит |
| GET | `/topics/:id/sources` | ✅ | student | Сохранённые источники трека (`?stepId=`) — видны на странице темы под шагом |
| POST | `/topics/:id/sources` | ✅ | student | Подобрать источники к шагу (Body `{stepId, loose?}`) — ИИ (с анти-повтором avoid) → проверка существования (Google Books/GET-ссылки) → **сохраняет и возвращает новые, не больше 2 за запрос**. `loose=true` — добавляет «менее проверенные» (`verified:false`) |
| POST | `/topics/:id/sources/module` | ✅ | student | Подобрать источники **ко всем подтемам модуля** (Body `{moduleId}`) — один вызов ИИ (ответ размечен номером подтемы) → проверка по каждой подтеме параллельно → сохраняет под `stepId` своей подтемы (не больше 2 на подтему), возвращает новые |
| DELETE | `/topics/:id/sources/:sourceId` | ✅ | student | Удалить источник |
| POST | `/topics/:id/cards/from-text` | ✅ | student | Импорт карточек из текста (Body `{stepId,text,count?}`) — ИИ делает front/back строго по тексту |

```json
// GET /topics/:id → Response 200
{ "data": {
  "topic": { "id","title","subject","goal","masteryPercent","attempts",
             "roadmap": [{ "id","title","order","mastery","attempts","moduleId","moduleTitle" }] },
  "attempts": [{ "id","stepId","difficulty","score","total","createdAt" }]
} }
// roadmap — плоский список подтем; модуль = подпись moduleId/moduleTitle (utils/roadmap.js).
// У треков, созданных до 2026-10-14, moduleId нет — это один неявный модуль.

// POST /topics/:id/next → Response 200
{ "data": { "topic": "Дроби — Сложение", "stepId", "type": "single", "difficulty": "easy",
            "questions": [{ "question","options":[],"answer":[0],"sampleAnswer","explanation" }] } }
// Ошибки: 503 AI не настроен (NO_AI_KEY); 400 шаг не найден; 502 сбой генерации

// Разбор пройденной попытки — переиспользует GET /quizzes/:id (Quiz принадлежит ученику).
```

### Флеш-карточки трека (Фаза 2 — SR-повторение)
| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| POST | `/topics/:id/cards/generate` | ✅ | student | Сгенерировать карточки по шагу (Body `{stepId, count?}`) — AI front/back, сохранить |
| GET | `/topics/:id/cards` | ✅ | student | Карточки трека (`?stepId=`) + `meta.dueCount` |
| GET | `/topics/:id/cards/due` | ✅ | student | Карточки к повторению сейчас (status≠known, nextReviewAt≤now) |
| PATCH | `/topics/:id/cards/:cardId/review` | ✅ | student | Результат повторения (Body `{correct}`) → SR (`utils/sr.js`) |
| DELETE | `/topics/:id/cards/:cardId` | ✅ | student | Удалить карточку |

```
// SR: верно → nextReviewAt = now + 2^streak дней, streak++, 5 подряд → 'known';
//     неверно → now + 1ч, streak=0, 'learning'. Общая формула со словарём (VocabItem).
```

### Ежедневная сессия (Фаза 2 — повторение со всех треков + словаря)
| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/study/session` | ✅ | student | Все due-карточки (треки + словарь), нормализованы `{id,kind:'card'|'vocab',front,back,context}` + `meta.{cards,vocab,total}` (кап 40) |
| GET | `/study/weak-spots` | ✅ | student | Слабые места: практикованные шаги с обладанием <70% по всем трекам (слабейшие первыми, до 12) |
| POST | `/study/review` | ✅ | student | Единый вход результата (Body `{kind,id,correct}`) → диспетч на TrackCard/VocabItem → SR |

## Dashboard

| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/dashboard` | ✅ | any | KPI для текущей роли (teacher / student) |
| GET | `/dashboard/activity` | ✅ | any | Лента последних событий |

```json
// GET /dashboard (teacher) → Response 200
{ "data": { "studentsCount", "lessonsThisWeek", "totalDebt", "avgAttendance", "todayLessons": [], "upcomingLessons": [] } }

// GET /dashboard (student) → Response 200
{ "data": { "lessonsThisWeek", "pendingHomework", "attendance", "debt", "homeworkList": [], "recentGrades": [] } }

// GET /dashboard/activity → Response 200
{ "data": [{ "type": "submission"|"payment"|"attendance", "text": "...", "at": "ISO" }] }
```

---

## Teachers (каталог) ⏸️ ЗАПАРКОВАНО
> Соц/маркетплейс, вынесено из teacher-first ([REVISION.md](../../REVISION.md)). Эндпоинт смонтирован, но фронт удалён — переедет в отдельный сервис.


| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/teachers/catalog` | ✅ | any | Каталог учителей: фильтр по языку, поиск, пагинация |

### GET /teachers/catalog
```
Query: ?page=&limit=&language=<code>&q=<строка>   (все опциональны)
- language — code из LANGUAGES (pl/en/…); матч по JSONB languages @> [{code}]
- q        — iLike по name ИЛИ username
- сортировка: по числу учеников DESC, затем createdAt DESC
```
```json
// Response 200
{
  "data": [{ "id", "name", "username", "avatar", "bio",
             "languages": [{ "code", "level?" }],
             "studentsCount", "followersCount" }],
  "pagination": { "page", "limit", "total", "pages" }
}
// studentsCount/followersCount приходят строками (SQL COUNT) — приводить Number() на фронте
```

---

## Posts / Feed (лента) ⏸️ ЗАПАРКОВАНО
> Соц-фича, вынесена из teacher-first ([REVISION.md](../../REVISION.md)). Эндпоинты смонтированы, но фронт удалён — переедет в отдельный сервис.


| Method | Path | Auth | Role | Описание |
|--------|------|------|------|----------|
| GET | `/feed` | ✅ | any | Лента: ранжированная выдача, офсет-курсор. Инкрементит просмотры |
| GET | `/posts?authorId=` | ✅ | any | Посты автора (таб профиля), до 20, без инкремента |
| POST | `/posts` | ✅ | any | Создать пост (текст + media[]) |
| DELETE | `/posts/:id` | ✅ | author | Удалить свой пост (403 чужому); лайки сносятся каскадом |
| POST | `/posts/:id/like` | ✅ | any | Лайкнуть (идемпотентно) |
| DELETE | `/posts/:id/like` | ✅ | any | Снять лайк |

### POST /posts
```json
// Body
{ "text": "строка 1..5000", "media": ["https://...", ...] }  // media опционально, ≤10 URL
```

### GET /feed
```
Query: ?cursor=&limit=   (limit 1..50, default 10)
- cursor — непрозрачная строка (base64 офсета в ранжированном окне); из nextCursor предыдущего ответа
- ранжирование: окно последних 200 постов скорится в JS —
  свежесть (time-decay, τ=48ч) + вовлечённость (лайки/просмотры)
  + совпадение языков зрителя↔автора + буст подписок/своих учителей
```
```json
// Response 200
{
  "data": [{
    "id", "text", "media": [], "viewsCount", "createdAt",
    "author": { "id", "name", "username", "avatar", "role" },
    "likesCount", "likedByMe"
  }],
  "nextCursor": "<строка|null>"   // null = постов больше нет
}
```

---

## Billing (Paddle) — подписки

| Method | Path | Auth | Описание |
|--------|------|------|----------|
| POST | `/billing/webhook` | подпись Paddle | Приём событий Paddle (Billing). Тело **RAW** (смонтирован до `express.json` в `app.js`). Проверка подписи `Paddle-Signature` через `PADDLE_WEBHOOK_SECRET`. |
| GET | `/billing/status` | ✅ | Состояние подписки: `{ plan, subscriptionStatus, hasSubscription, manageable, nextBilledAt, scheduledCancelAt, updatePaymentUrl }`. В Paddle ходит только если подписка есть и задан `PADDLE_API_KEY`; при недоступности Paddle отдаёт локальные поля. |
| POST | `/billing/cancel` | ✅ | Отмена подписки в конце оплаченного периода (`effective_from: next_billing_period`). `plan` не меняется — на `free` переведёт вебхук по окончании периода. |
| POST | `/billing/resume` | ✅ | Снять запланированную отмену (`scheduled_change: null`). |

```
// Обработка (billing.controller):
// subscription.created/activated/updated/resumed → User.plan = planForPrice(price.id) ('pro'/'school'),
//   +paddleCustomerId/paddleSubscriptionId/subscriptionStatus. Юзер ищется по custom_data.userId.
// subscription.canceled/paused → plan='free'.
// Плохая подпись → 401. Ошибка парсинга → 200 (чтобы Paddle не ретраил).
```
> **Env:** `PADDLE_WEBHOOK_SECRET`, `PADDLE_PRICE_PRO`, `PADDLE_PRICE_SCHOOL` (map price→plan). Фронт: `VITE_PADDLE_ENV/CLIENT_TOKEN/PRICE_PRO` (Paddle.js overlay на `/plans`). Тестируется в **Sandbox** (локально вебхук — через ngrok). Прод: сменить URL вебхука на домен + Production-ключи.

---

## Invoices (счета на оплату)

Счёт — **снимок** расчёта за период, а не вид на текущий долг: позиции и валюта копируются
в документ при выпуске, поэтому правка цены группы задним числом его не меняет.
Модель денег прежняя — постоплата; счёт лишь оформляет уже начисленное.

| Метод | Путь | Auth | Роль | Описание |
|-------|------|------|------|----------|
| GET | `/invoices` | ✅ | teacher/student | Роль-свитч: выставленные мной / выставленные мне |
| GET | `/invoices/preview` | ✅ | teacher | Расчёт до выпуска: `?studentId=&from=&to=` |
| GET | `/invoices/:id` | ✅ | обе стороны счёта | Документ целиком (для печати) |
| POST | `/invoices` | ✅ | teacher | Выставить счёт |
| PATCH | `/invoices/:id` | ✅ | teacher | `paid` или `cancelled` |
| DELETE | `/invoices/:id` | ✅ | teacher | Только уже отозванный |

### POST /invoices
```json
// Body (Zod createInvoice)
{ "studentId": "uuid", "from": "2026-07-01", "to": "2026-07-31",
  "dueDate": "2026-08-10", "note": "необязательно" }

// Позиции собирает buildPositions — по строке на каждое посещение с present: true
// за период, у групповых цена из Group, у индивидуальных из IndividualLesson.
// Это НЕ fetchChargesAndPayments: тот даёт итог без разбивки и без периода.

// Response 201
{ "data": { "id", "number": 7, "currency": "PLN", "periodFrom", "periodTo", "issuedAt",
            "dueDate", "positions": [{ "date", "title", "price" }], "total", "status": "issued" } }

// Нумерация: MAX(number)+1 у этого преподавателя + уникальный индекс (teacherId, number).
// Два одновременных запроса возьмут одно число, второй упадёт на индексе → повтор (до 5 раз).
// Это дешевле блокировки таблицы и не мешает другим преподавателям.
// Ошибки: 404 ученик не найден; 403 чужой ученик;
//         400 за период нет занятий; 409 не удалось присвоить номер
```

> **PDF генерирует браузер, а не сервер.** Встроенные шрифты `pdfkit` — Latin-1: ни кириллицы,
> ни `ą ć ę ł ż`. Пришлось бы класть в репозиторий TTF на все 7 языков интерфейса. Страница
> `/invoices/:id` + `@media print` в `index.css` даёт тот же PDF любым системным шрифтом.
> Причина ставить генератор появится, если понадобится **отправлять** PDF письмом.

---

## Push (уведомления на телефон)

Сервер не может достучаться до браузера напрямую, поэтому шлёт POST на `endpoint`, который
выдал push-сервис браузера (FCM у Chrome, Mozilla у Firefox, Apple у Safari). Тело шифруется
ключами подписки — посредник содержимое не читает. VAPID-подпись доказывает push-сервису,
что отправитель тот же, кому выдавали подписку.

| Метод | Путь | Auth | Роль | Описание |
|-------|------|------|------|----------|
| GET | `/push/key` | ✅ | обе | Публичный VAPID-ключ для `pushManager.subscribe()` |
| GET | `/push/status` | ✅ | обе | Включён ли push на сервере + число подписанных устройств |
| POST | `/push/subscribe` | ✅ | обе | Сохранить подписку браузера |
| DELETE | `/push/subscribe` | ✅ | обе | Отписать это устройство (по `endpoint`) |

### POST /push/subscribe
```json
// Body — ровно то, что вернул PushSubscription.toJSON() в браузере
{ "endpoint": "https://fcm.googleapis.com/fcm/send/…",
  "keys": { "p256dh": "…", "auth": "…" } }

// Response 201 { "data": { "id": "uuid", "updated": false } }
//          200 { "data": { "id": "uuid", "updated": true  } } — endpoint уже был
```

Строка = **браузер + устройство**, а не пользователь: телефон и ноутбук дают две подписки.
`endpoint` уникален индексом — при повторной подписке того же браузера приходит тот же адрес,
и без индекса копились бы дубли, а значит и дубли уведомлений. Если endpoint уже принадлежал
другому аккаунту (на устройстве сменился пользователь), подписка **переназначается**, иначе
push уходил бы прежнему владельцу.

### Отправка
Отдельного эндпоинта нет: push уходит из `utils/notify.js` — единственной точки, через которую
в приложении рождается уведомление. Поэтому он работает для всех событий сразу.
Вызов без `await`: запись в БД уже сделана, колокольчик событие покажет, а ждать сеть
внутри обработки запроса значит замедлить ответ.

**Уборка мёртвых подписок.** Ответ `404`/`410` от push-сервиса означает, что подписки больше
не будет никогда (сняли разрешение, переустановили браузер) — строка удаляется. Прочие коды
(`429`, `5xx`, сеть) временные, подписку не трогаем. Рассылка идёт через `Promise.allSettled`:
одна протухшая подписка не должна отменить доставку на остальные устройства.

> **Env:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:` — push-сервисы
> требуют контакт отправителя). Без ключей push выключен, при старте пишется строка в лог.
> Ключи генерируются командой `npx web-push generate-vapid-keys`.

---

## HTTP коды

| Код | Когда |
|-----|-------|
| 200 | OK |
| 201 | Создан |
| 400 | Неверные данные в запросе |
| 401 | Токен не предоставлен / недействителен |
| 403 | Недостаточно прав |
| 404 | Ресурс не найден |
| 500 | Внутренняя ошибка сервера |
