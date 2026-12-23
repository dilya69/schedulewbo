// «Когда выдать зарплату» и уведомление админам о последней смене перед зарплатой
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const Payout = require("../js/payout.js");

assert.strictEqual(Payout.payDay(2026, 11, "first"), "2026-12-15");
assert.strictEqual(Payout.payDay(2027, 1, "second"), "2027-02-28");
assert.strictEqual(Payout.defaultHalf(2026, 11, "2026-12-09"), "first");
assert.strictEqual(Payout.defaultHalf(2026, 11, "2026-12-22"), "second");
assert.strictEqual(Payout.defaultHalf(2026, 10, "2026-12-09"), "second");

const s = (date, extra) => ({ shift_date: date, status: "confirmed", ...extra });
const i = Payout.info([s("2026-12-22"), s("2026-12-10"), s("2026-12-29", { status: "tentative" }), s("2026-12-30", { no_time: true })], 2026, 11, "second");
assert.deepStrictEqual([i.date, i.maybe, Payout.maybeMark(i)], ["2026-12-22", "2026-12-29", "? 29.12"]);
const none = Payout.info([], 2026, 11, "second");
assert.deepStrictEqual([none.date, none.maybe], ["2026-12-31", null]);
const rows = [{ info: none, amount: 5 }, { info: i, amount: 10 }, { info: i, amount: 1 }];
const view = (today) => Payout.groups(rows, today).map((g) => [g.label, g.total]);
assert.deepStrictEqual(view("2026-12-20"), [["22.12", 11], ["31.12 · зарплата", 5]]);
assert.deepStrictEqual(view("2026-12-22"), [["Сегодня", 11], ["31.12 · зарплата", 5]]);
assert.deepStrictEqual(view("2026-12-23"), [["Уже отработали", 11], ["31.12 · зарплата", 5]]);
assert.deepStrictEqual(view("2027-01-03"), [["22.12", 11], ["31.12 · зарплата", 5]]);

assert.deepStrictEqual([Payout.rest(3000, 0), Payout.rest(3000.4, 3000), Payout.rest(3500, 3000), Payout.rest(2500, 3000)], [3000, 0, 500, -500]);
assert.strictEqual(Payout.paidMap([{ employee_id: "a", payday: "2026-12-31", amount: "100" }, { employee_id: "a", payday: "2026-12-31", amount: 50 }, { employee_id: "a", payday: "2026-12-15", amount: 7 }], "2026-12-31").get("a"), 150);
const done = Payout.groups([{ info: i, amount: 0, paid: 10 }, { info: none, amount: 5, paid: 0 }], "2026-12-22");
assert.deepStrictEqual(done.map((g) => [g.label, g.total]), [["31.12 · зарплата", 5], ["Выдано", 10]]);

const src = fs.readFileSync(path.join(__dirname, "../supabase/functions/send-reminders/index.ts"), "utf8");
const logic = src.slice(src.indexOf("// <logic>"), src.indexOf("// </logic>"));
const { planPayout, payDayOf } = new Function(logic + "; return { planPayout, payDayOf };")();
for (const d of ["2026-12-01", "2026-12-15", "2026-12-16", "2027-02-20", "2028-02-20"]) {
  const [y, m, day] = d.split("-").map(Number);
  assert.strictEqual(payDayOf(d), Payout.payDay(y, m - 1, day <= 15 ? "first" : "second"), "день зарплаты в send-reminders разошёлся: " + d);
}

const admin = { id: "a", tg_id: 1, is_admin: true, is_active: true, full_name: "Админ" };
const shift = (emp, name, date, extra) => ({ employee_id: emp, shift_date: date, start_time: "09:00:00", end_time: "22:00:00", status: "confirmed",
  employees: { full_name: name }, pvz: { name: "Тургенева", marketplace: "wb" }, ...extra });
const shifts = [
  shift("1", "Женя", "2026-12-22"), shift("1", "Женя", "2027-01-02"),
  shift("2", "Тася", "2026-12-22"), shift("2", "Тася", "2026-12-29"),
  shift("3", "Лера", "2026-12-22"), shift("3", "Лера", "2026-12-28", { status: "tentative" }),
  shift("4", "Иван", "2026-12-22"),
];
const at = (t) => new Date(t + "+03:00");
const people = [admin, { ...admin, id: "b", tg_id: 2, is_admin: false }];
const text = (now, paid) => planPayout(at(now), shifts, people, paid)[0]?.text ?? "";
const today = text("2026-12-22T10:00");
assert.strictEqual(planPayout(at("2026-12-22T10:00"), shifts, people).length, 1);
assert.ok(today.includes("Сегодня") && today.includes("Женя") && today.includes("Лера (? 28.12)") && !today.includes("Тася") && !today.includes("Иван") && !today.includes("Завтра"));
const eve = text("2026-12-21T10:00");
assert.ok(eve.includes("Завтра") && eve.includes("Женя") && !eve.includes("Сегодня"));
assert.ok(!text("2026-12-22T10:00", new Set(["1"])).includes("Женя"));
assert.strictEqual(text("2026-12-22T09:00"), "");
assert.ok(text("2026-12-22T12:00")); // пропущенный в 10:00 запуск досылаем
assert.strictEqual(text("2026-12-22T22:00"), "");
assert.strictEqual(planPayout(at("2026-12-30T10:00"), [shift("1", "Женя", "2026-12-31")], [admin]).length, 0);
console.log("payout: ok");
