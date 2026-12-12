// ============================================================
// SHIFT CLOCK — в какой фазе смена прямо сейчас (для карточки «Ближайшая смена»).
// Чистая логика без DOM и Supabase, проверяется в Node (scripts/test-shift-clock.js). Время смен — московское.
// ============================================================
const ShiftClock = (() => {
  const DAY = 24 * 3600 * 1000;

  const msk = (date, time) => Date.parse(`${date}T${String(time).slice(0, 5)}:00+03:00`);

  // Сегодняшняя дата по Москве, «ГГГГ-ММ-ДД»
  const today = (now = Date.now()) => new Date(now + 3 * 3600 * 1000).toISOString().slice(0, 10);

  // Начало и конец смены. У короткой смены «на N часов» точного времени нет — считаем, что она «весь свой день».
  function bounds(s) {
    return s.duration_minutes || s.no_time
      ? { start: msk(s.shift_date, "00:00"), end: msk(s.shift_date, "23:59") }
      : { start: msk(s.shift_date, s.start_time), end: msk(s.shift_date, s.end_time) };
  }

  const isOver = (s, now = Date.now()) => bounds(s).end <= now;

  // phase: "far" (больше суток до начала), "soon", "going", "over", "short" (без точного времени).
  // left — миллисекунды до начала или до конца; progress — заполнение кольца 0..1.
  function state(s, now = Date.now()) {
    const { start, end } = bounds(s);
    if (end <= now) return { phase: "over", left: 0, progress: 1 };
    if (s.duration_minutes || s.no_time) return { phase: "short", left: 0, progress: 0 };
    if (now >= start) return { phase: "going", left: end - now, progress: (now - start) / (end - start) };
    const left = start - now;
    return left >= DAY ? { phase: "far", left, progress: 0 } : { phase: "soon", left, progress: 1 - left / DAY };
  }

  // Сколько календарных дней от сегодня (по Москве) до даты
  const daysUntil = (date, now = Date.now()) => Math.round((msk(date, "00:00") - msk(today(now), "00:00")) / DAY);

  // «13 ч 13 м», «45 м»; округляем вверх, чтобы не показывать «0 м», пока время ещё не вышло
  function fmtLeft(ms) {
    const min = Math.ceil(ms / 60000), h = Math.floor(min / 60), m = min % 60;
    return h ? `${h} ч ${m} м` : `${m} м`;
  }

  return { today, bounds, isOver, state, daysUntil, fmtLeft };
})();

if (typeof module !== "undefined") module.exports = ShiftClock;
