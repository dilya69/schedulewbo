// ============================================================
// Отчёты в .xlsx: зарплата, смены, данные за месяц, история сотрудника.
// Одно оформление для мини-приложения, админки и отчёта 28-го числа
// (копия: supabase/functions/_shared/report-xlsx.js, сверяет check-duplicates.js).
// Чистая логика, ExcelJS передаётся снаружи (тест: scripts/test-report-xlsx.js).
// ============================================================
const ReportXlsx = (() => {
  const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
  const STATUS = { free: "Свободна", pending: "Есть отклики", assigned: "Назначена", confirmed: "Подтверждена", tentative: "Под вопросом" };
  const INK = "1F2430", MUTED = "6B7280", HEAD = "E9ECF3", ZEBRA = "F7F8FB", LINE = "D5D9E2", DAY = "8B93A7";
  const fill = (rgb) => ({ type: "pattern", pattern: "solid", fgColor: { argb: "FF" + rgb } });
  const line = (rgb, style = "thin") => ({ style, color: { argb: "FF" + rgb } });
  const font = (size, x = {}) => ({ name: "Calibri", size, color: { argb: "FF" + INK }, ...x });
  // типы колонок: формат числа и выравнивание
  const TYPES = {
    text: { align: "left" },
    center: { align: "center" },
    num: { align: "center", fmt: "0" },
    money: { align: "right", fmt: '#,##0 "₽";[Red]-#,##0 "₽";"—"' },
    date: { align: "left", fmt: "dd.mm.yyyy" },
    wrap: { align: "left", wrap: true },
  };
  // отступ от края ячейки, чтобы соседние колонки не слипались
  const pad = (horizontal) => (horizontal === "center" ? { horizontal } : { horizontal, indent: 1 });
  const round = (n) => Math.round(Number(n || 0) * 100) / 100;
  // дата Excel без сдвига часового пояса
  const day = (ymd) => new Date(`${String(ymd).slice(0, 10)}T00:00:00Z`);

  // columns: [{title, width, type, sum}], rows: массивы значений; breakOn — номер колонки,
  // при смене значения в которой проводим заметную черту (дни в списке смен)
  function sheet(wb, { name, title, subtitle = "", columns, rows, breakOn = null, mark = () => null }) {
    const ws = wb.addWorksheet(name, {
      views: [{ state: "frozen", ySplit: 3, showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: columns.length > 5 ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "3:3",
        margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0, footer: 0 } },
    });
    ws.columns = columns.map((c) => ({ width: c.width }));
    const n = columns.length;
    const band = (r, text, height, style) => {
      ws.mergeCells(r, 1, r, n);
      const x = ws.getCell(r, 1);
      x.value = text;
      Object.assign(x, style);
      ws.getRow(r).height = height;
    };
    band(1, title, 30, { font: font(16, { bold: true, color: { argb: "FFFFFFFF" } }), fill: fill(INK), alignment: { vertical: "middle", horizontal: "left", indent: 1 } });
    band(2, subtitle, 18, { font: font(10, { color: { argb: "FF" + MUTED } }), alignment: { vertical: "middle", horizontal: "left", indent: 1 } });
    columns.forEach((c, i) => {
      const x = ws.getCell(3, i + 1);
      x.value = c.title;
      x.font = font(11, { bold: true });
      x.fill = fill(HEAD);
      x.alignment = { vertical: "middle", ...pad(TYPES[c.type || "text"].align), wrapText: true };
      x.border = { bottom: line(DAY, "medium") };
    });
    ws.getRow(3).height = 24;

    rows.forEach((values, k) => {
      const r = 4 + k;
      const newGroup = breakOn !== null && k > 0 && String(values[breakOn]) !== String(rows[k - 1][breakOn]);
      const color = mark(values);
      columns.forEach((c, i) => {
        const t = TYPES[c.type || "text"];
        const x = ws.getCell(r, i + 1);
        x.value = values[i] === "" ? null : values[i];
        x.font = font(11, c.bold ? { bold: true } : {});
        if (t.fmt) x.numFmt = t.fmt;
        x.alignment = { vertical: "middle", ...pad(t.align), wrapText: !!t.wrap };
        if (color || k % 2) x.fill = fill(color || ZEBRA);
        x.border = { bottom: line(LINE), ...(newGroup ? { top: line(DAY, "medium") } : {}) };
      });
    });

    if (!rows.length) band(4, "Нет записей", 22, { font: font(11, { italic: true, color: { argb: "FF" + MUTED } }), alignment: { vertical: "middle", horizontal: "center" } });
    else {
      ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + rows.length, column: n } };
      if (columns.some((c) => c.sum)) {
        const r = 4 + rows.length;
        columns.forEach((c, i) => {
          const x = ws.getCell(r, i + 1);
          const col = ws.getColumn(i + 1).letter;
          // SUBTOTAL пересчитывается при фильтре; result — чтобы сумму было видно и без пересчёта
          if (c.sum) x.value = { formula: `SUBTOTAL(9,${col}4:${col}${r - 1})`, result: round(rows.reduce((a, v) => a + Number(v[i] || 0), 0)) };
          else if (i === 0) x.value = "Итого";
          const t = TYPES[c.type || "text"];
          x.font = font(12, { bold: true });
          x.fill = fill(HEAD);
          if (t.fmt) x.numFmt = t.fmt;
          x.alignment = { vertical: "middle", ...pad(t.align) };
          x.border = { top: line(INK, "medium") };
        });
        ws.getRow(r).height = 22;
      }
    }
    return ws;
  }

  const book = (ExcelJS) => new ExcelJS.Workbook();
  const monthTitle = (year, month, period) => `${MONTHS[month]} ${year}${period === "first" ? ", 1–15 число" : period === "second" ? ", с 16 числа" : ""}`;

  // people: [{name, shifts, base, bonus, fine, total, marks}]
  function payrollSheet(wb, people, subtitle) {
    sheet(wb, {
      name: "Зарплата", title: "Ведомость по зарплате", subtitle,
      columns: [{ title: "Сотрудник", width: 30, bold: true }, { title: "Смены", width: 9, type: "num", sum: true },
        { title: "По тарифам", width: 15, type: "money", sum: true }, { title: "Бонусы", width: 13, type: "money", sum: true },
        { title: "Штрафы", width: 13, type: "money", sum: true }, { title: "Итого", width: 16, type: "money", sum: true, bold: true },
        { title: "Плюсики и звёздочки", width: 26, type: "wrap" }],
      // кому за период ничего не начислено, в ведомости не нужен
      rows: people.filter((p) => p.shifts || p.base || p.bonus || p.fine || p.total).sort((a, b) => a.name.localeCompare(b.name, "ru"))
        .map((p) => [p.name, p.shifts, round(p.base), round(p.bonus), round(p.fine), round(p.total), p.marks || ""]),
    });
  }

  // shifts: [{date, pvz, name, start, end, status, amount}] — name пустое у свободной смены
  function shiftsSheet(wb, shifts, subtitle) {
    const WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
    sheet(wb, {
      name: "Смены", title: "Смены", subtitle, breakOn: 0,
      columns: [{ title: "Дата", width: 12, type: "date" }, { title: "День", width: 7, type: "center" }, { title: "Пункт", width: 24 },
        { title: "Сотрудник", width: 28, bold: true }, { title: "С", width: 8, type: "center" }, { title: "До", width: 8, type: "center" },
        { title: "Статус", width: 16 }, { title: "Сумма", width: 13, type: "money", sum: true }],
      rows: [...shifts].sort((a, b) => a.date.localeCompare(b.date) || String(a.pvz).localeCompare(String(b.pvz), "ru") || String(a.start).localeCompare(String(b.start)))
        .map((s) => [day(s.date), WD[day(s.date).getUTCDay()], s.pvz || "", s.name || "— свободна —", s.start || "", s.end || "", STATUS[s.status] || s.status || "", s.amount === "" || s.amount == null ? "" : round(s.amount)]),
      mark: (v) => (v[6] === STATUS.free ? "FFF1C2" : null),
    });
  }

  // list: [{name, kind: "bonus"|"fine", amount, reason, month}]; штраф со знаком минус
  function bonusSheet(wb, list, subtitle) {
    sheet(wb, {
      name: "Бонусы и штрафы", title: "Бонусы и штрафы", subtitle: `${subtitle} · только для администраторов`,
      columns: [{ title: "Сотрудник", width: 30, bold: true }, { title: "Тип", width: 10 }, { title: "Сумма", width: 14, type: "money", sum: true }, { title: "Причина", width: 46, type: "wrap" }],
      rows: [...list].sort((a, b) => a.name.localeCompare(b.name, "ru"))
        .map((b) => [b.name, b.kind === "bonus" ? "Бонус" : "Штраф", (b.kind === "bonus" ? 1 : -1) * round(b.amount), b.reason || ""]),
    });
  }

  function payroll(ExcelJS, { year, month, period, people }) {
    const wb = book(ExcelJS);
    payrollSheet(wb, people, monthTitle(year, month, period));
    return wb;
  }
  function shifts(ExcelJS, { year, month, period, list }) {
    const wb = book(ExcelJS);
    shiftsSheet(wb, list, monthTitle(year, month, period));
    return wb;
  }
  // всё за месяц: итоги по людям (по сменам и бонусам), смены, бонусы и штрафы
  function month_(ExcelJS, { year, month, list, bonuses }) {
    const wb = book(ExcelJS), subtitle = monthTitle(year, month);
    const by = new Map();
    const get = (name) => by.get(name) || by.set(name, { name, shifts: 0, base: 0, bonus: 0, fine: 0 }).get(name);
    for (const s of list) {
      if (!s.name || s.status === "tentative") continue;
      const p = get(s.name);
      if (s.worked !== false) p.shifts++; // «*» без времени — только надбавка, за смену не считается
      p.base += Number(s.amount || 0);
    }
    for (const b of bonuses) get(b.name)[b.kind === "bonus" ? "bonus" : "fine"] += Number(b.amount);
    sheet(wb, {
      name: "Итоги", title: "Итоги по сотрудникам", subtitle: `${subtitle} · смены, бонусы и штрафы (без надбавок и приёмки)`,
      columns: [{ title: "Сотрудник", width: 30, bold: true }, { title: "Смены", width: 9, type: "num", sum: true },
        { title: "За смены", width: 15, type: "money", sum: true }, { title: "Бонусы", width: 13, type: "money", sum: true },
        { title: "Штрафы", width: 13, type: "money", sum: true }, { title: "Итого", width: 16, type: "money", sum: true, bold: true }],
      rows: [...by.values()].sort((a, b) => a.name.localeCompare(b.name, "ru"))
        .map((p) => [p.name, p.shifts, round(p.base), round(p.bonus), round(p.fine), round(p.base + p.bonus - p.fine)]),
    });
    shiftsSheet(wb, list, subtitle);
    bonusSheet(wb, bonuses, subtitle);
    return wb;
  }
  // бонусы здесь с полем month ("ГГГГ-ММ-ДД"): по нему строится сводка
  function history(ExcelJS, { name, list, bonuses }) {
    const wb = book(ExcelJS), subtitle = `${name} · вся история`;
    const by = new Map();
    const get = (ym) => by.get(ym) || by.set(ym, { ym, shifts: 0, base: 0, bonus: 0, fine: 0 }).get(ym);
    for (const s of list) {
      if (s.status === "tentative") continue;
      const m = get(s.date.slice(0, 7));
      if (s.worked !== false) m.shifts++;
      m.base += Number(s.amount || 0);
    }
    for (const b of bonuses) get(String(b.month).slice(0, 7))[b.kind === "bonus" ? "bonus" : "fine"] += Number(b.amount);
    sheet(wb, {
      name: "По месяцам", title: name, subtitle: "Сводка по месяцам · смены, бонусы и штрафы (без надбавок и приёмки)",
      columns: [{ title: "Месяц", width: 20, bold: true }, { title: "Смены", width: 9, type: "num", sum: true },
        { title: "За смены", width: 15, type: "money", sum: true }, { title: "Бонусы", width: 13, type: "money", sum: true },
        { title: "Штрафы", width: 13, type: "money", sum: true }, { title: "Итого", width: 16, type: "money", sum: true, bold: true }],
      rows: [...by.values()].sort((a, b) => a.ym.localeCompare(b.ym))
        .map((m) => [monthTitle(Number(m.ym.slice(0, 4)), Number(m.ym.slice(5, 7)) - 1), m.shifts, round(m.base), round(m.bonus), round(m.fine), round(m.base + m.bonus - m.fine)]),
    });
    shiftsSheet(wb, list, subtitle);
    bonusSheet(wb, bonuses, subtitle);
    return wb;
  }

  // ---------- для браузера: библиотека тяжёлая (около 900 КБ), грузим только при выгрузке ----------
  let lib = null;
  const load = () => (lib ||= new Promise((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";
    tag.onload = () => resolve(window.ExcelJS);
    tag.onerror = () => { lib = null; tag.remove(); reject(new Error("Не загрузилась библиотека Excel, попробуйте ещё раз")); };
    document.head.appendChild(tag);
  }));
  async function base64(wb) {
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  return { payroll, shifts, month: month_, history, load, base64, MONTHS, STATUS };
})();

if (typeof module !== "undefined") module.exports = ReportXlsx;
else globalThis.ReportXlsx = ReportXlsx;
