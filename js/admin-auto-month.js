// ============================================================
// АДМИНКА: «Автографик» → «Месяц»: черновик, правка, одобрение, выгрузка.
// Расчёт в js/auto-plan.js, здесь только данные и экран.
// ============================================================
(() => {
  const A = Admin;
  const { S, esc, toast } = A;
  const auto = A.auto;
  const M = { year: 0, month: 0, draft: null, wishes: new Map(), history: [], existing: [], pvzId: null, busy: false };
  const next = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
  M.year = next.getFullYear(); M.month = next.getMonth();
  let picked = false; // админ сам листал месяцы

  const $ = (id) => document.getElementById(id);
  const key = () => AutoPlan.isoDate(M.year, M.month, 1);
  const staff = () => auto.people().map((e) => ({ id: e.id, name: A.fullName(e), cfg: auto.T.staff.get(e.id) || null }));
  const shortName = (id) => S.employees.find((e) => e.id === id)?.full_name || "?";
  const curPvz = () => S.pvz.find((p) => p.id === M.pvzId) || S.pvz[0];
  const hhmm = (t) => String(t || "").slice(0, 5);
  const input = () => ({ pvz: S.pvz, staff: staff(), wishes: M.wishes, history: M.history });
  const short = (s, p) => {
    const open = hhmm(p.default_start_time || "09:00"), close = hhmm(p.default_end_time || "21:00");
    const t = (x) => x.replace(/^0/, "").replace(/:00$/, "");
    if (s.start <= open && s.end >= close) return "";
    if (s.start > open && s.end >= close) return `с ${t(s.start)}`;
    if (s.start <= open) return `до ${t(s.end)}`;
    return `с ${t(s.start)} до ${t(s.end)}`;
  };

  // сколько стоит смена черновика по действующим тарифам
  const money = (s) => A.pay.shiftAmount({ pvz_id: s.pvz_id, shift_date: s.date, start_time: s.start, end_time: s.end, employee_id: s.employee_id, status: "confirmed" }, S.pvz.find((p) => p.id === s.pvz_id));

  function paydayBlock() {
    const days = AutoPlan.paydays(M.year, M.month);
    const rows = AutoPlan.topPaid(M.draft, money).map((t) => `<tr><td><b>${esc(shortName(t.id))}</b></td><td class="num">${A.pay.rub(t.sum)}</td>
      ${days.map((d) => `<td class="num">${M.draft.some((s) => s.employee_id === t.id && s.date === d) ? '<span class="pos">✓ на смене</span>' : '<span class="dash">—</span>'}</td>`).join("")}</tr>`).join("");
    return `<div class="card tcard" style="max-width:900px;margin-bottom:16px"><table class="tbl pay"><thead><tr><th>Самые большие зарплаты</th><th class="num">За смены</th>${days.map((d) => `<th class="num">${Number(d.slice(8))}-е</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  async function load() {
    const prev = (n) => { const d = new Date(M.year, M.month - n, 1); return Api.getShiftsForMonth(d.getFullYear(), d.getMonth()); };
    const [wishes, a, b, existing, draft] = await Promise.all([
      Api.getWishes(key()), prev(1), prev(2), Api.getShiftsForMonth(M.year, M.month), Api.getAutoDraft(key()),
    ]);
    M.wishes = new Map(wishes.map((w) => [w.employee_id, w.days || {}]));
    M.history = [...a, ...b];
    M.existing = existing;
    M.draft = draft?.shifts || null;
  }
  async function enter() {
    // первый заход: ближайший месяц, на который график ещё не заведён
    if (!picked) {
      picked = true;
      if ((await Api.getShiftsForMonth(M.year, M.month)).length) { const d = new Date(M.year, M.month + 1, 1); M.year = d.getFullYear(); M.month = d.getMonth(); }
    }
    await load();
  }

  async function store(shifts) {
    const month = key();
    await Api.saveAutoDraft(month, shifts);
    if (month === key()) M.draft = shifts;
  }

  function head() {
    const people = staff(), filled = people.filter((p) => p.cfg).length, wished = people.filter((p) => M.wishes.has(p.id)).length;
    return `<div class="efilters"><div class="stp"><button data-act="auto-month:-1" aria-label="Предыдущий месяц">‹</button><b style="padding:0 10px">${A.MONTHS[M.month]} ${M.year}</b><button data-act="auto-month:1" aria-label="Следующий месяц">›</button></div>
      <span class="pill">Пожелания: ${wished} из ${people.length}</span><span class="pill">Настроено: ${filled} из ${people.length}</span>
      ${M.existing.length ? `<span class="pill att">В боте уже есть смены: ${M.existing.length}</span>` : ""}
      <span style="flex:1"></span>
      ${M.draft ? '<button class="btn" data-act="auto-make">Составить заново</button><button class="btn" data-act="auto-excel">Выгрузить в Excel</button><button class="btn no" data-act="auto-drop">Удалить черновик</button><button class="btn ok" data-act="auto-approve">Одобрить</button>' : ""}</div>`;
  }

  function view() {
    if (!M.draft) {
      return head() + `<div class="card" style="max-width:760px">${A.emptyState({ icon: "clipboard", title: "Черновика пока нет", text: "Учту настройки, пожелания и два предыдущих месяца. Чего не заполнено в настройках, возьму из прошлых смен. В бот ничего не попадёт без «Одобрить».", act: "auto-make", actText: "Составить черновик" })}</div>`;
    }
    const p = curPvz();
    const res = AutoPlan.check({ shifts: M.draft, ...input() });
    const tabs = S.pvz.map((x) => {
      const gaps = M.draft.filter((s) => s.pvz_id === x.id && !s.employee_id).length;
      return `<button class="chip ${x.id === p.id ? "on" : ""}" data-act="auto-pvz:${x.id}"><i class="dot" style="background:${x.color}"></i><span class="chn">${esc(auto.pvzName(x))}</span>${gaps ? `<span class="chc">? ${gaps}</span>` : ""}</button>`;
    }).join("");
    const offset = (new Date(M.year, M.month, 1).getDay() + 6) % 7, n = new Date(M.year, M.month + 1, 0).getDate();
    let cells = "";
    for (let i = 0; i < Math.ceil((offset + n) / 7) * 7; i++) {
      const d = i - offset + 1;
      if (d < 1 || d > n) { cells += '<div class="c dim"></div>'; continue; }
      const date = AutoPlan.isoDate(M.year, M.month, d);
      const chips = M.draft.map((s, idx) => [s, idx]).filter(([s]) => s.pvz_id === p.id && s.date === date).map(([s, idx]) => {
        const lb = short(s, p), why = res.bad.get(idx);
        if (!s.employee_id) return `<div class="ch q">? свободна${lb ? ` <i>${lb}</i>` : ""}</div>`;
        return `<div class="ch${why ? " clash" : ""}" style="background:${A.tint(p.color, 42)}"${why ? ` data-tip="${esc(why)}"` : ""}>${why ? "⚠ " : ""}${esc(shortName(s.employee_id))}${lb ? ` <i>${lb}</i>` : ""}</div>`;
      }).join("");
      cells += `<div class="c" data-act="auto-day:${date}" style="background:#fff"><span class="n">${d}</span>${chips}</div>`;
    }
    const norm = (r, k) => `${r[k]}${r.max[k] < 31 ? ` <span class="mut">${r.exact[k] ? "из" : "до"} ${r.max[k]}</span>` : ""}`;
    const rows = res.rows.map((r) => `<tr><td><b>${esc(r.name)}</b>${r.filled ? "" : '<div class="mut">по прошлым месяцам</div>'}${r.short ? '<div class="neg">меньше нормы</div>' : ""}</td>
      <td class="num">${norm(r, "full")}</td><td class="num">${norm(r, "part")}</td><td class="num">${r.was ? `${r.was.full} + ${r.was.part}` : "—"}</td></tr>`).join("");
    const lost = staff().filter((s) => !res.rows.some((r) => r.id === s.id) && !s.cfg);
    return `${head()}<div class="sum"><span class="pill">${M.draft.length - res.free} смен</span><span class="pill ${res.free ? "att" : "attok"}">${res.free ? `Не закрыто: ${res.free}` : "✓ Всё закрыто"}</span>${res.bad.size ? `<span class="pill att">⚠ Нарушений: ${res.bad.size}</span>` : ""}</div>
      <div class="chips">${tabs}</div>
      <div class="card calbox" style="max-width:1200px;margin-bottom:16px"><div class="grid" style="margin-bottom:6px">${["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((x) => `<div class="dow">${x}</div>`).join("")}</div><div class="grid">${cells}</div></div>
      ${paydayBlock()}<div class="card tcard" style="max-width:900px"><table class="tbl pay"><thead><tr><th>Сотрудник</th><th class="num">Полных</th><th class="num">Неполных</th><th class="num">Было в среднем</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${lost.length ? `<div class="mut" style="margin-top:10px">Не участвуют, нет настроек и прошлых смен: ${lost.map((s) => esc(s.name)).join(", ")}</div>` : ""}`;
  }

  // ---------- правка дня ----------
  const dayRow = (s) => `<div class="arow aday"><select class="ad-who" aria-label="Сотрудник"><option value="">? свободна</option>${auto.people().map((e) => `<option value="${e.id}"${e.id === s.employee_id ? " selected" : ""}>${esc(A.fullName(e))}</option>`).join("")}</select>
    <input type="time" class="ad-from" value="${s.start}" aria-label="С"><input type="time" class="ad-to" value="${s.end}" aria-label="До"><button type="button" class="lx" data-act="auto-row-del" aria-label="Убрать">✕</button></div>`;
  const blank = () => ({ employee_id: null, start: hhmm(curPvz().default_start_time || "09:00"), end: hhmm(curPvz().default_end_time || "21:00") });

  function openDay(date) {
    const p = curPvz();
    const list = M.draft.filter((s) => s.pvz_id === p.id && s.date === date);
    A.modal(`${date.split("-").reverse().join(".")} · ${auto.pvzName(p)}`, `<div id="a_day">${list.map(dayRow).join("")}</div><button type="button" class="btn" data-act="auto-row-add" style="margin-top:10px">+ Смена</button>`, async () => {
      const rows = [...document.querySelectorAll(".aday")].map((r) => ({ pvz_id: p.id, date, employee_id: r.querySelector(".ad-who").value || null, start: r.querySelector(".ad-from").value, end: r.querySelector(".ad-to").value }));
      if (rows.some((r) => !r.start || !r.end || r.start >= r.end)) { toast("🚫 Проверьте время: начало раньше конца"); return false; }
      try { await store([...M.draft.filter((s) => !(s.pvz_id === p.id && s.date === date)), ...rows]); A.render(); }
      catch (e) { toast("🚫 " + (e.message || e)); return false; }
    });
  }

  async function make() {
    if (M.busy) return;
    if (M.draft && !(await A.ask({ icon: "alert", danger: false, okText: "Составить", title: "Составить заново?", text: "Правки в текущем черновике пропадут." }))) return;
    M.busy = true;
    try {
      await auto.enter(); await load(); // свежие настройки и пожелания
      const shifts = AutoPlan.build({ year: M.year, month: M.month, places: auto.T.pvz, money, ...input() });
      await store(shifts);
      A.closeModal(); A.render(); toast("✅ Черновик готов");
    } catch (e) { toast("🚫 " + (e.message || e)); }
    M.busy = false;
  }

  async function approve() {
    if (M.busy) return;
    M.busy = true;
    try {
      M.existing = await Api.getShiftsForMonth(M.year, M.month);
      // где смены уже есть, ничего не трогаем
      const taken = new Set(M.existing.map((s) => `${s.pvz_id}|${s.shift_date}`));
      const inserts = M.draft.filter((s) => !taken.has(`${s.pvz_id}|${s.date}`))
        .map((s) => ({ pvz_id: s.pvz_id, shift_date: s.date, start_time: s.start, end_time: s.end, employee_id: s.employee_id, status: s.employee_id ? "confirmed" : "free" }));
      const skipped = M.draft.length - inserts.length;
      if (!inserts.length) toast("🚫 На все эти дни смены в боте уже есть");
      else if (await A.ask({ icon: "calendar-plus", danger: false, okText: "Отправить в бот", title: `Добавить ${inserts.length} смен?`, text: skipped ? `${skipped} пропущу: на эти дни и пункты смены уже есть.` : "Сотрудники увидят их в графике." })) {
        await Api.applySheetPlan({ updates: [], inserts, deletes: [] });
        M.existing = await Api.getShiftsForMonth(M.year, M.month);
        await A.loadShifts();
        A.render(); toast("✅ График в боте");
      }
    } catch (e) { toast("🚫 " + (e.message || e)); }
    M.busy = false;
  }

  // сетка как в их Excel: блок на пункт, три колонки на день, имя в средней, число в правой
  async function excel() {
    const { csvRow, sendCsv } = A.pay;
    const offset = (new Date(M.year, M.month, 1).getDay() + 6) % 7, n = new Date(M.year, M.month + 1, 0).getDate();
    const cols = (week) => week.flatMap((c) => ["", c?.[0] || "", c?.[1] || ""]);
    let csv = csvRow([A.MONTHS[M.month]]);
    for (const p of S.pvz) {
      csv += csvRow([p.sheet_title || auto.pvzName(p)]);
      csv += csvRow(["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].flatMap((d) => [d, "", ""]));
      for (let start = 1 - offset; start <= n; start += 7) {
        const days = Array.from({ length: 7 }, (_, i) => (start + i >= 1 && start + i <= n ? start + i : null));
        const names = days.map((d) => (!d ? [] : M.draft.filter((s) => s.pvz_id === p.id && s.date === AutoPlan.isoDate(M.year, M.month, d))
          .map((s) => `${s.employee_id ? shortName(s.employee_id) : "?"} ${short(s, p)}`.trim())));
        csv += csvRow(cols(days.map((d) => ["", d || ""])));
        for (let r = 0; r < Math.max(1, ...names.map((x) => x.length)); r++) csv += csvRow(cols(names.map((x) => [x[r] || "", ""])));
      }
      csv += csvRow([""]);
    }
    try { await sendCsv(csv, `График_${A.MONTHS[M.month]}_${M.year}.csv`); }
    catch (e) { toast("🚫 " + (e.message || e)); }
  }

  auto.month = { enter, view };
  A.act("auto-month", async (delta) => {
    const d = new Date(M.year, M.month + Number(delta), 1);
    M.year = d.getFullYear(); M.month = d.getMonth(); M.draft = null; picked = true;
    A.closeModal();
    try { await load(); } catch (e) { toast("🚫 " + (e.message || e)); }
    A.render();
  });
  A.act("auto-pvz", (id) => { M.pvzId = id; A.closeModal(); A.render(); });
  A.act("auto-make", make);
  A.act("auto-day", openDay);
  A.act("auto-row-add", () => $("a_day").insertAdjacentHTML("beforeend", dayRow(blank())));
  A.act("auto-row-del", (_, btn) => btn.closest(".aday").remove());
  A.act("auto-approve", approve);
  A.act("auto-excel", excel);
  A.act("auto-drop", async () => {
    if (!(await A.ask({ title: "Удалить черновик?", text: "Смены в боте не изменятся." }))) return;
    try { await Api.deleteAutoDraft(key()); M.draft = null; A.render(); } catch (e) { toast("🚫 " + (e.message || e)); }
  });
})();
