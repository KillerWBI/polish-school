// Тексты писем на 7 языках. Значения, которые попадают в HTML (имена, группы, темы),
// приходят сюда уже экранированными (services/email.js) — в теме письма (subject) сырыми.
// Обращение — как в интерфейсе этого языка: pl/es — на «ты», ru/uk/de/fr — на «вы».

const TEXTS = {
  ru: {
    hello: (n) => (n ? `Здравствуйте, ${n}!` : 'Здравствуйте!'),
    linkFallback: 'Если кнопка не работает, скопируйте адрес:',
    verify: {
      subject: 'Подтвердите email — Peravenor', title: 'Подтвердите ваш email',
      lead: 'Спасибо за регистрацию в Peravenor. Подтвердите email, чтобы получить полный доступ.',
      cta: 'Подтвердить email', note: 'Ссылка действует 24 часа.',
      footer: 'Если вы не регистрировались в Peravenor, просто проигнорируйте это письмо.',
    },
    reset: {
      subject: 'Сброс пароля — Peravenor', title: 'Сброс пароля',
      lead: 'Мы получили запрос на сброс пароля. Нажмите кнопку ниже, чтобы задать новый.',
      cta: 'Задать новый пароль', note: 'Ссылка действует 1 час.',
      footer: 'Если вы не запрашивали сброс, просто проигнорируйте это письмо — пароль останется прежним.',
    },
    lessonRequest: {
      subject: 'Новая заявка на обучение — Peravenor', title: 'Новая заявка на обучение',
      lead: (s, l) => `Ученик <b>${s}</b> хочет заниматься (предмет: <b>${l}</b>).`, cta: 'Посмотреть заявку',
    },
    lessonReminder: {
      subject: (d, t) => `Напоминание: урок завтра, ${d} ${t} — Peravenor`, title: 'Урок завтра',
      lead: (t) => (t ? `Напоминаем, что завтра у вас занятие с преподавателем <b>${t}</b>:` : 'Напоминаем, что завтра у вас занятие:'),
      date: 'Дата', time: 'Время', topic: 'Тема', join: 'Войти в урок', schedule: 'Открыть расписание',
    },
    hwReminder: {
      subject: 'Напоминание: срок сдачи задания завтра — Peravenor', title: 'Срок сдачи задания — завтра',
      lead: 'Завтра истекает срок сдачи домашнего задания.', deadline: 'Срок сдачи', cta: 'Сдать задание',
      footer: 'Если вы уже сдали задание, ничего делать не нужно.',
    },
    support: {
      subject: (s) => `Ответ на ваше обращение: ${s} — Peravenor`, title: 'Ответ службы поддержки',
      lead: (s) => `Вы обращались к нам по теме «<b>${s}</b>». Наш ответ:`,
      footer: 'Если вопрос не решён, просто ответьте на это письмо.',
    },
    studentInvite: {
      subject: (t, g) => `${t} приглашает вас в группу «${g}»`, title: 'Вас пригласили на занятия',
      lead: (t, g) => `${t} приглашает вас в группу «${g}». Внутри — расписание, домашние задания, оценки и баланс. Аккаунт создаётся за минуту.`,
      cta: 'Принять приглашение', note: 'Ссылка действует 14 дней.',
    },
    teacherInvite: {
      subject: (s) => (s ? `${s} приглашает вас в Peravenor` : 'Вас приглашают в Peravenor'),
      title: (s) => (s ? `${s} приглашает вас` : 'Вас приглашает ученик'),
      lead: (subj) => `Ваш ученик ведёт учёт занятий${subj ? ` по предмету «${subj}»` : ''} в Peravenor и зовёт вас туда же. Для преподавателя это журнал групп, посещаемости, домашних заданий и оплат — в одном месте. Бесплатно на старте.`,
      cta: 'Посмотреть и зарегистрироваться',
    },
  },

  uk: {
    hello: (n) => (n ? `Вітаємо, ${n}!` : 'Вітаємо!'),
    linkFallback: 'Якщо кнопка не працює, скопіюйте адресу:',
    verify: {
      subject: 'Підтвердьте email — Peravenor', title: 'Підтвердьте ваш email',
      lead: 'Дякуємо за реєстрацію в Peravenor. Підтвердьте email, щоб отримати повний доступ.',
      cta: 'Підтвердити email', note: 'Посилання дійсне 24 години.',
      footer: 'Якщо ви не реєструвалися в Peravenor, просто проігноруйте цей лист.',
    },
    reset: {
      subject: 'Скидання пароля — Peravenor', title: 'Скидання пароля',
      lead: 'Ми отримали запит на скидання пароля. Натисніть кнопку нижче, щоб задати новий.',
      cta: 'Задати новий пароль', note: 'Посилання дійсне 1 годину.',
      footer: 'Якщо ви не запитували скидання, просто проігноруйте цей лист — пароль залишиться попереднім.',
    },
    lessonRequest: {
      subject: 'Нова заявка на навчання — Peravenor', title: 'Нова заявка на навчання',
      lead: (s, l) => `Учень <b>${s}</b> хоче займатися (предмет: <b>${l}</b>).`, cta: 'Переглянути заявку',
    },
    lessonReminder: {
      subject: (d, t) => `Нагадування: урок завтра, ${d} ${t} — Peravenor`, title: 'Урок завтра',
      lead: (t) => (t ? `Нагадуємо, що завтра у вас заняття з викладачем <b>${t}</b>:` : 'Нагадуємо, що завтра у вас заняття:'),
      date: 'Дата', time: 'Час', topic: 'Тема', join: 'Увійти в урок', schedule: 'Відкрити розклад',
    },
    hwReminder: {
      subject: 'Нагадування: термін здачі завдання завтра — Peravenor', title: 'Термін здачі завдання — завтра',
      lead: 'Завтра спливає термін здачі домашнього завдання.', deadline: 'Термін здачі', cta: 'Здати завдання',
      footer: 'Якщо ви вже здали завдання, нічого робити не потрібно.',
    },
    support: {
      subject: (s) => `Відповідь на ваше звернення: ${s} — Peravenor`, title: 'Відповідь служби підтримки',
      lead: (s) => `Ви зверталися до нас щодо «<b>${s}</b>». Наша відповідь:`,
      footer: 'Якщо питання не вирішено, просто дайте відповідь на цей лист.',
    },
    studentInvite: {
      subject: (t, g) => `${t} запрошує вас до групи «${g}»`, title: 'Вас запросили на заняття',
      lead: (t, g) => `${t} запрошує вас до групи «${g}». Усередині — розклад, домашні завдання, оцінки та баланс. Акаунт створюється за хвилину.`,
      cta: 'Прийняти запрошення', note: 'Посилання дійсне 14 днів.',
    },
    teacherInvite: {
      subject: (s) => (s ? `${s} запрошує вас до Peravenor` : 'Вас запрошують до Peravenor'),
      title: (s) => (s ? `${s} запрошує вас` : 'Вас запрошує учень'),
      lead: (subj) => `Ваш учень веде облік занять${subj ? ` з предмета «${subj}»` : ''} у Peravenor і запрошує вас туди ж. Для викладача це журнал груп, відвідуваності, домашніх завдань і оплат — в одному місці. Безкоштовно на старті.`,
      cta: 'Переглянути й зареєструватися',
    },
  },

  pl: {
    hello: (n) => (n ? `Cześć, ${n}!` : 'Cześć!'),
    linkFallback: 'Jeśli przycisk nie działa, skopiuj adres:',
    verify: {
      subject: 'Potwierdź e-mail — Peravenor', title: 'Potwierdź swój e-mail',
      lead: 'Dziękujemy za rejestrację w Peravenor. Potwierdź e-mail, aby uzyskać pełny dostęp.',
      cta: 'Potwierdź e-mail', note: 'Link jest ważny 24 godziny.',
      footer: 'Jeśli nie zakładałeś(-aś) konta w Peravenor, po prostu zignoruj tę wiadomość.',
    },
    reset: {
      subject: 'Reset hasła — Peravenor', title: 'Reset hasła',
      lead: 'Otrzymaliśmy prośbę o zresetowanie hasła. Kliknij przycisk poniżej, aby ustawić nowe.',
      cta: 'Ustaw nowe hasło', note: 'Link jest ważny 1 godzinę.',
      footer: 'Jeśli nie prosiłeś(-aś) o reset, zignoruj tę wiadomość — hasło pozostanie bez zmian.',
    },
    lessonRequest: {
      subject: 'Nowe zgłoszenie na zajęcia — Peravenor', title: 'Nowe zgłoszenie na zajęcia',
      lead: (s, l) => `Uczeń <b>${s}</b> chce się uczyć (przedmiot: <b>${l}</b>).`, cta: 'Zobacz zgłoszenie',
    },
    lessonReminder: {
      subject: (d, t) => `Przypomnienie: jutro lekcja, ${d} ${t} — Peravenor`, title: 'Jutro lekcja',
      lead: (t) => (t ? `Przypominamy, że jutro masz zajęcia z nauczycielem <b>${t}</b>:` : 'Przypominamy, że jutro masz zajęcia:'),
      date: 'Data', time: 'Godzina', topic: 'Temat', join: 'Dołącz do lekcji', schedule: 'Otwórz plan zajęć',
    },
    hwReminder: {
      subject: 'Przypomnienie: jutro termin oddania zadania — Peravenor', title: 'Termin oddania zadania — jutro',
      lead: 'Jutro mija termin oddania zadania domowego.', deadline: 'Termin', cta: 'Oddaj zadanie',
      footer: 'Jeśli zadanie jest już oddane, nic nie musisz robić.',
    },
    support: {
      subject: (s) => `Odpowiedź na Twoje zgłoszenie: ${s} — Peravenor`, title: 'Odpowiedź zespołu wsparcia',
      lead: (s) => `Twoje zgłoszenie dotyczyło tematu „<b>${s}</b>”. Nasza odpowiedź:`,
      footer: 'Jeśli problem nie został rozwiązany, po prostu odpowiedz na tę wiadomość.',
    },
    studentInvite: {
      subject: (t, g) => `${t} zaprasza Cię do grupy „${g}”`, title: 'Zaproszenie na zajęcia',
      lead: (t, g) => `${t} zaprasza Cię do grupy „${g}”. W środku: plan zajęć, zadania domowe, oceny i saldo. Konto założysz w minutę.`,
      cta: 'Przyjmij zaproszenie', note: 'Link jest ważny 14 dni.',
    },
    teacherInvite: {
      subject: (s) => (s ? `${s} zaprasza Cię do Peravenor` : 'Zaproszenie do Peravenor'),
      title: (s) => (s ? `${s} Cię zaprasza` : 'Zaprasza Cię Twój uczeń'),
      lead: (subj) => `Twój uczeń prowadzi w Peravenor zapis zajęć${subj ? ` z przedmiotu „${subj}”` : ''} i zaprasza tam także Ciebie. Dla nauczyciela to dziennik grup, obecności, zadań domowych i płatności w jednym miejscu. Na start za darmo.`,
      cta: 'Zobacz i zarejestruj się',
    },
  },

  en: {
    hello: (n) => (n ? `Hi ${n},` : 'Hi,'),
    linkFallback: "If the button doesn't work, copy this address:",
    verify: {
      subject: 'Confirm your email — Peravenor', title: 'Confirm your email',
      lead: 'Thanks for signing up for Peravenor. Confirm your email to get full access.',
      cta: 'Confirm email', note: 'The link is valid for 24 hours.',
      footer: "If you didn't sign up for Peravenor, just ignore this email.",
    },
    reset: {
      subject: 'Reset your password — Peravenor', title: 'Reset your password',
      lead: 'We received a request to reset your password. Click the button below to set a new one.',
      cta: 'Set a new password', note: 'The link is valid for 1 hour.',
      footer: "If you didn't request a reset, just ignore this email — your password will stay the same.",
    },
    lessonRequest: {
      subject: 'New lesson request — Peravenor', title: 'New lesson request',
      lead: (s, l) => `Student <b>${s}</b> wants to take lessons (subject: <b>${l}</b>).`, cta: 'View request',
    },
    lessonReminder: {
      subject: (d, t) => `Reminder: lesson tomorrow, ${d} ${t} — Peravenor`, title: 'Lesson tomorrow',
      lead: (t) => (t ? `A reminder that you have a lesson with <b>${t}</b> tomorrow:` : 'A reminder that you have a lesson tomorrow:'),
      date: 'Date', time: 'Time', topic: 'Topic', join: 'Join the lesson', schedule: 'Open schedule',
    },
    hwReminder: {
      subject: 'Reminder: homework due tomorrow — Peravenor', title: 'Homework due tomorrow',
      lead: 'Your homework is due tomorrow.', deadline: 'Due', cta: 'Submit homework',
      footer: 'If you have already submitted it, there is nothing to do.',
    },
    support: {
      subject: (s) => `Reply to your request: ${s} — Peravenor`, title: 'Reply from support',
      lead: (s) => `You contacted us about “<b>${s}</b>”. Here is our reply:`,
      footer: "If your issue isn't resolved, just reply to this email.",
    },
    studentInvite: {
      subject: (t, g) => `${t} invites you to the group “${g}”`, title: "You're invited to lessons",
      lead: (t, g) => `${t} invites you to the group “${g}”. Inside: your schedule, homework, grades and balance. Creating an account takes a minute.`,
      cta: 'Accept invitation', note: 'The link is valid for 14 days.',
    },
    teacherInvite: {
      subject: (s) => (s ? `${s} invites you to Peravenor` : "You're invited to Peravenor"),
      title: (s) => (s ? `${s} invites you` : 'Your student invites you'),
      lead: (subj) => `Your student keeps track of lessons${subj ? ` in ${subj}` : ''} in Peravenor and invites you to join. For teachers it's one place for groups, attendance, homework and payments. Free to start.`,
      cta: 'Take a look and sign up',
    },
  },

  de: {
    hello: (n) => (n ? `Hallo ${n},` : 'Hallo,'),
    linkFallback: 'Falls die Schaltfläche nicht funktioniert, kopieren Sie diese Adresse:',
    verify: {
      subject: 'Bestätigen Sie Ihre E-Mail — Peravenor', title: 'Bestätigen Sie Ihre E-Mail',
      lead: 'Danke für Ihre Registrierung bei Peravenor. Bestätigen Sie Ihre E-Mail, um vollen Zugriff zu erhalten.',
      cta: 'E-Mail bestätigen', note: 'Der Link ist 24 Stunden gültig.',
      footer: 'Wenn Sie sich nicht bei Peravenor registriert haben, ignorieren Sie diese E-Mail einfach.',
    },
    reset: {
      subject: 'Passwort zurücksetzen — Peravenor', title: 'Passwort zurücksetzen',
      lead: 'Wir haben eine Anfrage zum Zurücksetzen Ihres Passworts erhalten. Klicken Sie auf die Schaltfläche unten, um ein neues festzulegen.',
      cta: 'Neues Passwort festlegen', note: 'Der Link ist 1 Stunde gültig.',
      footer: 'Wenn Sie das nicht angefordert haben, ignorieren Sie diese E-Mail — Ihr Passwort bleibt unverändert.',
    },
    lessonRequest: {
      subject: 'Neue Unterrichtsanfrage — Peravenor', title: 'Neue Unterrichtsanfrage',
      lead: (s, l) => `<b>${s}</b> möchte Unterricht nehmen (Fach: <b>${l}</b>).`, cta: 'Anfrage ansehen',
    },
    lessonReminder: {
      subject: (d, t) => `Erinnerung: morgen Unterricht, ${d} ${t} — Peravenor`, title: 'Morgen Unterricht',
      lead: (t) => (t ? `Zur Erinnerung: Morgen haben Sie Unterricht bei <b>${t}</b>:` : 'Zur Erinnerung: Morgen haben Sie Unterricht:'),
      date: 'Datum', time: 'Uhrzeit', topic: 'Thema', join: 'Zum Unterricht', schedule: 'Stundenplan öffnen',
    },
    hwReminder: {
      subject: 'Erinnerung: Hausaufgabe morgen fällig — Peravenor', title: 'Hausaufgabe morgen fällig',
      lead: 'Morgen endet die Abgabefrist für Ihre Hausaufgabe.', deadline: 'Fällig am', cta: 'Hausaufgabe abgeben',
      footer: 'Wenn Sie sie bereits abgegeben haben, müssen Sie nichts tun.',
    },
    support: {
      subject: (s) => `Antwort auf Ihre Anfrage: ${s} — Peravenor`, title: 'Antwort des Supports',
      lead: (s) => `Sie haben uns zum Thema „<b>${s}</b>“ geschrieben. Unsere Antwort:`,
      footer: 'Falls Ihr Anliegen nicht gelöst ist, antworten Sie einfach auf diese E-Mail.',
    },
    studentInvite: {
      subject: (t, g) => `${t} lädt Sie in die Gruppe „${g}“ ein`, title: 'Sie wurden zum Unterricht eingeladen',
      lead: (t, g) => `${t} lädt Sie in die Gruppe „${g}“ ein. Dort finden Sie Stundenplan, Hausaufgaben, Noten und Kontostand. Das Konto ist in einer Minute angelegt.`,
      cta: 'Einladung annehmen', note: 'Der Link ist 14 Tage gültig.',
    },
    teacherInvite: {
      subject: (s) => (s ? `${s} lädt Sie zu Peravenor ein` : 'Einladung zu Peravenor'),
      title: (s) => (s ? `${s} lädt Sie ein` : 'Ihr Schüler lädt Sie ein'),
      lead: (subj) => `Ihr Schüler erfasst seine Unterrichtsstunden${subj ? ` im Fach „${subj}“` : ''} in Peravenor und lädt Sie ebenfalls ein. Für Lehrkräfte: Gruppen, Anwesenheit, Hausaufgaben und Zahlungen an einem Ort. Zum Start kostenlos.`,
      cta: 'Ansehen und registrieren',
    },
  },

  es: {
    hello: (n) => (n ? `Hola, ${n}:` : 'Hola:'),
    linkFallback: 'Si el botón no funciona, copia esta dirección:',
    verify: {
      subject: 'Confirma tu correo — Peravenor', title: 'Confirma tu correo electrónico',
      lead: 'Gracias por registrarte en Peravenor. Confirma tu correo para tener acceso completo.',
      cta: 'Confirmar correo', note: 'El enlace es válido durante 24 horas.',
      footer: 'Si no te registraste en Peravenor, ignora este correo.',
    },
    reset: {
      subject: 'Restablecer contraseña — Peravenor', title: 'Restablecer contraseña',
      lead: 'Hemos recibido una solicitud para restablecer tu contraseña. Pulsa el botón de abajo para crear una nueva.',
      cta: 'Crear nueva contraseña', note: 'El enlace es válido durante 1 hora.',
      footer: 'Si no lo solicitaste, ignora este correo: tu contraseña no cambiará.',
    },
    lessonRequest: {
      subject: 'Nueva solicitud de clases — Peravenor', title: 'Nueva solicitud de clases',
      lead: (s, l) => `<b>${s}</b> quiere tomar clases (materia: <b>${l}</b>).`, cta: 'Ver solicitud',
    },
    lessonReminder: {
      subject: (d, t) => `Recordatorio: clase mañana, ${d} ${t} — Peravenor`, title: 'Clase mañana',
      lead: (t) => (t ? `Te recordamos que mañana tienes clase con <b>${t}</b>:` : 'Te recordamos que mañana tienes clase:'),
      date: 'Fecha', time: 'Hora', topic: 'Tema', join: 'Entrar a la clase', schedule: 'Abrir horario',
    },
    hwReminder: {
      subject: 'Recordatorio: la tarea vence mañana — Peravenor', title: 'La tarea vence mañana',
      lead: 'Mañana vence el plazo de entrega de tu tarea.', deadline: 'Fecha límite', cta: 'Entregar tarea',
      footer: 'Si ya la entregaste, no tienes que hacer nada.',
    },
    support: {
      subject: (s) => `Respuesta a tu consulta: ${s} — Peravenor`, title: 'Respuesta del soporte',
      lead: (s) => `Nos escribiste sobre «<b>${s}</b>». Esta es nuestra respuesta:`,
      footer: 'Si el problema no está resuelto, responde a este correo.',
    },
    studentInvite: {
      subject: (t, g) => `${t} te invita al grupo «${g}»`, title: 'Te han invitado a clases',
      lead: (t, g) => `${t} te invita al grupo «${g}». Dentro tienes el horario, las tareas, las notas y el saldo. Crear la cuenta lleva un minuto.`,
      cta: 'Aceptar invitación', note: 'El enlace es válido durante 14 días.',
    },
    teacherInvite: {
      subject: (s) => (s ? `${s} te invita a Peravenor` : 'Te invitan a Peravenor'),
      title: (s) => (s ? `${s} te invita` : 'Tu alumno te invita'),
      lead: (subj) => `Tu alumno lleva el registro de sus clases${subj ? ` de ${subj}` : ''} en Peravenor y te invita a unirte. Para el profesor: grupos, asistencia, tareas y pagos en un solo lugar. Gratis para empezar.`,
      cta: 'Ver y registrarse',
    },
  },

  fr: {
    hello: (n) => (n ? `Bonjour ${n},` : 'Bonjour,'),
    linkFallback: 'Si le bouton ne fonctionne pas, copiez cette adresse :',
    verify: {
      subject: 'Confirmez votre e-mail — Peravenor', title: 'Confirmez votre adresse e-mail',
      lead: 'Merci de votre inscription sur Peravenor. Confirmez votre e-mail pour obtenir un accès complet.',
      cta: "Confirmer l'e-mail", note: 'Le lien est valable 24 heures.',
      footer: "Si vous n'avez pas créé de compte sur Peravenor, ignorez simplement cet e-mail.",
    },
    reset: {
      subject: 'Réinitialisation du mot de passe — Peravenor', title: 'Réinitialiser le mot de passe',
      lead: 'Nous avons reçu une demande de réinitialisation de votre mot de passe. Cliquez sur le bouton ci-dessous pour en définir un nouveau.',
      cta: 'Définir un nouveau mot de passe', note: 'Le lien est valable 1 heure.',
      footer: "Si vous n'avez pas fait cette demande, ignorez cet e-mail : votre mot de passe restera inchangé.",
    },
    lessonRequest: {
      subject: 'Nouvelle demande de cours — Peravenor', title: 'Nouvelle demande de cours',
      lead: (s, l) => `<b>${s}</b> souhaite prendre des cours (matière : <b>${l}</b>).`, cta: 'Voir la demande',
    },
    lessonReminder: {
      subject: (d, t) => `Rappel : cours demain, ${d} ${t} — Peravenor`, title: 'Cours demain',
      lead: (t) => (t ? `Nous vous rappelons que vous avez cours demain avec <b>${t}</b> :` : 'Nous vous rappelons que vous avez cours demain :'),
      date: 'Date', time: 'Heure', topic: 'Sujet', join: 'Rejoindre le cours', schedule: "Ouvrir l'emploi du temps",
    },
    hwReminder: {
      subject: 'Rappel : devoir à rendre demain — Peravenor', title: 'Devoir à rendre demain',
      lead: 'La date limite de votre devoir est demain.', deadline: 'À rendre le', cta: 'Rendre le devoir',
      footer: "Si vous l'avez déjà rendu, vous n'avez rien à faire.",
    },
    support: {
      subject: (s) => `Réponse à votre demande : ${s} — Peravenor`, title: 'Réponse du support',
      lead: (s) => `Vous nous avez écrit au sujet de « <b>${s}</b> ». Voici notre réponse :`,
      footer: "Si votre problème n'est pas résolu, répondez simplement à cet e-mail.",
    },
    studentInvite: {
      subject: (t, g) => `${t} vous invite dans le groupe « ${g} »`, title: 'Vous êtes invité à des cours',
      lead: (t, g) => `${t} vous invite dans le groupe « ${g} ». Vous y trouverez l'emploi du temps, les devoirs, les notes et le solde. Le compte se crée en une minute.`,
      cta: "Accepter l'invitation", note: 'Le lien est valable 14 jours.',
    },
    teacherInvite: {
      subject: (s) => (s ? `${s} vous invite sur Peravenor` : 'Invitation à Peravenor'),
      title: (s) => (s ? `${s} vous invite` : 'Votre élève vous invite'),
      lead: (subj) => `Votre élève suit ses cours${subj ? ` de ${subj}` : ''} dans Peravenor et vous invite à le rejoindre. Pour l'enseignant : groupes, présences, devoirs et paiements au même endroit. Gratuit pour commencer.`,
      cta: "Découvrir et s'inscrire",
    },
  },
};

module.exports = { EMAIL_TEXTS: TEXTS };
