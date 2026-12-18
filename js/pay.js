// ============================================================
// PAY — единые правила расчёта оплаты. Чистая логика без DOM и Supabase:
// используется и мини-приложением (app.js), и админкой (admin-pay.js), и проверяется в Node (scripts/test-pay.js).
//
// ТАРИФЫ
// Полная смена (от открытия до закрытия ПВЗ) = фиксированная сумма ПВЗ (pvz.full_shift_pay).
// Любая другая смена = часы × ставка: по умолчанию 250 ₽/ч, если началась до 17:00, и 200 ₽/ч, если с 17:00.
// Эти общие ставки (и ставки стажёра) хранятся в БД (pay_settings) с историей по датам, админ меняет их в админке и
// в мини-приложении (Управление ПВЗ → «Общие ставки»). Константы ниже — значения по умолчанию на случай, если
// настройки не загрузились (они же — базовая запись миграции).
// Для типовых промежутков действуют фиксированные суммы: они хранятся в БД (pvz_pay_rules), админ меняет их
// в админке (Управление ПВЗ → «Фикс. суммы») и в мини-приложении (карточка «Тариф» ПВЗ). Правило действует для смен
// с даты valid_from; если на один промежуток несколько правил, берётся с самой поздней valid_from, не позже даты смены.
// Личное правило (employee_id) действует только для этого сотрудника и сильнее общего правила ПВЗ.
// FIXED_PAY ниже — запасной вариант на случай, если правила не удалось загрузить (и источник начальных данных миграции).
// Стажёр (слово «стажёр» в должности) в течение месяца со дня первой смены: полная смена 2700 ₽
// (но не больше суммы самого ПВЗ), остальные смены по 200 ₽/ч, фиксированные суммы не действуют.
//
// КОНТЕКСТ (ctx) — откуда брать данные о сотруднике, чтобы модуль не зависел от состояния приложения:
//   ctx.employee(empId)       → { position, trainee_from } или undefined
//   ctx.firstShiftDate(empId) → «ГГГГ-ММ-ДД» самой ранней смены (нужна, пока trainee_from не записан в базе)
//   ctx.personalRules(empId, pvzId) → [{ start_time, end_time, amount, valid_from }] личные ставки сотрудника (необязательно)
//   ctx.fixedRules(pvzId)     → [{ start_time, end_time, amount, rate_type, valid_from }] правила этого ПВЗ из БД;
//                               null/отсутствует = правила не загружены, тогда работает запасной FIXED_PAY
//   ctx.paySettings()         → [{ valid_from, rate_early, rate_late, late_from, trainee_full, trainee_hourly }] общие ставки
//                               из БД (необязательно; нет или пусто = значения по умолчанию)
// ============================================================
const Pay = (() => {
  const RATE_EARLY = 250, RATE_LATE = 200, RATE_LATE_FROM = 17 * 60;
  const TRAINEE_FULL = 2700, TRAINEE_HOURLY = 200;
  const DEFAULT_SETTINGS = { rate_early: RATE_EARLY, rate_late: RATE_LATE, late_from: RATE_LATE_FROM / 60, trainee_full: TRAINEE_FULL, trainee_hourly: TRAINEE_HOURLY };
  const RE_TRAINEE = /стаж[её]р/i;
  const FIXED_PAY_FROM = "2026-11-01";
  const FIXED_PAY = { "Тургенева WB|9-15": 1600, "Тургенева WB|15-22": 1600,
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

  // Тикеты: 5 000 ₽ за каждую половину месяца (1–15 и 16–конец), «весь месяц» = две половины
  const TICKET_HALF_PAY = 5000;

  const toMin = (t) => { const [h, m] = String(t || "0:0").slice(0, 5).split(":").map(Number); return (h || 0) * 60 + (m || 0); };

  function addMonthsYmd(ymd, n) {
    const [y, m, d] = String(ymd).split("-").map(Number);
    const total = (m - 1) + n;
    const ny = y + Math.floor(total / 12), nm = (total % 12) + 1;
    const last = new Date(ny, nm, 0).getDate();
    return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
  }

  const isTraineePosition = (position) => RE_TRAINEE.test(position || "");

  // Действует ли у сотрудника стажировка на эту дату: месяц со дня первой смены (trainee_from в базе;
  // пока он не записан — берём самую раннюю смену).
  function isTraineeOn(empId, dateStr, ctx) {
    if (!empId || !dateStr) return false;
    const e = ctx.employee(empId);
    if (!e || !isTraineePosition(e.position)) return false;
    const from = e.trainee_from || ctx.firstShiftDate(empId);
    if (!from) return false;
    return dateStr >= from && dateStr < addMonthsYmd(from, 1);
  }

  // Фиксированная сумма за смену ровно с s0 до e0 (в минутах) или null, если такого правила нет.
  function fixedAmount(shift, pvz, s0, e0, ctx) {
    const rules = typeof ctx.fixedRules === "function" ? ctx.fixedRules(pvz.id) : null;
    // личное правило сотрудника (ctx.personalRules) сильнее общего правила ПВЗ; среди равных — самое позднее valid_from
    const personal = typeof ctx.personalRules === "function" ? (ctx.personalRules(shift.employee_id, pvz.id) || []) : [];
    const pick = (list) => {
      let best = null;
      for (const r of list) {
        if (r.rate_type && r.rate_type !== "fixed") continue;
        if (toMin(r.start_time) !== s0 || toMin(r.end_time) !== e0) continue;
        const from = String(r.valid_from || "").slice(0, 10);
        if (from && shift.shift_date < from) continue;
        if (!best || from > String(best.valid_from || "").slice(0, 10)) best = r;
      }
      return best;
    };
    const mine = pick(personal);
    if (mine) return Number(mine.amount);
    if (!rules) { // правила ПВЗ не загружены: запасная встроенная таблица
      const v = FIXED_PAY[`${pvz.name}|${s0 / 60}-${e0 / 60}`];
      return v && shift.shift_date >= FIXED_PAY_FROM ? v : null;
    }
    const best = pick(rules);
    return best ? Number(best.amount) : null;
  }

  // Отработанная смена: не «Имя?» (ждём отмашки) и не «Имя+» без времени
  const isWorked = (s) => s.status !== "tentative" && !s.no_time;
  // Отметки «+» (смена с надбавкой) и «*» (без времени, только надбавка) видят только админы
  const markDates = (shifts, field) => shifts.filter((s) => s[field] && s.status !== "tentative").map((s) => s.shift_date).sort();
  const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many);
  function marksLabel(shifts) {
    return [["plus", "плюсик", "плюсика", "плюсиков"], ["no_time", "звёздочка", "звёздочки", "звёздочек"]]
      .map(([field, ...words]) => {
        const d = markDates(shifts, field);
        return d.length ? `${d.length} ${plural(d.length, ...words)} (${d.map((x) => `${x.slice(8, 10)}.${x.slice(5, 7)}`).join(", ")})` : "";
      })
      .filter(Boolean).join(" · ");
  }
  const marksShort = (shifts) => ["plus", "no_time"].map((f, i) => { const n = markDates(shifts, f).length; return n ? `${"+*"[i]}${n}` : ""; }).filter(Boolean).join(" ");
  // знак у имени: «?» виден всем, «+» и «*» — только админу
  const nameMark = (s, admin) => (admin && s.plus ? "+" : "") + (admin && s.no_time ? "*" : "") + (s.status === "tentative" ? "?" : "");

  // Общие ставки на дату смены: запись pay_settings с самой поздней valid_from не позже этой даты.
  // Нет записей (или все позже даты) — значения по умолчанию. Числа из БД приходят и строками, приводим явно.
  function settingsOn(list, dateStr) {
    let best = null;
    for (const r of list || []) {
      const from = String(r.valid_from || "").slice(0, 10);
      if (from && dateStr < from) continue;
      if (!best || from > String(best.valid_from || "").slice(0, 10)) best = r;
    }
    if (!best) return DEFAULT_SETTINGS;
    const num = (v, d) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? d : Number(v));
    return {
      rate_early: num(best.rate_early, DEFAULT_SETTINGS.rate_early), rate_late: num(best.rate_late, DEFAULT_SETTINGS.rate_late),
      late_from: num(best.late_from, DEFAULT_SETTINGS.late_from),
      trainee_full: num(best.trainee_full, DEFAULT_SETTINGS.trainee_full), trainee_hourly: num(best.trainee_hourly, DEFAULT_SETTINGS.trainee_hourly),
    };
  }

  function shiftAmount(shift, pvz, ctx) {
    if (shift.status === "tentative") return 0;
    if (shift.custom_amount !== undefined && shift.custom_amount !== null && shift.custom_amount !== "") {
      return Number(shift.custom_amount);
    }
    if (!pvz || shift.no_time) return 0;

    const st = settingsOn(typeof ctx.paySettings === "function" ? ctx.paySettings() : null, shift.shift_date);
    const trainee = isTraineeOn(shift.employee_id, shift.shift_date, ctx);
    const s0 = toMin(shift.start_time);
    const rate = trainee ? st.trainee_hourly : (s0 < st.late_from * 60 ? st.rate_early : st.rate_late);

    // смена «на N часов» без точного времени: часы × ставка
    if (shift.duration_minutes) return (shift.duration_minutes / 60) * rate;

    const e0 = toMin(shift.end_time);
    if (e0 <= s0) return 0;

    if (!trainee) {
      const fixed = fixedAmount(shift, pvz, s0, e0, ctx);
      if (fixed !== null) return fixed;
    }

    const isFull = s0 === toMin(pvz.default_start_time || "09:00") && e0 === toMin(pvz.default_end_time || "21:00");
    if (isFull) {
      const full = Number(pvz.full_shift_pay || 0);
      return trainee ? Math.min(st.trainee_full, full) : full;
    }
    return ((e0 - s0) / 60) * rate;
  }

  // Период расчёта: «full» (весь месяц), «first» (1–15), «second» (16–конец)
  function inPeriod(dateStr, period) {
    if (!period || period === "full") return true;
    const day = Number(String(dateStr).slice(8, 10));
    if (period === "first") return day <= 15;
    if (period === "second") return day >= 16;
    return true;
  }

  // К какой половине месяца относится бонус/штраф — по дню, когда он добавлен (московское время):
  // 1–15 → «first», 16 и дальше → «second». Если добавлен уже после конца своего месяца — это вторая половина,
  // если до его начала — первая.
  function bfHalf(b) {
    const [py, pm] = String(b.period_month).slice(0, 10).split("-").map(Number);
    const created = b.created_at ? new Date(b.created_at) : null;
    if (!created || isNaN(created)) return "first";
    const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(created); // ГГГГ-ММ-ДД
    const [cy, cm, cd] = iso.split("-").map(Number);
    if (cy === py && cm === pm) return cd <= 15 ? "first" : "second";
    return cy * 12 + cm > py * 12 + pm ? "second" : "first";
  }

  function bfInPeriod(b, period) {
    if (!period || period === "full") return true;
    return bfHalf(b) === period;
  }

  // Сумма надбавки (тикетов) за период: задана за половину месяца, за «весь месяц» — две половины
  function allowanceAmount(a, period) {
    const half = a.amount !== null && a.amount !== undefined && a.amount !== "" ? Number(a.amount) : TICKET_HALF_PAY;
    return half * (!period || period === "full" ? 2 : 1);
  }

  return { shiftAmount, settingsOn, isWorked, marksLabel, marksShort, nameMark, isTraineeOn, isTraineePosition, inPeriod, bfHalf, bfInPeriod, allowanceAmount, TICKET_HALF_PAY, FIXED_PAY, FIXED_PAY_FROM, DEFAULT_SETTINGS };
})();

if (typeof module !== "undefined") module.exports = Pay;
