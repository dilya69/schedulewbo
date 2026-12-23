// @ts-nocheck
// supabase/functions/send-reminders/index.ts
//
// Запускается по расписанию (cron, раз в 5 минут) и шлёт сотрудникам в Telegram:
//  1) напоминание о смене за remind_minutes до начала;
//  2) повторы этого напоминания каждые repeat_minutes (если > 0) до начала смены,
//     но не больше MAX_REPEATS повторов, чтобы не завалить человека сообщениями;
//  3) ежедневное напоминание в daily_time (по Москве) со списком смен на сегодня
//     (если на сегодня смен нет — ничего не шлёт);
//  5) админам в 10:00: у кого сегодня или завтра последняя смена перед днём зарплаты (15-е и конец
//     месяца); кому зарплату уже отметили выданной, тех не напоминаем;
//  4) квест «Посылка»: в 10:00 про новую коробку и в 22:00, если она всё ещё не пройдена.
//
// Каждое сообщение уходит один раз: перед отправкой оно записывается в notification_log.
// Если запуск крона упал (503 платформы, «JWT issued at future»), следующий дошлёт пропущенное,
// пока оно ещё имеет смысл: о смене — до её начала, остальное — несколько часов.
//
// Настройки берутся из notification_settings. Если у сотрудника ещё нет строки настроек
// (он не открывал профиль), ему приходит только одно напоминание за 120 минут.
// Сотрудникам, которые ещё не открывали бота (tg_id <= 0), ничего не отправляется.
// Уволенным сотрудникам (is_active = false) напоминания не шлются.
//
// Секреты: BOT_TOKEN; SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY Supabase подставляет сам.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// <logic>
const TZ_OFFSET = "+03:00";          // время смен — московское
const TZ_SHIFT_MS = 3 * 3600 * 1000;
const WINDOW = 2.5;                  // минут: крон идёт раз в 5 минут
const CATCH_UP = { daily: 3 * 60, birthday: 12 * 60, payout: 11 * 60, questAm: 3 * 60, questPm: 2 * 60 }; // сколько минут досылаем пропущенное
const MAX_REPEATS = 4;               // максимум повторов после первого напоминания

const toMin = (t) => {
  const [h, m] = String(t ?? "0:0").slice(0, 5).split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const hhmm = (t) => String(t ?? "").slice(0, 5);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// пора отправлять: время подошло (с допуском крона) и ещё не поздно; d — минут прошло с этого времени
const isDue = (d, catchUp) => d >= -WINDOW && d < catchUp;

function mskNow(now) {
  const d = new Date(now.getTime() + TZ_SHIFT_MS);
  return { ymd: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

// смена «на N часов» без точного времени (duration_minutes) показывается как «2 ч», а не диапазоном
function timeLabel(s) {
  const d = Number(s.duration_minutes);
  if (d > 0) {
    const h = Math.floor(d / 60), m = d % 60;
    return h && m ? `${h} ч ${m} мин` : h ? `${h} ч` : `${m} мин`;
  }
  return `${hhmm(s.start_time)}–${hhmm(s.end_time)}`;
}

const BIRTHDAY_ADMIN_MIN = 9 * 60;   // админам о днях рождения — в 09:00 по Москве

function fmtDate(ymd) {
  const [, m, d] = String(ymd).split("-");
  return `${d}.${m}`;
}

// Возвращает список сообщений, которые надо отправить прямо сейчас.
// shifts: смены с employee_id (shift_date >= сегодня); settingsRows: строки notification_settings.
function planMessages(now, shifts, settingsRows, people) {
  const out = [];
  const settingsBy = new Map((settingsRows ?? []).map((s) => [s.employee_id, s]));
  const { ymd: today, minutes: nowMin } = mskNow(now);

  // 1) напоминания о смене и повторы
  for (const shift of shifts) {
    const emp = shift.employees;
    if (!emp || !(Number(emp.tg_id) > 0) || emp.is_active === false) continue;
    const st = settingsBy.get(shift.employee_id);

    if (shift.status === "tentative" || shift.no_time) continue; // под вопросом — свои уведомления; без времени напоминать «за N минут» не о чем
    if (shift.duration_minutes) continue; // у короткой смены нет точного начала — напоминание «за N минут» не имеет смысла, остаётся утренняя сводка
    const remind = st?.remind_minutes ?? 120;
    const repeat = st?.repeat_minutes ?? 0;
    const startMs = new Date(`${shift.shift_date}T${shift.start_time}${TZ_OFFSET}`).getTime();
    const minutesLeft = (startMs - now.getTime()) / 60000;
    if (minutesLeft < WINDOW) continue; // смена уже началась или вот-вот начнётся

    // последний из наступивших моментов: пропущенные более ранние не шлём пачкой
    let k = -1, at = 0;
    for (let i = 0; i <= (repeat > 0 ? MAX_REPEATS : 0); i++) {
      const moment = startMs - (remind - i * repeat) * 60000;
      if (moment >= startMs - WINDOW * 60000 || moment - now.getTime() > WINDOW * 60000) break;
      k = i;
      at = moment;
    }
    if (k < 0) continue;

    const title = k > 0 ? "⏰ Напоминание о смене (повтор)" : "⏰ Напоминание о смене";
    out.push({
      employeeId: shift.employee_id,
      chatId: Number(emp.tg_id),
      // не по id смены: импорт может пересоздать строку, а напоминать второй раз не нужно
      key: `shift:${shift.pvz_id}:${startMs}:${at}`,
      kind: k > 0 ? "repeat" : "reminder",
      text: `${title}\n\n🏢 ${esc(shift.pvz?.name ?? "ПВЗ")}\n📅 ${fmtDate(shift.shift_date)}, ${timeLabel(shift)}\n\nНе забудьте про смену!`,
    });
  }

  // 2) ежедневное напоминание со списком смен на сегодня (только у тех, кто сохранял настройки)
  const todayByEmp = new Map();
  for (const s of shifts) {
    if (s.shift_date !== today || !s.employee_id || s.status === "tentative") continue;
    if (!todayByEmp.has(s.employee_id)) todayByEmp.set(s.employee_id, []);
    todayByEmp.get(s.employee_id).push(s);
  }
  for (const [empId, list] of todayByEmp) {
    const st = settingsBy.get(empId);
    if (!st || !st.daily_time) continue;
    const emp = list[0].employees;
    if (!emp || !(Number(emp.tg_id) > 0) || emp.is_active === false) continue;
    if (!isDue(nowMin - toMin(st.daily_time), CATCH_UP.daily)) continue;

    list.sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
    const lines = list.map((s) => `🏢 ${esc(s.pvz?.name ?? "ПВЗ")}: ${s.no_time ? "время не назначено" : timeLabel(s)}`);
    out.push({
      employeeId: empId,
      chatId: Number(emp.tg_id),
      key: `daily:${today}`,
      kind: "daily",
      text: `☀️ Сегодня у вас ${list.length > 1 ? "смены" : "смена"}\n\n${lines.join("\n")}`,
    });
  }

  // 3) день рождения: админам в 09:00 по Москве — кто сегодня именинник (о себе именинник-админ не получает)
  if (isDue(nowMin - BIRTHDAY_ADMIN_MIN, CATCH_UP.birthday)) {
    const [ty, tm, td] = today.split("-").map(Number);
    const leap = (ty % 4 === 0 && ty % 100 !== 0) || ty % 400 === 0;
    const isBd = (p) => p.is_active !== false && p.birth_month && p.birth_day &&
      ((p.birth_month === tm && p.birth_day === td) || (!leap && tm === 2 && td === 28 && p.birth_month === 2 && p.birth_day === 29));
    const bdays = (people ?? []).filter(isBd);
    if (bdays.length) {
      for (const adm of (people ?? [])) {
        if (!adm.is_admin || adm.is_active === false || !(Number(adm.tg_id) > 0)) continue;
        const others = bdays.filter((p) => p.id !== adm.id);
        if (!others.length) continue;
        out.push({
          employeeId: adm.id,
          chatId: Number(adm.tg_id),
          key: `birthday:${today}`,
          kind: "birthday",
          text: `🎂 Сегодня день рождения: ${others.map((p) => esc(p.full_name)).join(", ")}`,
        });
      }
    }
  }
  return out;
}
// ---------- смены под вопросом («Имя?») ----------
// Этапы: 1 — появилась в графике, 2 — за сутки, 3 — за 12 часов, 4 — за час. Пока админ не убрал «?»
// и сотрудник не ответил. Ночью не пишем: то, что выпало на 22:00–08:00, уходит накануне в 21:00.
const QUIET_FROM = 22 * 60, QUIET_TO = 8 * 60, EVENING = 21 * 60;
const isQuiet = (min) => min >= QUIET_FROM || min < QUIET_TO;

function outOfNight(ms) {
  const { ymd, minutes } = mskNow(new Date(ms));
  if (!isQuiet(minutes)) return ms;
  const evening = new Date(`${ymd}T00:00:00${TZ_OFFSET}`).getTime() + EVENING * 60000;
  return minutes < QUIET_TO ? evening - 24 * 3600 * 1000 : evening;
}

function planConfirms(now, shifts) {
  if (isQuiet(mskNow(now).minutes)) return [];
  const out = [];
  const t = now.getTime();
  for (const s of shifts) {
    const emp = s.employees;
    if (s.status !== "tentative" || s.confirm_answer) continue;
    if (!emp || !(Number(emp.tg_id) > 0) || emp.is_active === false) continue;
    const start = new Date(`${s.shift_date}T${s.start_time}${TZ_OFFSET}`).getTime();
    if (start <= t) continue;
    const h = 3600 * 1000;
    const times = [0, outOfNight(start - 24 * h), outOfNight(start - 12 * h), start - h];
    let stage = 0;
    times.forEach((at, i) => { if (at <= t) stage = i + 1; });
    if (stage <= (s.confirm_stage ?? 0)) continue;

    // «Тася с 17?» — спрашиваем про время, «Тася?» — просто про выход
    const open = hhmm(s.pvz?.default_start_time), close = hhmm(s.pvz?.default_end_time);
    const exact = s.duration_minutes || hhmm(s.start_time) !== open || hhmm(s.end_time) !== close;
    const title = ["❓ Вас поставили в график под вопросом", "❓ Смена через сутки всё ещё под вопросом",
      "❓ Смена всё ещё под вопросом", "❗ Смена скоро, а ответа нет"][stage - 1];
    out.push({
      shiftId: s.id,
      stage,
      chatId: Number(emp.tg_id),
      text: `${title}\n\n🏢 ${esc(s.pvz?.name ?? "ПВЗ")}\n📅 ${fmtDate(s.shift_date)}${exact ? `, ${timeLabel(s)}` : ""}\n\n${exact ? "Выйдете в это время?" : "Выйдете на смену?"}`,
    });
  }
  return out;
}

// ---------- последняя смена перед зарплатой ----------
// Зарплата в основном наличными: админам говорим, кому удобно отдать её сегодня. Сумму не считаем —
// она в «Зарплате» (там все правила оплаты). Правила дней зарплаты те же, что в js/payout.js.
const PAYOUT_ADMIN_MIN = 10 * 60;
const BOSSES = ["иван", "светлана"]; // в зарплатах не участвуют

function payDayOf(today) {
  const [y, m, d] = today.split("-").map(Number);
  const day = d <= 15 ? 15 : new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${today.slice(0, 8)}${String(day).padStart(2, "0")}`;
}

// shifts: все смены с сегодняшнего дня; paid: id тех, кому за этот день зарплаты уже выдали
function planPayout(now, shifts, people, paid) {
  const { ymd: today, minutes } = mskNow(now);
  const payday = payDayOf(today);
  if (today >= payday || !isDue(minutes - PAYOUT_ADMIN_MIN, CATCH_UP.payout)) return [];

  const worked = (s) => s.employee_id && s.status !== "tentative" && !s.no_time && s.shift_date <= payday;
  const last = new Map(); // сотрудник → его последняя смена до зарплаты
  for (const s of shifts) {
    if (worked(s) && !(last.get(s.employee_id)?.shift_date > s.shift_date)) last.set(s.employee_id, s);
  }
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 24 * 3600 * 1000).toISOString().slice(0, 10);
  const section = (date, title) => {
    if (date >= payday) return "";
    const lines = [];
    for (const [id, s] of last) {
      const name = String(s.employees?.full_name ?? "").trim();
      if (s.shift_date !== date || paid?.has(id) || !name || BOSSES.includes(name.toLowerCase())) continue;
      const maybe = shifts.filter((t) => t.employee_id === id && t.status === "tentative" && t.shift_date > date && t.shift_date <= payday)
        .map((t) => fmtDate(t.shift_date)).sort().pop();
      lines.push(`• ${esc(name)}${maybe ? ` (? ${maybe})` : ""}`);
    }
    return lines.length ? `${title}:\n${lines.sort().join("\n")}` : "";
  };
  const parts = [section(today, "Сегодня"), section(tomorrow, "Завтра")].filter(Boolean);
  if (!parts.length) return [];
  const text = `💵 Последняя смена до зарплаты\n\n${parts.join("\n\n")}`;
  return (people ?? [])
    .filter((p) => p.is_admin && p.is_active !== false && Number(p.tg_id) > 0)
    .map((p) => ({ employeeId: p.id, chatId: Number(p.tg_id), key: `payout:${today}`, kind: "payout", text }));
}

// ---------- квест «Посылка» ----------
// Утром и вечером тем, у кого quest_players.notify, пока есть непройденная коробка.
// В день финала (needs_release) и позже не пишем.
const QUEST_MORNING = 10 * 60, QUEST_EVENING = 22 * 60;
const QUEST_NUDGES = [
  "А часики тикают...",
  "Кажется, что-то сегодня забыли мы",
  "Я понимаю, что затея глупо реализована, но без этого никуда",
];

function planQuest(now, steps, players) {
  const { ymd: today, minutes } = mskNow(now);
  const slot = isDue(minutes - QUEST_MORNING, CATCH_UP.questAm) ? "am" : isDue(minutes - QUEST_EVENING, CATCH_UP.questPm) ? "pm" : null;
  if (!slot) return [];
  const daily = (steps ?? []).filter((s) => !s.needs_release);
  const lastDay = daily.map((s) => mskNow(new Date(s.open_at)).ymd).sort().pop();
  if (!lastDay || today > lastDay) return [];
  const open = daily.filter((s) => new Date(s.open_at) <= now).length;

  const out = [];
  for (const p of players ?? []) {
    const emp = p.employees;
    if (!emp || !(Number(emp.tg_id) > 0) || emp.is_active === false) continue;
    const waiting = open - p.solved;
    if (p.finished || waiting <= 0) continue;
    const text = slot === "pm" ? QUEST_NUDGES[(open - 1) % QUEST_NUDGES.length]
      : waiting > 1 ? "📦 Вам приехала ещё одна посылка"
      : p.solved ? "📦 Приехала новая посылка" : "📦 Вам приехала посылка";
    out.push({ employeeId: p.employee_id, chatId: Number(emp.tg_id), key: `${today} ${slot}`, text });
  }
  return out;
}
// </logic>

const BOT_TOKEN = Deno.env.get("BOT_TOKEN");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const API = `https://api.telegram.org/bot${BOT_TOKEN}`;

const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

// "ok" | "blocked" (бот заблокирован, чата нет — повторять бесполезно) | "retry"
async function sendMessage(chatId, text, reply_markup) {
  try {
    const r = await fetch(`${API}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", reply_markup }),
    });
    if (r.ok) return "ok";
    console.error("sendMessage", chatId, r.status, await r.text());
    return r.status === 400 || r.status === 403 ? "blocked" : "retry";
  } catch (e) {
    console.error("sendMessage", e);
    return "retry";
  }
}

// Записывает в журнал всё разом и возвращает только то, что ещё не отправляли:
// пересекающиеся запуски крона не пришлют дважды.
async function claim(messages) {
  if (!messages.length) return [];
  const { data, error } = await supabase
    .from("notification_log")
    .upsert(messages.map((m) => ({ employee_id: m.employeeId, key: m.key })), { onConflict: "employee_id,key", ignoreDuplicates: true })
    .select("employee_id, key");
  if (error) throw error;
  const fresh = new Set((data ?? []).map((r) => `${r.employee_id} ${r.key}`));
  return messages.filter((m) => fresh.delete(`${m.employeeId} ${m.key}`));
}

Deno.serve(async (req) => {
  // только cron (секрет лежит в bot_secrets, наружу недоступен)
  const { data: sec } = await supabase.from("bot_secrets").select("value").eq("key", "cron").maybeSingle();
  if (!sec?.value || req.headers.get("x-cron-secret") !== sec.value) return new Response("forbidden", { status: 403 });
  const now = new Date();
  const { ymd: today } = mskNow(now);

  // дальше 31 дня не нужны ни напоминаниям, ни зарплате, а выборка не упрётся в лимит строк
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + 31 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const { data: shifts, error } = await supabase
    .from("shifts")
    .select("id, pvz_id, shift_date, start_time, end_time, duration_minutes, employee_id, status, no_time, confirm_stage, confirm_answer, pvz:pvz_id(name, marketplace, default_start_time, default_end_time), employees:employee_id(tg_id, full_name, is_active)")
    .not("employee_id", "is", null)
    .gte("shift_date", today)
    .lte("shift_date", until);
  if (error) {
    console.error(error);
    return new Response("error", { status: 500 });
  }

  // без настроек напоминания ушли бы не в то время — лучше подождать следующего запуска
  const { data: settingsRows, error: settingsError } = await supabase.from("notification_settings").select("*");
  if (settingsError) {
    console.error(settingsError);
    return new Response("error", { status: 500 });
  }

  // люди для напоминаний о днях рождения; если поля ещё нет в базе — просто пропускаем
  const { data: people } = await supabase
    .from("employees")
    .select("id, full_name, tg_id, is_admin, is_active, birth_day, birth_month")
    .eq("is_active", true);

  // если таблица выдач недоступна, напоминаем всех
  const { data: paidRows } = await supabase.from("salary_payouts").select("employee_id").eq("payday", payDayOf(today));
  const paid = new Set((paidRows ?? []).map((p) => p.employee_id));

  const messages = [
    ...planMessages(now, shifts ?? [], settingsRows ?? [], people ?? []),
    ...planPayout(now, shifts ?? [], people ?? [], paid),
  ];
  let sent = 0;
  const byKind = { reminder: 0, repeat: 0, daily: 0, birthday: 0, payout: 0 };
  for (const m of await claim(messages)) {
    const result = await sendMessage(m.chatId, m.text);
    if (result === "ok") {
      sent++;
      byKind[m.kind]++;
    } else if (result === "retry") {
      await supabase.from("notification_log").delete().eq("employee_id", m.employeeId).eq("key", m.key);
    }
  }

  let confirms = 0;
  for (const m of planConfirms(now, shifts ?? [])) {
    // сначала отмечаем этап: пересекающиеся запуски крона не пришлют дважды
    const { data: claimed } = await supabase.from("shifts").update({ confirm_stage: m.stage })
      .eq("id", m.shiftId).eq("status", "tentative").lt("confirm_stage", m.stage).select("id");
    if (!claimed?.length) continue;
    const kb = { inline_keyboard: [[{ text: "✅ Выйду", callback_data: `tc:y:${m.shiftId}` }, { text: "✖ Не смогу", callback_data: `tc:n:${m.shiftId}` }]] };
    const result = await sendMessage(m.chatId, m.text, kb);
    if (result === "ok") confirms++;
    else if (result === "retry") await supabase.from("shifts").update({ confirm_stage: m.stage - 1 }).eq("id", m.shiftId); // не дошло — повторим
  }

  const { data: questSteps } = await supabase.from("quest_steps").select("open_at, needs_release");
  const { data: questPlayers } = await supabase
    .from("quest_players")
    .select("employee_id, solved, finished, employees:employee_id(tg_id, is_active)")
    .eq("is_player", true).eq("notify", true);
  let quest = 0;
  for (const m of planQuest(now, questSteps ?? [], questPlayers ?? [])) {
    // сначала отмечаем отправку: пересекающиеся запуски крона не пришлют дважды
    const { data: claimed } = await supabase.from("quest_players").update({ notified: m.key })
      .eq("employee_id", m.employeeId).or(`notified.is.null,notified.neq."${m.key}"`).select("employee_id");
    if (!claimed?.length) continue;
    const result = await sendMessage(m.chatId, m.text);
    if (result === "ok") quest++;
    else if (result === "retry") await supabase.from("quest_players").update({ notified: null }).eq("employee_id", m.employeeId);
  }

  return new Response(JSON.stringify({ quest, confirms, sent, ...byKind }), { headers: { "Content-Type": "application/json" } });
});
