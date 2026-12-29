// ============================================================
// АДМИНКА: раздел «Зарплата».
// Правила расчёта — в js/pay.js (общие с мини-приложением), здесь только данные и отображение.
// ============================================================
(() => {
  const A = Admin;
  const { S, esc, fullName, tint, toast, pad2 } = A;

  const isBoss = (e) => ["иван", "светлана"].includes(String(e?.full_name || "").trim().toLowerCase());

  const P = { view: "list", half: null, payouts: [], shown: new Map(), busy: false, period: "full", round: false, open: null, bf: [], allow: [], acc: [], key: "", loading: false };
  try { P.round = localStorage.getItem("roundPay") === "1"; } catch (e) { /* */ }

  const money = (n) => (P.round ? Math.round(Number(n)) : Math.sign(Number(n)) * Math.round(Number((Math.abs(Number(n)) * 100).toFixed(6))) / 100);
  const fmt = (n) => {
    const v = money(n);
    return Number.isInteger(v) ? v.toLocaleString("ru-RU") : v.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  const rub = (n) => `${fmt(n)} ₽`;
  const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + rub(Math.abs(n));

  // Правила расчёта — в js/pay.js (общие с мини-приложением); здесь привязка к данным админки.
  const payCtx = {
    employee: (id) => S.employees.find((x) => x.id === id),
    firstShiftDate: (id) => S.shifts.filter((s) => s.employee_id === id).map((s) => s.shift_date).sort()[0],
    fixedRules: (pvzId) => (S.payRules ? S.payRules.filter((r) => r.pvz_id === pvzId) : null),
    personalRules: (empId, pvzId) => (S.personalRates || []).filter((r) => r.employee_id === empId && r.pvz_id === pvzId),
    paySettings: () => S.paySettings,
  };
  const shiftAmount = (shift, pvz) => Pay.shiftAmount(shift, pvz, payCtx);

  const inPeriod = Pay.inPeriod;
  const bfIn = Pay.bfInPeriod;
  const allowFor = (empId, period) => P.allow.filter((a) => a.employee_id === empId).map((a) => {
    return { ...a, amount: Pay.allowanceAmount(a, period) };
  });
  const accFor = (empId, period) => (typeof Acceptance === "undefined" ? 0 : Acceptance.sumFor(P.acc, empId, period));

  // ---- загрузка ----
  async function enter() {
    const key = `${S.year}-${S.month}`;
    P.loading = true;
    const [bf, allow, acc, payouts] = await Promise.all([
      Api.getBonusesFines(S.year, S.month),
      Api.getAllowances().catch(() => []),
      Api.getAcceptance(S.year, S.month).catch(() => []),
      Api.getPayouts(S.year, S.month).catch((e) => { toast("🚫 Выдачи не загрузились: " + (e.message || e)); return []; }),
    ]);
    P.payouts = payouts; P.bf = bf; P.allow = allow; P.acc = acc; P.key = key; P.loading = false;
  }

  // ---- расчёт ----
  function compute(period = P.period) {
    const emps = S.employees.filter((e) => (e.is_active !== false || e.terminated_at) && !isBoss(e))
      .sort((a, b) => fullName(a).localeCompare(fullName(b), "ru"));
    return emps.map((e) => {
      const shifts = S.shifts.filter((s) => s.employee_id === e.id && inPeriod(s.shift_date, period))
        .sort((a, b) => a.shift_date.localeCompare(b.shift_date) || a.start_time.localeCompare(b.start_time));
      const base = shifts.reduce((sum, s) => sum + shiftAmount(s, S.pvz.find((p) => p.id === s.pvz_id)), 0);
      const bf = P.bf.filter((b) => b.employee_id === e.id && bfIn(b, period));
      const bonuses = bf.filter((b) => b.kind === "bonus"), fines = bf.filter((b) => b.kind === "fine");
      const bonus = bonuses.reduce((s, b) => s + Number(b.amount), 0);
      const fine = fines.reduce((s, b) => s + Number(b.amount), 0);
      const al = allowFor(e.id, period), tickets = al.reduce((s, a) => s + a.amount, 0);
      const acc = accFor(e.id, period);
      const markets = [...new Set(shifts.map((s) => S.pvz.find((p) => p.id === s.pvz_id)?.marketplace).filter(Boolean))];
      return { e, shifts, base, bonuses, fines, bonus, fine, tickets, acc, markets, total: base + bonus + tickets + acc - fine };
    });
  }

  // ---- вид ----
  const seg = (val, label) => `<button class="${P.period === val ? "on" : ""}" data-act="pay-period:${val}">${label}</button>`;

  function detail(r) {
    const pv = (id) => S.pvz.find((p) => p.id === id);
    const shifts = r.shifts.map((s) => {
      const p = pv(s.pvz_id);
      const t = (s.duration_minutes ? `${s.duration_minutes / 60} ч` : s.no_time ? "без времени" : `${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)}`) + (s.status === "tentative" ? ", под вопросом" : "") + (s.plus ? " +" : "") + (s.no_time ? " *" : "");
      return `<div class="dr"><span><i class="dot" style="background:${p?.color || "#999"}"></i>${s.shift_date.slice(8, 10)}.${s.shift_date.slice(5, 7)} · ${esc(p?.name || "ПВЗ")} ${p?.marketplace === "wb" ? "WB" : "Ozon"} · ${t}</span><b>${rub(shiftAmount(s, p))}</b></div>`;
    }).join("");
    const extra = [
      ...r.bonuses.map((b) => `<div class="dr"><span>Бонус${b.reason ? ` · ${esc(b.reason)}` : ""}</span><b class="pos">+${rub(b.amount)}</b></div>`),
      ...r.fines.map((b) => `<div class="dr"><span>Штраф${b.reason ? ` · ${esc(b.reason)}` : ""}</span><b class="neg">−${rub(b.amount)}</b></div>`),
      ...(r.tickets ? [`<div class="dr"><span>Тикеты</span><b class="pos">+${rub(r.tickets)}</b></div>`] : []),
      ...(r.acc ? [`<div class="dr"><span>Приёмка WB</span><b class="${r.acc > 0 ? "pos" : "neg"}">${signed(r.acc)}</b></div>`] : []),
    ].join("");
    return `<tr class="det"><td colspan="9"><div class="dgrid"><div><div class="dh">Смены (${r.shifts.filter(Pay.isWorked).length})${Pay.marksLabel(r.shifts) ? " · " + Pay.marksLabel(r.shifts) : ""}</div>${shifts || '<div class="mut">Смен нет</div>'}</div>
      <div><div class="dh">Надбавки, бонусы, штрафы</div>${extra || '<div class="mut">Ничего нет</div>'}</div></div></td></tr>`;
  }

  // ---- «Когда выдать» (правила и подписи — js/payout.js) ----
  const viewSeg = () => `<div class="seg" style="margin:0 12px 16px 0">${[["list", "Ведомость"], ["payout", "Когда выдать"]]
    .map(([v, l]) => `<button class="${P.view === v ? "on" : ""}" data-act="pay-view:${v}">${l}</button>`).join("")}</div>`;
  const title = () => `<div class="ttl"><h1>Зарплата · ${A.MONTHS[S.month]} ${S.year}</h1>
        <div class="stp"><button data-m="-1" data-tip="Предыдущий месяц">‹</button><button data-m="1" data-tip="Следующий месяц">›</button></div></div>`;

  function payoutView() {
    const today = ShiftClock.today();
    const half = P.half || Payout.defaultHalf(S.year, S.month, today);
    const payday = Payout.payDay(S.year, S.month, half);
    const paidBy = Payout.paidMap(P.payouts, payday);
    const rows = compute(half).filter((r) => r.total !== 0 || paidBy.get(r.e.id) || r.shifts.some(Pay.isWorked))
      .map((r) => {
        const paid = paidBy.get(r.e.id) || 0;
        return { ...r, paid, amount: Payout.rest(r.total, paid), info: Payout.info(r.shifts, S.year, S.month, half) };
      });
    P.shown = new Map(rows.map((r) => [r.e.id, { rest: r.amount, paid: r.paid, payday }]));
    const btn = (r, undo) => `<button class="pbtn" data-act="pay-mark:${r.e.id}:${undo ? "undo" : "give"}" data-tip="${undo ? "Отменить выдачу" : "Отметить: выдано"}">${undo ? "↺" : "✓"}</button>`;
    const row = (g, r) => {
      const done = g.tone === "done";
      const mark = done ? "" : [r.paid ? (r.amount > 0 ? "доплата" : "переплата") : "", Payout.maybeMark(r.info)].filter(Boolean).join(" · ");
      return `<div class="prow"><span>${esc(fullName(r.e))} <small class="mut">${mark}</small></span><b>${rub(done ? r.paid : Math.abs(r.amount))}</b>
        ${r.paid ? btn(r, true) : ""}${r.amount > 0 ? btn(r, false) : ""}</div>`;
    };
    const cards = Payout.groups(rows, today).map((g) => `<div class="card pgroup ${g.tone}">
        <div class="phead ${g.tone}"><span>${g.label}</span><span>${rub(g.total)}</span></div>
        ${g.rows.map((r) => row(g, r)).join("")}
      </div>`).join("");
    return `<div class="head">${title()}</div>
      ${viewSeg()}<div class="seg" style="margin-bottom:16px">${[["first", "1–15"], ["second", "16–конец"]].map(([v, l]) => `<button class="${half === v ? "on" : ""}" data-act="pay-half:${v}">${l}</button>`).join("")}</div>
      <div class="pgrid">${cards || '<div class="card empty">Выдавать некому</div>'}</div>
      ${cards && half === "second" ? '<div class="mut" style="margin-top:12px">Приёмка может добавиться позже</div>' : ""}`;
  }

  function view() {
    if (P.view === "payout") return payoutView();
    const rows = compute();
    const fund = rows.reduce((s, r) => s + r.total, 0);
    const shiftsN = rows.reduce((s, r) => s + r.shifts.filter(Pay.isWorked).length, 0);
    const cell = (v, cls = "") => `<td class="num ${cls}">${v ? rub(v) : '<span class="dash">—</span>'}</td>`;
    const body = rows.map((r) => {
      const open = P.open === r.e.id;
      const tags = r.markets.map((m) => `<span class="mtag ${m}">${m === "wb" ? "WB" : "Ozon"}</span>`).join("");
      return `<tr class="er ${open ? "open" : ""}" data-act="pay-open:${r.e.id}"><td><span class="chev2">›</span><b>${esc(fullName(r.e))}</b>${r.e.position && Pay.isTraineePosition(r.e.position) ? ' <span class="mtag tr">стажёр</span>' : ""}</td>
        <td>${tags}</td><td class="num">${r.shifts.filter(Pay.isWorked).length}${Pay.marksShort(r.shifts) ? ` <span class="mtag" data-tip="${Pay.marksLabel(r.shifts)}">${Pay.marksShort(r.shifts)}</span>` : ""}</td>${cell(r.base)}${cell(r.tickets, "pos")}
        <td class="num ${r.acc > 0 ? "pos" : r.acc < 0 ? "neg" : ""}">${r.acc ? signed(r.acc) : '<span class="dash">—</span>'}</td>${cell(r.bonus, "pos")}
        <td class="num ${r.fine ? "neg" : ""}">${r.fine ? "−" + rub(r.fine) : '<span class="dash">—</span>'}</td><td class="num tot">${rub(r.total)}</td></tr>${open ? detail(r) : ""}`;
    }).join("");

    return `<div class="head">${title()}
        <div class="ag"><button data-act="pay-round" data-tip="${P.round ? "Показать суммы с копейками" : "Округлить все суммы до рубля"}">${P.round ? "Показать копейки" : "Округлить до рубля"}</button>
        <button data-act="pay-export" data-tip="Ведомость придёт файлом в Telegram">Экспорт ведомости</button>
        <button class="p r" data-act="pay-export-shifts" data-tip="Все смены периода файлом в Telegram">Экспорт смен</button></div></div>
      ${viewSeg()}<div class="seg" style="margin-bottom:16px">${seg("full", "Весь месяц")}${seg("first", "1–15")}${seg("second", "16–конец")}</div>
      <div class="stats"><div class="card stat"><div class="mut">Фонд выплат</div><div class="big">${rub(fund)}</div></div>
        <div class="card stat"><div class="mut">Сотрудников</div><div class="big">${rows.length}</div></div>
        <div class="card stat"><div class="mut">Смен</div><div class="big">${shiftsN}</div></div></div>
      <div class="card tcard"><table class="tbl pay"><thead><tr><th>Сотрудник</th><th>Площадка</th><th class="num">Смены</th><th class="num">По тарифам</th><th class="num">Тикеты</th><th class="num">Приёмка</th><th class="num">Бонусы</th><th class="num">Штрафы</th><th class="num">Итого</th></tr></thead>
      <tbody>${body || '<tr><td colspan="9" class="empty">Нет сотрудников</td></tr>'}</tbody>
      <tfoot><tr><td colspan="8"><b>Всего</b></td><td class="num tot">${rub(fund)}</td></tr></tfoot></table></div>
      <div class="mut" style="margin-top:12px">Нажми на строку, чтобы увидеть смены и надбавки. Начальники (Иван, Светлана) в расчёт не входят.</div>`;
  }

  // ---- отчёты в Excel (приходят в Telegram: прямое скачивание в WebView заблокировано) ----
  const suffix = () => (P.period === "first" ? "_1-15" : P.period === "second" ? "_16-конец" : "");
  async function sendReport(name, make) {
    try {
      toast("⏳ Отправляю файл в Telegram…");
      await Api.sendBinaryToMe(name, await ReportXlsx.base64(make(await ReportXlsx.load())));
      toast("✅ Файл отправлен вам в Telegram");
    } catch (e) { toast("🚫 Не удалось отправить файл: " + (e.message || e)); }
  }
  // смена в виде строки отчёта
  const reportShift = (s) => {
    const p = S.pvz.find((x) => x.id === s.pvz_id);
    return { date: s.shift_date, pvz: p?.name || "", name: fullName(s.employees), status: s.status, worked: Pay.isWorked(s),
      start: s.duration_minutes ? `${s.duration_minutes / 60} ч` : s.no_time ? "" : s.start_time?.slice(0, 5),
      end: s.duration_minutes || s.no_time ? "" : s.end_time?.slice(0, 5), amount: s.employee_id ? money(shiftAmount(s, p)) : "" };
  };

  A.pay = { shiftAmount, rub, isBoss, sendReport, reportShift, money, inPeriod, bfIn, isRound: () => P.round, getPeriod: () => P.period, setPeriod: (v) => { P.period = v; }, enter };
  A.section("pay", { view, enter });
  A.act("pay-view", (v) => { P.view = v; P.half = null; P.open = null; A.render(); });
  A.act("pay-mark", async (arg) => {
    const [id, mode] = arg.split(":");
    const undo = mode === "undo";
    const r = P.shown.get(id), e = S.employees.find((x) => x.id === id);
    if (!r || !e || P.busy) return;
    const amount = P.round ? Math.round(r.rest) : r.rest;
    const ok = await A.ask(undo
      ? { title: "Отменить выдачу?", text: `${fullName(e)}: снова будет «не выдано»`, okText: "Отменить выдачу", icon: "alert" }
      : { title: `Выдано ${rub(amount)}?`, text: fullName(e), okText: "Выдано", icon: "wallet", danger: false });
    if (!ok) return;
    P.busy = true;
    try {
      if (undo) await Api.deletePayouts(id, r.payday);
      else await Api.addPayout({ employee_id: id, payday: r.payday, amount, paid_before: r.paid });
    } catch (err) { toast("🚫 " + (err.message || err)); }
    try { P.payouts = await Api.getPayouts(S.year, S.month); } catch (err) { toast("🚫 " + (err.message || err)); }
    P.busy = false;
    A.render();
  });
  A.act("pay-half", (v) => { P.half = v; A.render(); });
  A.act("pay-period", (v) => { P.period = v; P.open = null; A.render(); });
  A.act("pay-open", (id) => { P.open = P.open === id ? null : id; A.render(); });
  A.act("pay-round", () => {
    P.round = !P.round;
    try { localStorage.setItem("roundPay", P.round ? "1" : "0"); } catch (e) { /* */ }
    A.render();
  });
  A.act("pay-export", () => {
    const people = compute().map((r) => ({ name: fullName(r.e), shifts: r.shifts.filter(Pay.isWorked).length, base: money(r.base), bonus: money(r.bonus + r.tickets + r.acc), fine: r.fine, total: money(r.total), marks: Pay.marksLabel(r.shifts) }));
    sendReport(`зарплата_${S.year}_${S.month + 1}${suffix()}.xlsx`, (ExcelJS) => ReportXlsx.payroll(ExcelJS, { year: S.year, month: S.month, period: P.period, people }));
  });
  A.act("pay-export-shifts", () => {
    const list = S.shifts.filter((s) => inPeriod(s.shift_date, P.period)).map(reportShift);
    sendReport(`смены_${S.year}_${S.month + 1}${suffix()}.xlsx`, (ExcelJS) => ReportXlsx.shifts(ExcelJS, { year: S.year, month: S.month, period: P.period, list }));
  });
})();
