/* Тема «Волшебный вечер»: живой фон (ель, банты, огоньки) и сцена в шапке (крыши, луна, снег).
   Рисуется на canvas, работает только при body.theme-xmas-eve. */
(function () {
  const TAU = Math.PI * 2;
  const still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0, last = 0, bg, sky, bgBase, skyBase, lights, flakes, skyFlakes, windows, stars, trees;

  function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

  function make(w, h) {
    const c = document.createElement("canvas"), d = Math.min(window.devicePixelRatio || 1, 2);
    c.width = w * d; c.height = h * d; c.w = w; c.h = h;
    c.getContext("2d").scale(d, d);
    return c;
  }

  function glow(g, x, y, r, rgb, a) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }

  function bow(g, x, y, s, rot) {
    g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s);
    g.shadowColor = "rgba(0,0,0,.55)"; g.shadowBlur = 8; g.shadowOffsetY = 4;
    const velvet = g.createLinearGradient(0, -18, 0, 36);
    velvet.addColorStop(0, "#a81a37"); velvet.addColorStop(.5, "#7c0f27"); velvet.addColorStop(1, "#4c0718");
    g.fillStyle = velvet;
    for (const k of [-1, 1]) {
      g.beginPath(); g.moveTo(k * 3, 2); g.lineTo(k * 17, 34); g.lineTo(k * 11, 30); g.lineTo(k * 6, 36); g.lineTo(0, 5); g.fill();
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(k * 10, -18, k * 36, -20, k * 32, -2);
      g.bezierCurveTo(k * 33, 14, k * 12, 12, 0, 3); g.fill();
    }
    g.shadowColor = "transparent";
    g.strokeStyle = "rgba(255,150,165,.28)"; g.lineWidth = 1.6;
    for (const k of [-1, 1]) { g.beginPath(); g.moveTo(k * 5, -3); g.quadraticCurveTo(k * 18, -13, k * 28, -7); g.stroke(); }
    g.fillStyle = "#93142f"; g.beginPath(); g.ellipse(0, 1, 6, 7, 0, 0, TAU); g.fill();
    g.restore();
  }

  function bauble(g, x, y, r, c1, c2) {
    const gr = g.createRadialGradient(x - r * .35, y - r * .4, r * .1, x, y, r);
    gr.addColorStop(0, c1); gr.addColorStop(1, c2);
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.fillStyle = "#c9a45c"; g.fillRect(x - 2, y - r - 2.5, 4, 3.5);
  }

  function buildBg(w, h) {
    const r = rng(7);
    bgBase = make(w, h);
    const g = bgBase.getContext("2d");
    g.fillStyle = "#0b1a12"; g.fillRect(0, 0, w, h);
    const greens = ["#10291a", "#163522", "#1d422a", "#27512f", "#12301f"];
    for (let i = 0, n = w * h / 520; i < n; i++) {
      const x = r() * w, y = r() * h, dir = Math.PI / 2 + (r() - .5) * 1.9, len = 24 + r() * 28;
      const ex = x + Math.cos(dir) * len, ey = y + Math.sin(dir) * len;
      g.strokeStyle = greens[(r() * greens.length) | 0]; g.lineWidth = 1.1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey);
      for (let t = .05; t < 1; t += .09) {
        const px = x + (ex - x) * t, py = y + (ey - y) * t;
        for (const k of [-1, 1]) { g.moveTo(px, py); g.lineTo(px + Math.cos(dir + k * .8) * 11, py + Math.sin(dir + k * .8) * 11); }
      }
      g.stroke();
    }
    for (let y = 40, row = 0; y < h; y += 150, row++) {
      const left = row % 2 === 0;
      bow(g, left ? 18 : w - 18, y, 1.05, left ? -.25 : .25);
      bow(g, w * (.3 + r() * .4), y + 75, .65, (r() - .5) * .6);
      bauble(g, left ? w - 14 : 14, y + 30, 11, "#ff8a8f", "#6d0b1c");
      bauble(g, w * (.2 + r() * .6), y + 20, 7, "#fff0b8", "#8a6420");
    }
    g.fillStyle = "rgba(5,14,9,.6)"; g.fillRect(0, 0, w, h);
    lights = Array.from({ length: Math.round(w * h / 4200) }, () => ({
      x: r() * w, y: r() * h, p: r() * TAU, s: .6 + r() * 1.6, z: .7 + r() * .9
    }));
    flakes = Array.from({ length: 46 }, () => ({ x: r() * w, y: r() * h, z: .6 + r() * 1.6, v: 9 + r() * 20, p: r() * TAU }));
  }

  function house(g, x, base, w, h, roof, r) {
    const top = base - h;
    g.fillStyle = "#1a2440"; g.fillRect(x, top, w, h);
    g.beginPath(); g.moveTo(x - 5, top); g.lineTo(x + w / 2, top - roof); g.lineTo(x + w + 5, top); g.fill();
    g.strokeStyle = "#e9f1ff"; g.lineWidth = 4.5; g.lineJoin = g.lineCap = "round";
    g.beginPath(); g.moveTo(x - 5, top); g.lineTo(x + w / 2, top - roof); g.lineTo(x + w + 5, top); g.stroke();
    for (let i = 0, n = Math.max(1, (w / 18) | 0); i < n; i++)
      windows.push({ x: x + (w / n) * (i + .5) - 3.5, y: top + 6, p: r() * TAU });
  }

  function fir(g, x, base, s, r) {
    g.fillStyle = "#4a2f1d"; g.fillRect(x - 2, base - 4, 4, 5);
    for (let i = 0; i < 3; i++) {
      const y = base - 3 - i * s * .24, half = s * (.38 - i * .08);
      g.fillStyle = ["#14533a", "#1a6445", "#217551"][i];
      g.beginPath(); g.moveTo(x - half, y); g.lineTo(x, y - s * .46); g.lineTo(x + half, y); g.fill();
      for (const k of [-.55, .1, .6]) trees.push({ x: x + half * k, y: y - 3 - r() * 4, p: r() * TAU, c: ["255,90,100", "255,215,80", "110,190,255"][(r() * 3) | 0] });
    }
    g.fillStyle = "#ffd24a"; g.beginPath(); g.arc(x, base - 3 - s * .96, 2.2, 0, TAU); g.fill();
  }

  // упряжка Деда Мороза: олени, сани и золотой след
  function sleigh(g, x, y, t) {
    for (let i = 0; i < 22; i++) {
      const k = i / 22;
      g.fillStyle = `rgba(255,222,130,${(1 - k) * .8})`;
      g.fillRect(x - 8 - i * 4, y + 5 + Math.sin(i * 1.7 + t * 8) * 3, 2, 2);
    }
    g.save(); g.translate(x, y); g.fillStyle = g.strokeStyle = "#ffe3a3"; g.lineCap = g.lineJoin = "round";
    g.lineWidth = 1.6; g.beginPath(); g.moveTo(-3, 9); g.lineTo(13, 9); g.quadraticCurveTo(19, 9, 17, 4); g.stroke();
    g.beginPath(); g.moveTo(-2, -1); g.quadraticCurveTo(0, 8, 8, 7); g.lineTo(14, 3); g.lineTo(2, 3); g.fill();
    g.beginPath(); g.arc(7, -1, 3.2, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(5, -3); g.lineTo(4, -9); g.lineTo(10, -3); g.fill();
    g.lineWidth = .7; g.beginPath(); g.moveTo(11, 1); g.lineTo(58, 0); g.stroke();
    for (const [dx, ph] of [[28, 0], [48, 2]]) {
      const leg = Math.sin(t * 7 + ph) * 3, dy = Math.sin(t * 7 + ph) * 1.2;
      g.save(); g.translate(dx, dy);
      g.beginPath(); g.ellipse(0, 1, 7, 3.2, 0, 0, TAU); g.fill();
      g.lineWidth = 1.3; g.beginPath();
      g.moveTo(-5, 2); g.lineTo(-8 - leg, 9); g.moveTo(-3, 3); g.lineTo(-3 + leg, 9);
      g.moveTo(4, 2); g.lineTo(7 + leg, 8); g.moveTo(6, 1); g.lineTo(11 - leg, 6); g.stroke();
      g.lineWidth = 2.6; g.beginPath(); g.moveTo(5, 0); g.lineTo(9, -6); g.stroke();
      g.beginPath(); g.ellipse(11, -6.5, 3, 2, .3, 0, TAU); g.fill();
      g.lineWidth = .9; g.beginPath(); g.moveTo(9, -8); g.lineTo(7, -14); g.moveTo(8, -11); g.lineTo(5, -12); g.moveTo(10, -8); g.lineTo(12, -13); g.stroke();
      g.restore();
    }
    glow(g, 62, -6, 5, "255,60,60", 1);
    g.restore();
  }

  function buildSky(w, h) {
    const r = rng(23);
    skyBase = make(w, h);
    const g = skyBase.getContext("2d");
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "#081230"); gr.addColorStop(.65, "#1d3766"); gr.addColorStop(1, "#7a5a6e");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    glow(g, w * .62, h * .3, 36, "255,236,180", .45);
    g.fillStyle = "#fff3cf"; g.beginPath(); g.arc(w * .62, h * .3, 12, 0, TAU); g.fill();
    windows = [];
    let x = -8, chimneys = [];
    while (x < w) {
      const hw = 34 + r() * 28, hh = 20 + r() * 18, roof = 13 + r() * 13;
      g.fillStyle = "#111a31"; g.fillRect(x + hw * .72, h - hh - roof, 8, roof + 4);
      g.fillStyle = "#e9f1ff"; g.fillRect(x + hw * .72 - 1, h - hh - roof - 2, 10, 3);
      chimneys.push({ x: x + hw * .72 + 4, y: h - hh - roof - 4, p: r() * TAU });
      house(g, x, h, hw, hh, roof, r);
      x += hw + 9;
    }
    // сугробы и ёлки перед домами
    g.fillStyle = "#cfdcf5"; g.beginPath(); g.moveTo(0, h);
    for (let sx = 0; sx <= w + 40; sx += 40) g.quadraticCurveTo(sx - 20, h - 14 - r() * 6, sx, h - 5);
    g.lineTo(w, h); g.fill();
    trees = [];
    for (let tx = 22; tx < w; tx += 74 + r() * 30) fir(g, tx, h - 4, 26 + r() * 14, r);
    skyBase.chimneys = chimneys.filter((_, i) => i % 3 === 1);
    stars = Array.from({ length: 34 }, () => ({ x: r() * w, y: r() * h * .5, p: r() * TAU }));
    skyFlakes = Array.from({ length: 55 }, () => ({ x: r() * w, y: r() * h, z: .5 + r() * 1.3, v: 8 + r() * 16, p: r() * TAU }));
  }

  function snow(g, list, w, h, t, alpha) {
    g.fillStyle = `rgba(255,255,255,${alpha})`;
    for (const f of list) {
      const y = (f.y + t * f.v) % (h + 6) - 3, x = f.x + Math.sin(t * .9 + f.p) * 7;
      g.beginPath(); g.arc(x, y, f.z, 0, TAU); g.fill();
    }
  }

  function drawBg(t) {
    const g = bg.getContext("2d"), w = bg.w, h = bg.h;
    g.drawImage(bgBase, 0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    for (const l of lights) {
      const a = .3 + .7 * Math.pow((Math.sin(t * l.s + l.p) + 1) / 2, 2);
      glow(g, l.x, l.y, l.z * 6, "255,190,90", a * .3);
      g.fillStyle = `rgba(255,240,200,${a * .6})`; g.beginPath(); g.arc(l.x, l.y, l.z * 1.3, 0, TAU); g.fill();
    }
    g.globalCompositeOperation = "source-over";
    snow(g, flakes, w, h, t, .3);
  }

  function drawSky(t) {
    const g = sky.getContext("2d"), w = sky.w, h = sky.h;
    g.drawImage(skyBase, 0, 0, w, h);
    for (const s of stars) {
      g.fillStyle = `rgba(255,250,225,${.25 + .75 * Math.abs(Math.sin(t * .8 + s.p))})`;
      g.fillRect(s.x, s.y, 1.5, 1.5);
    }
    for (const wn of windows) {
      const a = .85 + .15 * Math.sin(t * 2.3 + wn.p);
      glow(g, wn.x + 3.5, wn.y + 4.5, 13, "255,176,70", .4 * a);
      g.fillStyle = `rgba(255,205,105,${a})`; g.fillRect(wn.x, wn.y, 7, 9);
      g.fillStyle = "#6b3f22"; g.fillRect(wn.x + 3, wn.y, 1, 9); g.fillRect(wn.x, wn.y + 4, 7, 1);
    }
    for (const c of skyBase.chimneys) {
      for (let i = 0; i < 6; i++) {
        const k = (t * .22 + i / 6 + c.p) % 1;
        glow(g, c.x + k * 18 + Math.sin(k * 7) * 3, c.y - k * 30, 3 + k * 7, "200,212,240", .38 * (1 - k));
      }
    }
    for (const l of trees) {
      const a = .35 + .65 * Math.abs(Math.sin(t * 2 + l.p));
      glow(g, l.x, l.y, 4.5, l.c, a);
    }
    sleigh(g, (w * .5 + t * 34) % (w + 180) - 100, h * .56 + Math.sin(t * 1.4) * 3, t);
    snow(g, skyFlakes, w, h, t, .85);
  }

  function size() {
    const app = document.getElementById("app"), head = document.querySelector(".header");
    if (!app || !head) return false;
    const W = app.clientWidth, H = app.clientHeight, hh = head.offsetHeight;
    if (!W || !hh) return false;
    if (bg && bg.w === W && bg.h === H && sky.h === hh) return true;
    if (bg) { bg.remove(); sky.remove(); }
    bg = make(W, H); sky = make(W, hh);
    bg.className = "xmas-bg"; sky.className = "xmas-sky";
    app.prepend(bg); head.prepend(sky);
    buildBg(W, H); buildSky(W, hh);
    return true;
  }

  function frame(ms) {
    raf = requestAnimationFrame(frame);
    if (ms - last < 40) return; // ~25 кадров в секунду, чтобы не сажать батарею
    last = ms;
    if (!size()) return;
    drawBg(ms / 1000); drawSky(ms / 1000);
  }

  function toggle() {
    const on = document.body.classList.contains("theme-xmas-eve");
    cancelAnimationFrame(raf); raf = 0;
    if (!on) { if (bg) { bg.remove(); sky.remove(); bg = sky = null; } return; }
    if (still) { if (size()) { drawBg(0); drawSky(0); } return; }
    raf = requestAnimationFrame(frame);
  }

  // уменьшаем шрифт тех имён, которые не помещаются в клетку календаря
  function fitNames() {
    const on = document.body.classList.contains("theme-xmas-eve");
    for (const chip of document.querySelectorAll(".day-cell .name-chip")) {
      chip.style.fontSize = "";
      if (!on || !chip.clientWidth) continue;
      let size = parseFloat(getComputedStyle(chip).fontSize);
      while (chip.scrollWidth > chip.clientWidth && size > 5) chip.style.fontSize = (size -= .5) + "px";
      chip.style.textOverflow = chip.scrollWidth > chip.clientWidth ? "ellipsis" : "";
    }
  }
  let fitting = 0;
  const refit = () => { cancelAnimationFrame(fitting); fitting = requestAnimationFrame(fitNames); };
  const calendar = document.getElementById("calendarContainer");
  if (calendar) {
    new MutationObserver(refit).observe(calendar, { childList: true, subtree: true });
    if (window.ResizeObserver) new ResizeObserver(refit).observe(calendar);
  }
  new MutationObserver(refit).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  addEventListener("resize", refit);

  new MutationObserver(toggle).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  addEventListener("resize", toggle);
  document.addEventListener("visibilitychange", () => { if (document.hidden) cancelAnimationFrame(raf); else toggle(); });
  toggle();
})();
