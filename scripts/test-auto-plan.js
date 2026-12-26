// Проверки автографика: node scripts/test-auto-plan.js
const assert = require("assert");
const AutoPlan = require("../js/auto-plan.js");

const pvz = [{ id: "a", default_start_time: "09:00", default_end_time: "21:00" }];
const cfg = (x = {}) => ({ enabled: true, priority: 2, places: {}, busy: {}, vacations: [], full_count: null, part_count: null, ...x });
const run = (staff, extra = {}) => AutoPlan.build({ year: 2027, month: 1, pvz, places: new Map(), staff, wishes: new Map(), history: [], ...extra });
const man = (id, x) => ({ id, name: id, cfg: cfg(x) });

// лимит, отпуск, занятость, одна смена в день
let r = run([man("k", { full_count: 5 }), man("z", { vacations: [{ from: "2027-02-01", to: "2027-02-28" }] })]);
assert.strictEqual(r.filter((s) => s.employee_id === "k").length, 5);
assert.strictEqual(r.filter((s) => s.employee_id === "z").length, 0);
assert.strictEqual(r.filter((s) => !s.employee_id).length, 23);
r = run([man("k", { busy: { 1: { t: "no" } } })]);
assert.ok(r.every((s) => !s.employee_id === (AutoPlan.weekday(s.date) === 1)));
assert.strictEqual(new Set(r.map((s) => s.date)).size, r.length);

// пожелания: выходной запрещает; отмечены только «могу» — остальные дни нет
r = run([man("k")], { wishes: new Map([["k", { 3: { t: "off" } }]]) });
assert.strictEqual(r.find((s) => s.date === "2027-02-03").employee_id, null);
assert.strictEqual(r.filter((s) => s.employee_id).length, 27);
r = run([man("k")], { wishes: new Map([["k", { 3: { t: "full" } }]]) });
assert.deepStrictEqual(r.filter((s) => s.employee_id).map((s) => s.date), ["2027-02-03"]);

// может только с 17 — день делится на две неполные
r = run([man("k", { busy: { 1: { t: "range", from: "17:00", to: "23:00" } } }), man("z", { busy: { 1: { t: "range", from: "08:00", to: "17:00" } } })]);
const mon = r.filter((s) => s.date === "2027-02-01").map((s) => `${s.employee_id} ${s.start}-${s.end}`);
assert.deepStrictEqual(mon, ["z 09:00-17:00", "k 17:00-21:00"]);

// закрытый день и двое в смене
r = run([man("k")], { places: new Map([["a", { weekday_people: 2, weekend_people: 2, closed_dates: ["2027-02-01"] }]]) });
assert.ok(!r.some((s) => s.date === "2027-02-01"));
assert.strictEqual(r.filter((s) => s.date === "2027-02-02").length, 2);

// помощник из прошлых месяцев
const history = [];
for (let d = 1; d <= 31; d++) history.push({ pvz_id: "a", employee_id: "k", shift_date: `2027-01-${String(d).padStart(2, "0")}`, start_time: "17:00:00", end_time: "21:00:00" });
r = run([man("k"), man("z")], { history });
assert.strictEqual(r.filter((s) => s.start === "17:00").length, 28);

// проверка правок руками
const c = AutoPlan.check({ shifts: [{ pvz_id: "a", date: "2027-02-03", employee_id: "k", start: "09:00", end: "21:00" }], pvz, history: [], staff: [man("k", { full_count: 2, full_exact: true })], wishes: new Map([["k", { 3: { t: "off" } }]]) });
assert.strictEqual(c.bad.get(0), "просил выходной");
assert.strictEqual(c.rows[0].short, true);
// крупные зарплаты — по возможности на смене 15-го и в последний день, без смены числа смен
const dear = (s) => (s.employee_id === "k" ? 100 : 1);
const team = "kabcdefghijklmn".split("").map((id) => man(id, { full_count: 2 }));
r = run(team, { money: dear });
for (const day of AutoPlan.paydays(2027, 1)) assert.ok(r.some((s) => s.date === day && s.employee_id === "k"), day);
assert.strictEqual(r.filter((s) => s.employee_id === "k").length, 2);
// запреты сильнее: выходной 15-го не отменяется
r = run(team, { money: dear, wishes: new Map([["k", { 15: { t: "off" } }]]) });
assert.ok(!r.some((s) => s.date === "2027-02-15" && s.employee_id === "k"));
console.log("OK   автографик");
