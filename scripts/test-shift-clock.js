// Проверка js/shift-clock.js: node scripts/test-shift-clock.js
const assert = require("assert");
const C = require("../js/shift-clock.js");

const at = (s) => Date.parse(s + "+03:00");
const shift = { shift_date: "2026-12-06", start_time: "09:00:00", end_time: "21:00:00" };

assert.strictEqual(C.state(shift, at("2026-12-04T12:00:00")).phase, "far");
assert.strictEqual(C.daysUntil("2026-12-06", at("2026-12-04T23:59:00")), 2);
const soon = C.state(shift, at("2026-12-05T21:00:00"));
assert.strictEqual(soon.phase, "soon");
assert.strictEqual(soon.progress, 0.5);
assert.strictEqual(C.fmtLeft(soon.left), "12 ч 0 м");
const going = C.state(shift, at("2026-12-06T15:00:00"));
assert.strictEqual(going.phase, "going");
assert.strictEqual(going.progress, 0.5);
assert.strictEqual(C.state(shift, at("2026-12-06T21:00:00")).phase, "over");
assert.strictEqual(C.fmtLeft(1000), "1 м");
const short = { shift_date: "2026-12-06", start_time: "09:00", end_time: "11:00", duration_minutes: 120 };
assert.strictEqual(C.state(short, at("2026-12-06T18:00:00")).phase, "short");
assert.strictEqual(C.isOver(short, at("2026-12-07T00:00:00")), true);
assert.strictEqual(C.today(at("2026-12-06T00:30:00")), "2026-12-06");
console.log("shift-clock: всё сходится");
