// Проверка отчётов в .xlsx: node scripts/test-report-xlsx.js (нужен пакет exceljs@4.4.0)
const assert = require("assert");
const ReportXlsx = require("../js/report-xlsx.js");
let ExcelJS;
try { ExcelJS = require("exceljs"); } catch (e) { console.log("SKIP report-xlsx: нет пакета exceljs"); process.exit(0); }

const list = [
  { date: "2026-12-02", pvz: "A", name: "Яна", start: "09:00", end: "21:00", status: "confirmed", amount: 3000 },
  { date: "2026-12-01", pvz: "A", name: "", start: "09:00", end: "21:00", status: "free", amount: "" },
  { date: "2026-12-03", pvz: "A", name: "Яна", start: "17:00", end: "21:00", status: "tentative", amount: 800 },
];
const bonuses = [{ name: "Яна", kind: "fine", amount: 500, reason: "опоздание" }, { name: "Коля", kind: "bonus", amount: 1000, reason: "" }];

(async () => {
  const open = async (wb) => { const x = new ExcelJS.Workbook(); await x.xlsx.load(await wb.xlsx.writeBuffer()); return x; };
  const month = await open(ReportXlsx.month(ExcelJS, { year: 2026, month: 11, list, bonuses }));
  assert.deepStrictEqual(month.worksheets.map((w) => w.name), ["Итоги", "Смены", "Бонусы и штрафы"]);
  const row = (ws, r) => ws.getRow(r).values.slice(1);
  const totals = month.getWorksheet("Итоги");
  assert.deepStrictEqual(row(totals, 4), ["Коля", 0, 0, 1000, 0, 1000]);
  assert.deepStrictEqual(row(totals, 5), ["Яна", 1, 3000, 0, 500, 2500]); // смену под вопросом не считаем
  assert.strictEqual(totals.getCell("F6").value.result, 3500);
  const shifts = month.getWorksheet("Смены");
  assert.strictEqual(shifts.getCell("D4").value, "— свободна —");
  assert.strictEqual(shifts.getCell("A4").value.toISOString().slice(0, 10), "2026-12-01");
  assert.strictEqual(shifts.getCell("G6").value, "Под вопросом");

  const pay = await open(ReportXlsx.payroll(ExcelJS, { year: 2026, month: 11, period: "first", people: [{ name: "Яна", shifts: 1, base: 3000, bonus: 0, fine: 500, total: 2500, marks: "" }] }));
  assert.strictEqual(pay.worksheets[0].getCell("A2").value, "Декабрь 2026, 1–15 число");
  const hist = await open(ReportXlsx.history(ExcelJS, { name: "Яна", list: list.filter((s) => s.name === "Яна"), bonuses: [{ name: "Яна", kind: "fine", amount: 500, month: "2026-12-01" }] }));
  assert.deepStrictEqual(hist.worksheets.map((w) => w.name), ["По месяцам", "Смены", "Бонусы и штрафы"]);
  assert.deepStrictEqual(row(hist.worksheets[0], 4), ["Декабрь 2026", 1, 3000, 0, 500, 2500]);
  // пустой отчёт тоже открывается
  await open(ReportXlsx.history(ExcelJS, { name: "Коля", list: [], bonuses: [] }));
  console.log("OK   отчёты в xlsx");
})();
