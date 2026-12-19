// Проверка редактора тарифов (js/pay-editor.js): план изменений для фикс. сумм и общих ставок.
// Запуск: node scripts/test-pay-editor.js
const assert = require("assert");
const Editor = require("../js/pay-editor.js");

let n = 0;
const eq = (actual, expected, label) => { assert.deepStrictEqual(actual, expected, `${label}: получили ${JSON.stringify(actual)}, ждали ${JSON.stringify(expected)}`); n++; };

// ---------- фикс. суммы ----------
const row = (id, s, e, amount, from, extra = {}) => ({ id, s, e, amount: String(amount), from, del: false, origAmount: Number(amount), origFrom: from, ...extra });
const noAdd = { s: "", e: "", a: "", v: "2026-12-01" };
const plan = (rows, add = noAdd) => Editor.planFixed({ rows, add }, "pvz1");
const a = row("a", "09:00", "15:00", 1600, "2026-11-01"), b = row("b", "15:00", "22:00", 1600, "2026-11-01");

eq(plan([a, b]), { ops: [] }, "ничего не менялось — операций нет");
eq(plan([{ ...a, amount: "1700" }, b]), { ops: [{ kind: "update", id: "a", fields: { amount: 1700, valid_from: "2026-11-01" } }] }, "сумма изменена");
eq(plan([{ ...a, from: "2026-12-01" }, b]), { ops: [{ kind: "update", id: "a", fields: { amount: 1600, valid_from: "2026-12-01" } }] }, "дата изменена");
eq(plan([{ ...a, amount: "0" }, b]).ops.length, 1, "сумма 0 допустима");
eq(plan([a, { ...b, del: true }]), { ops: [{ kind: "delete", id: "b" }] }, "удаление");
eq(plan([{ ...a, amount: "" }, b]).error, "Укажи сумму (0 или больше)", "пустая сумма");
eq(plan([{ ...a, amount: "-5" }, b]).error, "Укажи сумму (0 или больше)", "отрицательная сумма");
eq(plan([{ ...a, from: "" }, b]).error, "Укажи дату «с»", "пустая дата");
eq(plan([{ ...a, from: "2026-13-45" }, b]).error, "Укажи дату «с»", "невозможная дата");

// новое правило
const add = (s, e, amount, v = "2026-12-01") => ({ s, e, a: amount, v });
eq(plan([a, b], add("09:00", "17:00", "2200")).ops, [{ kind: "add", rule: { pvz_id: "pvz1", start_time: "09:00", end_time: "17:00", amount: 2200, label: "9–17", valid_from: "2026-12-01" } }], "новое правило");
eq(plan([a], add("09:30", "17:00", "2200")).ops[0].rule.label, "9:30–17", "подпись с минутами");
eq(plan([a], add("17:00", "09:00", "2200")).error, "У нового правила конец должен быть позже начала", "конец раньше начала");
eq(plan([a], add("09:00", "", "2200")).error, "У нового правила конец должен быть позже начала", "не заполнен конец");
eq(plan([a], add("09:00", "17:00", "")).error, "Укажи сумму нового правила", "нет суммы нового правила");
eq(plan([a], add("09:00", "17:00", "100", "")).error, "Укажи дату «с» нового правила", "нет даты нового правила");
eq(plan([a], add("09:00", "15:00", "1800", "2026-11-01")).error, "Такое правило (промежуток и дата) уже есть", "дубль существующего");
eq(plan([a], add("09:00", "15:00", "1800", "2026-12-01")).ops.length, 1, "тот же промежуток с новой датой = новая версия тарифа");
eq(plan([a, { ...b, from: "2026-11-01" }, row("c", "09:00", "15:00", 1700, "2026-12-01")].map((r) => (r.id === "c" ? { ...r, from: "2026-11-01" } : r))).error,
  "Правило 09:00–15:00 с 01.11.2026 встречается дважды", "правка создаёт дубль промежутка и даты");
// удаляемая запись освобождает место: удалить старую и добавить такую же дату можно, удаления идут первыми
eq(plan([{ ...a, del: true }], add("09:00", "15:00", "1800", "2026-11-01")).ops.map((o) => o.kind), ["delete", "add"], "удалить и добавить на ту же дату");
eq(plan([{ ...a, amount: "1700" }, { ...b, del: true }], add("09:00", "17:00", "2200")).ops.map((o) => o.kind), ["delete", "update", "add"], "порядок: удаления, правки, новое");

// ---------- общие ставки ----------
const rec = (id, valid_from, early, late, from, tfull = 2700, thour = 200) => ({ id, valid_from, rate_early: early, rate_late: late, late_from: from, trainee_full: tfull, trainee_hourly: thour });
const base = rec("base", "2000-01-01", 250, 200, 17), next = rec("next", "2026-12-01", 300, 220, 18, 3000, 250);
const form = (over = {}) => ({ early: "250", late: "200", from: "17", tfull: "2700", thour: "200", date: "2026-12-01", del: [], ...over });
const ps = (f, list) => Editor.planSettings(f, list);
const fields = (o = {}) => ({ rate_early: 250, rate_late: 200, late_from: 17, trainee_full: 2700, trainee_hourly: 200, ...o });

eq(ps(form(), [base]), { ops: [] }, "ставки не менялись — записи не создаются");
eq(ps(form({ early: "300" }), [base]), { ops: [{ kind: "add", fields: fields({ rate_early: 300, valid_from: "2026-12-01" }) }] }, "новая ставка = новая запись с датой");
eq(ps(form({ early: "300", date: "2000-01-01" }), [base]), { ops: [{ kind: "update", id: "base", fields: fields({ rate_early: 300, valid_from: "2000-01-01" }) }] }, "та же дата = правка записи");
eq(ps(form({ early: "300", late: "220", from: "18", tfull: "3000", thour: "250" }), [base, next]), { ops: [] }, "значения уже действуют на эту дату");
eq(ps(form({ early: "350" }), [base, next]).ops[0], { kind: "update", id: "next", fields: fields({ rate_early: 350, valid_from: "2026-12-01" }) }, "правка записи по её дате");
eq(ps(form({ date: "2027-01-01", early: "300", late: "220", from: "18", tfull: "3000", thour: "250" }), [base]).ops.length, 1, "дата в будущем");
eq(ps(form({ del: ["next"] }), [base, next]), { ops: [{ kind: "delete", id: "next" }] }, "отметили «удалить», ставки вернулись к базовым — только удаление");
eq(ps(form({ del: ["next"], early: "400" }), [base, next]).ops.map((o) => o.kind), ["delete", "add"], "удалить и сразу задать новую на ту же дату");
eq(ps(form({ del: ["base"] }), [base]).error, "Нельзя удалить все записи", "нельзя удалить всё");
eq(ps(form({ early: "300" }), []).ops.length, 1, "пустая таблица: первая запись создаётся");
eq(ps(form(), []), { ops: [] }, "пустая таблица и значения по умолчанию: записывать нечего");
for (const [over, label] of [[{ early: "" }, "пустая ставка"], [{ late: "-1" }, "отрицательная ставка"], [{ tfull: "abc" }, "ставка не число"], [{ thour: "" }, "пустая ставка стажёра"]]) {
  assert.ok(ps(form(over), [base]).error, label); n++;
}
eq(ps(form({ from: "24" }), [base]).error, "Вечерний час — целое число от 0 до 23", "час 24");
eq(ps(form({ from: "17.5" }), [base]).error, "Вечерний час — целое число от 0 до 23", "дробный час");
eq(ps(form({ from: "" }), [base]).error, "Вечерний час — целое число от 0 до 23", "пустой час");
eq(ps(form({ date: "" }), [base]).error, "Укажи дату, с которой ставки действуют", "нет даты");

// ---------- разметка ----------
const html = Editor.fixedHtml([{ id: "x1", start_time: "09:00:00", end_time: "15:00:00", amount: 1600, valid_from: "2026-11-01" }], "2026-12-01");
assert.ok(html.includes('data-rid="x1"') && html.includes("09:00–15:00") && html.includes('id="pe_v" value="2026-12-01"'), "fixedHtml: строка правила и форма нового"); n++;
const shtml = Editor.settingsHtml([base, next], { rate_early: 300, rate_late: 220, late_from: 18, trainee_full: 3000, trainee_hourly: 250 }, "2026-12-01");
assert.ok(shtml.includes('id="ps_early"') && shtml.includes('value="300"') && shtml.includes('data-sid="next"'), "settingsHtml: поля и история"); n++;
assert.ok(shtml.includes('data-sid="base"') && shtml.split('data-f="del"').length === 2, "settingsHtml: удалить можно все записи, кроме самой ранней"); n++;
eq(Editor.summary({ rate_early: 250, rate_late: 200, late_from: 17, trainee_full: 2700, trainee_hourly: 200 }).includes("до 17:00"), true, "summary");
assert.ok(!Editor.fixedHtml([{ id: '"><script>', start_time: "09:00", end_time: "15:00", amount: 1, valid_from: "2026-11-01" }], "2026-12-01").includes("<script>"), "id экранируется"); n++;

// ---------- чтение формы из DOM (на заглушках) ----------
const fakeRow = (dataset, f) => ({ dataset, querySelector: (sel) => f[(sel.match(/data-f="(\w+)"/) || [])[1]] || null });
const fakeRoot = (rowsSel, rows, fieldsById = {}) => ({
  querySelectorAll: (sel) => (sel.startsWith(rowsSel) ? rows : []),
  querySelector: (sel) => fieldsById[sel.replace("#", "")] || null,
});
const readF = Editor.readFixed(fakeRoot(".pe-row", [fakeRow({ rid: "a", s: "09:00", e: "15:00", amount: "1600", from: "2026-11-01" },
  { amount: { value: "1700" }, from: { value: "2026-11-01" }, del: { checked: false } })], { pe_s: { value: "10:00" }, pe_e: { value: "16:00" }, pe_a: { value: "1800" }, pe_v: { value: "2026-12-01" } }));
eq(readF, { rows: [{ id: "a", s: "09:00", e: "15:00", amount: "1700", from: "2026-11-01", del: false, origAmount: 1600, origFrom: "2026-11-01" }], add: { s: "10:00", e: "16:00", a: "1800", v: "2026-12-01" } }, "readFixed: строки и новое правило");
eq(Editor.planFixed(readF, "p").ops.map((o) => o.kind), ["update", "add"], "readFixed → planFixed");
const readS = Editor.readSettings(fakeRoot(".pe-srow", [fakeRow({ sid: "next" }, { del: { checked: true } }), fakeRow({ sid: "x" }, { del: { checked: false } })],
  { ps_early: { value: "300" }, ps_late: { value: "220" }, ps_from: { value: "18" }, ps_tfull: { value: "3000" }, ps_thour: { value: "250" }, ps_date: { value: "2026-12-01" } }));
eq(readS, { early: "300", late: "220", from: "18", tfull: "3000", thour: "250", date: "2026-12-01", del: ["next"] }, "readSettings: поля и отмеченные на удаление");

// ---------- личные ставки сотрудника ----------
const prow = (id, pvz, s, e, amount, from, extra = {}) => ({ id, pvz, s, e, amount: String(amount), from, del: false, origAmount: Number(amount), origFrom: from, ...extra });
const padd = (pvz, s, e, a, v = "2026-12-01") => ({ pvz, s, e, a, v });
const pp = (rows, add = { pvz: "", s: "", e: "", a: "", v: "2026-12-01" }) => Editor.planPersonal({ rows, add }, "emp1");
const p1 = prow("p1", "pvzA", "09:00", "17:00", 2500, "2026-11-01"), p2 = prow("p2", "pvzB", "09:00", "17:00", 2500, "2026-11-01");

eq(pp([p1, p2]), { ops: [] }, "личные: ничего не менялось");
eq(pp([{ ...p1, amount: "2700" }, p2]), { ops: [{ kind: "update", id: "p1", fields: { amount: 2700, valid_from: "2026-11-01" } }] }, "личные: сумма изменена");
eq(pp([p1, { ...p2, del: true }]), { ops: [{ kind: "delete", id: "p2" }] }, "личные: удаление");
eq(pp([p1], padd("pvzC", "15:00", "21:00", "1900")).ops, [{ kind: "add", rule: { employee_id: "emp1", pvz_id: "pvzC", start_time: "15:00", end_time: "21:00", amount: 1900, label: "15–21", valid_from: "2026-12-01" } }], "личные: новое правило с сотрудником и ПВЗ");
eq(pp([p1], padd("", "15:00", "21:00", "1900")).error, "Выбери ПВЗ для нового правила", "личные: без ПВЗ нельзя");
eq(pp([p1], padd("pvzA", "09:00", "17:00", "2600", "2026-11-01")).error, "Такое правило (ПВЗ, промежуток и дата) уже есть", "личные: дубль на том же ПВЗ");
eq(pp([p1], padd("pvzB", "09:00", "17:00", "2600", "2026-11-01")).ops.length, 1, "личные: тот же промежуток на другом ПВЗ — можно");
eq(pp([p1], padd("pvzA", "09:00", "17:00", "2600", "2026-12-01")).ops.length, 1, "личные: тот же ПВЗ и промежуток с новой датой = новая версия");
eq(pp([p1, { ...p2, pvz: "pvzA" }]).error, "Правило 09:00–17:00 с 01.11.2026 встречается дважды", "личные: правка создаёт дубль");
eq(pp([{ ...p1, del: true }], padd("pvzA", "09:00", "17:00", "2600", "2026-11-01")).ops.map((o) => o.kind), ["delete", "add"], "личные: удалить и добавить на ту же дату");
eq(pp([p1], padd("pvzA", "17:00", "09:00", "100")).error, "У нового правила конец должен быть позже начала", "личные: конец раньше начала");
eq(pp([{ ...p1, amount: "" }]).error, "Укажи сумму (0 или больше)", "личные: пустая сумма");
eq(pp([], undefined), { ops: [] }, "личные: пустая форма (у начальников блока нет)");
// фикс. суммы ПВЗ не затронуты рефакторингом: ошибка дубля прежняя, без слова «ПВЗ»
eq(plan([a], add("09:00", "15:00", "1800", "2026-11-01")).error, "Такое правило (промежуток и дата) уже есть", "фикс.: текст ошибки дубля прежний");

// чтение формы личных ставок (на заглушках DOM)
const readP = Editor.readPersonal(fakeRoot(".pe-prow", [fakeRow({ rid: "p1", pvz: "pvzA", s: "09:00", e: "17:00", amount: "2500", from: "2026-11-01" },
  { amount: { value: "2600" }, from: { value: "2026-11-01" }, del: { checked: false } })], { pp_pvz: { value: "pvzB" }, pp_s: { value: "15:00" }, pp_e: { value: "21:00" }, pp_a: { value: "1900" }, pp_v: { value: "2026-12-01" } }));
eq(readP, { rows: [{ id: "p1", pvz: "pvzA", s: "09:00", e: "17:00", amount: "2600", from: "2026-11-01", del: false, origAmount: 2500, origFrom: "2026-11-01" }], add: { pvz: "pvzB", s: "15:00", e: "21:00", a: "1900", v: "2026-12-01" } }, "readPersonal: строки и новое правило");
eq(Editor.planPersonal(readP, "e").ops.map((o) => o.kind), ["update", "add"], "readPersonal → planPersonal");

// разметка
const pvzs = [{ id: "pvzA", name: "Некрасовский WB" }, { id: "pvzB", name: 'Тургенева <b>"Ozon"' }];
const phtml = Editor.personalHtml([{ id: "p1", pvz_id: "pvzA", start_time: "09:00:00", end_time: "17:00:00", amount: 2500, valid_from: "2026-11-01" }], pvzs, "2026-12-01");
assert.ok(phtml.includes('data-rid="p1"') && phtml.includes('data-pvz="pvzA"') && phtml.includes("09:00–17:00") && phtml.includes("Некрасовский WB"), "personalHtml: строка и название ПВЗ"); n++;
assert.ok(phtml.includes('<details class="pe-det" open>') && phtml.includes("Настроено: 1"), "personalHtml: раскрыт, когда ставки есть"); n++;
assert.ok(phtml.includes('id="pp_pvz"') && phtml.includes('<option value="pvzA">Некрасовский WB</option>') && phtml.includes('id="pp_v" value="2026-12-01"'), "personalHtml: форма нового правила"); n++;
assert.ok(!phtml.includes('<b>"Ozon"') && phtml.includes("&lt;b&gt;&quot;Ozon&quot;"), "personalHtml: названия ПВЗ экранируются"); n++;
assert.ok(!Editor.personalHtml([], pvzs, "2026-12-01").includes(" open>"), "personalHtml: без ставок блок свёрнут"); n++;
assert.ok(Editor.personalHtml([], pvzs, "2026-12-01").includes("Личных ставок нет") && Editor.personalHtml([], pvzs, "2026-12-01").includes("Не настроены"), "personalHtml: пустой список"); n++;

console.log(`OK: ${n} проверок`);
