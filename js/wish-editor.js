// ============================================================
// Пожелания по графику: сводка и окно отметки дней.
// Общее для мини-приложения (сотрудник и админ) и админки.
// days: { "5": {t:"full"}, "6": {t:"from", from:"17:00"}, "7": {t:"range", from:"12:00", to:"18:00"}, "8": {t:"off"} }
// ============================================================
const WishEditor = (() => {
  const WD = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hour = (t) => t.slice(0, 2).replace(/^0/, "");

  // сводка для карточки админа: группирует дни по типу и времени
  function summary(days) {
    const full = [], off = [], from = {}, range = [];
    for (const d of Object.keys(days || {}).map(Number).sort((a, b) => a - b)) {
      const e = days[d];
      if (e.t === "full") full.push(d);
      else if (e.t === "off") off.push(d);
      else if (e.t === "from") (from[e.from] ??= []).push(d);
      else if (e.t === "range") range.push(`${d} (${e.from}–${e.to})`);
    }
    const rows = [];
    if (full.length) rows.push({ t: "full", label: "Полные дни", value: full.join(", ") });
    Object.keys(from).sort().forEach((t) => rows.push({ t: "from", label: `С ${t}`, value: from[t].join(", ") }));
    if (range.length) rows.push({ t: "range", label: "Другие часы", value: range.join(", ") });
    if (off.length) rows.push({ t: "off", label: "Нужен выходной", value: off.join(", ") });
    return rows;
  }

  // Рисует редактор внутри root. Черновик живёт в замыкании, value() отдаёт его копию.
  // icons: { full, from, range, off, clear } — разметка значков; rendered() — после каждой перерисовки
  function mount(root, { year, month, days, comment, icons, toast, rendered }) {
    const wd = {
      days: JSON.parse(JSON.stringify(days || {})),
      comment: comment || "",
      selected: new Set(),
      mode: null,
      fromTime: "17:00", rangeFrom: "12:00", rangeTo: "18:00",
    };
    const total = new Date(year, month + 1, 0).getDate();
    const offset = (new Date(year, month, 1).getDay() + 6) % 7;
    const box = document.createElement("div");
    box.className = "wish-editor";
    root.replaceChildren(box);

    function render() {
      let grid = WD.map((w) => `<span class="wish-wd">${w}</span>`).join("") + "<span></span>".repeat(offset);
      for (let d = 1; d <= total; d++) {
        const e = wd.days[d];
        const time = e?.t === "from" ? "с " + hour(e.from) : e?.t === "range" ? hour(e.from) + "–" + hour(e.to) : "";
        grid += `<button type="button" class="wish-day ${wd.selected.has(d) ? "sel" : ""} ${e ? "t-" + e.t : ""}" data-day="${d}">
          <span class="n">${d}</span><span class="m">${e ? icons[e.t] : ""}</span>${time ? `<span class="tm">${time}</span>` : ""}</button>`;
      }
      const n = wd.selected.size;
      const time = (name) => `<input type="time" value="${wd[name]}" data-field="${name}">`;
      const timeRow = wd.mode === "from"
        ? `<div class="wish-time-row"><span>с</span>${time("fromTime")}<button type="button" class="wish-apply" data-apply="from">Применить</button></div>`
        : wd.mode === "range"
        ? `<div class="wish-time-row">${time("rangeFrom")}<span>–</span>${time("rangeTo")}<button type="button" class="wish-apply" data-apply="range">Применить</button></div>`
        : "";
      box.innerHTML = `
        <div class="wish-hint">Нажмите на дни (можно несколько), затем выберите, как удобно.</div>
        <div class="wish-grid">${grid}</div>
        <div class="wish-sel-row">
          <span>Выбрано: <b>${n}</b></span>
          <span><a data-sel="all">все дни</a>${n ? ` · <a data-sel="none">сбросить выбор</a>` : ""}</span>
        </div>
        <div class="wish-types ${n ? "" : "off"}">
          <button type="button" data-apply="full">${icons.full} Весь день</button>
          <button type="button" class="${wd.mode === "from" ? "on" : ""}" data-mode="from">${icons.from} С часа</button>
          <button type="button" class="${wd.mode === "range" ? "on" : ""}" data-mode="range">${icons.range} Другие часы</button>
          <button type="button" data-apply="off">${icons.off} Нужен выходной</button>
          <button type="button" class="clear" data-apply="clear">${icons.clear} Убрать отметку</button>
        </div>
        ${timeRow}
        <label>Комментарий / пожелание</label>
        <textarea rows="3" maxlength="1000" placeholder="Например: не больше двух смен подряд" data-field="comment">${esc(wd.comment)}</textarea>`;
      rendered?.();
    }

    function apply(type) {
      if (!wd.selected.size) return toast("Сначала выберите дни");
      let entry = { t: type };
      if (type === "from") {
        if (!wd.fromTime) return toast("Укажите час");
        entry.from = wd.fromTime;
      } else if (type === "range") {
        if (!wd.rangeFrom || !wd.rangeTo || wd.rangeFrom >= wd.rangeTo) return toast("Начало должно быть раньше конца");
        entry.from = wd.rangeFrom;
        entry.to = wd.rangeTo;
      }
      for (const d of wd.selected) {
        if (type === "clear") delete wd.days[d];
        else wd.days[d] = { ...entry };
      }
      wd.selected.clear();
      wd.mode = null;
      render();
    }

    box.addEventListener("click", (ev) => {
      const el = ev.target.closest("[data-day],[data-apply],[data-mode],[data-sel]");
      if (!el) return;
      const { day, apply: type, mode, sel } = el.dataset;
      if (type) return apply(type);
      if (mode) {
        if (!wd.selected.size) return toast("Сначала выберите дни");
        wd.mode = wd.mode === mode ? null : mode;
      } else if (day) {
        const d = Number(day);
        if (!wd.selected.delete(d)) wd.selected.add(d);
      } else if (sel === "all") {
        for (let d = 1; d <= total; d++) wd.selected.add(d);
      } else wd.selected.clear();
      render();
    });
    // без перерисовки, чтобы не сбивать ввод
    box.addEventListener("input", (ev) => { const f = ev.target.dataset.field; if (f) wd[f] = ev.target.value; });

    render();
    return { value: () => ({ days: JSON.parse(JSON.stringify(wd.days)), comment: wd.comment.trim() }) };
  }

  return { summary, mount };
})();
