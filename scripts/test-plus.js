// «Имя+», «Имя*» и «Имя?»: разбор ячеек, оплата и расписание уведомлений о смене под вопросом
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { parseCell } = require("../js/sheet-import.js");
const Pay = require("../js/pay.js");

for (const t of ["Женя+", "Женя +", "Женя++"]) assert.deepStrictEqual([parseCell(t).name, parseCell(t).bonus, parseCell(t).star], ["Женя", true, false], t);
for (const t of ["Женя+ с 17", "Женя с 17+", "Женя + с 17"]) assert.deepStrictEqual([parseCell(t).name, parseCell(t).bonus, parseCell(t).from], ["Женя", true, "17:00"], t);
for (const t of ["Женя*", "Женя *"]) assert.deepStrictEqual([parseCell(t).name, parseCell(t).star], ["Женя", true], t);
assert.strictEqual(parseCell("Женя* с 17").kind, "error");
assert.deepStrictEqual([parseCell("Тася с 17?").name, parseCell("Тася с 17?").tentative], ["Тася", true]);

// заглавная «С» после имени — фамилия, строчная «с» без времени — сомнение
for (const [t, name, maybe] of [["Саша С", "Саша С", false], ["Саша С?", "Саша С", true], ["Саша С с 17", "Саша С", false], ["Саша с", "Саша", true], ["Катя с/до", "Катя", true], ["Яна ДО", "Яна", true]])
  assert.deepStrictEqual([parseCell(t).name, parseCell(t).tentative], [name, maybe], t);

for (const t of ["Выходной", "ВЫХОДНОЙ", "выходные!"]) assert.strictEqual(parseCell(t).kind, "none", t);

const pvz = { id: "p", name: "Тест", full_shift_pay: 3000, default_start_time: "09:00:00", default_end_time: "21:00:00" };
const ctx = { employee: () => ({}), firstShiftDate: () => null, fixedRules: () => [] };
const full = { shift_date: "2026-12-10", start_time: "09:00", end_time: "21:00", status: "confirmed" };
assert.strictEqual(Pay.shiftAmount(full, pvz, ctx), 3000);
assert.strictEqual(Pay.shiftAmount({ ...full, plus: true }, pvz, ctx), 3000);
assert.strictEqual(Pay.shiftAmount({ ...full, no_time: true }, pvz, ctx), 0);
assert.strictEqual(Pay.shiftAmount({ ...full, status: "tentative" }, pvz, ctx), 0);
assert.strictEqual(Pay.marksLabel([{ ...full, plus: true }, { ...full, shift_date: "2026-12-03", plus: true }, { ...full, no_time: true }]), "2 плюсика (03.12, 10.12) · 1 звёздочка (10.12)");
assert.deepStrictEqual([Pay.nameMark({ plus: true }, false), Pay.nameMark({ no_time: true }, true), Pay.nameMark({ plus: true, status: "tentative" }, false)], ["", "*", "?"]);

// уведомления: берём блок <logic> из функции
const src = fs.readFileSync(path.join(__dirname, "../supabase/functions/send-reminders/index.ts"), "utf8");
const logic = src.slice(src.indexOf("// <logic>"), src.indexOf("// </logic>"));
const { planConfirms } = new Function(logic + "; return { planConfirms };")();
const at = (s) => new Date(s + "+03:00");
const shift = (start, stage) => ({ id: "x", status: "tentative", shift_date: "2026-12-20", start_time: start, end_time: "21:00", confirm_stage: stage,
  employees: { tg_id: 1 }, pvz: { name: "Тест", default_start_time: "09:00", default_end_time: "21:00" } });
const stage = (now, start, done) => planConfirms(at(now), [shift(start, done)])[0]?.stage ?? 0;
assert.strictEqual(stage("2026-12-12T12:00", "09:00", 0), 1); // добавили в график
assert.strictEqual(stage("2026-12-12T23:00", "09:00", 0), 0); // ночью молчим
assert.strictEqual(stage("2026-12-19T09:00", "09:00", 1), 2); // за сутки
assert.strictEqual(stage("2026-12-19T21:00", "09:00", 2), 3); // за 12 часов
assert.strictEqual(stage("2026-12-20T08:00", "09:00", 3), 4); // за час
assert.strictEqual(stage("2026-12-19T21:00", "17:00", 2), 3); // 05:00 переносится на вечер накануне
assert.strictEqual(stage("2026-12-20T16:00", "17:00", 3), 4);
assert.strictEqual(stage("2026-12-19T12:00", "09:00", 2), 0); // между этапами не повторяем
assert.strictEqual(planConfirms(at("2026-12-19T09:00"), [{ ...shift("09:00", 1), confirm_answer: "yes" }]).length, 0);
console.log("plus/tentative: ok");

// импорт: смена того же человека правится на месте, а не пересоздаётся
const { buildPlan } = require("../js/sheet-import.js");
const run = (cell, shifts) => buildPlan({ year: 2026, month: 12, shifts, employees: [{ id: "e", full_name: "Тася" }], mappings: { pvz: { "т": "p" }, emp: {} }, pvzList: [pvz],
  parsed: { blocks: [{ title: "Т", errors: [], mp: "wb", days: { 20: { day: 20, entries: [{ cell: "A1", raw: cell, ...parseCell(cell) }] } } }] } });
const first = run("Тася с 17?", []).inserts[0];
assert.deepStrictEqual([first.status, first.start_time, first.plus], ["tentative", "17:00", false]);
const row = { ...first, id: "s1" };
assert.strictEqual(run("Тася с 17?", [row]).changeCount, 0);
const ok = run("Тася с 17", [row]);
assert.deepStrictEqual([ok.updates[0].id, ok.updates[0].status, ok.inserts.length, ok.deletes.length], ["s1", "confirmed", 0, 0]);
const plus = run("Тася*", [{ ...row, status: "confirmed", start_time: "09:00" }]);
assert.deepStrictEqual([plus.updates[0].no_time, plus.updates[0].plus, plus.deletes.length], [true, false, 0]);
console.log("import: ok");
