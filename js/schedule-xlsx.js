// ============================================================
// График на месяц в .xlsx в том же виде, что и рабочий файл графика
// (из него работает автоимпорт): календарная сетка, блок на пункт.
// Чистая логика, ExcelJS передаётся снаружи (тест: scripts/test-schedule-xlsx.js).
// ============================================================
const ScheduleXlsx = (() => {
  const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
  const WD = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  const pad2 = (n) => String(n).padStart(2, "0");
  const hhmm = (t) => String(t || "").slice(0, 5);

  // цвета и порядок блоков из рабочего файла: заголовок пункта, дни недели, строки имён по очереди
  const STYLES = {
    "некрасовский|wb": ["FFC5FF", "D6C7FD", ["E7DEFE", "FFE1FF", "FFB3FF"]],
    "некрасовский|ozon": ["DEEBF7", "FFD966", ["DEEBF7", "DBDBDB"]],
    "ярославский 4|wb": ["FFF2CC", "FFD966", ["FFF2CC", "EDEDED", "FFD966"]],
    "ярославский 1|wb": ["FBE5D6", "F4B183", ["FBE5D6", "EDEDED", "F4B183"]],
    "ярославский 4|ozon": ["B4C7E7", "FFD966", ["DEEBF7", "DBDBDB"]],
    "ярославский 1|ozon": ["B1EBE0", "BDD7EE", ["CAF2EA", "DBDBDB"]],
    "серебрянка|wb": ["E7FFA3", "FFD966", ["E7FFA3", "E2F0D9"]],
    "серебрянка|ozon": ["B9E1D2", "95D1BA", ["B9E1D2", "E1ECDE"]],
    "тургенева|wb": ["99FF99", "FFD966", ["D4F8DA", "EDEDED", "A5F1B2"]],
    "тургенева|ozon": ["B2E2F8", "FFD966", ["B2E2F8", "EDEDED"]],
  };
  const PLAIN = ["E6E8EE", "D9DCE3", ["F3F4F8"]];
  const baseName = (p) => p.name.replace(/(^|\s)(wb|ozon|вб|озон)(?=\s|$)/gi, " ").replace(/\s+/g, " ").trim();
  const styleKey = (p) => `${baseName(p).toLowerCase().replace(/ё/g, "е")}|${p.marketplace}`;
  const order = (p) => { const i = Object.keys(STYLES).indexOf(styleKey(p)); return i < 0 ? 100 : i; };
  // «Ярославский к1 OZON» — так пункты называются в файле
  const title = (p) => p.sheet_title || `${baseName(p).replace(/^(Ярославский)\s+(\d+)/i, "$1 к$2")} ${p.marketplace === "wb" ? "WB" : "OZON"}`;

  // «», «с 17», «до 15», «с 15 до 17» — как пишут в ячейке после имени
  function timeLabel(start, end, p) {
    const open = hhmm(p.default_start_time || "09:00"), close = hhmm(p.default_end_time || "21:00");
    const t = (x) => hhmm(x).replace(/^0/, "").replace(/:00$/, "");
    const from = hhmm(start) > open ? `с ${t(start)}` : "", to = hhmm(end) < close ? `до ${t(end)}` : "";
    return `${from} ${to}`.trim();
  }

  const thin = { style: "thin" }, medium = { style: "medium" };
  const box = { left: medium, right: medium, top: medium, bottom: medium };
  const fill = (rgb) => ({ type: "pattern", pattern: "solid", fgColor: { argb: "FF" + rgb } });
  const middle = { horizontal: "center", vertical: "middle", shrinkToFit: true };
  const times = (size) => ({ name: "Times New Roman", size, bold: true, italic: true });

  // shifts: [{pvz_id, date: "ГГГГ-ММ-ДД", employee_id|null, start, end}], name(id) — как писать человека в файле
  function build(ExcelJS, { year, month, pvz, shifts, name }) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("График", { pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.columns = [1.7, ...Array(7).fill([4.3, 14, 4.7]).flat()].map((width) => ({ width: width + 0.7 }));
    let row = 1;
    const put = (r, c, value, style) => { const x = ws.getCell(r, c); if (value !== "") x.value = value; Object.assign(x, style); return x; };
    const merged = (r1, c1, r2, c2, value, style) => {
      ws.mergeCells(r1, c1, r2, c2);
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) put(r, c, "", style);
      ws.getCell(r1, c1).value = value;
    };

    merged(row, 2, row, 22, MONTHS[month], { font: times(26), fill: fill("CCFFFF"), alignment: middle, border: { left: thin, right: thin, bottom: thin } });
    ws.getRow(row).height = 30.75;
    row++;

    const days = new Date(year, month + 1, 0).getDate();
    const offset = (new Date(year, month, 1).getDay() + 6) % 7;
    for (const p of [...pvz].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, "ru"))) {
      const [titleRgb, headRgb, nameRgb] = STYLES[styleKey(p)] || PLAIN;
      merged(row, 2, row + 1, 22, title(p), { font: times(24), fill: fill(titleRgb), alignment: middle, border: box });
      ws.getRow(row).height = 27;
      row += 2;
      WD.forEach((d, i) => merged(row, 2 + i * 3, row, 4 + i * 3, d, { font: { name: "Calibri", size: 12, bold: true }, fill: fill(headRgb), alignment: middle, border: box }));
      row++;

      const mine = shifts.filter((s) => s.pvz_id === p.id);
      for (let start = 1 - offset; start <= days; start += 7) {
        const week = Array.from({ length: 7 }, (_, i) => (start + i >= 1 && start + i <= days ? start + i : null));
        // сначала кто с открытия, затем помощники по времени прихода
        const names = week.map((d) => (!d ? [] : mine.filter((s) => s.date === `${year}-${pad2(month + 1)}-${pad2(d)}`)
          .sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end))
          .map((s) => `${s.employee_id ? name(s.employee_id) : "?"} ${timeLabel(s.start, s.end, p)}`.trim())));
        const lines = Math.max(4, ...names.map((x) => x.length));
        week.forEach((d, i) => {
          const c = 2 + i * 3;
          put(row, c, "", { font: { bold: true }, border: { left: medium } });
          put(row, c + 2, d || "", { font: { name: "Monotype Corsiva", size: 14, bold: true }, fill: fill("EDEDED"), alignment: middle, border: { left: medium, right: i === 6 ? medium : undefined, bottom: medium } });
          for (let l = 0; l < lines; l++) {
            const tint = d ? nameRgb[l] : null;
            put(row + 1 + l, c, "", { border: { left: medium } });
            put(row + 1 + l, c + 1, names[i][l] || "", { font: times(12), alignment: middle, ...(tint ? { fill: fill(tint) } : {}) });
            put(row + 1 + l, c + 2, "", { border: i === 6 ? { right: medium } : {} });
          }
          put(row + 1 + lines, c, "", { border: { left: medium, bottom: medium } });
          put(row + 1 + lines, c + 1, "", { border: { bottom: medium } });
          put(row + 1 + lines, c + 2, "", { border: { bottom: medium, right: i === 6 ? medium : undefined } });
        });
        ws.getRow(row).height = 19.5;
        for (let l = 1; l <= lines; l++) ws.getRow(row + l).height = 15.75;
        ws.getRow(row + 1 + lines).height = 6;
        row += lines + 2;
      }
      row++;
      // по этой строке импорт понимает, где кончается сетка пункта
      merged(row, 1, row + 1, 4, "Комментарии:", { font: { name: "Calibri", size: 11 }, alignment: { vertical: "middle" } });
      row += 6;
    }
    return wb;
  }

  return { build, timeLabel, title, MONTHS };
})();

if (typeof module !== "undefined") module.exports = ScheduleXlsx;
