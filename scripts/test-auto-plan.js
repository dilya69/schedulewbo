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
// пункты: без выбора — своя сеть по истории (разовая подмена гибридом не делает); выбор админа сильнее
{
  const two = [{ id: "w", marketplace: "wb" }, { id: "o", marketplace: "ozon" }].map((p) => ({ ...p, default_start_time: "09:00", default_end_time: "21:00" }));
  const past = (id, pvz_id, n) => Array.from({ length: n }, (_, i) => ({ pvz_id, employee_id: id, shift_date: `2027-01-${String(i + 1).padStart(2, "0")}`, start_time: "09:00", end_time: "21:00" }));
  const history = [...past("v", "w", 20), ...past("v", "o", 1), ...past("h", "w", 10), ...past("h", "o", 10)];
  const nets = (id) => AutoPlan.pastNets(AutoPlan.learn(history, two).people.get(id));
  assert.deepStrictEqual(nets("v"), ["wb"]);
  assert.deepStrictEqual(nets("h"), ["wb", "ozon"]);
  const goes = (places, list = two) => [...new Set(AutoPlan.build({ year: 2027, month: 1, pvz: list, places: new Map(), wishes: new Map(), history, staff: [man("v", { places })] }).filter((s) => s.employee_id).map((s) => s.pvz_id))].sort();
  assert.deepStrictEqual(goes({}), ["w"]);
  assert.deepStrictEqual(goes({ w: "no", o: "yes" }), ["o"]);
  const both = AutoPlan.check({ shifts: ["w", "o"].map((pvz_id, i) => ({ pvz_id, date: `2027-02-0${i + 1}`, employee_id: "v", start: "09:00", end: "21:00" })), pvz: two, history, wishes: new Map(), staff: [man("v", { places: { w: "yes", o: "good" } })] });
  assert.strictEqual(both.bad.size, 0);
  // пункт, добавленный после выбора, сам не разрешается
  assert.deepStrictEqual(goes({ w: "yes" }, [...two, { ...two[0], id: "n" }]), ["w"]);
  // пустая норма — как в прошлые месяцы, а не без ограничения
  const made = AutoPlan.build({ year: 2027, month: 1, pvz: two, places: new Map(), wishes: new Map(), history, staff: [man("v", { places: { w: "yes" } })] });
  assert.strictEqual(made.filter((s) => s.employee_id).length, 21);
}

// новый пункт (мало смен в истории) можно закрывать людьми своей сети и без настроек
{
  const list = [{ ...pvz[0], id: "old", marketplace: "wb" }, { ...pvz[0], id: "new", marketplace: "wb" }, { ...pvz[0], id: "oz", marketplace: "ozon" }];
  const history = [];
  for (let d = 1; d <= 31; d++) history.push({ pvz_id: "old", employee_id: "v", shift_date: `2027-01-${String(d).padStart(2, "0")}`, start_time: "09:00:00", end_time: "21:00:00" });
  const free = { id: "v", name: "v", cfg: null };
  const used = new Set(AutoPlan.build({ year: 2027, month: 1, pvz: list, places: new Map([["old", { weekday_people: 0, weekend_people: 0 }]]), wishes: new Map(), history, staff: [free] }).filter((s) => s.employee_id).map((s) => s.pvz_id));
  assert.deepStrictEqual([...used], ["new"]);
}

console.log("OK   автографик");
