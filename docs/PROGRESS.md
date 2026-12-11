# Прогресс разработки — Backend

## Легенда
- ✅ Готово
- 🔴 Критическая проблема
- 🟡 Есть, но с проблемой

> **📈 2026-12-11 — источник регистрации.** `User.signupSource` (STRING 60, миграция `20261211000002-user-signup-source`):
> фронт присылает `ref` в `/auth/register` и `/register-teacher` (метка `?ref=`/`utm_source` или сайт-реферер),
> схема оставляет `[a-z0-9._:-]`. `GET /admin/stats` → `sources`: по источнику — учителя, из них добавившие ученика, ученики.

> **🧭 2026-12-11 — туры по вкладкам помнятся в аккаунте.** `User.tourSeen` (JSONB, миграция
> `20261211000001-user-tour-seen`): `PUT /users/me/tour-seen { key }` (`роль.страница` или `off`, потолок 200 ключей),
> поле отдаётся в `/auth/me` и в ответе входа/регистрации. На Railway выключен сон сервиса (`sleepApplication: false`).

> **✉️ 2026-12-08 — письма на языке получателя** (ветка `feat/email-i18n`). Все 8 писем — 7 языков
> (`services/emailText.js`), один каркас в стиле сайта (`layout` в `services/email.js`; был тёмный фиолетовый
> с буквой «L» и два разных светлых). Язык: подтверждение/сброс — `X-Lang` запроса (иначе `User.uiLanguage`),
> напоминания — `User.uiLanguage`, приглашения — язык приглашающего, ответ поддержки — `SupportTicket.language`
> (миграция `20261208000001-support-ticket-language`). При регистрации `uiLanguage` пишется сразу.
> Имена/группы/темы в HTML экранируются; кнопка «войти в урок» — только на http(s)-ссылку. Даты — `Intl` по языку.
> Без `RESEND_API_KEY` функция возвращает `{ subject, html }` — на этом стоит `tests/email-i18n.test.js`.

> **🔔 2026-12-07 — уведомления на языке читателя** (ветка `fix/notify-i18n`). Уведомления хранились готовой
> русской фразой — колокольчик, «Историю событий» и push видели по-русски все. Теперь `Notification.params`
> (тип + числа/имена), текст собирает `utils/notifyText.js` (7 языков, множественное число через `Intl.PluralRules`):
> `GET /notifications` и `/history` — на языке `X-Lang`, push — на `User.uiLanguage` (последний язык
> интерфейса, `middleware/auth` пишет его только при смене). Суммы оплат — в валюте преподавателя (было `zł`
> всегда). Миграция `20261207000002-notification-params` разбирает параметры из старых русских записей.
> Тесты — `tests/notify-text.test.js`. Письма пока по-русски.

> **🔤 2026-12-06 — язык материалов пользователя** (ветка `feat/content-language`). `User.contentLanguage`
> (миграция `20261207000001-user-content-language`, Railway прогонит сама): на нём ИИ пишет новые треки, тесты и разбор;
> `null` — язык интерфейса (`X-Lang`), как было. `langCodeOf` читает `req.user.contentLanguage` (`auth` берёт поле
> тем же запросом). `POST /ai/quiz` без языка — язык материалов (раньше схема подставляла «русский»).
> Системное сообщение ИИ: писать строго на языке задания — промпты по-русски, модель местами сбивалась на русский.
>
> **🗞️ 2026-12-06 — лента активности без русского текста** (ветка `fix/activity-i18n`): события несут `name/title/grade/
> amount/currency`, оплаты только `approved`. `text` оставлен для старого фронта.
>
> **💰 2026-11-30 — платный ИИ с бюджетом по формуле от цены тарифа** (фаза 3 `../FIX-PLAN.md`, шаги 1–3, 5–6).
> **Уровни:** `standard` — бесплатный Groq, как раньше; Groq ответил 429/молчит → **та же gpt-oss-120b на OpenRouter**
> (запасной канал, ~$0.0006 за тест). `premium` — сильная модель на OpenRouter (`anthropic/claude-sonnet-5.5`) для
> задач, где ошибка дорога: **тест сложности hard**, **проверка развёрнутых ответов** (> 400 символов), **теория**.
> Уровень задачи выбирает функция в `services/aiQuiz.js` (`tier`), а `chatJSON` решает, можно ли его себе позволить.
> **Бюджет** (`config/aiBudget.js`): `(цена − 5 % − $0.50) × 30 %` в месяц — basic $0.42, pro $0.99, school $2.13;
> free — $0.02 только на запасной канал (сильная модель ему не положена), админ — без потолка. Цена тарифа —
> `PLAN_PRICE_USD` или переменная Railway `PLAN_PRICE_PRO` (BASIC, SCHOOL): бюджет пересчитывается сам.
> Перед платным вызовом — **оценка по верхней границе** (весь `max_tokens`, 2 символа на токен) против остатка;
> не хватает — тихо отвечает Groq, без ошибки. Сильная модель упала → Groq. Без ключа `AI_PREMIUM_API_KEY` —
> всё как раньше. **Учёт:** таблица `AiUsageLog` (строка на вызов: задача, уровень, модель, токены, `costUsd`,
> время), пишется без `await`, **до разбора JSON** — провайдер берёт деньги и за битый ответ. Цена — из
> `usage.cost` OpenRouter (+5,5 % комиссии пополнения), иначе по таблице `config/aiModels.js`. Остаток месяца —
> `utils/aiLimit.aiAccount` (сумма за календарный месяц UTC, индекс `(userId, createdAt)`).
> **Админка:** `GET /admin/ai-usage` — расход против чистой выручки по тарифам + топ-20. Выручка — только
> `subscriptionStatus='active'` (тариф, выданный вручную, денег не приносит).
> **Не сделано:** классификатор сложности (шаг 4), эскалация на уровень выше при плохом ответе. Две одновременные
> платные заявки одного человека могут превысить бюджет на один вызов (проверка без резерва).
> ✅ **Прод-миграция `20261130000001-ai-usage-log` применена 2026-11-30**, код на проде. Тесты: `tests/ai-budget.test.js` (15, без БД и сети).
>
> **🛡️ 2026-11-30 — админка на настоящих данных.** `GET /admin/stats` переписан: раньше «выручкой» была сумма
> `PaymentRecord` всех учителей (деньги учеников учителям, разные валюты, подпись «zł») — 7 812 zł целиком от демо-учителя.
> Теперь: люди без демо (`@linguaflow.demo`) и админа, новые за 30 дней, группы/занятия/треки настоящих учителей,
> подписки Paddle (MRR брутто/нетто по `config/aiBudget`), ИИ за месяц, число демо-аккаунтов.
> ⚠️ **Единственная «активная подписка Pro» была у демо-учителя** (песочница Paddle, тест 2026-07) — исключена и из
> `/admin/ai-usage`. Реальных платящих на 2026-11-30 — **0**. `GET /admin/users?q=` ищет по всей базе (раньше фильтр
> по полученной странице), отдаёт `subscriptionStatus`. `PATCH /admin/users/:id/role` — только teacher↔student:
> админ один (`ADMIN_EMAIL`, index.js снимает роль у остальных при старте), выдавать роль было бессмысленно.
>
> **🌍 2026-11-28 — язык: ИИ пишет на языке пользователя, ошибки с кодами** (фаза 2 `../FIX-PLAN.md`).
> **ИИ:** `language: 'русский'` был жёстко в 13 местах (`topic`, `trackCard`, адресный тест в `student`). Теперь
> `utils/aiLanguage.js`: `langCodeOf(req)` читает заголовок `X-Lang` (нет/неизвестен → `ru`), `aiLanguage(code)` →
> название для промпта. **`Topic.language`** — язык фиксируется при создании трека: роадмап, теория, практика,
> проверка ответов, карточки, источники одного трека — на одном языке, даже если ученик сменит язык интерфейса.
> Старые треки (`NULL`) — русский, как и были. Адресный тест учителя — на языке интерфейса учителя.
> **Коды ошибок:** частым ошибкам добавлен `code` (список — `API.md`, раздел «Response format»): вход/регистрация/
> ссылки из писем (`auth.controller`, `emailValidator`), лимиты частоты (`app.js`), валидация (`validate.js`),
> все ошибки ИИ (`aiQuiz.js → aiError`, контроллеры отдают `err.code || 'AI_ERROR'`). Текст остался русским.
> `/study/session` больше не пишет «Словарь»/«Учебный трек» — подпись собирает фронт.
> ⚠️ **Прод-миграция `20261128000001-topic-language`** (`Topics.language`, nullable) — **до** деплоя кода:
> модель уже знает колонку, без неё запросы к темам упадут. Тесты: `tests/ai-language.test.js`.
>
> **🐞 2026-11-28 — две ошибки из полного теста прода** (план — `../FIX-PLAN.md`).
> (1) **Задание без срока не создавалось:** `z.coerce.date()` превращает `null` (форма шлёт его без срока) в
> 1970-01-01 → «срок в прошлом». `optionalDate()` в `homework.schema.js` снимает `''`/`null` до coerce; в правке
> `null` = снять срок. Попутно: срок «сегодня» (дата без времени = полночь UTC) отклонялся к середине дня —
> запас в сутки. Тест `tests/homework-schema.test.js`. (2) **Практики удалённого трека всплывали в «Моих тестах»:**
> на проде FK `Quizzes.topicId` — `SET NULL`, а не `CASCADE` (колонка появилась раньше миграции). `topic.remove`
> удаляет `Quiz` трека явно в транзакции. ⚠️ На проде уже 12 таких практик у 2 пользователей — чистка по решению
> владельца. Миграций нет.
>
> **🔤 2026-11-24 — повторение слов по одному языку.** `GET /vocab/due` принимает `?language=` (`none` — без языка),
> как `GET /vocab`, и отдаёт `meta.languages: [{ language, count }]` — сколько к повторению по каждому языку
> (без учёта фильтра). Раньше 50 самых старых слов брались по всем языкам вперемешку. `/study/session` отдаёт
> у слов `language` — сессия по-прежнему смешанная, язык только подписывается. Миграций нет.
>
> **🛡️ 2026-10-18 — режим админа, тарифы ученика, один админ.**
> (1) **Админ работает как учитель или как ученик:** в БД роль `admin`, а `middleware/auth.js` ставит
> `req.user.role` из заголовка `X-Act-As` (`teacher` по умолчанию / `student`) + `isAdmin: true`. `isAdmin`
> смотрит на флаг, `isTeacher` больше не пропускает `admin` отдельно — решает режим. Поиск по нику админу
> показывает и админов, приглашение / курс / аналитика принимают `admin` — чтобы пригласить себя и проверить
> кабинет ученика целиком. (2) **Админ без лимитов:** `planOf(req, me)` в `config/planLimits.js` → тариф
> `unlimited` (только в коде) на всех 13 проверках, ИИ — в `utils/aiLimit.js` по роли из БД.
> (3) **`PATCH /admin/users/:id/plan` — и для учеников** (лимиты ученика уже были в `planLimits`, а эндпоинт
> отказывал). (4) **`bootstrapAdmin` снимает `admin` со всех, кроме `ADMIN_EMAIL`** (→ `teacher`).
> Тест `admin-mode.test.js` (5, без БД). Миграций нет. Подробности — `ROLES.md`.
>
> **📖 2026-10-19 — теория к подтемам трека.** Новая модель **`TrackTheory`** (`topicId`, `stepId`, `content` JSONB,
> уникальный индекс `(topicId, stepId)`) — прод-миграция `20261019000001-create-track-theories` ✅ применена 2026-10-19.
> `aiQuiz.generateTheory` — всё важное по подтеме: вступление, 3–6 разделов (объяснение + ключевые факты/формулы),
> 2–3 разобранных примера, 3–5 типичных ошибок; `normalizeTheory` отбрасывает пустые части (хранится навсегда).
> **Пишется при первом открытии подтемы, а не при создании трека:** ~2 000 токенов на подтему, а 15–30 подтем сразу
> не помещаются в лимит бесплатного Groq (8 000/мин). `GET /topics/:id/theory/:stepId` → сохранённая или `null`;
> `POST /topics/:id/theory` → пишет один раз (уже есть — отдаёт без ИИ; гонка двух вкладок ловится уникальным
> индексом). Отдельная таблица, а не поле в `roadmap`: `applyStepResult` перезаписывает `roadmap` целиком.
> Тест теорией **не ограничивается** — составляется по подтеме, как раньше. Тест `ai-theory.test.js` (3).
>
> **🧠 2026-10-18 — трудные и смешанные тесты.** Новый тип **`mixed`**: в одном тесте вопросы с вариантами
> (`kind:'single'`) и «впишите ответ» (`kind:'exact'`, `accepted` — формы одного ответа). Проверка точного
> ответа без ИИ — `utils/quizScore.normAnswer/exactMatch` (копия на фронте `pages/quiz/answerMatch.js`, тесты
> на обе); `scoreQuiz` считает каждый вопрос по своему `kind`, старые — по типу теста. `mixed` — в практике
> трека (режим «Тест»), адресном тесте учителя и генераторе. ⚠️ **`quiz.schema` вырезал бы `kind`/`accepted`**
> (z.object) — добавлены, иначе вопрос «впишите ответ» сохранялся в библиотеку без ответа.
> **Промпт:** ложные варианты — из типичных ошибок, той же формы, без абсурдных и без «той же величины в другой
> записи»; уровни сложности расписаны словами (hard — 2–3 шага рассуждения); «сначала реши: explanation —
> решение, ключ из него следует»; формулы без LaTeX; у числа с единицей в `accepted` и голое число.
> **Точность ключа и лимит провайдера (замер):** на `reasoning_effort: low` модель ошибалась в самом ключе
> («доход 120 000 под 7% за 9 мес.» → 5 600 вместо 6 300; «сколько решений у системы» → 0 вместо 1).
> Теперь **`medium`** + правило «сначала реши» — 18/18 ключей верны, ~2 100 токенов на тест. `high` ещё точнее,
> но ~9 500 токенов на тест при **лимите бесплатного Groq 8 000 токенов в минуту на ключ** (общий для всех
> пользователей) — на проде сплошной 429; включать только на платном тарифе. ⚠️ Даже на `medium` платформа
> вытягивает лишь ~3 теста в минуту — узкое место перед запуском.
>
> **🔗 2026-10-14 — источники: сразу по одному, дальше по два.** При создании трека каждая подтема получает
> **1 проверенный источник** (`seedSources` в `topic.controller`: один вызов `suggestSourcesForSteps` на весь
> трек по 2 кандидата на подтему, сохраняется первый прошедший проверку; лимит ИИ отдельно не списывается,
> сбой не мешает создать трек). Кнопки «Подобрать» (подтема и модуль) добавляют **не больше 2** новых на
> подтему (`SOURCES_PER_CLICK`). Замер: создание 13 с, источник у 10/10 подтем; нажатия по подтеме — 2, 2, 2.
> **Почему раньше источников было мало — две причины:**
> (1) **Google Books без ключа отвечает `429 Quota exceeded`** — анонимные клиенты делят одну дневную квоту,
> и не проходила **ни одна книга**. Теперь при не-OK ответе книга проверяется по **Open Library**
> (`verifyBookOpenLibrary`, без ключа; выдуманные книги по-прежнему не находятся).
> (2) **ИИ неточно угадывает название статьи Википедии** → 404. Теперь `resolveWikipedia` ищет статью
> полнотекстовым поиском Википедии и сохраняет реальный адрес; найденное название должно покрывать ≥ половины
> значимых слов задуманного (иначе выдуманная статья превратилась бы в случайную настоящую). Промпты
> источников просят ссылки прежде всего на статьи Википедии о **конкретных понятиях** подтемы (`LINKS_HINT`):
> угадать адрес небольшого сайта ИИ почти не может — «ещё» давал 7 выдуманных из 7.
> `suggestModuleSources` → `suggestSourcesForSteps` (модуль или весь трек, параметр `perStep`).
>
> **📚 2026-10-14 — модули в треках.** Широкая тема раскладывается в «модули → подтемы»; практика,
> карточки и источники — по каждой подтеме. **Модуль хранится подписью у подтемы** (`moduleId`/`moduleTitle`
> в элементе `Topic.roadmap`), сам `roadmap` остался плоским — поэтому шесть потребителей (практика/EMA,
> карточки, источники, слабые места ученика и учителя, ежедневная сессия) не тронуты, миграции нет.
> `generateRoadmap` возвращает модули, ширину выбирает ИИ; `utils/roadmap.buildRoadmap` собирает плоский
> список (потолок 30 подтем, мусор отбрасывается), `stepTitleForAi` даёт промптам «Тема — Модуль — Подтема»
> (практика, открытые ответы, источники, карточки). **`POST /topics/:id/sources/module`** — источники на
> весь модуль одним вызовом ИИ (`aiQuiz.suggestModuleSources`, ответ размечен номером подтемы, номер вне
> списка отбрасывается), проверка `verifySources` по подтемам параллельно; отсев дублей вынесен в
> `newSourceRows` (общий с источниками шага). Тесты: `roadmap.test.js` (6), `ai-module-sources.test.js` (3).
> Живая проверка: «экзамен по математике за 9 класс» → 3 модуля × 5 подтем; «сложение дробей» → 1 модуль × 6;
> источники на модуль — 7 с, 6 источников легли под все 5 подтем.
> ⚠️ Попутно (не трогал): аналитика ученика пишет сырой SQL к `"Homeworks"`, модель `Homework` без
> `tableName` — на схеме, собранной `sync()` по моделям, `getStudentAnalytics` падает.
>
> **🐞 Исправлено 2026-10-14 — ключ ИИ-теста противоречил пояснению.**
> Вопрос «30 от 150 — сколько процентов?»: пояснение «= 20%», а правильным отмечено 25%.
> ИИ писал **номер** правильного варианта и считал с единицы (20% — второй → `2`), а у нас индексы с нуля
> (`2` = 25%). В промпте счёт не был оговорён, сервер ответ не проверял — неверный ключ шёл в баллы,
> EMA-обладание темой и оценки у учителя. **Теперь ИИ пишет текст варианта** (`"answer":["20%"]`),
> индекс находит `normalizeQuestions` в `services/aiQuiz.js`. Вопрос отбрасывается, если ответ не найден
> среди вариантов, варианты повторяются, у `single`/`truefalse` не ровно один ответ или пришло число
> (непонятно, с 0 оно или с 1). `explanation` в схеме промпта стоит перед `answer` — модель сначала решает.
> Тест: `tests/ai-quiz-normalize.test.js` (10). Проверено на живой модели: 15/15 вопросов, ключ = пояснению.
> ⚠️ **Уже сохранённые тесты не исправлены** — ключ лежит в БД, автоматически правильный вариант не восстановить.
> Попутно видно: в типе `multiple` модель часто даёт один правильный вариант — отдельная задача промпта.

> **📦 Актуально 2026-08-13 — виральные инвайты (обе петли) + счета:**
> **Приглашение по email.** `Invitation` расширен: `inviteeEmail`, `token` (unique), `expiresAt` (14 дней),
> `inviteeUserId` стал **nullable** — до регистрации аккаунта ещё нет. `POST /groups/:id/invitations/bulk`
> (до 50 адресов, Zod приводит к нижнему регистру и дедуплицирует) возвращает **построчный** итог, а не
> «ок/не ок»: из десяти адресов один почти всегда с опечаткой. Лимит тарифа считается один раз до рассылки
> (`Student.count` + pending-приглашения) и уменьшается по ходу — иначе письма ушли бы, а мест не осталось,
> и отозвать их уже нельзя. Отправка каждого письма в своём `try/catch`: один плохой адрес — одна плохая строка.
> **Погашение токена — `utils/acceptInvite.js`**, зовётся из обеих веток регистрации. Обе петли гасятся в одном
> месте, потому что вызывающий не должен знать, кого именно позвали, — он лишь передаёт токен из адреса.
> Ошибки внутри намеренно не пробрасываются: протухший токен не должен отменять регистрацию.
> ⚠️ **Токен пришлось добавить в `registerSchema`** — `z.object` по умолчанию отбрасывает лишние ключи,
> и `invite` молча исчезал из `req.body` после `validate`.
> **Петля «ученик → учитель».** `POST /student-teachers/:id/invite`: email спрашивается в момент отправки,
> в карточке не хранится (не нужен тем, кто завёл «самостоятельные занятия»). Уже зарегистрированный
> преподаватель (`role === 'teacher'`) связывается сразу, без письма. Запись в карточку — **после** успешной
> отправки, иначе «приглашение отправлено» висело бы там, где письмо не ушло.
> `GET /dashboard` отдаёт `invitedBy: { name, subject }` — только пока у преподавателя нет ни одного ученика.
> **Счета.** `Invoice` — снимок расчёта: позиции (JSONB) и валюта копируются при выпуске. Нумерация сквозная
> у каждого преподавателя: `MAX(number)+1` + уникальный индекс `(teacherId, number)`; гонка ловится ошибкой
> индекса и повторяется до 5 раз — дешевле блокировки таблицы и не мешает другим преподавателям.
> Позиции собирает **отдельный** `buildPositions` (не `fetchChargesAndPayments` — тот даёт итог без разбивки
> и без периода); общий у них только принцип «деньги за `present: true`». `PaymentRecord.invoiceId` — `SET NULL`.
> ⚠️ **Прод-миграции:** `20260812000001-user-currency`, `20260813000001-calendar-token`,
> `20260813000002-invites-by-email`, `20260813000003-invoices`.
>
> **📦 Актуально 2026-08-09 — закрыт технический долг ревью:**
> **CSRF наконец сделан** (`middleware/csrf.js`) — double-submit token. Причина, почему он был нужен: access-токен лежит ещё и в httpOnly-cookie с `sameSite:'none'` (домены фронта и API разные), а `middleware/auth` отдаёт cookie приоритет над Bearer — значит браузер приложит cookie к запросу с чужого сайта. Токен выдаётся при `login`/`register`/`refresh`/`me`: кладётся в httpOnly-cookie `csrf_token` **и** дублируется в теле ответа (читаемая cookie не годится — JS фронта не видит cookie чужого домена). Фронт шлёт значение заголовком `X-CSRF-Token` на все не-GET. Проверка включается только если пришла access-cookie (Bearer-клиенты не форжатся) и только если cookie с токеном есть — сессии, открытые до деплоя, не рвутся, токен они получат на первом `/auth/me`. Исключения: login/register/refresh/logout/forgot/reset, `/support/ticket`, вебхук Paddle.
> **Индексы на горячих FK** — миграция `20260809000001-hot-fk-indexes`: `Groups.teacherId`, `GroupStudents.groupId/studentId`, `Students.teacherId/userId`, `PaymentRecords.(teacherId,status)/studentId`, `IndividualCourses/IndividualLessons.teacherId/studentId`, `Attendances.studentId/status`, `Homeworks.lessonId/individualLessonId`, `HomeworkSubmissions.studentId`, `Invitations.(inviteeUserId,status)/(teacherId,status)`, `Quizzes.teacherId`. Postgres не создаёт индекс на REFERENCES автоматически — до этого почти каждый «мои X» шёл Seq Scan. То, что уже покрыто префиксом существующего уникального индекса, не дублируется.
> **`autoConfirmExpired()` вынесен из hot-path** — был UPDATE по всей таблице посещаемости на **каждом** `GET /attendance` и `/attendance/pending`. Теперь `services/attendanceAutoConfirm.js` + крон ежечасно (`7 * * * *`) и один прогон на старте (инстанс может проспать час).
> **Управление подпиской:** `services/paddle.js` + `GET /billing/status`, `POST /billing/cancel` (в конце оплаченного периода — `effective_from: next_billing_period`), `POST /billing/resume`. Нужен новый env **`PADDLE_API_KEY`** и `PADDLE_ENV` (sandbox|production — определяет домен API). Без ключа `status` отдаёт локальные поля и `manageable:false`, фронт кнопки не рисует. У Paddle-`fetch` есть таймаут 10 с.
> **Уведомления, фаза 6:** `GET /notifications` (колокольчик) отдаёт непрочитанные + прочитанные за последний час (сразу убирать нельзя — запись исчезала бы под курсором); полная лента переехала в `GET /notifications/history?page=&limit=`.
> **Тест-база:** CI и раньше поднимал свой Postgres (services в `ci.yml`) — падал только локальный прогон, потому что `TEST_DATABASE_URL` в `.env` смотрел на мёртвый Railway. Добавлены `docker-compose.test.yml` и `npm run test:db:up` / `test:db:down` (порт 5433), `.env.example` обновлён, а `tests/db.js` теперь объясняет, что база не поднята, вместо «password authentication failed».
>
> **📦 Актуально 2026-08-01 — полное ревью проекта, закрыты 2 находки:**
> **IDOR в реквизитах учителя** — `GET /payments/teacher-info/:teacherId` был защищён только `auth`: любой залогиненный по UUID вытягивал чужие `paymentDetails` (IBAN/BLIK/PayPal/телефон). Теперь доступ только у самого учителя и у его учеников (`Student.findOne({ userId, teacherId })`). `payment.controller.js:getTeacherPaymentInfo`.
> **SSRF-поверхность в проверке источников** — `utils/verifySources.js:verifyLink` ходил GET-запросом по любому URL, который вернул ИИ (а на промпт влияет текст ученика). Добавлен предикат `isInternalHost` — `localhost`/`.local`/`.internal`, `127.*`, `10.*`, `172.16–31.*`, `192.168.*`, `169.254.*` (метаданные облака), `::1`/`fc`/`fd`/`fe80` отсекаются до запроса.
> **Проверено и подтверждено как ранее известное (не чинилось):** индексов на горячих FK нет; `attendance.getAll/getPending` по-прежнему гоняют `autoConfirmExpired()` на каждый GET; `notify.notifyMany` шлёт N инсертов. Новые модули (StudentTeacher/StudentLessonLog, треки, vocab, notes, materials, notifications, admin, Paddle-вебхук) прошли ревью **без находок** — ownership-скоупы, Zod-схемы и модели↔миграции сходятся.
> **🔴 Тесты:** `TEST_DATABASE_URL` всё ещё указывает на мёртвую базу — 6 БД-файлов падают на подключении, зелёные только 12 unit-тестов.

> **📦 Актуально 2026-07-28 — ревью безопасности + 3 платных тарифа:** Тарифов теперь **4** (`free` / **`basic` $1.99** / `pro` $3.99 / `school` $7.99) — `config/planLimits.js`, `services/paddle.js` (+`PADDLE_PRICE_BASIC`). Настройка Paddle — **`PADDLE-SETUP.md`** в корне.
> **Закрыто 7 дыр:** IDOR в `individualLesson.getOne` (учитель без owner-проверки); `POST /payments/student-pay` (нет Zod-схемы / `isStudent` / `isAllowedUploadUrl` на скриншоте); **клиентский `score` тестов** → серверный пересчёт `utils/quizScore.js` в `homework.submitQuizAttempt` (вопросы из БД — полноценный фикс) и `topic.attempt` (вопросы от клиента — фикс частичный, полный требует персиста сгенерированных тестов); отзыв refresh-токенов при смене/сбросе пароля (`User.passwordChangedAt` vs `iat` в `refresh`); per-minute AI rate-limit в `app.js` (не-GET на `/ai`,`/topics`,`/vocab`,`/study`); обход лимита учеников заглушками в `individualCourse.create`/`individualLesson.create`; Paddle out-of-order (`User.subscriptionEventAt` vs `occurred_at`) + PII из логов.
> **⚠️ Новые прод-миграции:** `20260728000001-add-basic-plan` (ENUM `plan` += `basic`, down — no-op), `20260728000002-security-fields` (`passwordChangedAt`, `subscriptionEventAt`).
> **Тесты:** `tests/db.js` — подключение к БД вынесено из глобального `setup.js` и подтягивается только через `helpers.js` → unit-тесты идут без Postgres. Новые: `quiz-score.test.js`, `paddle-signature.test.js` (12 unit, зелёные), `access-control.test.js`, `plan-limits.test.js` (требуют БД). **🔴 `TEST_DATABASE_URL` смотрит на мёртвый Railway — 6 БД-файлов не запускаются, нужен новый тест-Postgres (`polish_test`).**
> **Не сделано осознанно:** CSRF-защита (нужен токен во всех мутациях фронта); индексы на горячих FK; `autoConfirmExpired()` из hot-path в крон; таймаут на AI-`fetch`; `bulkCreate` в `notify.notifyMany`.
>
> **📦 Актуально 2026-07-14:** Все 9 модулей + экосистема ученика (support/vocab/lesson-logs/notes/notifications/topics) готовы. **Локализация (i18n) — на фронте** (ru/en/pl/uk, фазы 0–3); бэк-часть — только будущее (`User.locale` + локализация писем, опц. фаза 6). **Инфра:** БД → **Neon** (Railway trial истёк; хостинг бэка решается), SSL авто по адресу БД (`neon.tech`/`railway`/`supabase`). Фикс миграции `Homework` (была `Homeworks`) — чистый `db:migrate` с нуля теперь консистентен. **Учебные треки — Фаза 1 (MVP) ✅ 2026-07-14:** `Topic` +`goal`+`roadmap` (JSONB-шаги), `Quiz` +`stepId`; `generateRoadmap` (AI, фолбэк 1 шаг); `GET /topics/:id` + `next`/`attempt` по шагу (EMA по подтеме); `GET /quizzes` исключает topic-практики. Спец `LEARNING-TRACKS.md`. Фазы 2–4 ждут команды.
> **⚠️ Прод-миграции прогнать на Neon:** `20260710000001..0005`, `20260711000001`, `20260712000001`, `20260712000002`, `20260714000001` (topics-roadmap), `20260714000002` (track-cards), `20260715000001` (track-sources), `20260716000001` (paddle-fields на User), `20260718000001` (ai-usage на User), `20260719000001` (topic-shared-with-teacher), `20260719000002` (vocab-languages: VocabItem.language/nativeLanguage).
> **Лимиты тарифов по ролям (2026-07-18):** `config/planLimits.js` (teacher: groups/students/courses/aiPerDay; student: tracks/vocab/notes/aiPerDay). Enforce: teacher — group/student/course create (403 `PLAN_LIMIT`); student — треки/словарь/заметки (403) + **дневной ИИ-лимит** (`utils/aiLimit.enforceAi` → 429 `AI_LIMIT`) на всех AI-эндпоинтах (topic create/next/grade-open/sources, cards generate/from-text, /ai/quiz). Счётчик `User.aiUsageDate/aiUsageCount` (сброс по дате). `GET /study/ai-usage` — остаток. **Подписки у ученика тоже** (те же free/pro/school, но свои лимиты).
> **Подписки Paddle (2026-07-16, sandbox):** `User` +paddleCustomerId/paddleSubscriptionId/subscriptionStatus; `services/paddle.js` (проверка подписи вебхука + map price→plan); `billing.controller` webhook (`POST /billing/webhook`, raw-body до json); фронт — Paddle.js overlay на `/plans`. Полный цикл проверен в sandbox через ngrok (оплата → вебхук → plan=pro). Прод: сменить URL вебхука на домен + Production-ключи + верификация Paddle-аккаунта. Осталось: enforce лимитов Free, отмена/портал подписки, School-цена.
> **Учебные треки Фаза 2 (заход 1, 2026-07-14):** флеш-карточки шага + SR-повторение — модель `TrackCard`, `generateFlashcards` (AI), эндпоинты `/topics/:id/cards*`, SR-формула вынесена в `utils/sr.js` (общая со словарём).
> **Учебные треки Фаза 2 (заход 2, 2026-07-15):** ежедневная сессия — `study.controller` + `/study/session` (агрегат due-карточек всех треков + словаря) + `/study/review` (единый SR-диспетчер card/vocab). Роут `/study` смонтирован.
> **Учебные треки Фаза 2 (заход 3, 2026-07-15):** открытый ответ с ИИ-оценкой — `aiQuiz.gradeOpenAnswers`, `next` принимает `type` (single/open), `POST /topics/:id/grade-open` (оценка+сохранение попытки `type=open`+EMA). EMA-логика вынесена в общий `applyStepResult` (used by attempt+gradeOpen).
> **Учебные треки Фаза 2 ЗАВЕРШЕНА (заход 4, 2026-07-15):** слабые места (`GET /study/weak-spots`), проверенные источники (`POST /topics/:id/sources` — `aiQuiz.suggestSources` + `utils/verifySources` Google Books/HEAD), импорт из текста (`POST /topics/:id/cards/from-text` — `generateFlashcardsFromText`; PDF опц.), напоминания (`reminderService.remindDueReviews` в кроне → `review_due` уведомление), карта знаний (frontend). Все проверены e2e.
> **Учебные треки Фаза 3 — двусторонность (2026-07-19):** ученик делится треком (`Topic.sharedWithTeacher`, миграция `20260719000001`; `PATCH /topics/:id/share`), учитель видит его слабые места из расшаренных треков (`GET /students/:id/track-insights`) и генерит адресный тест по выбранным подтемам (`POST /students/:id/targeted-quiz` → `aiQuiz.generateQuiz` → `Quiz` в библиотеку, назначается как ДЗ обычным флоу; дневной ИИ-лимит teacher). Охват MVP — по одному ученику.
> **Словарь — языки + массовое/AI добавление (2026-07-19):** `VocabItem` +`language`+`nativeLanguage` (ISO-коды, миграция `20260719000002`). `POST /vocab/bulk` (массовая вставка `{items,language?,nativeLanguage?}`, пакетный `bulkCreate` с учётом лимита тарифа), `POST /vocab/generate` (`aiQuiz.generateVocab` — набор `{word,translation,example}` по теме/уровню, +дневной ИИ-лимит, +ретрай на битый JSON), `GET /vocab?language=` (фильтр + `meta.languages`). Фронт: `LanguageSelect` (поиск по ISO-списку `constants/isoLanguages.js`), 3 режима добавления (Одно/Списком/AI), фильтр по языку. e2e (bulk/filter/generate) зелёный.

---

## Инфраструктура ✅

| Задача | Статус |
|--------|--------|
| Express 5 + Sequelize 6 + PostgreSQL | ✅ |
| JWT auth + bcrypt | ✅ |
| CORS по `CLIENT_URL`, rate limit `/auth/login` | ✅ |
| `sync({ alter: true })` только в development | ✅ |
| sequelize-cli + начальная миграция | ✅ 2026-05-20 |
| `npm run db:migrate` / `db:migrate:undo` | ✅ 2026-05-20 |
| Пагинация `?page=&limit=` на всех `getAll` | ✅ 2026-05-20 |
| 401 → CustomEvent → AuthContext (фронт) | ✅ 2026-05-20 |
| **`helmet`** (CSP/HSTS/X-Frame-Options) | ✅ 2026-05-21 |
| **JSON body limit 256kb** | ✅ 2026-05-21 |
| **Rate-limit на `/auth/register*`** (5/15мин) | ✅ 2026-05-21 |
| **Env validation при старте** (`JWT_SECRET`, `DB_URL`) | ✅ 2026-05-21 |

---

## Модули

| Модуль | Статус | Нерешённые проблемы |
|--------|--------|---------------------|
| Auth | ✅ | — |
| Users | ✅ | — |
| Groups | ✅ | Запутанная WHERE логика в `lesson.getAll` (работает) |
| Lessons | ✅ | — |
| Individual Courses | ✅ | — |
| Individual Lessons | ✅ | — |
| Homework | ✅ | Multi-tenancy дыры закрыты 2026-05-31 (#1-#3). Zod-валидация подключена (референс-модуль) |
| Attendance | ✅ | Dual confirmation: `pending_student → confirmed/disputed`. Авто-confirm через 3 дня. Migration `20260609000001` нужна на сервере (`npm run db:migrate`). Полное описание → [ATTENDANCE-CONFIRMATION.md](ATTENDANCE-CONFIRMATION.md) |
| Payments | ✅ | **Переписан на live-долг (2026-06-22):** помесячная `Payment` удалена; долг = посещения (`charged`) − `PaymentRecord` (`paid`). Эндпоинты: `GET /payments/debt` (студент), `GET /payments/debts` (учитель), `POST /payments/record`. N+1 в долге по ученикам остаётся (цикл) — оптимизация позже. **2026-07-06:** `PaymentRecord` получил `method` (cash/card/transfer/online) + `source` (manual/online), миграция `20260707000001`; `record` принимает `method` (source='manual'); новый `GET /payments/history` (фильтры studentId/method/from/to + сводка byMethod) |
| Invitations | ✅ (бэк) | C3 механика B (2026-06-28): приглашение учитель→ученик в группу. `GET /users/search`, `POST /groups/:id/invitations`, `GET /invitations`, `PATCH /invitations/:id`. Гейт `TeacherStudent` параллельно. Фронт Ф5–Ф6 в работе |
| Support | ✅ 2026-07-10 | Обращения в поддержку. Модель `SupportTicket` + миграция `20260710000001`. `POST /support/ticket` (публичный, `optionalAuth`, rate-limit 3/час), `GET /admin/support` (+counts), `PATCH /admin/support/:id` (ответ → `sendSupportReplyEmail` best-effort + статус). Zod `support.schema`. Новый middleware `optionalAuth` (мягкая авторизация публичных форм). |
| Payments (доп.) | ✅ 2026-07-10 | `GET /payments/my-history` — история оплат ученика (по всем учителям), scope через `getStudentIdsForUser`, include teacher. Показывает КОМУ платил (в отличие от учительской `/history`). |

---

## Задачи

### 🔴 СРОЧНО — Sprint 0 SECURITY FIX (найдено 2026-05-27)

Блокер для публичного запуска. До этих фиксов нельзя пускать второго учителя в платформу.

- [x] **#1 `homework.getAll`** — ✅ 2026-05-31 `collectAccessibleLessonIds(user)`, обе роли фильтруются по своим урокам
- [x] **#2 `homework.submit`** — ✅ 2026-05-31 `studentCanAccessHw()` перед созданием сдачи → 403
- [x] **#3 `homework.getOne`** — ✅ 2026-05-31 owner (учитель) / membership (студент)
- [x] **#4 `payment.getAll`** — ✅ 2026-05-31 `getTeacherStudentIds()` → `studentId IN (свои)`
- [x] **#5** Убрать gender-heuristic в `dashboard.controller` — ✅ 2026-05-31 (заменён `endsWith('а')` на нейтральное `сдал(а)`/`оплатил(а)`, TASK-1)
- [x] **#6** Валидация `deadline >= now` в `homework.create` — ✅ 2026-05-31 (`isNaN(getTime())` ловит битую дату + `deadlineDate < new Date()` ловит прошлое)
- [x] **#7** Валидация `month` (не future) в `payment.calculate` — ✅ 2026-06-02 (TASK-2, сравнение строк `YYYY-MM`)
- [x] **#8** N+1 в `payment.calculate` — ✅ TASK-7 групповая часть (2026-06-08). Индивидуальная — B2 в бэклоге

### ✅ Ревью-3 (2026-06-09) — BUG-1..BUG-8 все закрыты

- [x] **BUG-1** `endDate` timezone fix — `Date.UTC(year, mon, 0)` вместо `new Date(year, mon, 0)` в `payment.controller`, `dashboard.controller` (×2), `attendance.controller`
- [x] **BUG-3** `gradeSubmission` — grade reset: `grade: null` → `status: 'pending'`; схема расширена `z.union([z.number(), z.null()])`
- [x] **BUG-4** Rate-limit на `/auth/verify-email` + `/auth/resend-verification` (10/15мин) добавлен в `app.js`
- [x] **BUG-5** Timing-safe login — dummy bcrypt.compare при отсутствии юзера → защита от timing-attack email enumeration
- [x] **BUG-6** `lesson.getOne` — добавлена ownership-проверка для teacher-роли (раньше только студент проверялся)
- [x] **BUG-7** `gradeSubmission` — проверка `sub.homeworkId === hw.id` (нельзя грейдить сдачу с другого ДЗ)
- [x] **BUG-8** `updatePaymentSchema` — `paid` теперь обязательный, не `.optional()` (был silent no-op)

### ✅ Выполнено
- [x] `homework.create/update/delete` — ownership check
- [x] `homework.getSubmissions/gradeSubmission` — ownership check + include User
- [x] `attendance.create/update` — ownership check
- [x] `group.addStudent/removeStudent/getOne/generateLessons` — ownership check
- [x] `individualCourse.getOne/generateLessons` — ownership check
- [x] `auth.registerTeacher` — `password.length < 6`
- [x] **Транзакция в `group.remove`** — каскадное удаление всех связанных таблиц теперь atomic (2026-05-21)
- [x] **Транзакция в `payment.calculate`** — upsert каждой Payment-записи в одной транзакции (2026-05-21)
- [x] **`payment.update` ownership** — теперь работает для студентов «только индивидуальные курсы» (fallback через `IndividualCourse`) (2026-05-21)
- [x] **`attendance.create`** — delete-then-insert в транзакции, fix конфликта `ON CONFLICT (id)` vs unique `(lessonId, studentId)` (2026-05-21)
- [x] **`attendance.getAll`** — Lesson include с `topic` + `Group.name`, добавлен `IndividualLesson` include с `student` (2026-05-21)
- [x] **`individualLesson.getAll`** — поддержка фильтра `?individualCourseId=` (2026-05-21)

### 🟡 Важно (следующий блок)

#### Профиль и аналитика
- [x] **Sprint A (2026-05-25):** Миграция `add-user-profile-fields`: новые поля User — `username VARCHAR UNIQUE`, `avatar`, `coverImage`, `bio TEXT`, `socialTelegram`, `socialWhatsApp`, `socialLinkedIn`, `languages JSONB`. Безопасная 3-шаговая миграция с backfill username для существующих пользователей
- [x] **Sprint A:** Utility `utils/username.js` — `generateUsername(name)` с транслитом кириллицы и проверкой уникальности
- [x] **Sprint A:** Авто-генерация `username` в `register` и `registerTeacher` (через `createUserWithVerification`)
- [x] **Sprint A:** `PUT /users/me/profile` — обновление своего профиля (валидация username/bio/languages, проверка уникальности)
- [x] **Sprint A:** `GET /users/@:username/profile` — публичный профиль (все авторизованные)
- [x] **Sprint A:** `userResponse` и `/auth/me` отдают `username` + `avatar`
- [x] **Sprint B (2026-05-25):** `GET /analytics/teacher/:userId` — публичный (любой авторизованный); `?period=day|week|month`; revenue 2-line (paid+charged), students/month, avgAttendance, totals
- [x] **Sprint B:** `GET /analytics/student/:id` — приватный (сам + его учитель); attendance/month, homeworkStats (только ДЗ с прошедшим дедлайном), grades timeline (10 последних), totals
- [x] **Sprint B:** Helper `utils/analyticsAccess.js` → `canViewStudentAnalytics` — проверка связи через Group↔User belongsToMany + IndividualCourse

#### Admin ✅ 2026-07-09
- [x] Миграция `20260709000002`: ALTER TYPE enum_Users_role ADD VALUE 'admin' + Users.active BOOLEAN
- [x] User.js: `role: ENUM('teacher','student','admin')` + `active: BOOLEAN DEFAULT true`
- [x] `isAdmin` в `role.js`; `isTeacher` теперь пропускает admins
- [x] `auth.js` async — проверяет `active` в БД на каждый запрос (деактивация немедленная)
- [x] `admin.controller.js`: `getStats`, `getTeachers`, `getUsers`, `deactivateUser`, `activateUser`, `setUserPlan`, `setUserRole` (смена роли включая admin; защита от само-понижения)
- [x] `admin.routes.js` → `/api/v1/admin` (все за `auth+isAdmin`)
- [x] `ADMIN_EMAIL` bootstrap в `index.js`: при старте повышает пользователя с этим email до admin (try/catch — не роняет сервер если миграция не применена)

### 🟢 Архитектура: слой валидации Zod
- [x] **`src/middleware/validate.js`** — ✅ 2026-05-31, `validate(schema, source)` → safeParse → 400 или `req[source]=data`
- [x] **`src/schemas/homework.schema.js`** — ✅ 2026-05-31, схемы create/update/submit/grade, подключены в `homework.routes.js`, контроллер очищен от ручных `if`
- [x] **`payment`** — ✅ TASK-3 (2026-06-04): `calculatePaymentSchema` (month + refine), `updatePaymentSchema`, `paginationQuery`. Порядок middleware `auth, isTeacher, validate`. **Урок Express 5:** `req.query` — getter, `validate` для query пишет в `req.validatedQuery`
- [x] **`group` + `lesson`** — ✅ TASK-4 (2026-06-04): `group.schema.js` (create/update/addStudent + scheduleSlot), `lesson.schema.js` (create/update). Подключены, контроллеры очищены
- [x] **`auth`** — ✅ TASK-5 (2026-06-12): `auth.schema.js` (register/login/changePassword). Email нормализуется схемой (`trim→toLowerCase→.pipe(z.email())` — pipe, чтобы формат проверялся ПОСЛЕ нормализации). Сетевые проверки (`validateEmail` MX/disposable) и уникальность (`User.findOne`) остались в контроллере
- [x] **user, attendance, individualCourse, individualLesson** — ✅ 2026-07-09 (T-1): схемы + роуты + очистка контроллеров. Все модули покрыты Zod.

### ⚪ Низкий приоритет
- [x] N+1 в `payment.calculate` (групповая часть) — ✅ TASK-7 (2026-06-08), один findAll с include вместо циклов
- [x] **N+1 в `getTeacherDebtTotal`** — ✅ 2026-07-09, три пакетных запроса вместо N×3 (Sprint 1)
- [x] **Дублирование debt-расчёта** — ✅ 2026-07-09, `fetchChargesAndPayments` хелпер; getTeacherDebtTotal + getDebtsForTeacher используют его
- [x] **Rate limits на мутирующие эндпоинты** — ✅ 2026-07-09: `writeLimiter` (10/мин) на `POST /payments/record` + `POST /attendance/confirm`
- [ ] N+1 в `payment.calculate` (индивидуальная часть) — цикл `Attendance.findOne` на каждый урок ещё остаётся
- [ ] Очистить `buildDateWhere` в `lesson.controller.js`
- [ ] `GET /payments/debt/:studentId`
- [x] Refresh token — ✅ 2026-07-01 (access 1h httpOnly + refresh cookie 30д, скользящее окно, `/auth/refresh` + `/auth/logout`)
- [ ] Экспорт PDF/Excel
- [ ] Email-напоминания (Resend): за 24ч до урока и дедлайна ДЗ (node-cron)

---

## История изменений

| Дата | Что сделано |
|------|------------|
| 2026-07-12 | **Самостоятельные темы ученика + адаптивные AI-тесты.** Модель `Topic` (userId, title, subject?, masteryPercent, attempts, lastPracticedAt) + `Quiz.topicId` (история практик) + миграция `20260712000002`. Контроллер: `list/create/remove`, `POST /:id/next` (сложность по обладанию easy<40<medium<70<hard; анти-повтор — тексты вопросов последних 3 практик в промпт `avoid`), `POST /:id/attempt` (сохраняет Quiz-попытку + **EMA-обладание**: attemptScore=доля_правильных×вес_сложности×100, вес easy .6/med .8/hard 1.0, α=.35; первая попытка задаёт базу; 100% только на стабильных сложных). `aiQuiz.buildPrompt` принимает `avoid`. Роуты за `isStudent`, `/api/v1/topics`. e2e: easy→60%, авто-medium→EMA 67%, анти-повтор работает. |
| 2026-07-12 | **Способы оплаты расширены.** ENUM `PaymentRecord.method` +`blik/paypal/revolut/other` (миграция `20260712000001` `ALTER TYPE ADD VALUE`; `online` — легаси). `studentRecordPayment` сохраняет реальный способ (без свалки в online). Ученик видит только каналы из `paymentDetails` учителя (iban→transfer/blik/paypal/revolut/customLabel→other); ручной ввод учителя = базовые + его доп.каналы; разбивка = base + доп + фактические. BLIK — отдельный способ (польская специфика). Легаси `online`-записи демо перенесены в blik. e2e: BLIK сохраняется и в сводке. |
| 2026-07-11 | **Модерация оплат ученика.** `PaymentRecord` +`status(pending/approved/rejected)` +`rejectionReason` +`reviewedAt` (миграция `20260711000001`, дефолт approved). Ученик `student-pay` → `pending` (в долг НЕ идёт), уведомление учителю. Учитель: `GET /payments/pending` (со скрином), `PATCH /:id/approve`, `PATCH /:id/reject {reason?}` — уведомления ученику. Ученик `DELETE /:id` отменяет свою pending-заявку. **Фильтр `status='approved'` во ВСЕ агрегации оплаченного** (getDebt/fetchChargesAndPayments/getStudentDebtTotal + analytics revenue SQL + admin.getStats). История принимает `?status=`, отдаёт скрин/причину/статус. Фикс латентного бага: `method` от ученика (`blik/paypal/revolut`) приводится к ENUM `online`. e2e 9/9 на Neon (submit→pending→approve→долг↓; reject+причина; cancel). |
| 2026-07-10 | **Фаза 8 — in-app уведомления.** Модель `Notification` (userId, type, title, body?, link?, readAt?) + миграция `20260710000005` (+индекс userId,readAt). Хелпер `utils/notify.js` (`createNotification`/`notifyMany`, best-effort). Контроллер: `list` (?unread + meta.unreadCount), `markRead`, `markAllRead`. Интеграция в события: `homework.create`→студентам группы (`resolveHwRecipients`), `gradeSubmission`→ученику, `attendance.create`→студентам с pending, `invitation.create`→приглашённому, `payment.recordPayment`→ученику. Все fire-and-forget. `/api/v1/notifications`. Email-канал отложен (нужен домен). |
| 2026-07-10 | **Фаза 7 — материалы урока.** `GET /materials` (обе роли, role-switch): teacher — уроки своих групп + инд.уроки с непустыми `materials`; student — уроки его групп (через GroupStudent) + его инд.уроки. Include Group.name, сортировка по дате DESC. `materials` JSONB `[{type,url?,content?,title?}]` уже был на Lesson/IndividualLesson. `/api/v1/materials`. |
| 2026-07-10 | **Фаза 6 — прогресс-центр ученика.** `GET /students/me/progress` (isStudent) — streak (дней активности подряд), activityByDay (heatmap, 180 дней, из посещений/ДЗ/словаря/внешних занятий через UNION ALL SQL), vocab-counts, external (занятий/часов). Переиспользует `getStudentIdsForUser`. |
| 2026-07-10 | **Фаза 5 — заметки ученика.** Модель `StudentNote` (userId, lessonId?, individualLessonId?, title?, text) + миграция `20260710000004` + Zod. CRUD `GET/POST/PUT/DELETE /notes` (student-scoped, фильтр lessonId/individualLessonId). Личный блокнот-конспект. `/api/v1/notes`. |
| 2026-07-10 | **Фаза 4 — трекер внешних занятий.** Модель `StudentLessonLog` (userId, teacherLabel строка-не-FK, subject, date, time?, durationMin?, topic?, notes?, pricePerLesson, isPaid+paidAt, type(external/self_study)) + миграция `20260710000003` (+индекс userId,date). Контроллер: `list` (фильтр type/subject/from/to), `stats` (занятий/часов/долг/оплачено + разбивки bySubject/byTeacher), `create` (isPaid→paidAt), `update`, `markPaid`, `remove`. Изолирован от Lesson/Teacher — учёт занятий вне платформы. Роуты за `isStudent`. `/api/v1/my-lessons`. |
| 2026-07-10 | **Фаза 3 — личный словарь (SR).** Модель `VocabItem` (userId, word, translation, example?, status(new/learning/known), correctStreak, nextReviewAt) + миграция `20260710000002` (+индекс userId,nextReviewAt) + Zod `vocab.schema`. Контроллер `vocab.controller`: `list` (фильтр status + counts), `due` (nextReviewAt<=now, кроме known), `create` (nextReviewAt=now), `update`, `review` (SR: correct→nextReviewAt=now+2^streak дней, streak++, ≥5→known; wrong→+1ч, streak=0, learning), `remove`. Всё student-scoped, роуты за `isStudent`. `/api/v1/vocab`. |
| 2026-07-10 | **Фаза 2 — Support (заявки/проблемы).** Модель `SupportTicket` (userId nullable, name/email/subject/category/message/status/adminReply/repliedAt) + миграция `20260710000001` + Zod `support.schema`. Публичный `POST /support/ticket` (middleware `optionalAuth` — привязывает userId если залогинен, но не требует входа; rate-limit `supportLimiter` 3/час). Admin: `GET /admin/support` (фильтр status/category + meta.counts по статусам), `PATCH /admin/support/:id` (ответ → `sendSupportReplyEmail` best-effort с `.catch`, статус; adminReply без status → resolved). `email.js`: добавлен `sendSupportReplyEmail`. Смонтирован `/api/v1/support`. |
| 2026-07-10 | **Фаза 1 — история оплат ученика.** `GET /payments/my-history` (student) — по образцу учительской `/history`, но scope через `getStudentIdsForUser(req.user.id)`, include `User as:'teacher'`. Ответ `{ data:[{id,amount,method,source,paidAt,teacher}], summary:{total,byMethod} }`. Показывает КОМУ платил ученик. |
| 2026-07-10 | **Фронт: code splitting + Sentry lazy.** (1) Все 18 страниц приложения (кроме Landing/Auth/Dashboard) переведены на `React.lazy()` → FullCalendar (69KB gzip), AttendancePage, HomeworkPage и др. не грузятся при старте. Suspense в AppLayout вокруг Outlet. (2) `utils/sentry.js` — динамический импорт `@sentry/react` только при наличии `VITE_SENTRY_DSN`; `main.jsx` + `ErrorBoundary.jsx` переведены. `@sentry/react` (~50KB) вне main bundle без DSN. `vite build` ✅. |
| 2026-07-09 | **Sprint 1 — 5 bug-fixes (ревью 2026-07-08).** (1) **N+1 `getTeacherDebtTotal`** — цикл `for...of` с 3 SQL на ученика заменён тремя пакетными запросами `Attendance.findAll IN [studentIds]` + `PaymentRecord.findAll IN [studentIds]`, суммирование в JS (аналогично `getDebtsForTeacher`). (2) **`ungradedList` dashboard** — добавлен `subQuery: false` в `HomeworkSubmission.findAll` с `limit:5` + `include` (Sequelize без флага оборачивает LIMIT в подзапрос, что ломает JOIN). Остальные 3 фикса — на фронте. |
| 2026-07-08 | **Прод-фиксы деплоя (инцидент при мёрдже в main).** (1) **`trust proxy`:** `app.set('trust proxy', 1)` в проде — Railway за прокси (X-Forwarded-For) ронял `express-rate-limit` (`ERR_ERL_UNEXPECTED_X_FORWARDED_FOR`) → ломался логин/регистрация. (2) **CORS устойчивее:** `CLIENT_URL` — список origin через запятую + нормализация хвостового `/`; чужой origin (боты) → `cb(null,false)` вместо `throw` (не спамит Sentry). Причина «блока» была не в коде, а в `CLIENT_URL` ≠ адрес фронта (git-preview Vercel ≠ прод-URL). |
| 2026-07-05 | **Готовность к запуску — блокеры (dev-ветка).** (1) **Автотесты:** Vitest+supertest, отдельная тест-БД `polish_test` (Railway), `config/database.js` под `NODE_ENV=test`→`TEST_DATABASE_URL`, guard в `tests/setup.js` (только `*polish_test*`, `sync({force})`); 16 тестов: изоляция арендаторов (attendance/payments/user.update), расчёт долга, сброс пароля, ростер. (2) **CI:** `.github/workflows/ci.yml` — Postgres-сервис + `npm test`. (3) **Sentry:** `instrument.js` (init только при `SENTRY_DSN`, PII-скраб, перехват `console.error`→captureException), подключён первой строкой в `index.js`. (4) **Восстановление пароля:** поля User `passwordResetToken/ExpiresAt` + идемпотентная миграция `20260705000001` (применена), `sendPasswordResetEmail`, `POST /auth/forgot-password` (всегда 200) + `/reset-password` (TTL 1ч), Zod + rate-limit. (5) **Секреты:** `.env.example`; JWT-секреты сменены (утекли в public history — Cloudinary/Resend/DB ротировать вручную). (6) **Демо:** `seed-demo.js --clean` (удаление демо перед запуском). (7) **`getMyStudents` → модель `Student`** (реальные + заглушки, `id`=Student.id, `isPlaceholder`); `addStudent` и `individualLesson.create` принимают Student.id из ростера (заглушки видны в «Мои ученики» и пикере инд.урока). |
| 2026-07-03 | **Security-фиксы (ревью проекта).** **IDOR посещаемости:** `attendance.getAll` для учителя скоуплен по своим ученикам (`getTeacherStudentIds`), чужой `studentId` → пусто (было: без параметров возвращал ВСЕ записи всех учителей). **`user.update`** — только свой аккаунт (было: учитель мог переименовать любого). **N+1 в оплатах:** `getDebtsForTeacher` — пакетные запросы вместо цикла по ученикам (`attributes:['id']` на Lesson для вложенного Group). **Access-токен** дефолт `1h` (пустой `JWT_EXPIRES_IN` давал бессрочный). **env-валидация:** в prod обязательны `JWT_REFRESH_SECRET`+`CLIENT_URL`. **apiLimiter** 300→1000 (prod), `skip` в dev. **Инд.урок:** создание разового по `individualCourseId` (ученик из курса). |
| 2026-07-02 | **Rate-limit в dev выключен** (`skip: NODE_ENV!=='production'` на всех лимитерах) — 300/15мин выбивался hot-reload'ом и блокировал даже `/auth/login`. Инцидент «Слишком много запросов» разобран. |
| 2026-05-18 | Подключена БД Railway, заполнены Cloudinary credentials |
| 2026-05-18 | register-teacher, changePassword, IndividualCourse, generate-lessons |
| 2026-05-19 | Исправлены 4 критических бага (payment, attendance дубли, homework фильтр, grade) |
| 2026-05-19 | CORS + rate limit + ownership checks на update/delete всех модулей |
| 2026-05-19 | Email normalize + password validation; фильтры по датам; сортировка |
| 2026-05-19 | payment.calculate: индивидуальные уроки; ownership в payment.update |
| 2026-05-20 | sequelize-cli миграции + npm scripts |
| 2026-05-20 | Пагинация findAndCountAll на всех getAll |
| 2026-05-20 | Полное ревью: зафиксированы ownership check issues (см. REVIEW.md) |
| 2026-05-20 | Закрыты все ownership checks: homework, attendance, group, individualCourse |
| 2026-05-21 | `attendance.create` переписан на delete-then-insert в транзакции (fix `ON CONFLICT (id)` баг). `getAll` расширен: Lesson с темой/группой, IndividualLesson с именем студента |
| 2026-05-21 | helmet + JSON limit 256kb + rate-limit на register (5/15мин) + env validation |
| 2026-05-21 | Транзакции в `group.remove` и `payment.calculate`. Fix `payment.update` ownership для «чистых индивидуалов» |
| 2026-05-21 | `individualLesson.getAll`: фильтр `?individualCourseId=` |
| 2026-05-25 | **Sprint A:** профильные поля User (`username` уникальный + `avatar`, `coverImage`, `bio`, `socialTelegram/WhatsApp/LinkedIn`, `languages JSONB`); миграция с безопасным backfill; `utils/username.js` с транслитом кириллицы; авто-генерация username при регистрации; `PUT /users/me/profile` + `GET /users/@:username/profile`; `userResponse` отдаёт username и avatar |
| 2026-05-25 | **Sprint B:** Analytics API — `GET /analytics/teacher/:userId` (revenue 2-line с фильтром period day/week/month, students/month, avgAttendance, totals) + `GET /analytics/student/:id` (attendance/month, hw completion с прошедшим deadline, grades timeline, totals). Raw SQL агрегации, fillBuckets для непрерывности графиков. Helper `canViewStudentAnalytics` через Group belongsToMany + IndividualCourse. |
| 2026-05-31 | Закрыт баг #6/#8 — валидация `deadline`. **Закрыты #1–#4 (multi-tenancy)** в homework + payment. **Внедрён Zod-слой** на homework (`validate` middleware + схемы + очистка контроллера, `zod@4`). Создан TASKS.md — учебные задачи. |
| 2026-05-31 | **TASK-1 (#5):** убран gender-heuristic в `dashboard.controller` — `endsWith('а')` → `сдал(а)`/`оплатил(а)`. |
| 2026-06-02 | **TASK-2 (#7):** `payment.calculate` блокирует будущий месяц (`now < month` → 400). |
| 2026-06-04 | **TASK-3 (готово):** Zod для `payment` — calculate (+refine «не будущее»), update, paginationQuery. Порядок middleware `auth, isTeacher, validate`. Express 5: `req.query` getter → `validate` пишет в `req.validatedQuery`. |
| 2026-06-04 | **TASK-4 (готово):** Zod для `group` (create/update/addStudent + scheduleSlot day0-6/HH:MM) и `lesson` (create/update, uuid+date+time). Контроллеры очищены от ручных `if`. |
| 2026-06-07 | **TASK-6 (готово):** ownership-проверка вынесена в `utils/ownership.js` — чистый предикат `isHwOwner({lessonId,individualLessonId}, teacherId) → boolean`. Дубли убраны из `homework` (5 мест) и `attendance` (create/update). Выбран helper, а не middleware (id то в body, то в params; полиморфизм; сущность нужна дальше). Граница: utils = «да/нет», контроллер = HTTP 403. |
| 2026-06-08 | **TASK-7 (готово, групповая часть):** убран N+1 в `payment.calculate` — вместо вложенных циклов (≈50 запросов) один `Attendance.findAll` с include Lesson→Group (оба `required`, фильтр present/дата/teacherId) + перебор в JS, сумма в `totals`. ORM-путь, не raw-SQL. Изменение семантики: начисляем всем, кто посещал (ушедшие из группы теперь начисляются; нулевые Payment для не-посещавших больше не создаются). Индивидуальная часть N+1 — не тронута. |
| 2026-06-09 | **Ревью-3:** закрыты BUG-1..BUG-8. Timing-safe login (dummy bcrypt), timezone `endDate` fix в 4 файлах (`Date.UTC`), rate-limit на verify-email/resend, `lesson.getOne` ownership для teacher, `gradeSubmission` проверка sub↔hw, grade reset (`null`→`pending`), `updatePaymentSchema` `paid` обязателен. |
| 2026-06-17 | **Backfill `TeacherStudent`** (миграция `20260617000001`): перенёс существующие связи учитель↔студент из `GroupStudents`+`IndividualCourses` (UNION + ON CONFLICT DO NOTHING). Чинит «старые ученики не числятся учениками» после Sprint D. Прогнан на dev (+2 пары). `down` = no-op (backfill необратим). На проде — `db:migrate`. |
| 2026-06-15 | **Sprint D — бэкенд (готово):** 3 модели (`Follow`, `LessonRequest`, `TeacherStudent`) + поля User (`socialInstagram`, `phone`) + 4 миграции. Контроллеры: `lessonRequest` (create/getAll роль-свитч/patch accept-decline через транзакцию + `TeacherStudent`), `follow` (идемпотентно). `user.getPublicProfile` обогащён `viewerContext` + `followersCount`; новый `getMyStudents`. **Гейт** (только принятые ученики) в `group.addStudent` + `individualCourse.create` (заодно чинит утечку `user.getAll`). Zod `lessonRequest.schema`. Email `sendLessonRequestEmail` (best-effort). Роуты: `/lesson-requests`, `/users/:id/follow`, `/users/me/students`. **Протестировано вживую: e2e-смоук 23/23 passed** (профиль/viewerContext, follow, заявка+анти-спам+Zod, гейт до/после accept, accept-транзакция, 403 чужому). |
| 2026-06-12 | **TASK-5 (готово):** Zod для `auth` — `registerSchema` (name min 1, email, password min 6; общая для register и register-teacher), `loginSchema`, `changePasswordSchema` (newPassword min 6). Email: `z.string().trim().toLowerCase().pipe(z.email())` — нормализация ДО проверки формата. Контроллер очищен от ручных `if` и `toLowerCase().trim()`; `validateEmail` (MX/disposable) и проверка уникальности остались (сеть/БД — не для схемы). |
| 2026-06-23 | **Sprint E §2.6.1 — каталог учителей (бэк):** `GET /teachers/catalog` — `teacher.controller`/`teacher.schema`/`teacher.routes`, монтаж `/api/v1/teachers`. Фильтр по языку через JSONB `@> [{code}]` (languages хранится как `[{code,level?}]`), поиск `iLike` по name/username, пагинация, сортировка по числу учеников. Счётчики учеников (`TeacherStudents`) и подписчиков (`Follows`) — коррелированными подзапросами в SELECT (без N+1). Только `auth`, публичные поля без email. |
| 2026-06-22 | **Новая система оплат (точки 1–14):** помесячная `Payment` полностью снесена. Новая модель `PaymentRecord` (studentId, teacherId, amount, paidAt) — каждая оплата отдельная строка. **Долг считается живьём:** `charged` (сумма цен подтверждённых посещений, helper `computeChargedByTeacher`) − `paid` (`PaymentRecord`). Эндпоинты: `GET /payments/debt` (студент → долг по учителям), `GET /payments/debts` (учитель → долг по ученикам), `POST /payments/record` (внести оплату, гейт `TeacherStudent`). Чистые хелперы `getStudentDebtTotal`/`getTeacherDebtTotal` (кламп ≥0 — переплата не уводит в минус) переиспользованы в `dashboard.controller` (KPI долга). `analytics.controller` переведён: `revenueByPeriod.paid` ← `PaymentRecord`, `charged` ← посещения; `studentsByMonth` ← посещения. Лента активности дашборда ← `PaymentRecord` (по `paidAt`). Удалены: модель `Payment`, контроллеры `getAll`/`calculate`/`update` + хелперы, роуты `GET /payments`/`POST /calculate`/`PUT /:id`, схемы `calculate`/`update`/`pagination`, фронт `getPayments`/`calculatePayments`/`updatePayment`. `PaymentsPage` переписан (студент — долг + заглушка «Оплатить»; учитель — долг по ученикам + модалка «Внести оплату»). Миграция `20260622000001-drop-payments` (на проде — `db:migrate`). |
| 2026-06-10 | **Dual attendance confirmation:** миграция `20260609000001-add-attendance-confirmation` (поля `teacherMarked`, `studentMarked`, `status` ENUM + backfill + nullable `present`). Контроллер переписан: `create` → `pending_student`, `getPending` (учитель/студент), `confirmStudent` (студент), `teacherResolve` (accept/reject спор). Авто-подтверждение через 3 дня (raw SQL JOIN). Фронт: 3-таба UI (Журнал/Ожидают(N)/Спорные(N)) + `confirmAttendance`/`resolveAttendanceDispute` в API. |
| 2026-06-24 | **Sprint E §2.6.2 — лента постов, фаза 1 (бэк готов, e2e 15/15):** модели `Post` (`authorId`, `text`, `media` JSONB, `viewsCount`) + `PostLike` (unique `userId,postId`) + миграция `20260624000001-create-posts`. Контроллер `post.controller`: create / remove (гейт `authorId===user.id` → 403) / like+unlike (идемпотентно через unique) / `getFeed` (хронология, **keyset-курсор** base64 `createdAt|id`, лайки/likedByMe двумя запросами без N+1, просмотры — батчевый `Post.increment` одним `UPDATE ... WHERE id IN`, +1 отражается в текущем ответе) / `getByAuthor` (таб профиля). Роуты `/posts` + `/feed` (гейт `auth`, постит любая роль). Zod `post.schema` (text 1..5000, media ≤10 URL). **Решение:** «буст своих учителей» перенесён в фазу 3 (составной keyset не строим — формула ранжирования его всё равно заменит). `media`-колонка заведена сразу (фаза 2) — одна миграция на обе фазы. Фронт — следующим заходом. |
| 2026-06-24 | **Sprint E §2.6.2 — лента, фазы 2+3 (бэк, e2e 12/12):** **Фаза 3 — ранжирование:** `getFeed` переписан — хронология заменена формулой. Окно последних 200 постов скорится в JS: `recency` (time-decay `exp(-ageH/48)`) + `popularity` (лайки/(просмотры+3)) + `langMatch` (пересечение `languages` зрителя↔автора) + `boost` (подписки `Follow` + свои учителя `TeacherStudent`). Веса `W` — настроечные. **Решение по пагинации:** курсор сменил смысл keyset→офсет (base64 числа) — **фронт не тронут** (курсор непрозрачен). Старые keyset-хелперы выброшены (тот самый «выбрасываемый» код фазы 1). **Фаза 2 — медиа:** бэк уже принимал `media[]` (Zod ≤10 URL) с фазы 1; колонка `Post.media` заведена изначально. e2e: регрессия фазы 1 + буст (пост подписки выше своего: A@0/B@1) + офсет-пагинация. |
| 2026-06-24 | **РАЗВОРОТ в teacher-first ([REVISION.md](../../REVISION.md)) — решения по архитектуре (код ещё не тронут):** (1) ученик = единая сущность **`Student`** (Вариант A), `userId` nullable: заглушка (null) / реальный (аккаунт). Все «студенческие» FK (`GroupStudent`/`IndividualCourse`/`Attendance`/`PaymentRecord`/`HomeworkSubmission`.`studentId`) перенаправить со `User` на `Student` + миграция-backfill. (2) Подсчёт долга/посещаемости/ДЗ — единый для заглушек и реальных (хелперы берут заглушки наравне). (3) **Merge** заглушка→реальный: перепривязка всех FK `studentId` в транзакции + удаление заглушки (вести единый реестр FK на `Student`). (4) Онбординг: приглашение учитель→ученик (заменяет `LessonRequest`). (5) `Group.chatLink`. Соц-бэк (`post`/`follow`/`teacher`/`lessonRequest`) **запаркован** (код оставлен, помечен как соц/маркетплейс). Реализация — после проектирования и задач. |
| 2026-06-25 | **C1 — фундамент `Student` ЗАВЕРШЁН (smoke 18/18, долг = эталону).** Фазы 0–6 (REVISION.md §5.1). Модель `Student` (`teacherId`,`userId` nullable,`name`,`contact`) + частичный unique `(teacherId,userId)`. Миграции: `…0002-create-students`, `…0003-backfill-students` (7 строк из 6 источников), `20260625000001-switch-student-fk` (атомарно: DROP FK→UPDATE значений `User.id`→`Student.id` по join с teacherId→ADD FK→Students, 6 таблиц; попутно удалена 1 сирота HomeworkSubmission на удалённое ДЗ). **Код (Ф5):** ассоциации `as:'student'`→`Student` (6 шт, login-данные через `Student→account`); `utils/students.js` (`getStudentIdsForUser`/`resolveStudent`); запись в группу/курс/инд.урок резолвит `User.id`→`Student.id`; student-facing (group/lesson/attendance/homework/individualCourse/individualLesson/dashboard/payment.getDebt) агрегирует по нескольким `Student`; `recordPayment` гейт `TeacherStudent`→`Student`-владение; `analyticsAccess` упрощён до наличия `Student`-связи; `analytics.getStudentAnalytics` `= :studentId`→`IN (:studentIds)`. `getTeacherAnalytics` не менялся (COUNT DISTINCT в контексте учителя). `TeacherStudent` цел (гейт addStudent по User.id). Долг бит-в-бит = Ф0 (учитель 35, ученик 25). |
| 2026-06-26 | **C2 — заглушки + merge (фазы 0–2, 5 готовы; REVISION.md §5.2).** Ф0: `utils/studentFkRegistry.js` (6 FK→Student + unique-ключи) + `createPlaceholder()`. Ф1: `POST /groups/:id/placeholder` (без гейта `TeacherStudent`) + ветка `placeholder` в `individualCourse/individualLesson.create` (группы и индивидуалки); `group.getOne` отдаёт `isPlaceholder`/`contact`. Ф2: `attendance.create` для заглушек (`Student.userId IS NULL`) ставит сразу `confirmed`/`present` (без dual-confirm) → долг начисляется мгновенно. **Ф5 merge** (`POST /students/:id/merge`): в транзакции по `studentFkRegistry` перепривязка 6 FK source→target, конфликты unique (Attendances/HomeworkSubmissions/GroupStudents) разрешаются keep-target (DELETE дубля source ДО UPDATE), затем `source.destroy()`. Каскад НЕ используется. **Находка:** реальные `ON DELETE` есть только у `GroupStudents`; 5 FK = `ON UPDATE CASCADE` (delete=NO ACTION) — поэтому удаление/перепривязка явные. e2e: merge 10/10 (moved/skipped корректны, ноль сирот, долг Artem восстановлен). |
| 2026-06-26 | **C2 ЗАВЕРШЁН (фазы 0–6).** Ф4: `DELETE /students/:id` — полное удаление заглушки (явный снос детей по `studentFkRegistry` в транзакции, каскада на delete нет; защита `userId IS NULL` — реального не удалить, 403). e2e Ф4 5/5. Фронт (Ф3/Ф6) — UI заглушек в `GroupDetailPage` + модалка переноса. Весь цикл (создать заглушку → вести соло → перенести на реального / удалить) кликабелен. Merge/delete контроллер прокомментирован построчно. |
| 2026-07-01 | **Аудит безопасности + фиксы.** 🔴 **C1:** `.env` был закоммичен в **публичные** GitHub-репо (JWT_SECRET/DB_URL/ключи) — убран из отслеживания (`git rm --cached`); **секреты нужно ротировать вручную** (утекли). **H1:** `GET /users` без email (PII); `/users/search` — поиск по похожим (iLike ник+имя, лимит 10), фронт-список. **H2:** аналитика учителя — только сам учитель (было публично). **H3:** соц-роуты размонтированы (`posts`/`feed`/`teachers`/`lesson-requests`/follow/публ.профиль) — код запаркован. **H4:** refresh-токен (access 7д + refresh 30д в **httpOnly-cookie**, `/auth/refresh` скользящее окно, `/auth/logout`; фронт: refresh-на-401 + `withCredentials`). **M3:** `utils/cloudinary.isAllowedUploadUrl` — fileUrl/avatar/cover только с нашего облака. **M4:** SSL для прод-БД. **M6:** общий rate-limit `/api/v1` 300/15мин. Проверено curl (search/analytics 403/soc 404/refresh-цикл). Коммиты: бэк `8f83f38`,`6f3684f`; клиент `396576f`,`a3fe841`. |
| 2026-06-29 | **Аудит кабинета ученика (C5) + ревью-фиксы.** Прогон под учеником (группа→урок→ДЗ→посещаемость→оплата): дашборд/долг/посещаемость/группы/уроки — зелёные под `Student`. **Фикс 1:** сдача ДЗ без файла давала 400 — `submitHomework` Zod не принимал `null`; сделано `fileUrl`/`comment` `.nullable()` (проверено: сдача без файла→201). **Фикс 2 (ревью):** `payment.getTeacherStudentIds` (локальный, от `GroupStudent`+`IndividualCourse`) терял учеников с одними разовыми инд.уроками (`individualCourseId=null`) и убранных из групп — заменён на утилитный `utils/students.getTeacherStudentIds` (от таблицы `Student`); убрано дублирование. Проверено: ученик с разовым инд.уроком теперь в `/payments/debts` (charged 80). Доки: `ROLES.md` (убран фантомный `teacherSecret`), client `PAGES.md` (homework). REVIEW.md удалён (баги закрыты, отражены здесь). |
| 2026-06-28 | **`Group.chatLink` + восстановление unique-индексов (устойчиво к sync).** **chatLink** (ссылка на внешний чат группы, TG/WA) — поле в `Group` по образцу `lessonLink`: модель, миграция `20260628000001-add-group-chatlink`, Zod (create/update), `group.controller` (create/update), `lesson.controller` `groupInclude` (+chatLink для карточки урока). **Unique-индексы:** найдено, что unique из `20260521000001` (`addConstraint`) были **снесены `sync({alter})`** в dev (нет в моделях), на проде живы. Решение двухслойное: (1) индексы объявлены **в моделях** `Lesson`/`IndividualLesson`/`HomeworkSubmission` (`indexes:[{unique}]`) → sync их создаёт и не сносит; (2) миграция `20260628000002-restore-unique-indexes` (идемпотентна: `DROP CONSTRAINT IF EXISTS` старых + `CREATE UNIQUE INDEX IF NOT EXISTS` — `lessons_group_date_time_uidx`, `individual_lessons_course_date_time_uidx`, `homework_submissions_hw_student_uidx`). `lesson.create`/`individualLesson.create` ловят `SequelizeUniqueConstraintError` → **409**. Генераторы (`lessonGenerator` `findOrCreate`) идемпотентны — не ломаются. Verify: migrate+undo чисто, индексы 3/3, sync-рестарт без ошибок, дубль урока→409, `vite build` ✅. (1 пустой дубль-урок в dev удалён до миграции.) |
| 2026-06-28 | **C3 — приглашения, бэкенд (механика B; REVISION.md §5.3, фазы Ф1–Ф4; smoke 9/9, коммит a9f4f14).** Новая модель `Invitation` (`teacherId` отправитель, `groupId`, `inviteeUserId` получатель, `status` ENUM `pending/accepted/declined/revoked`) + миграция `20260627000001-create-invitations` с **частичным unique** `(teacherId,groupId,inviteeUserId) WHERE status='pending'` (анти-дубль активных). Отдельная модель, **не** расширение `LessonRequest` (там направление студент→учитель). Эндпоинты: `GET /users/search?username=` (учитель ищет студента точным ником, role='student', флаг `alreadyMine`); `POST /groups/:id/invitations` (если приглашаемый уже свой `Student{userId}` — прямое `GroupStudent.create` без инвайта, решение §5.3 п.3; иначе `Invitation{pending}` с анти-дублем); `GET /invitations` (роль-свитч: учитель — исходящие, студент — входящие, фильтр `?status=`); `PATCH /invitations/:id` (только `isStudent`+`inviteeUserId===me`; `accept` в транзакции: `resolveStudent`→`GroupStudent.findOrCreate`→`TeacherStudent.findOrCreate`; `decline` меняет статус). **Гейт `TeacherStudent` оставлен параллельно** (решение §5.3 п.2 — не заменяем гейт на инвайты). Zod `invitation.schema`. Фронт (Ф5–Ф6) — следующим заходом. |
