// ============================================================
// AutoPlan — составление черновика графика на месяц.
// Чистая логика без DOM и Supabase (тест: scripts/test-auto-plan.js).
//
// Жёсткие запреты: не участвует, пункт не выбран (или чужая сеть WB / Ozon), отпуск,
// «нужен выходной», занятость, лимит смен, одна смена в день.
// Остальное (пожелания, удобный пункт, привычный пункт, приоритет,
// равномерность) — очки при выборе.
// ============================================================
const AutoPlan = (() => {
  const pad2 = (n) => String(n).padStart(2, "0");
  const hhmm = (t) => String(t || "").slice(0, 5);
  const isoDate = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;
  const weekday = (date) => ((new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7) + 1; // 1 = пн … 7 = вс
  const open = (p) => hhmm(p.default_start_time || "09:00");
  const close = (p) => hhmm(p.default_end_time || "21:00");
  const isFull = (s, p) => !s.duration_minutes && !s.no_time && hhmm(s.start_time) <= open(p) && hhmm(s.end_time) >= close(p);
  const most = (list) => {
    const n = new Map();
    list.forEach((x) => n.set(x, (n.get(x) || 0) + 1));
    return [...n].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0]?.[0];
  };

  // что видно по прошлым месяцам: кто где работал и сколько, где по каким дням нужен помощник
  function learn(history, pvz) {
    const byPvz = new Map(pvz.map((p) => [p.id, p]));
    const people = new Map(), dates = new Map(), months = new Set();
    for (const s of history) {
      const p = byPvz.get(s.pvz_id);
      if (!p) continue;
      months.add(s.shift_date.slice(0, 7));
      const key = `${p.id}|${weekday(s.shift_date)}`;
      if (!dates.has(key)) dates.set(key, new Map());
      const day = dates.get(key);
      if (!day.has(s.shift_date)) day.set(s.shift_date, null);
      const start = hhmm(s.start_time);
      if (!s.duration_minutes && !s.no_time && start > open(p)) day.set(s.shift_date, start);
      if (!s.employee_id) continue;
      if (!people.has(s.employee_id)) people.set(s.employee_id, { full: 0, part: 0, total: 0, pvz: new Map(), net: new Map() });
      const h = people.get(s.employee_id);
      h[isFull(s, p) ? "full" : "part"]++;
      h.total++;
      h.pvz.set(p.id, (h.pvz.get(p.id) || 0) + 1);
      if (p.marketplace) h.net.set(p.marketplace, (h.net.get(p.marketplace) || 0) + 1);
    }
    const n = Math.max(months.size, 1);
    people.forEach((h) => { h.fullAvg = Math.ceil(h.full / n); h.partAvg = Math.ceil(h.part / n); });
    const helpers = new Map();
    dates.forEach((day, key) => {
      const starts = [...day.values()].filter(Boolean);
      if (starts.length * 2 >= day.size) helpers.set(key, most(starts));
    });
    // сколько смен с людьми было на пункте: мало — пункт новый, «привычных» сотрудников там ещё нет
    const staffed = new Map();
    people.forEach((h) => h.pvz.forEach((v, id) => staffed.set(id, (staffed.get(id) || 0) + v)));
    return { people, helpers, staffed };
  }

  // В каких сетях человек работает по прошлым месяцам. Разовая подмена в чужой сети
  // гибридом не делает: нужна хотя бы десятая часть смен
  const HYBRID_SHARE = 0.1;
  function pastNets(h) {
    const all = [...(h?.net || [])];
    const total = all.reduce((n, [, v]) => n + v, 0);
    return all.filter(([, v]) => v >= total * HYBRID_SHARE).map(([net]) => net).sort().reverse(); // wb, ozon
  }
  // places: {pvz_id: "yes"|"good"|"no"}. Пусто — пункты не выбирали, смотрим на прошлые смены.
  // Выбирали — только отмеченные: выбор админа сильнее истории, новый пункт сам не добавляется
  const picked = (places) => Object.keys(places || {}).length > 0;
  const allowed = (places, id) => places?.[id] === "yes" || places?.[id] === "good";

  const NEW_POINT = 30; // меньше месяца смен в истории

  // настройки человека; чего не заполнено — берём из прошлых месяцев
  function profile(person, hist, pvz) {
    const c = person.cfg;
    const h = hist.people.get(person.id) || null;
    const nets = pastNets(h), chosen = picked(c?.places);
    return {
      id: person.id, name: person.name, h, filled: !!c,
      chosen,
      closed: new Set(pvz.filter((p) => (chosen ? !allowed(c.places, p.id) : nets.length && p.marketplace && !nets.includes(p.marketplace))).map((p) => p.id)),
      enabled: c ? c.enabled !== false : !!h,
      priority: c?.priority || 2,
      fresh: new Set(pvz.filter((p) => (hist.staffed.get(p.id) || 0) < NEW_POINT).map((p) => p.id)),
      places: c?.places || {},
      busy: c?.busy || {},
      vacations: c?.vacations || [],
      // норма не задана — как в прошлые месяцы; без истории настроенному не ограничиваем
      max: { full: c?.full_count ?? (h ? h.fullAvg : c ? 31 : 0), part: c?.part_count ?? (h ? h.partAvg : c ? 31 : 0) },
      exact: { full: !!(c?.full_exact && c.full_count != null), part: !!(c?.part_exact && c.part_count != null) },
    };
  }

  // почему человека нельзя поставить на это время (null — можно). Лимиты и занятый день — отдельно.
  function blocked(who, date, pvzId, start, end, wish) {
    if (!who.enabled) return "не участвует";
    if (who.closed.has(pvzId)) return who.chosen ? "пункт не выбран" : "не работает в этой сети";
    // без настроек ставим только туда, где человек уже работал (кроме новых пунктов: там ещё никто не работал)
    if (!who.filled && !who.h?.pvz.has(pvzId) && !who.fresh.has(pvzId)) return "не работал на этом пункте";
    if (who.vacations.some((v) => date >= v.from && date <= v.to)) return "отпуск";
    const b = who.busy[weekday(date)];
    if (b?.t === "no") return "занят в этот день недели";
    if (b?.t === "range" && (start < b.from || end > b.to)) return `свободен только ${b.from}–${b.to}`;
    const days = wish || {};
    const w = days[Number(date.slice(8, 10))];
    if (w?.t === "off") return "просил выходной";
    if (w?.t === "from" && start < w.from) return `может только с ${w.from}`;
    if (w?.t === "range" && (start < w.from || end > w.to)) return `может только ${w.from}–${w.to}`;
    // отметил только «когда могу» — значит в остальные дни не может
    const list = Object.values(days);
    if (!w && list.length && !list.some((x) => x.t === "off")) return "не отметил этот день";
    return null;
  }

  // с какого времени человек свободен в этот день (для неполной смены вместо полной)
  function freeFrom(who, date, wish) {
    const w = wish?.[Number(date.slice(8, 10))];
    const b = who.busy[weekday(date)];
    return [w?.from, b?.t === "range" ? b.from : null].filter(Boolean).sort().pop() || null;
  }

  // Зарплату выдают наличкой 15-го и в последний день месяца: тем, кому выходит больше всех,
  // по возможности ставим смену в эти дни, чтобы не возить крупные суммы отдельно
  const TOP = 10;
  const paydays = (year, month) => [isoDate(year, month, 15), isoDate(year, month, new Date(year, month + 1, 0).getDate())];

  // [{id, sum}] — кому по этим сменам выходит больше всех. money(shift) считает сумму смены
  function topPaid(shifts, money) {
    const sum = new Map();
    for (const s of shifts) if (s.employee_id) sum.set(s.employee_id, (sum.get(s.employee_id) || 0) + money(s));
    return [...sum].map(([id, v]) => ({ id, sum: v })).sort((a, b) => b.sum - a.sum || a.id.localeCompare(b.id)).slice(0, TOP);
  }

  // Меняемся сменами: получатель крупной суммы берёт чужую смену в день зарплаты и отдаёт свою такую же.
  // Число смен у обоих не меняется, запреты не нарушаются; не выходит — оставляем как есть
  function favorPayday(out, { year, month, pvz, people, wishes, money }) {
    const byPvz = new Map(pvz.map((p) => [p.id, p]));
    const who = new Map(people.map((w) => [w.id, w]));
    const kind = (s) => (isFull({ start_time: s.start, end_time: s.end }, byPvz.get(s.pvz_id)) ? "full" : "part");
    const top = topPaid(out, money).map((t) => t.id);
    const days = paydays(year, month);
    const busy = (id, date) => out.some((s) => s.employee_id === id && s.date === date);
    const can = (id, s) => !blocked(who.get(id), s.date, s.pvz_id, s.start, s.end, wishes.get(id));
    const wanted = (id, s) => !!wishes.get(id)?.[Number(s.date.slice(8, 10))];
    for (const day of days) {
      // по убыванию суммы: у тех, кому выходит меньше, смену в этот день забрать можно
      for (const [i, id] of top.entries()) {
        if (busy(id, day)) continue;
        const higher = top.slice(0, i);
        let found = null, cost = Infinity;
        for (const s of out) {
          if (s.date !== day || !s.employee_id || higher.includes(s.employee_id) || !can(id, s)) continue;
          const other = s.employee_id;
          for (const t of out) {
            if (t.employee_id !== id || days.includes(t.date) || kind(t) !== kind(s) || busy(other, t.date) || !can(other, t)) continue;
            // чем меньше задетых пожеланий и смены пункта, тем лучше
            const c = (wanted(id, t) ? 2 : 0) + (wanted(other, s) ? 2 : 0) + (t.pvz_id !== s.pvz_id ? 1 : 0);
            if (c < cost) { cost = c; found = [s, t, other]; }
          }
        }
        if (found) { const [s, t, other] = found; s.employee_id = id; t.employee_id = other; }
      }
    }
  }

  function build({ year, month, pvz, places, staff, wishes, history, money = () => 1 }) {
    const hist = learn(history, pvz);
    const people = staff.map((s) => profile(s, hist, pvz)).sort((a, b) => a.name.localeCompare(b.name, "ru"));
    const count = new Map(people.map((p) => [p.id, { full: 0, part: 0, days: new Set() }]));
    const out = [];
    const slots = [];
    const last = new Date(year, month + 1, 0).getDate();

    for (let d = 1; d <= last; d++) {
      const date = isoDate(year, month, d);
      const wd = weekday(date);
      for (const p of pvz) {
        const set = places.get(p.id);
        if (set?.closed_dates?.includes(date)) continue;
        const need = set ? (wd > 5 ? set.weekend_people : set.weekday_people) : 1;
        for (let i = 0; i < need; i++) slots.push({ p, date, d, kind: "full", start: open(p), end: close(p) });
        const help = hist.helpers.get(`${p.id}|${wd}`);
        if (need && help) slots.push({ p, date, d, kind: "part", start: help, end: close(p) });
      }
    }

    const fits = (who, slot, kind, start, end) => {
      const c = count.get(who.id);
      return !c.days.has(slot.d) && c[kind] < who.max[kind] && !blocked(who, slot.date, slot.p.id, start, end, wishes.get(who.id));
    };
    const score = (who, slot, kind) => {
      const c = count.get(who.id);
      let v = 0;
      if (wishes.get(who.id)?.[slot.d]) v += 30;
      const good = who.places[slot.p.id] === "good";
      if (good) v += 15;
      const share = who.h ? (who.h.pvz.get(slot.p.id) || 0) / who.h.total : 0;
      v += share ? 30 * share : good ? 0 : -15;
      v += (2 - who.priority) * 12;
      const usual = who.max[kind] < 31 ? who.max[kind] : who.h?.[kind + "Avg"] || 15;
      v -= 30 * (c[kind] / Math.max(usual, 1));
      if (who.exact[kind]) v += 25;
      let row = 0;
      for (let k = slot.d - 1; c.days.has(k); k--) row++;
      for (let k = slot.d + 1; c.days.has(k); k++) row++;
      if (row > 1) v -= 10 * (row - 1);
      return v;
    };
    const best = (list, slot, kind) => list.reduce((a, b) => (!a || score(b, slot, kind) > score(a, slot, kind) ? b : a), null);
    const put = (slot, who, kind, start, end) => {
      if (who) { const c = count.get(who.id); c[kind]++; c.days.add(slot.d); }
      out.push({ pvz_id: slot.p.id, date: slot.date, employee_id: who?.id || null, start, end });
    };

    // полная смена никому целиком не подходит — пробуем закрыть день двумя неполными
    const split = (slot) => {
      const late = people.filter((w) => {
        const from = freeFrom(w, slot.date, wishes.get(w.id));
        return from && from > slot.start && from < slot.end && fits(w, slot, "part", from, slot.end);
      });
      const second = best(late, slot, "part");
      if (!second) return put(slot, null, "full", slot.start, slot.end);
      const from = freeFrom(second, slot.date, wishes.get(second.id));
      put(slot, second, "part", from, slot.end);
      put(slot, best(people.filter((w) => fits(w, slot, "part", slot.start, from)), slot, "part"), "part", slot.start, from);
    };

    // сначала полные смены, затем помощники; в каждой группе первой — та, на которую меньше всего кандидатов
    for (const kind of ["full", "part"]) {
      let left = slots.filter((s) => s.kind === kind);
      while (left.length) {
        let pick = null, list = null;
        for (const s of left) {
          const c = people.filter((w) => fits(w, s, kind, s.start, s.end));
          if (!list || c.length < list.length) { pick = s; list = c; }
          if (!c.length) break;
        }
        left = left.filter((s) => s !== pick);
        if (list.length) put(pick, best(list, pick, kind), kind, pick.start, pick.end);
        else if (kind === "full") split(pick);
        else put(pick, null, kind, pick.start, pick.end);
      }
    }
    favorPayday(out, { year, month, pvz, people, wishes, money });
    out.sort((a, b) => a.date.localeCompare(b.date) || a.pvz_id.localeCompare(b.pvz_id) || a.start.localeCompare(b.start));
    return out;
  }

  // проверка готового (в том числе поправленного руками) черновика
  function check({ shifts, pvz, staff, wishes, history }) {
    const hist = learn(history, pvz);
    const byPvz = new Map(pvz.map((p) => [p.id, p]));
    const people = new Map(staff.map((s) => [s.id, profile(s, hist, pvz)]));
    const stats = new Map([...people].map(([id]) => [id, { full: 0, part: 0, days: new Map() }]));
    const bad = new Map(); // индекс смены -> причина
    let free = 0;
    shifts.forEach((s, i) => {
      if (!s.employee_id) { free++; return; }
      const who = people.get(s.employee_id), p = byPvz.get(s.pvz_id);
      if (!who || !p) { bad.set(i, "нет такого сотрудника или пункта"); return; }
      const st = stats.get(who.id);
      const kind = isFull({ start_time: s.start, end_time: s.end }, p) ? "full" : "part";
      st[kind]++;
      const twice = st.days.has(s.date);
      st.days.set(s.date, true);
      const why = twice ? "две смены в один день"
        : blocked(who, s.date, p.id, s.start, s.end, wishes.get(who.id))
        || (st[kind] > who.max[kind] ? `больше нормы ${kind === "full" ? "полных" : "неполных"} смен (${who.max[kind]})` : null);
      if (why) bad.set(i, why);
    });
    const rows = [...people.values()].filter((w) => w.enabled || stats.get(w.id).days.size).map((w) => {
      const st = stats.get(w.id);
      const short = ["full", "part"].filter((k) => w.exact[k] && st[k] < w.max[k]);
      return { id: w.id, name: w.name, filled: w.filled, full: st.full, part: st.part, max: w.max, exact: w.exact, short: short.length > 0, was: w.h ? { full: w.h.fullAvg, part: w.h.partAvg } : null };
    }).sort((a, b) => a.name.localeCompare(b.name, "ru"));
    return { bad, free, rows };
  }

  return { build, check, learn, pastNets, picked, allowed, blocked, topPaid, paydays, isoDate, weekday };
})();

if (typeof module !== "undefined") module.exports = AutoPlan;
