// «Когда выдать зарплату»: наличные удобнее отдать в последнюю смену перед днём зарплаты.
// Чистая логика (без DOM и Supabase), общая для мини-приложения и админки; тест: scripts/test-payout.js.
// Дни зарплаты — 15-е и последний день месяца; та же пара правил есть в send-reminders (сверяет тест).
const Payout = (() => {
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (year, month, day) => `${year}-${pad(month + 1)}-${pad(day)}`; // month: 0–11
  const dm = (date) => `${date.slice(8, 10)}.${date.slice(5, 7)}`;
  const isWorked = (s) => s.status !== "tentative" && !s.no_time;

  const payDay = (year, month, half) => ymd(year, month, half === "first" ? 15 : new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  // какую половину показывать по умолчанию: в открытом текущем месяце — идущую, иначе вторую
  const defaultHalf = (year, month, today) => (today.startsWith(ymd(year, month, 1).slice(0, 8)) && Number(today.slice(8, 10)) <= 15 ? "first" : "second");

  // shifts — смены одного сотрудника; date — когда отдавать: последняя смена периода, а без смен — день зарплаты
  function info(shifts, year, month, half) {
    const start = ymd(year, month, half === "first" ? 1 : 16), payday = payDay(year, month, half);
    const inside = shifts.filter((s) => s.shift_date >= start && s.shift_date <= payday);
    const last = inside.filter(isWorked).map((s) => s.shift_date).sort().pop() || null;
    // смена «?» позже последней: человек, возможно, ещё выйдет
    const maybe = inside.filter((s) => s.status === "tentative" && (!last || s.shift_date > last)).map((s) => s.shift_date).sort().pop() || null;
    return { payday, date: last || payday, maybe };
  }

  // сколько ещё отдать: расхождения меньше рубля (округление) не считаем; минус — переплата
  function rest(total, paid) {
    const d = Math.round((total - paid) * 100) / 100;
    return Math.abs(d) < 1 ? 0 : d;
  }
  // id сотрудника → сколько уже выдано за этот день зарплаты (rows — salary_payouts)
  function paidMap(rows, payday) {
    const map = new Map();
    for (const p of rows || []) if (p.payday === payday) map.set(p.employee_id, (map.get(p.employee_id) || 0) + Number(p.amount));
    return map;
  }

  // строки { info, amount (ещё отдать), paid } → группы по дате выдачи, ранние сверху; total — сколько взять
  // наличными. Пока день зарплаты не прошёл, все, у кого смены уже кончились, в «Уже отработали».
  // Кому всё выдано — в группе «Выдано» в конце (там total — сколько отдали).
  function groups(rows, today) {
    const map = new Map();
    for (const r of rows) {
      const { date, payday } = r.info;
      const done = r.paid > 0 && r.amount === 0;
      let key = date, label = dm(date), tone = "";
      if (done) { key = "~"; label = "Выдано"; tone = "done"; }
      else if (date === payday) label = `${dm(date)} · зарплата`;
      else if (date === today) { label = "Сегодня"; tone = "now"; }
      else if (date < today && today <= payday) { key = ""; label = "Уже отработали"; tone = "now"; }
      if (!map.has(key)) map.set(key, { key, label, tone, total: 0, rows: [] });
      const g = map.get(key);
      g.total += done ? r.paid : Math.max(0, r.amount);
      g.rows.push(r);
    }
    // не localeCompare: «~» должен быть после цифр
    return [...map.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  const maybeMark = (i) => (i.maybe ? `? ${dm(i.maybe)}` : "");

  return { payDay, defaultHalf, info, rest, paidMap, groups, maybeMark };
})();

if (typeof module !== "undefined") module.exports = Payout;
