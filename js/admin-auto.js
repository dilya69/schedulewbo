// ============================================================
// АДМИНКА: «Автографик» — настройки сотрудников и пунктов.
// Пожелания на конкретные дни берутся из раздела «Пожелания», здесь только постоянное.
// ============================================================
(() => {
  const A = Admin;
  const { S, esc, fullName, toast, pad2 } = A;
  const DOW = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  const PRIO = { 1: "высокий", 2: "обычный", 3: "низкий" };
  const T = { tab: "staff", q: "", sel: new Set(), staff: new Map(), pvz: new Map(), past: new Map() };
  const NET = { wb: "WB", ozon: "Ozon" };
  const pastNets = (id) => AutoPlan.pastNets(T.past.get(id));

  const $ = (id) => document.getElementById(id);
  const dmy = (d) => String(d).split("-").reverse().join(".");
  const people = () => S.employees.filter((e) => e.is_active !== false && !e.terminated_at && !A.pay.isBoss(e))
    .sort((a, b) => fullName(a).localeCompare(fullName(b), "ru"));
  const pvzName = (p) => (/(^|\s)(wb|ozon|вб|озон)(\s|$)/i.test(p.name) ? p.name : `${p.name} ${p.marketplace === "wb" ? "WB" : "Ozon"}`);

  async function enter() {
    // «по прошлым сменам»: этот и прошлый месяц
    const now = new Date();
    const month = (n) => { const d = new Date(now.getFullYear(), now.getMonth() - n, 1); return Api.getShiftsForMonth(d.getFullYear(), d.getMonth()); };
    const [employees, pvz, staff, places, cur, prev] = await Promise.all([Api.getEmployees(), Api.getPvzList(), Api.getAutoStaff(), Api.getAutoPvz(), month(0), month(1)]);
    T.past = AutoPlan.learn([...cur, ...prev], pvz).people;
    S.employees = employees;
    S.pvz = pvz;
    T.staff = new Map(staff.map((x) => [x.employee_id, x]));
    T.sel = new Set(people().map((e) => e.id).filter((id) => T.sel.has(id)));
    T.pvz = new Map(places.map((x) => [x.pvz_id, x]));
  }

  // ---------- список сотрудников ----------
  const norm = (count, exact) => (count == null ? "—" : `${exact ? "ровно" : "до"} ${count}`);
  function placesCell(id) {
    const places = T.staff.get(id)?.places;
    if (!AutoPlan.picked(places)) {
      const nets = pastNets(id);
      return `<span class="mut">авто: ${nets.length > 1 ? "WB и Ozon" : NET[nets[0]] || "нет смен"}</span>`;
    }
    const list = S.pvz.filter((p) => AutoPlan.allowed(places, p.id)).map((p) => `${places[p.id] === "good" ? "★ " : ""}${esc(pvzName(p))}`);
    return list.join(", ") || '<span class="mut">ни одного</span>';
  }
  function summaryCells(c) {
    if (!c) return '<td class="xtra" colspan="4"><span class="mut">остальное не заполнено</span></td>';
    if (!c.enabled) return '<td class="xtra" colspan="4"><span class="mtag">не участвует</span></td>';
    const busy = Object.keys(c.busy || {}).sort().map((d) => DOW[d - 1]);
    return `<td class="xtra">${norm(c.full_count, c.full_exact)}</td><td class="xtra">${norm(c.part_count, c.part_exact)}</td><td class="xtra">${PRIO[c.priority]}</td>
      <td class="xtra">${busy.join(", ") || "—"}${c.vacations?.length ? `<div class="mut">отпуск: ${c.vacations.map((v) => `${dmy(v.from)}–${dmy(v.to)}`).join(", ")}</div>` : ""}</td>`;
  }
  function staffView() {
    const list = people();
    const rows = list.map((e) => `<tr data-key="${esc((fullName(e) + " " + e.full_name).toLowerCase())}">
      <td><input type="checkbox" class="asel" value="${e.id}"${T.sel.has(e.id) ? " checked" : ""} aria-label="Выбрать: ${esc(fullName(e))}"></td>
      <td><b>${esc(fullName(e))}</b></td><td>${placesCell(e.id)}</td>${summaryCells(T.staff.get(e.id))}
      <td class="acts"><button class="btn" data-act="auto-edit:${e.id}">Настроить</button></td></tr>`).join("");
    const done = list.filter((e) => T.staff.has(e.id)).length;
    setTimeout(() => { applySearch(); paintSel(); }, 0);
    return `<div class="efilters"><input class="fld" id="autoQ" placeholder="Поиск по имени" value="${esc(T.q)}" style="max-width:340px"><span class="mut">Заполнено: ${done} из ${list.length}</span></div>
      <div class="selbar"><span id="selText"></span><button class="btn ok" id="selGo" data-act="auto-bulk">Выбрать пункты</button><button class="btn" id="selNone" data-act="auto-unsel">Снять выбор</button></div>
      <div class="card tcard"><table class="tbl pay" id="autoTbl"><thead><tr><th><input type="checkbox" id="aselAll" aria-label="Выбрать всех"></th><th>Сотрудник</th><th>Пункты</th><th class="xtra">Полных</th><th class="xtra">Неполных</th><th class="xtra">Приоритет</th><th class="xtra">Занят</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  function applySearch() {
    const q = T.q.toLowerCase().trim();
    document.querySelectorAll("#autoTbl tbody tr").forEach((r) => { r.style.display = !q || r.dataset.key.includes(q) ? "" : "none"; });
  }
  const visibleBoxes = () => [...document.querySelectorAll("#autoTbl tbody tr")].filter((r) => r.style.display !== "none").map((r) => r.querySelector(".asel"));
  function paintSel() {
    const n = T.sel.size, text = $("selText");
    if (!text) return;
    text.textContent = n ? `Выбрано: ${n}` : "Отметьте людей галочками, чтобы задать пункты сразу нескольким";
    $("selGo").hidden = $("selNone").hidden = !n;
    const boxes = visibleBoxes();
    $("aselAll").checked = boxes.length > 0 && boxes.every((b) => b.checked);
  }

  // ---------- выбор пунктов (один сотрудник или несколько) ----------
  // places — то, что сохранено; auto — сети по истории, чтобы показать, куда ставит автоматика
  function placePicker(places, auto) {
    const chosen = AutoPlan.picked(places);
    const on = (p) => (chosen ? AutoPlan.allowed(places, p.id) : auto.includes(p.marketplace));
    const item = (p) => `<label class="pick${on(p) ? " on" : ""}"><input type="checkbox" class="pp" value="${p.id}" data-net="${p.marketplace}"${on(p) ? " checked" : ""}><span>${esc(pvzName(p))}</span>
      <button type="button" class="star${places?.[p.id] === "good" ? " on" : ""}" data-act="auto-star" title="Удобный пункт: ставить сюда чаще">★</button></label>`;
    const quick = (k, label) => `<button type="button" class="bchip" data-act="auto-pick:${k}">${label}</button>`;
    return `<div id="ppBox" data-auto="${chosen ? "" : "1"}" data-nets="${auto.join(" ")}">
      <div class="bchips">${quick("wb", "Только WB")}${quick("ozon", "Только Ozon")}${quick("all", "Гибрид: все")}${quick("auto", "Автоматически")}</div>
      <div class="mut" id="ppHint" style="margin:8px 0"></div>
      ${["wb", "ozon"].map((net) => `<div class="ppnet">${NET[net]}</div><div class="picks">${S.pvz.filter((p) => p.marketplace === net).map(item).join("")}</div>`).join("")}</div>`;
  }
  function paintPicker() {
    const box = $("ppBox");
    if (!box) return;
    box.querySelectorAll(".pp").forEach((c) => c.closest(".pick").classList.toggle("on", c.checked));
    $("ppHint").textContent = box.dataset.auto
      ? "Сейчас автоматически: по прошлым сменам. Нажмите на пункт, чтобы выбрать самим."
      : "Ставить только на отмеченные. ★ — удобный пункт.";
  }
  // {} — автоматически
  function readPlaces() {
    if ($("ppBox").dataset.auto) return {};
    const boxes = [...document.querySelectorAll(".pp")];
    if (!boxes.some((c) => c.checked)) throw new Error("Отметьте хотя бы один пункт (или в «Участии» выберите «Нет»)");
    return Object.fromEntries(boxes.map((c) => [c.value, !c.checked ? "no" : c.closest(".pick").querySelector(".star").classList.contains("on") ? "good" : "yes"]));
  }

  const blank = (id) => ({ employee_id: id, enabled: true, priority: 2, full_count: null, full_exact: false, part_count: null, part_exact: false, district: null, places: {}, busy: {}, vacations: [] });

  function openBulk() {
    const ids = [...T.sel];
    if (!ids.length) return;
    const names = ids.map((id) => fullName(S.employees.find((e) => e.id === id))).join(", ");
    A.modal(`Пункты · ${ids.length} чел.`, `<div class="mut" style="margin-bottom:10px">${esc(names)}</div>${placePicker({}, [])}`, async () => {
      // ничего не нажимали — случайно не сбрасываем у всех
      if (!$("ppBox").dataset.touched) { toast("Отметьте пункты"); return false; }
      try {
        const places = readPlaces();
        const rows = ids.map((id) => ({ ...blank(id), ...T.staff.get(id), places }));
        await Api.saveAutoStaff(rows);
        rows.forEach((r) => T.staff.set(r.employee_id, r));
        T.sel.clear();
        A.render();
        toast(`✅ Сохранено: ${ids.length}`);
      } catch (e) { toast("🚫 " + (e.message || e)); return false; }
    });
    paintPicker();
    $("ppHint").textContent = "Отметьте, куда ставить выбранных. Остальные настройки не изменятся.";
  }

  // ---------- форма сотрудника ----------
  const opt = (value, label, cur) => `<option value="${value}"${String(cur) === String(value) ? " selected" : ""}>${label}</option>`;
  const vacRow = (v = {}) => `<div class="arow avac"><input type="date" class="av-from" value="${v.from || ""}" aria-label="Отпуск с"><input type="date" class="av-to" value="${v.to || ""}" aria-label="Отпуск по"><button type="button" class="lx" data-act="auto-vac-del" aria-label="Убрать">✕</button></div>`;

  function openStaff(id) {
    const e = S.employees.find((x) => x.id === id);
    if (!e) return;
    const c = T.staff.get(id) || blank(id);
    const count = (k, label) => `<label>${label}</label><div class="arow"><select id="a_${k}_exact">${opt("0", "не больше", c[k + "_exact"] ? 1 : 0)}${opt("1", "ровно", c[k + "_exact"] ? 1 : 0)}</select><input type="number" id="a_${k}" min="0" max="31" placeholder="как раньше" value="${c[k + "_count"] ?? ""}"></div>`;
    const busy = DOW.map((name, i) => {
      const b = c.busy?.[i + 1] || {};
      return `<div class="arow abusy" data-d="${i + 1}"><span class="ad">${name}</span><select class="ab-t">${opt("", "свободен", b.t || "")}${opt("no", "не может", b.t || "")}${opt("range", "только с … до …", b.t || "")}</select>
        <input type="time" class="ab-from" value="${b.from || ""}" aria-label="${name}: с"${b.t === "range" ? "" : " hidden"}><input type="time" class="ab-to" value="${b.to || ""}" aria-label="${name}: до"${b.t === "range" ? "" : " hidden"}></div>`;
    }).join("");
    A.modal(fullName(e), `
      ${A.fsec("Участие", "clipboard", `<label>Ставить в автографик</label><select id="a_on">${opt("1", "Да", c.enabled ? 1 : 0)}${opt("0", "Нет", c.enabled ? 1 : 0)}</select>
        <label>Приоритет</label><select id="a_prio">${opt(1, "Высокий: кому важнее работать", c.priority)}${opt(2, "Обычный", c.priority)}${opt(3, "Низкий: не загружать (новички)", c.priority)}</select>`)}
      ${A.fsec("Где работает", "package", `${placePicker(c.places, pastNets(id))}<label>Район проживания</label><input type="text" id="a_district" value="${esc(c.district || "")}" placeholder="Например, Мытищи, центр">`)}
      ${A.fsec("Смен в месяц", "wallet", count("full", "Полных") + count("part", "Неполных"))}
      ${A.fsec("Постоянная занятость", "bell", busy)}
      ${A.fsec("Отпуск", "calendar-plus", `<div id="a_vacs">${(c.vacations || []).map(vacRow).join("")}</div><button type="button" class="btn" data-act="auto-vac-add">+ Добавить даты</button>`)}`,
      () => saveStaff(id));
    paintPicker();
  }

  function readCount(k, label) {
    const raw = $("a_" + k).value.trim();
    const n = raw === "" ? null : Number(raw);
    if (n != null && !(Number.isInteger(n) && n >= 0 && n <= 31)) throw new Error(`${label}: число от 0 до 31`);
    return { [k + "_count"]: n, [k + "_exact"]: n != null && $(`a_${k}_exact`).value === "1" };
  }

  function readStaff(id) {
    const busy = {}, vacations = [];
    document.querySelectorAll(".abusy").forEach((r) => {
      const t = r.querySelector(".ab-t").value;
      if (!t) return;
      if (t === "no") { busy[r.dataset.d] = { t }; return; }
      const from = r.querySelector(".ab-from").value, to = r.querySelector(".ab-to").value;
      if (!from || !to || from >= to) throw new Error(`${DOW[r.dataset.d - 1]}: укажите часы «с» и «до», начало раньше конца`);
      busy[r.dataset.d] = { t, from, to };
    });
    document.querySelectorAll(".avac").forEach((r) => {
      const from = r.querySelector(".av-from").value, to = r.querySelector(".av-to").value;
      if (!from && !to) return;
      if (!from || !to || from > to) throw new Error("Отпуск: укажите обе даты, начало не позже конца");
      vacations.push({ from, to });
    });
    return {
      employee_id: id, enabled: $("a_on").value === "1", priority: Number($("a_prio").value),
      ...readCount("full", "Полные смены"), ...readCount("part", "Неполные смены"),
      district: $("a_district").value.trim() || null, places: readPlaces(), busy, vacations,
    };
  }

  async function saveStaff(id) {
    try {
      const row = readStaff(id);
      await Api.saveAutoStaff(row);
      T.staff.set(id, row);
      A.render();
      toast("✅ Сохранено");
    } catch (e) { toast("🚫 " + (e.message || e)); return false; }
  }

  // ---------- пункты ----------
  const place = (id) => T.pvz.get(id) || { pvz_id: id, weekday_people: 1, weekend_people: 1, closed_dates: [] };
  const monthStart = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`; };

  function pvzView() {
    const rows = S.pvz.map((p) => {
      const c = place(p.id);
      const num = (k) => `<input type="number" class="fld anum" min="0" max="10" value="${c[k]}" data-pvz="${p.id}" data-k="${k}" aria-label="${esc(p.name)}">`;
      const closed = [...c.closed_dates].sort().filter((d) => d >= monthStart())
        .map((d) => `<button class="bchip" data-act="auto-open:${p.id}|${d}" data-tip="Убрать выходной">${dmy(d)} ✕</button>`).join("");
      return `<tr><td><i class="dot" style="background:${p.color}"></i> <b>${esc(pvzName(p))}</b><div class="mut">${String(p.default_start_time || "09:00").slice(0, 5)}–${String(p.default_end_time || "21:00").slice(0, 5)}</div></td>
        <td>${num("weekday_people")}</td><td>${num("weekend_people")}</td><td><div class="bchips">${closed || '<span class="dash">—</span>'}</div></td></tr>`;
    }).join("");
    return `<div class="card side" style="max-width:900px;margin-bottom:14px"><b>Закрытый день</b><div class="mut">В этот день смены не ставятся</div>
        <div class="arow" style="margin-top:10px;max-width:620px"><input type="date" class="fld" id="a_cdate"><select class="fld" id="a_cpvz"><option value="">Все пункты</option>${S.pvz.map((p) => `<option value="${p.id}">${esc(pvzName(p))}</option>`).join("")}</select><button class="sm d" data-act="auto-close" style="padding:9px 16px">Добавить</button></div></div>
      <div class="card tcard" style="max-width:900px"><table class="tbl pay"><thead><tr><th>Пункт</th><th>Человек в будни</th><th>В выходные</th><th>Закрыт</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="mut" style="margin-top:10px">Часы работы берутся из «Управления ПВЗ».</div>`;
  }

  async function savePlaces(rows) {
    try {
      await Api.saveAutoPvz(rows);
      rows.forEach((r) => T.pvz.set(r.pvz_id, r));
      A.render();
      toast("✅ Сохранено");
    } catch (e) { A.render(); toast("🚫 " + (e.message || e)); }
  }

  const touch = () => { $("ppBox").dataset.auto = ""; $("ppBox").dataset.touched = "1"; };
  document.addEventListener("input", (ev) => { if (ev.target.id === "autoQ") { T.q = ev.target.value; applySearch(); paintSel(); } });
  document.addEventListener("change", (ev) => {
    const el = ev.target;
    if (el.classList.contains("asel")) { el.checked ? T.sel.add(el.value) : T.sel.delete(el.value); paintSel(); }
    if (el.id === "aselAll") { visibleBoxes().forEach((b) => { b.checked = el.checked; el.checked ? T.sel.add(b.value) : T.sel.delete(b.value); }); paintSel(); }
    if (el.classList.contains("pp")) { touch(); paintPicker(); }
    if (el.classList.contains("ab-t")) el.parentElement.querySelectorAll("input").forEach((i) => { i.hidden = el.value !== "range"; });
    if (el.classList.contains("anum")) {
      const n = Number(el.value);
      if (el.value === "" || !Number.isInteger(n) || n < 0 || n > 10) { A.render(); return toast("🚫 Число от 0 до 10"); }
      savePlaces([{ ...place(el.dataset.pvz), [el.dataset.k]: n }]);
    }
  });

  // вкладка «Месяц» живёт в admin-auto-month.js
  A.auto = { T, people, pvzName, enter };

  A.section("auto", {
    enter: async () => { await enter(); if (T.tab === "month") await A.auto.month.enter(); },
    view: () => `<div class="head"><h1>Автографик</h1><div class="seg">
        <button class="${T.tab === "month" ? "on" : ""}" data-act="auto-tab:month">Месяц</button>
        <button class="${T.tab === "staff" ? "on" : ""}" data-act="auto-tab:staff">Сотрудники</button>
        <button class="${T.tab === "pvz" ? "on" : ""}" data-act="auto-tab:pvz">Пункты</button></div></div>
      ${T.tab === "month" ? A.auto.month.view() : T.tab === "staff" ? staffView() : pvzView()}`,
  });
  A.act("auto-tab", async (tab) => {
    T.tab = tab; A.closeModal();
    if (tab === "month") { try { await A.auto.month.enter(); } catch (e) { toast("🚫 " + (e.message || e)); } }
    A.render();
  });
  A.act("auto-edit", openStaff);
  A.act("auto-bulk", openBulk);
  A.act("auto-unsel", () => { T.sel.clear(); A.render(); });
  A.act("auto-pick", (kind) => {
    const box = $("ppBox"), auto = box.dataset.nets.split(" ");
    touch();
    if (kind === "auto") box.dataset.auto = "1";
    box.querySelectorAll(".pp").forEach((c) => { c.checked = kind === "all" || (kind === "auto" ? auto.includes(c.dataset.net) : c.dataset.net === kind); });
    if (kind === "auto") box.querySelectorAll(".star").forEach((b) => b.classList.remove("on"));
    paintPicker();
  });
  A.act("auto-star", (_, btn) => {
    const c = btn.closest(".pick").querySelector(".pp");
    if (btn.classList.toggle("on")) c.checked = true;
    touch();
    paintPicker();
  });
  A.act("auto-vac-add", () => $("a_vacs").insertAdjacentHTML("beforeend", vacRow()));
  A.act("auto-vac-del", (_, btn) => btn.closest(".avac").remove());
  A.act("auto-close", () => {
    const date = $("a_cdate").value, only = $("a_cpvz").value;
    if (!date) return toast("Выберите дату");
    const targets = S.pvz.filter((p) => !only || p.id === only);
    savePlaces(targets.map((p) => { const c = place(p.id); return { ...c, closed_dates: [...new Set([...c.closed_dates, date])].sort() }; }));
  });
  A.act("auto-open", (arg) => {
    const [id, date] = arg.split("|");
    const c = place(id);
    savePlaces([{ ...c, closed_dates: c.closed_dates.filter((d) => d !== date) }]);
  });
})();
