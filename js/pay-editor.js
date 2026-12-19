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

  // Свои стили, чтобы одна и та же форма одинаково выглядела в мини-приложении и в админке.
  // Чекбокс «удалить» спрятан, вместо него кнопка-чип: глобальные стили полей модалки (ширина, рамка, тень в фокусе)
  // на него не действуют, поэтому после снятия галки рамка не остаётся.
  const CSS = `
    .pe-card{display:grid;grid-template-columns:1fr 1fr;gap:8px 10px;margin:8px 0;padding:10px 12px;border:1px solid var(--border,var(--line,#e6e8ee));border-radius:14px}
    .pe-card.pe-gone{opacity:.55}
    .pe-head{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:30px}
    .pe-head b{font-size:15px;white-space:nowrap;color:var(--text,var(--ink,inherit))}
    .pe-sub{grid-column:1/-1;margin-top:-4px;font-size:12px;color:var(--text-secondary,var(--mut,#6b7280))}
    .pe-hint{margin:0 0 8px;font-size:12px;line-height:1.45;color:var(--text-secondary,var(--mut,#6b7280))}
    .pe-h{margin:14px 0 6px;color:var(--text,var(--ink,inherit))}
    .pe-f{display:flex;flex-direction:column;gap:4px;min-width:0}
    .pe-cap{font-size:11px;line-height:1.2;text-transform:none;letter-spacing:0;font-weight:400;color:var(--text-secondary,var(--mut,#6b7280))}
    .pe-card input[type=number],.pe-card input[type=date],.pe-card input[type=time]{width:100%;min-width:0;box-sizing:border-box;margin:0}
    .pe-card .pe-del{position:relative;display:inline-flex;flex-shrink:0;width:auto;margin:0;padding:0;cursor:pointer;-webkit-tap-highlight-color:transparent;text-transform:none;letter-spacing:0;font-size:12px;font-weight:600;color:inherit}
    .pe-card .pe-del input.pe-cb{position:absolute;opacity:0;width:0;height:0;min-height:0;margin:0;padding:0;border:0;box-shadow:none;pointer-events:none}
    .pe-card .pe-del span{padding:5px 12px;border-radius:999px;border:1px solid var(--border,var(--line,#e6e8ee));font-size:12px;color:var(--text-secondary,var(--mut,#6b7280));user-select:none}
    .pe-card .pe-del .pe-on{display:none}
    .pe-card .pe-del input:checked ~ .pe-off{display:none}
    .pe-card .pe-del input:checked ~ .pe-on{display:inline-block;color:#ff3b30;border-color:#ff3b30;background:rgba(255,59,48,.12)}
    .pe-card .pe-del input:focus-visible ~ span{outline:2px solid #ff3b30;outline-offset:1px}
    .pe-new{margin-top:6px}
    .pe-det{margin:0}
    .pe-det>summary{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border:1px solid var(--border,var(--line,#e6e8ee));border-radius:14px;cursor:pointer;list-style:none;font-size:14px;font-weight:700;color:var(--text,var(--ink,inherit));-webkit-tap-highlight-color:transparent}
    .pe-det>summary::-webkit-details-marker{display:none}
    .pe-det>summary::after{content:"▾";font-size:12px;color:var(--text-secondary,var(--mut,#6b7280));transition:transform .15s}
    .pe-det[open]>summary::after{transform:rotate(180deg)}
    .pe-det>.pe-body{padding-top:10px}
    .pe-new .pe-wide{grid-column:1/-1}
    .pe-new select{width:100%;min-width:0;box-sizing:border-box;margin:0}
    .pe-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0}
    .pe-grid input{width:100%;min-width:0;box-sizing:border-box;margin:0}
  `;
  function ensureStyle() {
    if (typeof document === "undefined" || document.getElementById("pe-style")) return;
    const el = document.createElement("style");
    el.id = "pe-style";
    el.textContent = CSS;
    document.head.appendChild(el);
    // подсветка карточки при отметке «удалить» (без :has: в старых WebView его может не быть); один слушатель на весь документ
    document.addEventListener("change", (e) => {
      if (!e.target.matches?.('.pe-card [data-f="del"]')) return;
      e.target.closest(".pe-card").classList.toggle("pe-gone", e.target.checked);
    });
  }
  const delChip = () => `<label class="pe-del"><input type="checkbox" class="pe-cb" data-f="del"><span class="pe-off">Удалить</span><span class="pe-on">Будет удалено</span></label>`;

  // ======================= ФИКС. СУММЫ ПВЗ =======================

  // rules — правила одного ПВЗ (rate_type = fixed), monthStart — дата по умолчанию для нового правила
  function fixedHtml(rules, monthStart) {
    ensureStyle();
    const row = (r) => `<div class="pe-card pe-row" data-rid="${esc(r.id)}" data-s="${hhmm(r.start_time)}" data-e="${hhmm(r.end_time)}" data-amount="${Number(r.amount)}" data-from="${dateOnly(r.valid_from)}">
        <div class="pe-head"><b>${hhmm(r.start_time)}–${hhmm(r.end_time)}</b>${delChip()}</div>
        <div class="pe-f"><span class="pe-cap">Сумма, ₽</span><input type="number" min="0" step="50" inputmode="numeric" data-f="amount" value="${Number(r.amount)}" aria-label="Сумма, ₽"></div>
        <div class="pe-f"><span class="pe-cap">Действует с</span><input type="date" data-f="from" value="${dateOnly(r.valid_from)}" aria-label="Действует с"></div></div>`;
    return `<div class="pe-hint">Смена ровно с «начала» до «конца» оплачивается этой суммой (кроме стажёров). Правило действует для смен с даты «с».
        Новая сумма только для будущих смен: добавь такой же промежуток с новой датой, старую запись не трогай. Изменение суммы в существующей строке пересчитает и прошлые смены.
        Всё применится только после «Сохранить».</div>
      ${rules.map(row).join("") || `<div class="pe-hint">Правил нет</div>`}
      <h4 class="pe-h">Добавить правило</h4>
      <div class="pe-card pe-new">
        <div class="pe-f"><span class="pe-cap">Начало</span><input type="time" id="pe_s" aria-label="Начало"></div>
        <div class="pe-f"><span class="pe-cap">Конец</span><input type="time" id="pe_e" aria-label="Конец"></div>
        <div class="pe-f"><span class="pe-cap">Сумма, ₽</span><input type="number" id="pe_a" min="0" step="50" inputmode="numeric" placeholder="1500"></div>
        <div class="pe-f"><span class="pe-cap">Действует с</span><input type="date" id="pe_v" value="${esc(monthStart)}"></div></div>`;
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

  // Общий план для списка правил (фикс. суммы ПВЗ и личные ставки сотрудника): form → { ops } или { error }.
  // Порядок операций: сначала удаления, потом правки, потом новое правило (чтобы освободившийся промежуток и дата
  // не упирались в уникальный индекс). keyOf — что считается одним и тем же правилом (у личных ещё и ПВЗ).
  function planRules(form, keyOf, buildRule) {
    const dels = [], upds = [], adds = [], taken = new Set();
    for (const r of form.rows) {
      if (r.del) { dels.push({ kind: "delete", id: r.id }); continue; }
      const amount = Number(r.amount);
      if (!isNum(r.amount) || !(amount >= 0)) return { error: "Укажи сумму (0 или больше)" };
      if (!validDate(r.from)) return { error: "Укажи дату «с»" };
      const key = keyOf(r.pvz, r.s, r.e, r.from);
      if (taken.has(key)) return { error: `Правило ${r.s}–${r.e} с ${ruDate(r.from)} встречается дважды` };
      taken.add(key);
      if (amount !== r.origAmount || r.from !== r.origFrom) upds.push({ kind: "update", id: r.id, fields: { amount, valid_from: r.from } });
    }
    const { s, e, a, v, pvz } = form.add;
    if (s || e || a !== "") {
      if (buildRule.needPvz && !pvz) return { error: "Выбери ПВЗ для нового правила" };
      if (!s || !e || s >= e) return { error: "У нового правила конец должен быть позже начала" };
      if (!isNum(a) || !(Number(a) >= 0)) return { error: "Укажи сумму нового правила" };
      if (!validDate(v)) return { error: "Укажи дату «с» нового правила" };
      if (taken.has(keyOf(pvz, hhmm(s), hhmm(e), v))) return { error: buildRule.needPvz ? "Такое правило (ПВЗ, промежуток и дата) уже есть" : "Такое правило (промежуток и дата) уже есть" };
      adds.push({ kind: "add", rule: buildRule({ pvz, start_time: s, end_time: e, amount: Number(a), label: `${hourLabel(s)}–${hourLabel(e)}`, valid_from: v }) });
    }
    return { ops: [...dels, ...upds, ...adds] };
  }

  function planFixed(form, pvzId) {
    return planRules(form, (_p, s, e, from) => `${s}|${e}|${from}`, (r) => ({ pvz_id: pvzId, start_time: r.start_time, end_time: r.end_time, amount: r.amount, label: r.label, valid_from: r.valid_from }));
  }

  async function applyFixed(ops, Api) {
    for (const op of ops) {
      if (op.kind === "delete") await Api.deletePayRule(op.id);
      else if (op.kind === "update") await Api.updatePayRule(op.id, op.fields);
      else if (op.kind === "add") await Api.addPayRule(op.rule);
    }
  }

  // ======================= ЛИЧНЫЕ СТАВКИ СОТРУДНИКА =======================
  // Таблица employee_pay_rules: «этот сотрудник на этом ПВЗ за смену ровно с А до Б получает N ₽ начиная с даты».
  // Сильнее общего правила ПВЗ на тот же промежуток; стажёров не касается (см. js/pay.js). Блок живёт внутри формы
  // правки сотрудника (только у админов) и сохраняется вместе с ней.

  // rules — личные правила этого сотрудника, pvzList — ПВЗ для выбора, monthStart — дата по умолчанию
  function personalHtml(rules, pvzList, monthStart) {
    ensureStyle();
    const name = (id) => esc((pvzList.find((p) => p.id === id) || {}).name || "ПВЗ");
    const row = (r) => `<div class="pe-card pe-prow" data-rid="${esc(r.id)}" data-pvz="${esc(r.pvz_id)}" data-s="${hhmm(r.start_time)}" data-e="${hhmm(r.end_time)}" data-amount="${Number(r.amount)}" data-from="${dateOnly(r.valid_from)}">
        <div class="pe-head"><b>${hhmm(r.start_time)}–${hhmm(r.end_time)}</b>${delChip()}</div>
        <div class="pe-sub">${name(r.pvz_id)}</div>
        <div class="pe-f"><span class="pe-cap">Сумма, ₽</span><input type="number" min="0" step="50" inputmode="numeric" data-f="amount" value="${Number(r.amount)}" aria-label="Сумма, ₽"></div>
        <div class="pe-f"><span class="pe-cap">Действует с</span><input type="date" data-f="from" value="${dateOnly(r.valid_from)}" aria-label="Действует с"></div></div>`;
    const opts = pvzList.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
    return `<details class="pe-det"${rules.length ? " open" : ""}><summary>${rules.length ? `Настроено: ${rules.length}` : "Не настроены"}</summary><div class="pe-body">
      <div class="pe-hint">Если у сотрудника своя сумма за смену на каком-то ПВЗ: смена ровно с «начала» до «конца» оплачивается ей вместо общей суммы ПВЗ.
        Сотруднику это не показывается, он видит только итог. Не действует, пока он стажёр. Новая сумма только для будущих смен: добавь такой же промежуток с новой датой, старую запись не трогай.
        Применится вместе с «Сохранить» этой формы.</div>
      ${rules.map(row).join("") || `<div class="pe-hint">Личных ставок нет</div>`}
      <h4 class="pe-h">Добавить личную ставку</h4>
      <div class="pe-card pe-new">
        <div class="pe-f pe-wide"><span class="pe-cap">ПВЗ</span><select id="pp_pvz" aria-label="ПВЗ"><option value="">Выбери ПВЗ</option>${opts}</select></div>
        <div class="pe-f"><span class="pe-cap">Начало</span><input type="time" id="pp_s" aria-label="Начало"></div>
        <div class="pe-f"><span class="pe-cap">Конец</span><input type="time" id="pp_e" aria-label="Конец"></div>
        <div class="pe-f"><span class="pe-cap">Сумма, ₽</span><input type="number" id="pp_a" min="0" step="50" inputmode="numeric" placeholder="2500"></div>
        <div class="pe-f"><span class="pe-cap">Действует с</span><input type="date" id="pp_v" value="${esc(monthStart)}"></div></div>
      </div></details>`;
  }

  function readPersonal(root) {
    const v = (id) => root.querySelector("#" + id)?.value || "";
    return {
      rows: [...root.querySelectorAll(".pe-prow[data-rid]")].map((el) => {
        const q = (f) => el.querySelector(`[data-f="${f}"]`);
        return { id: el.dataset.rid, pvz: el.dataset.pvz, s: el.dataset.s, e: el.dataset.e, amount: q("amount").value, from: q("from").value,
          del: q("del").checked, origAmount: Number(el.dataset.amount), origFrom: el.dataset.from };
      }),
      add: { pvz: v("pp_pvz"), s: v("pp_s"), e: v("pp_e"), a: v("pp_a"), v: v("pp_v") },
    };
  }

  function planPersonal(form, employeeId) {
    const build = (r) => ({ employee_id: employeeId, pvz_id: r.pvz, start_time: r.start_time, end_time: r.end_time, amount: r.amount, label: r.label, valid_from: r.valid_from });
    build.needPvz = true;
    return planRules(form, (pvz, s, e, from) => `${pvz}|${s}|${e}|${from}`, build);
  }

  async function applyPersonal(ops, Api) {
    for (const op of ops) {
      if (op.kind === "delete") await Api.deletePersonalRate(op.id);
      else if (op.kind === "update") await Api.updatePersonalRate(op.id, op.fields);
      else if (op.kind === "add") await Api.addPersonalRate(op.rule);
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
    ensureStyle();
    const hist = sorted.map((r) => `<div class="pe-card pe-srow" style="grid-template-columns:1fr" data-sid="${esc(r.id)}">
        <div class="pe-head"><b>с ${dateOnly(r.valid_from) <= "2000-01-01" ? "самого начала" : ruDate(r.valid_from)}</b>${r === first ? "" : delChip()}</div>
        <span class="pe-cap">${esc(summary(PayLib.settingsOn([r], "9999-12-31")))}</span></div>`).join("");
    const num = (id, label, val, extra = "") => `<div class="pe-f"><span class="pe-cap">${label}</span><input type="number" id="${id}" min="0" inputmode="numeric" ${extra} value="${val}" aria-label="${label}"></div>`;
    return `<div class="pe-hint">Ставки меняются только для смен с выбранной даты, прошлые месяцы не пересчитываются. Эти ставки действуют для всех ПВЗ, кроме смен с фиксированной суммой («Тариф» ПВЗ) и ручной суммы. Всё применится только после «Сохранить».</div>
      <div class="pe-grid">
        ${num("ps_early", "До вечернего часа, ₽/ч", cur.rate_early, 'step="10"')}
        ${num("ps_late", "С вечернего часа, ₽/ч", cur.rate_late, 'step="10"')}
        ${num("ps_tfull", "Стажёр: полная смена, ₽", cur.trainee_full, 'step="50"')}
        ${num("ps_thour", "Стажёр: остальное, ₽/ч", cur.trainee_hourly, 'step="10"')}
        ${num("ps_from", "Вечерний час (0–23)", cur.late_from, 'step="1" max="23"')}
        <div class="pe-f"><span class="pe-cap">Действуют с</span><input type="date" id="ps_date" value="${esc(monthStart)}" aria-label="Действуют с"></div>
      </div>
      <h4 class="pe-h">История</h4>${hist || `<div class="pe-hint">Записей нет</div>`}`;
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

  return { fixedHtml, readFixed, planFixed, applyFixed, personalHtml, readPersonal, planPersonal, applyPersonal, settingsHtml, readSettings, planSettings, applySettings, summary, hhmm, dateOnly, validDate };
})();

if (typeof module !== "undefined") module.exports = PayEditor;
