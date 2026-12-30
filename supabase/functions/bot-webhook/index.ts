// deno-lint-ignore-file no-explicit-any
// supabase/functions/bot-webhook/index.ts
//
// Обрабатывает апдейты от Telegram (устанавливается как webhook бота).
// /start    — кнопка запуска мини-приложения (+ кнопка «График в чате»; админам — «Админка»).
// /admin    — (админы) закрепляет в чате сообщение с кнопкой «Открыть» (админка для компьютера, admin.html).
// /schedule — график прямо в чате: Сегодня / Завтра / Неделя (все ПВЗ или один)
//             и «Мои смены» с листанием по неделям. Сообщение редактируется на месте.
// В группах: /help <текст> (+фото) — бот заменяет сообщение на «Помогите пожалуйста найти <текст>»
//             и упоминает людей с доступом к камерам (employees.camera_access). Работает только
//             в чатах из таблицы help_chats; админ включает чат командой /help_here.
//             Всё остальное в группах бот игнорирует.
//             /help сам определяет ПВЗ (по названию в тексте, иначе по сегодняшней смене) и зовёт только тех,
//             кому это нужно (employees.help_pvz_ids); под сообщением кнопки «Смотрю» / «Нашли».
//             /today [ПВЗ] — кто сегодня на смене; /need <ПВЗ> <дата> [время] — «нужен человек», кнопка «Беру»;
//             /settings (админы) — включение команд, утреннее объявление, кого звать — всё кнопками.
//             Cron раз в 5 минут вызывает эту функцию с заголовком x-tick-secret (ключ из таблицы bot_secrets):
//             утреннее объявление и напоминание по /help, если никто не откликнулся.
//
// Секреты: BOT_TOKEN, WEBAPP_URL (ссылка на GitHub Pages/Vercel с фронтом)
// Необязательные: APP_TZ (часовой пояс, по умолчанию Europe/Moscow),
//                 WEBHOOK_SECRET (если задан — проверяется секрет вебхука Telegram)
// SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY Supabase подставляет сам.

const BOT_TOKEN = Deno.env.get("BOT_TOKEN")!;
const WEBAPP_URL = Deno.env.get("WEBAPP_URL")!;
// Страница админки для компьютера (admin.html рядом с index.html). Можно переопределить секретом ADMIN_URL.
const ADMIN_URL = Deno.env.get("ADMIN_URL") ?? new URL("admin.html", WEBAPP_URL).toString();
// Страница обучающей игры (training.html рядом с index.html). Можно переопределить секретом TRAINING_URL.
const TRAINING_URL = Deno.env.get("TRAINING_URL") ?? new URL("training.html", WEBAPP_URL).toString();
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TZ = Deno.env.get("APP_TZ") ?? "Europe/Moscow";
const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET");
const API = `https://api.telegram.org/bot${BOT_TOKEN}`;

const WEEKDAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const PERIOD_TITLES: Record<string, string> = { "0": "Сегодня", "1": "Завтра", "w": "Неделя" };
const MAX_LEN = 3800; // лимит Telegram 4096, оставляем запас
// Статусы смен, которые не показываем в графике (значения status пока не проверены).
const HIDE_STATUSES: string[] = [];

const MENU_TEXT = "📋 <b>График ПВЗ</b>\nВыберите, что показать:";
const MAIN_KB = {
  inline_keyboard: [
    [
      { text: "📅 Сегодня", callback_data: "p:0" },
      { text: "Завтра", callback_data: "p:1" },
      { text: "Неделя", callback_data: "p:w" },
    ],
    [{ text: "🧑 Мои смены", callback_data: "my:0" }],
  ],
};

// Постоянные кнопки под полем ввода (появляются после /start и остаются всегда).
const BTN_SCHEDULE = "📋 График";
const BTN_MY = "🧑 Мои смены";
const BTN_SEEN = "🕒 Последний вход"; // только для админов
const BTN_LOST = "🔎 Потеряшки"; // только для админов
const BTN_BCAST = "📢 Рассылка"; // только для админов
const BTN_TRAIN = "🎓 Обучение"; // только у тех, кому выдан доступ (таблица training_access)
const BTN_ADMIN = "🖥 Админка"; // только для админов; открывает сообщение с инлайн-кнопкой (из кнопки клавиатуры Telegram не передаёт данные для входа)
const REPLY_KB = {
  keyboard: [[{ text: BTN_SCHEDULE }, { text: BTN_MY }]],
  resize_keyboard: true,
  is_persistent: true,
};
const REPLY_KB_ADMIN = {
  keyboard: [[{ text: BTN_SCHEDULE }, { text: BTN_MY }], [{ text: BTN_SEEN }, { text: BTN_LOST }], [{ text: BTN_BCAST }, { text: BTN_ADMIN }]],
  resize_keyboard: true,
  is_persistent: true,
};
// Клавиатура под полем ввода; кнопка «Обучение» добавляется тем, у кого есть доступ.
const replyKb = (isAdmin: boolean, training: boolean) => {
  const base = isAdmin ? REPLY_KB_ADMIN : REPLY_KB;
  return training ? { ...base, keyboard: [...base.keyboard, [{ text: BTN_TRAIN }]] } : base;
};
// Инлайн-меню: у админов добавляется кнопка «Последний вход».
const mainKb = (isAdmin: boolean) =>
  isAdmin
    ? { inline_keyboard: [...MAIN_KB.inline_keyboard, [{ text: BTN_SEEN, callback_data: "seen" }, { text: BTN_LOST, callback_data: "lost:14" }], [{ text: BTN_BCAST, callback_data: "bc:new" }]] }
    : MAIN_KB;
const NO_ACCESS_TEXT = "Нет доступа. Откройте приложение через /start и дождитесь подтверждения администратора.";

// ---------- Telegram ----------

async function sendMessage(chatId: number, text: string, extra: Record<string, unknown> = {}) {
  await fetch(`${API}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...extra,
    }),
  });
}

async function tg(method: string, payload: Record<string, unknown>) {
  const r = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!r.ok) console.error(method, r.status, await r.text());
}

async function tgJson(method: string, payload: Record<string, unknown>): Promise<any> {
  try {
    const r = await fetch(`${API}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = await r.json();
    if (!j.ok) console.error(method, JSON.stringify(j));
    return j;
  } catch (e) {
    console.error(method, e);
    return { ok: false };
  }
}

async function edit(chatId: number, messageId: number, text: string, kb?: unknown) {
  await tg("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(kb ? { reply_markup: kb } : {}),
  });
}

// Если текст не влезает в одно сообщение: первый кусок правим на месте,
// остальные шлём новыми, кнопки навигации — под последним.
async function showChunks(chatId: number, messageId: number, chunks: string[], kb: unknown) {
  if (chunks.length === 1) {
    await edit(chatId, messageId, chunks[0], kb);
    return;
  }
  await edit(chatId, messageId, chunks[0]);
  for (let i = 1; i < chunks.length; i++) {
    await sendMessage(chatId, chunks[i], i === chunks.length - 1 ? { reply_markup: kb } : {});
  }
}

// ---------- База (PostgREST, service role) ----------

async function db(path: string): Promise<any[]> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  if (!r.ok) throw new Error(`db ${r.status}: ${await r.text()}`);
  return await r.json();
}

async function getEmployee(tgId: number) {
  if (!Number.isInteger(tgId)) return null;
  const rows = await db(`employees?select=id,full_name,is_admin,camera_access&tg_id=eq.${tgId}&is_active=eq.true&limit=1`);
  return rows[0] ?? null;
}

// Есть ли у человека доступ к обучению. Если таблицы training_access ещё нет или запрос упал, считаем, что доступа нет.
async function hasTraining(tgId: number): Promise<boolean> {
  if (!Number.isInteger(tgId)) return false;
  try {
    const rows = await db(`employees?select=id,training_access!inner(employee_id)&tg_id=eq.${tgId}&is_active=eq.true&limit=1`);
    return rows.length > 0;
  } catch (_) {
    return false;
  }
}

// Помечаем время последней активности сотрудника в боте (если поля last_seen_at ещё нет — ошибка игнорируется).
async function touchSeen(tgId: number) {
  if (!Number.isInteger(tgId)) return;
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/employees?tg_id=eq.${tgId}`, {
      method: "PATCH",
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ last_seen_at: new Date().toISOString() }),
    });
  } catch (e) {
    console.error("touchSeen", e);
  }
}

// Человек сменил (или убрал) @username — обновляем по tg_id. Запись меняется, только если ник другой.
async function syncUsername(from: any) {
  if (!from || from.is_bot || !Number.isInteger(from.id)) return;
  const u: string | null = from.username ?? null;
  const changed = u ? `or=(tg_username.is.null,tg_username.neq.${encodeURIComponent(u)})` : "tg_username=not.is.null";
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/employees?tg_id=eq.${from.id}&${changed}`, {
      method: "PATCH",
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ tg_username: u }),
    });
    if (!r.ok) console.error("syncUsername", r.status, await r.text());
  } catch (e) {
    console.error("syncUsername", e);
  }
}

async function loadPvz(onlyActive = true) {
  const filter = onlyActive ? "&is_active=eq.true" : "";
  return await db(`pvz?select=id,name,marketplace,sort_order,default_start_time,default_end_time${filter}&order=sort_order.asc`);
}

// ---------- Даты (считаем в часовом поясе TZ, а не в UTC сервера) ----------

function todayYmd(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(new Date());
}
function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function weekdayOf(ymd: string): number {
  return new Date(`${ymd}T00:00:00Z`).getUTCDay();
}
function mondayOf(ymd: string): string {
  return addDays(ymd, -((weekdayOf(ymd) + 6) % 7));
}
function fmtDay(ymd: string): string {
  const [, m, d] = ymd.split("-");
  return `${WEEKDAYS[weekdayOf(ymd)]} ${d}.${m}`;
}
function fmtShort(ymd: string): string {
  const [, m, d] = ymd.split("-");
  return `${d}.${m}`;
}
const hhmm = (t: string | null) => (t ?? "").slice(0, 5);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ---------- Графики ----------

function splitBlocks(header: string, blocks: string[]): string[] {
  const chunks: string[] = [];
  let cur = header;
  for (const b of blocks) {
    if (cur.length + b.length + 2 > MAX_LEN) {
      chunks.push(cur);
      cur = b;
    } else {
      cur += "\n\n" + b;
    }
  }
  chunks.push(cur);
  return chunks;
}

// Имя сотрудника как ссылка на его профиль в Telegram.
// Есть username — ссылка t.me (открывается у всех). Нет — ссылка по id
// (откроется, только если Telegram «знает» этого человека у смотрящего).
function nameLink(e: any): string {
  const name = esc(e.full_name ?? "—");
  const uname = String(e.tg_username ?? "").replace(/^@/, "");
  if (/^[A-Za-z0-9_]{4,32}$/.test(uname)) return `<a href="https://t.me/${uname}">${name}</a>`;
  const id = Number(e.tg_id);
  if (Number.isInteger(id) && id > 0) return `<a href="tg://user?id=${id}">${name}</a>`;
  return name;
}

// «Имя?» (ждём отмашки); отметки «+» и «*» только для админов и в эти списки не выводятся
const nameMark = (s: any) => (s.status === "tentative" ? "?" : "");
const shiftTime = (s: any) => (s.no_time ? "без времени" : `${hhmm(s.start_time)}–${hhmm(s.end_time)}`);

function shiftLine(s: any, names: Map<string, string>): string {
  // names хранит уже готовый HTML (имя со ссылкой), повторно экранировать нельзя
  const who = s.employee_id ? (names.get(s.employee_id) ?? "—") : "<i>свободна</i>";
  return `• ${shiftTime(s)} — ${who}${nameMark(s)}`;
}

// Сокращённые дни (short_days): показываем ранний конец смены, саму смену и оплату не меняем
async function loadShortDays(from: string): Promise<Map<string, string>> {
  const rows = await db(`short_days?select=day,close_time&day=gte.${from}`).catch(() => []);
  return new Map(rows.map((r: any) => [r.day, hhmm(r.close_time)]));
}
const clipShift = (s: any, short: Map<string, string>) => {
  const close = short.get(s.shift_date);
  return close && close < hhmm(s.end_time) && hhmm(s.start_time) < close ? { ...s, end_time: close } : s;
};

async function buildSchedule(period: string, pvzId: string, plain = false, onlyIds?: string[]): Promise<string[]> {
  const today = todayYmd();
  let from = today;
  let to = today;
  if (period === "1") {
    from = to = addDays(today, 1);
  } else if (period === "w") {
    to = addDays(today, 6);
  }
  const title = PERIOD_TITLES[period];

  const pvzList = await loadPvz();
  const selected = onlyIds
    ? pvzList.filter((p: any) => onlyIds.includes(p.id))
    : pvzId === "a" ? pvzList : pvzList.filter((p: any) => p.id === pvzId);

  let q =
    `shifts?select=shift_date,start_time,end_time,status,pvz_id,employee_id,no_time` +
    `&shift_date=gte.${from}&shift_date=lte.${to}&order=shift_date.asc,start_time.asc`;
  if (onlyIds) q += `&pvz_id=in.(${onlyIds.join(",")})`;
  else if (pvzId !== "a") q += `&pvz_id=eq.${pvzId}`;

  const [shifts, emps, short] = await Promise.all([db(q), db("employees?select=id,full_name,tg_id,tg_username"), loadShortDays(from)]);
  // plain: просто имена без ссылок — в группе ссылки tg://user?id= упоминают людей и шлют им уведомление
  const names = new Map<string, string>(emps.map((e: any) => [e.id, plain ? esc(e.full_name ?? "—") : nameLink(e)]));
  const visible = shifts.filter((s: any) => !HIDE_STATUSES.includes(s.status ?? "")).map((s: any) => clipShift(s, short));

  const range = from === to ? `${title}, ${fmtDay(from)}` : `${title}: ${fmtDay(from)} – ${fmtDay(to)}`;
  let header = `📅 <b>${range}</b>`;
  if (pvzId !== "a") header += `\n${mpDot(selected[0])} ${esc(selected[0]?.name ?? "ПВЗ")}`;

  for (const [day, close] of short) if (day >= from && day <= to) header += `\n⏰ <b>${fmtDay(day)} все пункты работают до ${close}</b>`;

  const blocks: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const day = visible.filter((s: any) => s.shift_date === date);
    const lines: string[] = [];
    if (pvzId === "a") {
      for (const p of selected) {
        const ps = day.filter((s: any) => s.pvz_id === p.id);
        if (!ps.length) continue;
        lines.push(`${mpDot(p)} <b>${esc(p.name)}</b>${mpSuffix(p)}`);
        for (const s of ps) lines.push(shiftLine(s, names));
      }
    } else {
      for (const s of day) lines.push(shiftLine(s, names));
    }
    const body = lines.length ? lines.join("\n") : "<i>смен нет</i>";
    blocks.push(from === to ? body : `<b>${fmtDay(date)}</b>\n${body}`);
  }
  return splitBlocks(header, blocks);
}

// площадку дописываем, только если её нет в самом названии («Тургенева WB» — без «(wb)»)
const mpSuffix = (p: any) =>
  p.marketplace && !String(p.name).toLowerCase().includes(String(p.marketplace).toLowerCase()) ? ` (${esc(p.marketplace)})` : "";

// кружок по площадке: Ozon — синий, WB — фиолетово-розовый
const mpDot = (p: any) => {
  const m = String(p?.marketplace ?? "").toLowerCase();
  return m === "ozon" ? "🔵" : m === "wb" ? "🟣" : "⚪";
};

// Ответ на вопрос о смене «?»: «tc:y:<id>» / «tc:n:<id>». Саму смену не меняем: источник правды — таблица,
// поэтому ответ сохраняем и отправляем админам, чтобы они поправили файл.
async function handleShiftConfirm(data: string, emp: any, chatId: number, messageId: number) {
  const [, a, id] = data.split(":");
  const answer = a === "y" ? "yes" : "no";
  const rows = await dbReq("PATCH", `shifts?id=eq.${id}&employee_id=eq.${emp.id}&status=eq.tentative`, {
    confirm_answer: answer, confirm_answered_at: new Date().toISOString(),
  });
  if (!rows?.length) {
    await edit(chatId, messageId, "Эта смена уже изменилась — загляните в график.");
    return;
  }
  const s = rows[0];
  const pvz = (await loadPvz(false)).find((p: any) => p.id === s.pvz_id);
  const when = `${fmtDay(s.shift_date)}, ${esc(pvz?.name ?? "ПВЗ")}${s.no_time ? "" : `, ${shiftTime(s)}`}`;
  const yes = answer === "yes";
  await edit(chatId, messageId, `${yes ? "✅ Записано: вы выйдете" : "✖ Записано: не сможете"}\n${when}\n\nАдмины получили ответ.`);
  const admins = await db("employees?select=tg_id&is_admin=eq.true&is_active=eq.true&tg_id=gt.0");
  for (const adm of admins) {
    await sendMessage(adm.tg_id, `${yes ? "✅" : "❌"} <b>${esc(emp.full_name)}</b> ${yes ? "выйдет" : "не сможет выйти"}\n${when}\n\nПоправьте в таблице: ${yes ? "уберите «?»" : "уберите или замените имя"}.`);
  }
}

async function buildMy(empId: string, offset: number) {
  const mon = addDays(mondayOf(todayYmd()), offset * 7);
  const sun = addDays(mon, 6);

  const [shifts, pvzList, short] = await Promise.all([
    db(
      `shifts?select=shift_date,start_time,end_time,status,pvz_id,no_time&employee_id=eq.${empId}` +
        `&shift_date=gte.${mon}&shift_date=lte.${sun}&order=shift_date.asc,start_time.asc`,
    ),
    loadPvz(false),
    loadShortDays(mon),
  ]);
  const pvzNames = new Map<string, string>(pvzList.map((p: any) => [p.id, p.name]));
  const visible = shifts.filter((s: any) => !HIDE_STATUSES.includes(s.status ?? "")).map((s: any) => clipShift(s, short));

  let text = `🧑 <b>Мои смены</b>\n${fmtShort(mon)} – ${fmtShort(sun)}${offset === 0 ? " (эта неделя)" : ""}\n\n`;
  text += visible.length
    ? visible
      .map((s: any) =>
        `<b>${fmtDay(s.shift_date)}</b> — ${esc(pvzNames.get(s.pvz_id) ?? "ПВЗ")}, ${shiftTime(s)}${nameMark(s) ? " " + nameMark(s) : ""}`
      )
      .join("\n")
    : "<i>Смен на этой неделе нет.</i>";

  const kb = {
    inline_keyboard: [
      [
        { text: "← Пред. неделя", callback_data: `my:${offset - 1}` },
        { text: "След. неделя →", callback_data: `my:${offset + 1}` },
      ],
      [{ text: "← Меню", callback_data: "m" }],
    ],
  };
  return { text, kb };
}

function fmtSeen(iso: string): string {
  const d = new Date(iso);
  const ymd = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(d);
  const time = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(d);
  const today = todayYmd();
  if (ymd === today) return `сегодня в ${time}`;
  if (ymd === addDays(today, -1)) return `вчера в ${time}`;
  return `${ymd.slice(8, 10)}.${ymd.slice(5, 7)} в ${time}`;
}

// Список «кто когда последний раз заходил» (для админов): свежие сверху.
async function buildSeen(): Promise<string[]> {
  const rows = await db(
    "employees?select=full_name,real_name,tg_username,tg_id,last_seen_at&is_active=eq.true&order=last_seen_at.desc.nullslast,full_name.asc&limit=300",
  );
  const label = (e: any) => nameLink({ ...e, full_name: e.real_name || e.full_name });
  const seen = rows.filter((e) => e.last_seen_at);
  const unknown = rows.filter((e) => !e.last_seen_at && Number(e.tg_id) > 0);
  const never = rows.filter((e) => !e.last_seen_at && !(Number(e.tg_id) > 0));

  const lines: string[] = ["🕒 <b>Последний вход</b>", ""];
  for (const e of seen) lines.push(`• ${label(e)} — ${fmtSeen(e.last_seen_at)}`);
  if (!seen.length) lines.push("<i>Пока никто не заходил после включения учёта.</i>");
  if (unknown.length) {
    lines.push("", "<b>Нет данных</b> (заходили раньше, чем появился учёт):");
    for (const e of unknown) lines.push(`• ${label(e)}`);
  }
  if (never.length) {
    lines.push("", "<b>Ещё не открывали бота:</b>");
    for (const e of never) lines.push(`• ${label(e)}`);
  }

  const chunks: string[] = [];
  let cur = "";
  for (const l of lines) {
    if (cur && cur.length + l.length + 1 > MAX_LEN) {
      chunks.push(cur);
      cur = l;
    } else {
      cur = cur ? cur + "\n" + l : l;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

// «Потеряшки» (для админов): кто давно не выходил на смены. Порог в днях зашит в callback_data и меняется кнопками.
const LOST_DEFAULT_DAYS = 14;
const LOST_MAX_DAYS = 365;

function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86400000);
}

async function buildLost(days: number): Promise<{ chunks: string[]; kb: unknown }> {
  const today = todayYmd();
  const [emps, shifts] = await Promise.all([
    db("employees?select=id,full_name,real_name,tg_username,tg_id,position&is_active=eq.true&order=full_name.asc&limit=300"),
    db("shifts?select=employee_id,shift_date&employee_id=not.is.null&status=in.(assigned,confirmed)&order=shift_date.desc&limit=10000"),
  ]);
  const last = new Map<string, string>(); // последняя прошедшая смена
  const upcoming = new Set<string>(); // есть смена сегодня или позже
  for (const s of shifts) {
    if (s.shift_date >= today) upcoming.add(s.employee_id);
    else if (!last.has(s.employee_id)) last.set(s.employee_id, s.shift_date); // отсортировано по убыванию
  }
  const label = (e: any) => nameLink({ ...e, full_name: e.real_name || e.full_name });
  const lost: { e: any; gap: number; date: string }[] = [];
  const noShifts: any[] = [];
  for (const e of emps) {
    if (/^начальник/i.test(String(e.position || "").trim())) continue; // начальники в потеряшки не попадают
    if (upcoming.has(e.id)) continue; // скоро выйдет — не потеряшка
    const d = last.get(e.id);
    if (!d) noShifts.push(e);
    else if (daysBetween(d, today) >= days) lost.push({ e, gap: daysBetween(d, today), date: d });
  }
  lost.sort((a, b) => b.gap - a.gap);

  const lines: string[] = [`🔎 <b>Потеряшки</b> — без смен ${days}+ дн.`, ""];
  for (const l of lost) lines.push(`• ${label(l.e)} — ${l.gap} дн. (последняя ${fmtShort(l.date)})`);
  if (!lost.length) lines.push("<i>Таких нет 🎉</i>");
  if (noShifts.length) {
    lines.push("", "<b>Нет смен в графике:</b>");
    for (const e of noShifts) lines.push(`• ${label(e)}`);
  }
  lines.push("", "<i>Кто уже стоит в графике на сегодня или позже — не показан.</i>");

  const chunks: string[] = [];
  let cur = "";
  for (const l of lines) {
    if (cur && cur.length + l.length + 1 > MAX_LEN) {
      chunks.push(cur);
      cur = l;
    } else {
      cur = cur ? cur + "\n" + l : l;
    }
  }
  if (cur) chunks.push(cur);

  const mk = (n: number) => `lost:${Math.min(LOST_MAX_DAYS, Math.max(1, n))}`;
  const preset = (n: number) => ({ text: n === days ? `• ${n} •` : `${n}`, callback_data: mk(n) });
  const kb = {
    inline_keyboard: [
      [preset(7), preset(14), preset(21), preset(30)],
      [
        { text: "−1 дн.", callback_data: mk(days - 1) },
        { text: "+1 дн.", callback_data: mk(days + 1) },
        { text: "−7", callback_data: mk(days - 7) },
        { text: "+7", callback_data: mk(days + 7) },
      ],
      [{ text: "← Меню", callback_data: "m" }],
    ],
  };
  return { chunks, kb };
}

async function pvzKeyboard(period: string) {
  const pvz = await loadPvz();
  const rows: any[][] = [[{ text: "🏬 Все ПВЗ", callback_data: `s:${period}:a` }]];
  for (let i = 0; i < pvz.length; i += 2) {
    rows.push(pvz.slice(i, i + 2).map((p: any) => ({ text: p.name, callback_data: `s:${period}:${p.id}` })));
  }
  rows.push([{ text: "← Меню", callback_data: "m" }]);
  return { inline_keyboard: rows };
}

// ---------- Нажатия кнопок ----------

async function handleCallback(cb: any) {
  const data: string = cb.data ?? "";
  const chatId: number | undefined = cb.message?.chat?.id;
  const messageId: number | undefined = cb.message?.message_id;

  // «Я здесь» в рабочем чате: нажимают и те, кого ещё нет в боте, поэтому до проверки доступа
  if (data.startsWith("roll:") && chatId) {
    try {
      await handleRollPress(cb, chatId);
    } catch (e) {
      console.error("roll press", e);
      await tg("answerCallbackQuery", { callback_query_id: cb.id, text: "Не получилось, нажмите ещё раз", show_alert: true });
    }
    return;
  }

  const emp = await getEmployee(cb.from?.id);
  if (!emp || !chatId || !messageId) {
    await tg("answerCallbackQuery", { callback_query_id: cb.id, text: "Нет доступа", show_alert: true });
    return;
  }
  // кнопки рабочего чата (/help, /need, /settings) сами отвечают на нажатие
  try {
    if (await handleToolsCallback(cb, emp)) {
      await touchSeen(cb.from?.id);
      return;
    }
  } catch (e) {
    console.error("tools callback error", e);
    await tg("answerCallbackQuery", { callback_query_id: cb.id, text: "Что-то пошло не так, попробуйте ещё раз", show_alert: true });
    return;
  }
  await tg("answerCallbackQuery", { callback_query_id: cb.id });
  await touchSeen(cb.from?.id);

  try {
    if (data.startsWith("tc:")) {
      await handleShiftConfirm(data, emp, chatId, messageId);
      return;
    }
    if (data.startsWith("bc:")) {
      try {
        await handleBroadcastCallback(cb, emp, chatId, messageId);
      } catch (e) {
        console.error("broadcast callback error", e);
        await sendMessage(chatId, "⚠️ Не получилось выполнить действие с рассылкой. Попробуйте ещё раз или начните заново: «📢 Рассылка».");
      }
      return;
    }
    if (data === "n") {
      await sendMessage(chatId, MENU_TEXT, { reply_markup: mainKb(!!emp.is_admin) });
      return;
    }
    if (data === "m") {
      await edit(chatId, messageId, MENU_TEXT, mainKb(!!emp.is_admin));
      return;
    }
    if (data === "seen") {
      if (!emp.is_admin) return;
      for (const chunk of await buildSeen()) await sendMessage(chatId, chunk);
      return;
    }
    const lostM = data.match(/^lost:(\d{1,3})$/);
    if (lostM) {
      if (!emp.is_admin) return;
      const days = Math.min(LOST_MAX_DAYS, Math.max(1, Number(lostM[1])));
      const r = await buildLost(days);
      await showChunks(chatId, messageId, r.chunks, r.kb);
      return;
    }

    // «Всё в порядке» под рассылкой «сверьте смены» (рассылает функция broadcast-check)
    const chk = data.match(/^chk:([0-9a-fA-F-]{36})$/);
    if (chk) {
      const r = await fetch(
        `${SUPABASE_URL}/rest/v1/schedule_check_replies?check_id=eq.${chk[1]}&employee_id=eq.${emp.id}`,
        {
          method: "PATCH",
          headers: {
            apikey: SERVICE_KEY,
            Authorization: `Bearer ${SERVICE_KEY}`,
            "Content-Type": "application/json",
            Prefer: "return=representation",
          },
          body: JSON.stringify({ status: "ok", confirmed_at: new Date().toISOString() }),
        },
      );
      const rows = r.ok ? await r.json() : [];
      if (rows.length) {
        await tg("editMessageText", {
          chat_id: chatId,
          message_id: messageId,
          text: `${cb.message?.text ?? ""}\n\n✅ Отмечено, спасибо!`,
          link_preview_options: { is_disabled: true },
          reply_markup: { inline_keyboard: [] },
        });
      }
      return;
    }

    const p = data.match(/^p:(0|1|w)$/);
    if (p) {
      await edit(chatId, messageId, `Выберите ПВЗ (${PERIOD_TITLES[p[1]].toLowerCase()}):`, await pvzKeyboard(p[1]));
      return;
    }

    const s = data.match(/^s:(0|1|w):(a|[0-9a-fA-F-]{36})$/);
    if (s) {
      const chunks = await buildSchedule(s[1], s[2]);
      await showChunks(chatId, messageId, chunks, {
        inline_keyboard: [
          [{ text: "← Другой ПВЗ", callback_data: `p:${s[1]}` }],
          [{ text: "← Меню", callback_data: "m" }],
        ],
      });
      return;
    }

    const my = data.match(/^my:(-?\d{1,2})$/);
    if (my) {
      const { text, kb } = await buildMy(emp.id, Number(my[1]));
      await edit(chatId, messageId, text, kb);
      return;
    }
  } catch (e) {
    console.error("callback error", e);
    await sendMessage(chatId, "⚠️ Не удалось загрузить график. Попробуйте ещё раз чуть позже.");
  }
}

// ---------- Рабочий чат: /help, /today, /need, /settings ----------
//
// Включение чата: админ пишет /help_here. Дальше всё настраивается кнопками командой /settings (только админы):
// какие команды работают, время утреннего объявления, через сколько напомнить по /help, кого звать на каких ПВЗ.

const RE_HELP_HERE = /^\/(?:help_here|помогите_здесь)(?:@\w+)?(?:\s|$)/i;
const RE_HELP = /^\/(?:help|помогите)(?:@\w+)?(?:\s+([\s\S]*))?$/i;
const RE_TODAY = /^\/(?:today|сегодня)(?:@\w+)?(?:\s+([\s\S]*))?$/i;
const RE_NEED = /^\/(?:need|нужен)(?:@\w+)?(?:\s+([\s\S]*))?$/i;
const RE_SETTINGS = /^\/(?:settings|настройки)(?:@\w+)?(?:\s|$)/i;

const toMin = (t: string | null) => {
  const [h, m] = String(t ?? "0:0").slice(0, 5).split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
function nowMinutes(): number {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  const [h, m] = p.split(":").map(Number);
  return (h % 24) * 60 + m;
}
const pad2 = (n: number) => String(n).padStart(2, "0");

async function dbReq(method: string, path: string, body?: unknown): Promise<any[]> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`db ${method} ${path} ${r.status}: ${await r.text()}`);
  const t = await r.text();
  return t ? JSON.parse(t) : [];
}

async function botCanDelete(chatId: number): Promise<boolean> {
  const me = await tgJson("getMe", {});
  const id = me?.result?.id;
  if (!id) return false;
  const cm = await tgJson("getChatMember", { chat_id: chatId, user_id: id });
  const r = cm?.result;
  return r?.status === "creator" || (r?.status === "administrator" && r?.can_delete_messages === true);
}

async function getChat(chatId: number): Promise<any | null> {
  const rows = await db(`help_chats?select=*&chat_id=eq.${chatId}&limit=1`);
  return rows[0] ?? null;
}

// Меню команд (кнопка «/» в чате) показывает только включённые команды.
async function refreshCommands(chatId: number, c: any) {
  const commands: { command: string; description: string }[] = [];
  if (c.help_on) commands.push({ command: "help", description: "Позвать тех, кто смотрит камеры" });
  if (c.today_on) commands.push({ command: "today", description: "Кто сегодня на смене" });
  if (c.need_on) commands.push({ command: "need", description: "Нужен человек на смену" });
  await tgJson("setMyCommands", { commands, scope: { type: "chat", chat_id: chatId } });
}

// ---------- Определение ПВЗ по тексту ----------

const WB_WORDS = ["wb", "вб", "wildberries"];
const OZON_WORDS = ["ozon", "озон"];
const normText = (s: string) => s.toLowerCase().replace(/ё/g, "е");
const wordsOf = (s: string) => normText(s).split(/[^а-яa-z0-9]+/).filter(Boolean);

// Разговорные названия: слово из чата → как пункт называется в базе
const PVZ_ALIASES: [RegExp, string][] = [
  [/^некр$/, "некрасовский"],
  [/^тург/, "тургенева"],
  [/^ярик/, "ярославский"],
];
const pvzWords = (text: string) =>
  wordsOf(normText(text).replace(/(ярик|ярослав[а-я]*)(?=\d)/g, "$1 ")) // «ярик4» → «ярик 4»
    .map((w) => PVZ_ALIASES.find(([re]) => re.test(w))?.[1] ?? w);

// Ищет ПВЗ по названию в тексте: «Тургенева», «ярославка 1 озон». Пустой результат — не нашли.
function matchPvz(text: string, pvzList: any[]): any[] {
  const words = pvzWords(text);
  if (!words.length) return [];
  const wantWb = words.some((w) => WB_WORDS.includes(w) || w.startsWith("вайлд"));
  const wantOzon = words.some((w) => OZON_WORDS.includes(w) || w.startsWith("озон"));
  const present = new Set(words.filter((w) => /^\d+$/.test(w)));

  let cand = pvzList.filter((p) => {
    const pw = wordsOf(p.name ?? "");
    const stems = pw.filter((w) => /[а-яa-z]/.test(w) && w.length >= 4 && !WB_WORDS.includes(w) && !OZON_WORDS.includes(w))
      .map((w) => w.slice(0, 5));
    return stems.length > 0 && stems.every((s) => words.some((w) => w.startsWith(s)));
  });
  // цифры в названии («Ярославский 1») сужают выбор, если названы в тексте
  const byNum = cand.filter((p) => wordsOf(p.name ?? "").some((w) => /^\d+$/.test(w) && present.has(w)));
  if (byNum.length) cand = byNum;
  // WB / Ozon сужают выбор, если названы (оба или ни одного — не сужаем)
  if (wantWb !== wantOzon) {
    const mp = wantWb ? "wb" : "ozon";
    const byMp = cand.filter((p) => p.marketplace === mp);
    if (byMp.length) cand = byMp;
  }
  return cand;
}

async function pvzOfEmployeeToday(empId: string): Promise<string[]> {
  const rows = await db(`shifts?select=pvz_id&employee_id=eq.${empId}&shift_date=eq.${todayYmd()}`);
  return [...new Set(rows.map((r: any) => r.pvz_id))] as string[];
}

// Кого звать: если ПВЗ известен — только тех, у кого в help_pvz_ids этот ПВЗ (или не задано = все).
function scopeTargets(people: any[], pvzIds: string[] | null): any[] {
  if (!pvzIds?.length) return people;
  return people.filter((e) => !e.help_pvz_ids?.length || e.help_pvz_ids.some((id: string) => pvzIds.includes(id)));
}

// ---------- /help ----------

// Всё, что нужно, чтобы опубликовать запрос помощи сразу или после ответа «какой пункт»
type HelpDraft = {
  chatId: number; threadId: number | null; sourceId: number; replaceable: boolean;
  senderId: string; senderTgId: number; senderName: string; note: string; photo: string | null;
};

function renderHelp(r: any): string {
  let t = r.body;
  const w = r.watchers ?? [];
  if (w.length) t += `\n\n👀 <b>Смотрят:</b> ${w.map((x: any) => esc(x.name)).join(", ")}`;
  if (r.status === "found") t += `\n\n✅ <b>Нашли</b>`;
  return t;
}
const helpKb = (id: string) => ({
  inline_keyboard: [[
    { text: "👀 Смотрю", callback_data: `hw:${id}` },
    { text: "✅ Нашли", callback_data: `hf:${id}` },
  ]],
});
async function editHelp(r: any) {
  const reply_markup = r.status === "found" ? { inline_keyboard: [] } : helpKb(r.id);
  if (r.is_photo) {
    await tg("editMessageCaption", { chat_id: r.chat_id, message_id: r.message_id, caption: renderHelp(r), parse_mode: "HTML", reply_markup });
  } else {
    await tg("editMessageText", {
      chat_id: r.chat_id,
      message_id: r.message_id,
      text: renderHelp(r),
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup,
    });
  }
}

async function handleHelp(msg: any, chat: any, arg: string | undefined) {
  const sender = await getEmployee(msg.from?.id);
  if (!sender) return; // только сотрудники

  const note = (arg ?? "").trim().slice(0, 300);
  const photo: string | undefined = msg.photo?.length ? msg.photo[msg.photo.length - 1].file_id : undefined;
  const req: HelpDraft = {
    chatId: msg.chat.id,
    threadId: msg.is_topic_message ? msg.message_thread_id : null,
    sourceId: msg.message_id,
    // исходное сообщение можно заменить своим, только если в нём нет ничего, кроме текста или фото
    replaceable: !!photo || (!!msg.text && !msg.photo && !msg.video && !msg.document && !msg.animation),
    senderId: sender.id,
    senderTgId: msg.from.id,
    senderName: sender.full_name ?? "—",
    note,
    photo: photo ?? null,
  };

  // ПВЗ: сначала по названию в тексте, иначе по сегодняшней смене отправителя, иначе спрашиваем
  const pvzList = await loadPvz();
  let pvzIds: string[] = matchPvz(note, pvzList).map((p: any) => p.id);
  if (!pvzIds.length) pvzIds = await pvzOfEmployeeToday(sender.id);
  if (!pvzIds.length) return await askPvz(req, msg.message_id, false);
  await publishHelp(req, pvzIds, pvzList);
}

// Спрашиваем пункт ответом на сообщение; сам запрос ждёт в help_pending
async function askPvz(req: HelpDraft, replyTo: number, again: boolean) {
  const sent = await tgJson("sendMessage", {
    chat_id: req.chatId,
    text: again ? "Не нашла такой пункт, уточните пункт" : "Уточните пункт",
    parse_mode: "HTML",
    reply_markup: { force_reply: true, selective: true, input_field_placeholder: "Уточните пункт" },
    reply_parameters: { message_id: replyTo, allow_sending_without_reply: true },
  });
  if (!sent?.result?.message_id) return;
  const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  await dbReq("DELETE", `help_pending?created_at=lt.${dayAgo}`);
  await dbReq("POST", "help_pending", { chat_id: req.chatId, ask_message_id: sent.result.message_id, request: req });
}

// Ответ на вопрос «Уточните пункт». Ответить может любой сотрудник: пункт иногда подсказывают коллеги.
async function handlePvzAnswer(msg: any, text: string) {
  const chatId: number = msg.chat.id;
  const filter = `help_pending?chat_id=eq.${chatId}&ask_message_id=eq.${msg.reply_to_message.message_id}`;
  const [pending] = await db(`${filter}&select=request`);
  if (!pending || !(await getEmployee(msg.from?.id))) return;
  const chat = await getChat(chatId);
  if (!chat?.help_on) return;

  const pvzList = await loadPvz();
  const everyone = /^(все|всех|не знаю)[.!]?$/.test(normText(text).trim());
  const pvzIds: string[] = everyone ? [] : matchPvz(text, pvzList).map((p: any) => p.id);
  // забираем запрос удалением: при двух ответах сразу опубликует только один
  const [claimed] = await dbReq("DELETE", filter);
  if (!claimed) return;
  const req: HelpDraft = claimed.request;
  if (!everyone && !pvzIds.length) return await askPvz(req, msg.message_id, true);

  await publishHelp(req, pvzIds, pvzList);
  if (await botCanDelete(chatId)) {
    for (const id of [msg.reply_to_message.message_id, msg.message_id]) {
      await tgJson("deleteMessage", { chat_id: chatId, message_id: id });
    }
  }
}

// Публикует запрос помощи. Пустой pvzIds — зовём всех с доступом к камерам.
async function publishHelp(req: HelpDraft, pvzIds: string[], pvzList: any[]) {
  const { chatId, note } = req;
  const people = await db(
    "employees?select=id,full_name,tg_id,tg_username,help_pvz_ids&camera_access=eq.true&is_active=eq.true&tg_id=gt.0&order=full_name.asc",
  );
  const targets = scopeTargets(people.filter((e: any) => e.tg_id !== req.senderTgId), pvzIds);
  if (!targets.length) return;

  const mentions = targets.map((e: any) => {
    const u = String(e.tg_username ?? "").replace(/^@/, "");
    return /^[A-Za-z0-9_]{4,32}$/.test(u)
      ? `@${u}`
      : `<a href="tg://user?id=${e.tg_id}">${esc(e.full_name ?? "—")}</a>`;
  }).join(", ");

  const names = pvzIds.map((id) => pvzList.find((p: any) => p.id === id)?.name).filter(Boolean);
  const pvzLine = names.length && names.length <= 3 ? `\n🏬 ${esc(names.join(", "))}` : "";
  const head = note ? `🆘 <b>Помогите пожалуйста найти</b> ${esc(note)}` : "🆘 <b>Нужна помощь</b>";
  const body = `${head}${pvzLine}\n\n${mentions}\n\n<i>просит: ${esc(req.senderName)}</i>`;
  const photo = req.photo;

  const [row] = await dbReq("POST", "help_requests", {
    chat_id: chatId,
    is_photo: !!photo,
    body,
    mentions,
    pvz_ids: pvzIds.length ? pvzIds : null,
    sender_id: req.senderId,
  });
  const reply_markup = helpKb(row.id);
  const thread = req.threadId ? { message_thread_id: req.threadId } : {};
  const finish = async (sent: any) => {
    if (sent?.result?.message_id) await dbReq("PATCH", `help_requests?id=eq.${row.id}`, { message_id: sent.result.message_id });
  };
  const textMsg = {
    chat_id: chatId,
    text: body,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup,
    ...thread,
  };

  // заменяем сообщение: удаляем исходное и публикуем новое (с тем же фото)
  if (req.replaceable && await botCanDelete(chatId)) {
    const sent = photo
      ? await tgJson("sendPhoto", { chat_id: chatId, photo, caption: body, parse_mode: "HTML", reply_markup, ...thread })
      : await tgJson("sendMessage", textMsg);
    if (sent?.ok) {
      await finish(sent);
      await tgJson("deleteMessage", { chat_id: chatId, message_id: req.sourceId });
      return;
    }
  }

  // запасной вариант: ответ на исходное сообщение
  const sent = await tgJson("sendMessage", {
    ...textMsg,
    reply_parameters: { message_id: req.sourceId, allow_sending_without_reply: true },
  });
  await finish(sent);
  if (photo) await dbReq("PATCH", `help_requests?id=eq.${row.id}`, { is_photo: false });
}

// ---------- /today ----------

async function buildToday(arg?: string): Promise<string[]> {
  const a = (arg ?? "").trim();
  if (!a) return await buildSchedule("0", "a", false);
  const found = matchPvz(a, await loadPvz());
  if (!found.length) return [`Не нашла ПВЗ «${esc(a.slice(0, 40))}». Например: /today Тургенева или /today Некрасовский Ozon`];
  return await buildSchedule("0", "a", false, found.map((p: any) => p.id));
}

// ---------- /need — «нужен человек на смену» ----------

function parseNeed(arg: string, pvzList: any[]): { error?: string; pvz?: any; date?: string; start?: string; end?: string } {
  const example = "\nПример: /need Тургенева WB завтра с 17\n(дата: сегодня, завтра, послезавтра или 15.11; время: с 17, до 15, 10-22 — без времени будет полная смена)";
  const found = matchPvz(arg, pvzList);
  if (!found.length) return { error: "Не поняла, какой ПВЗ." + example };
  if (found.length > 1) return { error: `Уточните ПВЗ: ${found.map((p: any) => p.name).join(" или ")}.` };
  const pvz = found[0];

  let t = normText(arg);
  const today = todayYmd();
  let date: string | undefined;
  const dm = t.match(/(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/);
  if (dm) {
    const y = dm[3] ? (dm[3].length === 2 ? 2000 + Number(dm[3]) : Number(dm[3])) : Number(today.slice(0, 4));
    date = `${y}-${pad2(Number(dm[2]))}-${pad2(Number(dm[1]))}`;
    t = t.replace(dm[0], " ");
  } else if (/послезавтра/.test(t)) date = addDays(today, 2);
  else if (/завтра/.test(t)) date = addDays(today, 1);
  else if (/сегодня/.test(t)) date = today;
  if (!date || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { error: "Не поняла дату." + example };
  if (date < today) return { error: "Эта дата уже прошла." };

  const hm = (h: string, m?: string) => `${pad2(Number(h))}:${m ?? "00"}`;
  let start = String(pvz.default_start_time ?? "09:00").slice(0, 5);
  let end = String(pvz.default_end_time ?? "21:00").slice(0, 5);
  const range = t.match(/(\d{1,2})(?::(\d{2}))?\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?/);
  if (range) {
    start = hm(range[1], range[2]);
    end = hm(range[3], range[4]);
  } else {
    const from = t.match(/(?:^|\s)с\s*(\d{1,2})(?::(\d{2}))?/);
    const to = t.match(/(?:^|\s)до\s*(\d{1,2})(?::(\d{2}))?/);
    if (from) start = hm(from[1], from[2]);
    if (to) end = hm(to[1], to[2]);
  }
  if (Number(start.slice(0, 2)) > 23 || Number(end.slice(0, 2)) > 23 || start >= end) {
    return { error: "Не поняла время: начало должно быть раньше конца." + example };
  }
  return { pvz, date, start, end };
}

const needText = (r: any, pvzName: string, who: string) =>
  `🙋 <b>Нужен человек на смену</b>\n🏬 ${esc(pvzName)}\n📅 ${fmtDay(r.shift_date)} · ${hhmm(r.start_time)}–${hhmm(r.end_time)}\n\n<i>просит: ${esc(who)}</i>`;
const needKb = (id: string) => ({
  inline_keyboard: [[
    { text: "🙋 Беру", callback_data: `nt:${id}` },
    { text: "✖ Отменить", callback_data: `nc:${id}` },
  ]],
});

async function handleNeed(msg: any, arg: string | undefined) {
  const chatId: number = msg.chat.id;
  const sender = await getEmployee(msg.from?.id);
  if (!sender) return;
  const reply = (text: string) =>
    sendMessage(chatId, text, { reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } });

  const p = parseNeed(arg ?? "", await loadPvz());
  if (p.error) {
    await reply(esc(p.error));
    return;
  }
  const [req] = await dbReq("POST", "need_requests", {
    chat_id: chatId,
    pvz_id: p.pvz.id,
    shift_date: p.date,
    start_time: p.start,
    end_time: p.end,
    created_by: sender.id,
  });
  const sent = await tgJson("sendMessage", {
    chat_id: chatId,
    text: needText(req, p.pvz.name, sender.full_name ?? "—"),
    parse_mode: "HTML",
    reply_markup: needKb(req.id),
  });
  if (sent?.result?.message_id) await dbReq("PATCH", `need_requests?id=eq.${req.id}`, { message_id: sent.result.message_id });
}

async function notifyAdmins(text: string) {
  const admins = await db("employees?select=tg_id&is_admin=eq.true&is_active=eq.true&tg_id=gt.0");
  for (const a of admins) await sendMessage(a.tg_id, text);
}

// ---------- /settings ----------

const onOff = (b: boolean) => (b ? "✅ вкл" : "⬜ выкл");
function settingsText(c: any): string {
  return "⚙️ <b>Настройки бота в этом чате</b>\n\n" +
    `/help — позвать тех, кто смотрит камеры: <b>${c.help_on ? "вкл" : "выкл"}</b>\n` +
    `/today — кто сегодня на смене: <b>${c.today_on ? "вкл" : "выкл"}</b>\n` +
    `/need — нужен человек на смену: <b>${c.need_on ? "вкл" : "выкл"}</b>\n` +
    `☀️ Утреннее объявление (без звука): <b>${c.morning_on ? `вкл, ${hhmm(c.morning_time)}` : "выкл"}</b>\n` +
    `⏰ Напоминание по /help: <b>${c.remind_min > 0 ? `через ${c.remind_min} мин` : "выкл"}</b>`;
}
function settingsKb(c: any) {
  return {
    inline_keyboard: [
      [{ text: `/help ${onOff(c.help_on)}`, callback_data: "st:t:help_on" }, { text: `/today ${onOff(c.today_on)}`, callback_data: "st:t:today_on" }],
      [{ text: `/need ${onOff(c.need_on)}`, callback_data: "st:t:need_on" }, { text: `☀️ Объявление ${onOff(c.morning_on)}`, callback_data: "st:t:morning_on" }],
      [{ text: "🕗 Время объявления", callback_data: "st:tm" }, { text: "⏰ Напоминание /help", callback_data: "st:r" }],
      [{ text: "👥 Кого звать по /help", callback_data: "st:p" }],
      [{ text: `🔑 Доступ по чату ${onOff(c.access_on)}`, callback_data: "st:t:access_on" }],
      ...(c.access_on ? [[{ text: "🙋 Отметиться", callback_data: "st:roll" }, { text: "🔎 Кого нет в чате", callback_data: "st:miss" }]] : []),
      [{ text: "Закрыть", callback_data: "st:x" }],
    ],
  };
}
const backRow = [{ text: "← Настройки", callback_data: "st:m" }];

async function showSettings(chatId: number, messageId: number | null, c: any, extra: Record<string, unknown> = {}) {
  if (messageId) await edit(chatId, messageId, settingsText(c), settingsKb(c));
  else await sendMessage(chatId, settingsText(c), { reply_markup: settingsKb(c), ...extra });
}

async function helpPeople(): Promise<any[]> {
  return await db("employees?select=id,full_name,help_pvz_ids&camera_access=eq.true&is_active=eq.true&order=full_name.asc");
}

async function handleSettingsCallback(cb: any, emp: any) {
  const data: string = cb.data;
  const chatId: number = cb.message.chat.id;
  const messageId: number = cb.message.message_id;
  const ans = (text?: string) => tg("answerCallbackQuery", { callback_query_id: cb.id, ...(text ? { text, show_alert: true } : {}) });
  if (!emp.is_admin) return await ans("Настройки доступны только администраторам");
  const chat = await getChat(chatId);
  if (!chat) return await ans("Чат не подключён: напишите /help_here");
  await ans();

  if (data === "st:roll") {
    if (!chat.access_on) return;
    const thread = cb.message.is_topic_message ? { message_thread_id: cb.message.message_thread_id } : {};
    await tg("deleteMessage", { chat_id: chatId, message_id: messageId });
    return await sendMessage(chatId, "🙋 <b>Отметьтесь, пожалуйста</b>\nНажмите кнопку, чтобы получить доступ к боту с графиком. Если доступ уже есть, нажать тоже можно.", {
      ...thread,
      reply_markup: { inline_keyboard: [[{ text: "✋ Я здесь", callback_data: `roll:${cb.from.id}` }]] },
    });
  }
  if (data === "st:miss") return await reportNotInChat(chatId, cb.from.id);

  if (data === "st:x") return await tg("deleteMessage", { chat_id: chatId, message_id: messageId });
  if (data === "st:m") return await showSettings(chatId, messageId, chat);

  let m = data.match(/^st:t:(help_on|today_on|need_on|morning_on|access_on)$/);
  if (m) {
    const patch: any = { [m[1]]: !chat[m[1]] };
    // если время объявления сегодня уже прошло, первое объявление будет завтра
    if (m[1] === "morning_on" && patch.morning_on) patch.morning_last = nowMinutes() >= toMin(chat.morning_time) ? todayYmd() : null;
    const [c] = await dbReq("PATCH", `help_chats?chat_id=eq.${chatId}`, patch);
    await refreshCommands(chatId, c);
    return await showSettings(chatId, messageId, c);
  }

  if (data === "st:tm") {
    const times = ["07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "10:00", "11:00"];
    const rows: any[][] = [];
    for (let i = 0; i < times.length; i += 4) {
      rows.push(times.slice(i, i + 4).map((t) => ({ text: t === hhmm(chat.morning_time) ? `• ${t} •` : t, callback_data: `st:s:${t.replace(":", "")}` })));
    }
    rows.push(backRow);
    return await edit(chatId, messageId, "🕗 <b>Во сколько присылать утреннее объявление?</b> (по Москве)", { inline_keyboard: rows });
  }
  m = data.match(/^st:s:(\d{2})(\d{2})$/);
  if (m) {
    const [c] = await dbReq("PATCH", `help_chats?chat_id=eq.${chatId}`, {
      morning_time: `${m[1]}:${m[2]}`,
      morning_on: true,
      morning_last: nowMinutes() >= toMin(`${m[1]}:${m[2]}`) ? todayYmd() : null,
    });
    return await showSettings(chatId, messageId, c);
  }

  if (data === "st:r") {
    const opts = [5, 10, 15, 30, 0];
    return await edit(chatId, messageId, "⏰ <b>Через сколько минут напомнить, если на /help никто не откликнулся?</b>", {
      inline_keyboard: [
        opts.map((n) => ({ text: (n === chat.remind_min ? "• " : "") + (n ? `${n} мин` : "выкл") + (n === chat.remind_min ? " •" : ""), callback_data: `st:rv:${n}` })),
        backRow,
      ],
    });
  }
  m = data.match(/^st:rv:(\d{1,3})$/);
  if (m) {
    const [c] = await dbReq("PATCH", `help_chats?chat_id=eq.${chatId}`, { remind_min: Number(m[1]) });
    return await showSettings(chatId, messageId, c);
  }

  // кого звать по /help: список людей с доступом к камерам и экран выбора ПВЗ для каждого
  if (data === "st:p") {
    const [people, pvzList] = await Promise.all([helpPeople(), loadPvz()]);
    const rows = people.map((e: any) => ({
      text: `${e.full_name} — ${e.help_pvz_ids?.length ? `${e.help_pvz_ids.length} из ${pvzList.length} ПВЗ` : "все ПВЗ"}`,
      callback_data: `st:pe:${e.id}`,
    }));
    return await edit(
      chatId,
      messageId,
      "👥 <b>Кого звать по /help</b>\nСписок — те, у кого включён «Доступ к камерам». Выберите человека, чтобы задать, на каких ПВЗ его звать.",
      { inline_keyboard: [...rows.map((r) => [r]), backRow] },
    );
  }
  m = data.match(/^st:pe:([0-9a-fA-F-]{36})$/) ?? data.match(/^st:pp:([0-9a-fA-F-]{36}):(\d{1,2}|a)$/);
  if (m) {
    const empId = m[1];
    const [people, pvzList] = await Promise.all([helpPeople(), loadPvz()]);
    let person = people.find((e: any) => e.id === empId);
    if (!person) return;
    const allIds = pvzList.map((p: any) => p.id);
    if (data.startsWith("st:pp:")) {
      const cur: string[] = person.help_pvz_ids?.length ? person.help_pvz_ids : allIds;
      let next: string[] | null;
      if (m[2] === "a") next = null;
      else {
        const id = pvzList[Number(m[2])]?.id;
        if (!id) return;
        next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
        if (!next.length) return await ans("Оставьте хотя бы один ПВЗ");
        if (next.length === allIds.length) next = null;
      }
      await dbReq("PATCH", `employees?id=eq.${empId}`, { help_pvz_ids: next });
      person = { ...person, help_pvz_ids: next };
    }
    const scope: string[] = person.help_pvz_ids?.length ? person.help_pvz_ids : allIds;
    const rows = pvzList.map((p: any, i: number) => [{
      text: `${scope.includes(p.id) ? "✅" : "⬜"} ${p.name}`,
      callback_data: `st:pp:${empId}:${i}`,
    }]);
    rows.push([{ text: "Звать на всех ПВЗ", callback_data: `st:pp:${empId}:a` }]);
    rows.push([{ text: "← К списку", callback_data: "st:p" }]);
    return await edit(
      chatId,
      messageId,
      `👥 <b>${esc(person.full_name)}</b>\nНа каких ПВЗ звать по /help. Если ПВЗ в сообщении не определился — зовём всех.`,
      { inline_keyboard: rows },
    );
  }
}

// ---------- Кнопки под сообщениями чата ----------

async function handleToolsCallback(cb: any, emp: any): Promise<boolean> {
  const data: string = cb.data ?? "";
  if (!/^(?:h[wf]|n[tc]|st):/.test(data)) return false;
  const ans = (text?: string) => tg("answerCallbackQuery", { callback_query_id: cb.id, ...(text ? { text, show_alert: true } : {}) });

  if (data.startsWith("st:")) {
    await handleSettingsCallback(cb, emp);
    return true;
  }

  // /help: «Смотрю» / «Нашли»
  let m = data.match(/^h([wf]):([0-9a-fA-F-]{36})$/);
  if (m) {
    const [r] = await db(`help_requests?select=*&id=eq.${m[2]}&limit=1`);
    if (!r) { await ans("Заявка не найдена"); return true; }
    if (r.status === "found") { await ans("Уже нашли ✅"); return true; }
    if (m[1] === "w") {
      if (!emp.camera_access) { await ans("Эта кнопка для тех, у кого есть доступ к камерам"); return true; }
      const cur: any[] = r.watchers ?? [];
      const next = cur.some((x) => x.id === emp.id)
        ? cur.filter((x) => x.id !== emp.id)
        : [...cur, { id: emp.id, name: emp.full_name }];
      const [u] = await dbReq("PATCH", `help_requests?id=eq.${r.id}`, { watchers: next });
      await ans();
      await editHelp(u);
    } else {
      if (r.sender_id !== emp.id && !emp.is_admin) { await ans("Отметить «Нашли» может тот, кто отправил запрос"); return true; }
      const [u] = await dbReq("PATCH", `help_requests?id=eq.${r.id}`, { status: "found" });
      await ans();
      await editHelp(u);
    }
    return true;
  }

  // /need: «Беру» / «Отменить»
  m = data.match(/^n([tc]):([0-9a-fA-F-]{36})$/);
  if (m) {
    const [r] = await db(`need_requests?select=*&id=eq.${m[2]}&limit=1`);
    if (!r) { await ans("Заявка не найдена"); return true; }
    if (r.status !== "open") { await ans(r.status === "taken" ? "Смену уже заняли" : "Заявка отменена"); return true; }
    const pvz = (await db(`pvz?select=name&id=eq.${r.pvz_id}&limit=1`))[0];
    const creator = r.created_by ? (await db(`employees?select=full_name&id=eq.${r.created_by}&limit=1`))[0] : null;
    const base = needText(r, pvz?.name ?? "ПВЗ", creator?.full_name ?? "—");
    const finish = (extra: string) =>
      tg("editMessageText", {
        chat_id: r.chat_id,
        message_id: r.message_id ?? cb.message.message_id,
        text: `${base}\n\n${extra}`,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [] },
      });

    if (m[1] === "c") {
      if (r.created_by !== emp.id && !emp.is_admin) { await ans("Отменить может тот, кто создал заявку, или админ"); return true; }
      await dbReq("PATCH", `need_requests?id=eq.${r.id}&status=eq.open`, { status: "cancelled" });
      await ans();
      await finish("✖ <b>Отменено</b>");
      return true;
    }

    if (r.created_by === emp.id) { await ans("Это ваша заявка"); return true; }
    const mine = await db(`shifts?select=start_time,end_time&employee_id=eq.${emp.id}&shift_date=eq.${r.shift_date}`);
    if (mine.some((s: any) => String(s.start_time) < String(r.end_time) && String(s.end_time) > String(r.start_time))) {
      await ans("У вас уже есть смена в это время");
      return true;
    }
    // занять заявку «атомарно»: сработает только у первого нажавшего
    const claimed = await dbReq("PATCH", `need_requests?id=eq.${r.id}&status=eq.open`, { status: "taken", taken_by: emp.id });
    if (!claimed.length) { await ans("Смену уже заняли"); return true; }
    try {
      await dbReq("POST", "shifts", {
        pvz_id: r.pvz_id,
        employee_id: emp.id,
        shift_date: r.shift_date,
        start_time: r.start_time,
        end_time: r.end_time,
        status: "confirmed",
        source: "chat",
      });
    } catch (e) {
      console.error("need take: shift insert", e);
      await dbReq("PATCH", `need_requests?id=eq.${r.id}`, { status: "open", taken_by: null });
      await ans("Не получилось записать смену, попробуйте ещё раз");
      return true;
    }
    await ans("Смена ваша ✅");
    await finish(`✅ <b>Берёт:</b> ${esc(emp.full_name ?? "—")}`);
    await notifyAdmins(
      `🙋 ${esc(emp.full_name ?? "—")} взял(а) смену по заявке в чате: ${esc(pvz?.name ?? "ПВЗ")}, ${fmtDay(r.shift_date)} ${hhmm(r.start_time)}–${hhmm(r.end_time)} (просил(а): ${esc(creator?.full_name ?? "—")}).`,
    );
    return true;
  }
  return false;
}

// ---------- Доступ по составу рабочего чата ----------
// Включается в настройках чата (access_on). Бот должен быть админом чата.

async function isAccessChat(chatId: number): Promise<boolean> {
  const rows = await db(`help_chats?select=chat_id&chat_id=eq.${chatId}&access_on=is.true&limit=1`);
  return rows.length > 0;
}

// человека добавили в чат: открываем доступ (или заводим сотрудника)
async function grantByChat(user: any) {
  if (!user || user.is_bot) return;
  const cols = "id,is_active";
  let emp = (await db(`employees?select=${cols}&tg_id=eq.${user.id}&limit=1`))[0];
  if (!emp && user.username) {
    // заведён вручную по @username и ещё не открывал бота (tg_id отрицательный)
    const pattern = encodeURIComponent(String(user.username).replace(/_/g, "\\_"));
    emp = (await db(`employees?select=${cols}&tg_id=lt.0&tg_username=ilike.${pattern}&limit=1`))[0];
    if (emp) await dbReq("PATCH", `employees?id=eq.${emp.id}`, { tg_id: user.id, tg_username: user.username });
  }
  if (!emp) {
    const full_name = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Без имени";
    await dbReq("POST", "employees", { tg_id: user.id, tg_username: user.username ?? null, full_name, is_active: true });
  } else if (!emp.is_active) {
    await dbReq("PATCH", `employees?id=eq.${emp.id}`, { is_active: true });
  }
}

// человека исключили или он вышел: доступ закрываем, данные храним до конца месяца
async function revokeByChat(user: any) {
  if (!user || user.is_bot) return;
  const emp = (await db(`employees?select=id,is_admin,position&tg_id=eq.${user.id}&is_active=eq.true&limit=1`))[0];
  if (!emp || emp.is_admin || /^начальник/i.test(String(emp.position ?? "").trim())) return;
  const [y, m] = todayYmd().split("-").map(Number);
  await dbReq("PATCH", `employees?id=eq.${emp.id}`, {
    is_active: false,
    terminated_at: new Date().toISOString(),
    delete_after: new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10),
  });
}

const inChat = (m: any) => ["creator", "administrator", "member"].includes(m?.status) || (m?.status === "restricted" && m.is_member);

async function handleChatMember(u: any) {
  const was = inChat(u.old_chat_member), now = inChat(u.new_chat_member);
  if (was === now || !(await isAccessChat(u.chat.id))) return;
  await (now ? grantByChat : revokeByChat)(u.new_chat_member.user);
}

// нажали «Я здесь»: добавляем только тех, кого нет в боте. Закрытый доступ эта кнопка не возвращает.
async function handleRollPress(cb: any, chatId: number) {
  const ans = (text: string) => tg("answerCallbackQuery", { callback_query_id: cb.id, text, show_alert: true });
  const user = cb.from;
  if (!(await isAccessChat(chatId))) return await ans("Доступ по этому чату выключен");
  const member = (await tgJson("getChatMember", { chat_id: chatId, user_id: user.id }))?.result;
  if (!inChat(member)) return await ans("Кнопка только для участников чата");

  let emp = (await db(`employees?select=id,is_active,tg_id&tg_id=eq.${user.id}&limit=1`))[0];
  if (!emp && user.username) {
    const pattern = encodeURIComponent(String(user.username).replace(/_/g, "\\_"));
    emp = (await db(`employees?select=id,is_active,tg_id&tg_id=lt.0&tg_username=ilike.${pattern}&limit=1`))[0];
  }
  if (emp && !emp.is_active) return await ans("Доступ сейчас закрыт. Напишите администратору.");
  if (emp && Number(emp.tg_id) > 0) return await ans("Вы уже в боте 👍");

  await grantByChat(user);
  await ans("Готово! Откройте бота и нажмите /start");
  const adminId = Number(String(cb.data).split(":")[1]);
  const admin = await getEmployee(adminId);
  if (!admin?.is_admin) return;
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Без имени";
  const who = `${escapeText(name)}${user.username ? ` (@${user.username})` : ""}`;
  await sendMessage(adminId, emp
    ? `🔗 Отметился(ась): ${who} — привязан(а) к уже заведённой карточке.`
    : `➕ Добавлен(а) в бота: ${who}. Проверьте имя в «Сотрудниках», чтобы оно совпадало с графиком и не было дубля.`);
}

const escapeText = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// кто есть в боте, но не состоит в рабочем чате (только показываем админу в личку, ничего не меняем)
async function reportNotInChat(chatId: number, adminId: number) {
  const people = await db("employees?select=full_name,tg_id,tg_username&is_active=eq.true&order=full_name.asc&limit=300");
  const known = people.filter((e: any) => Number(e.tg_id) > 0);
  const out: any[] = [], unknown: any[] = [];
  for (let i = 0; i < known.length; i += 10) {
    await Promise.all(known.slice(i, i + 10).map(async (e: any) => {
      const r = await tgJson("getChatMember", { chat_id: chatId, user_id: Number(e.tg_id) });
      if (r?.ok) { if (!inChat(r.result)) out.push(e); }
      else if (/user not found|participant_id_invalid|member not found/i.test(r?.description ?? "")) out.push(e);
      else unknown.push(e);
    }));
  }
  const list = (arr: any[]) => arr
    .map((e) => `• ${escapeText(e.full_name)}${e.tg_username ? ` (@${e.tg_username})` : ""}`)
    .sort().join("\n");
  const noTg = people.filter((e: any) => !(Number(e.tg_id) > 0));
  const parts = [out.length ? `<b>Есть в боте, но нет в чате (${out.length}):</b>\n${list(out)}` : "✅ Все, кого удалось проверить, состоят в чате."];
  if (noTg.length) parts.push(`<b>Ещё не открывали бота, проверить нельзя (${noTg.length}):</b>\n${list(noTg)}`);
  if (unknown.length) parts.push(`<b>Не получилось проверить (${unknown.length}):</b>\n${list(unknown)}`);
  await sendMessage(adminId, parts.join("\n\n"));
}

// Telegram присылает события chat_member, только если попросить об этом в настройках вебхука
async function ensureMemberUpdates() {
  if (!WEBHOOK_SECRET) return;
  const info = (await tgJson("getWebhookInfo", {}))?.result;
  if (!info?.url || info.allowed_updates?.includes("chat_member")) return;
  await tg("setWebhook", {
    url: info.url,
    secret_token: WEBHOOK_SECRET,
    allowed_updates: ["message", "callback_query", "chat_member", "my_chat_member"],
  });
}

// ---------- Сообщения в группе ----------

async function handleGroupMessage(msg: any) {
  const chatId: number = msg.chat.id;
  const text: string = (msg.text ?? msg.caption ?? "").trim();
  // в группах молчим на всё, кроме команд и ответов боту на «Уточните пункт»
  if (!text.startsWith("/")) {
    if (text && msg.reply_to_message?.from?.is_bot) await handlePvzAnswer(msg, text);
    return;
  }

  // Админ подключает этот чат (настройки при повторном вызове не сбрасываются)
  if (RE_HELP_HERE.test(text)) {
    const emp = await getEmployee(msg.from?.id);
    if (!emp?.is_admin) return;
    const r = await fetch(`${SUPABASE_URL}/rest/v1/help_chats?on_conflict=chat_id`, {
      method: "POST",
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates",
      },
      body: JSON.stringify({ chat_id: chatId, title: msg.chat.title ?? null }),
    });
    if (!r.ok) {
      console.error("help_chats upsert", r.status, await r.text());
      return;
    }
    const chat = await getChat(chatId);
    if (chat) await refreshCommands(chatId, chat);
    const canDel = await botCanDelete(chatId);
    await sendMessage(
      chatId,
      "✅ Бот подключён к этому чату: <b>/help</b>, <b>/today</b>, <b>/need</b>.\nНастроить всё кнопками (включить и выключить команды, утреннее объявление, кого звать): <b>/settings</b>." +
        (canDel ? "" : "\n⚠️ Чтобы бот заменял ваше сообщение по /help, дайте ему право удалять сообщения (сделайте админом). Пока он отвечает на него."),
      { reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } },
    );
    return;
  }

  const chat = await getChat(chatId);
  if (!chat) {
    console.log("group chat not enabled", chatId, msg.chat.title ?? "");
    return;
  }

  if (RE_SETTINGS.test(text)) {
    const emp = await getEmployee(msg.from?.id);
    if (!emp?.is_admin) return;
    // в группах с темами меню открываем там же, где написали команду, а не в общей теме
    await showSettings(chatId, null, chat, msg.is_topic_message ? { message_thread_id: msg.message_thread_id } : {});
    return;
  }

  const mt = RE_TODAY.exec(text);
  if (mt) {
    if (!chat.today_on || !(await getEmployee(msg.from?.id))) return;
    const chunks = await buildToday(mt[1]);
    for (const c of chunks) {
      await sendMessage(chatId, c, { disable_notification: true, reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } });
    }
    return;
  }

  const mn = RE_NEED.exec(text);
  if (mn) {
    if (!chat.need_on) return;
    await handleNeed(msg, mn[1]);
    return;
  }

  const m = RE_HELP.exec(text);
  if (!m || !chat.help_on) return;
  await handleHelp(msg, chat, m[1]);
}

// ---------- По расписанию (cron, раз в 5 минут): утреннее объявление и напоминания по /help ----------

const NEW_YEAR_GREETING =
  "🎄✨ <b>С наступающим!</b> ✨🎄\n\n" +
  "Спасибо всем за работу в этом году! Пусть сегодняшняя смена пройдёт спокойно, клиенты пусть адекватные попадаются — " +
  "на крайняк можно разок ушатать, ведь всё плохое унесёт с собой старый год.\n" +
  "Хорошей всем смены! 🎅🎁❄️🥂🎆";

async function runTick() {
  const today = todayYmd();
  const minutes = nowMinutes();
  const chats = await db("help_chats?select=*");
  if (chats.some((c: any) => c.access_on)) await ensureMemberUpdates().catch((e) => console.error("webhook updates", e));

  for (const c of chats) {
    try {
      // в полночь на 1 января — в тему утреннего объявления, со звуком.
      // cron раз в 5 минут, поэтому в окно 00:00–00:04 попадает ровно один запуск
      if (c.morning_on && today.endsWith("-01-01") && minutes < 5) {
        const thread = c.morning_thread_id ? { message_thread_id: Number(c.morning_thread_id) } : {};
        await sendMessage(c.chat_id, "С Новой гойдой!", thread);
      }
      // утреннее объявление: один раз в день, не позже чем через 2 часа после назначенного времени
      const at = toMin(c.morning_time);
      if (c.morning_on && c.morning_last !== today && minutes >= at && minutes < at + 120) {
        await dbReq("PATCH", `help_chats?chat_id=eq.${c.chat_id}`, { morning_last: today });
        const chunks = await buildSchedule("0", "a", false);
        const hasShifts = !chunks.every((x) => x.includes("<i>смен нет</i>"));
        if (hasShifts) {
          chunks[0] = chunks[0].replace("📅 <b>Сегодня", "☀️ <b>Доброе утро! Сегодня");
          // в группах с темами шлём в выбранную тему (help_chats.morning_thread_id); если не задана — как раньше
          const threadExtra = c.morning_thread_id ? { message_thread_id: Number(c.morning_thread_id) } : {};
          for (const t of chunks) await sendMessage(c.chat_id, t, { disable_notification: true, ...threadExtra });
          // 31 декабря — отдельным сообщением следом за графиком поздравляем всех
          if (today.endsWith("-12-31")) await sendMessage(c.chat_id, NEW_YEAR_GREETING, { disable_notification: true, ...threadExtra });
        }
      }
      // напоминание по /help, если никто не откликнулся
      if (c.remind_min > 0) {
        const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
        const open = await db(`help_requests?select=*&chat_id=eq.${c.chat_id}&status=eq.open&reminded=eq.false&created_at=gte.${since}`);
        for (const r of open) {
          if (Date.now() - Date.parse(r.created_at) < c.remind_min * 60000) continue;
          await dbReq("PATCH", `help_requests?id=eq.${r.id}`, { reminded: true });
          if ((r.watchers ?? []).length || !r.message_id) continue;
          await sendMessage(c.chat_id, `⏰ Пока никто не откликнулся. Посмотрите, пожалуйста: ${r.mentions}`, {
            reply_parameters: { message_id: r.message_id, allow_sending_without_reply: true },
          });
        }
      }
    } catch (e) {
      console.error("tick chat", c.chat_id, e);
    }
  }
}

// ---------- Вход ----------

// ---------- Рассылка от админа: «📢 Рассылка» ----------
//
// Админ нажимает «📢 Рассылка» → отмечает получателей (всех, по ПВЗ или людей по одному) → пишет текст →
// смотрит предпросмотр с подписью «— Имя» → «Отправить». Сотрудникам приходит сообщение с кнопкой «Принял(а)».
// Черновик хранится в bot_drafts (один на админа). Статус («кто принял») и «Напомнить» — под итогом рассылки.

const BC_MAX_LEN = 3500;
const BC_DRAFT_TTL_MS = 24 * 3600 * 1000;

const bcFmtTime = (iso: string) =>
  new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

async function bcGetDraft(tgId: number): Promise<any | null> {
  const rows = await db(`bot_drafts?select=*&tg_id=eq.${tgId}&limit=1`);
  const d = rows[0] ?? null;
  if (d && Date.now() - Date.parse(d.updated_at) > BC_DRAFT_TTL_MS) {
    await bcDropDraft(tgId);
    return null;
  }
  return d;
}

async function bcSaveDraft(tgId: number, patch: Record<string, unknown>): Promise<any> {
  const body = { ...patch, updated_at: new Date().toISOString() };
  const rows = await dbReq("PATCH", `bot_drafts?tg_id=eq.${tgId}`, body);
  if (rows.length) return rows[0];
  const [row] = await dbReq("POST", "bot_drafts", { tg_id: tgId, step: "pick", employee_ids: [], ...body });
  return row;
}

async function bcDropDraft(tgId: number) {
  await dbReq("DELETE", `bot_drafts?tg_id=eq.${tgId}`);
}

// Кому вообще можно написать: активные сотрудники с Telegram (автор тоже в списке, можно отправить себе).
async function bcCandidates(_authorId: string): Promise<any[]> {
  return await db("employees?select=id,full_name,tg_id&is_active=eq.true&tg_id=gt.0&order=full_name.asc&limit=300");
}

// Активные сотрудники, которые ещё не открывали бота: написать им нельзя.
async function bcNoBot(): Promise<string[]> {
  const rows = await db("employees?select=full_name,tg_id&is_active=eq.true&order=full_name.asc&limit=300");
  return rows.filter((e: any) => !(Number(e.tg_id) > 0)).map((e: any) => e.full_name);
}

// Кто работает на каком ПВЗ: смотрим смены за последние 30 дней и на 45 дней вперёд.
async function bcPvzMembers(): Promise<{ pvz: any[]; members: Map<string, Set<string>> }> {
  const today = todayYmd();
  const [pvz, shifts] = await Promise.all([
    loadPvz(),
    db(
      `shifts?select=pvz_id,employee_id&employee_id=not.is.null&status=in.(assigned,confirmed)` +
        `&shift_date=gte.${addDays(today, -30)}&shift_date=lte.${addDays(today, 45)}&limit=10000`,
    ),
  ]);
  const members = new Map<string, Set<string>>();
  for (const s of shifts) {
    if (!members.has(s.pvz_id)) members.set(s.pvz_id, new Set());
    members.get(s.pvz_id)!.add(s.employee_id);
  }
  return { pvz, members };
}

async function bcShowPick(chatId: number, messageId: number | null, emp: any, draft: any, warn = "") {
  const cands = await bcCandidates(emp.id);
  const candIds = new Set(cands.map((e: any) => e.id));
  const selected = new Set<string>((draft.employee_ids ?? []).filter((id: string) => candIds.has(id)));
  const { pvz, members } = await bcPvzMembers();

  const rows: any[][] = [[
    { text: "👥 Выбрать всех", callback_data: "bc:a" },
    { text: "Снять всех", callback_data: "bc:n" },
  ]];
  const pvzBtns = pvz
    .map((p: any) => {
      const ids = [...(members.get(p.id) ?? [])].filter((id) => candIds.has(id));
      if (!ids.length) return null;
      const all = ids.every((id) => selected.has(id));
      return { text: `${all ? "✅ " : "🏬 "}${p.name}`, callback_data: `bc:p:${p.id}` };
    })
    .filter(Boolean) as any[];
  for (let i = 0; i < pvzBtns.length; i += 2) rows.push(pvzBtns.slice(i, i + 2));
  const empBtns = cands.map((e: any) => ({ text: `${selected.has(e.id) ? "✅ " : ""}${e.full_name}`, callback_data: `bc:e:${e.id}` }));
  for (let i = 0; i < empBtns.length; i += 2) rows.push(empBtns.slice(i, i + 2));
  rows.push([
    { text: "✖ Отмена", callback_data: "bc:x" },
    { text: `Далее → (${selected.size})`, callback_data: "bc:go" },
  ]);

  const noBot = await bcNoBot();
  const text =
    `📢 <b>Рассылка</b>\nОтметьте, кому отправить. Кнопка с названием ПВЗ отмечает всех, кто там работает.\n\n` +
    `Выбрано: <b>${selected.size}</b>${warn ? `\n⚠️ ${warn}` : ""}` +
    (noBot.length ? `\n\n<i>Нет в боте, не получат (${noBot.length}): ${esc(noBot.join(", "))}</i>` : "");
  const kb = { inline_keyboard: rows };
  if (messageId) await edit(chatId, messageId, text, kb);
  else await sendMessage(chatId, text, { reply_markup: kb });
}

const bcPromptKb = (hasBody: boolean) => ({
  inline_keyboard: [
    [{ text: "← К получателям", callback_data: "bc:back" }, { text: "✖ Отмена", callback_data: "bc:x" }],
    ...(hasBody ? [[{ text: "← К предпросмотру", callback_data: "bc:pv" }]] : []),
  ],
});

async function bcShowPrompt(chatId: number, messageId: number, draft: any) {
  const n = (draft.employee_ids ?? []).length;
  await edit(
    chatId,
    messageId,
    `✍️ Напишите текст рассылки одним сообщением.\nПолучателей: <b>${n}</b>. Подпись «— ваше имя» добавлю сам.`,
    bcPromptKb(!!draft.body),
  );
}

async function bcPreview(chatId: number, messageId: number | null, emp: any, draft: any) {
  const names = (await bcCandidates(emp.id))
    .filter((e: any) => (draft.employee_ids ?? []).includes(e.id))
    .map((e: any) => e.full_name);
  let list = names.join(", ");
  if (list.length > 500) list = list.slice(0, 500).replace(/,[^,]*$/, "") + "…";
  const text =
    `📢 <b>Предпросмотр</b>\n\n${esc(draft.body ?? "")}\n\n— ${esc(emp.full_name)}\n\n` +
    `<i>Получатели (${names.length}): ${esc(list)}</i>`;
  const kb = {
    inline_keyboard: [
      [{ text: `📤 Отправить (${names.length})`, callback_data: "bc:send" }],
      [{ text: "✏️ Изменить текст", callback_data: "bc:edit" }, { text: "👥 Получатели", callback_data: "bc:back" }],
      [{ text: "✖ Отмена", callback_data: "bc:x" }],
    ],
  };
  if (messageId) await edit(chatId, messageId, text, kb);
  else await sendMessage(chatId, text, { reply_markup: kb });
}

// Админ в личке пишет текст рассылки (если черновик ждёт текст).
async function bcHandleText(msg: any, emp: any): Promise<boolean> {
  const draft = await bcGetDraft(msg.from.id);
  if (!draft || draft.step !== "text") return false;
  const body = String(msg.text ?? "").trim();
  if (!body) return true;
  if (body.length > BC_MAX_LEN) {
    await sendMessage(msg.chat.id, `Текст слишком длинный (${body.length} из ${BC_MAX_LEN} символов). Сократите и пришлите ещё раз.`);
    return true;
  }
  const d = await bcSaveDraft(msg.from.id, { body, step: "preview" });
  await bcPreview(msg.chat.id, null, emp, d);
  return true;
}

// Начало рассылки (кнопка под полем ввода или команда /broadcast).
async function bcStart(chatId: number, messageId: number | null, emp: any, tgId: number) {
  const d = await bcSaveDraft(tgId, { step: "pick", employee_ids: [], body: null });
  await bcShowPick(chatId, messageId, emp, d);
}

async function bcDeliver(chatId: number, text: string, bid: string): Promise<number | null> {
  const j = await tgJson("sendMessage", {
    chat_id: chatId,
    text,
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: [[{ text: "✅ Принял(а)", callback_data: `bc:ok:${bid}` }]] },
  });
  return j.ok ? (j.result?.message_id ?? null) : null;
}

const bcStatusKb = (id: string) => ({
  inline_keyboard: [
    [{ text: "🔔 Напомнить не ответившим", callback_data: `bc:rm:${id}` }],
    [{ text: "🔄 Обновить", callback_data: `bc:st:${id}` }],
  ],
});

async function bcStatus(chatId: number, messageId: number, id: string) {
  const [b] = await db(`broadcasts?select=*&id=eq.${id}&limit=1`);
  if (!b) { await edit(chatId, messageId, "Рассылка не найдена."); return; }
  const rows = await db(`broadcast_replies?select=status,employees:employee_id(full_name)&broadcast_id=eq.${id}`);
  const by = (st: string) => rows.filter((r: any) => r.status === st).map((r: any) => r.employees?.full_name ?? "?");
  const ok = by("ok"), wait = by("sent"), fail = by("failed");
  const lines = [`📊 <b>Рассылка от ${bcFmtTime(b.created_at)}</b>`, `<i>${esc(String(b.body).slice(0, 120))}${b.body.length > 120 ? "…" : ""}</i>`, ""];
  lines.push(`✅ Приняли (${ok.length}): ${ok.length ? esc(ok.join(", ")) : "—"}`);
  lines.push(`⏳ Не ответили (${wait.length}): ${wait.length ? esc(wait.join(", ")) : "—"}`);
  if (fail.length) lines.push(`❌ Не доставлено (${fail.length}): ${esc(fail.join(", "))} — не запускали бота или заблокировали его`);
  await edit(chatId, messageId, lines.join("\n"), bcStatusKb(id));
}

async function handleBroadcastCallback(cb: any, emp: any, chatId: number, messageId: number) {
  const data: string = cb.data ?? "";
  const tgId: number = cb.from.id;

  // сотрудник нажал «Принял(а)»
  const ok = data.match(/^bc:ok:([0-9a-fA-F-]{36})$/);
  if (ok) {
    const rows = await dbReq("PATCH", `broadcast_replies?broadcast_id=eq.${ok[1]}&employee_id=eq.${emp.id}`, {
      status: "ok",
      confirmed_at: new Date().toISOString(),
    });
    if (rows.length) {
      await tg("editMessageText", {
        chat_id: chatId,
        message_id: messageId,
        text: `${cb.message?.text ?? ""}\n\n✅ Принято, спасибо!`,
        link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: [] },
      });
    }
    return;
  }

  // всё остальное — только для админов
  if (!emp.is_admin) return;

  if (data === "bc:new") return await bcStart(chatId, messageId, emp, tgId);

  const stM = data.match(/^bc:st:([0-9a-fA-F-]{36})$/);
  if (stM) return await bcStatus(chatId, messageId, stM[1]);

  const rmM = data.match(/^bc:rm:([0-9a-fA-F-]{36})$/);
  if (rmM) {
    const [b] = await db(`broadcasts?select=*&id=eq.${rmM[1]}&limit=1`);
    if (!b) return;
    const rows = await db(
      `broadcast_replies?select=employee_id,employees:employee_id(full_name,tg_id,is_active)&broadcast_id=eq.${rmM[1]}&status=neq.ok`,
    );
    let sent = 0;
    for (const r of rows) {
      const e = r.employees;
      if (!e?.tg_id || e.tg_id <= 0 || e.is_active === false) continue;
      const mid = await bcDeliver(e.tg_id, `🔔 Напоминание\n\n${b.body}\n\n— ${b.author_name}`, b.id);
      if (mid) {
        sent++;
        await dbReq("PATCH", `broadcast_replies?broadcast_id=eq.${b.id}&employee_id=eq.${r.employee_id}`, {
          status: "sent", tg_chat_id: e.tg_id, message_id: mid, sent_at: new Date().toISOString(),
        });
      }
      await new Promise((res) => setTimeout(res, 60));
    }
    await sendMessage(chatId, sent ? `🔔 Напомнил ещё раз: ${sent} чел.` : "Некому напоминать — все уже приняли или недоступны.");
    return;
  }

  const draft = await bcGetDraft(tgId);
  if (!draft) {
    await edit(chatId, messageId, "Черновик рассылки устарел. Нажмите «📢 Рассылка», чтобы начать заново.");
    return;
  }

  if (data === "bc:x") {
    await bcDropDraft(tgId);
    await edit(chatId, messageId, "Рассылка отменена.");
    return;
  }

  const toggle = async (ids: string[], on: boolean | null) => {
    const cur = new Set<string>(draft.employee_ids ?? []);
    const turnOn = on ?? !ids.every((id) => cur.has(id));
    for (const id of ids) turnOn ? cur.add(id) : cur.delete(id);
    return await bcSaveDraft(tgId, { employee_ids: [...cur] });
  };

  if (data === "bc:a") return await bcShowPick(chatId, messageId, emp, await toggle((await bcCandidates(emp.id)).map((e: any) => e.id), true));
  if (data === "bc:n") return await bcShowPick(chatId, messageId, emp, await bcSaveDraft(tgId, { employee_ids: [] }));

  const eM = data.match(/^bc:e:([0-9a-fA-F-]{36})$/);
  if (eM) return await bcShowPick(chatId, messageId, emp, await toggle([eM[1]], null));

  const pM = data.match(/^bc:p:([0-9a-fA-F-]{36})$/);
  if (pM) {
    const { members } = await bcPvzMembers();
    const cands = new Set((await bcCandidates(emp.id)).map((e: any) => e.id));
    const ids = [...(members.get(pM[1]) ?? [])].filter((id) => cands.has(id));
    return await bcShowPick(chatId, messageId, emp, await toggle(ids, null));
  }

  if (data === "bc:back") {
    const d = await bcSaveDraft(tgId, { step: "pick" });
    return await bcShowPick(chatId, messageId, emp, d);
  }

  if (data === "bc:go") {
    const cands = new Set((await bcCandidates(emp.id)).map((e: any) => e.id));
    const ids = (draft.employee_ids ?? []).filter((id: string) => cands.has(id));
    if (!ids.length) return await bcShowPick(chatId, messageId, emp, draft, "Отметьте хотя бы одного получателя.");
    const d = await bcSaveDraft(tgId, { employee_ids: ids, step: draft.body ? "preview" : "text" });
    return draft.body ? await bcPreview(chatId, messageId, emp, d) : await bcShowPrompt(chatId, messageId, d);
  }

  if (data === "bc:edit") {
    const d = await bcSaveDraft(tgId, { step: "text" });
    return await bcShowPrompt(chatId, messageId, d);
  }

  if (data === "bc:pv") {
    const d = await bcSaveDraft(tgId, { step: "preview" });
    return await bcPreview(chatId, messageId, emp, d);
  }

  if (data === "bc:send") {
    if (draft.step !== "preview" || !draft.body) {
      await edit(chatId, messageId, "Сначала напишите текст. Нажмите «📢 Рассылка».");
      return;
    }
    // сразу сбрасываем черновик: двойное нажатие «Отправить» не задвоит рассылку
    await bcDropDraft(tgId);
    const targets = (await bcCandidates(emp.id)).filter((e: any) => (draft.employee_ids ?? []).includes(e.id));
    if (!targets.length) { await edit(chatId, messageId, "Некому отправлять."); return; }
    const [b] = await dbReq("POST", "broadcasts", { author_id: emp.id, author_name: emp.full_name, body: draft.body });
    await dbReq("POST", "broadcast_replies", targets.map((t: any) => ({ broadcast_id: b.id, employee_id: t.id, status: "sent" })));
    await edit(chatId, messageId, `⏳ Отправляю… (${targets.length})`);

    const text = `${draft.body}\n\n— ${emp.full_name}`;
    let sent = 0;
    const failed: string[] = [];
    for (const t of targets) {
      const mid = await bcDeliver(t.tg_id, text, b.id);
      if (mid) {
        sent++;
        await dbReq("PATCH", `broadcast_replies?broadcast_id=eq.${b.id}&employee_id=eq.${t.id}`, {
          tg_chat_id: t.tg_id, message_id: mid, sent_at: new Date().toISOString(),
        });
      } else {
        failed.push(t.full_name);
        await dbReq("PATCH", `broadcast_replies?broadcast_id=eq.${b.id}&employee_id=eq.${t.id}`, { status: "failed" });
      }
      await new Promise((res) => setTimeout(res, 60)); // не упираемся в лимиты Telegram
    }
    await edit(
      chatId,
      messageId,
      `✅ Отправлено: <b>${sent}</b> из ${targets.length}` +
        (failed.length ? `\n❌ Не дошло: ${esc(failed.join(", "))} (не запускали бота или заблокировали его)` : ""),
      { inline_keyboard: [[{ text: "📊 Кто принял", callback_data: `bc:st:${b.id}` }]] },
    );
    return;
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");

  // запуск по расписанию (cron раз в 5 минут): утреннее объявление и напоминания по /help
  const tickHdr = req.headers.get("x-tick-secret");
  if (tickHdr !== null) {
    // ключ для cron лежит в таблице bot_secrets (наружу не выдаётся, доступ только у service role)
    let ok = false;
    try {
      const row = (await db("bot_secrets?select=value&key=eq.tick&limit=1"))[0];
      ok = !!row?.value && row.value === tickHdr;
    } catch (e) {
      console.error("tick secret", e);
    }
    if (!ok) return new Response("forbidden", { status: 403 });
    try {
      await runTick();
    } catch (e) {
      console.error("tick error", e);
    }
    return new Response("ok");
  }

  if (WEBHOOK_SECRET && req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== WEBHOOK_SECRET) {
    return new Response("forbidden", { status: 403 });
  }

  const update = await req.json();

  try {
    await syncUsername(update.callback_query?.from ?? update.message?.from);

    if (update.callback_query) {
      await handleCallback(update.callback_query);
      return new Response("ok");
    }

    if (update.chat_member) {
      await handleChatMember(update.chat_member);
      return new Response("ok");
    }

    const msg = update.message;
    if (!msg) return new Response("ok");

    // группы и супергруппы: только команда /помогите, остальное игнорируем
    if (msg.chat?.type === "group" || msg.chat?.type === "supergroup") {
      await handleGroupMessage(msg);
      return new Response("ok");
    }

    const chatId = msg.chat.id;
    const text: string = msg.text ?? "";

    // админ пишет текст рассылки (после выбора получателей)
    if (text && !text.startsWith("/") && ![BTN_SCHEDULE, BTN_MY, BTN_SEEN, BTN_LOST, BTN_BCAST, BTN_ADMIN, BTN_TRAIN].includes(text)) {
      const me = await getEmployee(msg.from?.id);
      if (me?.is_admin && (await bcHandleText(msg, me))) return new Response("ok");
    }

    if (text.startsWith("/start")) {
      const me = await getEmployee(msg.from?.id);
      const training = me ? await hasTraining(msg.from?.id) : false;
      await touchSeen(msg.from?.id);
      // кнопка меню рядом с полем ввода всегда открывает обычное приложение (возвращает её, если была другая)
      await tg("setChatMenuButton", {
        chat_id: chatId,
        menu_button: { type: "web_app", text: "График", web_app: { url: WEBAPP_URL } },
      });
      await sendMessage(
        chatId,
        "👋 Добро пожаловать в <b>График ПВЗ</b>!\n\nНажмите кнопку ниже, чтобы открыть расписание.",
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "📅 Открыть график", web_app: { url: WEBAPP_URL } }],
              [{ text: "📋 График в чате", callback_data: "n" }],
              ...(me?.is_admin ? [[{ text: "🖥 Админка (для компьютера)", web_app: { url: ADMIN_URL } }]] : []),
              ...(training ? [[{ text: "🎓 Обучение", web_app: { url: TRAINING_URL } }]] : []),
            ],
          },
        },
      );
      await sendMessage(chatId, "Кнопки меню всегда под полем ввода 👇", { reply_markup: replyKb(!!me?.is_admin, training) });
    } else if (text.startsWith("/training") || text === BTN_TRAIN) {
      const me = await getEmployee(msg.from?.id);
      if (me && (await hasTraining(msg.from?.id))) {
        await touchSeen(msg.from?.id);
        await sendMessage(chatId, "🎓 <b>Обучение</b>\nИгра-тренажёр: смена на ПВЗ от утра до приёмки поставки. Работает и на телефоне, и на компьютере.", {
          reply_markup: { inline_keyboard: [[{ text: "Открыть обучение", web_app: { url: TRAINING_URL } }]] },
        });
      } else {
        await sendMessage(chatId, "Обучение пока открыто не всем. Скоро и до тебя дойдёт.");
      }
    } else if (text.startsWith("/admin") || text === BTN_ADMIN) {
      const me = await getEmployee(msg.from?.id);
      if (me?.is_admin) {
        // если сообщение с кнопкой уже закреплено — новое не шлём
        const chatInfo = await tgJson("getChat", { chat_id: chatId });
        if (String(chatInfo?.result?.pinned_message?.text ?? "").startsWith("🖥 Админка для компьютера")) {
          await sendMessage(chatId, "📌 Админка уже закреплена вверху чата — нажмите «Открыть» в закреплённом сообщении.");
          return new Response("ok");
        }
        // закреплённое сообщение с кнопкой «Открыть»: старые закрепы снимаем, чтобы не копились
        await tg("unpinAllChatMessages", { chat_id: chatId });
        const sent = await tgJson("sendMessage", {
          chat_id: chatId,
          text: "🖥 <b>Админка для компьютера</b>\nНажмите «Открыть» (лучше в Telegram Desktop).",
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
          reply_markup: { inline_keyboard: [[{ text: "Открыть", web_app: { url: ADMIN_URL } }]] },
        });
        const mid = sent?.result?.message_id;
        if (mid) await tg("pinChatMessage", { chat_id: chatId, message_id: mid, disable_notification: true });
      } else {
        await sendMessage(chatId, NO_ACCESS_TEXT);
      }
    } else if (RE_TODAY.test(text)) {
      const emp = await getEmployee(msg.from?.id);
      if (!emp) {
        await sendMessage(chatId, NO_ACCESS_TEXT);
      } else {
        await touchSeen(msg.from?.id);
        for (const c of await buildToday(RE_TODAY.exec(text)?.[1])) await sendMessage(chatId, c);
      }
    } else if (RE_SETTINGS.test(text)) {
      await sendMessage(chatId, "Настройки рабочего чата открываются командой /settings в самом групповом чате (для админов).");
    } else if (text.startsWith("/schedule") || text === BTN_SCHEDULE) {
      const emp = await getEmployee(msg.from?.id);
      if (!emp) {
        await sendMessage(chatId, NO_ACCESS_TEXT);
      } else {
        await touchSeen(msg.from?.id);
        await sendMessage(chatId, MENU_TEXT, { reply_markup: mainKb(!!emp.is_admin) });
      }
    } else if (text === BTN_MY) {
      const emp = await getEmployee(msg.from?.id);
      if (!emp) {
        await sendMessage(chatId, NO_ACCESS_TEXT);
      } else {
        await touchSeen(msg.from?.id);
        const my = await buildMy(emp.id, 0);
        await sendMessage(chatId, my.text, { reply_markup: my.kb });
      }
    } else if (text === BTN_SEEN || text.startsWith("/seen")) {
      const emp = await getEmployee(msg.from?.id);
      if (!emp) {
        await sendMessage(chatId, NO_ACCESS_TEXT);
      } else if (!emp.is_admin) {
        await sendMessage(chatId, "Эта кнопка только для администраторов.");
      } else {
        await touchSeen(msg.from?.id);
        for (const chunk of await buildSeen()) await sendMessage(chatId, chunk);
      }
    } else if (text === BTN_BCAST || text.startsWith("/broadcast")) {
      const emp = await getEmployee(msg.from?.id);
      if (!emp) {
        await sendMessage(chatId, NO_ACCESS_TEXT);
      } else if (!emp.is_admin) {
        await sendMessage(chatId, "Эта кнопка только для администраторов.");
      } else {
        await touchSeen(msg.from?.id);
        await bcStart(chatId, null, emp, msg.from.id);
      }
    } else if (text === BTN_LOST || text.startsWith("/lost")) {
      const emp = await getEmployee(msg.from?.id);
      if (!emp) {
        await sendMessage(chatId, NO_ACCESS_TEXT);
      } else if (!emp.is_admin) {
        await sendMessage(chatId, "Эта кнопка только для администраторов.");
      } else {
        await touchSeen(msg.from?.id);
        const r = await buildLost(LOST_DEFAULT_DAYS);
        for (let i = 0; i < r.chunks.length; i++) {
          await sendMessage(chatId, r.chunks[i], i === r.chunks.length - 1 ? { reply_markup: r.kb } : {});
        }
      }
    } else {
      await sendMessage(chatId, "Нажмите /start, чтобы открыть график ПВЗ.");
    }
  } catch (e) {
    console.error("update error", e);
  }

  return new Response("ok");
});
