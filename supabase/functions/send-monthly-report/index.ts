// supabase/functions/send-monthly-report/index.ts
//
// Запускается по расписанию (см. sql/migration_monthly_report.sql) —
// за несколько дней до автоочистки (1 числа) сама формирует CSV
// с данными за прошлый месяц (он вот-вот удалится), и присылает его
// каждому админу документом в Telegram. Заходить в приложение не нужно.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const BOT_TOKEN = Deno.env.get("BOT_TOKEN")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const API = `https://api.telegram.org/bot${BOT_TOKEN}`;

const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

// ---------- CSV ----------
// Разделитель — табуляция; кодировка (см. sendDocumentToChat ниже) — UTF-16LE
// с BOM, "родной" юникод-формат Excel — так кириллица не превращается
// в кракозябры ни на одной версии Excel, включая мобильную.
function csvField(v: unknown): string {
  const s = String(v ?? "");
  if (/["\t\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}
function csvRow(fields: unknown[]): string {
  return fields.map(csvField).join("\t") + "\r\n";
}

// ---------- расчёт суммы за смену (те же правила, что в приложении, js/app.js) ----------
// Полная смена (от открытия до закрытия ПВЗ) = pvz.full_shift_pay.
// Остальные смены = часы × 250 ₽/ч (начало до 17:00) или × 200 ₽/ч (с 17:00).
// Стажёр (в должности «стажер»), месяц со дня первой смены: полная смена 2700 (не больше суммы ПВЗ), остальное по 200 ₽/ч.
// Эти значения — по умолчанию: актуальные ставки лежат в БД (pay_settings, с историей по датам), см. settingsOn ниже.
const RATE_EARLY = 250, RATE_LATE = 200, RATE_LATE_FROM = 17 * 60;
const TRAINEE_FULL = 2700, TRAINEE_HOURLY = 200;
const DEFAULT_SETTINGS = { rate_early: RATE_EARLY, rate_late: RATE_LATE, late_from: RATE_LATE_FROM / 60, trainee_full: TRAINEE_FULL, trainee_hourly: TRAINEE_HOURLY };
const RE_TRAINEE = /стаж[её]р/i;
const FIXED_PAY_FROM = "2026-11-01";
const FIXED_PAY: Record<string, number> = { "Тургенева WB|9-15": 1600, "Тургенева WB|15-22": 1600,
  "Некрасовский WB|9-17": 2200, "Некрасовский WB|17-21": 800, "Некрасовский WB|15-21": 1500, "Некрасовский WB|9-15": 1500,
  "Серебрянка WB|9-17": 2200, "Серебрянка WB|17-21": 800, "Серебрянка WB|15-21": 1500, "Серебрянка WB|9-15": 1500,
  "Ярославский 4 WB|9-17": 2200, "Ярославский 4 WB|17-21": 800, "Ярославский 4 WB|15-21": 1500, "Ярославский 4 WB|9-15": 1500,
  "Тургенева Ozon|10-17": 2000,  "Тургенева Ozon|10-16": 1800,
  "Тургенева Ozon|10-15": 1400,
  "Тургенева Ozon|15-22": 1600,  "Тургенева Ozon|16-22": 1200,
  "Некрасовский Ozon|10-17": 2000,  "Некрасовский Ozon|10-16": 1800,
  "Некрасовский Ozon|10-15": 1400,
  "Некрасовский Ozon|15-22": 1600,  "Некрасовский Ozon|16-22": 1200,
  "Ярославский 4 Ozon|10-17": 2000,  "Ярославский 4 Ozon|10-16": 1800,
  "Ярославский 4 Ozon|10-15": 1400,
  "Ярославский 4 Ozon|15-22": 1600,  "Ярославский 4 Ozon|16-22": 1200,
  "Ярославский 1 Ozon|10-17": 1000,
  "Ярославский 1 Ozon|17-22": 1000,
  "Ярославский 1 Ozon|10-15": 800,
  "Ярославский 1 Ozon|15-22": 1200, "Ярославский 1 Ozon|16-22": 1200 };

function toMin(t: string | null | undefined): number {
  const s = String(t ?? "0:0").slice(0, 5);
  const [h, m] = s.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function addMonthsYmd(ymd: string, n: number): string {
  const [y, m, d] = String(ymd).split("-").map(Number);
  const total = (m - 1) + n;
  const ny = y + Math.floor(total / 12), nm = (total % 12) + 1;
  const last = new Date(ny, nm, 0).getDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

function isTraineeOn(shift: any, firstShiftByEmp: Map<string, string>): boolean {
  const e = shift.employees;
  if (!e || !RE_TRAINEE.test(e.position ?? "")) return false;
  const from = e.trainee_from ?? firstShiftByEmp.get(shift.employee_id);
  if (!from) return false;
  return shift.shift_date >= from && shift.shift_date < addMonthsYmd(from, 1);
}

// Фиксированные суммы по промежуткам: правила из БД (pvz_pay_rules, правит админ в админке).
// Логика та же, что в js/pay.js (fixedAmount). rules = null, если не удалось загрузить: тогда запасной FIXED_PAY.
function pickRule(shift: any, list: any[], s0: number, e0: number): any {
  let best: any = null;
  for (const r of list) {
    if (r.rate_type && r.rate_type !== "fixed") continue;
    if (toMin(r.start_time) !== s0 || toMin(r.end_time) !== e0) continue;
    const from = String(r.valid_from || "").slice(0, 10);
    if (from && shift.shift_date < from) continue;
    if (!best || from > String(best.valid_from || "").slice(0, 10)) best = r;
  }
  return best;
}

// Личные ставки сотрудника (employee_pay_rules) сильнее общего правила ПВЗ.
function fixedAmount(shift: any, pvz: any, s0: number, e0: number, rules: any[] | null, personal: any[]): number | null {
  const mine = pickRule(shift, personal, s0, e0);
  if (mine) return Number(mine.amount);
  if (!rules) {
    const v = FIXED_PAY[`${pvz.name}|${s0 / 60}-${e0 / 60}`];
    return v && shift.shift_date >= FIXED_PAY_FROM ? v : null;
  }
  const best = pickRule(shift, rules, s0, e0);
  return best ? Number(best.amount) : null;
}

// Общие ставки на дату смены (та же логика, что Pay.settingsOn в js/pay.js): запись с самой поздней valid_from не позже даты.
function settingsOn(list: any[] | null, dateStr: string) {
  let best: any = null;
  for (const r of list ?? []) {
    const from = String(r.valid_from || "").slice(0, 10);
    if (from && dateStr < from) continue;
    if (!best || from > String(best.valid_from || "").slice(0, 10)) best = r;
  }
  if (!best) return DEFAULT_SETTINGS;
  const num = (v: any, d: number) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? d : Number(v));
  return {
    rate_early: num(best.rate_early, DEFAULT_SETTINGS.rate_early), rate_late: num(best.rate_late, DEFAULT_SETTINGS.rate_late),
    late_from: num(best.late_from, DEFAULT_SETTINGS.late_from),
    trainee_full: num(best.trainee_full, DEFAULT_SETTINGS.trainee_full), trainee_hourly: num(best.trainee_hourly, DEFAULT_SETTINGS.trainee_hourly),
  };
}

function shiftAmount(shift: any, pvz: any, firstShiftByEmp: Map<string, string>, rulesByPvz: Map<string, any[]> | null, personalByEmp: Map<string, any[]>, paySettings: any[] | null): number {
  if (shift.status === "tentative") return 0;
  if (shift.custom_amount !== null && shift.custom_amount !== undefined) return Number(shift.custom_amount);
  if (!pvz || shift.no_time) return 0;

  const st = settingsOn(paySettings, shift.shift_date);
  const trainee = isTraineeOn(shift, firstShiftByEmp);
  const s0 = toMin(shift.start_time);
  const rate = trainee ? st.trainee_hourly : (s0 < st.late_from * 60 ? st.rate_early : st.rate_late);

  if (shift.duration_minutes) return (Number(shift.duration_minutes) / 60) * rate;

  const e0 = toMin(shift.end_time);
  if (e0 <= s0) return 0;

  // Фиксированные суммы по промежуткам (не для стажёров)
  if (!trainee) {
    const fixed = fixedAmount(shift, pvz, s0, e0, rulesByPvz ? (rulesByPvz.get(pvz.id) ?? []) : null,
      (personalByEmp.get(shift.employee_id) ?? []).filter((r: any) => r.pvz_id === pvz.id));
    if (fixed !== null) return fixed;
  }

  const isFull = s0 === toMin(pvz.default_start_time ?? "09:00") && e0 === toMin(pvz.default_end_time ?? "21:00");
  if (isFull) {
    const full = Number(pvz.full_shift_pay || 0);
    return trainee ? Math.min(st.trainee_full, full) : full;
  }
  return ((e0 - s0) / 60) * rate;
}

// строка -> байты UTF-16LE с BOM (см. комментарий у csvRow выше)
function toUtf16LEBytes(str: string): Uint8Array {
  const buf = new Uint8Array(2 + str.length * 2);
  buf[0] = 0xff;
  buf[1] = 0xfe;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    buf[2 + i * 2] = code & 0xff;
    buf[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return buf;
}

async function sendDocumentToChat(chatId: number, filename: string, content: string, caption: string) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  const blob = new Blob([toUtf16LEBytes(content)], { type: "text/csv;charset=utf-16le" });
  form.append("document", blob, filename);
  form.append("caption", caption);
  await fetch(`${API}/sendDocument`, { method: "POST", body: form });
}

Deno.serve(async (req) => {
  // только cron (секрет лежит в bot_secrets, наружу недоступен)
  const { data: sec } = await supabase.from("bot_secrets").select("value").eq("key", "cron").maybeSingle();
  if (!sec?.value || req.headers.get("x-cron-secret") !== sec.value) return new Response("forbidden", { status: 403 });
  try {
    const now = new Date();
    // хранятся два месяца: 1-го числа удаляется ПРОШЛЫЙ относительно сегодняшнего — его и присылаем
    const doomed = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const month = doomed.getMonth();
    const year = doomed.getFullYear();

    const from = `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const lastDay = new Date(year, month + 1, 0).getDate();
    const to = `${year}-${String(month + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;

    const [{ data: shifts }, { data: bf }, { data: pvzList }, { data: admins }, { data: payRules, error: payRulesErr }, { data: personalRules }, { data: paySettings, error: paySettingsErr }] = await Promise.all([
      supabase.from("shifts").select("*, employees:employee_id(full_name, position, trainee_from)").gte("shift_date", from).lte("shift_date", to),
      supabase.from("bonuses_fines").select("*, employees:employee_id(full_name)").eq("period_month", from),
      supabase.from("pvz").select("*"),
      supabase.from("employees").select("tg_id").eq("is_admin", true).eq("is_active", true),
      supabase.from("pvz_pay_rules").select("pvz_id, start_time, end_time, amount, rate_type, valid_from").eq("rate_type", "fixed"),
      supabase.from("employee_pay_rules").select("employee_id, pvz_id, start_time, end_time, amount, valid_from"),
      supabase.from("pay_settings").select("valid_from, rate_early, rate_late, late_from, trainee_full, trainee_hourly"),
    ]);
    // ставки не загрузились — считаем по значениям по умолчанию, но не молчим в логах
    if (paySettingsErr || !paySettings) console.error("pay_settings не загрузились, считаю по значениям по умолчанию:", paySettingsErr);
    const personalByEmp = new Map<string, any[]>();
    for (const r of personalRules ?? []) { const l = personalByEmp.get(r.employee_id) ?? []; l.push(r); personalByEmp.set(r.employee_id, l); }

    // правила не загрузились — считаем по встроенной таблице, но не молчим в логах
    let rulesByPvz: Map<string, any[]> | null = null;
    if (payRulesErr || !payRules) console.error("pvz_pay_rules не загрузились, считаю по запасному FIXED_PAY:", payRulesErr);
    else {
      rulesByPvz = new Map();
      for (const r of payRules) { const l = rulesByPvz.get(r.pvz_id) ?? []; l.push(r); rulesByPvz.set(r.pvz_id, l); }
    }

    if (!admins || admins.length === 0) {
      return new Response(JSON.stringify({ ok: true, sent: 0, reason: "no admins" }), { headers: { "Content-Type": "application/json" } });
    }

    const pvzById = new Map((pvzList ?? []).map((p: any) => [p.id, p]));

    // самая ранняя смена сотрудника в этом месяце — запасной вариант, если trainee_from ещё не записан
    const firstShiftByEmp = new Map<string, string>();
    (shifts ?? []).forEach((s: any) => {
      if (!s.employee_id) return;
      const cur = firstShiftByEmp.get(s.employee_id);
      if (!cur || s.shift_date < cur) firstShiftByEmp.set(s.employee_id, s.shift_date);
    });

    let csv = csvRow(["Дата", "ПВЗ", "Сотрудник", "Начало", "Конец", "Статус", "Сумма"]);
    (shifts ?? []).sort((a: any, b: any) => a.shift_date.localeCompare(b.shift_date)).forEach((s: any) => {
      const pvz = pvzById.get(s.pvz_id);
      const amount = s.employee_id ? Math.round(shiftAmount(s, pvz, firstShiftByEmp, rulesByPvz, personalByEmp, paySettings ?? null)) : "";
      const name = (s.employees?.full_name ?? "") + (s.plus ? "+" : "") + (s.no_time ? "*" : "") + (s.status === "tentative" ? "?" : "");
      csv += csvRow([s.shift_date, pvz?.name ?? "", name, s.no_time ? "" : String(s.start_time).slice(0,5), s.no_time ? "" : String(s.end_time).slice(0,5), s.status, amount]);
    });
    for (const [field, title] of [["plus", "Плюсики"], ["no_time", "Звёздочки"]]) {
      const marks = new Map<string, string[]>();
      (shifts ?? []).filter((s: any) => s[field] && s.status !== "tentative" && s.employee_id).forEach((s: any) => {
        const n = s.employees?.full_name ?? "—";
        marks.set(n, [...(marks.get(n) ?? []), `${s.shift_date.slice(8, 10)}.${s.shift_date.slice(5, 7)}`]);
      });
      csv += "\r\n" + csvRow([title]);
      csv += csvRow(["Сотрудник", "Сколько", "Даты"]);
      marks.forEach((dates, n) => { csv += csvRow([n, dates.length, dates.join(", ")]); });
    }
    csv += "\r\n" + csvRow(["Бонусы/Штрафы"]);
    csv += csvRow(["Сотрудник", "Тип", "Сумма", "Причина"]);
    (bf ?? []).forEach((b: any) => {
      csv += csvRow([b.employees?.full_name ?? "—", b.kind === "bonus" ? "Бонус" : "Штраф", b.amount, b.reason ?? ""]);
    });

    const monthsRu = ["январь","февраль","март","апрель","май","июнь","июль","август","сентябрь","октябрь","ноябрь","декабрь"];
    const filename = `данные_${year}_${month + 1}.csv`;
    const caption = `📄 Автоотчёт: данные за ${monthsRu[month]} ${year} будут удалены, как только начнётся новый месяц (1 числа). Сохраните этот файл, если нужно. Раздел «Бонусы/Штрафы» виден только администраторам — сотрудникам этот файл пересылать не нужно.`;

    let sent = 0;
    for (const a of admins) {
      if (a.tg_id && a.tg_id > 0) {
        await sendDocumentToChat(a.tg_id, filename, csv, caption);
        sent++;
      }
    }

    return new Response(JSON.stringify({ ok: true, sent }), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: String(e) }), { status: 500 });
  }
});
