# График ПВЗ — Telegram Mini App + бот + админка (Supabase)

Внутренний инструмент для сети ПВЗ (WB / Ozon): график смен, зарплата, сотрудники, рассылки, бот в Telegram.
Supabase project ref: `gwkurcwggttztchmhvzy`. Язык интерфейса, комментариев и коммитов: русский.

## Правила работы

- Отвечать коротко и по делу. Подробности только по запросу.
- Делать на совесть: без костылей, думать наперёд, предлагать идеи.
- Пуш в GitHub, SQL-миграции и деплой edge-функций: **сначала спросить разрешение**. Исключение: правки админки для компьютера (`admin.html`, `js/admin-*.js`) пушатся в `main` сразу.
- Параллельно с пушем присылать изменённые файлы в чат (сессия иногда обрывается).
- Репозиторий публичный: секреты (`BOT_TOKEN`, service role, JWT secret) в код не попадают. В `config.js` лежит только публичный anon-ключ.

## Структура

Плоская (README ещё упоминает `web/`, это устарело).

```
index.html            мини-приложение (график, смены, профиль, управление)
admin.html            админка для компьютера
training.html        обучающая игра-симулятор (доступ по таблице training_access)
js/config.js          URL Supabase и функций, anon-ключ
js/api.js             ВСЕ обращения к Supabase (объект Api), сюда добавлять новые запросы
js/app.js             мини-приложение целиком (объект App, ~3400 строк)
js/admin.js           ядро админки (Admin: S, section(), act(), modal, toast)
js/admin-*.js         разделы админки, подключаются через Admin.section / Admin.act
js/month-wheel.js     переключатель месяца «барабаном» (жест и анимация, без данных)
js/sheet-import.js    разбор графика из Excel (см. «Дубли»)
js/schedule-xlsx.js   выгрузка графика в .xlsx в виде рабочего файла (тест: scripts/test-schedule-xlsx.js, нужны пакеты exceljs и xlsx)
js/report-xlsx.js     отчёты в .xlsx (зарплата, смены, месяц, история); копия в _shared/ для отчёта 28-го (тест: scripts/test-report-xlsx.js)
js/pay.js             ЕДИНЫЕ правила оплаты смен, бонусов, тикетов (чистая логика, тесты: scripts/test-pay.js)
js/wish-editor.js     окно отметки дней пожеланий (мини-приложение и админка), стили в css/wish-editor.css
js/pay-editor.js      общий редактор тарифов для админки и мини-приложения: формы, проверки, план изменений (тесты: scripts/test-pay-editor.js)
js/shift-clock.js     фаза смены «сейчас» для карточек (чистая логика, тест: scripts/test-shift-clock.js)
js/payout.js          «Когда выдать зарплату» (чистая логика, тест: scripts/test-payout.js); дни зарплаты повторены в send-reminders
js/acceptance.js      расчёт «Приёмки WB» (чистая логика без DOM и Supabase)
js/tour.js, css/tour.css        туториал (кнопка «Туториал» в профиле): тур с подсветкой, сценарии для сотрудника и админа, песочница
js/xmas-eve.js, css/newyear.css, css/xmas-eve.css      новогодние темы
js/training-3d.js, js/gl3d.js, css/training.css        обучающая игра
sql/schema.sql, setup_extra.sql      база для установки с нуля
sql/migration_*.sql   история изменений БД (уже применены, новые добавлять сюда)
supabase/functions/   edge-функции (Deno/TypeScript)
scripts/              проверки перед коммитом (test-pay.js, check-duplicates.js)
```

## Как это работает

- Вход: `Telegram.WebApp.initData` уходит в функцию `telegram-auth`, она проверяет подпись и выдаёт JWT. Дальше всё через PostgREST с этим JWT, права решает **RLS** (`auth_is_admin()`, `auth_employee_id()`, `auth_active()`).
- Новая таблица или колонка: сразу RLS-политики, проверка через get_advisors после миграции.
- Оплата смены считается по ПВЗ и времени начала (полная / почасовая до и после «вечернего» часа), плюс ручная сумма `shifts.custom_amount`. Параметры хранятся в `pvz` (полная смена, часы работы), `pvz_pay_rules` (фикс. суммы по промежуткам) и `pay_settings` (общие ставки ₽/ч, вечерний час, ставки стажёра).
- Импорт графика: `source='sheet'` помечает смены из импорта, только их импорт вправе удалять.
- Отчёты собираются в `js/report-xlsx.js` и уходят документом в Telegram через `send-file`, а не скачиванием (в WebView скачивание блокируется).

## Edge-функции

| В репозитории | В Supabase | Назначение |
|---|---|---|
| `telegram-auth` | `telegram-auth` | вход, JWT |
| `bot-webhook` (~1900 строк) | `bot-webhook` | бот: личные команды и кнопки, группы (/help, /today, /need, /settings), обработка кнопок рассылок |
| `send-reminders` | `send-reminders` | напоминания о сменах и админам о последней смене перед зарплатой, cron каждые 5 минут |
| `notify-event` | `notify-event` | уведомления о заявках |
| `send-monthly-report` | `send-monthly-report` | Excel-отчёт админам, 28-го числа |
| `broadcast-check` | `broadcast-check` | рассылка «сверьте смены» и обычные рассылки (вызывает админ из приложения) |
| `sync-schedule` | **`dynamic-endpoint`** | автоимпорт графика с Яндекс Диска (cron каждые 30 минут и кнопка «Обновить сейчас») |
| `send-file` | `send-file` | отправка выгрузок (.xlsx) в Telegram документом |

`dynamic-endpoint`, `send-monthly-report`, `send-reminders` и `bot-webhook` в Supabase — обёртки в одну строку: они импортируют код из репозитория по raw-ссылке на конкретный коммит. Чтобы выкатить новую версию: пуш в `main`, затем заменить SHA в обёртке на SHA запушенного коммита (деплой через MCP, только с разрешения; перед этим сверить код по старому SHA с репозиторием, чтобы не затереть правки). Код по ссылке упаковывается в момент деплоя (при запуске GitHub не нужен). У остальных функций не проверял, смотреть через `get_edge_function`.

Все деплоятся с `--no-verify-jwt`. Cron-задачи (pg_cron + pg_net): `chat-tick`, `send-shift-reminders`, `sync-schedule`, `send-monthly-report`, `purge-old-shift-data`, `purge-terminated-employees`.

## База (public, везде RLS)

- Люди и смены: `employees`, `pvz`, `shifts`, `shift_requests`, `availability_wishes`, `wish_months`
- Деньги: `bonuses_fines`, `employee_allowances`, `allowance_types`, `pvz_pay_rules`, `employee_pay_rules`, `pay_settings`, `acceptance_bonuses`, `salary_payouts`
- Автографик: `auto_staff`, `auto_pvz`, `auto_drafts` (только админы; разделы `js/admin-auto.js`, `js/admin-auto-month.js`, расчёт `js/auto-plan.js`, тест `scripts/test-auto-plan.js`)
- Бот и чаты: `help_chats`, `help_requests`, `need_requests`, `broadcasts`, `broadcast_replies`, `schedule_checks`, `schedule_check_replies`, `bot_drafts`, `bot_secrets`, `notification_settings`, `notification_log` (что уже отправлено)
- Импорт: `schedule_sync`, `schedule_sync_links`
- Обучение: `training_access`. Таблицы `quest_*` остались от новогоднего квеста (отключён 27.12.2026, код в истории git)

## Конвенции и подводные камни

- **Кэш:** в `index.html` и `admin.html` у скриптов и стилей стоит `?v=ГГГГММДДбуква`. Менял файл, поднимай версию в html, иначе Telegram отдаст старое.
- **Дубли (копии, проверять скриптами):**
  - отчёты: источник `js/report-xlsx.js`, копия `supabase/functions/_shared/report-xlsx.js`
  - парсер графика: источник `js/sheet-import.js`, копия `supabase/functions/_shared/sheet-import.js` (CLI не пускает импорт за пределы папки функций). Правишь источник, копируешь поверх, запускаешь `node scripts/check-duplicates.js`
  - расчёт оплаты: источник `js/pay.js`, копия логики в `send-monthly-report/index.ts` (отчёт 28-го). Ставки и запасной `FIXED_PAY` сверяет `node scripts/test-pay.js` (падает, если копия разошлась), остальное при правке `pay.js` повторять в отчёте вручную
- Перед коммитом: `node scripts/test-pay.js && node scripts/test-pay-editor.js && node scripts/test-shift-clock.js && node scripts/test-payout.js && node scripts/test-plus.js && node scripts/test-reminders.js && node scripts/test-auto-plan.js && node scripts/check-duplicates.js`.
- Фиксированные суммы за смены по промежуткам живут в БД (`pvz_pay_rules`, миграция `sql/migration_pay_rules_fixed.sql`), админ правит их в админке (Управление ПВЗ → «Фикс. суммы») и в мини-приложении (Управление ПВЗ → карточка «Тариф» ПВЗ); форма и проверки общие, `js/pay-editor.js`. Правило действует для смен с даты `valid_from`; несколько записей на один промежуток = история тарифа. Встроенный `FIXED_PAY` в `js/pay.js` — только запасной вариант на случай, если правила не загрузились: новые тарифы туда не вносить.
- Личные фикс. суммы сотрудника (`employee_pay_rules`, сильнее общего правила ПВЗ, стажёров не касаются) правят админы в форме «Изменить сотрудника» (админка и мини-приложение, сворачиваемый блок «Личные ставки», `PayEditor.personalHtml`); сохраняются вместе с формой. Сотруднику блок не показывается (форму правки видят только админы), но RLS даёт ему читать свои строки: без них мини-приложение не посчитало бы его собственную зарплату.
- Общие ставки (250/200 ₽/ч, вечерний час 17, стажёр 2700/200) живут в `pay_settings` с историей по датам (`sql/migration_pay_settings.sql`): запись действует для смен с `valid_from`, берётся самая поздняя не позже даты смены. Правят админы в админке и в мини-приложении (Управление ПВЗ → «Общие ставки»). Константы `RATE_*`/`TRAINEE_*` в `js/pay.js` и `send-monthly-report` — только значения по умолчанию, если настройки не загрузились; `settingsOn` есть в обоих местах, `test-pay.js` сверяет их поведение.
- **Туториал** (`js/tour.js`): настоящие экраны + подсветка, шаг засчитывается нажатием на подсвеченное. Пока тур идёт, `App.tourEnter` подменяет состояние демо-данными, а `Api` заглушён (чтение отдаёт демо, запись молча успешна), в базу ничего не пишется. Новый экран или кнопка = новый шаг в `SCENARIOS.employee` / `SCENARIOS.admin` (`find` селектор или функция, `click: true` если нужно нажатие, `until` дождаться результата). Ссылка на запуск: `?tour=employee|admin` или Telegram `startapp=tour` / `tour_admin`. Новый метод `Api`, который тур может вызвать, нужно добавить в `installApi`, иначе сработает заглушка по умолчанию. Лишние нажатия не ломают тур: на шагах «Далее» окошко не пропускает нажатия, а если экран всё же ушёл от ожидаемого (`annotate` считает вкладку и шторку для каждого шага из `until`), `syncTo` пересобирает демо-данные и повторяет нажатия предыдущих шагов. Тем же `syncTo` работает кнопка «Назад». Поэтому у каждого шага, который меняет экран нажатием, должен быть `until` (`modalOpen`, `modalClosed` или `tabActive`), иначе ожидаемое состояние посчитается неверно. Тест: прогнать оба тура в Chrome с нажатиями, лишним нажатием и «Назад».
- Время и даты считаем в Europe/Moscow.
- Стиль: чистый JS без сборки, модули как IIFE (`const App = (() => {...})()`), без фреймворков. Новый раздел админки: файл `js/admin-<имя>.js` + `Admin.section(...)` + `<script>` в `admin.html`.
- Новые запросы к БД добавлять в `Api`, а не писать `client.from(...)` по месту.
- Изменения БД: файл `sql/migration_<тема>.sql` в репо, применение через Supabase только после разрешения.
- Деплой фронта: статика из `main` (по README GitHub Pages). Деплой функций: `supabase functions deploy <имя> --no-verify-jwt` или через MCP.
- Таблица `schedule_sync` (одна ссылка) устарела, актуальна `schedule_sync_links` (до 6 ссылок, миграция `sql/migration_schedule_sync_links.sql`).
- Ограничения в README («Известные ограничения») актуальны: нет отказа от подтверждённой смены самим сотрудником, пересечения смен человека на разных ПВЗ только показываются (RPC `shift_overlaps`: алерт бота при автоимпорте, пометка в админке и в приложении), но не блокируются.
