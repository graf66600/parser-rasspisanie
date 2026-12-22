# План исправлений по итогам аудита (2026-12-22)

Сводный чек-лист исправлений по результатам проверки 8 агентов роя (расписание, журнал/КТП, сводная ведомость, студенты/импорт, киоск 43″, авторизация/синхронизация/PWA, бэкенд/парсеры, UI/UX/a11y).
Базовая версия: **`v90` (`6ede9d4`)**.

---

## 0. Уже выполнено

- [x] **`v89` (`b7485e2`)**: обновлён расчёт итоговой оценки СПО в сводной ведомости (`4.60 / 3.60 / 2.60`, `>50% → н/а`, вес аттестации `50% / 50%`, пропуски в парах, модуль `js/summaryGrading.js`, тесты `tests/summary-grading.cjs`).
- [x] **`v90` (`6ede9d4`)**: полностью удалены Telegram-бот (`src/bot/`), планировщик (`src/services/schedulerService.ts`), `BOT_TOKEN`, подключение `telegram-web-app.js` и пакеты `telegraf`, `node-cron`, `@types/node-cron`.

---

## Этап 1. Безопасность, RLS, 152-ФЗ и целостность данных (`Critical` / `High`)

### 1.1 Stored XSS и экранирование `innerHTML`
- [x] `js/journalCard.js:41-122` — экранировать `entry.topic`, `entry.notes`, `group`, `subgroup`, `dateFormatted`/`date`, имена студентов и оценки через `escapeHtml` / `textContent`; классы `grade-pill-*` / `grade-badge-*` ограничить белым списком `['2','3','4','5']`.
- [x] `js/journalEdit.js:76-85` — экранировать `entry.group`, `entry.date`, `entry.subgroup`, `entry.lessonNumber` в баннере редактирования.
- [x] `js/topicHelper.js:75-78` — экранировать `lesson.text || lesson.topic` в подсказках тем (`#topicSuggestions`).
- [x] `js/journalAttendance.js:46-50` — экранировать `group` в заглушке пустого списка студентов.
- [x] `js/journalSummaryView.js:67, 104-111` — экранировать `d`, `formatScheduleDate(e.date)` и `e.subgroup` в заголовках/tooltip; валидировать `e.date` форматом `/^\d{4}-\d{2}-\d{2}$/`; класс `grade-*` ставить только для `['2','3','4','5']`.
- [x] `js/notificationToast.js:46` — экранировать параметр `icon` (или писать через `textContent`).
- [x] `js/kioskCards.js:70, 72, 146-179` — привести `lessonNumber` к `Number()`, экранировать значения в `innerHTML`, убрать лишний `escapeHtml()` внутри `.textContent`.

### 1.2 Журнал: подгруппы, удаление и сохранность записей
- [x] `js/journalDraft.js:9-12` — включить `effectiveSubgroup` в `contextKey()`, чтобы переключение `journalSubgroupSelect` не смешивало отметки 1-й и 2-й подгрупп. *(Реализовано через сброс черновика при смене подгруппы на новой/подгрупповой записи в `js/journalView.js` без поломки фильтрации общих лекций.)*
- [x] `js/journalView.js:110-117, 198-205` — при смене подгруппы в открытой существующей записи не перезаписывать запись чужой подгруппы; нормализовать `subgroupVal` через `effectiveSubgroup`.
- [x] `js/journalHistory.js:20-41` — в `deleteJournalEntry(id)` проверять `getJournalDraft().entry?.id === id`; сбрасывать черновик, вызывать `markJournalClean()`, скрывать `#journalEditNotice` и обновлять список студентов, чтобы удалённая запись не воскресала.
- [x] `js/journalView.js:205-248` — проверять `existing?.id` до поиска `latest`, использовать `readLocalJournal()` внутри `try/catch`, не перезаписывать молча существующую запись при совпадении сгенерированного `entryId` с дублем (сливать через `mergeJournalEntry` или предупреждать).

### 1.3 Разграничение прав доступа (`owner` / `teacher` / гость)
- [x] `index.html:459`, `app.js:103-105`, `js/authView.js:24-37`, `js/uploadView.js:19` — скрывать вкладку `#tabUpload` и блокировать `switchTab('tabUpload')` / `handleFiles()` для пользователей без прав владельца/диспетчера.
- [x] `js/studentsView.js:63-79, 94-111, 160-162`, `js/studentSubgroups.js:71-151` — выставлять `disabled` на динамически создаваемых кнопках и проверять `!state.canUseJournal` во всех обработчиках мутаций (включая `#studentsDropZone`).
- [x] Унифицировать проверки `!state.canUseJournal` (вместо `!state.isGuestMode`) в `js/scheduleView.js:190-199`, `js/scheduleCompletion.js:51`, `js/scheduleCompletionView.js:46,69`, `js/journalView.js:131-163`, `js/journalCard.js:50-51`, `js/journalSafetyView.js:31`, `app.js:251,287`.

### 1.4 Supabase RLS, клиентские ключи и 152-ФЗ
- [x] Добавить новую SQL-миграцию в `supabase/migrations/`: удалить открытые `allow_all_teachers`, `allow_all_lessons`, `allow_all_lesson_overrides` для `anon` (`20261222120000_harden_public_rls.sql`), отозвать права записи у `anon`/`authenticated`, оставить `SELECT` только для `authenticated`. *(Остаётся применить миграцию в облачной БД Supabase и перенести `owner-journal-access.sql` при развёртывании с нуля.)*
- [x] `js/supabaseClient.js:5-10`, `js/staffApi.js:12` — убрать произвольную подмену `SUPABASE_URL` / `SUPABASE_ANON_KEY` из `localStorage` (либо ограничить белым списком хостов / dev-флагом).
- [x] `js/supabaseAuth.js:35-42`, `js/authView.js:87-97` — при выходе с сетью отзывать серверную сессию (`signOut()` / `scope: 'global'`) и очищать account-ключи с ПДн в `localStorage` при пустом `syncQueue`.
- [x] `js/studentSubgroups.js:25, 33, 61, 104` — убрать захардкоженную фамилию студента из публичного кода (и учесть требования 152-ФЗ по локализации БД ПДн).
- [x] `app.js:233`, `js/supabaseSync.js:147-197` — подписываться на Realtime-канал `journal_entries` только при `state.canUseJournal === true` и отписывать канал при выходе/смене аккаунта.
- [x] `supabase/functions/manage-staff/rules.mjs:15`, `index.html:558`, `js/supabaseAuth.js` — требование к длине пароля зафиксировано на **8 символах** (генерация `issuePassword()` в `rules.mjs`, `minlength="8"` + подсказка в `index.html`, явная проверка `< 8` в `changeOwnPassword()`; base64 padding `=` в `rules.mjs:32`).

### 1.5 Бэкенд, HTTP API и парсеры
- [x] `src/server.ts:75-89, 114` — перенести `new URL(...)` внутрь `try/catch` (400 вместо падения процесса), скрывать `err.message` для non-`HttpError` (500), ограничить CORS (`Access-Control-Allow-Origin`) и дефолтный биндинг `127.0.0.1` без `STAFF_NODE_OWNER_UID`.
- [x] `src/server/routes/journalRoutes.ts:72`, `src/server/httpUtils.ts:64-68, 126-138` — обернуть `decodeURIComponent` в `try/catch` (400), вызывать `req.destroy()` при 413, декодировать `pathname` в `serveStaticFile`.
- [x] `src/services/parser/parserUtils.ts:38-42, 52, 124-126, 153-169` — экранировать `teacherFilter` перед `new RegExp`, ограничить размеры диапазонов `fillSheetDataMerges` (защита от OOM/zip-bomb), исправить границы слов в `extractDayFromText` и курс `5` в `looksLikeGroupName`.
- [x] `src/services/parser/gridMatrixStrategy.ts:56-84` — проверять непустые `teacherFilter`/`subjectFilter` и убрать хардкод `'Трипольский'`.
- [x] `src/services/journalService.ts:185, 221, 254-266`, `src/services/studentService.ts:130-167` — убрать подстрочное сравнение групп (`11ф` vs `11фм`), использовать `Object.create(null)`/`Map` для словарей по ключам `group`/`student`, добавить rollback и передачу `target.teacher` в `deleteEntry`.
- [x] `src/services/supabaseService.ts:7-8, 27-236` — добавить `AbortSignal.timeout` ко всем `fetch`, заменить неатомарный `DELETE+POST` в `saveStudents` на безопасный upsert→delete-stale, убрать дефолтный anon-ключ для серверных мутаций.
- [x] `src/services/storageService.ts`, `src/services/studentService.ts`, `src/services/curriculumService.ts` — перевести на атомарную запись (`tmp + renameSync`) с защитой `loadFailed` и пробросом ошибок; сериализовать `POST /api/upload-schedule` и ротировать `latest_schedule.pdf`. *(Исключение `schedules.json` из `public/data/` требует согласования с тестом `schedule-startup.cjs:240`.)*
- [ ] `src/services/parser/pdfLayoutDetector.ts`, `pdfCellExtractor.ts`, `multiGroupStrategy.ts` — определять строки PDF для каждой страницы независимо, убрать хардкод аудиторий/предмета `'Информатика'`, использовать `matrix[headerRow].length` *(`parseScheduleBuffer` в `src/server.ts:48` уже подключён)*.
- [ ] `package.json` — запланировать миграцию с уязвимого `xlsx@0.18.5` на актуальную сборку SheetJS или `exceljs`.

---

## Этап 2. Офлайн PWA, кэш, синхронизация и киоск 43″ (`Critical` / `High`)

### 2.1 Service Worker и обновление кэша
- [x] `sw.js:149-155`, `index.html:17-34, 698` — нормализовать ключи кэша при `cache.put` (устранить конфликт `ignoreSearch: true` + query-версии `?v=49`/`?v=87`), перевести `./data/*.json` на Network-First с таймаутом и fallback на кэш, синхронизировать query-версии с `PWA_VERSION`.
- [x] `sw.js:98, 106-113, 140`, `app.js:38-40` — убрать безусловный `skipWaiting()` в `install`, показывать баннер «Доступно обновление» и перезагружать только при `!hasUnsavedJournalMarks()`; игнорировать `controllerchange` при первой установке; кэшировать критические ассеты атомарно; добавить fallback-ответ при ошибке в `sw.js:140`.

### 2.2 Автономность офлайн (убрать CDN-зависимости)
- [x] `index.html:36-37`, `sw.js:121` — собрать статический CSS Tailwind локально в `css/` и добавить локальный вендорный `@supabase/supabase-js` в `STATIC_ASSETS` (полная работа вёрстки и сессий без сети).
- [x] `js/studentsView.js:16-25`, `js/uploadView.js:8-17` — удалить неиспользуемый дубликат `ensureXLSX` из `uploadView.js`; заменить `cdn.sheetjs.com/xlsx-latest` (без SRI) на локальный бандл в `vendor/` или зафиксированную версию с `integrity`/`crossorigin`.

### 2.3 Офлайн-доступ владельца, очередь синхронизации и `localStorage`
- [x] `js/staffView.js:146-166`, `js/accountState.js:17, 27, 46` — кэшировать подтверждённый факт локального владения (`user.id` + `SUPABASE_URL`) для доступа к локальному журналу/outbox в офлайне (с обязательной ревалидацией онлайн); вызывать `markJournalClean()` при смене аккаунта.
- [x] `js/syncQueue.js:59-104`, `js/authView.js:109-117` — обернуть `flushSyncQueue` в `navigator.locks`, подписаться на `window.addEventListener('storage', ...)` для межвкладочной синхронизации, прерывать цикл при `401`/`403`/`CLOUD_AUTH_REQUIRED`/`SYNC_NETWORK`, обрабатывать `SIGNED_IN` при `state.currentUser === null`.
- [x] `js/studentSubgroups.js:85-197` — проверять `res.ok`, вынести изменения подгрупп в `syncQueue` (чтобы офлайн-правки не затирались `fetchRemoteSubgroups`), вызывать `renderManageStudents()` после загрузки подгрупп.
- [x] `js/studentsView.js:149-152, 206-209` — разделить режимы «Добавить» и «Заменить весь список» (с подтверждением); при замене ставить `delete` для исчезнувших студентов и использовать пакетный `pushBulkStudentsToCloud()`.
- [x] `js/journalMerge.js:12-13, 31-38` — расширить 3-way merge на `topic`, `notes`, `type`, `subgroup` и обрабатывать явное удаление студента из `attendance`.
- [x] `js/uploadView.js:121-155`, `js/syncStorage.js:61-65`, `js/journalRecovery.js:53-91` — перенести фото со стенда (со сжатием JPEG или в IndexedDB), снимки `recovery` и архив конфликтов из `localStorage`; добавить TTL-очистку `pwa_journal_tombstones`; подписать в UI, что фото не распознаётся автоматически.
- [x] `js/cacheHelper.js:10-16`, `js/uploadView.js:23` — исключить `localhost`/`127.0.0.1`/`::1` из `isStaticHost` и использовать единую проверку во всех модулях; сбрасывать `state.schedulesAll` после успешного аплоада (`app.js:295-299`).
- [x] `js/journalSafetyView.js:34, 80` — показывать конфликты по всем преподавателям (не только `state.currentTeacher`).

### 2.4 Режим киоска / информационное табло 43″
- [x] `js/kioskData.js:32-55`, `js/kioskView.js:29` — убрать top-level `loadAllSchedulesData()`, добавить инвалидацию кэша, подписаться на `pwa_schedule_updated` и добавить фоновый рефетч (5–10 мин).
- [x] `js/kioskView.js:163-178` — убрать бесконечную рекурсию fetch при пустом оффлайн-ответе; добавить состояние ошибки с кнопкой «Повторить».
- [x] `js/kioskView.js:60, 112-131, 196, 266-284` — добавить `if (!isKioskActive) return;` в `resetInactivityTimer()`, подключать глобальные слушатели активности только в режиме киоска, обнулять `clockInterval`/`inactivityTimer`.
- [x] `js/kioskCards.js:102, 189, 256`, `js/kioskData.js:141-173, 214-228` — использовать `lessonSlot(l, getBellsSchedule())`, передавать `bell: firstBell`, исправить показ 1-й утренней пары после `status === 'after'` и `undefined-я пара` при `weekend`, поддержать `fixedTime`-события и вывод `(N п/г)`.
- [x] `js/kioskView.js:103-105, 226, 261-272` — обновлять `live`, `bells` и открытую модалку по смене минуты; скрывать `#kioskExitBtn` при `?kiosk=1`; проверять `requestFullscreen?.()` и слушать `fullscreenchange`; добавить guard от повторного `setupKioskEventListeners()`.
- [x] `kiosk-astra.sh`, `schedule-kiosk.desktop` — пересохранить с переводами строк **LF** (`\n`), добавить `.gitattributes`, заменить `--incognito` на постоянный `--user-data-dir`, добавить watchdog и `--no-first-run`, убрать жёсткий путь `/home/user/`.
- [x] `js/kioskCards.js:83, 219, 252, 262`, `js/kioskData.js:10-30` — заменить Tailwind-классы на локальный CSS, исправить текст «в верхнем меню» → «в нижнем меню», отфильтровать `"Без преподавателя"`, переиспользовать `compareGroupNames` из `state.js`.

---

## Этап 3. Логика расписания, журнала, ведомости и импорта (`High` / `Medium`)

### 3.1 Расписание, звонки и браузерные уведомления
- [x] `js/notifications.js:176-212, 255-282`, `js/notificationAudio.js:11-37` — перевести `checkUpcomingLessons()` на `Europe/Moscow`, проверять `scheduleCoversDate`, брать слот через `lessonSlot`, фильтровать отмены (`isExcludedLesson`), валидировать `HH:MM`, чинить `#undefined` при отсутствии номера темы, хранить дедупликацию в `localStorage` с `currentTeacher`; включить `subgroup` в ключ `notifyScheduleChanges()`; предупреждать о лимитах фона на iOS/Android и переподписывать unlock аудио.
- [x] `js/state.js:275-295, 332`, `js/supabaseSync.js:114, 125-130, 208, 224-229` — сохранять `weekStart`/`weekEnd` во всех источниках, добавить версионирование запросов в `loadSchedule()`, обновлять `#selectedTeacherSubtitle` после загрузки, не затирать нестандартный пресет звонков при Realtime-обновлении.
- [x] `js/scheduleView.js:218-244`, `app.js:197`, `js/scheduleFreshness.js:4, 13-15`, `js/scheduleArchive.js:21-33` — заменить `prompt()` замен/отмен на `<dialog>` и проверять `reason !== null`; скроллить `window` на десктопе; в воскресенье при опубликованной новой неделе автовыбирать ближайший учебный день; сбрасывать кэш `publishedMetadata` при сбое сети; сравнивать `updatedAt` через `Date.parse()` с очисткой старых семестров.
- [x] `index.html:413-423`, `js/scheduleView.js:274-290`, `js/bellsPresets.js:33-43, 57-71` — вызывать `initBellsPreset()` в `renderBells()` и добавить переключатель режима звонков на `#tabBells`; дополнить `saturday` слотами 6–7 или помечать отсутствие.
- [x] `js/uploadView.js:42-107`, `src/server/routes/scheduleUploadRoute.ts:23-30, 96-102` — передавать и сохранять `weekStart`/`weekEnd` на сервере; при `!res.ok` показывать реальный текст ошибки (`400`/`403`/`413`/`500`) вместо баннера GitHub Pages; валидировать расширения/размер (≤25 МБ) при drag-and-drop и сбрасывать `input.value`.

### 3.2 Журнал, КТП и импорт студентов
- [x] `js/formGuard.js:31-45`, `js/journalView.js:46-53, 87-102`, `js/journalEdit.js:28-64, 88-95` — исключить селекторы навигации из `formGuard`, проверять `isJournalDirty()` перед сменой контекста/редактированием из истории, свести `isFormDirty` и `hasUnsavedJournalMarks()` к единому источнику истины, помечать dirty при выборе подсказки темы.
- [x] `js/journalView.js:40, 126, 192-193`, `js/journalEdit.js:14` — заменить UTC `toISOString().split('T')[0]` на `scheduleDate()` / `formatLocalDate()`; поменять fallback пустой темы с `'Практическое занятие'` на `'Без темы'`.
- [x] `js/lessonProgress.js:121-129, 171-197`, `js/journalStats.js:16-32`, `js/topicHelper.js:20-47` — выделить `counts.exam` отдельно от `other`, учитывать число подгрупп для других преподавателей, ограничить `scopedEntries` текущим учебным годом, подключить `scheduleArchive` в `recommendLesson`, передавать `teacher` в `lessonType()`, удалить мёртвый `<datalist>` на `<textarea>`, разрешить `exam` в подсказках КТП.
- [x] `js/teachingLoad.js:20`, `js/studentSubgroups.js:11-13, 52-58`, `js/journalView.js:104-108` — унифицировать `normalizeGroup` (вкл. `f/m/c → ф/м/с`), убрать сопоставление подгрупп по подстроке (`includes`), сбрасывать `solePracticeSubgroup` при переходе с `11фм` на обычную группу, чистить ключ подгруппы при удалении студента.
- [x] `js/journalAttendance.js:25-32, 125-132`, `js/journalHistory.js:108-109, 136`, `js/journalCard.js:39` — исправить визуальное обновление бейджа `1 п/г ⇄` при редактировании записи подгруппы; убрать двойной рендер истории и безопасную сортировку `(a.date || '').localeCompare(b.date || '')`; исправить коллизии `cardId`.
- [x] `js/studentsView.js:164-226` — привести расширения к `.toLowerCase()`, ограничить размер файла (≤5 МБ), добавить `dragover`/`drop`, сбрасывать `input.value`, брать 1 ячейку на строку в XLSX, разрешать однословные фамилии, поддержать разделители/Windows-1251 в CSV, добавить `maxlength="200"` и `Enter` на `#newStudentNameInput`.

### 3.3 Сводная ведомость и CSV-экспорт
- [x] `js/journalSummaryView.js:115-121, 234-296` — считать `footAbsents` только по отображаемым `students`; защитить CSV от Formula Injection (`^[=+\-@\t\r]`), экранировать все поля по RFC 4180, менять `.` на `,` в `avgGrade` для русского Excel, синхронизировать заголовки (подгруппа + `· Атт.`) и колонку аттестации, санитизировать имя файла (`11м/с` → `11м_с`), брать дату через `scheduleDate()`, отложить `URL.revokeObjectURL`.
- [x] `js/summaryGrading.js:11, 55-64, 91` — валидировать `att.grade` (`trim()`, диапазон `2..5`), исключить «подготовка/консультация к экзамену» из `ATTESTATION_TOPIC_RE`, корректно учитывать конфликты `_alternatives.status` в `conductedCount`/`totalAbsences`, пояснять в tooltip разницу сырого `4.595` и округлённого `4.60`.
- [x] `js/journalReportView.js:8-22`, `js/journalSummaryView.js:41-43, 180-207`, `js/lessonProgress.js:65-70, 100-109` — добавить выбор подгруппы в модалку ведомости, отсеивать записи без `date`, не подменять предмет группы чужим `fallbackSubject`, исправить режим `'Все преподаватели'`.

---

## Этап 4. UI/UX, адаптивность (320px+), a11y, печать и декомпозиция

### 4.1 Доступность (a11y) и клавиатурная навигация
- [x] `index.html:5` — заменить `viewport` на `width=device-width, initial-scale=1.0, viewport-fit=cover` (убрать `maximum-scale=1.0, user-scalable=no`).
- [x] `index.html:335, 356, 475-542, 650-675` — перевести `#journalSummaryModal`, `#pinCodeModal`, `#kioskScheduleModal` на `<dialog>` (или добавить `role="dialog"`, `aria-modal`, `Escape`, backdrop-close и focus-trap); заменить `<div>`-дропзоны на доступные `<label>`/`<button>`. *(Реализовано через `role="dialog"`, `aria-modal="true"`, `js/modalA11y.js` и `<button type="button">` для `#studentsDropZone` / `#scheduleDropZone`.)*
- [x] Добавить `aria-label`, `aria-pressed`, `aria-expanded`, `aria-current="page"`, `role="status"` (`#pwaToastContainer`) и привязать `<label for>` к селектам/полям (`#teacherSelect`, `#notifLeadTimeSelect`, `#manageGroupSelect`, `#newStudentNameInput`, `#bulkStudentsText`, `#summaryGroupSelect`).
- [x] Поднять контраст вторичного текста (`#64748b`, `#475569`, `#334155`) минимум до `#94a3b8` / `#7f93ad` (WCAG AA ≥ 4.5:1) и убрать `focus:outline-none` на `#teacherSelect`, `#authModalEmail`, `#pinModalInput`.

### 4.2 Вёрстка, навигация, стили и touch targets
- [x] `index.html:445-472`, `css/base.css:108-179`, `css/accounts.css:50-71`, `css/scheduleDock.css:1-52` — заменить `grid-cols-5` и хрупкие `:has()` правила на `grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr)`, унифицировать позицию дока между вкладками, сократить подпись «Пользователи» на ≤420px, сузить селектор `nav:not(.kiosk-nav-bar)`. *(Стили дока вынесены из `css/base.css` в `css/scheduleDock.css`.)*
- [x] `css/schedule.css:48-57, 108-115, 203-246` — добавить `padding: 14px` в `.lesson-card`, оформить `.empty-state*`, синхронизировать классы `.topic-label`/`.topic-text`/`.lesson-day-badge` с `js/scheduleView.js`.
- [x] `css/journal.css:9-18, 71-86, 237` — заменить `.bg-slate-900` на `.surface-card`, убрать глобальные теговые `input/select/textarea` с `!important` (ограничить `.form-input`), добавить или убрать `@keyframes fadeIn`.
- [x] Адаптивность 320px+: добавить `flex-wrap`/`min-w-0`/`word-break: break-word` в шапке (`#installPwaBtn`), `#tabStudents` (`.student-manage-item`), `#tabUpload` (кнопки фото), `.student-info`, `.item-name`, `.kiosk-nav-item`, `.kiosk-day-filter`, `.kiosk-live-header`; перенести 2-колоночный `.journal-meta-box` на `min-width: 520px`; учесть `env(safe-area-inset-top)` в `.pwa-toast-container` и `clamp()`-масштаб для 43″ FullHD/4K в киоске.
- [x] Поднять touch targets до ≥ 36–44px: `#forceRefreshBtn`, `.lesson-override-btn`, `.clear-override-btn`, `.open-journal-btn`, `.subgroup-toggle-badge`, `.subgroup-pill-btn`, `.student-del-btn`, `.mass-action-btn`, `.pwa-toast-close`, `.preset-btn`, `#unlockTeacherBtn`, `#saveBulkStudentsBtn`, `#clearPhotoBtn`, `#cancelEditNoticeBtn`, `#summaryGroupSelect`, `.topic-chip-btn`, `.kiosk-action-btn`.
- [x] `css/ambientBackground.css`, `css/journalWorkspace.css:83-86`, `css/kiosk.css:32-38` — удалить неиспользуемый `ambientBackground.css` (или объединить токены дизайн-системы); исправить наезд sticky `.cell-name` на `.cell-num`; задать единую шкалу `z-index` (popover для тостов поверх `<dialog>`); скрывать/закрывать `<dialog>` при входе в киоск; заменить блокирующие `alert()` на `showInAppToast`.

### 4.3 Печать / PDF (`@media print`)
- [x] `css/journalSummary.css:208-242`, `css/journalWorkspace.css:74-114` — применять скрытие контента только при открытой ведомости (`body:has(#journalSummaryModal:not(.hidden)) > :not(#journalSummaryModal)`), снять `overflow: hidden` и ID-переопределения `journalWorkspace.css`, вернуть чёрный текст на белом фоне, добавить `thead { display: table-header-group; } tr { break-inside: avoid; }`, убрать `white-space: nowrap` и `html { background: #102233 }` при печати.

### 4.4 Модульность и лимит 300 строк (`AGENTS.md`)
- [x] Декомпозировать файлы `> 300` строк: `js/state.js` (→ 177 стр., вынесен `js/stateLoaders.js`), `app.js` (→ 260 стр., вынесен `js/tabNav.js`). *(`index.html` ~703 стр. оставлен единым файлом, так как у клиентского PWA нет HTML-бандлера.)*
- [x] При правках разделить файлы на грани лимита (285–298 стр.): `js/journalSummaryView.js` (238 стр., вынесен `js/journalSummaryExport.js`), `js/notifications.js` (191 стр.), `css/base.css` (237 стр., док вынесен в `css/scheduleDock.css`), `js/kioskCards.js` (241 стр.), `js/scheduleView.js` (281 стр.), `js/kioskView.js` (265 стр.), `css/kiosk.css` (293 стр.), `css/history.css` (292 стр.), `css/kioskSchedule.css` (285 стр.).
- [x] Поменять `"orientation": "portrait"` → `"any"` в `manifest.json:7`. *(Файл `public/Расписание_Информатика_51Ф.pdf` является неотслеживаемым пользовательским файлом и оставлен без изменений.)*

---

## Критерии приёмки для каждого этапа

- [x] Все изменённые/новые файлы ≤ 300 строк (`AGENTS.md`, кроме единого `index.html`).
- [x] Проходят `npm run build`, `npm run test:client` (200/200), `npm run test:server` (18/18), `npm run test:parser`, `npm run test:pdf`.
- [x] 100% побайтовое совпадение корня (`index.html`, `manifest.json`, `app.js`, `sw.js`, `styles.css`, `css/`, `js/`) и `public/`.
- [x] Повышена версия `CACHE_NAME` в `sw.js` и `PWA_VERSION` в `js/cacheHelper.js` (`v95`).
- [x] Изменения отправлены в **обе ветки**: `main` и `gh-pages`.
