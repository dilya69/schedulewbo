// Переключатель месяца «барабаном»: свайп листает ровно на один месяц с плавной доводкой,
// по бокам видны соседние. Модуль знает только про жест и анимацию: что писать и что делать
// с выбранным месяцем, решает приложение.
//   label(offset, full) — подпись месяца со сдвигом от выбранного (full — с годом, для центра)
//   onStep(±1)          — месяц перелистнули
//   onTapCenter()       — тап по центральному месяцу
//   onMove(p)           — положение барабана от -1 до 1, чтобы контент ехал следом
function createMonthWheel(nav, { label, onStep, onTapCenter, onMove }) {
  const el = nav.querySelector(".mw");
  const DURATION = 420, IDLE = 1300, SIDE = 0.4;
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const items = [-2, -1, 0, 1, 2].map((offset) => {
    const node = document.createElement("div");
    node.className = "month-label mw-item";
    el.appendChild(node);
    return { offset, node };
  });
  let pos = 0, frame = 0, pending = 0, drag = null, idle = 0;

  // расстояние между месяцами считаем от раскрытой ширины, чтобы раскрытие не сдвигало подписи
  const step = () => Math.max(el.clientWidth, Math.min(360, window.innerWidth - 44)) * SIDE;

  function draw() {
    const s = step();
    for (const { offset, node } of items) {
      const x = offset + pos, near = Math.min(Math.abs(x), 1), far = Math.max(0, Math.abs(x) - 1);
      const center = Math.abs(x) < 0.5;
      const html = label(offset, center);
      if (node.innerHTML !== html) node.innerHTML = html;
      node.classList.toggle("center", center);
      node.style.transform = `translate(-50%, -50%) translateX(${x * s}px) scale(${1 - 0.38 * near})`;
      node.style.opacity = Math.max(0, 1 - 0.5 * near - far);
    }
    onMove?.(pos);
  }

  function open() {
    clearTimeout(idle);
    nav.classList.add("open");
  }
  function closeLater() {
    clearTimeout(idle);
    idle = setTimeout(() => nav.classList.remove("open"), IDLE);
  }

  // доводка закончена (или её прервали новым касанием): фиксируем месяц
  function commit() {
    cancelAnimationFrame(frame);
    frame = 0;
    const delta = pending;
    pending = 0;
    pos = 0;
    draw();
    if (delta) onStep(delta);
  }

  // target: 1 — прошлый месяц (барабан уехал вправо), -1 — следующий, 0 — вернуться на место
  function slide(target) {
    const from = pos, start = performance.now();
    pending = -target;
    const tick = (now) => {
      const k = calm ? 1 : Math.max(0, Math.min(1, (now - start) / DURATION));
      pos = from + (target - from) * (1 - Math.pow(1 - k, 3));
      if (k < 1) { draw(); frame = requestAnimationFrame(tick); return; }
      commit();
      closeLater();
    };
    frame = requestAnimationFrame(tick);
  }

  el.addEventListener("pointerdown", (e) => {
    if (frame) commit();
    // свёрнутую капсулу первое касание только раскрывает; раскрытая и праздничная реагируют на тап сразу
    const ready = nav.classList.contains("open") || getComputedStyle(items[1].node).visibility === "visible";
    drag = { x: e.clientX, y: e.clientY, last: e.clientX, time: performance.now(), speed: 0, ready };
    el.setPointerCapture(e.pointerId);
    open();
  });
  el.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const now = performance.now();
    drag.speed = (e.clientX - drag.last) / Math.max(1, now - drag.time);
    drag.last = e.clientX;
    drag.time = now;
    pos = Math.max(-1, Math.min(1, (e.clientX - drag.x) / step()));
    draw();
  });
  el.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const { x, y, ready } = drag;
    const speed = performance.now() - drag.time < 80 ? drag.speed : 0;
    drag = null;
    const dx = e.clientX - x;
    if (Math.abs(dx) < 6 && Math.abs(e.clientY - y) < 10) {
      const box = el.getBoundingClientRect();
      const fromCenter = e.clientX - (box.left + box.width / 2);
      if (ready && Math.abs(fromCenter) > step() * 0.6) return slide(fromCenter < 0 ? 1 : -1);
      if (ready) onTapCenter();
      return slide(0);
    }
    const flick = Math.abs(speed) > 0.4 && Math.abs(dx) > 20 && Math.sign(speed) === Math.sign(dx);
    slide(Math.abs(pos) > 0.35 || flick ? Math.sign(dx) : 0);
  });
  el.addEventListener("pointercancel", () => { drag = null; slide(0); closeLater(); });
  el.addEventListener("keydown", (e) => {
    const target = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0;
    if (target) { e.preventDefault(); if (frame) commit(); open(); slide(target); }
    else if (e.key === "Enter") onTapCenter();
  });
  window.addEventListener("resize", draw);

  return { render: draw };
}
