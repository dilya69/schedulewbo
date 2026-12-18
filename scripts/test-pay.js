// Проверка расчёта оплаты: node scripts/test-pay.js
// 1) эталонные случаи для js/pay.js (суммы посчитаны руками);
// 2) сверка тарифов с копией в edge-функции send-monthly-report (там свой код на TypeScript, пока не общий).
// Менял тарифы или правила? Запусти и поправь эталоны осознанно.
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const Pay = require("../js/pay.js");

let n = 0;
const eq = (actual, expected, label) => { assert.strictEqual(actual, expected, `${label}: получили ${actual}, ждали ${expected}`); n++; };

const turgWB = { name: "Тургенева WB", default_start_time: "09:00:00", default_end_time: "21:00:00", full_shift_pay: 3000 };
const noFixed = { name: "Без таблицы", default_start_time: "09:00:00", default_end_time: "21:00:00", full_shift_pay: 3000 };
const emps = {
  boss: { position: "Менеджер", trainee_from: null },
  tr: { position: "Стажер", trainee_from: "2026-11-10" },
  tr2: { position: "стажёр", trainee_from: null },
};
const firstShift = { tr2: "2026-11-05" };
const ctx = { employee: (id) => emps[id], firstShiftDate: (id) => firstShift[id] };
const sh = (emp, date, start, end, extra = {}) => ({ employee_id: emp, shift_date: date, start_time: start, end_time: end, ...extra });
const amount = (s, pvz = noFixed) => Pay.shiftAmount(s, pvz, ctx);

// обычные смены
eq(amount(sh("boss", "2026-11-20", "09:00", "21:00")), 3000, "полная смена");
eq(amount(sh("boss", "2026-11-20", "09:00", "15:00"), turgWB), 1600, "фикс. сумма 9–15 с 01.11");
eq(amount(sh("boss", "2026-10-20", "09:00", "15:00"), turgWB), 1500, "до 01.11 фикс. суммы нет: 6 ч × 250");
eq(amount(sh("boss", "2026-11-20", "09:00", "13:00")), 1000, "4 ч × 250 (началась до 17:00)");
eq(amount(sh("boss", "2026-11-20", "17:00", "21:00")), 800, "4 ч × 200 (началась с 17:00)");
eq(amount(sh("boss", "2026-11-20", "21:00", "09:00")), 0, "конец раньше начала");
eq(amount(sh("boss", "2026-11-20", "09:00", "21:00"), null), 0, "нет ПВЗ");

// ручная сумма и смена на N минут
eq(amount(sh("boss", "2026-11-20", "09:00", "21:00", { custom_amount: 1234 })), 1234, "ручная сумма");
eq(amount(sh("boss", "2026-11-20", "09:00", "21:00", { custom_amount: 0 })), 0, "ручная сумма 0 — это тоже сумма");
eq(amount(sh("boss", "2026-11-20", "09:00", "21:00", { custom_amount: "" })), 3000, "пустая ручная сумма игнорируется");
eq(amount(sh("boss", "2026-11-20", "09:00", "10:00", { duration_minutes: 120 })), 500, "2 ч × 250");
eq(amount(sh("boss", "2026-11-20", "17:00", "18:00", { duration_minutes: 120 })), 400, "2 ч × 200");

// стажёры
eq(amount(sh("tr", "2026-11-20", "09:00", "21:00")), 2700, "стажёр: полная смена 2700");
eq(amount(sh("tr", "2026-11-20", "09:00", "21:00"), { ...noFixed, full_shift_pay: 2500 }), 2500, "стажёр: не больше суммы ПВЗ");
eq(amount(sh("tr", "2026-11-20", "09:00", "15:00"), turgWB), 1200, "стажёр: фикс. суммы не действуют, 6 ч × 200");
eq(amount(sh("tr", "2026-12-10", "09:00", "21:00")), 3000, "стажёр: ровно через месяц стажировка кончилась (10.11 → до 09.12)");
eq(amount(sh("tr", "2026-12-09", "09:00", "21:00")), 2700, "стажёр: последний день стажировки 09.12");
eq(amount(sh("tr", "2026-11-09", "09:00", "21:00")), 3000, "стажёр: до первой смены обычная ставка");
eq(amount(sh("tr2", "2026-11-20", "09:00", "21:00")), 2700, "стажёр без trainee_from: месяц от самой ранней смены");

// фиксированные суммы из БД (ctx.fixedRules)
const rule = (s, e, amount, valid_from = "2026-11-01", rate_type = "fixed") => ({ start_time: s, end_time: e, amount, valid_from, rate_type });
const withRules = (rules) => ({ ...ctx, fixedRules: () => rules });
const amountDb = (s, rules, pvz = turgWB) => Pay.shiftAmount(s, pvz, withRules(rules));
const nov = sh("boss", "2026-11-20", "09:00", "15:00"), oct = sh("boss", "2026-10-20", "09:00", "15:00");
eq(amountDb(nov, [rule("09:00", "15:00", 1777)]), 1777, "правило из БД");
eq(amountDb(nov, [rule("09:00:00", "15:00:00", 1777)]), 1777, "время с секундами из БД");
eq(amountDb(nov, []), 1500, "правил нет вообще: смена 9–15 по часам (6 ч × 250), запасная таблица НЕ включается");
eq(amountDb(nov, [rule("09:00", "17:00", 2200)]), 1500, "правило на другой промежуток не подходит");
eq(amountDb(oct, [rule("09:00", "15:00", 1777)]), 1500, "valid_from позже даты смены: правило ещё не действует");
eq(amountDb(sh("boss", "2026-11-01", "09:00", "15:00"), [rule("09:00", "15:00", 1777)]), 1777, "valid_from включительно");
const versions = [rule("09:00", "15:00", 1600), rule("09:00", "15:00", 1800, "2026-12-01")];
eq(amountDb(nov, versions), 1600, "версии: до 01.12 старая сумма");
eq(amountDb(sh("boss", "2026-12-01", "09:00", "15:00"), versions), 1800, "версии: с 01.12 новая сумма");
eq(amountDb(sh("boss", "2026-12-20", "09:00", "15:00"), [...versions].reverse()), 1800, "версии: порядок записей не важен");
eq(amountDb(nov, [rule("09:00", "15:00", 1777, "2026-11-01", "hourly")]), 1500, "правило не fixed игнорируется");
eq(amountDb(sh("tr", "2026-11-20", "09:00", "15:00"), [rule("09:00", "15:00", 1777)]), 1200, "стажёр: правила не действуют");
eq(amountDb(sh("boss", "2026-11-20", "09:00", "21:00", { custom_amount: 5 }), [rule("09:00", "21:00", 1777)]), 5, "ручная сумма сильнее правила");
eq(amountDb(sh("boss", "2026-11-20", "09:00", "22:00"), [rule("09:00", "22:00", 3333)]), 3333, "правило на полную смену перекрывает сумму ПВЗ");
// личные ставки (ctx.personalRules)
const personal = (s, e, amount, valid_from = "2026-11-01") => ({ start_time: s, end_time: e, amount, valid_from });
const withPersonal = (rules, mine) => ({ ...ctx, fixedRules: () => rules, personalRules: (emp) => (emp === "boss" ? mine : []) });
eq(Pay.shiftAmount(nov, turgWB, withPersonal([rule("09:00", "15:00", 1600)], [personal("09:00", "15:00", 1900)])), 1900, "личная ставка сильнее общего правила");
eq(Pay.shiftAmount(sh("other", "2026-11-20", "09:00", "15:00"), turgWB, withPersonal([rule("09:00", "15:00", 1600)], [personal("09:00", "15:00", 1900)])), 1600, "чужая личная ставка не действует");
eq(Pay.shiftAmount(nov, turgWB, withPersonal([rule("09:00", "15:00", 1600, "2026-11-10")], [personal("09:00", "15:00", 1900)])), 1900, "личная сильнее, даже если общее правило новее");
eq(Pay.shiftAmount(nov, turgWB, withPersonal([rule("09:00", "15:00", 1600)], [personal("09:00", "17:00", 1900)])), 1600, "личная на другой промежуток не подходит");
eq(Pay.shiftAmount(nov, turgWB, { ...withPersonal(null, [personal("09:00", "15:00", 1900)]) }), 1900, "личная работает, даже если правила ПВЗ не загрузились");
eq(Pay.shiftAmount(sh("tr", "2026-11-20", "09:00", "15:00"), turgWB, { ...withPersonal([], []), personalRules: () => [personal("09:00", "15:00", 1900)] }), 1200, "стажёр: личные ставки не действуют");
eq(Pay.shiftAmount(nov, turgWB, { ...ctx, fixedRules: () => null }), 1600, "правила не загрузились (null): запасной FIXED_PAY");
eq(Pay.shiftAmount(oct, turgWB, { ...ctx, fixedRules: () => null }), 1500, "запасной FIXED_PAY тоже не действует до 01.11");

// общие ставки из БД (ctx.paySettings): история по датам
const st = (valid_from, rate_early, rate_late, late_from, trainee_full = 2700, trainee_hourly = 200) => ({ valid_from, rate_early, rate_late, late_from, trainee_full, trainee_hourly });
const withSt = (list) => ({ ...ctx, paySettings: () => list });
const baseSt = st("2000-01-01", 250, 200, 17), raiseSt = st("2026-12-01", 300, 220, 18, 3000, 250);
const amountSt = (s, list, pvz = noFixed) => Pay.shiftAmount(s, pvz, withSt(list));
const day4 = sh("boss", "2026-11-20", "09:00", "13:00"), dec4 = sh("boss", "2026-12-05", "09:00", "13:00");
eq(amountSt(day4, [baseSt]), 1000, "ставки из БД = прежние: 4 ч × 250");
eq(amountSt(day4, null), 1000, "ставки не загрузились (null): по умолчанию");
eq(amountSt(day4, []), 1000, "записей нет: по умолчанию");
eq(amountSt(day4, [baseSt, raiseSt]), 1000, "новая ставка до своей даты не действует");
eq(amountSt(dec4, [baseSt, raiseSt]), 1200, "с 01.12 новая ставка: 4 ч × 300");
eq(amountSt(dec4, [raiseSt, baseSt]), 1200, "порядок записей не важен");
eq(amountSt(sh("boss", "2026-12-01", "09:00", "13:00"), [baseSt, raiseSt]), 1200, "valid_from включительно");
eq(amountSt(sh("boss", "2026-12-05", "17:00", "21:00"), [baseSt, raiseSt]), 1200, "порог 18: смена с 17:00 ещё по дневной ставке 300");
eq(amountSt(sh("boss", "2026-12-05", "18:00", "21:00"), [baseSt, raiseSt]), 660, "с 18:00 вечерняя ставка 220");
eq(amountSt(day4, [raiseSt]), 1000, "до самой ранней записи — значения по умолчанию");
eq(amountSt(dec4, [st("2026-12-01", "300", "220", "18", "3000", "250")]), 1200, "числа из БД строками");
eq(amountSt(sh("boss", "2026-12-05", "09:00", "10:00", { duration_minutes: 120 }), [baseSt, raiseSt]), 600, "смена на 2 ч по новой ставке");
eq(amountSt(sh("tr", "2026-12-05", "09:00", "15:00"), [baseSt, raiseSt]), 1500, "стажёр: 6 ч × 250 по новой ставке стажёра");
eq(amountSt(sh("tr", "2026-12-05", "09:00", "21:00"), [baseSt, raiseSt]), 3000, "стажёр: полная смена по новой сумме");
eq(amountSt(sh("tr", "2026-12-05", "09:00", "21:00"), [baseSt, raiseSt], { ...noFixed, full_shift_pay: 2800 }), 2800, "стажёр: не больше суммы ПВЗ и при новой ставке");
eq(Pay.settingsOn(null, "2026-12-05").rate_early, 250, "settingsOn: нет списка");

// периоды
eq(Pay.inPeriod("2026-11-15", "first"), true, "15-е в первой половине");
eq(Pay.inPeriod("2026-11-16", "first"), false, "16-е не в первой");
eq(Pay.inPeriod("2026-11-16", "second"), true, "16-е во второй");
eq(Pay.inPeriod("2026-11-01", "full"), true, "весь месяц");

// бонусы и штрафы: половина по московскому дню добавления
eq(Pay.bfHalf({ period_month: "2026-11-01", created_at: "2026-11-14T20:59:59Z" }), "first", "14.11 23:59 МСК — первая");
eq(Pay.bfHalf({ period_month: "2026-11-01", created_at: "2026-11-15T21:00:00Z" }), "second", "16.11 00:00 МСК — вторая");
eq(Pay.bfHalf({ period_month: "2026-11-01", created_at: "2026-12-01T00:00:00Z" }), "second", "добавлен после конца месяца — вторая");
eq(Pay.bfHalf({ period_month: "2026-11-01", created_at: "2026-09-30T10:00:00Z" }), "first", "добавлен до начала месяца — первая");
eq(Pay.bfHalf({ period_month: "2026-11-01", created_at: null }), "first", "нет даты — первая");

// тикеты
eq(Pay.allowanceAmount({ amount: null }, "full"), 10000, "тикеты за месяц по умолчанию");
eq(Pay.allowanceAmount({ amount: null }, "first"), 5000, "тикеты за половину по умолчанию");
eq(Pay.allowanceAmount({ amount: "2500" }, "second"), 2500, "своя сумма за половину");
eq(Pay.allowanceAmount({ amount: 2500 }, "full"), 5000, "своя сумма за месяц = две половины");

// копия тарифов в edge-функции send-monthly-report
const edge = fs.readFileSync(path.join(__dirname, "../supabase/functions/send-monthly-report/index.ts"), "utf8");
const grab = (re, label) => { const m = edge.match(re); assert.ok(m, `в send-monthly-report не нашёл ${label}`); return m; };
const fixedSrc = grab(/const FIXED_PAY[^=]*=\s*(\{[\s\S]*?\});/, "FIXED_PAY")[1];
assert.deepStrictEqual(new Function(`return ${fixedSrc}`)(), Pay.FIXED_PAY, "FIXED_PAY в send-monthly-report разошёлся с js/pay.js"); n++;
const rates = grab(/RATE_EARLY = (\d+), RATE_LATE = (\d+), RATE_LATE_FROM = (\d+) \* 60;/, "ставки");
assert.deepStrictEqual(rates.slice(1).map(Number), [250, 200, 17], "ставки в send-monthly-report разошлись с js/pay.js"); n++;
const tr = grab(/TRAINEE_FULL = (\d+), TRAINEE_HOURLY = (\d+);/, "ставки стажёра");
assert.deepStrictEqual(tr.slice(1).map(Number), [2700, 200], "ставки стажёра в send-monthly-report разошлись с js/pay.js"); n++;
assert.strictEqual(grab(/FIXED_PAY_FROM = "([^"]+)"/, "FIXED_PAY_FROM")[1], Pay.FIXED_PAY_FROM, "FIXED_PAY_FROM разошёлся"); n++;

assert.ok(grab(/const DEFAULT_SETTINGS = \{ rate_early: RATE_EARLY, rate_late: RATE_LATE, late_from: RATE_LATE_FROM \/ 60, trainee_full: TRAINEE_FULL, trainee_hourly: TRAINEE_HOURLY \};/, "DEFAULT_SETTINGS")); n++;
// settingsOn в edge-функции: убираем типы TypeScript и сравниваем поведение с Pay.settingsOn на наборе случаев
const settingsSrc = grab(/function settingsOn\([\s\S]*?\n}\n/, "settingsOn")[0]
  .replace("(list: any[] | null, dateStr: string)", "(list, dateStr)").replace("let best: any = null;", "let best = null;").replace("(v: any, d: number)", "(v, d)");
const edgeSettingsOn = new Function("DEFAULT_SETTINGS", `${settingsSrc}\nreturn settingsOn;`)(Pay.DEFAULT_SETTINGS);
for (const list of [null, [], [baseSt], [baseSt, raiseSt], [raiseSt, baseSt], [raiseSt], [st("2026-12-01", "300", "220", "18", "3000", "250")], [{ valid_from: "2026-12-01", rate_early: null }]]) {
  for (const date of ["2026-01-01", "2026-11-30", "2026-12-01", "2027-03-15"]) {
    assert.deepStrictEqual(edgeSettingsOn(list, date), Pay.settingsOn(list, date), `settingsOn в send-monthly-report разошёлся с js/pay.js (${JSON.stringify(list)}, ${date})`); n++;
  }
}

console.log(`OK: ${n} проверок`);
