// Напоминания о сменах: время отправки, досылка после пропущенного запуска, ключи без дублей
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "../supabase/functions/send-reminders/index.ts"), "utf8");
const logic = src.slice(src.indexOf("// <logic>"), src.indexOf("// </logic>"));
const { planMessages } = new Function(logic + "; return { planMessages };")();

const at = (t) => new Date(t + "+03:00");
const shift = { id: "s", pvz_id: "p", employee_id: "e", shift_date: "2026-12-24", start_time: "09:00:00", end_time: "22:00:00",
  status: "confirmed", employees: { tg_id: 1, is_active: true }, pvz: { name: "Тест" } };
const plan = (now, settings) => planMessages(at(now), [shift], settings ? [{ employee_id: "e", ...settings }] : [], []);

// по умолчанию за 2 часа, досылаем до начала смены
assert.strictEqual(plan("2026-12-24T06:55").length, 0);
assert.strictEqual(plan("2026-12-24T07:00").length, 1);
assert.strictEqual(plan("2026-12-24T08:40")[0].key, plan("2026-12-24T07:00")[0].key);
assert.strictEqual(plan("2026-12-24T09:00").length, 0);

// за сутки: запуск в 09:00 упал, следующий досылает
const day = { remind_minutes: 1440, repeat_minutes: 0 };
assert.strictEqual(plan("2026-12-23T09:05", day)[0].kind, "reminder");

// повторы: у каждого свой ключ, пропущенные не копятся
const rep = { remind_minutes: 120, repeat_minutes: 30 };
const first = plan("2026-12-24T07:00", rep), second = plan("2026-12-24T07:30", rep);
assert.deepStrictEqual([first[0].kind, second[0].kind, second.length], ["reminder", "repeat", 1]);
assert.notStrictEqual(first[0].key, second[0].key);

// утренняя сводка: досылаем 3 часа
const daily = { remind_minutes: 5, daily_time: "04:00:00" };
assert.strictEqual(plan("2026-12-24T06:00", daily)[0].key, "daily:2026-12-24");
assert.strictEqual(plan("2026-12-24T07:05", daily).length, 0);
console.log("reminders: ok");
