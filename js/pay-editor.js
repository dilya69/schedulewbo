// ============================================================
// PAY EDITOR — общий редактор тарифов для админки (admin-data.js) и мини-приложения (app.js).
// Здесь разметка форм, чтение формы, проверки и план изменений (что вставить / обновить / удалить).
// Окна, тосты и вызовы Api остаются в клиентах: у них разные модалки, а правила одни.
// Чистые функции (plan*, summary) проверяются в Node: scripts/test-pay-editor.js
//
// Два редактора:
//  • фикс. суммы ПВЗ (pvz_pay_rules): «смена ровно с А до Б = N ₽», с датой начала действия (история тарифа);
//  • общие ставки (pay_settings): ₽/ч до и после «вечернего» часа, ставки стажёра, тоже с историей по датам.
// ============================================================
const PayEditor = (() => {
  // в браузере Pay — глобальная константа из js/pay.js (подключается раньше), в Node (тесты) подтягиваем модуль
  const PayLib = typeof Pay !== "undefined" ? Pay : require("./pay.js");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hhmm = (t) => String(t || "").slice(0, 5);
  const dateOnly = (d) => String(d || "").slice(0, 10);
  const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d));
  const hourLabel = (t) => String(Number(t.slice(0, 2))) + (t.slice(3, 5) === "00" ? "" : ":" + t.slice(3, 5));
  const ruDate = (d) => `${dateOnly(d).slice(8, 10)}.${dateOnly(d).slice(5, 7)}.${dateOnly(d).slice(0, 4)}`;
  const rub = (n) => `${Number(n).toLocaleString("ru-RU")} ₽`;
  const isNum = (v) => v !== "" && v !== null && v !== undefined && !isNaN(Number(v));

  const ROW = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0";
  const HINT = "font-size:12px;opacity:.7;margin-bottom:8px";

  // ======================= ФИКС. СУММЫ ПВЗ =======================

  // rules — правила одного ПВЗ (rate_type = fixed), monthStart — дата по умолчанию для нового правила
  function fixedHtml(rules, monthStart) {
    const row = (r) => `<div class="pe-row" style="${ROW}" data-rid="${esc(r.id)}" data-s="${hhmm(r.start_time)}" data-e="${hhmm(r.end_time)}" data-amount="${Number(r.amount)}" data-from="${dateOnly(r.valid_from)}">
        <b style="min-width:92px">${hhmm(r.start_time)}–${hhmm(r.end_time)}</b>
        <input type="number" min="0" step="50" data-f="amount" value="${Number(r.amount)}" style="width:92px" aria-label="Сумма, ₽">
        <span style="opacity:.7">с</span><input type="date" data-f="from" value="${dateOnly(r.valid_from)}" aria-label="Действует с">
        <label style="white-space:nowrap"><input type="checkbox" data-f="del"> удалить</label></div>`;
    return `<div style="${HINT}">Смена ровно с «начала» до «конца» оплачивается этой суммой (кроме стажёров). Правило действует для смен с даты «с».
        Новая сумма только для будущих смен: добавь такой же промежуток с новой датой, старую запись не трогай. Изменение суммы в существующей строке пересчитает и прошлые смены.</div>
      ${rules.map(row).join("") || `<div style="${HINT}">Правил нет</div>`}
      <h4 style="margin:14px 0 6px">Добавить правило</h4>
      <div style="${ROW}">
        <input type="time" id="pe_s" aria-label="Начало"> — <input type="time" id="pe_e" aria-label="Конец">
        <input type="number" id="pe_a" min="0" step="50" placeholder="Сумма, ₽" style="width:110px">
        <span style="opacity:.7">с</span><input type="date" id="pe_v" value="${esc(monthStart)}"></div>`;
  }

  // Читает форму фикс. сумм из DOM (root — контейнер модалки) в простые данные для planFixed
  function readFixed(root) {
    const v = (id) => root.querySelector("#" + id)?.value || "";
    return {
      rows: [...root.querySelectorAll(".pe-row[data-rid]")].map((el) => {
        const q = (f) => el.querySelector(`[data-f="${f}"]`);
        return { id: el.dataset.rid, s: el.dataset.s, e: el.dataset.e, amount: q("amount").value, from: q("from").value,
          del: q("del").checked, origAmount: Number(el.dataset.amount), origFrom: el.dataset.from };
      }),
      add: { s: v("pe_s"), e: v("pe_e"), a: v("pe_a"), v: v("pe_v") },
    };
  }

  // form → { ops } или { error }. Порядок операций: сначала удаления, потом правки, потом новое правило
  // (чтобы освободившийся промежуток и дата не упирались в уникальный индекс).
  function planFixed(form, pvzId) {
    const dels = [], upds = [], adds = [], taken = new Set();
    for (const r of form.rows) {
      if (r.del) { dels.push({ kind: "delete", id: r.id }); continue; }
      const amount = Number(r.amount);
      if (!isNum(r.amount) || !(amount >= 0)) return { error: "Укажи сумму (0 или больше)" };
      if (!validDate(r.from)) return { error: "Укажи дату «с»" };
      const key = `${r.s}|${r.e}|${r.from}`;
      if (taken.has(key)) return { error: `Правило ${r.s}–${r.e} с ${ruDate(r.from)} встречается дважды` };
      taken.add(key);
      if (amount !== r.origAmount || r.from !== r.origFrom) upds.push({ kind: "update", id: r.id, fields: { amount, valid_from: r.from } });
    }
    const { s, e, a, v } = form.add;
    if (s || e || a !== "") {
      if (!s || !e || s >= e) return { error: "У нового правила конец должен быть позже начала" };
      if (!isNum(a) || !(Number(a) >= 0)) return { error: "Укажи сумму нового правила" };
      if (!validDate(v)) return { error: "Укажи дату «с» нового правила" };
      if (taken.has(`${hhmm(s)}|${hhmm(e)}|${v}`)) return { error: "Такое правило (промежуток и дата) уже есть" };
      adds.push({ kind: "add", rule: { pvz_id: pvzId, start_time: s, end_time: e, amount: Number(a), label: `${hourLabel(s)}–${hourLabel(e)}`, valid_from: v } });
    }
    return { ops: [...dels, ...upds, ...adds] };
  }

  async function applyFixed(ops, Api) {
    for (const op of ops) {
      if (op.kind === "delete") await Api.deletePayRule(op.id);
      else if (op.kind === "update") await Api.updatePayRule(op.id, op.fields);
      else if (op.kind === "add") await Api.addPayRule(op.rule);
    }
  }

  // ======================= ОБЩИЕ СТАВКИ =======================

  // Краткая строка для карточки: «до 17:00 — 250 ₽/ч · с 17:00 — 200 ₽/ч · стажёр: 2 700 ₽ / 200 ₽/ч»
  function summary(st) {
    return `до ${st.late_from}:00 — ${rub(st.rate_early)}/ч · с ${st.late_from}:00 — ${rub(st.rate_late)}/ч · стажёр: ${rub(st.trainee_full)} за полную, ${rub(st.trainee_hourly)}/ч`;
  }

  // list — записи pay_settings, cur — действующие сегодня ставки (Pay.settingsOn), today — «ГГГГ-ММ-ДД» по умолчанию для даты
  function settingsHtml(list, cur, monthStart) {
    const sorted = [...list].sort((a, b) => dateOnly(a.valid_from).localeCompare(dateOnly(b.valid_from)));
    const first = sorted[0];
    const hist = sorted.map((r) => `<div class="pe-srow" style="${ROW}" data-sid="${esc(r.id)}">
        <span style="flex:1;min-width:160px"><b>с ${dateOnly(r.valid_from) <= "2000-01-01" ? "самого начала" : ruDate(r.valid_from)}</b><br><span style="opacity:.7;font-size:12px">${esc(summary(PayLib.settingsOn([r], "9999-12-31")))}</span></span>
        ${r === first ? "" : `<label style="white-space:nowrap"><input type="checkbox" data-f="del"> удалить</label>`}</div>`).join("");
    const num = (id, label, val, extra = "") => `<div style="flex:1;min-width:130px"><label>${label}</label><input type="number" id="${id}" min="0" ${extra} value="${val}"></div>`;
    return `<div style="${HINT}">Ставки меняются только для смен с выбранной даты, прошлые месяцы не пересчитываются. Эти ставки действуют для всех ПВЗ, кроме смен с фиксированной суммой («Тариф» ПВЗ) и ручной суммы.</div>
      <div style="${ROW}">${num("ps_early", "До вечернего часа, ₽/ч", cur.rate_early, 'step="10"')}${num("ps_late", "С вечернего часа, ₽/ч", cur.rate_late, 'step="10"')}</div>
      <div style="${ROW}">${num("ps_from", "Вечерняя ставка с (час, 0–23)", cur.late_from, 'step="1" max="23"')}</div>
      <div style="${ROW}">${num("ps_tfull", "Стажёр: полная смена, ₽", cur.trainee_full, 'step="50"')}${num("ps_thour", "Стажёр: остальное, ₽/ч", cur.trainee_hourly, 'step="10"')}</div>
      <div style="${ROW}"><div style="flex:1;min-width:130px"><label>Действуют с</label><input type="date" id="ps_date" value="${esc(monthStart)}"></div></div>
      <h4 style="margin:14px 0 6px">История</h4>${hist || `<div style="${HINT}">Записей нет</div>`}`;
  }

  function readSettings(root) {
    const v = (id) => root.querySelector("#" + id)?.value ?? "";
    return {
      early: v("ps_early"), late: v("ps_late"), from: v("ps_from"), tfull: v("ps_tfull"), thour: v("ps_thour"), date: v("ps_date"),
      del: [...root.querySelectorAll(".pe-srow[data-sid]")].filter((el) => el.querySelector('[data-f="del"]')?.checked).map((el) => el.dataset.sid),
    };
  }

  // form + текущий список → { ops } или { error }. Дата совпала с существующей записью — правим её, иначе добавляем новую.
  // Порядок операций: сначала удаления (освобождают дату), потом правка или новая запись.
  // Запись нужна, только если ставки в форме отличаются от тех, что и так действуют на выбранную дату:
  // отметил «удалить» и ничего не менял — лишней записи не появится.
  function planSettings(form, list) {
    const keep = list.filter((r) => !form.del.includes(r.id));
    if (form.del.length && !keep.length) return { error: "Нельзя удалить все записи" };
    for (const [x, what] of [[form.early, "ставку до вечернего часа"], [form.late, "вечернюю ставку"], [form.tfull, "сумму стажёра за полную смену"], [form.thour, "ставку стажёра"]]) {
      if (!isNum(x) || !(Number(x) >= 0)) return { error: `Укажи ${what} (0 или больше)` };
    }
    if (!isNum(form.from) || !Number.isInteger(Number(form.from)) || Number(form.from) < 0 || Number(form.from) > 23) return { error: "Вечерний час — целое число от 0 до 23" };
    if (!validDate(form.date)) return { error: "Укажи дату, с которой ставки действуют" };

    const ops = form.del.map((id) => ({ kind: "delete", id }));
    const fields = { rate_early: Number(form.early), rate_late: Number(form.late), late_from: Number(form.from),
      trainee_full: Number(form.tfull), trainee_hourly: Number(form.thour) };
    const differs = (a, b) => Object.keys(fields).some((k) => a[k] !== b[k]);
    const same = keep.find((r) => dateOnly(r.valid_from) === form.date);
    if (same) {
      if (differs(PayLib.settingsOn([same], "9999-12-31"), fields)) ops.push({ kind: "update", id: same.id, fields: { ...fields, valid_from: form.date } });
    } else if (differs(PayLib.settingsOn(keep, form.date), fields)) {
      ops.push({ kind: "add", fields: { ...fields, valid_from: form.date } });
    }
    return { ops };
  }

  async function applySettings(ops, Api) {
    for (const op of ops) {
      if (op.kind === "delete") await Api.deletePaySetting(op.id);
      else if (op.kind === "update") await Api.updatePaySetting(op.id, op.fields);
      else if (op.kind === "add") await Api.addPaySetting(op.fields);
    }
  }

  return { fixedHtml, readFixed, planFixed, applyFixed, settingsHtml, readSettings, planSettings, applySettings, summary, hhmm, dateOnly, validDate };
})();

if (typeof module !== "undefined") module.exports = PayEditor;
