// Проверка выгрузки графика в .xlsx: файл читается обратно тем же разбором, что и при автоимпорте.
// node scripts/test-schedule-xlsx.js   (нужны пакеты exceljs@4.4.0 и xlsx@0.18.5)
const assert = require("assert");
const ScheduleXlsx = require("../js/schedule-xlsx.js");
const SheetImport = require("../js/sheet-import.js");
let ExcelJS, XLSX;
try { ExcelJS = require("exceljs"); XLSX = require("xlsx"); } catch (e) { console.log("SKIP schedule-xlsx: нет пакетов exceljs/xlsx"); process.exit(0); }

const pvz = [
  { id: "o", name: "Ярославский 1 Ozon", marketplace: "ozon", default_start_time: "10:00", default_end_time: "22:00" },
  { id: "w", name: "Некрасовский WB", marketplace: "wb", default_start_time: "09:00", default_end_time: "21:00" },
];
const s = (pvz_id, day, employee_id, start, end) => ({ pvz_id, date: `2027-01-${String(day).padStart(2, "0")}`, employee_id, start, end });
const shifts = [s("w", 2, "a", "09:00", "21:00"), s("w", 2, "b", "17:00", "21:00"), s("o", 31, null, "10:00", "15:00"),
  ...["a", "b", "c", "d", "e"].map((id) => s("o", 5, id, "10:00", "22:00"))];

(async () => {
  const wb = ScheduleXlsx.build(ExcelJS, { year: 2027, month: 0, pvz, shifts, name: (id) => "Имя" + id.toUpperCase() });
  const parsed = SheetImport.parseWorkbook(XLSX, await wb.xlsx.writeBuffer(), 2027);
  assert.deepStrictEqual(parsed.errors, []);
  assert.strictEqual(parsed.month, 1);
  assert.deepStrictEqual(parsed.blocks.map((b) => b.title), ["Некрасовский WB", "Ярославский к1 OZON"]);
  assert.deepStrictEqual(parsed.strays, []);
  parsed.blocks.forEach((b) => { assert.deepStrictEqual([b.errors, b.warnings], [[], []]); });
  const raw = (i, day) => parsed.blocks[i].days[day].entries.map((e) => e.raw);
  assert.deepStrictEqual(raw(0, 2), ["ИмяA", "ИмяB с 17"]);
  assert.deepStrictEqual(raw(1, 31), ["? до 15"]);
  assert.strictEqual(raw(1, 5).length, 5);
  console.log("OK   выгрузка графика в xlsx");
})();
