// ============================================================
// Acceptance — «Приёмка» WB: мотивация за скорость приёмки утренней поставки.
// Чистая логика без DOM и Supabase (работает и в браузере, и в Node для проверки).
//
// Файл с сайта WB: колонки «ID ПВЗ», «Регион», «Адрес», «Дата» (ДД.ММ.ГГГГ), «Мотивация за скорость приемки».
// Сумма может быть отрицательной (просрочка поставки).
// Сумма за день делится поровну между теми, чья смена на этом ПВЗ в этот день началась в 9, 10, 11 или 12 часов.
// ============================================================
const Acceptance = (() => {
  const clean = (s) => String(s ?? "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  const norm = (s) => clean(s).toLowerCase().replace(/ё/g, "е");
  const pad2 = (n) => String(n).padStart(2, "0");
  const toMin = (t) => { const [h, m] = String(t || "0:0").slice(0, 5).split(":").map(Number); return (h || 0) * 60 + (m || 0); };

  // «Утро» = смена началась с 9:00 до 12:59 (то есть в 9, 10, 11 или 12 часов).
  // Короткие смены «на N часов» (без точного времени) не считаются.
  const MORNING_FROM = "09:00";
  const MORNING_TO = "12:59";
  // Приёмка считается за все дни месяца, а в зарплату уходит только во второй выплате (в конце месяца)

  // дата из ячейки: «01.08.2026», «2026-08-01», число-серийник Excel или Date
  function parseDate(v) {
    if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad2(v.getMonth() + 1)}-${pad2(v.getDate())}`;
    if (typeof v === "number" && v > 30000 && v < 80000) {
      const d = new Date(Math.round((v - 25569) * 86400000));
      return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    }
    const s = clean(v);
    let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
    if (m) return `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`;
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  }

  function parseAmount(v) {
    if (typeof v === "number") return isFinite(v) ? v : null;
    const s = clean(v).replace(/\s/g, "").replace(",", ".").replace(/[−–—]/g, "-").replace(/[^\d.\-+]/g, "");
    if (!s || s === "-" || s === "+") return null;
    const n = Number(s);
    return isFinite(n) ? n : null;
  }

  // один файл → { rows:[{wbId,address,date,amount}], errors:[] }
  function parseWorkbook(XLSX, data, fileName) {
    const out = { rows: [], errors: [] };
    const wb = XLSX.read(data, { type: "array", cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws) { out.errors.push(`${fileName}: пустой файл`); return out; }
    const grid = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });

    // ищем строку заголовков (обычно первая)
    let hi = -1, col = {};
    for (let i = 0; i < Math.min(grid.length, 15); i++) {
      const c = {};
      grid[i].forEach((cell, j) => {
        const t = norm(cell);
        if (!t) return;
        if (c.id === undefined && /^id( |$)|id пвз|^пвз$|номер пвз/.test(t)) c.id = j;
        else if (c.addr === undefined && t.includes("адрес")) c.addr = j;
        else if (c.date === undefined && t === "дата") c.date = j;
        else if (c.sum === undefined && (t.includes("мотивац") || t.includes("прием") || t.includes("приём"))) c.sum = j;
      });
      if (c.id !== undefined && c.date !== undefined && c.sum !== undefined) { hi = i; col = c; break; }
    }
    if (hi < 0) {
      out.errors.push(`${fileName}: не нашёл колонки «ID ПВЗ», «Дата» и «Мотивация за скорость приемки»`);
      return out;
    }
    for (let i = hi + 1; i < grid.length; i++) {
      const r = grid[i];
      const wbId = clean(r[col.id]).replace(/\.0$/, "");
      if (!wbId && !clean(r[col.date]) && clean(r[col.sum]) === "") continue; // пустая строка
      const date = parseDate(r[col.date]);
      const amount = parseAmount(r[col.sum]);
      if (!wbId || !date || amount === null) {
        out.errors.push(`${fileName}, строка ${i + 1}: не разобрал (ID «${wbId}», дата «${clean(r[col.date])}», сумма «${clean(r[col.sum])}»)`);
        continue;
      }
      out.rows.push({ wbId, address: col.addr !== undefined ? clean(r[col.addr]) : "", date, amount });
    }
    return out;
  }

  // несколько файлов подряд; повтор (тот же ПВЗ и дата) — побеждает последний
  function mergeRows(list) {
    const map = new Map();
    for (const r of list) map.set(`${r.wbId}|${r.date}`, r);
    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date) || a.wbId.localeCompare(b.wbId));
  }

  // кто в этот день на этом ПВЗ начал смену в 9, 10, 11 или 12 часов
  function morningEmployees(shifts, pvzId, date) {
    const ids = new Set();
    for (const s of shifts) {
      if (s.pvz_id !== pvzId || String(s.shift_date).slice(0, 10) !== date || !s.employee_id) continue;
      if (s.duration_minutes || s.no_time || s.status === "tentative") continue;
      const st = toMin(s.start_time);
      if (st >= toMin(MORNING_FROM) && st <= toMin(MORNING_TO)) ids.add(s.employee_id);
    }
    return [...ids];
  }

  // убирает только «хвосты» двоичной арифметики (0,1 + 0,2), сами доли копеек не трогает
  const exact = (n) => Math.round(n * 1e8) / 1e8;

  // доли поровну и точно, без округления до копеек (91,49 на двоих = по 45,745)
  function splitShares(amount, employeeIds) {
    const n = employeeIds.length;
    return employeeIds.map((id) => ({ employee_id: id, amount: exact(amount / n) }));
  }

  // доли записи: считаются заново от суммы дня; off = этому сотруднику решили не засчитывать
  function sharesOf(record) {
    const list = record.shares || [];
    const active = list.filter((s) => !s.off).length;
    return list.map((s) => ({ employee_id: s.employee_id, off: !!s.off, amount: s.off || !active ? 0 : exact(Number(record.amount) / active) }));
  }

  // всю сумму одному (employeeId) или снова поровну (null)
  function onlyShares(record, employeeId) {
    const list = (record.shares || []).map((s) => ({ employee_id: s.employee_id, off: !!employeeId && s.employee_id !== employeeId }));
    return sharesOf({ amount: record.amount, shares: list }).map((s) => (s.off ? s : { employee_id: s.employee_id, amount: s.amount }));
  }

  // при повторной загрузке файла выбор «только одному» сохраняется, если состав смены не изменился
  function keepChoice(records, existing) {
    const key = (r) => `${r.wb_pvz_id}|${String(r.bonus_date).slice(0, 10)}`;
    const ids = (r) => (r.shares || []).map((s) => s.employee_id).sort().join();
    const old = new Map(existing.map((r) => [key(r), r]));
    return records.map((r) => {
      const o = old.get(key(r));
      if (!o || ids(o) !== ids(r) || !(o.shares || []).some((s) => s.off)) return r;
      const off = new Set(o.shares.filter((s) => s.off).map((s) => s.employee_id));
      const shares = r.shares.map((s) => ({ employee_id: s.employee_id, off: off.has(s.employee_id) }));
      return { ...r, shares: sharesOf({ amount: r.amount, shares }) };
    });
  }

  // строки файла + ПВЗ + смены → записи для таблицы acceptance_bonuses
  function buildRecords(rows, pvzList, shifts) {
    const byWb = new Map(pvzList.filter((p) => p.wb_id).map((p) => [String(p.wb_id).trim(), p]));
    return rows.map((r) => {
      const pvz = byWb.get(r.wbId) || null;
      const emps = pvz ? morningEmployees(shifts, pvz.id, r.date) : [];
      return {
        wb_pvz_id: r.wbId, pvz_id: pvz ? pvz.id : null, address: r.address || null,
        bonus_date: r.date, amount: r.amount, shares: splitShares(r.amount, emps),
      };
    });
  }

  // сколько засчитанной приёмки у сотрудника за период (first | second | full): за весь месяц, но только во второй выплате и за месяц целиком
  function sumFor(records, employeeId, period) {
    let sum = 0;
    if (period === "first") return 0;
    for (const a of records) {
      if (a.status !== "counted") continue;
      for (const s of sharesOf(a)) if (s.employee_id === employeeId) sum += Number(s.amount);
    }
    return exact(sum);
  }

  return { parseWorkbook, mergeRows, buildRecords, morningEmployees, splitShares, sharesOf, onlyShares, keepChoice, sumFor, parseDate, parseAmount };
})();

if (typeof module !== "undefined") module.exports = Acceptance;
