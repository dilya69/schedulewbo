// Квест «Посылка»: коробка появляется только у участников; всё проверяет база.
window.Quest = (() => {
  let st = null, timer = null;
  const PLACES = {
    calendar: ["tab1", "start"], under: ["tab1", "end"], shifts: ["tab2", "end"],
    staff: ["tab3", "start"], profile: ["tab4", "end"],
  };
  const NEXT = "Завтра приедет ещё. Возможно, придётся поискать её здесь 👀";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));

  async function refresh() {
    try { st = await Api.questCall("quest_state"); }
    catch (e) { console.warn("Квест:", e); return; }
    draw();
  }

  function put(el, spot) {
    const [tab, where] = PLACES[spot] || PLACES.calendar;
    document.getElementById(tab)?.[where === "start" ? "prepend" : "append"](el);
  }

  function draw() {
    document.querySelectorAll(".quest-gift, .quest-panel").forEach((e) => e.remove());
    if (!st) return;
    const spot = st.box?.spot || (st.waiting || st.assemble || st.finished ? st.spot || "calendar" : null);
    if (st.player && spot) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "quest-gift";
      b.setAttribute("aria-label", "Посылка");
      b.textContent = "🎁";
      b.onclick = open;
      put(b, spot);
    }
    if (st.panel) drawPanel(st.panel);
    if (st.tester) drawReset();
  }

  function drawPanel(p) {
    const d = document.createElement("div");
    d.className = "quest-panel";
    d.innerHTML = `<b>🎁 Квест (видите только вы)</b>` +
      p.players.map((x) => `<div>${esc(x.name)}: ${x.solved} из ${p.total}${x.finished ? " ✅" : ""}</div>`).join("") +
      `<button type="button" ${p.canRelease ? "" : "disabled"}>${p.released ? "Последняя подсказка выдана" : "Выдать последнюю подсказку"}</button>` +
      (p.canRelease || p.released ? "" : `<small>Кнопка заработает 25 декабря в 22:00 мск</small>`);
    d.querySelector("button").onclick = async () => {
      if (!confirm("Выдать последнюю подсказку?")) return;
      await Api.questCall("quest_release");
      refresh();
    };
    document.getElementById("tab4")?.append(d);
  }

  function drawReset() {
    const d = document.createElement("div");
    d.className = "quest-panel";
    d.innerHTML = `<b>Проверка квеста</b><button type="button">Начать заново</button>`;
    d.querySelector("button").onclick = async () => {
      await Api.questCall("quest_reset");
      await refresh();
      alert("Квест начат сначала. Коробка над календарём.");
    };
    document.getElementById("tab4")?.append(d);
  }

  function modal(html) {
    close();
    const o = document.createElement("div");
    o.className = "quest-overlay";
    o.innerHTML = `<div class="quest-box"><button type="button" class="quest-x" aria-label="Закрыть">✕</button>${html}</div>`;
    o.querySelector(".quest-x").onclick = close;
    document.body.append(o);
    return o;
  }
  function close() {
    clearInterval(timer);
    document.querySelector(".quest-overlay")?.remove();
  }
  const found = () => st.words?.length
    ? `<div class="quest-words">${st.words.map((w) => `<span>${esc(w.toLowerCase())}</span>`).join("")}</div>` : "";

  function open() {
    if (st.finished) return modal(`<h3>🎉</h3><p class="quest-phrase">${esc(st.phrase)}</p>`);
    if (st.assemble) return openAssemble();
    if (st.waiting) return modal(`<h3>📦</h3><p>Последняя посылка ещё в пути. Загляните чуть позже.</p>${found()}`);
    const box = st.box;
    if (!box.riddle) {
      const o = modal(`<h3>📦 К вам едет посылка</h3><p>Статус: в пути.</p><button type="button" class="quest-ok">Жду</button>`);
      o.querySelector(".quest-ok").onclick = async () => {
        await Api.questCall("quest_answer", { p_step: box.step, p_answer: "" });
        modal(`<h3>📦</h3><p>${NEXT}</p>`);
        refresh();
      };
      return;
    }
    const o = modal(`<h3>📦 Посылка</h3><p class="quest-riddle">${esc(box.riddle)}</p>
      <form><input type="text" placeholder="Ваш ответ" autocomplete="off"><button class="quest-ok">Ответить</button></form>
      <small>Попыток мало</small><div class="quest-msg">${help(box)}</div>${found()}`);
    o.querySelector("form").onsubmit = async (ev) => {
      ev.preventDefault();
      const val = o.querySelector("input").value.trim();
      if (!val) return;
      const btn = o.querySelector(".quest-ok");
      btn.disabled = true;
      try {
        const r = await Api.questCall("quest_answer", { p_step: box.step, p_answer: val });
        if (r.stale) { close(); return refresh(); }
        await refresh();
        if (r.ok) return solved(r);
        o.querySelector(".quest-msg").innerHTML = "Не то. Попробуйте ещё раз." + help(st.box);
      } catch (e) {
        o.querySelector(".quest-msg").textContent = "Нет связи, попробуйте ещё раз.";
      }
      btn.disabled = false;
    };
  }

  const help = (box) =>
    (box?.hint ? `<div>💡 ${esc(box.hint)}</div>` : "") +
    (box?.half ? `<div>Начинается так: <b>${esc(box.half)}…</b></div>` : "");

  function solved(r) {
    // последняя: никаких «завтра», сразу расставлять слова
    if (r.last) {
      const o = modal(`<h3>✨ ${esc(r.word)}</h3><button type="button" class="quest-ok">Дальше</button>`);
      o.querySelector(".quest-ok").onclick = openAssemble;
      return;
    }
    // если дни пропущены, следующая коробка уже на месте
    const more = st.box && !st.tester ? "Одна посылка вас уже ждёт. Поищите 👀" : NEXT;
    modal(`<h3>✨ ${esc(r.word)}</h3><p>${more}</p>${found()}`);
  }

  function openAssemble() {
    const picked = [];
    const words = st.words.map((w) => w.toLowerCase());
    const o = modal(`<h3>🧩</h3><div class="quest-line"></div><div class="quest-pool"></div>
      <button type="button" class="quest-ok">Готово</button><div class="quest-msg"></div>`);
    const paint = () => {
      const chip = (i) => `<button type="button" data-i="${i}">${esc(words[i])}</button>`;
      o.querySelector(".quest-line").innerHTML = picked.map(chip).join("");
      o.querySelector(".quest-pool").innerHTML = words.map((_, i) => i).filter((i) => !picked.includes(i)).map(chip).join("");
      o.querySelector(".quest-ok").disabled = picked.length !== words.length;
      o.querySelectorAll("[data-i]").forEach((b) => b.onclick = () => {
        const i = +b.dataset.i, at = picked.indexOf(i);
        at < 0 ? picked.push(i) : picked.splice(at, 1);
        o.querySelector(".quest-msg").textContent = "";
        paint();
      });
    };
    paint();
    o.querySelector(".quest-ok").onclick = async () => {
      const ok = await Api.questCall("quest_assemble", { p_phrase: picked.map((i) => words[i]).join(" ") });
      if (!ok) { o.querySelector(".quest-msg").textContent = "Не складывается. Переставьте слова."; return; }
      await refresh();
      open();
    };
  }

  function init() {
    refresh();
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
    // у организатора и ожидающих 22:00 состояние должно обновляться само
    setInterval(() => { if (st && !document.querySelector(".quest-overlay")) refresh(); }, 60000);
  }

  return { init, refresh };
})();
