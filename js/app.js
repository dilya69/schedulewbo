// ============================================================
// APP — состояние приложения и рендер интерфейса
// ============================================================
const App = (() => {
  const MONTHS = ["Январь","Февраль","Март","Апрель","Май","Июнь","Июль","Август","Сентябрь","Октябрь","Ноябрь","Декабрь"];
  const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const WEEKDAYS = ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  const AVATAR_COLORS = ["#007aff","#8e44ad","#e67e22","#e91e63","#8bc34a","#2e7d32","#ff9500","#34c759"];
  const MAX_SHIFTS_PER_DAY = 3; // сколько смен показываем в ячейке дня, остальные «+N»
  const DEFAULT_FRAME_COLOR = "#8e8e93"; // серый, если пользователь ещё не выбирал

  // ---------------- ТЕМЫ ----------------
  const THEMES = [
    { id: "sand",        name: "Песочно-коричневая", dark: false },
    { id: "mint",        name: "Мятно-зелёная",      dark: false },
    { id: "indigo",      name: "Индиго",             dark: false },
    { id: "lime",        name: "Графит + лайм",      dark: false },
    { id: "lavender",    name: "Лавандовая",         dark: false },
    { id: "dark-coal",   name: "Угольно-оранжевая",  dark: true  },
    { id: "dark-ocean",  name: "Тёмная бирюза",      dark: true  },
    { id: "dark-violet", name: "Тёмный фиолет",      dark: true  },
    { id: "dark-forest", name: "Тёмно-зелёная",      dark: true  },
    { id: "dark-neon",   name: "Тёмно-розовая",      dark: true  },
    { id: "ny-day",      name: "Новый год · день",   dark: false, ny: true },
    { id: "ny-night",    name: "Новый год · ночь",   dark: true,  ny: true },
    { id: "xmas-eve",    name: "Волшебный вечер",    dark: true,  ny: true },
  ];

  const THEME_PREVIEW = {
    "sand":        { bg: "#f3ece1", card: "#fffdf9", accent: "#a0522d" },
    "mint":        { bg: "#eaf4ec", card: "#ffffff", accent: "#2e8b57" },
    "indigo":      { bg: "#eaecf7", card: "#ffffff", accent: "#3f51b5" },
    "lime":        { bg: "#eef0f1", card: "#ffffff", accent: "#84cc16" },
    "lavender":    { bg: "#f1edfa", card: "#ffffff", accent: "#7c5cff" },
    "dark-coal":   { bg: "#1a1410", card: "#241c16", accent: "#ff8c1a" },
    "dark-ocean":  { bg: "#0c1a1c", card: "#132528", accent: "#2dd4bf" },
    "dark-violet": { bg: "#14101f", card: "#1e1830", accent: "#a78bfa" },
    "dark-forest": { bg: "#0e1a12", card: "#16261b", accent: "#4ade80" },
    "dark-neon":   { bg: "#1a0e15", card: "#26141f", accent: "#f472b6" },
    "ny-day":      { bg: "linear-gradient(180deg,#74c4f3,#e4f4fe)", card: "#ffffff", accent: "#d3293d" },
    "ny-night":    { bg: "linear-gradient(180deg,#060b24,#24336f)", card: "#18224b", accent: "#ff7383" },
    "xmas-eve":    { bg: "linear-gradient(180deg,#081230,#1d422a)", card: "#142a1e", accent: "#a81a37" },
  };

  const DEFAULT_THEME = "sand";

  const THEME_COLORS = {
    light: { bg: "#eef0f3", header: "#ffffff", bottom: "#f8f9fc" },
    dark:  { bg: "#1a1a1e", header: "#2c2c2e", bottom: "#2c2c2e" },
  };
  // цвета системной рамки Telegram для отдельных тем (иначе берутся light/dark)
  const THEME_CHROME = {
    "ny-day":   { bg: "#dceffb", header: "#74c4f3", bottom: "#f6fbff" },
    "ny-night": { bg: "#060b1d", header: "#060b24", bottom: "#131c42" },
    "xmas-eve": { bg: "#0b1a12", header: "#081230", bottom: "#10231a" },
  };

  let state = {
    demo: false,
    employee: null,
    isAdminView: false,
    overlaps: [], // пересечения смен за открытый месяц (только админам), считает база
    market: "wb",
    month: new Date().getMonth(),
    year: new Date().getFullYear(),
    pvz: [],
    payPeriod: "full",
    payView: "list",        // «Зарплата по сотрудникам»: list — суммы, payout — когда выдать
    payoutHalf: null,       // выбранная половина в «Когда выдать» (null — по сегодняшней дате)
    roundPay: (() => { try { return localStorage.getItem("roundPay") === "1"; } catch (e) { return false; } })(),
    allowances: [],
    shifts: [],
    employees: [],
    requests: [],
    myRequests: [],
    bonusesFines: [],
    acceptance: [],
    payouts: [],          // выданная зарплата за открытый месяц (только админу)
    accStaged: null,
    notif: null,
    wishEnabled: false,
    wishes: [],
    wishOpen: false,
    calFolded: {}, // свёрнутые карточки ПВЗ во вкладке «Календарь»
    calScroll: {}, // положение горизонтальной прокрутки календаря по ПВЗ
    next: { list: [], mates: [] },
  };

  function refreshIcons() {
    if (window.lucide) lucide.createIcons();
  }
  // значки, вставленные в любой момент (списки, шторки, перерисовки), подхватываются сами
  let iconTimer;
  new MutationObserver((muts) => {
    const fresh = muts.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches?.("i[data-lucide]") || n.querySelector?.("i[data-lucide]"))));
    if (fresh) { clearTimeout(iconTimer); iconTimer = setTimeout(refreshIcons, 30); }
  }).observe(document.body, { childList: true, subtree: true });

  // ---------------- ИНИЦИАЛИЗАЦИЯ ----------------
  async function init() {
    try {
      const result = await Api.login();
      state.demo = !!result.demo;
      state.employee = result.employee || demoEmployee();

      syncTelegramChrome(isDarkTheme(getCurrentTheme()) ? "dark" : "light", getCurrentTheme());

      if (state.demo) toast("⚠️ Демо-режим: нет соединения с Supabase, данные не сохраняются");

      await reloadAll();

      document.getElementById("bootScreen").style.display = "none";
      document.getElementById("appBody").style.display = "block";

      const badge = document.getElementById("headerBadge");
      if (state.employee.is_admin) {
        badge.classList.remove("hidden");
        // админ сразу в админском режиме
        state.isAdminView = true;
        updateAdminBadge();
      }
      applyAdminClass();
      switchTab("tab1");
      if (!state.employee.is_admin) switchMarket(applyCalendarDefaults());
      else renderCalendar();
      renderWishes();
      renderRequests();
      refreshIcons();
      syncTelegramPhoto();
      maybeShowBirthdayGreeting();
      if (!state.demo) window.Quest?.init();
    } catch (e) {
      console.error(e);
      document.getElementById("bootScreen").innerHTML =
        `<div class="center-msg">🚫 ${escapeHtml(e.message || "Ошибка загрузки")}</div>`;
    }
  }

  function demoEmployee() {
    return { id: "demo", tg_id: 0, full_name: "Демо-пользователь", position: "Менеджер", avatar_emoji: "👤", is_admin: true };
  }

  // Все данные открытого месяца одним снимком; state не трогает.
  // Необязательные части при ошибке оставляют то, что уже показано.
  async function fetchData() {
    const { year, month } = state;
    const admin = state.employee.is_admin;
    const keep = (request, current, what) => request.catch((e) => { console.warn(what, e); return current; });
    const [pvz, payRules, personalRates, paySettings, shifts, overlaps, next, employees, bonusesFines, allowances, acceptance, payouts,
      myRequests, requests, wishEnabled, wishes, notif] = await Promise.all([
      Api.getPvzList(),
      keep(Api.getPayRules(), state.payRules ?? null, "Фикс. суммы не загрузились, считаю по встроенной таблице:"),
      keep(Api.getPersonalRates(), state.personalRates ?? [], "Личные ставки не загрузились:"),
      keep(Api.getPaySettings(), state.paySettings ?? null, "Общие ставки не загрузились, считаю по значениям по умолчанию:"),
      Api.getShiftsForMonth(year, month),
      admin ? Api.getShiftOverlaps(year, month) : [],
      fetchNextShifts(),
      Api.getEmployees(),
      admin ? Api.getBonusesFines(year, month) : [],
      keep(Api.getAllowances(), state.allowances, "Надбавки не загрузились:"),
      keep(Api.getAcceptance(year, month), state.acceptance, "Приёмка не загрузилась:"),
      admin ? keep(Api.getPayouts(year, month), state.payouts, "Выдачи не загрузились:") : [],
      Api.getMyPendingRequests(),
      admin ? Api.getPendingRequests() : [],
      keep(Api.getWishMonth(wishMonthKey()), state.wishEnabled, "Пожелания не загрузились:"),
      keep(Api.getWishes(wishMonthKey()), state.wishes, "Пожелания не загрузились:"),
      keep(Api.getNotificationSettings(), state.notif, "Настройки уведомлений не загрузились:"),
    ]);
    return { pvz, payRules, personalRates, paySettings, shifts, overlaps, next, employees, bonusesFines, allowances, acceptance, payouts,
      myRequests, requests, wishEnabled, wishes, notif };
  }

  function applyData(data) {
    Object.assign(state, data);
    loaded = { at: Date.now(), day: ShiftClock.today() };
    renderAll();
  }

  async function reloadAll() {
    if (state.demo) return;
    applyData(await fetchData());
  }

  // ---------------- АВТООБНОВЛЕНИЕ ПРИ ВОЗВРАЩЕНИИ ----------------
  // Приложение в Telegram подолгу висит свёрнутым: вернулись — тихо перечитываем график.
  // Не мешаем человеку: открыта шторка или идёт ввод — не трогаем; нажал что-то, пока грузилось, —
  // ответ выбрасываем (мог устареть) и обновимся в следующий раз.
  const STALE_MS = 30000;
  let loaded = null, refreshing = false, taps = 0;
  document.addEventListener("click", () => { taps++; }, true);
  const userBusy = () => !!document.querySelector("#modalOverlay.show, #confirmOverlay.show")
    || !!document.activeElement?.matches("input:not([type=file]), textarea, select");

  async function refreshOnReturn() {
    if (document.hidden || state.demo || state.tour || !loaded || refreshing || userBusy() || Date.now() - loaded.at < STALE_MS) return;
    refreshing = true;
    const before = `${taps}|${state.year}|${state.month}`;
    try {
      const data = await fetchData();
      if (userBusy() || before !== `${taps}|${state.year}|${state.month}`) return;
      // ничего не изменилось и день тот же — не перерисовываем, чтобы экран не мигал
      const same = loaded.day === ShiftClock.today()
        && Object.keys(data).every((k) => JSON.stringify(data[k]) === JSON.stringify(state[k]));
      if (same) loaded.at = Date.now();
      else applyData(data);
    } catch (e) {
      console.warn("Не удалось обновить при возвращении:", e);
    } finally {
      refreshing = false;
    }
  }
  document.addEventListener("visibilitychange", refreshOnReturn);
  window.Telegram?.WebApp?.onEvent?.("activated", refreshOnReturn); // Bot API 8.0+: вернулись из свёрнутого вида

  async function reloadShifts() {
    if (state.demo) return;
    state.shifts = await Api.getShiftsForMonth(state.year, state.month);
    state.overlaps = state.employee.is_admin ? await Api.getShiftOverlaps(state.year, state.month) : [];
    await loadNextShifts();
  }

  // Ближайшие смены (до трёх) и напарники на эти дни — для карточки на вкладке «Смены»
  async function fetchNextShifts() {
    try {
      const list = (await Api.getUpcomingShifts(state.employee.id, ShiftClock.today())).filter((s) => !ShiftClock.isOver(s)).slice(0, 3);
      const mates = list.length ? await Api.getShiftsOnDates([...new Set(list.map((s) => s.shift_date))]) : [];
      return { list, mates };
    } catch (e) {
      console.warn("Ближайшие смены не загрузились:", e);
      return { list: [], mates: [] };
    }
  }

  async function loadNextShifts() {
    state.next = await fetchNextShifts();
    renderNextShift();
  }

  async function reloadRequests() {
    if (state.demo) return;
    state.myRequests = await Api.getMyPendingRequests();
    if (state.employee.is_admin) state.requests = await Api.getPendingRequests();
  }

  function renderAll() {
    updateMonthLabel();
    renderCalendar();
    renderWishes();
    renderNextShift();
    renderMyShifts();
    renderRequests();
    renderEmployees();
    renderProfile();
    renderManagement();
    refreshIcons();
  }

  // ---------------- УТИЛИТЫ ----------------
  // ведущий эмодзи в тексте тоста заменяем иконкой (✅ → галочка, 🚫 → ошибка и т.д.)
  const TOAST_ICONS = { "✅": "check", "🚫": "alert-circle", "⚠️": "alert-triangle", "⏳": "loader", "🗑️": "trash-2", "🗑": "trash-2", "⏸": "pause" };
  function toast(msg) {
    const el = document.getElementById("toast");
    let text = String(msg ?? ""), icon = "";
    for (const k of Object.keys(TOAST_ICONS)) {
      if (text.startsWith(k)) { icon = TOAST_ICONS[k]; text = text.slice(k.length).trim(); break; }
    }
    el.classList.toggle("err", icon === "alert-circle" || icon === "alert-triangle");
    el.replaceChildren();
    if (icon) { const i = document.createElement("i"); i.setAttribute("data-lucide", icon); el.append(i); }
    el.append(document.createTextNode(text));
    if (icon) refreshIcons();
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2600);
    // лёгкий отклик на сохранение, удаление и ошибку: один раз здесь, а не в каждом обработчике
    if (icon === "check") haptic("success");
    else if (icon === "trash-2") haptic("light");
    else if (icon === "alert-circle" || icon === "alert-triangle") haptic("error");
  }

  // вибрация Telegram: success / warning / error или лёгкий удар (light / medium)
  function haptic(kind = "light") {
    try {
      const h = window.Telegram?.WebApp?.HapticFeedback;
      if (!h) return;
      if (kind === "success" || kind === "warning" || kind === "error") h.notificationOccurred(kind);
      else h.impactOccurred(kind);
    } catch (_) {}
  }

  // ---------------- ПОДТВЕРЖДЕНИЕ В ШТОРКЕ ----------------
  // ask({ title, text, confirmLabel, icon, danger }) → Promise<boolean>.
  // Маленькая шторка поверх любого окна вместо системного confirm().
  let askDone = null;
  function ask({ title, text = "", confirmLabel = "Удалить", icon = "trash-2", danger = true }) {
    askDone?.(false); // предыдущее подтверждение, если оно ещё висит
    const overlay = document.getElementById("confirmOverlay");
    const box = document.getElementById("confirmBox");
    box.innerHTML = `
      <div class="confirm-icon ${danger ? "danger" : ""}">${ico(icon)}</div>
      <h3>${escapeHtml(title)}</h3>
      ${text ? `<p class="confirm-text">${escapeHtml(text)}</p>` : ""}
      <div class="modal-actions">
        <button type="button" class="btn-cancel">Отмена</button>
        <button type="button" class="${danger ? "btn-danger" : "btn-confirm"}">${escapeHtml(confirmLabel)}</button>
      </div>`;
    return new Promise((resolve) => {
      const finish = (ok) => {
        if (askDone !== finish) return;
        askDone = null;
        overlay.classList.remove("show");
        resolve(ok);
      };
      askDone = finish;
      box.querySelector(".btn-cancel").onclick = () => finish(false);
      box.querySelector(".modal-actions button:last-child").onclick = () => finish(true);
      overlay.classList.add("show");
      haptic(danger ? "warning" : "light");
      refreshIcons();
    });
  }

  // пустое состояние: иконка, фраза и (если есть что сделать) кнопка
  function emptyState({ icon, title, text = "", action = null }) {
    return `<div class="empty-state">
      <div class="empty-ico">${ico(icon)}</div>
      <div class="empty-title">${escapeHtml(title)}</div>
      ${text ? `<div class="empty-text">${escapeHtml(text)}</div>` : ""}
      ${action ? `<button type="button" class="empty-btn" onclick="${action.onclick}">${action.icon ? ico(action.icon) : ""}${escapeHtml(action.label)}</button>` : ""}
    </div>`;
  }

  // секция-карточка внутри формы
  function formSection(title, icon, body) {
    return `<section class="form-sec"><div class="form-sec-title">${ico(icon)}<span>${escapeHtml(title)}</span></div>${body}</section>`;
  }

  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  }

  // иконка lucide (после вставки в DOM нужен refreshIcons)
  const ico = (name) => `<i data-lucide="${name}"></i>`;
  // «*» (смена без времени, только надбавка) на экране — звезда lucide; в CSV и сообщениях остаётся текстом
  const STAR = '<i data-lucide="star" class="star-mark"></i>';
  const markHtml = (s) => Pay.nameMark(s, state.employee.is_admin).replace("*", STAR);
  const marksHtml = (shifts) => Pay.marksLabel(shifts).replace(/звёзд(очка|очки|очек)/, STAR);
  // название ПВЗ в списках: в самом названии уже бывает «WB» или «Ozon», второй раз не дописываем
  const pvzLabel = (p) => {
    const mp = p.marketplace === "wb" ? "WB" : "Ozon";
    return new RegExp(`\\b${mp}\\b`, "i").test(p.name) ? p.name : `${p.name} ${mp}`;
  };

  // дата ГГГГ-ММ-ДД → ДД.ММ.ГГ
  function fmtDMY(iso) {
    const s = String(iso ?? "");
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    return m ? `${m[3]}.${m[2]}.${m[1].slice(2)}` : s;
  }

  // дата ГГГГ-ММ-ДД → ДД.ММ.ГГ, пн
  function fmtDMYW(iso) {
    const base = fmtDMY(iso);
    const d = new Date(String(iso ?? "").slice(0, 10) + "T00:00:00");
    if (isNaN(d)) return base;
    return `${base}, ${d.toLocaleDateString("ru-RU", { weekday: "short" })}`;
  }

  // username Telegram — только латиница, цифры и _ (защита от поломки onclick)
  function safeUser(u) {
    return String(u ?? "").replace(/[^A-Za-z0-9_]/g, "");
  }

  function pad2(n) { return String(n).padStart(2, "0"); }

  function dateStrFor(year, month, day) {
    return `${year}-${pad2(month + 1)}-${pad2(day)}`;
  }

  function hoursBetween(start, end) {
    const [sh, sm] = start.split(":").map(Number);
    const [eh, em] = end.split(":").map(Number);
    return Math.max(0, (eh * 60 + em - (sh * 60 + sm)) / 60);
  }

  function colorForName(name) {
    let hash = 0;
    for (const ch of String(name)) hash = ch.charCodeAt(0) + ((hash << 5) - hash);
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  }

  // ---------- ФОТО ИЗ TELEGRAM КАК АВАТАР ----------
  // Принимаем только ссылки на аватары Telegram (то же проверяет база).
  const TG_PHOTO_RE = /^https:\/\/t\.me\/i\/userpic\//;

  // Фото, которое можно показать для сотрудника, или null (тогда показываем эмодзи/букву).
  function tgPhotoOf(e) {
    if (!e || e.avatar_use_photo === false) return null;
    const u = e.avatar_photo_url;
    return u && TG_PHOTO_RE.test(u) ? u : null;
  }

  // Содержимое кружка-аватара: эмодзи (или буква) и поверх него фото; если фото не загрузилось — оно убирается.
  function avatarInnerHtml(e, fallback) {
    const photo = tgPhotoOf(e);
    const text = `<span>${escapeHtml(fallback)}</span>`;
    return photo
      ? `${text}<img class="ava-img" src="${escapeHtml(photo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">`
      : text;
  }

  // Своё текущее фото из Telegram (может быть недоступно: скрыто в приватности или не отдаётся).
  function myTgPhotoUrl() {
    const raw = window.Telegram?.WebApp?.initDataUnsafe?.user?.photo_url || null;
    return raw && TG_PHOTO_RE.test(raw) ? raw : null;
  }

  // При входе запоминаем актуальную ссылку на своё фото (чтобы его видели в «Сотрудниках»);
  // если фото недоступно — ссылку очищаем.
  async function syncTelegramPhoto() {
    if (state.demo || !state.employee?.id) return;
    const me = state.employees.find((x) => x.id === state.employee.id);
    if (me) {
      state.employee.avatar_photo_url = me.avatar_photo_url ?? null;
      state.employee.avatar_use_photo = me.avatar_use_photo;
    }
    const url = myTgPhotoUrl();
    if ((state.employee.avatar_photo_url ?? null) === url) return;
    try {
      await Api.updateEmployee(state.employee.id, { avatar_photo_url: url });
      state.employee.avatar_photo_url = url;
      if (me) me.avatar_photo_url = url;
      renderProfile();
      renderEmployees();
    } catch (e) {
      console.warn("Фото из Telegram не сохранилось:", e);
    }
  }

  function hexToRgba(hex, alpha) {
    const h = String(hex || "#007aff").replace("#", "");
    const r = parseInt(h.substring(0, 2), 16) || 0;
    const g = parseInt(h.substring(2, 4), 16) || 0;
    const b = parseInt(h.substring(4, 6), 16) || 0;
    return `rgba(${r},${g},${b},${alpha})`;
  }

  // ---------------- ТЕМА ----------------
  function getCurrentTheme() {
    return localStorage.getItem("theme") || DEFAULT_THEME;
  }

  function isDarkTheme(themeId) {
    const t = THEMES.find(x => x.id === themeId);
    return t ? t.dark : false;
  }

  function applyTheme(themeId) {
    const allClasses = THEMES.map(t => `theme-${t.id}`);
    document.body.classList.remove(...allClasses, "light-theme", "dark-theme");
    const theme = THEMES.find(t => t.id === themeId) || THEMES[0];
    document.body.classList.add(`theme-${theme.id}`);
    localStorage.setItem("theme", theme.id);
    syncTelegramChrome(theme.dark ? "dark" : "light", theme.id);
  }

  function setTheme(themeId) {
    applyTheme(themeId);
    if (document.getElementById("modalOverlay").classList.contains("show")) {
      openThemePickerModal();
    }
  }

  function syncTelegramChrome(theme, themeId) {
    document.documentElement.style.colorScheme = theme === "dark" ? "dark" : "light";
    const tg = window.Telegram?.WebApp;
    if (!tg) return;
    const c = THEME_CHROME[themeId] || THEME_COLORS[theme] || THEME_COLORS.light;
    try {
      tg.setHeaderColor?.(c.header);
      tg.setBackgroundColor?.(c.bg);
      tg.setBottomBarColor?.(c.bottom);
    } catch (e) {}
  }

  (function initTheme() {
    const themeId = localStorage.getItem("theme") || DEFAULT_THEME;
    const theme = THEMES.find(t => t.id === themeId) || THEMES[0];
    document.body.classList.remove(...THEMES.map(t => `theme-${t.id}`));
    document.body.classList.add(`theme-${theme.id}`);
    document.documentElement.style.colorScheme = theme.dark ? "dark" : "light";
  })();

  // ---------------- СВОРАЧИВАЕМЫЕ БЛОКИ ----------------
  function toggleCollapsible(id) {
    const body = document.getElementById(id);
    const arrow = document.getElementById(id + "Arrow");
    if (!body) return;
    body.classList.toggle("collapsed");
    if (arrow) arrow.classList.toggle("collapsed");
  }

  // ---------------- СМЕНА / СТАВКА ----------------
  // Короткая смена «на N часов» без точного времени («Женя 2ч»): длительность лежит в shift.duration_minutes,
  // а start_time/end_time — условные (от открытия ПВЗ), чтобы работали часы, отчёты и оплата.
  function fmtDuration(min) {
    const h = Math.floor(min / 60), m = min % 60;
    return h && m ? `${h} ч ${m} мин` : h ? `${h} ч` : `${m} мин`;
  }
  function shiftTimeLabel(s) {
    const t = s.duration_minutes ? fmtDuration(s.duration_minutes) : s.no_time ? "без времени" : `${String(s.start_time || "").slice(0,5)}–${String(s.end_time || "").slice(0,5)}`;
    return s.status === "tentative" ? `${t}, под вопросом` : t;
  }
  // что ответил сотрудник на вопрос о смене «?» (видят админы в списке смен дня)
  const answerNote = (s) => (s.status !== "tentative" ? "" : s.confirm_answer === "yes" ? " · ответ: выйдет" : s.confirm_answer === "no" ? " · ответ: не сможет" : " · ответа нет");
  function addMinutesToTime(t, m) {
    const [h, mi] = String(t).split(":").map(Number);
    const total = Math.min((h || 0) * 60 + (mi || 0) + m, 23 * 60 + 59);
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  }

  // ---- ТАРИФЫ И ПЕРИОДЫ ----
  // Правила расчёта живут в js/pay.js (общие с админкой). Здесь только привязка к данным приложения.
  const payCtx = {
    employee: (id) => state.employees.find((x) => x.id === id),
    firstShiftDate: (id) => state.shifts.filter((s) => s.employee_id === id).map((s) => s.shift_date).sort()[0],
    fixedRules: (pvzId) => (state.payRules ? state.payRules.filter((r) => r.pvz_id === pvzId) : null),
    personalRules: (empId, pvzId) => (state.personalRates || []).filter((r) => r.employee_id === empId && r.pvz_id === pvzId),
    paySettings: () => state.paySettings,
  };
  const shiftAmount = (shift, pvz) => Pay.shiftAmount(shift, pvz, payCtx);
  const inPayPeriod = Pay.inPeriod;
  const bfInPeriod = Pay.bfInPeriod;

  // Надбавки сотрудника за период: сумма задана за каждую половину месяца; за «весь месяц» — две половины
  // ---------- НАДБАВКИ (тикеты) ----------
  // Только «Тикеты»: 5 000 ₽ за каждые 2 недели (1–15 и 16–конец), «Весь месяц» = две половины. Можно вписать свою сумму за половину.
  const WD_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  // Деньги: считаются точно, показываются с округлением до сотых (49,205 → 49,21); кнопка «Округлить» у админа округляет всё до рубля
  const moneyVal = (n) => (state.roundPay ? Math.round(Number(n)) : Math.sign(Number(n)) * Math.round(Number((Math.abs(Number(n)) * 100).toFixed(6))) / 100);
  const fmtNum = (n) => {
    const v = moneyVal(n);
    return Number.isInteger(v) ? v.toLocaleString("ru-RU") : v.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  const fmtRub = (n) => `${fmtNum(n)} ₽`;
  function setRoundPay(on) {
    state.roundPay = !!on;
    try { localStorage.setItem("roundPay", on ? "1" : "0"); } catch (e) { /* без хранилища — просто на время сессии */ }
    renderNextShift();
    renderProfile();
    renderManagement();
    refreshIcons();
  }
  function roundToggleHtml() {
    return `<div class="imp-hint" style="margin:6px 0;"><button type="button" class="al-add-btn" onclick="App.setRoundPay(${state.roundPay ? "false" : "true"})">${state.roundPay ? "Показать точно, до копеек" : "Округлить до рубля"}</button>${state.roundPay ? " • сейчас суммы округлены" : " • сейчас суммы точные"}</div>`;
  }
  // засчитанная мотивация за приёмку (WB) у сотрудника за период
  const acceptanceFor = (empId, period) => (typeof Acceptance === "undefined" ? 0 : Acceptance.sumFor(state.acceptance, empId, period));

  // надбавки сотрудника за период: { ...строка, kind, amount (посчитано) }
  function allowancesFor(empId, period) {
    return state.allowances.filter((a) => a.employee_id === empId).map((a) => {
      return { ...a, kind: "Тикеты", amount: Pay.allowanceAmount(a, period) };
    });
  }

  function setPayPeriod(period) {
    state.payPeriod = period;
    renderProfile();
    renderManagement();
    refreshIcons();
  }

  function periodToggleHtml() {
    const opt = (val, label) => `<button type="button" class="${state.payPeriod === val ? "active" : ""}" onclick="App.setPayPeriod('${val}')">${label}</button>`;
    return `<div class="period-toggle">${opt("full", "Весь месяц")}${opt("first", "1–15")}${opt("second", "16–конец")}</div>`;
  }

  // ---- «Когда выдать» (правила и подписи — js/payout.js) ----
  function setPayView(view) {
    state.payView = view;
    state.payoutHalf = null;
    renderManagement();
    refreshIcons();
    if (view === "payout") reloadPayouts(); // отметить могли с другого устройства
  }
  function setPayoutHalf(half) {
    state.payoutHalf = half;
    renderManagement();
    refreshIcons();
  }

  async function reloadPayouts() {
    const { year, month } = state;
    try {
      const rows = await Api.getPayouts(year, month);
      if (year !== state.year || month !== state.month) return;
      state.payouts = rows;
      renderManagement();
      refreshIcons();
    } catch (e) { toast("🚫 Выдачи не загрузились: " + e.message); }
  }

  // что показано на экране: id сотрудника → { rest, paid, payday }; из него берут сумму кнопки «выдано»
  let payoutShown = new Map();
  let payoutBusy = false;
  async function markPayout(empId, undo) {
    const r = payoutShown.get(empId);
    const e = state.employees.find((x) => x.id === empId);
    if (!r || !e || payoutBusy) return;
    const amount = state.roundPay ? Math.round(r.rest) : r.rest;
    const ok = await ask(undo
      ? { title: "Отменить выдачу?", text: `${fullName(e)}: снова будет «не выдано»`, confirmLabel: "Отменить выдачу", icon: "undo-2" }
      : { title: `Выдано ${fmtRub(amount)}?`, text: fullName(e), confirmLabel: "Выдано", icon: "check", danger: false });
    if (!ok) return;
    payoutBusy = true;
    try {
      if (undo) await Api.deletePayouts(empId, r.payday);
      else await Api.addPayout({ employee_id: empId, payday: r.payday, amount, paid_before: r.paid });
    } catch (err) { toast("🚫 " + err.message); }
    await reloadPayouts();
    payoutBusy = false;
  }

  function payoutHtml(employees) {
    const today = ShiftClock.today();
    const half = state.payoutHalf || Payout.defaultHalf(state.year, state.month, today);
    const opt = (val, label) => `<button type="button" class="${half === val ? "active" : ""}" onclick="App.setPayoutHalf('${val}')">${label}</button>`;
    const payday = Payout.payDay(state.year, state.month, half);
    const paidBy = Payout.paidMap(state.payouts, payday);
    const rows = employees.map((e) => {
      const { empShifts, amount } = salaryOf(e, half);
      const info = Payout.info(state.shifts.filter((s) => s.employee_id === e.id), state.year, state.month, half);
      const paid = paidBy.get(e.id) || 0;
      return { e, info, paid, amount: Payout.rest(amount, paid), show: amount !== 0 || paid > 0 || empShifts.some(Pay.isWorked) };
    }).filter((r) => r.show).sort((a, b) => fullName(a.e).localeCompare(fullName(b.e), "ru"));
    payoutShown = new Map(rows.map((r) => [r.e.id, { rest: r.amount, paid: r.paid, payday }]));

    const btn = (r, undo) => `<button type="button" class="al-btn" title="${undo ? "Отменить выдачу" : "Отметить: выдано"}" onclick="App.markPayout('${r.e.id}', ${undo})"><i data-lucide="${undo ? "undo-2" : "check"}"></i></button>`;
    const row = (g, r) => {
      const done = g.tone === "done";
      const mark = done ? "" : [r.paid ? (r.amount > 0 ? "доплата" : "переплата") : "", Payout.maybeMark(r.info)].filter(Boolean).join(" · ");
      return `<div class="payout-row"><span>${escapeHtml(fullName(r.e))} <small>${mark}</small></span><b>${fmtRub(done ? r.paid : Math.abs(r.amount))}</b>
        ${r.paid ? btn(r, true) : ""}${r.amount > 0 ? btn(r, false) : ""}</div>`;
    };
    const html = Payout.groups(rows, today).map((g) => `<div class="payout-group ${g.tone}">
        <div class="payout-head ${g.tone}"><span>${g.label}</span><span>${fmtRub(g.total)}</span></div>
        ${g.rows.map((r) => row(g, r)).join("")}
      </div>`).join("");
    const acc = half === "second" ? `<div class="imp-hint">Приёмка может добавиться позже</div>` : "";
    return `<div class="period-toggle">${opt("first", "1–15")}${opt("second", "16–конец")}</div>`
      + (html ? html + acc : `<div class="center-msg">Выдавать некому</div>`);
  }

  function findConflict(employeeId, date, start, end, excludeShiftId) {
    if (!employeeId || !date || !start || !end) return null;
    const st = String(start).slice(0, 5), en = String(end).slice(0, 5);
    return state.shifts.find((s) => {
      if (s.employee_id !== employeeId) return false;
      if (s.shift_date !== date) return false;
      if (excludeShiftId && s.id === excludeShiftId) return false;
      if (s.duration_minutes || s.no_time || s.status === "tentative") return false; // без точного времени и под вопросом пересечений нет
      return st < s.end_time.slice(0, 5) && s.start_time.slice(0, 5) < en;
    }) || null;
  }

  async function confirmConflictOrCancel(employeeId, date, start, end, excludeShiftId, actionLabel) {
    const conflict = findConflict(employeeId, date, start, end, excludeShiftId);
    if (!conflict) return true;
    const pvzC = state.pvz.find((p) => p.id === conflict.pvz_id);
    return ask({
      icon: "triangle-alert", danger: false, confirmLabel: "Всё равно",
      title: "Смены пересекаются",
      text: `У сотрудника уже есть смена в это время: ${pvzC?.name || "?"}, ${conflict.start_time.slice(0,5)}–${conflict.end_time.slice(0,5)}. Человек не может быть в двух местах сразу. Всё равно ${actionLabel}?`,
    });
  }

  // ---------------- CSV ----------------
  function csvField(v) {
    const s = String(v ?? "");
    if (/["\t\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function csvRow(fields) {
    return fields.map(csvField).join("\t") + "\r\n";
  }

  async function deliverCsv(csv, filename) {
    if (state.demo) { toast("В демо-режиме экспорт недоступен"); return; }
    try {
      toast("⏳ Отправляю файл в Telegram...");
      await Api.sendFileToMe(filename, csv);
      toast("✅ Файл отправлен вам в Telegram");
    } catch (e) {
      toast("🚫 Не удалось отправить файл: " + e.message);
    }
  }

  // ---------------- ВКЛАДКИ ----------------
  function switchTab(tabId) {
    clearSpot();
    const tabs = [...document.querySelectorAll(".tab-content")];
    const from = tabs.findIndex((c) => c.classList.contains("active"));
    const to = tabs.findIndex((c) => c.id === tabId);
    if (from >= 0 && to >= 0 && from !== to) document.getElementById("mainContent").dataset.dir = to > from ? "next" : "prev";
    tabs.forEach((c) => c.classList.remove("active"));
    document.getElementById(tabId)?.classList.add("active");
    document.querySelectorAll("#bottomNav .nav-item").forEach((n) => n.classList.remove("active"));
    document.querySelector(`#bottomNav .nav-item[data-tab="${tabId}"]`)?.classList.add("active");
    document.getElementById("mainContent").scrollTop = 0;
  }

  // ---------------- АДМИН-РЕЖИМ ----------------
  function toggleAdmin() {
    if (!state.employee.is_admin) return;
    state.isAdminView = !state.isAdminView;
    updateAdminBadge();
    applyAdminClass();
    renderCalendar();
    renderWishes();
    renderRequests();
    if (!state.isAdminView) {
      const active = document.querySelector(".tab-content.active");
      if (active?.id === "tab5") switchTab("tab1");
    }
    refreshIcons();
  }

  function updateAdminBadge() {
    const badge = document.getElementById("headerBadge");
    const text = document.getElementById("headerBadgeText");
    if (!badge || !text) return;
    if (state.isAdminView) {
      badge.classList.add("admin-on");
      text.innerHTML = `<i data-lucide="shield-check"></i> АДМИН`;
    } else {
      badge.classList.remove("admin-on");
      text.innerHTML = `<i data-lucide="shield-check"></i> ПВЗ`;
    }
    refreshIcons();
  }

  function applyAdminClass() {
    document.getElementById("app").classList.toggle("admin-mode", state.isAdminView);
  }

  // ---------------- МЕСЯЦ / РЫНОК ----------------
  async function changeMonth(delta) {
    clearSpot();
    const target = new Date(state.year, state.month + delta, 1);
    state.year = target.getFullYear();
    state.month = target.getMonth();
    const req = (changeMonth._n = (changeMonth._n || 0) + 1);
    updateMonthLabel();

    if (!state.demo) {
      try {
        const shifts = await Api.getShiftsForMonth(state.year, state.month);
        const overlaps = state.employee.is_admin ? await Api.getShiftOverlaps(state.year, state.month) : [];
        const bf = state.employee.is_admin ? await Api.getBonusesFines(state.year, state.month) : [];
        if (req !== changeMonth._n) return; // пока грузили, нажали ещё раз — этот ответ устарел
        const wish = await loadWishData();
        let acc = [];
        try { acc = await Api.getAcceptance(state.year, state.month); } catch (e) { console.warn("Приёмка не загрузилась:", e); }
        let paid = [];
        try { if (state.employee.is_admin) paid = await Api.getPayouts(state.year, state.month); } catch (e) { console.warn("Выдачи не загрузились:", e); }
        if (req !== changeMonth._n) return;
        state.payouts = paid;
        state.acceptance = acc;
        state.shifts = shifts;
        state.overlaps = overlaps;
        state.bonusesFines = bf;
        state.wishEnabled = wish.enabled;
        state.wishes = wish.wishes;
      } catch (e) {
        if (req === changeMonth._n) toast("🚫 " + e.message);
        return;
      }
    }

    renderCalendar();
    renderWishes();
    renderMyShifts();
    renderRequests();
    renderProfile();
    renderManagement();
    refreshIcons();
  }

  function updateMonthLabel() {
    const daysInMonth = new Date(state.year, state.month + 1, 0).getDate();
    const label = `${MONTHS[state.month]} ${state.year} <span>• ${daysInMonth} дней</span>`;
    const l1 = document.getElementById("monthLabel");
    const l2 = document.getElementById("monthLabel2");
    if (l1) l1.innerHTML = label;
    if (l2) l2.innerHTML = label;
    const adminLabel = document.getElementById("adminMonthLabel");
    if (adminLabel) adminLabel.textContent = `${MONTHS[state.month]} ${state.year}`;
  }

  // Умный старт — только для сотрудников; админы и начальники видят календарь как раньше (всё развёрнуто).
  // Стартовое состояние календаря: все карточки ПВЗ свёрнуты, раскрыты только «мои» —
  // где у человека смена сегодня и где ближайшая. Возвращает площадку для открытой вкладки:
  // сегодняшняя смена главнее ближайшей; нет будущих смен — где больше смен в месяце; иначе WB.
  function applyCalendarDefaults() {
    const mp = new Map(state.pvz.map((p) => [p.id, p.marketplace === "ozon" ? "ozon" : "wb"]));
    const today = ShiftClock.today();
    const mine = state.shifts.filter((s) => s.employee_id === state.employee.id && mp.has(s.pvz_id));
    const todayShifts = mine.filter((s) => s.shift_date === today);
    const nearest = (state.next?.list || []).find((s) => mp.has(s.pvz_id));

    state.pvz.forEach((p) => { state.calFolded[p.id] = true; });
    [...todayShifts, nearest].filter(Boolean).forEach((s) => { state.calFolded[s.pvz_id] = false; });

    const lead = todayShifts[0] || nearest;
    if (lead) return mp.get(lead.pvz_id);
    const ozon = mine.filter((s) => mp.get(s.pvz_id) === "ozon").length;
    return ozon > mine.length - ozon ? "ozon" : "wb";
  }

  function switchMarket(market) {
    clearSpot();
    state.market = market;
    document.querySelectorAll(".market-btn").forEach((btn) => {
      btn.className = "market-btn";
      if (btn.dataset.market === market) btn.classList.add(market === "wb" ? "active-wb" : "active-ozon");
    });
    renderCalendar();
  }

  // ---------------- КАЛЕНДАРЬ ----------------
  // «Показать смену»: открываем нужный месяц и площадку, подсвечиваем день и пишем сверху, чья это смена.
  // Подсветка держится, пока не нажали крестик, не ушли с календаря или не перелистнули месяц / площадку.
  async function showInCalendar(shift, emp) {
    const pvz = state.pvz.find((p) => p.id === shift.pvz_id);
    const [y, m] = shift.shift_date.split("-").map(Number);
    closeModal();
    switchTab("tab1");
    const delta = (y - state.year) * 12 + (m - 1 - state.month);
    if (delta) await changeMonth(delta);
    if (state.year !== y || state.month !== m - 1) return; // пока грузили, перелистнули дальше
    if (pvz) { state.calFolded[pvz.id] = false; switchMarket(pvz.marketplace); }
    state.spot = {
      date: shift.shift_date, pvzId: shift.pvz_id,
      text: `<b>${escapeHtml(fullName(emp))}</b>: ${dayLabel(shift.shift_date)}<br>${escapeHtml(pvz?.name || "—")} · ${shiftTimeLabel(shift)}`,
    };
    applySpot(true);
  }

  function applySpot(scroll) {
    const bar = document.getElementById("spotBar");
    if (!bar) return;
    document.querySelectorAll("#calendarContainer .pc-day.spot").forEach((c) => c.classList.remove("spot"));
    const spot = state.spot;
    bar.style.display = spot ? "" : "none";
    if (!spot) return;
    document.getElementById("spotText").innerHTML = spot.text;
    const cell = document.querySelector(`#calendarContainer .pc-day[data-pvz="${spot.pvzId}"][data-date="${spot.date}"]`);
    cell?.classList.add("spot");
    if (scroll) cell?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function clearSpot() {
    if (!state.spot) return;
    state.spot = null;
    applySpot();
  }

  function shiftsForPvzAndDay(pvzId, day) {
    const dStr = dateStrFor(state.year, state.month, day);
    return state.shifts
      .filter((s) => s.pvz_id === pvzId && s.shift_date === dStr)
      .sort((a, b) => a.start_time.localeCompare(b.start_time));
  }

  // ---------------- ДНИ РОЖДЕНИЯ ----------------
  const BIRTHDAY_GREETINGS = [
    "{name}, с днём рождения! 🎉 Пусть смен будет ровно столько, сколько нужно, а выходные — длинными и тёплыми.",
    "С днём рождения, {name}! 🥳 Желаем лёгких смен, благодарных клиентов и ни одной потерянной посылки.",
    "{name}, поздравляем! 🎂 Пусть день будет лёгким, а настроение — отличным.",
    "С днём рождения, {name}! 🎁 Побольше радости, поменьше очередей.",
    "{name}, с праздником! 🎈 Пусть всё получается, а зарплата радует.",
    "С днём рождения, {name}! ✨ Здоровья, хорошего настроения и приятных сюрпризов.",
    "{name}, с днём рождения! 🍰 Пусть этот год будет лучше предыдущего.",
    "Поздравляем, {name}! 🎊 Пусть сбываются планы и хватает на все мечты.",
  ];

  function isBirthdayOn(emp, date) {
    if (!emp || !emp.birth_day || !emp.birth_month) return false;
    const d = date.getDate(), m = date.getMonth() + 1, y = date.getFullYear();
    if (emp.birth_day === d && emp.birth_month === m) return true;
    // 29 февраля в невисокосный год отмечаем 28-го
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    return emp.birth_day === 29 && emp.birth_month === 2 && !leap && d === 28 && m === 2;
  }

  function fmtBirthday(emp) {
    return emp && emp.birth_day && emp.birth_month
      ? `${String(emp.birth_day).padStart(2, "0")}.${String(emp.birth_month).padStart(2, "0")}`
      : "";
  }

  // Именинник при открытии приложения видит поздравление (один раз в день)
  function maybeShowBirthdayGreeting() {
    const me = state.employee;
    if (state.demo || !isBirthdayOn(me, new Date())) return;
    const todayKey = new Date().toISOString().slice(0, 10);
    try {
      if (localStorage.getItem("bdGreeted") === todayKey) return;
      localStorage.setItem("bdGreeted", todayKey);
    } catch (_) { /* без хранилища покажем при каждом открытии — не страшно */ }
    const first = String(me.full_name || "").trim().split(/\s+/)[0] || "";
    const text = BIRTHDAY_GREETINGS[Math.floor(Math.random() * BIRTHDAY_GREETINGS.length)].replace("{name}", first);
    openModal("С днём рождения! 🎂", `<p style="font-size:16px; line-height:1.55; text-align:center; margin:6px 0 4px;">${escapeHtml(text)}</p>`, null);
  }

  // Открытка именинника: оформление выбирается «случайно», но одно и то же в течение дня
  const BDAY_CARDS = 6;
  function bdayCardHtml(bdays, date) {
    const names = bdays.map((e) => e.full_name).join(",");
    let seed = date.getDate() * 31 + date.getMonth() * 7;
    for (let i = 0; i < names.length; i++) seed = (seed * 33 + names.charCodeAt(i)) % 100003;
    const n = (seed % BDAY_CARDS) + 1;
    const many = bdays.length > 1;
    return `<div class="bday-card bd-${n}" style="margin-top:6px;">
      <div class="bd-title">С днём рождения!</div>
      <div class="bd-text">${bdays.map((e) => escapeHtml(fullName(e))).join(", ")} ${many ? "отмечают" : "отмечает"} день рождения</div>
    </div>`;
  }

  function renderTodaySummary() {
    const el = document.getElementById("todaySummary");
    if (!el) return;
    const today = new Date();
    const isCurrentMonth = today.getMonth() === state.month && today.getFullYear() === state.year;
    if (state.demo || !isCurrentMonth) { el.style.display = "none"; return; }

    const todayStr = dateStrFor(state.year, state.month, today.getDate());
    const todayShifts = state.shifts
      .filter((s) => s.shift_date === todayStr && s.employee_id)
      .sort((a, b) => a.start_time.localeCompare(b.start_time));

    const bdays = state.employees.filter((e) => e.is_active !== false && isBirthdayOn(e, today));
    if (todayShifts.length === 0 && bdays.length === 0) { el.style.display = "none"; return; }
    const bdayHtml = bdays.length ? bdayCardHtml(bdays, today) : "";
    if (todayShifts.length === 0) {
      el.style.display = "block";
      el.innerHTML = bdayHtml;
      return;
    }

    // по умолчанию свёрнуто, не запоминается между перезаходами
    if (typeof renderTodaySummary._collapsed === "undefined") renderTodaySummary._collapsed = true;
    const isCollapsed = renderTodaySummary._collapsed;

    // группируем по пунктам выдачи; внутри пункта люди идут по времени начала смены
    const personRow = (s) => {
      const emp = state.employees.find((e) => e.id === s.employee_id);
      const name = fullName(emp) || fullName(s.employees) || "—";
      const tgUsername = safeUser(emp?.tg_username || s.employees?.tg_username || "");
      const phase = ShiftClock.state(s).phase;
      const ava = emp ? avatarInnerHtml(emp, emp.avatar_emoji || name[0] || "?") : `<span>${escapeHtml(name[0] || "?")}</span>`;
      return `<div class="tw-row${phase === "over" ? " done" : ""}"${emp ? ` onclick="App.goToEmployee('${emp.id}')"` : ""}>
        <span class="tw-ava" style="background:${colorForName(name)}">${ava}</span>
        <span class="tw-main">
          <span class="tw-name">${escapeHtml(name) + markHtml(s)}${phase === "going" ? `<span class="tw-live" title="Сейчас на смене"></span>` : ""}</span>
          <span class="tw-time">${ico("clock")}${shiftTimeLabel(s)}</span>
        </span>
        ${tgUsername ? `<button type="button" class="tw-chat" onclick="event.stopPropagation(); App.openChat('${tgUsername}')" aria-label="Написать">${ico("message-circle")}</button>` : ""}
      </div>`;
    };

    // сначала все ПВЗ Wildberries, потом Ozon; внутри маркетплейса — порядок как в календаре
    const groups = [];
    ["wb", "ozon"].forEach((mp) => {
      state.pvz.filter((p) => p.marketplace === mp).forEach((p) => {
        const list = todayShifts.filter((s) => s.pvz_id === p.id);
        if (list.length) groups.push({ pvz: p, list });
      });
    });
    // смены на ПВЗ, которых нет в списке (например, отключённый) — отдельной группой в конце
    const knownIds = new Set(state.pvz.map((p) => p.id));
    const orphans = todayShifts.filter((s) => !knownIds.has(s.pvz_id));
    if (orphans.length) groups.push({ pvz: null, list: orphans });

    const peopleRows = groups.map(({ pvz, list }) => {
      const color = pvz?.color || "#8e8e93";
      const title = pvz ? pvz.name : "Другой пункт";
      return `<section class="tw-card ${pvz ? "ns-" + pvz.marketplace : ""}" style="--pvz:${color};">
        <header class="tw-head">
          <span class="pc-dot"></span><span class="tw-title">${escapeHtml(title)}</span>
          ${pvz ? `<span class="ns-chip">${pvz.marketplace === "ozon" ? "Ozon" : "WB"}</span>` : ""}
          <span class="tw-count">${list.length}</span>
        </header>
        ${list.map(personRow).join("")}
      </section>`;
    }).join("");

    el.style.display = "block";
    el.innerHTML = `
      <div class="collapsible-header" style="margin-bottom:0;" onclick="App.toggleTodaySummary()">
        <div style="font-weight:700; font-size:13px; color:var(--accent-contrast);">
          <i data-lucide="map-pin"></i> Сегодня работают <span class="tw-total">${todayShifts.length}</span>
        </div>
        <span class="collapsible-arrow ${isCollapsed ? "collapsed" : ""}" id="todaySummaryArrow" style="font-size:12px; color:var(--accent-contrast); transition: transform 0.2s;"><i data-lucide="chevron-down"></i></span>
      </div>
      ${bdayHtml}
      <div id="todaySummaryBody" style="margin-top:6px; ${isCollapsed ? "display:none;" : ""}">
        ${peopleRows}
      </div>
    `;
    refreshIcons();
  }

  function toggleTodaySummary() {
    renderTodaySummary._collapsed = !renderTodaySummary._collapsed;
    const body = document.getElementById("todaySummaryBody");
    const arrow = document.getElementById("todaySummaryArrow");
    if (body) body.style.display = renderTodaySummary._collapsed ? "none" : "block";
    if (arrow) arrow.classList.toggle("collapsed", renderTodaySummary._collapsed);
  }

  // «9:00» → «9», «9:30» → «9:30» (короткая запись часов для ячейки)
  function hmShort(t) {
    const [h, m] = String(t || "").slice(0, 5).split(":");
    return m && m !== "00" ? `${Number(h)}:${m}` : `${Number(h)}`;
  }
  function hmToMin(t) {
    const [h, m] = String(t || "").slice(0, 5).split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  // Подпись смены в ячейке календаря: у полной смены её нет, иначе «с 15», «до 15», «9–15» или «2ч»
  function shiftCellTime(s, pvz) {
    if (s.no_time) return "";
    if (s.duration_minutes) return fmtDuration(s.duration_minutes).replace(/ ч/g, "ч").replace(/ мин/g, "м");
    const open = String(pvz.default_start_time || "09:00").slice(0, 5);
    const close = String(pvz.default_end_time || "21:00").slice(0, 5);
    const st = String(s.start_time).slice(0, 5), en = String(s.end_time).slice(0, 5);
    const atOpen = st === open, atClose = en === close;
    if (atOpen && atClose) return "";
    if (atOpen) return `до ${hmShort(en)}`;
    if (atClose) return `с ${hmShort(st)}`;
    return `${hmShort(st)}–${hmShort(en)}`;
  }

  // Закрыт ли день людьми от открытия до закрытия ПВЗ. Короткие смены «на 2 ч» без точного времени не считаем.
  function dayCoverage(dayShifts, pvz) {
    const open = hmToMin(pvz.default_start_time || "09:00");
    const close = hmToMin(pvz.default_end_time || "21:00");
    const iv = dayShifts
      .filter((s) => s.employee_id && !s.duration_minutes && Pay.isWorked(s))
      .map((s) => [hmToMin(s.start_time), hmToMin(s.end_time)])
      .sort((a, b) => a[0] - b[0]);
    if (!iv.length) return "none";
    let cur = open;
    for (const [a, b] of iv) {
      if (a > cur) return "part";
      cur = Math.max(cur, b);
    }
    return cur >= close ? "full" : "part";
  }

  // ---- Пересечения смен: один человек в одно время на разных ПВЗ (список считает база, shift_overlaps) ----
  function clashShiftIds() {
    if (clashShiftIds._src !== state.overlaps) {
      clashShiftIds._src = state.overlaps;
      clashShiftIds._set = new Set(state.overlaps.flatMap((o) => [o.a_id, o.b_id]));
    }
    return clashShiftIds._set;
  }

  function clashBannerHtml() {
    const n = state.overlaps.length;
    if (!state.isAdminView || !n) return "";
    return `<button type="button" class="clash-banner" onclick="App.openClashesModal()">⚠ Пересечения смен: ${n}<span>один человек на двух ПВЗ сразу</span></button>`;
  }

  function openClashesModal() {
    const hm = (t) => String(t).slice(0, 5);
    const rows = state.overlaps.map((o) => {
      const [, m, d] = o.shift_date.split("-").map(Number);
      return `<div class="clash-row"><b>${escapeHtml(o.employee_name)}</b>, ${d} ${MONTHS_GEN[m - 1]}
        <div>${escapeHtml(o.a_pvz)} ${hm(o.a_start)}–${hm(o.a_end)}</div>
        <div>${escapeHtml(o.b_pvz)} ${hm(o.b_start)}–${hm(o.b_end)}</div></div>`;
    }).join("");
    openModal(`Пересечения: ${MONTHS[state.month].toLowerCase()}`, rows || `<div class="center-msg">Пересечений нет 👍</div>`);
  }

  function calShiftHtml(shift, pvz) {
    const t = shiftCellTime(shift, pvz);
    const time = t ? `<em>${escapeHtml(t)}</em>` : "";
    if (shift.employee_id) {
      const isMine = shift.employee_id === state.employee.id;
      const empName = shift.employees?.full_name || "?";
      const clash = state.isAdminView && clashShiftIds().has(shift.id);
      return `<span class="pc-sh ${isMine ? "mine" : ""} ${clash ? "clash" : ""} ${shift.status === "tentative" ? "maybe" : ""}" style="--pc:${colorForName(empName)};"><b class="name-chip">${escapeHtml(empName) + markHtml(shift)}</b>${time}</span>`;
    }
    const act = shift.status === "pending" && state.isAdminView
      ? `App.openShiftRequestsModal('${shift.id}')`
      : `App.openApplyModal('${shift.id}')`;
    const cls = shift.status === "pending" ? "pc-wait" : "pc-free";
    const label = shift.status === "pending" ? `<b class="name-chip">отклик</b>` : `<b>+</b>`; // слово подгоняется по ширине, как имена
    return `<button type="button" class="pc-sh ${cls}" onclick="event.stopPropagation(); ${act}">${label}${time}</button>`;
  }

  function renderCalendar() {
    const container = document.getElementById("calendarContainer");
    if (!container) return;

    renderTodaySummary();

    const switcher = document.getElementById("marketSwitcher");
    if (switcher) switcher.style.display = "flex";

    if (state.demo) {
      container.innerHTML = `<div class="center-msg">Подключите Supabase (config.js), чтобы увидеть реальный график.</div>`;
      refreshIcons();
      return;
    }

    const pvzList = state.pvz.filter((p) => p.marketplace === state.market);

    const daysInMonth = new Date(state.year, state.month + 1, 0).getDate();
    const firstDay = new Date(state.year, state.month, 1).getDay();
    const startOffset = firstDay === 0 ? 6 : firstDay - 1;
    const today = new Date();
    const todayStr = dateStrFor(today.getFullYear(), today.getMonth(), today.getDate());

    const bgClass = state.isAdminView ? `calendar-wrapper bg-${state.market}` : "calendar-wrapper";
    let html = `${clashBannerHtml()}<div class="${bgClass}">`;

    if (pvzList.length === 0) {
      html += `<div class="center-msg">Нет ПВЗ для отображения</div>`;
    }

    pvzList.forEach((pvz) => {
      const days = [];
      for (let d = 1; d <= daysInMonth; d++) days.push(shiftsForPvzAndDay(pvz.id, d));
      // пустой день считаем «дырой» только если график на месяц уже начали составлять
      const monthStarted = days.some((x) => x.length > 0);

      let totalShifts = 0, totalAmount = 0, mineCount = 0, closedDays = 0;
      let cells = "";
      for (let i = 0; i < startOffset; i++) cells += `<div class="pc-day empty"></div>`;

      for (let d = 1; d <= daysInMonth; d++) {
        const dayShifts = days[d - 1];
        const dStr = dateStrFor(state.year, state.month, d);
        const upcoming = dStr >= todayStr;

        // статистика считается по ВСЕМ сменам дня, а не только по видимым
        dayShifts.forEach((s) => {
          if (!s.employee_id || !Pay.isWorked(s)) return;
          totalShifts++;
          totalAmount += shiftAmount(s, pvz);
          if (s.employee_id === state.employee.id) mineCount++;
        });

        const cover = dayCoverage(dayShifts, pvz);
        if (cover === "full") closedDays++;

        const cls = ["pc-day"];
        if (dStr === todayStr) cls.push("today");
        if (upcoming && monthStarted && dayShifts.length === 0) cls.push("gap");
        else if (upcoming && cover === "part") cls.push("part");

        const cellClick = state.isAdminView
          ? `App.openDayShiftsModal('${pvz.id}', ${d})`
          : `App.openDayViewModal('${pvz.id}', ${d})`;
        cells += `<div class="${cls.join(" ")}" data-pvz="${pvz.id}" data-date="${dStr}" onclick="${cellClick}"><span class="pc-n">${d}</span>`;
        dayShifts.slice(0, MAX_SHIFTS_PER_DAY).forEach((s) => { cells += calShiftHtml(s, pvz); });
        if (dayShifts.length > MAX_SHIFTS_PER_DAY) cells += `<span class="pc-more">+${dayShifts.length - MAX_SHIFTS_PER_DAY}</span>`;
        cells += `</div>`;
      }

      const market = pvz.marketplace === "ozon" ? "ozon" : "wb";
      const stats = state.isAdminView
        ? `<span class="ns-chip">${totalShifts} ${plural(totalShifts, "смена", "смены", "смен")}</span><span class="ns-chip pc-gold">${fmtRub(totalAmount)}</span>`
        : (mineCount ? `<span class="ns-chip pc-gold">Мои смены: ${mineCount}</span>` : "");
      const pct = Math.round((closedDays / daysInMonth) * 100);

      html += `<section class="pc-card ns-${market} ${state.calFolded[pvz.id] ? "folded" : ""}" data-pvz="${pvz.id}" style="--pvz:${pvz.color};">
        <header class="pc-head" onclick="App.toggleCalCard('${pvz.id}')">
          <span class="pc-name"><i class="pc-dot"></i>${escapeHtml(pvz.name)}</span>
          <span class="pc-head-r"><span class="ns-chip">${market === "ozon" ? "Ozon" : "WB"}</span><span class="pc-arrow"><i data-lucide="chevron-down"></i></span></span>
        </header>
        ${stats ? `<div class="pc-stats">${stats}</div>` : ""}
        <div class="pc-body">
          <div class="pc-scrollwrap">
            <div class="pc-scroll" data-pvz="${pvz.id}"><div class="pc-cols">
              <div class="pc-wd">${WD_SHORT.map((w) => `<span>${w}</span>`).join("")}</div>
              <div class="pc-grid">${cells}</div>
            </div></div>
            <span class="pc-more-arrow" aria-hidden="true"><i data-lucide="chevron-right"></i></span>
          </div>
          <div class="pc-foot"><span>Закрыто людьми</span><div class="pc-bar"><span style="width:${pct}%"></span></div><span>${closedDays} из ${daysInMonth}</span></div>
        </div>
      </section>`;
    });

    html += `</div>`;
    container.innerHTML = html;
    refreshIcons();
    syncCalScroll();
    applySpot();
    fitChipNames();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitChipNames);
  }

  // Календарь шире экрана: колонки одинаковой ширины, лишнее пролистывается вправо внутри карточки.
  // Положение прокрутки запоминаем по ПВЗ, чтобы перерисовка (после правки смены и т. п.) его не сбрасывала.
  function updateScrollHint(el) {
    el.classList.toggle("more", el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }
  function syncCalScroll() {
    document.querySelectorAll("#calendarContainer .pc-scroll").forEach((el) => {
      el.scrollLeft = state.calScroll[el.dataset.pvz] || 0;
      updateScrollHint(el);
    });
  }
  // scroll не всплывает, поэтому слушаем на фазе перехвата, один раз на всё приложение
  document.addEventListener("scroll", (e) => {
    const el = e.target;
    if (!el.classList || !el.classList.contains("pc-scroll")) return;
    state.calScroll[el.dataset.pvz] = el.scrollLeft;
    updateScrollHint(el);
  }, { capture: true, passive: true });

  // Сворачивает карточку ПВЗ до шапки; состояние держится, пока приложение открыто
  function toggleCalCard(pvzId) {
    state.calFolded[pvzId] = !state.calFolded[pvzId];
    document.querySelector(`#calendarContainer .pc-card[data-pvz="${pvzId}"]`)?.classList.toggle("folded", state.calFolded[pvzId]);
    syncCalScroll();
    fitChipNames(); // у скрытой карточки ширина ячеек была нулевой, пересчитываем после раскрытия
  }

  // Подгоняет размер каждого имени в календаре: самый крупный шрифт, при котором имя помещается
  // в ячейку целиком, без обрезки. Чем мельче шрифт, тем он тоньше и плотнее, чтобы читался.
  // Не влезло даже мелким: имя из нескольких слов переносится по пробелам, а длинное слово
  // продолжает уменьшаться до крайнего предела (CHIP_FS_FLOOR), но никогда не рвётся посреди слова.
  const CHIP_FS_MAX = 12, CHIP_FS_MIN = 7, CHIP_FS_FLOOR = 5;
  function chipNeed(c, fs) {
    c.style.fontSize = fs + "px";
    c.style.fontWeight = fs < 7.5 ? "500" : fs < 9 ? "600" : "";
    c.style.letterSpacing = fs < 7.5 ? "-0.3px" : fs < 9 ? "-0.2px" : "";
    c.style.width = "max-content";
    const w = c.getBoundingClientRect().width;
    c.style.width = "";
    return w;
  }
  function fitChipNames() {
    document.querySelectorAll(".pc-grid .name-chip").forEach((c) => {
      const avail = c.parentElement ? c.parentElement.clientWidth - 2 : 0; // 1px отступа с каждой стороны
      if (avail <= 0) return;
      c.classList.remove("wrap");
      const need10 = chipNeed(c, 10);
      if (need10 <= 0) return;
      let fs = Math.max(CHIP_FS_FLOOR, Math.min(CHIP_FS_MAX, Math.floor(10 * (avail / need10) * 0.96 * 2) / 2));
      // проверка по факту: если всё равно не влезает (шрифт, округления), уменьшаем шагами
      let guard = 40;
      while (fs > CHIP_FS_FLOOR && chipNeed(c, fs) > avail && guard-- > 0) fs -= 0.5;
      chipNeed(c, fs);
      if (fs < CHIP_FS_MIN && /\s/.test(c.textContent.trim())) {
        c.style.fontSize = ""; c.style.fontWeight = ""; c.style.letterSpacing = "";
        c.classList.add("wrap"); // «Анастасия М» → две строки по пробелу
      }
    });
  }
  let chipFitTimer = null;
  window.addEventListener("resize", () => { clearTimeout(chipFitTimer); chipFitTimer = setTimeout(fitChipNames, 150); });
  // смена темы меняет отступы карточек и ширину ячеек: подгоняем имена заново
  new MutationObserver(() => { clearTimeout(chipFitTimer); chipFitTimer = setTimeout(fitChipNames, 150); })
    .observe(document.body, { attributes: true, attributeFilter: ["class"] });


  // ---------------- ПОЖЕЛАНИЯ ПО ГРАФИКУ ----------------
  // Админ включает приём пожеланий на месяц тумблером; сотрудник отмечает дни
  // (весь день / с часа / другие часы / нужен выходной) и пишет комментарий.
  // days: { "5": {t:"full"}, "6": {t:"from", from:"17:00"}, "7": {t:"range", from:"12:00", to:"18:00"}, "8": {t:"off"} }
  function wishMonthKey() { return `${state.year}-${pad2(state.month + 1)}-01`; }

  // грузит данные без записи в state (для защиты от гонки при переключении месяца);
  // если таблицы ещё не созданы — приложение продолжает работать без пожеланий
  async function loadWishData() {
    const key = wishMonthKey();
    try {
      const [enabled, wishes] = await Promise.all([Api.getWishMonth(key), Api.getWishes(key)]);
      return { enabled, wishes };
    } catch (e) {
      console.warn("Пожелания не загрузились:", e);
      return { enabled: false, wishes: [] };
    }
  }

  async function reloadWishes() {
    if (state.demo) return;
    const d = await loadWishData();
    state.wishEnabled = d.enabled;
    state.wishes = d.wishes;
  }

  function myWish() {
    return state.wishes.find((w) => w.employee_id === state.employee.id) || null;
  }

  function sortedDayKeys(days) {
    return Object.keys(days || {}).map(Number).sort((a, b) => a - b);
  }

  // сводка для карточки админа: группирует дни по типу и времени
  function wishSummaryRows(days) {
    const full = [], off = [], from = {}, range = [];
    for (const d of sortedDayKeys(days)) {
      const e = days[d];
      if (e.t === "full") full.push(d);
      else if (e.t === "off") off.push(d);
      else if (e.t === "from") (from[e.from] ??= []).push(d);
      else if (e.t === "range") range.push(`${d} (${e.from}–${e.to})`);
    }
    const rows = [];
    if (full.length) rows.push({ icon: "circle-check", label: "Полные дни", value: full.join(", ") });
    Object.keys(from).sort().forEach((t) => rows.push({ icon: "clock", label: `С ${t}`, value: from[t].join(", ") }));
    if (range.length) rows.push({ icon: "timer", label: "Другие часы", value: range.join(", ") });
    if (off.length) rows.push({ icon: "calendar-x", label: "Нужен выходной", value: off.join(", ") });
    return rows;
  }

  function renderWishes() {
    const c = document.getElementById("wishesContainer");
    if (!c) return;
    if (state.demo || !state.employee) { c.innerHTML = ""; return; }

    const monthName = MONTHS[state.month];

    // ----- админ: сворачиваемый блок с тумблером и списком -----
    if (state.employee.is_admin && state.isAdminView) {
      const cards = state.wishes.map((w) => {
        const rows = wishSummaryRows(w.days).map((r) =>
          `<div class="wish-row"><span class="wish-ico t-${r.icon}">${ico(r.icon)}</span><span><b>${escapeHtml(r.label)}:</b> ${escapeHtml(r.value)}</span></div>`
        ).join("");
        return `<div class="wish-card">
          <div class="wish-card-head">
            <div class="wish-name">${escapeHtml(fullName(w.employees) || "Сотрудник")}</div>
            <button class="wish-del" onclick="App.deleteWishConfirm('${w.id}')"><i data-lucide="trash-2"></i> Удалить</button>
          </div>
          ${rows || `<div class="wish-row" style="color:var(--text-secondary);">Дни не отмечены</div>`}
          ${w.comment ? `<div class="wish-comment">${ico("message-square")} ${escapeHtml(w.comment)}</div>` : ""}
        </div>`;
      }).join("");

      c.innerHTML = `<div class="wish-admin">
        <div class="collapsible-header" onclick="App.toggleWishBlock()">
          <span><i data-lucide="message-square"></i> Пожелания по графику${state.wishes.length ? ` · ${state.wishes.length}` : ""}</span>
          <span class="collapsible-arrow ${state.wishOpen ? "" : "collapsed"}"><i data-lucide="chevron-down"></i></span>
        </div>
        <div class="collapsible-body ${state.wishOpen ? "" : "collapsed"}">
          <div class="wish-switch-row">
            <div>
              <div style="font-weight:600; font-size:13px;">Приём пожеланий на ${escapeHtml(monthName)}</div>
              <div style="font-size:11px; color:var(--text-secondary);">${state.wishEnabled ? "Включён — сотрудники могут отправлять и менять" : "Выключен — сотрудники видят кнопку, но отправить не могут"}</div>
            </div>
            <div class="switch-small ${state.wishEnabled ? "active" : ""}" onclick="App.toggleWishMonth()"></div>
          </div>
          ${cards || emptyState(state.wishEnabled
            ? { icon: "message-square", title: "Пожеланий пока нет", text: `Сотрудники ещё не прислали пожелания на ${monthName.toLowerCase()}` }
            : { icon: "message-square-off", title: "Приём выключен", text: "Сотрудники не могут отправлять пожелания", action: { label: "Включить приём", icon: "toggle-right", onclick: "App.toggleWishMonth()" } })}
          ${state.wishes.length > 1 ? `<button class="wish-clear-all" onclick="App.deleteAllWishesConfirm()"><i data-lucide="trash-2"></i> Очистить всё за ${escapeHtml(monthName)}</button>` : ""}
        </div>
      </div>`;
      refreshIcons();
      return;
    }

    // ----- сотрудник: кнопка всегда на месте, но работает только при включённом приёме -----
    const mine = myWish();
    const cnt = mine ? sortedDayKeys(mine.days).length : 0;
    let sub;
    if (!state.wishEnabled) sub = "Приём пока закрыт — откроется, когда админ начнёт составлять график";
    else if (mine) sub = `Отправлено: ${cnt ? cnt + " дн." : "комментарий"} · нажмите, чтобы изменить`;
    else sub = `Отметьте, когда можете работать в ${monthName.toLowerCase().replace(/ь$/, "е").replace(/й$/, "е").replace(/т$/, "те")}`;
    c.innerHTML = `<button class="wish-open-btn ${state.wishEnabled ? "" : "disabled"}" onclick="App.openWishModal()">
      <span class="wish-open-ico">${ico("pencil-line")}</span>
      <span class="wish-open-text"><b>Пожелания по графику</b><small>${escapeHtml(sub)}</small></span>
      <i data-lucide="${state.wishEnabled ? "chevron-right" : "lock"}"></i>
    </button>`;
    refreshIcons();
  }

  function toggleWishBlock() {
    state.wishOpen = !state.wishOpen;
    renderWishes();
  }

  async function toggleWishMonth() {
    const next = !state.wishEnabled;
    try {
      await Api.setWishMonthEnabled(wishMonthKey(), next);
      state.wishEnabled = next;
      toast(next ? "✅ Приём пожеланий включён" : "⏸ Приём пожеланий выключен");
      renderWishes();
    } catch (e) {
      toast("🚫 " + e.message);
    }
  }

  async function deleteWishConfirm(id) {
    const w = state.wishes.find((x) => x.id === id);
    if (!(await ask({ title: "Удалить пожелания?", text: fullName(w?.employees) || "Сотрудник" }))) return;
    try {
      await Api.deleteWish(id);
      state.wishes = state.wishes.filter((x) => x.id !== id);
      toast("🗑️ Удалено");
      renderWishes();
    } catch (e) {
      toast("🚫 " + e.message);
    }
  }

  async function deleteAllWishesConfirm() {
    if (!(await ask({ title: "Удалить все пожелания?", text: `За ${MONTHS[state.month].toLowerCase()}: ${state.wishes.length} шт.`, confirmLabel: "Удалить все" }))) return;
    try {
      await Api.deleteAllWishes(wishMonthKey());
      state.wishes = [];
      toast("🗑️ Все пожелания удалены");
      renderWishes();
    } catch (e) {
      toast("🚫 " + e.message);
    }
  }

  // ----- окно сотрудника -----
  let wd = null; // черновик: { days, comment, selected:Set, mode, fromTime, rangeFrom, rangeTo }

  function openWishModal() {
    if (!state.wishEnabled) return toast("Приём пожеланий сейчас закрыт — его включает админ");
    const mine = myWish();
    wd = {
      days: JSON.parse(JSON.stringify(mine?.days || {})),
      comment: mine?.comment || "",
      selected: new Set(),
      mode: null,
      fromTime: "17:00", rangeFrom: "12:00", rangeTo: "18:00",
    };
    document.getElementById("modalBox").classList.add("wide");
    openModal(`Пожелания · ${MONTHS[state.month]}`, `<div id="wishModalBody"></div>`, _wishSave);
    renderWishModal();
  }

  function renderWishModal() {
    const body = document.getElementById("wishModalBody");
    if (!body || !wd) return;
    const daysInMonth = new Date(state.year, state.month + 1, 0).getDate();
    const firstDay = new Date(state.year, state.month, 1).getDay();
    const startOffset = firstDay === 0 ? 6 : firstDay - 1;
    const MARK = { full: ico("circle-check"), from: ico("clock"), range: ico("timer"), off: ico("calendar-x") };

    let grid = WD_SHORT.map((w) => `<span class="wish-wd">${w}</span>`).join("");
    for (let i = 0; i < startOffset; i++) grid += `<span></span>`;
    for (let d = 1; d <= daysInMonth; d++) {
      const e = wd.days[d];
      const sel = wd.selected.has(d);
      grid += `<button type="button" class="wish-day ${sel ? "sel" : ""} ${e ? "t-" + e.t : ""}" onclick="App._wishToggleDay(${d})">
        <span class="n">${d}</span><span class="m">${e ? MARK[e.t] : ""}</span>
        ${e && (e.t === "from" || e.t === "range") ? `<span class="tm">${e.t === "from" ? "с " + e.from.slice(0, 2).replace(/^0/, "") : e.from.slice(0, 2).replace(/^0/, "") + "–" + e.to.slice(0, 2).replace(/^0/, "")}</span>` : ""}
      </button>`;
    }

    const n = wd.selected.size;
    const timeRow = wd.mode === "from"
      ? `<div class="wish-time-row"><span>с</span><input type="time" value="${wd.fromTime}" oninput="App._wishField('fromTime', this.value)"><button type="button" class="wish-apply" onclick="App._wishApply('from')">Применить</button></div>`
      : wd.mode === "range"
      ? `<div class="wish-time-row"><input type="time" value="${wd.rangeFrom}" oninput="App._wishField('rangeFrom', this.value)"><span>–</span><input type="time" value="${wd.rangeTo}" oninput="App._wishField('rangeTo', this.value)"><button type="button" class="wish-apply" onclick="App._wishApply('range')">Применить</button></div>`
      : "";

    body.innerHTML = `
      <div style="font-size:11px; color:var(--text-secondary); margin-bottom:6px;">Нажмите на дни (можно несколько), затем выберите, как вам удобно.</div>
      <div class="wish-grid">${grid}</div>
      <div class="wish-sel-row">
        <span>Выбрано: <b>${n}</b></span>
        <span>
          <a onclick="App._wishSelectAll()">все дни</a>
          ${n ? ` · <a onclick="App._wishClearSel()">сбросить выбор</a>` : ""}
        </span>
      </div>
      <div class="wish-types ${n ? "" : "off"}">
        <button type="button" onclick="App._wishApply('full')">${ico("circle-check")} Весь день</button>
        <button type="button" class="${wd.mode === "from" ? "on" : ""}" onclick="App._wishSetMode('from')">${ico("clock")} С часа</button>
        <button type="button" class="${wd.mode === "range" ? "on" : ""}" onclick="App._wishSetMode('range')">${ico("timer")} Другие часы</button>
        <button type="button" onclick="App._wishApply('off')">${ico("calendar-x")} Нужен выходной</button>
        <button type="button" class="clear" onclick="App._wishApply('clear')">${ico("x")} Убрать отметку</button>
      </div>
      ${timeRow}
      <label>Комментарий / пожелание</label>
      <textarea rows="3" maxlength="500" placeholder="Например: не больше двух смен подряд" oninput="App._wishField('comment', this.value)">${escapeHtml(wd.comment)}</textarea>
    `;
    refreshIcons();
  }

  function _wishToggleDay(d) {
    if (!wd) return;
    if (wd.selected.has(d)) wd.selected.delete(d); else wd.selected.add(d);
    renderWishModal();
  }

  function _wishSelectAll() {
    if (!wd) return;
    const n = new Date(state.year, state.month + 1, 0).getDate();
    for (let d = 1; d <= n; d++) wd.selected.add(d);
    renderWishModal();
  }

  function _wishClearSel() {
    if (!wd) return;
    wd.selected.clear();
    renderWishModal();
  }

  function _wishField(name, value) {
    if (wd) wd[name] = value; // без перерисовки, чтобы не сбивать ввод
  }

  function _wishSetMode(mode) {
    if (!wd) return;
    if (!wd.selected.size) return toast("Сначала выберите дни");
    wd.mode = wd.mode === mode ? null : mode;
    renderWishModal();
  }

  function _wishApply(type) {
    if (!wd) return;
    if (!wd.selected.size) return toast("Сначала выберите дни");
    let entry = null;
    if (type === "full") entry = { t: "full" };
    else if (type === "off") entry = { t: "off" };
    else if (type === "from") {
      if (!wd.fromTime) return toast("Укажите час");
      entry = { t: "from", from: wd.fromTime };
    } else if (type === "range") {
      if (!wd.rangeFrom || !wd.rangeTo || wd.rangeFrom >= wd.rangeTo) return toast("Начало должно быть раньше конца");
      entry = { t: "range", from: wd.rangeFrom, to: wd.rangeTo };
    }
    for (const d of wd.selected) {
      if (type === "clear") delete wd.days[d];
      else wd.days[d] = { ...entry };
    }
    wd.selected.clear();
    wd.mode = null;
    renderWishModal();
  }

  async function _wishSave() {
    if (!wd) return;
    const comment = (wd.comment || "").trim();
    if (!Object.keys(wd.days).length && !comment) return toast("Отметьте дни или напишите комментарий");
    try {
      await Api.saveMyWish(wishMonthKey(), wd.days, comment);
      toast("✅ Пожелания отправлены");
      await reloadWishes();
      renderWishes();
      closeModal();
    } catch (e) {
      toast("🚫 " + (e.code === "42501" ? "Приём пожеланий уже закрыт" : e.message));
    }
  }

  // ---------------- ОТКЛИК ----------------
  function openApplyModal(shiftId) {
    const shift = state.shifts.find((s) => s.id === shiftId);
    if (!shift) return;
    const fullLabel = `Полная смена (${shiftTimeLabel(shift)})`;

    openModal("Откликнуться на смену", `
      <div class="pay-type-toggle">
        <button type="button" class="active" onclick="App._setApplyMode('full', this)">Полная смена</button>
        <button type="button" onclick="App._setApplyMode('custom', this)">Другое время</button>
      </div>
      <input type="hidden" id="f_apply_mode" value="full">
      <div style="font-size:11px; color:var(--text-secondary); margin-top:6px;">${escapeHtml(fullLabel)}</div>
      <div id="f_apply_time_wrap" style="display:none; margin-top:8px;">
        ${timeChipsHtml(shift.start_time.slice(0, 5), shift.end_time.slice(0, 5), "f_apply_start", "f_apply_end")}
        <div class="time-pair">
          <div><label>Начало</label><input type="time" id="f_apply_start" value="${shift.start_time.slice(0,5)}"></div>
          <div><label>Конец</label><input type="time" id="f_apply_end" value="${shift.end_time.slice(0,5)}"></div>
        </div>
        <div style="font-size:10px; color:var(--text-secondary); margin-top:2px;">Можно указать любой промежуток внутри рабочего дня — например, только утро с ${shift.start_time.slice(0,5)} до 15:00, или помочь вечером.</div>
      </div>
    `, async () => {
      const mode = document.getElementById("f_apply_mode").value;
      const applyStart = mode === "custom" ? document.getElementById("f_apply_start").value : shift.start_time;
      const applyEnd = mode === "custom" ? document.getElementById("f_apply_end").value : shift.end_time;

      if (mode === "custom" && (!applyStart || !applyEnd || applyStart >= applyEnd)) {
        return toast("Начало должно быть раньше конца");
      }

      if (!(await confirmConflictOrCancel(state.employee.id, shift.shift_date, applyStart, applyEnd, shiftId, "откликнуться"))) return;

      try {
        if (mode === "custom") {
          await Api.applyForShift(shiftId, applyStart, applyEnd);
        } else {
          await Api.applyForShift(shiftId);
        }
        toast("✅ Заявка отправлена администратору");
        await reloadShifts();
        await reloadRequests();
        renderCalendar();
        renderMyShifts();
        closeModal();
      } catch (e) {
        toast("🚫 " + e.message);
      }
    });
  }

  function _setApplyMode(mode, btn) {
    document.getElementById("f_apply_mode").value = mode;
    btn.parentElement.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("f_apply_time_wrap").style.display = mode === "custom" ? "block" : "none";
  }

  // ---------------- РЕДАКТИРОВАНИЕ СМЕН ----------------
  function openDayViewModal(pvzId, day) {
    const pvz = state.pvz.find((p) => p.id === pvzId);
    const dayShifts = shiftsForPvzAndDay(pvzId, day);

    const rowsHtml = dayShifts.map((s) => {
      const timeLabel = shiftTimeLabel(s);
      if (s.employee_id) {
        const emp = state.employees.find((e) => e.id === s.employee_id);
        const user = safeUser(emp?.tg_username);
        return `<div class="day-shift-row" onclick="App.goToEmployee('${s.employee_id}')">
          <div class="left">${ico("user-round")}<span class="dsr-name">${escapeHtml(s.employees?.full_name || "—") + markHtml(s)}</span><span class="dsr-time">${timeLabel}</span></div>
          ${user ? `<button type="button" class="dsr-chat" onclick="event.stopPropagation(); App.openChat('${user}')" aria-label="Написать">${ico("message-circle")}</button>` : ""}
        </div>`;
      }
      if (s.status === "pending") {
        return `<div class="day-shift-row" onclick="App.closeModal(); App.openApplyModal('${s.id}')">
          <div class="left">${ico("hourglass")}<span class="dsr-name">Есть отклики</span><span class="dsr-time">${timeLabel}</span></div>
          <small class="dsr-hint">откликнуться</small>
        </div>`;
      }
      return `<div class="day-shift-row" onclick="App.closeModal(); App.openApplyModal('${s.id}')">
        <div class="left">${ico("circle-plus")}<span class="dsr-name">Свободно</span><span class="dsr-time">${timeLabel}</span></div>
        <small class="dsr-hint">откликнуться</small>
      </div>`;
    }).join("");

    openModal(`${pvz ? pvz.name : "ПВЗ"} • ${day} ${MONTHS[state.month].toLowerCase()}`, `
      <div style="font-weight:600; font-size:12px; margin-bottom:6px; color:var(--text);">Смены в этот день</div>
      ${rowsHtml || '<div class="center-msg">В этот день смен нет</div>'}
    `, null);
  }

  function openDayShiftsModal(pvzId, day) {
    const pvz = state.pvz.find((p) => p.id === pvzId);
    const dStr = dateStrFor(state.year, state.month, day);
    const dayShifts = shiftsForPvzAndDay(pvzId, day);

    const rowsHtml = dayShifts.map((s) => {
      let label, clickAttr;
      if (s.employee_id) {
        label = escapeHtml(s.employees?.full_name || "—") + markHtml(s);
        clickAttr = `App.openShiftForm('${pvzId}', '${dStr}', '${s.id}')`;
      } else if (s.status === "pending") {
        const cnt = state.requests.filter((r) => r.shift_id === s.id).length;
        label = `⏳ ${cnt} отклик(ов) — посмотреть`;
        clickAttr = `App.openShiftRequestsModal('${s.id}')`;
      } else {
        label = "🆓 Свободно";
        clickAttr = `App.openShiftForm('${pvzId}', '${dStr}', '${s.id}')`;
      }
      return `<div class="day-shift-row">
        <div class="left" onclick="${clickAttr}">${label} • ${shiftTimeLabel(s)}${answerNote(s)}</div>
        <button onclick="App.deleteShiftConfirm('${s.id}', '${pvzId}', ${day})" title="Удалить"><i data-lucide="trash-2"></i></button>
      </div>`;
    }).join("");

    openModal(`${pvz ? pvz.name : "ПВЗ"} • ${day} ${MONTHS[state.month].toLowerCase()}`, `
      <div id="dayShiftsList">${rowsHtml || '<div class="center-msg">Смен пока нет</div>'}</div>
      <button type="button" class="add-shift-btn" onclick="App.openShiftForm('${pvzId}', '${dStr}', null)"><i data-lucide="plus"></i> Добавить смену</button>
    `, null);
  }

  // Быстрые варианты времени: чипы заполняют поля «начало/конец», а сами поля остаются для ручного ввода.
  function timeChipsHtml(open, close, startId, endId) {
    const seen = new Set();
    const list = [["Вся смена", open, close], ["До 15", open, "15:00"], ["С 15", "15:00", close], ["С 17", "17:00", close]]
      .filter(([, a, b]) => a >= open && b <= close && a < b && !seen.has(a + b) && seen.add(a + b));
    return `<div class="time-chips" data-s="${startId}" data-e="${endId}">${list.map(([l, a, b]) =>
      `<button type="button" class="tchip" data-a="${a}" data-b="${b}" onclick="App._timePreset(this)">${l}</button>`).join("")}<span class="tchip-or">или своё время ниже</span></div>`;
  }
  function wireTimeChips() {
    document.querySelectorAll("#modalBox .time-chips").forEach((box) => {
      const s = document.getElementById(box.dataset.s), e = document.getElementById(box.dataset.e);
      if (!s || !e) return;
      const mark = () => box.querySelectorAll(".tchip").forEach((b) => b.classList.toggle("on", s.value === b.dataset.a && e.value === b.dataset.b));
      s.addEventListener("input", mark); e.addEventListener("input", mark); mark();
    });
  }
  function _timePreset(btn) {
    const box = btn.parentElement;
    const s = document.getElementById(box.dataset.s), e = document.getElementById(box.dataset.e);
    if (!s || !e) return;
    s.value = btn.dataset.a; e.value = btn.dataset.b;
    s.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function openShiftForm(pvzId, dStr, shiftId, presetEmployeeId, presetStart, resolveRequestId) {
    const shift = shiftId ? state.shifts.find((s) => s.id === shiftId) : null;
    const pvz = state.pvz.find((p) => p.id === pvzId);
    const [, , day] = dStr.split("-").map(Number);

    const startVal = shift?.start_time?.slice(0,5) || presetStart || pvz?.default_start_time?.slice(0,5) || "09:00";
    const endVal = shift?.end_time?.slice(0,5) || pvz?.default_end_time?.slice(0,5) || "21:00";
    const isShort = !!shift?.duration_minutes;
    const hoursVal = isShort ? shift.duration_minutes / 60 : 2;
    const autoAmount = Math.round(shiftAmount({ start_time: startVal, end_time: endVal, custom_amount: null, shift_date: dStr, duration_minutes: isShort ? shift.duration_minutes : null, no_time: !!shift?.no_time }, pvz));
    const hasCustom = shift?.custom_amount != null;
    const currentAmount = hasCustom ? Math.round(shift.custom_amount) : autoAmount;

    openModal(shiftId ? "Редактировать смену" : "Новая смена", `
      <label>Сотрудник</label>
      ${renderEmpPicker(shift?.employee_id || presetEmployeeId || "")}
      <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
        <input type="checkbox" id="f_short" style="width:auto; margin:0;" ${isShort ? "checked" : ""} onchange="App._toggleShort('${pvzId}')">
        <span>Короткая смена без точного времени (например, «2 ч»)</span>
      </label>
      <div id="f_time_block" style="${isShort ? "display:none;" : ""}">
        ${timeChipsHtml((pvz?.default_start_time || "09:00").slice(0, 5), (pvz?.default_end_time || "21:00").slice(0, 5), "f_start", "f_end")}
        <div class="time-pair">
          <div><label>Начало</label><input type="time" id="f_start" value="${startVal}" oninput="App._recalcAmount('${pvzId}')"></div>
          <div><label>Конец</label><input type="time" id="f_end" value="${endVal}" oninput="App._recalcAmount('${pvzId}')"></div>
        </div>
      </div>
      <div id="f_short_block" style="${isShort ? "" : "display:none;"}">
        <label>Сколько часов</label>
        <input type="number" id="f_hours" min="0.5" max="12" step="0.5" value="${hoursVal}" oninput="App._recalcAmount('${pvzId}')">
      </div>
      <label>Ставка за смену, ₽</label>
      <input type="number" id="f_amount" value="${currentAmount}" min="0" ${hasCustom ? 'data-touched="1"' : ""} oninput="this.dataset.touched='1'">
      <div style="font-size:10px; color:var(--text-secondary); margin-top:2px;">По умолчанию для этого времени: <span id="f_amount_auto" data-date="${dStr}">${autoAmount}</span> ₽</div>
    `, async () => {
      const employeeId = document.getElementById("f_emp_hidden").value || null;
      const isShortNow = document.getElementById("f_short").checked;
      let start = document.getElementById("f_start").value;
      let end = document.getElementById("f_end").value;
      let duration_minutes = null;
      if (isShortNow) {
        // без точного времени: в базу пишем условное время от открытия ПВЗ + длительность отдельно
        duration_minutes = Math.round(Number(String(document.getElementById("f_hours").value).replace(",", ".")) * 60);
        if (!(duration_minutes > 0 && duration_minutes <= 720)) return toast("Укажите длительность от 0.5 до 12 часов");
        start = (pvz?.default_start_time || "09:00").slice(0, 5);
        end = addMinutesToTime(start, duration_minutes);
      }
      const amountInput = document.getElementById("f_amount");
      const custom_amount = amountInput.dataset.touched === "1" ? Number(amountInput.value) : null;

      if (!start || !end || start >= end) return toast("Начало должно быть раньше конца");
      if (employeeId && !isShortNow && !(await confirmConflictOrCancel(employeeId, dStr, start, end, shiftId, "назначить"))) return;

      try {
        await Api.upsertShift({
          id: shiftId || undefined, pvz_id: pvzId, shift_date: dStr,
          start_time: start, end_time: end, employee_id: employeeId,
          status: employeeId ? "confirmed" : "free", custom_amount, duration_minutes,
        });
        if (resolveRequestId) await Api.markRequestApproved(resolveRequestId);
        toast("✅ Смена сохранена");
        await reloadShifts();
        await reloadRequests();
        renderCalendar();
        renderRequests();
        if (resolveRequestId) closeModal(); else openDayShiftsModal(pvzId, day);
      } catch (e) {
        toast("🚫 " + e.message);
      }
    }, shiftId ? {
      label: "Удалить",
      action: async () => {
        try {
          await Api.deleteShift(shiftId);
          toast("🗑️ Смена удалена");
          await reloadShifts();
          renderCalendar();
        } catch (e) { toast("🚫 " + e.message); }
      },
    } : null);
  }

  function _recalcAmount(pvzId) {
    const pvz = state.pvz.find((p) => p.id === pvzId);
    let start, end, dur = null;
    if (document.getElementById("f_short")?.checked) {
      dur = Math.round(Number(String(document.getElementById("f_hours")?.value).replace(",", ".")) * 60);
      if (!(dur > 0)) return;
      start = (pvz?.default_start_time || "09:00").slice(0, 5);
      end = addMinutesToTime(start, dur);
    } else {
      start = document.getElementById("f_start")?.value;
      end = document.getElementById("f_end")?.value;
      if (!start || !end) return;
    }
    const auto = Math.round(shiftAmount({ start_time: start, end_time: end, duration_minutes: dur, custom_amount: null, shift_date: document.getElementById("f_amount_auto")?.dataset.date }, pvz));
    const autoEl = document.getElementById("f_amount_auto");
    if (autoEl) autoEl.textContent = auto;
    const amountInput = document.getElementById("f_amount");
    if (amountInput && amountInput.dataset.touched !== "1") amountInput.value = auto;
  }

  function _toggleShort(pvzId) {
    const on = document.getElementById("f_short")?.checked;
    const tb = document.getElementById("f_time_block"), sb = document.getElementById("f_short_block");
    if (tb) tb.style.display = on ? "none" : "";
    if (sb) sb.style.display = on ? "" : "none";
    _recalcAmount(pvzId);
  }

  async function deleteShiftConfirm(shiftId, pvzId, day) {
    if (!(await ask({ title: "Удалить смену?", text: "Действие нельзя отменить." }))) return;
    try {
      await Api.deleteShift(shiftId);
      toast("🗑️ Смена удалена");
      await reloadShifts();
      renderCalendar();
      openDayShiftsModal(pvzId, day);
    } catch (e) {
      toast("🚫 " + e.message);
    }
  }

  // ---------------- ОТКЛИКИ ----------------
  function openShiftRequestsModal(shiftId) {
    const shift = state.shifts.find((s) => s.id === shiftId);
    const list = state.requests
      .filter((r) => r.shift_id === shiftId)
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

    const rowsHtml = list.map((r, i) => renderRequestRow(r, i + 1, shift)).join("");
    openModal("Отклики на смену (по порядку)", rowsHtml || '<div class="center-msg">Откликов нет</div>', null);
  }

  function renderRequestRow(r, index, shiftOverride) {
    const shift = shiftOverride || r.shifts;
    const wantsCustom = !!r.requested_start_time;
    const timeLabel = wantsCustom
      ? `с ${r.requested_start_time.slice(0,5)} до ${(r.requested_end_time || shift?.end_time || "").slice(0,5)}`
      : `${shift ? shiftTimeLabel(shift) : ""} (вся смена)`;

    const pvzName = shift?.pvz?.name || state.pvz.find((p) => p.id === (shift?.pvz_id || ""))?.name || "ПВЗ";
    const dateLabel = shift?.shift_date ? fmtDMYW(shift.shift_date) : "";

    const approveBtn = wantsCustom
      ? `<button class="approve" onclick="App.approveRequest('${r.id}','${r.shift_id}','${r.employee_id}', true)" title="Принять как просит"><i data-lucide="check"></i> Как просит</button>`
      : `<button class="approve" onclick="App.approveRequest('${r.id}','${r.shift_id}','${r.employee_id}', false)"><i data-lucide="check"></i></button>`;

    const pvzId = shift?.pvz_id || shift?.pvz?.id || "";
    const shiftDate = shift?.shift_date || "";

    return `
      <div class="request-card" style="margin-bottom:6px; flex-wrap:wrap;">
        <div class="info">
          <div class="name">${index ? index + ". " : ""}${escapeHtml(fullName(r.employees) || "—")}</div>
          <div class="details"><i data-lucide="building-2"></i> ${escapeHtml(pvzName)} • <i data-lucide="calendar"></i> ${dateLabel}</div>
          <div class="details"><i data-lucide="clock"></i> ${escapeHtml(timeLabel)}</div>
        </div>
        <div class="actions">
          ${approveBtn}
          <button class="approve" style="background:#5856d6;" title="Изменить время и принять"
            onclick="App.openShiftForm('${pvzId}', '${shiftDate}', null, '${r.employee_id}', '${(r.requested_start_time || "").slice(0,5)}', '${r.id}')"><i data-lucide="pencil"></i></button>
          <button class="reject" onclick="App.rejectRequest('${r.id}','${r.shift_id}')"><i data-lucide="x"></i></button>
        </div>
      </div>`;
  }

  async function approveRequest(requestId, shiftId, employeeId, useRequestedTime) {
    const r = state.requests.find((x) => x.id === requestId);
    const shift = r?.shifts;
    const useCustomTime = useRequestedTime && r?.requested_start_time;
    const finalStart = useCustomTime ? r.requested_start_time : shift?.start_time;
    const finalEnd = useCustomTime ? (r.requested_end_time || shift?.end_time) : shift?.end_time;

    if (!(await confirmConflictOrCancel(employeeId, shift?.shift_date, finalStart, finalEnd, shiftId, "одобрить"))) return;

    try {
      if (useRequestedTime && r?.requested_start_time) {
        await Api.resolveRequest({
          requestId, shiftId, employeeId, action: "approve_with_time",
          pvzId: shift?.pvz_id, shiftDate: shift?.shift_date,
          overrideStart: r.requested_start_time, overrideEnd: r.requested_end_time || shift?.end_time,
        });
      } else {
        await Api.resolveRequest({ requestId, shiftId, employeeId, action: "approve_as_is" });
      }
      toast("✅ Заявка одобрена");
      await reloadRequests();
      await reloadShifts();
      renderRequests();
      renderCalendar();
      closeModal();
    } catch (e) {
      toast("🚫 " + e.message);
    }
  }

  async function rejectRequest(requestId, shiftId) {
    try {
      await Api.resolveRequest({ requestId, shiftId, action: "reject" });
      toast("❌ Заявка отклонена");
      await reloadRequests();
      await reloadShifts();
      renderRequests();
      renderCalendar();
      closeModal();
    } catch (e) {
      toast("🚫 " + e.message);
    }
  }

  async function rejectAllRequests() {
    if (state.requests.length === 0) return;
    if (!(await ask({ icon: "circle-x", title: "Отклонить все заявки?", text: `Заявок: ${state.requests.length}. Свободные слоты без сотрудника снова станут доступны.`, confirmLabel: "Отклонить все" }))) return;
    try {
      const n = await Api.rejectAllPendingRequests();
      toast(`✅ Отклонено заявок: ${n}`);
      await reloadRequests();
      await reloadShifts();
      renderRequests();
      renderCalendar();
    } catch (e) {
      toast("🚫 " + e.message);
    }
  }

  // ---------------- ВЫБОР СОТРУДНИКА ----------------
  function renderEmpPicker(selectedId) {
    const freeItem = `<div class="emp-picker-item ${!selectedId ? "selected" : ""}" data-always="1" onclick="App._selectEmp(this,'')">
<span class="dot" style="background:#8e8e93;"></span>Свободно (без сотрудника)
</div>`;
    const items = state.employees
      .filter((e) => e.is_active !== false)
      .map((e) => `<div class="emp-picker-item ${selectedId === e.id ? "selected" : ""}" data-name="${escapeHtml(e.full_name.toLowerCase())}" onclick="App._selectEmp(this,'${e.id}')">
        <span class="dot" style="background:${colorForName(e.full_name)};"></span>${escapeHtml(fullName(e))}
      </div>`).join("");

    return `<div class="emp-picker">
      <input type="text" placeholder="Поиск сотрудника..." oninput="App._filterEmpPicker(this)">
      <input type="hidden" id="f_emp_hidden" value="${selectedId || ""}">
      <div class="emp-picker-list" id="empPickerList">${freeItem}${items}</div>
    </div>`;
  }

  function _filterEmpPicker(inputEl) {
    const q = inputEl.value.toLowerCase().trim();
    const list = inputEl.parentElement.querySelector(".emp-picker-list");
    list.querySelectorAll(".emp-picker-item").forEach((item) => {
      if (item.dataset.always === "1") { item.style.display = "flex"; return; }
      const match = (item.dataset.name || "").includes(q);
      item.style.display = match ? "flex" : "none";
    });
  }

  function _selectEmp(itemEl, empId) {
    const list = itemEl.closest(".emp-picker-list");
    list.querySelectorAll(".emp-picker-item").forEach((i) => i.classList.remove("selected"));
    itemEl.classList.add("selected");
    document.getElementById("f_emp_hidden").value = empId;
  }

  // ---------------- МОИ СМЕНЫ / ЗАЯВКИ ----------------
  // заявки только выбранного месяца
  function myRequestsForMonth() {
    const ym = `${state.year}-${pad2(state.month + 1)}`;
    return state.myRequests.filter((r) => r.shifts && String(r.shifts.shift_date).slice(0, 7) === ym);
  }

  // ---------------- БЛИЖАЙШАЯ СМЕНА ----------------
  const RING_LEN = 2 * Math.PI * 100;

  const ymdParts = (iso) => { const [y, m, d] = iso.split("-").map(Number); return { m: m - 1, d, wd: WD_SHORT[(new Date(y, m - 1, d).getDay() + 6) % 7] }; };
  const dayShort = (iso) => { const p = ymdParts(iso); return `${p.d} ${MONTHS_GEN[p.m].slice(0, 3)}`; };
  function dayLabel(iso) {
    const p = ymdParts(iso), n = ShiftClock.daysUntil(iso);
    return `${n === 0 ? "Сегодня" : n === 1 ? "Завтра" : p.wd}, ${p.d} ${MONTHS_GEN[p.m]}`;
  }

  // Что написано внутри кольца
  function ringText(s) {
    const st = ShiftClock.state(s);
    const time = shiftTimeLabel(s);
    if (st.phase === "short") return { st, top: "смена", big: s.duration_minutes ? fmtDuration(s.duration_minutes) : "—", bottom: "без точного времени" };
    if (st.phase === "far") {
      const n = ShiftClock.daysUntil(s.shift_date);
      return { st, top: "через", big: `${n} ${plural(n, "день", "дня", "дней")}`, bottom: time };
    }
    return { st, top: st.phase === "going" ? "до конца" : "до начала", big: ShiftClock.fmtLeft(st.left), bottom: time };
  }

  const ringDash = (progress) => `${(RING_LEN * progress).toFixed(1)} ${RING_LEN.toFixed(1)}`;

  // кто ещё в этот день на том же ПВЗ в пересекающиеся часы (по умолчанию из загруженного месяца)
  function matesOf(s, pool = state.shifts) {
    const mine = ShiftClock.bounds(s);
    return pool.filter((m) => {
      if (!m.employee_id || m.employee_id === s.employee_id || m.pvz_id !== s.pvz_id || m.shift_date !== s.shift_date) return false;
      const b = ShiftClock.bounds(m);
      return b.start < mine.end && b.end > mine.start;
    }).map((m) => ({ shift: m, emp: state.employees.find((e) => e.id === m.employee_id) })).filter((x) => x.emp);
  }
  // строка «вместе: Имя (время), …»: имена ведут в карточку человека
  function matesLine(list, who) {
    if (!list.length) return `<div class="mi-mates">без напарника</div>`;
    const names = list.map(({ emp, shift }) => `<button type="button" class="ns-link" onclick="App.goToEmployee('${emp.id}')">${escapeHtml(emp.full_name)}</button> (${shiftTimeLabel(shift)})`).join(", ");
    return `<div class="mi-mates">${who}: ${names}</div>`;
  }
  // смена по id (месяц, «сегодня» и «след. смена» из карточки) → показать в общем календаре
  function openShiftInCalendar(shiftId, empId) {
    const sh = state.shifts.find((x) => x.id === shiftId) || [card?.today, card?.next].find((x) => x && x.id === shiftId);
    const emp = state.employees.find((e) => e.id === empId);
    if (sh && emp) showInCalendar(sh, emp);
  }

  function matesHtml(s) {
    const mine = ShiftClock.bounds(s);
    const list = state.next.mates.filter((m) => {
      if (m.employee_id === s.employee_id || m.pvz_id !== s.pvz_id || m.shift_date !== s.shift_date) return false;
      const b = ShiftClock.bounds(m);
      return b.start < mine.end && b.end > mine.start;
    }).map((m) => ({ shift: m, emp: state.employees.find((e) => e.id === m.employee_id) })).filter((x) => x.emp);
    if (!list.length) return `<div class="ns-mates">в этот день вы без напарника</div>`;
    const avatars = list.slice(0, 3).map(({ emp }) =>
      `<button type="button" class="ns-ava" style="background:${colorForName(emp.full_name)}" onclick="App.goToEmployee('${emp.id}')" aria-label="${escapeHtml(emp.full_name)}">${avatarInnerHtml(emp, emp.avatar_emoji || emp.full_name[0] || "?")}</button>`).join("");
    const names = list.map(({ emp, shift }) => `<button type="button" class="ns-link" onclick="App.goToEmployee('${emp.id}')">${escapeHtml(emp.full_name)}</button> (${shiftTimeLabel(shift)})`).join(", ");
    return `<div class="ns-mates">${avatars}<span class="ns-names">вместе с вами: ${names}</span></div>`;
  }

  function nextSlideHtml(s) {
    const pvz = state.pvz.find((p) => p.id === s.pvz_id);
    const market = pvz?.marketplace === "ozon" ? "ozon" : "wb";
    const r = ringText(s);
    const isFull = !s.duration_minutes && !s.no_time && pvz && s.start_time.slice(0, 5) === String(pvz.default_start_time || "09:00").slice(0, 5)
      && s.end_time.slice(0, 5) === String(pvz.default_end_time || "21:00").slice(0, 5);
    const hours = s.duration_minutes || s.no_time ? 0 : Math.round(hoursBetween(s.start_time, s.end_time) * 10) / 10;
    const about = s.status === "tentative" ? "под вопросом, ждём ответа" : s.no_time ? "время не назначено" : s.duration_minutes ? "короткая смена"
      : `${String(hours).replace(".", ",")} ${Number.isInteger(hours) ? plural(hours, "час", "часа", "часов") : "часа"}${isFull ? " · полная смена" : ""}`;
    return `<section class="hero-slide ns-slide ns-${market}">
      <div class="ns-top"><span class="ns-chip">${market === "ozon" ? "Ozon" : "WB"}</span><span class="ns-chip">${dayLabel(s.shift_date)}</span></div>
      <div class="ns-ring">
        <svg viewBox="0 0 224 224" aria-hidden="true"><circle cx="112" cy="112" r="100"></circle><circle class="ns-arc" cx="112" cy="112" r="100" transform="rotate(-90 112 112)" stroke-dasharray="${ringDash(r.st.progress)}" ${r.st.progress ? "" : 'style="display:none"'}></circle></svg>
        <div class="ns-in"><small class="ns-top-text">${r.top}</small><b>${r.big}</b><small class="ns-bottom-text">${r.bottom}</small></div>
      </div>
      <div class="ns-name">${escapeHtml(pvz?.name || "—")}</div>
      <div class="ns-sub">${about}</div>
      <div class="ns-money">${fmtRub(shiftAmount(s, pvz))}</div>
      ${matesHtml(s)}
    </section>`;
  }

  function renderNextShift() {
    const box = document.getElementById("nextShift");
    if (!box) return;
    const list = state.demo ? [] : state.next.list;
    const old = box.querySelector(".hero-slides");
    const at = old ? Math.round(old.scrollLeft / (old.clientWidth || 1)) : 0;
    box.style.display = list.length ? "" : "none";
    if (!list.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="hero-slides">${list.map(nextSlideHtml).join("")}</div>`
      + (list.length > 1 ? `<div class="ns-dots">${list.map((_, i) => `<button type="button" aria-label="Смена ${i + 1}"></button>`).join("")}</div>` : "");
    const slides = box.querySelector(".hero-slides");
    bindSlides(slides, box.querySelector(".ns-dots"));
    if (at) slides.scrollLeft = at * slides.clientWidth; // обновление не должно перелистывать обратно
  }

  // Раз в 30 секунд двигаем отсчёт, не перерисовывая карточку; закончившуюся смену заменяем следующей
  function tickNextShift() {
    const slides = document.querySelectorAll("#nextShift .ns-slide");
    if (!slides.length || document.hidden) return;
    if (state.next.list.some((s) => ShiftClock.isOver(s))) { loadNextShifts(); return; }
    slides.forEach((el, i) => {
      const r = ringText(state.next.list[i]);
      el.querySelector(".ns-top-text").textContent = r.top;
      el.querySelector(".ns-in b").textContent = r.big;
      el.querySelector(".ns-bottom-text").textContent = r.bottom;
      const arc = el.querySelector(".ns-arc");
      arc.setAttribute("stroke-dasharray", ringDash(r.st.progress));
      arc.style.display = r.st.progress ? "" : "none";
    });
  }
  setInterval(tickNextShift, 30000);
  document.addEventListener("visibilitychange", tickNextShift);

  function renderMyShifts() {
    const container = document.getElementById("myShiftsContainer");
    if (!container) return;
    if (state.demo) { container.innerHTML = `<div class="center-msg">Нет данных</div>`; return; }

    const mineConfirmed = state.shifts.filter((s) => s.employee_id === state.employee.id);
    const minePending = myRequestsForMonth();

    const items = [
      ...mineConfirmed.map((s) => ({ pending: false, shift: s, id: s.id, date: s.shift_date, start: s.start_time, end: s.end_time, pvzId: s.pvz_id, short: s.duration_minutes })),
      ...minePending.map((r) => ({
        pending: true, date: r.shifts.shift_date,
        start: r.requested_start_time || r.shifts.start_time,
        end: r.requested_end_time || r.shifts.end_time,
        pvzName: r.shifts.pvz?.name, pvzColor: r.shifts.pvz?.color,
      })),
    ].sort((a, b) => a.date.localeCompare(b.date));

    if (items.length === 0) {
      container.innerHTML = emptyState({ icon: "calendar-x", title: "Смен в этом месяце нет", text: "Свободные смены можно взять в календаре", action: { label: "Открыть календарь", icon: "calendar", onclick: "App.switchTab('tab1')" } });
      return;
    }

    container.innerHTML = items.map((it) => {
      const pvz = it.pvzId ? state.pvz.find((p) => p.id === it.pvzId) : null;
      const pvzName = pvz?.name || it.pvzName || "—";
      const pvzColor = pvz?.color || it.pvzColor || "#007aff";
      const dateLabel = fmtDMYW(it.date);
      const go = !it.pending && it.id ? ` clickable" onclick="App.openShiftInCalendar('${it.id}', '${state.employee.id}')` : "";
      return `<div class="my-shift-card${go}" style="border-left-color:${pvzColor};">
        <div class="info">
          <div class="pzv-name"><i data-lucide="building-2"></i> ${escapeHtml(pvzName)}</div>
          <div class="date-time">${dateLabel} • ${shiftTimeLabel(it.shift || { start_time: it.start, end_time: it.end })}${it.shift && state.employee.is_admin ? " " + markHtml({ plus: it.shift.plus, no_time: it.shift.no_time }) : ""}</div>
          ${it.pending ? `<div class="status-badge pending"><i data-lucide="clock"></i> Заявка отправлена</div>` : ""}
        </div>
        ${go ? ico("calendar-days") : ""}
      </div>`;
    }).join("");
    refreshIcons();
  }

  function renderRequests() {
    const container = document.getElementById("requestsContainer");
    const badge = document.getElementById("requestsBadge");
    const rejectAllBtn = document.getElementById("rejectAllBtn");
    if (!container) return;
    if (!state.employee.is_admin || !state.isAdminView || state.demo) { if (badge) badge.style.display = "none"; return; }

    if (state.requests.length === 0) {
      container.innerHTML = emptyState({ icon: "inbox", title: "Заявок нет", text: "Отклики сотрудников на свободные смены появятся здесь" });
      badge.style.display = "none";
      if (rejectAllBtn) rejectAllBtn.style.display = "none";
    } else {
      badge.style.display = "inline-block";
      badge.textContent = state.requests.length;
      if (rejectAllBtn) rejectAllBtn.style.display = "block";
      container.innerHTML = state.requests.map((r) => renderRequestRow(r, null)).join("");
    }
    refreshIcons();
  }

  // ---------------- СОТРУДНИКИ ----------------
  // полное имя (Имя Фамилия) — везде, кроме календаря; если не задано — короткое
  const fullName = (e) => String((e && (e.real_name || e.full_name)) || "").trim();
  const _nm = (e) => String(e?.full_name || "").trim().toLowerCase();
  const isBoss = (e) => ["иван", "светлана"].includes(_nm(e));
  // «админ» по должности (не начальник): отдельный вид карточки в списке
  const isAdminPerson = (e) => !isBoss(e) && (/админ/i.test(String(e.position || "")) || isYana(e));
  const isYana = (e) => _nm(e) === "яна";

  function renderEmployees() {
    const activeContainer = document.getElementById("employeeList");
    const pendingContainer = document.getElementById("pendingEmployeeList");
    const pendingSection = document.getElementById("pendingEmployeeSection");
    const countEl = document.getElementById("employeeCount");
    if (!activeContainer) return;

    if (state.demo) { activeContainer.innerHTML = ""; return; }

    // закреплены вверху списка (по порядку), остальные по алфавиту
    const PINNED = ["светлана", "иван", "яна"];
    const sortKey = (e) => String((e && (e.real_name || e.full_name)) || "").trim().toLowerCase().replace(/ё/g, "е");
    const pinIndex = (e) => PINNED.indexOf(String(e.full_name || "").trim().toLowerCase());
    const active = state.employees.filter((e) => (e.is_active !== false || e.terminated_at)).slice().sort((a, b) => {
      const pa = pinIndex(a), pb = pinIndex(b);
      if (pa >= 0 || pb >= 0) return (pa >= 0 ? pa : 99) - (pb >= 0 ? pb : 99);
      return sortKey(a).localeCompare(sortKey(b), "ru");
    });
    const pending = state.employees.filter((e) => e.is_active === false && !e.terminated_at);

    if (countEl) countEl.textContent = `${active.length} чел.`;
    const flt = document.getElementById("empFilters");
    if (flt) {
      flt.innerHTML = `<button class="fchip${empF.tr ? " on" : ""}" onclick="App.setEmpFilter('tr')">Стажёры</button>
        <button type="button" class="fchip fchip-pvz${empF.pvz ? " on" : ""}" onclick="App.openPvzFilter()">${ico("building-2")}<span id="empPvzLbl">${escapeHtml(empPvzLabel())}</span>${ico("chevron-down")}</button>`;
    }

    const roleKind = (e) => (isBoss(e) ? "boss" : isAdminPerson(e) ? "admin" : "");
    const ROLE_ICO = { boss: "crown", admin: "shield-check" };
    activeContainer.innerHTML = active.map((e) => `
      <div class="employee-card clickable${roleKind(e) ? " role-" + roleKind(e) : ""}" onclick="App.openEmpCard('${e.id}')" data-name="${escapeHtml((e.full_name + " " + (e.real_name || "")).toLowerCase())}" data-tgusername="${escapeHtml((e.tg_username || "").toLowerCase())}" data-tr="${Pay.isTraineePosition(e.position) ? 1 : 0}" data-pvz="${[...new Set((state.shifts || []).filter((s) => s.employee_id === e.id).map((s) => s.pvz_id))].join(",")}">
        <div class="avatar" style="background:${colorForName(e.full_name)}; box-shadow:0 0 0 2px ${e.avatar_frame || DEFAULT_FRAME_COLOR};">${avatarInnerHtml(e, e.avatar_emoji || e.full_name[0] || "?")}</div>
        <div class="info">
          <div class="name">${escapeHtml(fullName(e))}${state.employee.is_admin && safeUser(e.tg_username) ? ` <span class="tg-handle" style="font-weight:400; font-size:12px; color:var(--text-secondary, #8e8e93);">@${safeUser(e.tg_username)}</span>` : ""}</div>
          <div class="role">${roleKind(e) ? `<span class="role-badge">${ico(ROLE_ICO[roleKind(e)])}${escapeHtml(e.position || "")}</span>` : escapeHtml(e.position || "Менеджер")}${e.terminated_at ? ` • уволен, удалим ${e.delete_after.split("-").reverse().join(".")}` : ""}</div>
        </div>
        <i data-lucide="chevron-right" class="emp-chevron"></i>
      </div>`).join("");

    if (pendingSection) {
      if (state.employee.is_admin && pending.length > 0) {
        pendingSection.style.display = ""; // видимость решает CSS (.admin-only)
        pendingContainer.innerHTML = pending.map((e) => `
          <div class="employee-card pending-card" data-name="${escapeHtml((e.full_name + " " + (e.real_name || "")).toLowerCase())}" data-tgid="${e.tg_id > 0 ? e.tg_id : ""}" data-tgusername="${escapeHtml((e.tg_username || "").toLowerCase())}">
            <div class="avatar" style="background:#8e8e93;">${e.avatar_emoji ? escapeHtml(e.avatar_emoji) : escapeHtml(e.full_name[0] || "?")}</div>
            <div class="info">
              <div class="name">${escapeHtml(fullName(e))}</div>
              <div class="role">${e.tg_id > 0 ? "ID: " + e.tg_id : "ждёт первого входа"}${e.tg_username ? " • @" + escapeHtml(e.tg_username) : ""}</div>
            </div>
            <div class="actions">
              <button class="grant-btn" onclick="App.grantAccess('${e.id}')" title="Дать доступ"><i data-lucide="check"></i></button>
              <button class="delete" onclick="App.openDeleteEmployeeModal('${e.id}')" title="Удалить совсем"><i data-lucide="trash-2"></i></button>
            </div>
          </div>`).join("");
      } else {
        pendingSection.style.display = "none";
      }
    }
    refreshIcons();
    filterEmployees(); // перерисовка не должна сбрасывать поиск и фильтры
  }

  // Зарплата сотрудника за месяц по выплатам: 1–15 и 16–конец. Суммы — те же, что в «Когда выдать»;
  // подсвечена последняя смена перед каждым днём зарплаты (правило — js/payout.js).
  function openEmployeeScheduleModal(employeeId) {
    const e = state.employees.find((x) => x.id === employeeId);
    if (!e) return;
    const all = state.shifts
      .filter((s) => s.employee_id === employeeId)
      .sort((a, b) => a.shift_date.localeCompare(b.shift_date));

    const row = (s, isLast, payday) => {
      const pvz = state.pvz.find((p) => p.id === s.pvz_id);
      return `<div class="profile-income-item pay-card${isLast ? " pay-last" : ""}">
        <div class="left"><div class="title"><i data-lucide="building-2"></i> ${escapeHtml(pvz?.name || "—")}${s.no_time && state.employee.is_admin ? " " + STAR : ""}</div><div class="desc">${fmtDMYW(s.shift_date)}, ${shiftTimeLabel(s)}</div>
        ${isLast ? `<span class="pay-last-tag">последняя перед зарплатой ${payday.slice(8, 10)}.${payday.slice(5, 7)}</span>` : ""}</div>
        <div class="right">${fmtRub(shiftAmount(s, pvz))}</div>
      </div>`;
    };
    const line = (label, sum, cls) => `<div class="${cls}"><span>${label}</span><span>${fmtRub(sum)}</span></div>`;

    const halves = ["first", "second"].map((half) => {
      const { empShifts, base, amount } = salaryOf(e, half);
      const extra = amount - base; // бонусы, штрафы, тикеты, приёмка
      if (!empShifts.length && !extra) return "";
      const info = Payout.info(all, state.year, state.month, half);
      const rows = all.filter((s) => empShifts.includes(s))
        .map((s) => row(s, s.shift_date === info.date && Pay.isWorked(s), info.payday)).join("");
      const title = half === "first" ? "1–15" : `16–${Payout.payDay(state.year, state.month, half).slice(8)}`;
      return line(title, amount, "pay-half-head") + rows
        + (Math.abs(extra) >= 0.005 ? line("Бонусы, штрафы, надбавки", extra, "pay-half-extra") : "");
    }).join("");

    const marks = state.employee.is_admin ? marksHtml(all).replace(/(<\/i>) \([^)]*\)/, "$1") : "";
    const n = all.filter(Pay.isWorked).length;
    const word = n % 10 === 1 && n % 100 !== 11 ? "смена" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "смены" : "смен";
    const total = `<div class="pay-total"><div><span>Всего за ${MONTHS[state.month].toLowerCase()}</span>
      <small>${n} ${word}${marks ? " · " + marks : ""}</small></div><b>${fmtRub(salaryOf(e, "full").amount)}</b></div>`;
    openModal(`График: ${e.full_name} — ${MONTHS[state.month]} ${state.year}`, halves
      ? total + halves
      : '<div class="center-msg">В этом месяце смен нет</div>', null);
  }

  async function grantAccess(id) {
    const name = state.employees.find((e) => e.id === id)?.full_name || "";
    try {
      await Api.updateEmployee(id, { is_active: true });
      toast(`✅ Доступ выдан: ${name}`);
      state.employees = await Api.getEmployees();
      renderEmployees();
      renderManagement();
    } catch (e) { toast("🚫 " + e.message); }
  }

  const empF = { tr: false, pvz: "" };
  const empPvzLabel = () => {
    const p = state.pvz.find((x) => x.id === empF.pvz);
    return p ? pvzLabel(p) : "Все ПВЗ";
  };
  function setEmpFilter(k, v) {
    if (k === "tr") empF.tr = !empF.tr; else empF.pvz = v || "";
    document.querySelector("#empFilters .fchip:not(.fchip-pvz)")?.classList.toggle("on", empF.tr);
    const pb = document.querySelector("#empFilters .fchip-pvz");
    if (pb) { pb.classList.toggle("on", !!empF.pvz); document.getElementById("empPvzLbl").textContent = empPvzLabel(); }
    filterEmployees();
  }
  // выбор ПВЗ шторкой: площадки по группам, без системного списка
  function openPvzFilter() {
    const row = (id, label, color) => `<button type="button" class="pick-row${empF.pvz === id ? " on" : ""}" onclick="App.setEmpFilter('pvz', '${id}'); App.closeModal()">
      <span class="pick-dot" style="background:${color}"></span><span class="pick-name">${escapeHtml(label)}</span>${empF.pvz === id ? ico("check") : ""}</button>`;
    const group = (mp, title) => {
      const list = state.pvz.filter((p) => p.marketplace === mp);
      return list.length ? `<div class="pick-title">${title}</div>${list.map((p) => row(p.id, pvzLabel(p), p.color || "#8e8e93")).join("")}` : "";
    };
    openModal("Пункт выдачи", `${row("", "Все ПВЗ", "var(--accent)")}${group("wb", "Wildberries")}${group("ozon", "Ozon")}`, null);
  }
  function filterEmployees() {
    const q = document.getElementById("searchInput").value.toLowerCase().trim().replace(/^@/, "");
    let visible = 0;
    document.querySelectorAll("#employeeList .employee-card").forEach((c) => {
      const match = ((c.dataset.name || "").includes(q) || (c.dataset.tgusername || "").includes(q))
        && (!empF.tr || c.dataset.tr === "1")
        && (!empF.pvz || (c.dataset.pvz || "").split(",").includes(empF.pvz));
      c.style.display = match ? "flex" : "none";
      if (match) visible++;
    });
    document.querySelectorAll("#pendingEmployeeList .employee-card").forEach((c) => {
      const match = !q
        || (c.dataset.name || "").includes(q)
        || (c.dataset.tgid || "").includes(q)
        || (c.dataset.tgusername || "").includes(q);
      c.style.display = match ? "flex" : "none";
    });
    document.getElementById("noResults").style.display = visible === 0 && q ? "block" : "none";
  }

  function openAddEmployeeModal() {
    openModal("Добавить сотрудника", `
      ${formSection("Основное", "user", `
        <label>Имя в календаре (коротко)</label><input type="text" id="f_name" placeholder="Ваня">
        <label>Полное имя (Имя Фамилия)</label><input type="text" id="f_realname" placeholder="Иван Иванов">`)}
      ${formSection("Работа", "briefcase", `
        <label>Должность</label><input type="text" id="f_position" placeholder="Менеджер" value="Менеджер">`)}
      ${formSection("Telegram", "send", `
        <label>Username (без @, необязательно)</label><input type="text" id="f_username" placeholder="ivanov">`)}
    `, async () => {
      const full_name = document.getElementById("f_name").value.trim();
      if (!full_name) return toast("Введите имя");
      const position = document.getElementById("f_position").value.trim();
      const tg_username = document.getElementById("f_username").value.trim().replace(/^@/, "") || null;
      const real_name = document.getElementById("f_realname").value.trim() || null;
      try {
        await Api.addEmployee({ full_name, position, tg_username, real_name });
        toast("✅ Сотрудник добавлен");
        state.employees = await Api.getEmployees();
        renderEmployees();
        renderManagement();
        closeModal();
      } catch (e) { toast("🚫 " + e.message); }
    });
  }

  function callEmployee(id) {
    const emp = state.employees.find((e) => e.id === id);
    const num = String(emp?.phone || "").replace(/[^\d+]/g, "");
    if (!num) return toast("Номер не указан: добавь его через ✏️ у сотрудника");
    // копируем номер и открываем набор номера в телефоне (tel: только набирает, не звонит сам)
    const copy = async () => {
      try { await navigator.clipboard.writeText(num); return true; } catch (_) {}
      try {
        const ta = document.createElement("textarea");
        ta.value = num; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return ok;
      } catch (_) { return false; }
    };
    copy().then((ok) => {
      if (ok) toast("📋 Номер скопирован");
      window.location.href = "tel:" + num;
    });
  }

  async function openEditEmployeeModal(id) {
    const emp = state.employees.find((e) => e.id === id);
    if (!emp) return;
    const phoneField = (isBoss(emp) || isYana(emp))
      ? `<label>Телефон</label><input type="tel" id="f_phone" inputmode="tel" placeholder="+7 900 000-00-00" value="${escapeHtml(emp.phone || "")}">`
      : "";
    const pvzAll = (state.pvz || []).filter((p) => p.is_active !== false);
    const camScope = emp.help_pvz_ids?.length ? emp.help_pvz_ids : pvzAll.map((p) => p.id);
    const camBox = `<div id="f_cam_pvz" style="display:${emp.camera_access ? "" : "none"}"><label>На каких ПВЗ звать (камеры)</label>${pvzAll.map((p) => `<label style="display:flex;align-items:center;gap:8px;text-transform:none;letter-spacing:0;font-size:13px;margin:4px 0;cursor:pointer"><input type="checkbox" class="f_campvz" value="${p.id}" style="width:auto;margin:0" ${camScope.includes(p.id) ? "checked" : ""}> ${escapeHtml(p.name)}</label>`).join("")}</div>`;
    // личные ставки: свежие из базы (их могли поменять в другом окне); у начальников зарплаты нет
    try { state.personalRates = await Api.getPersonalRates(); } catch (e) { console.warn("Личные ставки не загрузились:", e); }
    const ratesBox = isBoss(emp) ? "" : formSection("Личные ставки", "wallet", PayEditor.personalHtml((state.personalRates || []).filter((r) => r.employee_id === id), pvzAll, monthStartStr()));
    openModal(`Редактировать: ${fullName(emp)}`, `
      ${formSection("Основное", "user", `
        <label>Имя в календаре (коротко)</label><input type="text" id="f_name" value="${escapeHtml(emp.full_name)}">
        <label>Полное имя (Имя Фамилия)</label><input type="text" id="f_realname" value="${escapeHtml(emp.real_name || "")}">
        <label>День рождения (ДД.ММ, необязательно)</label>
        <input type="text" id="f_birthday" inputmode="numeric" maxlength="5" placeholder="25.03" value="${fmtBirthday(emp)}">
        ${phoneField}`)}
      ${formSection("Работа", "briefcase", `
        <label>Должность</label><input type="text" id="f_position" value="${escapeHtml(emp.position || "")}">
        <label>Стажёр с (дата первой смены; только если в должности «стажер»)</label>
        <input type="date" id="f_trainee_from" value="${escapeHtml(emp.trainee_from || "")}">`)}
      ${formSection("Доступ", "shield-check", `
        <label>Telegram username (без @)</label>
        <input type="text" id="f_username" autocapitalize="none" autocomplete="off" placeholder="ivanov" value="${escapeHtml(emp.tg_username || "")}">
        <label>Активен (доступ в приложение)</label>
        <select id="f_active"><option value="true" ${emp.is_active !== false ? "selected" : ""}>Да</option><option value="false" ${emp.is_active === false ? "selected" : ""}>Нет</option></select>
        <label>Администратор</label>
        <select id="f_admin"><option value="false" ${!emp.is_admin ? "selected" : ""}>Нет</option><option value="true" ${emp.is_admin ? "selected" : ""}>Да</option></select>
        <label>Доступ к камерам (бот зовёт по /помогите)</label>
        <select id="f_camera" onchange="document.getElementById('f_cam_pvz').style.display=this.value==='true'?'':'none'"><option value="false" ${!emp.camera_access ? "selected" : ""}>Нет</option><option value="true" ${emp.camera_access ? "selected" : ""}>Да</option></select>
        ${camBox}`)}
      ${ratesBox}
    `, async () => {
      const newName = document.getElementById("f_name").value.trim();
      const newUsername = document.getElementById("f_username").value.trim().replace(/^@/, "");
      if (newUsername && !/^[A-Za-z0-9_]{3,32}$/.test(newUsername)) {
        return toast("Username: только латиница, цифры и _ (от 3 до 32 символов)");
      }
      if (newUsername && state.employees.some((e) => e.id !== id && String(e.tg_username || "").toLowerCase() === newUsername.toLowerCase())) {
        return toast("Такой username уже есть у другого сотрудника");
      }
      const bdRaw = document.getElementById("f_birthday").value.trim();
      let birth_day = null, birth_month = null;
      if (bdRaw) {
        const bm = /^(\d{1,2})[.\/-](\d{1,2})$/.exec(bdRaw);
        const bd = bm ? Number(bm[1]) : 0, bmo = bm ? Number(bm[2]) : 0;
        if (!bm || bmo < 1 || bmo > 12 || bd < 1 || bd > new Date(2024, bmo, 0).getDate()) {
          return toast("День рождения: введите дату как ДД.ММ, например 25.03");
        }
        birth_day = bd; birth_month = bmo;
      }
      const newActive = document.getElementById("f_active").value === "true";
      const newAdmin = document.getElementById("f_admin").value === "true";
      if (!newName) return toast("Введите имя");
      if (id === state.employee.id && (!newAdmin || !newActive)) {
        return toast("Нельзя снять права или доступ у самого себя");
      }
      const phoneEl = document.getElementById("f_phone");
      const camOn = document.getElementById("f_camera").value === "true";
      let help_pvz_ids = emp.help_pvz_ids ?? null;
      if (camOn) {
        const ids = [...document.querySelectorAll(".f_campvz:checked")].map((x) => x.value);
        if (!ids.length) return toast("Выберите хотя бы один ПВЗ для камер");
        help_pvz_ids = ids.length === pvzAll.length ? null : ids;
      }
      // личные ставки проверяем до записи, чтобы не сохранить сотрудника наполовину
      const pplan = isBoss(emp) ? { ops: [] } : PayEditor.planPersonal(PayEditor.readPersonal(document.getElementById("modalBox")), id);
      if (pplan.error) return toast(pplan.error);
      const fields = {
        full_name: newName,
        real_name: document.getElementById("f_realname").value.trim() || null,
        position: document.getElementById("f_position").value.trim(),
        trainee_from: document.getElementById("f_trainee_from").value || null,
        tg_username: newUsername || null,
        is_active: newActive,
        is_admin: newAdmin,
        birth_day, birth_month,
        camera_access: camOn,
        help_pvz_ids,
      };
      if (phoneEl) fields.phone = phoneEl.value.trim() || null;
      try {
        await Api.updateEmployee(id, fields);
        if (pplan.ops.length) { await PayEditor.applyPersonal(pplan.ops, Api); state.personalRates = await Api.getPersonalRates(); }
        toast("✅ Изменения сохранены");
        state.employees = await Api.getEmployees();
        if (pplan.ops.length) renderAll(); // суммы смен этого сотрудника поменялись
        else { renderEmployees(); renderManagement(); }
        closeModal();
      } catch (e) {
        state.personalRates = await Api.getPersonalRates().catch(() => state.personalRates);
        toast(/duplicate|unique/i.test(e.message || "") ? "🚫 Такая личная ставка (ПВЗ, промежуток и дата) уже есть" : "🚫 " + (e.message || e));
      }
    });
  }

  function openDeleteEmployeeModal(id) {
    if (id === state.employee.id) return toast("Нельзя уволить самого себя");
    const name = state.employees.find((e) => e.id === id)?.full_name || "";
    openModal(`Уволить: ${name}`, `
      <p style="font-size:13px; color:var(--text); line-height:1.5; margin-bottom:10px;">
        Доступ к боту закроется сразу в обоих случаях. «Уволить»: сотрудник останется в графике и зарплате,
        данные удалятся 1-го числа следующего месяца. «Уволить сразу»: данные удалятся без возврата.
        Лучше сначала скачать историю смен и зарплат.
      </p>
      <button type="button" class="add-shift-btn" onclick="App.exportEmployeeHistory('${id}')"><i data-lucide="download"></i> Скачать данные сотрудника</button>
      <button type="button" class="add-shift-btn" style="border-color:#ff3b30; color:#ff3b30; margin-top:6px;" onclick="App.hardDeleteNow('${id}')"><i data-lucide="alert-octagon"></i> Уволить сразу</button>
    `, null, {
      label: "Уволить (удалить в конце месяца)",
      action: async () => {
        try {
          await Api.deleteEmployee(id);
          toast("✅ Уволен. Данные удалятся в конце месяца");
          state.employees = await Api.getEmployees();
          renderEmployees();
          renderManagement();
        } catch (e) { toast("🚫 " + e.message); }
      },
    });
  }

  async function hardDeleteNow(id) {
    const name = state.employees.find((e) => e.id === id)?.full_name || "";
    if (!(await ask({ icon: "alert-octagon", title: `Удалить «${name}» полностью?`, text: "Данные удалятся сразу, отменить нельзя.", confirmLabel: "Удалить навсегда" }))) return;
    try {
      await Api.hardDeleteEmployee(id);
      toast("✅ Удалён полностью");
      state.employees = await Api.getEmployees();
      renderEmployees();
      renderManagement();
      closeModal();
    } catch (e) { toast("🚫 " + e.message); }
  }

  async function exportEmployeeHistory(employeeId) {
    try {
      const name = state.employees.find((e) => e.id === employeeId)?.full_name || "employee";
      const data = await Api.getEmployeeFullHistory(employeeId);
      let csv = csvRow(["Тип", "Дата/Месяц", "ПВЗ", "Начало", "Конец", "Сумма", "Причина"]);
      data.shifts.forEach((s) => {
        const pvz = s.pvz || state.pvz.find((p) => p.id === s.pvz_id);
        const amount = moneyVal(shiftAmount(s, pvz));
        csv += csvRow(["Смена", s.shift_date, pvz?.name || "", s.duration_minutes ? fmtDuration(s.duration_minutes) : (s.start_time?.slice(0,5) || ""), s.duration_minutes ? "" : (s.end_time?.slice(0,5) || ""), amount, ""]);
      });
      data.bonusesFines.forEach((b) => {
        csv += csvRow([b.kind === "bonus" ? "Бонус" : "Штраф", b.period_month, "", "", "", b.amount, b.reason || ""]);
      });
      await deliverCsv(csv, `${name.replace(/\s+/g, "_")}_история.csv`);
    } catch (e) {
      toast("🚫 " + e.message);
    }
  }

  // ---------------- КАРТОЧКА СОТРУДНИКА ----------------
  // Открывается по нажатию на человека: размытое фото, орбита (смены, часы, следующая смена), свайп на календарь.
  // Деньги и админские кнопки — только в админском режиме.
  let card = null; // { id, miniDay, next }

  function goToEmployee(id) {
    switchTab("tab3");
    openEmpCard(id);
  }

  function openEmpCard(id) {
    const e = state.employees.find((x) => x.id === id);
    if (!e) return;
    const admin = state.employee.is_admin && state.isAdminView;
    const boss = isBoss(e);
    const user = safeUser(e.tg_username);
    const canCall = boss || isYana(e) || (admin && e.phone);
    const photo = tgPhotoOf(e);
    const frame = e.avatar_frame || DEFAULT_FRAME_COLOR;
    const shifts = state.shifts.filter((s) => s.employee_id === id);
    const worked = shifts.filter(Pay.isWorked);
    const hours = Math.round(worked.reduce((sum, s) => sum + hoursBetween(s.start_time, s.end_time), 0));
    const sat = (value, label) => `<div class="sat"><div class="sat-body"><b>${value}</b><span>${label}</span></div></div>`;
    const orbit = boss ? "" : `<div class="orbit-ring"></div><div class="orbit-rotor">
        ${sat(worked.length, plural(worked.length, "смена", "смены", "смен"))}
        ${sat(hours, plural(hours, "час", "часа", "часов"))}
        <div class="sat"><button type="button" class="sat-body sat-money" id="ecNextBtn" onclick="App.showCardNext()" disabled><b id="ecNext">…</b><span>след. смена</span></button></div>
      </div>`;
    const actions = [
      canCall ? `<button type="button" class="ec-btn" onclick="App.callEmployee('${e.id}')"><i data-lucide="phone"></i> Позвонить</button>` : "",
      user ? `<button type="button" class="ec-btn ec-main" onclick="App.openChat('${user}')"><i data-lucide="message-circle"></i> Написать</button>` : "",
    ].join("");

    const profileSlide = `<section class="hero-slide">
        <div class="orbit${boss ? " orbit-plain" : ""}">${orbit}
          <div class="profile-avatar" style="box-shadow:0 0 0 3px ${escapeHtml(frame)}">${avatarInnerHtml(e, e.avatar_emoji || e.full_name[0] || "?")}</div>
        </div>
        <div class="hero-name">${escapeHtml(fullName(e))}</div>
        <div class="hero-sub">${escapeHtml(e.position || "Менеджер")}${user ? ` · @${user}` : ""}</div>
        <div class="ec-today" id="ecToday"></div>
        ${actions ? `<div class="ec-actions">${actions}</div>` : ""}
      </section>`;
    const calendarSlide = boss ? "" : `<section class="hero-slide">
        <div class="mini-title" id="ecMiniTitle"></div>
        <div class="mini-cal" id="ecMiniCal"></div>
        <div class="mini-info" id="ecMiniInfo"></div>
      </section>`;

    const salary = admin && !boss
      ? `<button type="button" class="ec-row" onclick="App.openEmployeeScheduleModal('${e.id}')"><span>Зарплата за ${MONTHS[state.month].toLowerCase()}</span><b>${fmtRub(salaryOf(e, "full").amount)}</b></button>` : "";
    const adminButtons = admin ? `<div class="ec-admin">
        <button type="button" onclick="App.openEditEmployeeModal('${e.id}')"><i data-lucide="pencil"></i> Изменить</button>
        <button type="button" class="ec-danger" onclick="App.openDeleteEmployeeModal('${e.id}')"><i data-lucide="trash-2"></i> Уволить</button>
      </div>` : "";

    openModal("", "", null); // сбрасывает прошлую карточку
    card = { id, miniDay: null, next: null };
    const box = document.getElementById("modalBox");
    box.classList.add("emp-box");
    box.innerHTML = `
      <div class="profile-hero compact" id="ecHero" style="--frame:${escapeHtml(frame)}">
        <div class="hero-bg" id="ecBg"></div>
        <div class="hero-tools"><button type="button" class="ns-chip ec-status" id="ecStatus" style="visibility:hidden" disabled>—</button><button type="button" class="ec-close" onclick="App.closeModal()" aria-label="Закрыть"><i data-lucide="x"></i></button></div>
        <div class="hero-slides" id="ecSlides">${profileSlide}${calendarSlide}</div>
        ${boss ? "" : `<div class="hero-dots" id="ecDots"><button type="button" class="active">Профиль</button><button type="button">Смены</button></div>`}
      </div>
      ${salary}${adminButtons}`;
    paintHeroBg(document.getElementById("ecBg"), photo);
    box.querySelector(".profile-avatar .ava-img")?.addEventListener("error", () => paintHeroBg(document.getElementById("ecBg"), null));
    if (!boss) {
      bindSlides(document.getElementById("ecSlides"), document.getElementById("ecDots"));
      renderCardCalendar();
      loadCardNext(e);
    }
    refreshIcons();
  }

  // Следующая смена и статус «сегодня на смене» берутся из базы, а не из открытого месяца
  async function loadCardNext(e) {
    const mine = card;
    let list = [];
    let failed = false;
    try { list = (await Api.getUpcomingShifts(e.id, ShiftClock.today())).filter((s) => !ShiftClock.isOver(s)); }
    catch (err) { console.warn("Следующая смена не загрузилась:", err); failed = true; }
    if (card !== mine) return; // пока грузили, открыли другого человека или закрыли карточку
    const next = document.getElementById("ecNext");
    const chip = document.getElementById("ecStatus");
    if (!next || !chip) return;
    const today = list.find((s) => s.shift_date === ShiftClock.today());
    const later = list.find((s) => s.shift_date !== ShiftClock.today());
    next.textContent = later ? dayShort(later.shift_date) : failed ? "—" : "нет";
    card.next = later || null;
    document.getElementById("ecNextBtn").disabled = !later;
    let text = "";
    if (today) {
      const st = ShiftClock.state(today).phase;
      text = st === "going" ? `Сейчас на смене · до ${today.end_time.slice(0, 5)}` : `Сегодня смена · ${shiftTimeLabel(today)}`;
    } else if (!failed) text = "Сегодня не работает";
    chip.textContent = text || "—";
    chip.style.visibility = text ? "visible" : "hidden";
    if (today) {
      // плашка ведёт в общий календарь; под именем — где работает сегодня и с кем
      card.today = today;
      chip.disabled = false;
      chip.onclick = showCardToday;
      chip.insertAdjacentHTML("beforeend", ico("calendar-days"));
      const pvz = state.pvz.find((p) => p.id === today.pvz_id);
      let pool = null;
      try { pool = await Api.getShiftsOnDates([today.shift_date]); } catch (err) { console.warn("Напарники не загрузились:", err); }
      if (card !== mine) return;
      const box = document.getElementById("ecToday");
      if (box) box.innerHTML = `<button type="button" class="mi-link" onclick="App.showCardToday()"><b>${escapeHtml(pvz?.name || "—")}</b>${ico("calendar-days")}</button>${pool ? matesLine(matesOf(today, pool), "вместе") : ""}`;
    }
    refreshIcons();
  }

  function showCardToday() {
    const e = state.employees.find((x) => x.id === card?.id);
    if (e && card.today) showInCalendar(card.today, e);
  }

  function renderCardCalendar() {
    const admin = state.employee.is_admin && state.isAdminView;
    renderMiniCalendar({
      prefix: "ecMini", employeeId: card.id, selected: card.miniDay, showMoney: admin,
      onPick: "App.pickCardDay", requests: [],
    });
  }

  // Нажали «след. смена»: показываем этот день в общем календаре
  function showCardNext() {
    const e = state.employees.find((x) => x.id === card?.id);
    if (e && card.next) showInCalendar(card.next, e);
  }

  function pickCardDay(date) {
    card.miniDay = card.miniDay === date ? null : date;
    renderCardCalendar();
  }

  function openChat(username) {
    const u = safeUser(username);
    if (!u) return;
    const tg = window.Telegram?.WebApp;
    if (tg?.openTelegramLink) tg.openTelegramLink(`https://t.me/${u}`);
    else window.open(`https://t.me/${u}`, "_blank");
  }

  // ---------------- ПРОФИЛЬ ----------------
  // Фон карточки профиля — то же фото, размытое. Нет фото — остаётся градиент из CSS (цвет рамки и темы).
  function paintHeroBg(bg, photo) {
    if (bg) bg.style.backgroundImage = photo ? `url(${JSON.stringify(photo)})` : "";
  }

  const plural = (n, one, few, many) => {
    const a = n % 10, b = n % 100;
    return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
  };

  // Мини-календарь (второй слайд карточек профиля и сотрудника): весь открытый месяц, тап по дню — подробности.
  function renderMiniCalendar({ prefix, employeeId, selected, showMoney, onPick, requests, who = "вместе" }) {
    const grid = document.getElementById(`${prefix}Cal`);
    if (!grid) return;
    const days = new Date(state.year, state.month + 1, 0).getDate();
    const offset = (new Date(state.year, state.month, 1).getDay() + 6) % 7;
    const now = new Date();
    const todayStr = dateStrFor(now.getFullYear(), now.getMonth(), now.getDate());
    const mine = new Set(state.shifts.filter((s) => s.employee_id === employeeId).map((s) => s.shift_date));
    const waiting = new Set(requests.map((r) => r.shifts.shift_date));

    let html = WD_SHORT.map((w) => `<div class="wd">${w}</div>`).join("") + "<div></div>".repeat(offset);
    for (let d = 1; d <= days; d++) {
      const date = dateStrFor(state.year, state.month, d);
      const kind = mine.has(date) ? "work" : waiting.has(date) ? "wait" : "";
      const cls = ["mini-day", kind, date === todayStr ? "today" : "", date === selected ? "selected" : ""].filter(Boolean).join(" ");
      html += `<button type="button" class="${cls}" ${kind ? `onclick="${onPick}('${date}')"` : "disabled"}>${d}</button>`;
    }
    grid.innerHTML = html;
    document.getElementById(`${prefix}Title`).textContent = `${MONTHS[state.month]} ${state.year}`;

    const line = (pvzName, time, tail) => `<div><b>${escapeHtml(pvzName || "—")}</b> · ${time}${tail ? ` · ${tail}` : ""}</div>`;
    const linkLine = (s, pvz) => `<button type="button" class="mi-link" onclick="App.openShiftInCalendar('${s.id}', '${employeeId}')"><b>${escapeHtml(pvz?.name || "—")}</b> · ${shiftTimeLabel(s)}${showMoney ? ` · ${fmtRub(shiftAmount(s, pvz))}` : ""}${ico("calendar-days")}</button>${matesLine(matesOf(s), who)}`;
    let info = mine.size || waiting.size ? "Нажмите на отмеченный день" : "В этом месяце смен пока нет";
    if (selected && (mine.has(selected) || waiting.has(selected))) {
      const done = state.shifts.filter((s) => s.employee_id === employeeId && s.shift_date === selected).map((s) => {
        const pvz = state.pvz.find((p) => p.id === s.pvz_id);
        return linkLine(s, pvz);
      });
      const asked = requests.filter((r) => r.shifts.shift_date === selected).map((r) =>
        line(r.shifts.pvz?.name, `${(r.requested_start_time || r.shifts.start_time).slice(0,5)}–${(r.requested_end_time || r.shifts.end_time).slice(0,5)}`, "заявка"));
      info = `<div>${fmtDMYW(selected)}</div>` + done.concat(asked).join("");
    }
    document.getElementById(`${prefix}Info`).innerHTML = info;
    refreshIcons();
  }

  function renderMyCalendar() {
    renderMiniCalendar({
      prefix: "mini", employeeId: state.employee.id, selected: state.miniDay, showMoney: true,
      onPick: "App.pickMiniDay", requests: myRequestsForMonth(), who: "вместе с вами",
    });
  }

  function pickMiniDay(date) {
    state.miniDay = state.miniDay === date ? null : date;
    renderMyCalendar();
  }

  function slideTo(box, i) {
    box.scrollTo({ left: i * box.clientWidth, behavior: "smooth" });
  }
  function heroSlide(i) {
    slideTo(document.getElementById("heroSlides"), i);
  }

  // Подсветка точки (вкладки) под слайдами; по нажатию на точку — переход к слайду
  function bindSlides(slides, dots) {
    if (!slides || !dots) return;
    const buttons = [...dots.querySelectorAll("button")];
    const mark = () => {
      const i = Math.round(slides.scrollLeft / (slides.clientWidth || 1));
      buttons.forEach((b, n) => b.classList.toggle("active", n === i));
    };
    slides.addEventListener("scroll", mark, { passive: true });
    buttons.forEach((b, n) => { b.onclick = () => slideTo(slides, n); });
    mark();
  }

  bindSlides(document.getElementById("heroSlides"), document.getElementById("heroDots"));

  function paintProfileAvatar() {
    const e = state.employee;
    const emojiEl = document.getElementById("profileAvatarEmoji");
    const imgEl = document.getElementById("profileAvatarImg");
    if (emojiEl) emojiEl.textContent = e.avatar_emoji || "👤";
    if (imgEl) {
      const photo = tgPhotoOf(e);
      paintHeroBg(document.getElementById("heroBg"), photo);
      if (photo) {
        imgEl.onerror = () => { imgEl.style.display = "none"; paintHeroBg(document.getElementById("heroBg"), null); };
        imgEl.referrerPolicy = "no-referrer";
        imgEl.src = photo;
        imgEl.style.display = "block";
      } else {
        imgEl.style.display = "none";
        imgEl.removeAttribute("src");
      }
    }
  }

  function renderProfile() {
    const e = state.employee;
    const avatarEl = document.getElementById("profileAvatar");
    if (avatarEl) {
      paintProfileAvatar();
      const frame = e.avatar_frame || DEFAULT_FRAME_COLOR;
      avatarEl.style.boxShadow = `0 0 0 4px ${frame}`;
      document.getElementById("profileHero").style.setProperty("--frame", frame);
    }
    const nameEl = document.getElementById("profileName");
    if (nameEl) nameEl.textContent = e.full_name;
    const roleEl = document.getElementById("profileRole");
    if (roleEl) roleEl.textContent = e.position || "Сотрудник";
    const tgEl = document.getElementById("profileTgId");
    if (tgEl) tgEl.textContent = e.tg_username ? `@${e.tg_username}` : `${e.tg_id}`;
    renderMyCalendar();
    if (state.demo) return;

    const myShifts = state.shifts.filter((s) => s.employee_id === e.id && inPayPeriod(s.shift_date, state.payPeriod));
    const myWorked = myShifts.filter(Pay.isWorked);
    document.getElementById("statShifts").textContent = myWorked.length;
    const totalHours = myWorked.reduce((sum, s) => sum + hoursBetween(s.start_time, s.end_time), 0);
    document.getElementById("statHours").textContent = Math.round(totalHours);
    document.getElementById("statShiftsLabel").textContent = plural(myWorked.length, "смена", "смены", "смен");
    document.getElementById("statHoursLabel").textContent = plural(Math.round(totalHours), "час", "часа", "часов");

    const incomeContainer = document.getElementById("incomeContainer");
    let total = 0;

    const pendingRows = myRequestsForMonth()
      .filter((r) => inPayPeriod(r.shifts.shift_date, state.payPeriod))
      .map((r) => {
        const s = r.shifts;
        const start = r.requested_start_time || s.start_time;
        const end = r.requested_end_time || s.end_time;
        return `<div class="profile-income-item">
          <div class="left"><div class="title"><i data-lucide="clock"></i> ${escapeHtml(s.pvz?.name || "—")}</div><div class="desc">${fmtDMY(s.shift_date)}, ${start.slice(0,5)}–${end.slice(0,5)} • заявка на рассмотрении</div></div>
          <div class="right" style="color:var(--text-secondary); font-weight:500;">—</div>
        </div>`;
      });

    const confirmedRows = myShifts
      .slice()
      .sort((a, b) => a.shift_date.localeCompare(b.shift_date))
      .map((s) => {
        const pvz = state.pvz.find((p) => p.id === s.pvz_id);
        const amount = shiftAmount(s, pvz);
        total += amount;
        return `<div class="profile-income-item">
          <div class="left"><div class="title"><i data-lucide="building-2"></i> ${escapeHtml(pvz?.name || "—")}</div><div class="desc">${fmtDMY(s.shift_date)}, ${shiftTimeLabel(s)}</div></div>
          <div class="right">${fmtRub(amount)}</div>
        </div>`;
      });

    allowancesFor(e.id, state.payPeriod).forEach((a) => {
      total += a.amount;
      confirmedRows.push(`<div class="profile-income-item">
          <div class="left"><div class="title"><i data-lucide="plus-circle"></i> Надбавка: ${escapeHtml(a.kind)}</div></div>
          <div class="right">${fmtRub(a.amount)}</div>
        </div>`);
    });
    const myAcc = acceptanceFor(e.id, state.payPeriod);
    if (myAcc) {
      total += myAcc;
      confirmedRows.push(`<div class="profile-income-item">
          <div class="left"><div class="title"><i data-lucide="package-check"></i> Приёмка</div></div>
          <div class="right">${myAcc > 0 ? "+" : "−"}${fmtRub(Math.abs(myAcc))}</div>
        </div>`);
    }
    const marks = state.employee.is_admin ? marksHtml(myShifts) : "";
    if (marks) confirmedRows.push(`<div class="profile-income-item"><div class="left"><div class="title"><i data-lucide="plus"></i> Отметки</div><div class="desc">${marks}</div></div></div>`);
    const rows = pendingRows.concat(confirmedRows);

    incomeContainer.innerHTML = periodToggleHtml() + (rows.join("") || `<div class="center-msg">Пока нет данных за выбранный период</div>`);
    document.getElementById("profileTotal").textContent = fmtRub(total);
    document.getElementById("statIncome").textContent = fmtRub(total);

    if (state.notif) {
      document.getElementById("remindMinutes").value = state.notif.remind_minutes ?? 120;
      document.getElementById("dailyTime").value = state.notif.daily_time?.slice(0,5) || "08:00";
      document.getElementById("repeatMinutes").value = state.notif.repeat_minutes ?? 0;
    }
    refreshIcons();
  }

  // ---------------- ТЕМА (модалка) ----------------
  function openThemePickerModal() {
    const current = getCurrentTheme();
    const tile = (t) => {
      const c = THEME_PREVIEW[t.id];
      const active = current === t.id;
      return `
        <button type="button" class="theme-tile ${active ? "active" : ""}"
                onclick="App.setTheme('${t.id}')">
          <div class="theme-swatch" style="background:${c.bg};">
            <span class="dot-a" style="background:${c.accent};"></span>
            <span class="bar" style="background:${c.card};"></span>
            <span class="dot-a" style="background:${c.accent};"></span>
          </div>
          <span class="theme-name">${escapeHtml(t.name)}</span>
        </button>`;
    };

    const lightThemes = THEMES.filter(t => !t.dark && !t.ny);
    const darkThemes  = THEMES.filter(t => t.dark && !t.ny);
    const nyThemes    = THEMES.filter(t => t.ny);

    openModal("Тема приложения", `
      <div class="theme-section-title">Светлые</div>
      <div class="theme-grid">${lightThemes.map(tile).join("")}</div>
      <div class="theme-section-title">Тёмные</div>
      <div class="theme-grid">${darkThemes.map(tile).join("")}</div>
      <div class="theme-section-title">🎄 Новогодние</div>
      <div class="theme-grid">${nyThemes.map(tile).join("")}</div>
    `, null);
  }

  // ---------------- РАМКА ИКОНКИ ----------------
  function openAvatarFrameModal() {
    const current = state.employee.avatar_frame || DEFAULT_FRAME_COLOR;
    const presetColors = ["#ffd700","#ff3b30","#34c759","#007aff","#8e44ad","#ff9500","#e91e63","#00bcd4","#8e8e93","#1c1c1e"];
    openModal("Цвет рамки иконки", `
      <div style="font-size:12px; color:var(--text-secondary); margin-bottom:12px; line-height:1.5;">
        Рамка отображается всегда. Выберите цвет.
      </div>
      <div style="display:flex; justify-content:center; margin-bottom:16px;">
        <div id="framePreview" style="
          width: 80px; height: 80px; border-radius: 50%;
          display: flex; align-items: center; justify-content: center;
          font-size: 36px;
          box-shadow: 0 0 0 4px ${current};
          background: var(--card-secondary);
        ">${state.employee.avatar_emoji || "👤"}</div>
      </div>
      <label>Цвет рамки</label>
      <div id="frameColorGrid" style="display:flex; gap:8px; flex-wrap:wrap; margin-top:6px; justify-content:center;">
        ${presetColors.map(c => `
          <button type="button"
                  data-color="${c}"
                  onclick="App._pickFrameColor('${c}')"
                  style="width:36px;height:36px;border-radius:50%;background:${c};
                         border:3px solid ${c === current ? "var(--text)" : "var(--border)"};
                         cursor:pointer; padding:0;"></button>
        `).join("")}
      </div>
    `, async () => {
      const color = document.getElementById("f_frame_color")?.value || current;
      try {
        await Api.updateEmployee(state.employee.id, { avatar_frame: color });
        state.employee.avatar_frame = color;
        const me = state.employees.find((e2) => e2.id === state.employee.id);
        if (me) me.avatar_frame = color;
        toast("✅ Рамка обновлена");
        renderProfile();
        renderEmployees();
        closeModal();
      } catch (e) { toast("🚫 " + e.message); }
    });
  }

  // выбор цвета рамки по тапу на кружочек
  function _pickFrameColor(color) {
    let hidden = document.getElementById("f_frame_color");
    if (!hidden) {
      hidden = document.createElement("input");
      hidden.type = "hidden";
      hidden.id = "f_frame_color";
      document.getElementById("modalBox").appendChild(hidden);
    }
    hidden.value = color;

    const preview = document.getElementById("framePreview");
    if (preview) preview.style.boxShadow = `0 0 0 4px ${color}`;

    document.querySelectorAll("#frameColorGrid button").forEach((btn) => {
      const c = btn.dataset.color;
      btn.style.border = c === color ? "3px solid var(--text)" : "3px solid var(--border)";
    });
  }

  function changeAvatar() {
    const emojis = [
      "👤","😊","😎","🧑‍💻","👨‍💼","👩‍💼","🦊","🐱","🐶","🦄","⭐","🔥","💪","🎯","🚀","🌟",
      "😀","😄","🙂","😉","🤓","🥳","😇","🤠","👻","🤖","🐻","🐼","🐨","🐯","🦁","🐸",
      "🐵","🐷","🐮","🦉","🦋","🌸","🍀","🍎","🍕","☕","⚽","🏀","🎮","🎧","📚","✏️",
      "💎","🎨","🎵","🌈","☀️","🌙","❄️","⚡","🔥","💧","🌊","🏔️","🚗","✈️","⚓","🏆",
    ];
    const e = state.employee;
    const photoMode = e.avatar_use_photo !== false;
    const ring = (on) => on ? "box-shadow:0 0 0 2px var(--accent);" : "";
    const tile = "border:none; background:var(--card-secondary); border-radius:10px; padding:0; cursor:pointer; aspect-ratio:1/1; width:100%; display:flex; align-items:center; justify-content:center; line-height:1; font-size:22px;";
    openModal("Выберите аватар", `
      <div style="display:grid; grid-template-columns:repeat(6,1fr); gap:6px; font-size:22px; text-align:center; max-height:280px; overflow-y:auto; padding:4px;">
        <button type="button" onclick="App._pickTelegramPhoto()" title="Фото из Telegram" style="${tile} ${ring(photoMode)} color:var(--accent);"><i data-lucide="camera" style="width:22px;height:22px;display:block;"></i></button>
        ${emojis.map((em) => `<button type="button" onclick="App._pickAvatar('${em}')" style="${tile} ${ring(!photoMode && e.avatar_emoji === em)}">${em}</button>`).join("")}
      </div>
      <div style="font-size:11px; color:var(--text-secondary); margin-top:8px; line-height:1.4;">
        <i data-lucide="camera" style="width:11px;height:11px;vertical-align:-1px;"></i> — фото из вашего Telegram. Если оно скрыто настройками приватности, показывается выбранный значок.
      </div>
    `, null);
    refreshIcons();
  }

  async function _pickTelegramPhoto() {
    const url = myTgPhotoUrl() || tgPhotoOf({ avatar_photo_url: state.employee.avatar_photo_url });
    if (!url) {
      toast("📷 Фото Telegram недоступно — возможно, оно скрыто в настройках приватности");
      return;
    }
    closeModal();
    state.employee.avatar_use_photo = true;
    state.employee.avatar_photo_url = url;
    paintProfileAvatar();
    if (!state.demo) {
      try {
        await Api.updateEmployee(state.employee.id, { avatar_use_photo: true, avatar_photo_url: url });
        const me = state.employees.find((x) => x.id === state.employee.id);
        if (me) { me.avatar_use_photo = true; me.avatar_photo_url = url; }
        renderEmployees();
      } catch (e) { toast("🚫 " + e.message); }
    }
  }

  async function _pickAvatar(emoji) {
    closeModal();
    state.employee.avatar_emoji = emoji;
    state.employee.avatar_use_photo = false;
    paintProfileAvatar();
    if (!state.demo) {
      try {
        await Api.updateEmployee(state.employee.id, { avatar_emoji: emoji, avatar_use_photo: false });
        const me = state.employees.find((e) => e.id === state.employee.id);
        if (me) { me.avatar_emoji = emoji; me.avatar_use_photo = false; }
        renderEmployees();
      } catch (e) { toast("🚫 " + e.message); }
    }
  }

  async function saveNotificationSettings() {
    if (state.demo) return;
    const fields = {
      remind_minutes: Number(document.getElementById("remindMinutes").value),
      daily_time: document.getElementById("dailyTime").value,
      repeat_minutes: Number(document.getElementById("repeatMinutes").value),
    };
    try {
      await Api.saveNotificationSettings(fields);
      toast("🔔 Настройки сохранены");
    } catch (e) { toast("🚫 " + e.message); }
  }

  // ---------------- УПРАВЛЕНИЕ ----------------
  // Зарплата сотрудника за период открытого месяца: смены + бонусы + надбавки + приёмка − штрафы
  function salaryOf(e, period) {
    const empShifts = state.shifts.filter((s) => s.employee_id === e.id && inPayPeriod(s.shift_date, period));
    const base = empShifts.reduce((sum, s) => sum + shiftAmount(s, state.pvz.find((p) => p.id === s.pvz_id)), 0);
    const bf = state.bonusesFines.filter((b) => b.employee_id === e.id && bfInPeriod(b, period));
    const bonuses = bf.filter((b) => b.kind === "bonus");
    const fines = bf.filter((b) => b.kind === "fine");
    const bonusSum = bonuses.reduce((s, b) => s + Number(b.amount), 0);
    const fineSum = fines.reduce((s, b) => s + Number(b.amount), 0);
    const al = allowancesFor(e.id, period);
    const alSum = al.reduce((s, a) => s + a.amount, 0);
    const accSum = acceptanceFor(e.id, period);
    const amount = base + bonusSum + alSum + accSum - fineSum;
    return { empShifts, base, bonuses, fines, bonusSum, fineSum, al, alSum, accSum, amount };
  }

  function renderManagement() {
    const listEl = document.getElementById("financeEmployeeList");
    if (!listEl) return;
    if (!state.employee.is_admin || state.demo) return;

    renderDataBlock();

    let fund = 0, totalShiftsAll = 0;
    // начальники (Иван, Светлана) не участвуют в зарплатах
    const activeEmployees = state.employees.filter((e) => (e.is_active !== false || e.terminated_at) && !isBoss(e));

    const rows = activeEmployees.map((e) => {
      const { empShifts, base, bonuses, fines, bonusSum, fineSum, al, alSum, accSum, amount } = salaryOf(e, state.payPeriod);
      fund += amount;
      // подпись «с учётом…» — только если у человека есть надбавки, бонусы или штрафы
      const parts = [];
      if (al.length) parts.push(`надбавки (${al.map((a) => escapeHtml(a.kind)).join(", ")}) +${fmtRub(alSum)}`);
      if (accSum) parts.push(`приёмки ${accSum > 0 ? "+" : "−"}${fmtRub(Math.abs(accSum))}`);
      if (bonusSum) parts.push(`бонуса +${fmtRub(bonusSum)}`);
      if (fineSum) parts.push(`штрафа −${fmtRub(fineSum)}`);
      const withNote = parts.length ? `<div class="details" style="color:var(--accent);">с учётом ${parts.join(", ")}</div>` : "";
      const workedN = empShifts.filter(Pay.isWorked).length;
      const pluses = marksHtml(empShifts);
      totalShiftsAll += workedN;

      const empPvzIds = new Set(empShifts.map((s) => s.pvz_id));
      const markets = new Set([...empPvzIds].map((id) => state.pvz.find((p) => p.id === id)?.marketplace).filter(Boolean));

      return `<div class="finance-employee">
        <div class="left">
          <div class="name">${escapeHtml(fullName(e))}</div>
          <div class="details">${workedN} смен • ${fmtRub(base)} по тарифам ПВЗ</div>
          ${pluses ? `<div class="details">${pluses}</div>` : ""}
          ${withNote}
          ${bonuses.map((b) => `<div class="bonus-list"><span>Бонус: +${b.amount}₽ ${b.reason ? "(" + escapeHtml(b.reason) + ")" : ""}</span><button class="bf-del" title="Удалить" onclick="App.deleteBonusFine('${b.id}')"><i data-lucide="x"></i></button></div>`).join("")}
          ${fines.map((b) => `<div class="fine-list"><span>Штраф: -${b.amount}₽ ${b.reason ? "(" + escapeHtml(b.reason) + ")" : ""}</span><button class="bf-del" title="Удалить" onclick="App.deleteBonusFine('${b.id}')"><i data-lucide="x"></i></button></div>`).join("")}
        </div>
        <div class="right">
          ${[...markets].map((m) => `<span class="market-tag ${m}">${m.toUpperCase()}</span>`).join("")}
          <span class="amount">${fmtRub(amount)}</span>
        </div>
      </div>`;
    }).join("");

    renderAllowances();
    renderAcceptance();
    const viewBtn = (val, label) => `<button type="button" class="${state.payView === val ? "active" : ""}" onclick="App.setPayView('${val}')">${label}</button>`;
    listEl.innerHTML = `<div class="period-toggle">${viewBtn("list", "Суммы")}${viewBtn("payout", "Когда выдать")}</div>` + (state.payView === "payout"
      ? payoutHtml(activeEmployees)
      : periodToggleHtml() + roundToggleHtml() + (rows || `<div class="center-msg">Нет сотрудников</div>`));
    document.getElementById("totalFund").textContent = fmtRub(fund);
    document.getElementById("totalFundSub").innerHTML = `${activeEmployees.length} сотрудников • <span>${totalShiftsAll}</span> смен за месяц`;
    document.getElementById("financeGrandTotal").textContent = fmtRub(fund);

    // ПВЗ разбиты на две колонки: WB слева, Ozon справа
    const pvzItemHtml = (p) => `
      <div class="pvz-grid-item">
        <button class="pvz-edit-rate" onclick="App.openPvzRateModal('${p.id}')" title="Тарифы"><i data-lucide="pencil"></i></button>
        <button class="pvz-remove" onclick="App.deletePvzConfirm('${p.id}')" title="Удалить"><i data-lucide="x"></i></button>
        <span class="dot" style="background:${p.color};"></span>
        <span class="pvz-name">${escapeHtml(p.name)}</span>
      </div>`;

    const wbList = state.pvz.filter(p => p.marketplace === "wb");
    const ozonList = state.pvz.filter(p => p.marketplace === "ozon");

    const wbEl = document.getElementById("pvzTagRowWb");
    const ozonEl = document.getElementById("pvzTagRowOzon");
    renderPaySettingsCard();
    if (wbEl) wbEl.innerHTML = wbList.map(pvzItemHtml).join("") || `<div class="center-msg" style="padding:10px 0; font-size:11px;">Нет ПВЗ</div>`;
    if (ozonEl) ozonEl.innerHTML = ozonList.map(pvzItemHtml).join("") || `<div class="center-msg" style="padding:10px 0; font-size:11px;">Нет ПВЗ</div>`;
    refreshIcons();
  }

  // ---------------- ТАРИФЫ ПВЗ ----------------
  const monthStartStr = () => ShiftClock.today().slice(0, 8) + "01";

  // Общие ставки (pay_settings): краткая карточка в «Управлении ПВЗ» и окно правки с историей по датам.
  // Форма и проверки общие с админкой: js/pay-editor.js
  function renderPaySettingsCard() {
    const el = document.getElementById("paySettingsRow");
    if (!el) return;
    const cur = Pay.settingsOn(state.paySettings, ShiftClock.today());
    el.innerHTML = `<div class="pay-settings-card">
      <div><div class="ps-title">Общие ставки</div>
        <div class="ps-sum">${escapeHtml(PayEditor.summary(cur))}</div></div>
      ${state.paySettings ? `<button type="button" onclick="App.openPaySettingsModal()" title="Изменить ставки"><i data-lucide="pencil"></i></button>` : ""}
    </div>`;
  }

  async function openPaySettingsModal() {
    try { state.paySettings = await Api.getPaySettings(); } catch (e) { return toast("🚫 Не загрузились общие ставки: " + (e.message || e)); }
    const cur = Pay.settingsOn(state.paySettings, ShiftClock.today());
    openModal("Общие ставки", PayEditor.settingsHtml(state.paySettings, cur, monthStartStr()), async () => {
      const plan = PayEditor.planSettings(PayEditor.readSettings(document.getElementById("modalBox")), state.paySettings);
      if (plan.error) return toast(plan.error);
      if (!plan.ops.length) return closeModal(); // ничего не менялось
      try {
        await PayEditor.applySettings(plan.ops, Api);
        state.paySettings = await Api.getPaySettings();
        toast("✅ Ставки сохранены");
        renderAll();
        closeModal();
      } catch (e) {
        state.paySettings = await Api.getPaySettings().catch(() => state.paySettings);
        toast("🚫 " + (e.message || e));
      }
    });
  }

  async function openPvzRateModal(pvzId) {
    const pvz = state.pvz.find((p) => p.id === pvzId);
    if (!pvz) return;
    const startVal = (pvz.default_start_time || "09:00").slice(0, 5);
    const endVal = (pvz.default_end_time || "21:00").slice(0, 5);
    // правила могли поменять в админке, пока приложение было открыто
    try { state.payRules = await Api.getPayRules(); } catch (e) { console.warn("Фикс. суммы не обновились:", e); }
    const cur = Pay.settingsOn(state.paySettings, ShiftClock.today());

    openModal(`Тариф: ${pvz.name}`, `
      ${formSection("Оплата", "wallet", `
        <div class="form-hint">
          Полная смена (от открытия до закрытия) — фиксированная сумма. Любая другая смена: часы × ${cur.rate_early} ₽/ч, если началась до ${cur.late_from}:00, и × ${cur.rate_late} ₽/ч, если с ${cur.late_from}:00 (общие ставки, меняются в «Управлении ПВЗ»).
          Стажёры: полная смена ${cur.trainee_full} ₽ (не больше суммы ПВЗ), остальные смены по ${cur.trainee_hourly} ₽/ч.
        </div>
        <label>Полная смена, ₽</label>
        <input type="number" id="f_full_pay" min="0" value="${Number(pvz.full_shift_pay || 0)}">`)}
      ${formSection("Часы работы", "clock", `
        <div class="form-row2">
          <div><label>Открытие</label><input type="time" id="f_dstart" value="${startVal}"></div>
          <div><label>Закрытие</label><input type="time" id="f_dend" value="${endVal}"></div>
        </div>`)}
      ${state.payRules ? formSection("Фиксированные суммы", "banknote", PayEditor.fixedHtml(state.payRules.filter((r) => r.pvz_id === pvz.id), monthStartStr())) : ""}
      ${pvz.marketplace === "wb" ? formSection("Wildberries", "package", `
        <label>ID ПВЗ в WB (из файла приёмки)</label>
        <input type="text" id="f_wb_id" inputmode="numeric" placeholder="например, 50211720" value="${escapeHtml(pvz.wb_id || "")}">`) : ""}
    `, async () => {
      const full_shift_pay = Number(document.getElementById("f_full_pay").value);
      const default_start_time = document.getElementById("f_dstart").value;
      const default_end_time = document.getElementById("f_dend").value;
      if (!(full_shift_pay > 0)) return toast("Укажите сумму за полную смену");
      if (!default_start_time || !default_end_time || default_start_time >= default_end_time) {
        return toast("Время закрытия должно быть позже открытия");
      }
      const wbEl = document.getElementById("f_wb_id");
      const fields = { full_shift_pay, default_start_time, default_end_time };
      if (wbEl) {
        const wb = wbEl.value.trim();
        if (wb && state.pvz.some((p) => p.id !== pvz.id && String(p.wb_id || "").trim() === wb)) return toast("Такой ID WB уже указан у другого ПВЗ");
        if ("wb_id" in pvz || wb) fields.wb_id = wb || null;
      }
      // фикс. суммы проверяем до записи, чтобы не сохранить половину
      const plan = state.payRules ? PayEditor.planFixed(PayEditor.readFixed(document.getElementById("modalBox")), pvz.id) : { ops: [] };
      if (plan.error) return toast(plan.error);
      try {
        await Api.updatePvz(pvz.id, fields);
        if (plan.ops.length) await PayEditor.applyFixed(plan.ops, Api);
        toast("✅ Тариф обновлён");
        state.pvz = await Api.getPvzList();
        state.payRules = await Api.getPayRules().catch(() => state.payRules);
        renderManagement();
        renderCalendar();
        renderProfile();
        closeModal();
      } catch (e) {
        state.payRules = await Api.getPayRules().catch(() => state.payRules);
        toast(/duplicate|unique/i.test(e.message || "") ? "🚫 Такое правило (промежуток и дата) уже есть" : "🚫 " + (e.message || e));
      }
    });
  }

  // ---- Сверка смен: рассылка в бота перед зарплатой + кто отметился ----

  // период сверки считается от текущей даты: 1–15 числа → «с 1 по 15» этого месяца,
  // с 16-го → «с 16 по последний день» этого месяца (30 или 31, в феврале 28/29)
  function checkPeriod(date = new Date()) {
    const y = date.getFullYear(), m = date.getMonth();
    const first = date.getDate() <= 15;
    const last = new Date(y, m + 1, 0).getDate();
    return {
      label: `${first ? "с 1 по 15" : `с 16 по ${last}`} ${MONTHS_GEN[m]}`,
      end: new Date(y, m, first ? 15 : last), // день зарплаты
    };
  }

  // сверка актуальна, пока не наступил день зарплаты (15-е или последний день месяца)
  function isCheckActive(createdAt) {
    const end = checkPeriod(new Date(createdAt)).end;
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), t.getDate()) < end;
  }

  // ссылка на Яну (кому писать при расхождениях): t.me по её username
  function yanaLink() {
    const y = (state.employees || []).find((e) => isYana(e) && e.is_active !== false);
    const u = String(y?.tg_username || "").replace(/^@/, "");
    return /^[A-Za-z0-9_]{4,32}$/.test(u) ? `https://t.me/${u}` : "";
  }

  function defaultCheck() {
    const { label } = checkPeriod();
    const link = yanaLink();
    const contact = link ? `пишите Яне: ${link}` : "пишите Яне в личку";
    return {
      title: `Сверка смен ${label}`,
      body: `Всем добрый вечер!\n\nПросьба сверить свои смены ${label} включительно 🙏\n\nЕсли есть расхождения с графиком — ${contact} 🙏\n\nЕсли всё хорошо и нареканий нет — нажмите кнопку «Всё в порядке» под этим сообщением.\n\nНужны отметки абсолютно ОТ ВСЕХ!`,
    };
  }

  async function openCheckModal() {
    const def = defaultCheck();
    openModal("Сверка смен", `
      <div class="imp-hint">Сообщение уйдёт в бота всем сотрудникам с доступом (кроме Ивана и Светланы). Под ним кнопка «Всё в порядке», ниже будет видно, кто отметился.</div>
      <label>Текст сообщения</label>
      <textarea id="f_check_body" rows="9" style="width:100%; box-sizing:border-box; padding:8px; border:1px solid var(--border); border-radius:8px; background:transparent; color:var(--text); font:inherit; font-size:13px;">${escapeHtml(def.body)}</textarea>
      <input type="hidden" id="f_check_title" value="${escapeHtml(def.title)}">
      <button class="imp-apply" id="checkSendBtn" style="margin-top:8px;" onclick="App._checkSend()"><i data-lucide="send"></i> Отправить всем</button>
      <div id="checkStatus" style="margin-top:14px;"><div class="skeleton sm"></div><div class="skeleton sm"></div></div>
    `, null);
    await _checkReload();
  }

  async function _checkReload() {
    const el = document.getElementById("checkStatus");
    if (!el) return;
    try {
      const c = await Api.getLatestScheduleCheck();
      // в день зарплаты старая сверка очищается: список «кто отметился» больше не нужен
      if (!c || !isCheckActive(c.created_at)) { el.innerHTML = emptyState({ icon: "clipboard-check", title: "Активной сверки нет", text: "Отправьте сообщение сотрудникам, здесь появятся отметки", action: { label: "Отправить сверку", icon: "send", onclick: "App._checkSend()" } }); return; }
      const rank = (r) => (r.status === "ok" ? 1 : 0);
      const reps = c.replies.slice().sort((a, b) => rank(a) - rank(b) || fullName(a.employees).localeCompare(fullName(b.employees), "ru"));
      const ok = reps.filter((r) => r.status === "ok").length;
      const when = new Date(c.created_at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const rows = reps.map((r) => {
        const mark = r.status === "ok" ? `<span class="mk-ok">${ico("circle-check")}</span>` : r.status === "failed" ? `<span class="mk-bad">${ico("triangle-alert")} не доставлено</span>` : `<span class="mk-wait">${ico("hourglass")}</span>`;
        return `<div class="finance-employee"><div class="left"><div class="name" style="font-size:13px;">${escapeHtml(fullName(r.employees) || "—")}</div></div><div class="right"><span>${mark}</span></div></div>`;
      }).join("");
      el.innerHTML = `
        <div style="font-weight:600; font-size:13px;">${escapeHtml(c.title)} • ${when}</div>
        <div class="imp-hint" style="margin:4px 0 6px;">Отметились: <b>${ok}</b> из ${reps.length}</div>
        ${ok < reps.length ? `<button class="al-add-btn" id="checkResendBtn" onclick="App._checkResend('${c.id}')">Напомнить не отметившимся</button>` : ""}
        ${rows}`;
      refreshIcons();
    } catch (e) {
      el.innerHTML = `<div class="center-msg" style="font-size:11px;">Не удалось загрузить: ${escapeHtml(e.message || e)}</div>`;
    }
  }

  async function _checkSend() {
    const body = (document.getElementById("f_check_body")?.value || "").trim();
    const title = document.getElementById("f_check_title")?.value || "Сверка смен";
    if (!body) return toast("Введите текст сообщения");
    const n = state.employees.filter((e) => e.is_active !== false && !isBoss(e) && e.tg_id > 0).length;
    if (!(await ask({ icon: "send", danger: false, title: "Отправить сверку?", text: `Сообщение получат ${n ? n + " сотрудн." : "все сотрудники"} в боте.`, confirmLabel: "Отправить" }))) return;
    const btn = document.getElementById("checkSendBtn");
    if (btn) btn.disabled = true;
    try {
      const r = await Api.sendScheduleCheck({ title, body });
      toast(`✅ Отправлено: ${r.sent}${r.failed.length ? " • не дошло: " + r.failed.join(", ") : ""}`);
      await _checkReload();
    } catch (e) { toast("🚫 " + (e.message || e)); }
    finally { if (btn) btn.disabled = false; }
  }

  async function _checkResend(checkId) {
    if (!(await ask({ icon: "bell", danger: false, title: "Напомнить?", text: "Напоминание получат те, кто ещё не нажал «Всё в порядке».", confirmLabel: "Отправить" }))) return;
    const btn = document.getElementById("checkResendBtn");
    if (btn) btn.disabled = true;
    try {
      const r = await Api.sendScheduleCheck({ resend_check_id: checkId });
      toast(`✅ Напомнили: ${r.sent}${r.failed.length ? " • не дошло: " + r.failed.join(", ") : ""}`);
      await _checkReload();
    } catch (e) { toast("🚫 " + (e.message || e)); if (btn) btn.disabled = false; }
  }

  // ---- Приёмка (WB): блок внутри «Зарплаты по сотрудникам» ----
  const _accSum = (n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${fmtRub(Math.abs(n))}`;

  function renderAcceptance() {
    const stEl = document.getElementById("accStaged");
    const el = document.getElementById("accList");
    const cnt = document.getElementById("accCount");
    if (!el) return;
    const st = state.accStaged;
    if (stEl) {
      stEl.innerHTML = st
        ? `<div class="imp-hint" style="color:var(--text);">Загружено: файлов ${st.files}, строк ${st.rows.length}${st.errors.length ? `<br><span style="color:#ff3b30;">${st.errors.slice(0, 5).map(escapeHtml).join("<br>")}${st.errors.length > 5 ? `<br>…и ещё ${st.errors.length - 5}` : ""}</span>` : ""}<br>Можно добавить ещё файлы или нажать «Посчитать». <a href="#" onclick="App._accClear(); return false;" style="color:#ff3b30;">Очистить</a></div>`
        : "";
    }
    const list = state.acceptance.slice();
    if (cnt) cnt.textContent = list.length ? `(${list.length})` : "";
    if (!list.length) { el.innerHTML = `<div class="center-msg" style="padding:8px 0; font-size:11px;">За этот месяц данных о приёмке нет</div>`; return; }

    const empName = (id) => { const e = state.employees.find((x) => x.id === id); return e ? fullName(e) : "—"; };
    const wbPvz = state.pvz.filter((p) => p.marketplace === "wb");
    const decidable = list.filter((a) => (a.shares || []).length);
    const counted = list.filter((a) => a.status === "counted").reduce((s, a) => s + Number(a.amount), 0);
    const pending = decidable.filter((a) => a.status === "pending").length;

    const bulk = decidable.length ? `
      <div class="acc-bulk">
        <button onclick="App._accBulk('all')">${ico("check")} Засчитать все</button>
        <button onclick="App._accBulk('none')">${ico("x")} Не засчитывать все</button>
        <button onclick="App._accBulk('plus')">Только плюсы</button>
        <button onclick="App._accBulk('minus')">Только минусы</button>
        <button onclick="App._accBulk('reset')">${ico("undo-2")} Сбросить все</button>
        <button onclick="App._accDelAll()" style="color:#ff3b30;">${ico("trash-2")} Удалить все</button>
      </div>
      <div class="imp-hint" style="margin:6px 0 4px;">Засчитано: <b>${_accSum(counted)}</b>${pending ? ` • ждут решения: ${pending}` : ""}</div>` : "";

    const rows = list.map((a) => {
      const pvz = state.pvz.find((p) => p.id === a.pvz_id);
      const amountCls = Number(a.amount) < 0 ? "acc-neg" : "acc-pos";
      const delBtn = `<button class="al-btn" title="Удалить запись" onclick="App._accDel('${a.id}')"><i data-lucide="trash-2"></i></button>`;
      const head = `<div class="name" style="font-size:13px;">${escapeHtml(pvz?.name || a.address || "ПВЗ " + a.wb_pvz_id)} • ${fmtDMY(String(a.bonus_date).slice(0, 10))}</div>`;
      if (!pvz) {
        return `<div class="finance-employee acc-row"><div class="left">${head}
          <div class="details">ПВЗ с ID ${escapeHtml(a.wb_pvz_id)} не найден — выберите, какой это:</div>
          <div style="display:flex; gap:6px; margin-top:4px;">
            <select id="accAssign_${escapeHtml(a.wb_pvz_id)}" style="flex:1; min-width:0;">${wbPvz.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join("")}</select>
            <button class="al-add-btn" onclick="App._accAssign('${escapeHtml(a.wb_pvz_id)}')">Привязать</button>
          </div></div>
          <div class="right"><span class="amount ${amountCls}">${_accSum(Number(a.amount))}</span>${delBtn}</div></div>`;
      }
      const shares = a.shares || [];
      if (!shares.length) {
        return `<div class="finance-employee acc-row"><div class="left">${head}
          <div class="details">никто не работал с 9:00 — некому начислить</div></div>
          <div class="right"><span class="amount ${amountCls}">${_accSum(Number(a.amount))}</span>${delBtn}</div></div>`;
      }
      const parts = Acceptance.sharesOf(a), one = parts.some((x) => x.off);
      const names = parts.map((x) => `${escapeHtml(empName(x.employee_id))}${parts.length > 1 ? ` (${x.off ? "не засчитано" : _accSum(x.amount)})` : ""}`).join(", ");
      const pick = parts.length < 2 ? "" : `<div style="margin-top:4px; display:flex; flex-wrap:wrap; gap:6px;">${one
        ? `<button class="al-add-btn" onclick="App._accOnly('${a.id}','')">Разделить поровну</button>`
        : parts.map((x) => `<button class="al-add-btn" onclick="App._accOnly('${a.id}','${x.employee_id}')">Только ${escapeHtml(empName(x.employee_id))}</button>`).join("")}</div>`;
      const who = names + pick;
      const ctrl = a.status === "pending"
        ? `<button class="al-btn acc-yes" title="Засчитать" onclick="App._accSet('${a.id}','counted')"><i data-lucide="check"></i></button>
           <button class="al-btn acc-no" title="Не засчитывать" onclick="App._accSet('${a.id}','skipped')"><i data-lucide="x"></i></button>`
        : `<span class="acc-state ${a.status}">${a.status === "counted" ? "засчитано" : "не засчитано"}</span>
           <button class="al-btn" title="Отменить" onclick="App._accSet('${a.id}','pending')"><i data-lucide="undo-2"></i></button>`;
      return `<div class="finance-employee acc-row ${a.status}"><div class="left">${head}<div class="details">${who}</div></div>
        <div class="right"><span class="amount ${amountCls}">${_accSum(Number(a.amount))}</span>${ctrl}${delBtn}</div></div>`;
    }).join("");
    el.innerHTML = roundToggleHtml() + bulk + rows;
    refreshIcons();
  }

  async function _accPick(input) {
    const files = [...(input.files || [])];
    input.value = "";
    if (!files.length) return;
    if (typeof XLSX === "undefined" || typeof Acceptance === "undefined") return toast("🚫 Не загрузилась библиотека Excel. Откройте приложение заново");
    const all = [], errors = [];
    for (const f of files) {
      try {
        const parsed = Acceptance.parseWorkbook(XLSX, await f.arrayBuffer(), f.name);
        all.push(...parsed.rows); errors.push(...parsed.errors);
      } catch (e) { errors.push(`${f.name}: ${e.message || e}`); }
    }
    // файлы копятся: каждая новая загрузка добавляется к уже выбранным (на телефоне часто выбирается по одному)
    const prev = state.accStaged;
    state.accStaged = {
      files: (prev ? prev.files : 0) + files.length,
      rows: Acceptance.mergeRows([...(prev ? prev.rows : []), ...all]),
      errors: [...(prev ? prev.errors : []), ...errors],
    };
    renderAcceptance();
  }

  function _accClear() {
    state.accStaged = null;
    renderAcceptance();
  }

  async function _accCalc() {
    const st = state.accStaged;
    if (!st || !st.rows.length) return toast("Сначала загрузите файл(ы)");
    const btn = document.getElementById("accCalcBtn");
    if (btn) btn.disabled = true;
    try {
      const pvzList = await Api.getPvzList();
      state.pvz = pvzList;
      const months = [...new Set(st.rows.map((r) => r.date.slice(0, 7)))];
      const shifts = [];
      for (const ym of months) shifts.push(...(await Api.getShiftsForMonth(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1)));
      // приёмка считается за все дни месяца; в зарплату уходит во второй выплате
      const records = Acceptance.buildRecords(st.rows, pvzList, shifts);
      if (!records.length) { state.accStaged = null; renderManagement(); return toast("В файле нет строк — считать нечего"); }
      await Api.upsertAcceptance(records);
      state.acceptance = await Api.getAcceptance(state.year, state.month);
      state.accStaged = null;
      const unknown = new Set(records.filter((r) => !r.pvz_id).map((r) => r.wb_pvz_id)).size;
      const other = records.filter((r) => Number(r.bonus_date.slice(0, 4)) !== state.year || Number(r.bonus_date.slice(5, 7)) - 1 !== state.month).length;
      toast(`✅ Посчитано: ${records.length}${unknown ? ` • ПВЗ не найдено: ${unknown}` : ""}${other ? ` • за другие месяцы: ${other} (переключите месяц)` : ""}`);
      renderManagement();
    } catch (e) { toast("🚫 " + (e.message || e)); }
    finally { if (btn) btn.disabled = false; }
  }

  async function _accSet(id, status) {
    const a = state.acceptance.find((x) => x.id === id);
    if (!a) return;
    try {
      await Api.setAcceptanceStatus([id], status);
      a.status = status;
      renderManagement();
    } catch (e) { toast("🚫 " + (e.message || e)); }
  }

  // всю приёмку дня одному из смены (пустой empId — снова поровну)
  async function _accOnly(id, empId) {
    const a = state.acceptance.find((x) => x.id === id);
    if (!a) return;
    const shares = Acceptance.onlyShares(a, empId || null);
    try {
      await Api.setAcceptanceShares(id, shares);
      a.shares = shares;
      renderManagement();
    } catch (e) { toast("🚫 " + (e.message || e)); }
  }

  async function _accDel(id) {
    const a = state.acceptance.find((x) => x.id === id);
    if (!a) return;
    const pvz = state.pvz.find((p) => p.id === a.pvz_id);
    if (!(await ask({ title: "Удалить запись приёмки?", text: `${pvz?.name || "ПВЗ " + a.wb_pvz_id} • ${fmtDMY(String(a.bonus_date).slice(0, 10))} (${_accSum(Number(a.amount))})` }))) return;
    try {
      await Api.deleteAcceptance([id]);
      state.acceptance = state.acceptance.filter((x) => x.id !== id);
      renderManagement();
    } catch (e) { toast("🚫 " + (e.message || e)); }
  }

  async function _accDelAll() {
    const ids = state.acceptance.map((a) => a.id);
    if (!ids.length) return;
    if (!(await ask({ title: "Удалить всю приёмку?", text: `За ${MONTHS[state.month].toLowerCase()}: ${ids.length} шт. Засчитанные суммы пропадут из зарплаты.`, confirmLabel: "Удалить всё" }))) return;
    try {
      await Api.deleteAcceptance(ids);
      state.acceptance = [];
      renderManagement();
      toast("🗑 Приёмка за месяц удалена");
    } catch (e) { toast("🚫 " + (e.message || e)); state.acceptance = await Api.getAcceptance(state.year, state.month).catch(() => state.acceptance); renderManagement(); }
  }

  async function _accBulk(mode) {
    const rows = state.acceptance.filter((a) => (a.shares || []).length);
    const target = (a) => {
      const v = Number(a.amount);
      if (mode === "all") return "counted";
      if (mode === "none") return "skipped";
      if (mode === "plus") return v > 0 ? "counted" : "skipped";
      if (mode === "minus") return v < 0 ? "counted" : "skipped";
      return "pending";
    };
    const groups = { counted: [], skipped: [], pending: [] };
    rows.forEach((a) => { const t = target(a); if (a.status !== t) groups[t].push(a); });
    try {
      for (const st of Object.keys(groups)) {
        await Api.setAcceptanceStatus(groups[st].map((a) => a.id), st);
        groups[st].forEach((a) => { a.status = st; });
      }
      renderManagement();
    } catch (e) { toast("🚫 " + (e.message || e)); state.acceptance = await Api.getAcceptance(state.year, state.month).catch(() => state.acceptance); renderManagement(); }
  }

  // ПВЗ из файла не нашёлся по ID — привязываем выбранный ПВЗ и пересчитываем доли по этому ID
  async function _accAssign(wbId) {
    const sel = document.getElementById("accAssign_" + wbId);
    if (!sel || !sel.value) return;
    try {
      if (state.pvz.some((p) => String(p.wb_id || "").trim() === wbId)) return toast("Этот ID уже привязан к другому ПВЗ");
      await Api.updatePvz(sel.value, { wb_id: wbId });
      state.pvz = await Api.getPvzList();
      const mine = state.acceptance.filter((a) => a.wb_pvz_id === wbId);
      const shifts = await Api.getShiftsForMonth(state.year, state.month);
      const recs = Acceptance.buildRecords(mine.map((a) => ({ wbId, address: a.address || "", date: String(a.bonus_date).slice(0, 10), amount: Number(a.amount) })), state.pvz, shifts);
      await Api.upsertAcceptance(recs);
      state.acceptance = await Api.getAcceptance(state.year, state.month);
      toast("✅ ПВЗ привязан");
      renderManagement();
    } catch (e) { toast("🚫 " + (e.message || e)); }
  }

  // ---- Надбавки: блок вверху «Зарплаты по сотрудникам» ----
  function renderAllowances() {
    const el = document.getElementById("allowancesList");
    if (!el) return;
    const byEmp = (id) => state.employees.find((e) => e.id === id);
    const items = state.allowances.filter((a) => { const e = byEmp(a.employee_id); return e?.is_active !== false || e.terminated_at; });
    const cnt = document.getElementById("alCount");
    if (cnt) cnt.textContent = items.length ? `(${items.length})` : "";
    el.innerHTML = items.map((a) => {
      const got = allowancesFor(a.employee_id, state.payPeriod).find((x) => x.id === a.id)?.amount || 0;
      return `
      <div class="finance-employee al-row">
        <div class="left">
          <div class="name" style="font-size:13px;">${escapeHtml(fullName(byEmp(a.employee_id)) || "—")}</div>
          <div class="details">Тикеты${a.amount ? ` • ${fmtRub(a.amount)} за 2 недели` : " • 5 000 ₽ за 2 недели"}</div>
        </div>
        <div class="right">
          <span class="amount">+${fmtRub(got)}</span>
          <button class="al-btn" title="Изменить" onclick="App.openAllowanceModal('${a.id}')"><i data-lucide="pencil"></i></button>
          <button class="al-btn al-del" title="Удалить" onclick="App.deleteAllowanceConfirm('${a.id}')"><i data-lucide="x"></i></button>
        </div>
      </div>`;
    }).join("") || `<div class="center-msg" style="padding:8px 0; font-size:11px;">Никому не назначено</div>`;
    refreshIcons();
  }

  // назначить «Тикеты» сотруднику (сумма не вписана — 5 000 ₽ за каждые 2 недели)
  function openAllowanceModal(id) {
    const cur = id ? state.allowances.find((a) => a.id === id) : null;
    const empOptions = state.employees
      .filter((e) => (e.is_active !== false || e.terminated_at) && !isBoss(e))
      .map((e) => `<option value="${e.id}" ${cur?.employee_id === e.id ? "selected" : ""}>${escapeHtml(fullName(e))}</option>`).join("");
    openModal(cur ? "Изменить тикеты" : "Назначить тикеты", `
      <label>Сотрудник</label><select id="f_al_emp" ${cur ? "disabled" : ""}>${empOptions}</select>
      <label>Сумма за 2 недели, ₽ (если пусто — 5 000)</label>
      <input type="number" id="f_al_amount" inputmode="numeric" min="1" placeholder="5000" value="${cur?.amount ? Number(cur.amount) : ""}">
    `, async () => {
      const empId = document.getElementById("f_al_emp").value;
      const raw = document.getElementById("f_al_amount").value.trim();
      const amount = raw ? Number(raw) : null;
      if (!empId) return toast("Выберите сотрудника");
      if (raw && (!amount || amount <= 0)) return toast("Введите корректную сумму");
      try {
        if (cur) await Api.updateAllowance(cur.id, cur.type_id || null, amount, "Тикеты");
        else await Api.addAllowance(empId, null, amount, "Тикеты");
        state.allowances = await Api.getAllowances();
        toast("✅ Тикеты сохранены");
        renderManagement();
        renderProfile();
        closeModal();
      } catch (e) { toast("🚫 " + e.message); }
    });
  }

  async function deleteAllowanceConfirm(id) {
    const a = state.allowances.find((x) => x.id === id);
    if (!a) return;
    const emp = state.employees.find((e) => e.id === a.employee_id);
    if (!(await ask({ icon: "ticket", title: "Убрать тикеты?", text: emp ? fullName(emp) : "", confirmLabel: "Убрать" }))) return;
    try {
      await Api.deleteAllowance(id);
      state.allowances = await Api.getAllowances();
      renderManagement();
      renderProfile();
    } catch (e) { toast("🚫 " + e.message); }
  }

  function openBonusFineModal(kind) {
    const empOptions = state.employees
      .filter((e) => (e.is_active !== false || e.terminated_at))
      .map((e) => `<option value="${e.id}">${escapeHtml(fullName(e))}</option>`).join("");
    openModal((kind === "bonus" ? "Начислить бонус" : "Оформить штраф") + ` — ${MONTHS[state.month]} ${state.year}`, `
      <label>Сотрудник</label><select id="f_employee">${empOptions}</select>
      <label>Сумма, ₽</label><input type="number" id="f_amount" min="1" placeholder="1000">
      <label>Причина</label><input type="text" id="f_reason" placeholder="${kind === "bonus" ? "Качество работы" : "Опоздание"}">
    `, async () => {
      const employeeId = document.getElementById("f_employee").value;
      const amount = Number(document.getElementById("f_amount").value);
      const reason = document.getElementById("f_reason").value.trim();
      if (!employeeId) return toast("Выберите сотрудника");
      if (!amount || amount <= 0) return toast("Введите корректную сумму");
      try {
        await Api.addBonusFine(employeeId, kind, amount, reason, `${state.year}-${pad2(state.month + 1)}-01`);
        toast(kind === "bonus" ? "✅ Бонус добавлен" : "⚠️ Штраф добавлен");
        state.bonusesFines = await Api.getBonusesFines(state.year, state.month);
        renderManagement();
        renderProfile();
        closeModal();
      } catch (e) { toast("🚫 " + e.message); }
    });
  }

  async function deleteBonusFine(id) {
    const b = state.bonusesFines.find((x) => x.id === id);
    if (!b) return;
    const emp = state.employees.find((e) => e.id === b.employee_id);
    const what = b.kind === "bonus" ? "бонус" : "штраф";
    if (!(await ask({ title: `Удалить ${what}?`, text: [`${b.amount} ₽`, emp ? fullName(emp) : "", b.reason || ""].filter(Boolean).join(" • ") }))) return;
    try {
      await Api.deleteBonusFine(id);
      toast("✅ Удалено");
      state.bonusesFines = await Api.getBonusesFines(state.year, state.month);
      renderManagement();
      renderProfile();
      refreshIcons();
    } catch (e) { toast("🚫 " + e.message); }
  }

  function openAddPvzModal() {
    openModal("Добавить ПВЗ", `
      ${formSection("Основное", "store", `
        <label>Название</label><input type="text" id="f_name" placeholder="Название ПВЗ">
        <label>Маркетплейс</label>
        <select id="f_market"><option value="wb">WB</option><option value="ozon">Ozon</option></select>`)}
      ${formSection("Цвет в календаре", "palette", `
        <input type="color" id="f_color" value="#007aff">`)}
    `, async () => {
      const name = document.getElementById("f_name").value.trim();
      if (!name) return toast("Введите название");
      const marketplace = document.getElementById("f_market").value;
      const color = document.getElementById("f_color").value;
      try {
        await Api.addPvz(name, marketplace, color);
        toast("✅ ПВЗ добавлен, не забудьте настроить тарифы (✏️)");
        state.pvz = await Api.getPvzList();
        renderManagement();
        renderCalendar();
        closeModal();
      } catch (e) { toast("🚫 " + e.message); }
    });
  }

  async function deletePvzConfirm(id) {
    const name = state.pvz.find((p) => p.id === id)?.name || "";
    if (!(await ask({ title: `Удалить ПВЗ «${name}»?`, text: "Смены сохранятся в истории." }))) return;
    try {
      await Api.deletePvz(id);
      toast("✅ ПВЗ удалён");
      state.pvz = await Api.getPvzList();
      renderManagement();
      renderCalendar();
    } catch (e) { toast("🚫 " + e.message); }
  }

  async function bulkFreeMonthConfirm() {
    const label = `${MONTHS[state.month]} ${state.year}`;
    if (!(await ask({ icon: "calendar-plus", danger: false, title: "Создать свободные смены?", text: `На все дни (${label.toLowerCase()}) для всех ПВЗ, где смен ещё нет. Назначенные смены не тронем.`, confirmLabel: "Создать" }))) return;
    try {
      const count = await Api.bulkCreateFreeMonth(state.year, state.month);
      toast(count > 0 ? `✅ Создано свободных смен: ${count}` : "Нечего создавать — все дни уже заняты сменами");
      await reloadShifts();
      renderCalendar();
    } catch (e) {
      toast("🚫 " + e.message);
    }
  }

  // ---------------- АВТОИМПОРТ: ССЫЛКА И «ОБНОВИТЬ СЕЙЧАС» ----------------
  const SYNC_STATUS = { ok: `${ico("circle-check")} Всё применено`, attention: `${ico("triangle-alert")} Нужно внимание`, error: `${ico("circle-x")} Ошибка`, skipped: `${ico("pause")} Пропущено` };
  let syncLinks = [];

  function syncLinkTitle(l) {
    return l.last_month || "Месяц определится при первом запуске";
  }

  function syncLinkShort(url) {
    try {
      const u = new URL(url);
      const path = (u.pathname + u.search).replace(/^\//, "");
      return u.hostname + "/" + (path.length > 22 ? path.slice(0, 22) + "…" : path);
    } catch (_) { return url; }
  }

  function syncStatusHtml(l) {
    if (!l || !l.last_run_at) return '<div class="imp-hint" style="margin:6px 0 0;">Ещё не запускалась.</div>';
    const when = new Date(l.last_run_at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const cls = l.last_status === "error" ? "err" : l.last_status === "attention" ? "warn" : "";
    return `<div class="imp-sec ${cls}" style="margin-top:8px;"><div class="imp-sec-title">${SYNC_STATUS[l.last_status] || escapeHtml(l.last_status || "—")} · ${when}</div>
      <div class="imp-line">${escapeHtml(l.last_message || "").replace(/\n/g, "<br>")}</div></div>`;
  }

  function renderSyncModal() {
    const box = document.getElementById("syncModalBody");
    if (!box) return;
    const cards = syncLinks.map((l) => `
      <div style="border:1px solid var(--border); border-radius:14px; padding:10px; margin-bottom:8px; background:var(--card-bg); ${l.enabled ? "" : "opacity:0.6;"}">
        <div style="display:flex; align-items:center; gap:10px;">
          <div style="flex:1; min-width:0;">
            <div style="font-weight:700; font-size:14px; color:var(--text);">${escapeHtml(syncLinkTitle(l))}</div>
            <div style="font-size:11px; color:var(--text-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(syncLinkShort(l.url))}</div>
          </div>
          <div class="switch-small ${l.enabled ? "active" : ""}" title="${l.enabled ? "Включена" : "Выключена"}" onclick="App._syncToggle('${l.id}')"></div>
          <button type="button" title="Удалить ссылку" onclick="App._syncDelete('${l.id}')" style="border:none; background:#ff3b3020; color:#ff3b30; width:30px; height:30px; border-radius:50%; cursor:pointer; display:flex; align-items:center; justify-content:center; padding:0;"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
        </div>
        ${l.enabled ? syncStatusHtml(l) : '<div class="imp-hint" style="margin:6px 0 0;">Выключена: бот её не обновляет.</div>'}
      </div>`).join("");

    box.innerHTML = `
      <div class="imp-hint">Раз в 10 минут бот сам берёт файлы по этим ссылкам и обновляет смены. Месяц бот определяет по названию в файле, поэтому можно держать ссылки на текущий и на следующий месяц одновременно. Поддерживаются Яндекс Диск, OneDrive и SharePoint; доступ к файлу должен быть открыт «всем, у кого есть ссылка».</div>
      ${cards || emptyState({ icon: "link-2", title: "Ссылок пока нет", text: "Добавьте первую ниже" })}
      <label>Добавить ссылку</label>
      <div style="display:flex; gap:6px; align-items:center;">
        <input type="url" id="syncNewUrl" placeholder="Ссылка на файл: Яндекс Диск, OneDrive или SharePoint" style="flex:1; min-width:0; margin:0;">
        <button type="button" id="syncAddBtn" onclick="App._syncAdd()" style="border:none; border-radius:20px; padding:10px 14px; background:var(--accent); color:var(--accent-contrast); font-weight:700; font-size:12px; cursor:pointer;">Добавить</button>
      </div>
      <button class="imp-apply" id="syncRunBtn" onclick="App._syncRunNow()"><i data-lucide="refresh-cw"></i> Обновить сейчас</button>
      <div class="imp-hint" style="margin-top:6px;">«Обновить сейчас» сразу загружает все включённые ссылки. Когда месяц закончился, его ссылку можно удалить: бот и так не трогает прошлые месяцы.</div>`;
    refreshIcons();
  }

  async function openSyncModal() {
    if (state.demo) return toast("В демо-режиме недоступно");
    try { syncLinks = await Api.getSyncLinks(); }
    catch (e) { return toast("🚫 Нет списка ссылок: выполните sql/migration_schedule_sync_links.sql (" + e.message + ")"); }
    openModal("Автоимпорт графика", `<div id="syncModalBody"></div>`);
    renderSyncModal();
  }

  async function _syncReload() {
    syncLinks = await Api.getSyncLinks();
    renderSyncModal();
  }

  async function _syncAdd() {
    const input = document.getElementById("syncNewUrl");
    const btn = document.getElementById("syncAddBtn");
    const url = (input?.value || "").trim();
    if (!url) return toast("Вставьте ссылку на файл");
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      await Api.addSyncLink(url);
      await _syncReload();
      toast("✅ Ссылка добавлена. Нажмите «Обновить сейчас» или подождите до 10 минут");
    } catch (e) {
      toast("🚫 " + e.message);
      btn.disabled = false;
    }
  }

  async function _syncToggle(id) {
    const l = syncLinks.find((x) => x.id === id);
    if (!l) return;
    try {
      await Api.setSyncLinkEnabled(id, !l.enabled);
      await _syncReload();
    } catch (e) { toast("🚫 " + e.message); }
  }

  async function _syncDelete(id) {
    const l = syncLinks.find((x) => x.id === id);
    if (!l) return;
    if (!(await ask({ icon: "link-2", title: "Удалить ссылку?", text: `${syncLinkTitle(l)}. Смены в боте останутся, просто перестанут обновляться из этого файла.` }))) return;
    try {
      await Api.deleteSyncLink(id);
      await _syncReload();
      toast("🗑️ Ссылка удалена");
    } catch (e) { toast("🚫 " + e.message); }
  }

  async function _syncRunNow() {
    const btn = document.getElementById("syncRunBtn");
    if (btn.disabled) return;
    if (!syncLinks.some((l) => l.enabled)) return toast("Нет включённых ссылок");
    btn.disabled = true;
    btn.textContent = "Загружаю…";
    let result = null;
    try {
      result = await Api.runScheduleSync();
      // подтягиваем свежие смены в календарь
      await reloadShifts();
      renderCalendar();
      renderManagement();
    } catch (e) {
      toast("🚫 " + e.message);
    }
    try { await _syncReload(); } catch (_) { /* окно могли закрыть */ }
    const again = document.getElementById("syncRunBtn");
    if (again) { again.disabled = false; again.innerHTML = '<i data-lucide="refresh-cw"></i> Обновить сейчас'; refreshIcons(); }
    if (result) toast(result.status === "ok" ? "✅ График обновлён" : "Готово, смотрите статус у каждой ссылки");
  }

  // ---------------- ИМПОРТ ГРАФИКА ИЗ EXCEL ----------------
  // Разбор файла и расчёт плана — в js/sheet-import.js, запись пакетами — Api.applySheetPlan.
  // Здесь только окно: выбор файла, сопоставление ПВЗ и имён, предпросмотр, «Применить».
  let imp = null;

  function openImportModal() {
    if (state.demo) return toast("В демо-режиме импорт недоступен");
    if (typeof XLSX === "undefined" || typeof SheetImport === "undefined") {
      return toast("🚫 Не загрузилась библиотека Excel. Проверьте интернет и откройте приложение заново");
    }
    if (state.pvz.length && !("sheet_title" in state.pvz[0])) {
      openModal("Сначала обновите базу", `
        <div class="imp-hint">В Supabase ещё нет колонок для импорта. Откройте <b>SQL Editor</b>, выполните файл <b>sql/migration_sheet_import.sql</b> из репозитория и перезапустите приложение.</div>
      `, null);
      return;
    }
    imp = null;
    openModal("Импорт графика из Excel", `
      <div class="imp-hint">Выберите файл .xlsx с графиком (из Excel или скачанный из Яндекс Таблиц). Сначала покажу, что изменится, и только потом запишу. Смены, добавленные вручную в боте, импорт не удаляет.</div>
      <input type="file" id="impFile" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onchange="App._importPick(this)">
      <div id="impBody"></div>
    `, null);
    document.getElementById("modalBox").classList.add("wide");
  }

  async function _importPick(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const body = document.getElementById("impBody");
    body.innerHTML = '<div class="imp-hint" style="margin-top:10px;">Читаю файл…</div>';
    try {
      const data = await file.arrayBuffer();

      // год в файле не указан — берём тот, при котором все числа совпадают с днями недели
      let best = null;
      for (const y of [state.year, state.year + 1, state.year - 1]) {
        const parsed = SheetImport.parseWorkbook(XLSX, data, y);
        const errs = parsed.errors.length + parsed.blocks.reduce((n, b) => n + b.errors.length, 0);
        if (!best || errs < best.errs) best = { parsed, year: y, errs };
        if (errs === 0) break;
      }
      const { parsed, year } = best;
      if (parsed.errors.length) {
        body.innerHTML = `<div class="imp-sec err"><div class="imp-sec-title">Не получилось прочитать файл</div>${parsed.errors.map((e) => `<div class="imp-line">${escapeHtml(e)}</div>`).join("")}</div>`;
        return;
      }

      const [pvz, employees, shifts] = await Promise.all([
        Api.getPvzList(), Api.getEmployees(), Api.getShiftsForMonth(year, parsed.month - 1),
      ]);
      if (shifts.length && !("source" in shifts[0])) {
        throw new Error("В таблице shifts нет колонки source — выполните sql/migration_sheet_import.sql");
      }
      state.pvz = pvz;
      state.employees = employees;
      imp = { fileName: file.name, parsed, year, shifts, mappings: { pvz: {}, emp: {} }, pvzKeys: [], pvzTitles: {}, nameKeys: [], names: {}, plan: null };
      _importRecalc();
    } catch (e) {
      console.error(e);
      body.innerHTML = `<div class="imp-sec err"><div class="imp-sec-title">Ошибка</div><div class="imp-line">${escapeHtml(e.message || String(e))}</div></div>`;
    }
  }

  function _importRecalc() {
    imp.plan = SheetImport.buildPlan({
      parsed: imp.parsed, year: imp.year, month: imp.parsed.month,
      pvzList: state.pvz, employees: state.employees, shifts: imp.shifts, mappings: imp.mappings,
    });
    // запоминаем всё, что когда-либо было непонятно, чтобы строки выбора не пропадали после выбора
    for (const u of imp.plan.unmatchedPvz) {
      if (!imp.pvzKeys.includes(u.key)) imp.pvzKeys.push(u.key);
      imp.pvzTitles[u.key] = u.title;
    }
    for (const u of imp.plan.unmatchedNames) {
      if (!imp.nameKeys.includes(u.key)) imp.nameKeys.push(u.key);
      imp.names[u.key] = { name: u.name, count: u.count, examples: u.examples, ambiguous: u.ambiguous };
    }
    renderImport();
  }

  function _importSetPvz(i, val) {
    const key = imp.pvzKeys[i];
    if (val) imp.mappings.pvz[key] = val; else delete imp.mappings.pvz[key];
    _importRecalc();
  }

  function _importSetEmp(i, val) {
    const key = imp.nameKeys[i];
    if (val) imp.mappings.emp[key] = val; else delete imp.mappings.emp[key];
    _importRecalc();
  }

  function renderImport() {
    const p = imp.plan;
    const body = document.getElementById("impBody");
    if (!body) return;
    const empName = (id) => state.employees.find((e) => e.id === id)?.full_name || "—";
    const pvzName = (id) => state.pvz.find((p2) => p2.id === id)?.name || "—";
    const more = (arr, n) => (arr.length > n ? `<div class="imp-line">…и ещё ${arr.length - n}</div>` : "");
    const lines = (arr, n, fmt) => arr.slice(0, n).map((x) => `<div class="imp-line">${fmt(x)}</div>`).join("") + more(arr, n);
    const dm = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
    const sec = (cls, title, inner) => `<div class="imp-sec ${cls}"><div class="imp-sec-title">${title}</div>${inner}</div>`;

    let h = `<div class="imp-hint" style="margin-top:10px;">${escapeHtml(imp.fileName)} · ${escapeHtml(imp.parsed.monthName)} ${imp.year} · блоков ПВЗ: ${imp.parsed.blocks.length}</div>`;

    // 1) блоки с ошибками разметки — их не трогаем
    if (p.blockErrors.length) {
      h += sec("err", "Блоки с ошибками (пропущены)", p.blockErrors.map((b) =>
        `<div class="imp-line"><b>${escapeHtml(b.title)}</b>: ${escapeHtml(b.errors.slice(0, 3).join("; "))}${b.errors.length > 3 ? "…" : ""}</div>`).join(""));
    }

    // 2) какому ПВЗ приложения соответствует блок таблицы
    if (imp.pvzKeys.length) {
      const rows = imp.pvzKeys.map((key, i) => {
        const cur = imp.mappings.pvz[key] || "";
        const opts = state.pvz.map((x) => `<option value="${x.id}" ${x.id === cur ? "selected" : ""}>${escapeHtml(pvzLabel(x))}</option>`).join("");
        return `<div class="imp-row"><span>«${escapeHtml(imp.pvzTitles[key])}»</span>
          <select onchange="App._importSetPvz(${i}, this.value)"><option value="">— выбрать ПВЗ —</option>${opts}</select></div>`;
      }).join("");
      h += sec(p.unmatchedPvz.length ? "warn" : "", "Какой это ПВЗ в приложении?", rows + `<div class="imp-hint">Выбор запомнится. Если не выбрать, блок будет пропущен.</div>`);
    }

    // 3) какому сотруднику соответствует имя из таблицы
    if (imp.nameKeys.length) {
      const active = state.employees.filter((e) => (e.is_active !== false || e.terminated_at));
      const rows = imp.nameKeys.map((key, i) => {
        const cur = imp.mappings.emp[key] || "";
        const info = imp.names[key];
        const opts = active.map((e) => `<option value="${e.id}" ${e.id === cur ? "selected" : ""}>${escapeHtml(fullName(e))}</option>`).join("");
        return `<div class="imp-row"><span><b>${escapeHtml(info.name)}</b> <small>${info.ambiguous ? "подходит нескольким · " : ""}встречается ${info.count} раз(а)${info.examples && info.examples.length ? ": " + escapeHtml(info.examples[0]) : ""}</small></span>
          <select onchange="App._importSetEmp(${i}, this.value)"><option value="">— выбрать сотрудника —</option>${opts}<option value="__skip__" ${cur === "__skip__" ? "selected" : ""}>Не загружать эти записи</option></select></div>`;
      }).join("");
      h += sec(p.unmatchedNames.length ? "warn" : "", "Кто это в приложении?", rows + `<div class="imp-hint">Выбор запомнится. Дни с неопознанными именами я пропускаю и ничего в них не удаляю.</div>`);
    }

    // 4) что произойдёт
    const s = p.stats;
    h += sec("", "Что изменится", `<div class="imp-sum">
      <span>${ico("plus")} Создам: ${s.inserted}</span>
      <span>${ico("pencil")} Обновлю / займу свободные: ${s.claimed + s.adopt}</span>
      <span>${ico("trash-2")} Удалю: ${s.deleted}</span>
      <span>${ico("check")} Без изменений: ${s.keep}</span></div>
      <div class="imp-hint" style="margin-top:6px;">Записей людей: ${p.peopleEntries}, свободных («?»): ${p.freeEntries}. Блоков ПВЗ разобрано: ${p.matchedBlocks} из ${imp.parsed.blocks.length}.</div>`);

    // 5) на что обратить внимание
    if (p.conflicts.length) {
      h += sec("err", `Один человек в двух местах сразу: ${p.conflicts.length}`, lines(p.conflicts, 8, (c) =>
        `${escapeHtml(empName(c.empId))}, ${dm(c.date)}: ${escapeHtml(pvzName(c.a.pvzId))} ${c.a.start}–${c.a.end} и ${escapeHtml(pvzName(c.b.pvzId))} ${c.b.start}–${c.b.end}`));
    }
    if (p.cellErrors.length) {
      h += sec("warn", `Непонятные ячейки: ${p.cellErrors.length}`, lines(p.cellErrors, 8, (c) =>
        `${escapeHtml(c.block)}, ${escapeHtml(c.cell)}: «${escapeHtml(c.raw)}» — ${escapeHtml(c.error)}`) + `<div class="imp-hint">В такие дни ничего не удаляю.</div>`);
    }
    if (p.duplicatePeople.length) {
      h += sec("warn", `Один человек дважды в ПВЗ за день: ${p.duplicatePeople.length}`, lines(p.duplicatePeople, 5, (d) =>
        `${escapeHtml(d.block)}, ${dm(d.date)}: ${escapeHtml(d.name)}`));
    }
    if (p.bonuses.length) {
      h += sec("", `Помечено «+» или «*»: ${p.bonuses.length}`, lines(p.bonuses, 6, (b) =>
        `${dm(b.date)} ${escapeHtml(b.pvz)}: ${escapeHtml(b.name)}`) + `<div class="imp-hint">«+» — обычная смена с надбавкой, «*» — без времени, только надбавка. Отметки и даты видят только админы.</div>`);
    }
    if (p.tentatives.length) {
      h += sec("", `Под вопросом («?»): ${p.tentatives.length}`, lines(p.tentatives, 8, (b) =>
        `${dm(b.date)} ${escapeHtml(b.pvz)}: ${escapeHtml(b.name)}, ${b.start}–${b.end}`) + `<div class="imp-hint">В календаре будет «Имя?», в зарплату не идёт, человеку придёт вопрос. Когда уберёте «?» в таблице, смена станет обычной.</div>`);
    }
    if (p.trainings.length) {
      h += sec("", `Обучение: ${p.trainings.length}`, lines(p.trainings, 6, (b) =>
        `${dm(b.date)} ${escapeHtml(b.pvz)}: ${escapeHtml(b.name)}`) + `<div class="imp-hint">Смена загрузится по обычному тарифу. Платить иначе или нет — решает админ вручную («Сумма» в смене).</div>`);
    }
    if (p.manualExtra.length) {
      h += sec("", `Есть в приложении, нет в таблице: ${p.manualExtra.length}`, `<div class="imp-hint">Это смены, добавленные вручную. Оставляю как есть.</div>` +
        lines(p.manualExtra, 5, (m) => `${dm(m.date)} ${escapeHtml(m.block)}: ${escapeHtml(empName(m.empId))} ${m.start}–${m.end}`));
    }
    if (p.pendingKept.length) {
      h += sec("", `Смены с откликами не трогаю: ${p.pendingKept.length}`, `<div class="imp-hint">Сначала решите по откликам во вкладке «Смены».</div>`);
    }
    if (p.comments.length || p.strays.length) {
      h += sec("", "Текст в таблице вне графика", lines(p.comments.concat(p.strays), 6, (c) =>
        `${escapeHtml(c.block)}: ${escapeHtml(c.text)}`) + `<div class="imp-hint">Импорт это не загружает, только показывает.</div>`);
    }

    // 6) применить
    const n = p.changeCount;
    const hasMaps = Object.keys(imp.mappings.pvz).length + Object.keys(imp.mappings.emp).filter((k) => imp.mappings.emp[k] !== "__skip__").length > 0;
    h += `<button class="imp-apply" id="impApplyBtn" onclick="App._importApply()" ${n === 0 && !hasMaps ? "disabled" : ""}>${n ? `Применить (${n} изм.)` : (hasMaps ? "Сохранить выбор" : "Нечего менять")}</button>`;
    body.innerHTML = h;
    refreshIcons();
  }

  // запоминаем выбранные соответствия: название блока -> pvz.sheet_title, имя -> employees.sheet_alias
  async function persistImportMappings() {
    for (const [key, pvzId] of Object.entries(imp.mappings.pvz)) {
      if (pvzId) await Api.updatePvz(pvzId, { sheet_title: imp.pvzTitles[key] });
    }
    const byEmp = {};
    for (const [key, empId] of Object.entries(imp.mappings.emp)) {
      if (!empId || empId === "__skip__") continue;
      (byEmp[empId] ??= []).push(imp.names[key].name);
    }
    for (const [empId, names] of Object.entries(byEmp)) {
      const e = state.employees.find((x) => x.id === empId);
      const have = String(e?.sheet_alias || "").split(/[;\n]/).map((x) => x.trim()).filter(Boolean);
      const add = names.filter((n) => !have.some((h) => SheetImport.normKey(h) === SheetImport.normKey(n)));
      if (add.length) await Api.updateEmployee(empId, { sheet_alias: [...have, ...add].join(";") });
    }
  }

  async function _importApply() {
    if (!imp || !imp.plan) return;
    const plan = imp.plan;
    if (plan.conflicts.length && !(await ask({ icon: "triangle-alert", danger: false, title: "В графике есть пересечения", text: `Пересечений: ${plan.conflicts.length} (один человек в двух ПВЗ в одно время). Всё равно применить?`, confirmLabel: "Применить" }))) return;
    if (plan.deletes.length && !(await ask({ title: "Импорт удалит смены", text: `Смен: ${plan.deletes.length}. Их раньше принёс импорт, а в таблице их больше нет.`, confirmLabel: "Продолжить" }))) return;
    const btn = document.getElementById("impApplyBtn");
    btn.disabled = true;
    try {
      await persistImportMappings();
      await Api.applySheetPlan(plan, (done, total) => { btn.textContent = `Записываю… ${done} из ${total}`; });
      toast(plan.changeCount ? `✅ Готово: изменений ${plan.changeCount}` : "✅ Выбор сохранён");
      imp = null;
      closeModal();
      state.employees = await Api.getEmployees();
      state.pvz = await Api.getPvzList();
      await reloadShifts();
      renderAll();
    } catch (e) {
      console.error(e);
      toast("🚫 " + (e.message || e));
      btn.disabled = false;
      btn.textContent = "Применить ещё раз";
    }
  }

  function periodSuffix() {
    return state.payPeriod === "first" ? "_1-15" : state.payPeriod === "second" ? "_16-конец" : "";
  }

  function buildPayroll() {
    let csv = csvRow(["Сотрудник", "Смены", "Сумма по тарифам", "Бонусы", "Штрафы", "Итого", "Плюсики и звёздочки"]);
    state.employees.filter((e) => (e.is_active !== false || e.terminated_at) && !isBoss(e)).forEach((e) => {
      const empShifts = state.shifts.filter((s) => s.employee_id === e.id && inPayPeriod(s.shift_date, state.payPeriod));
      const base = empShifts.reduce((sum, s) => sum + shiftAmount(s, state.pvz.find((p) => p.id === s.pvz_id)), 0);
      const bf = state.bonusesFines.filter((b) => b.employee_id === e.id && bfInPeriod(b, state.payPeriod));
      const bonusSum = bf.filter((b) => b.kind === "bonus").reduce((s, b) => s + Number(b.amount), 0);
      const fineSum = bf.filter((b) => b.kind === "fine").reduce((s, b) => s + Number(b.amount), 0);
      const alSum = allowancesFor(e.id, state.payPeriod).reduce((s, a) => s + a.amount, 0);
      const accSum = acceptanceFor(e.id, state.payPeriod);
      const total = base + bonusSum + alSum + accSum - fineSum;
      csv += csvRow([fullName(e), empShifts.filter(Pay.isWorked).length, moneyVal(base), moneyVal(bonusSum + alSum + accSum), fineSum, moneyVal(total), Pay.marksLabel(empShifts)]);
    });
    return { csv, name: `payroll_${state.year}_${state.month + 1}${periodSuffix()}.csv` };
  }

  function buildShifts() {
    let csv = csvRow(["Дата", "ПВЗ", "Сотрудник", "Начало", "Конец", "Статус", "Сумма"]);
    state.shifts.filter((s) => inPayPeriod(s.shift_date, state.payPeriod)).slice().sort((a, b) => a.shift_date.localeCompare(b.shift_date)).forEach((s) => {
      const pvz = state.pvz.find((p) => p.id === s.pvz_id);
      const empName = fullName(s.employees);
      const amount = s.employee_id ? moneyVal(shiftAmount(s, pvz)) : "";
      csv += csvRow([s.shift_date, pvz?.name || "", empName, s.duration_minutes ? fmtDuration(s.duration_minutes) : s.start_time?.slice(0,5), s.duration_minutes ? "" : s.end_time?.slice(0,5), s.status, amount]);
    });
    return { csv, name: `смены_${state.year}_${state.month + 1}${periodSuffix()}.csv` };
  }

  function buildMonth() {
    let csv = csvRow(["Дата", "ПВЗ", "Сотрудник", "Начало", "Конец", "Статус", "Сумма"]);
    state.shifts.slice().sort((a, b) => a.shift_date.localeCompare(b.shift_date)).forEach((s) => {
      const pvz = state.pvz.find((p) => p.id === s.pvz_id);
      const empName = fullName(s.employees);
      const amount = s.employee_id ? moneyVal(shiftAmount(s, pvz)) : "";
      csv += csvRow([s.shift_date, pvz?.name || "", empName, s.duration_minutes ? fmtDuration(s.duration_minutes) : s.start_time?.slice(0,5), s.duration_minutes ? "" : s.end_time?.slice(0,5), s.status, amount]);
    });
    csv += "\r\n" + csvRow(["Бонусы/Штрафы"]);
    csv += csvRow(["Сотрудник", "Тип", "Сумма", "Причина"]);
    state.bonusesFines.forEach((b) => {
      const emp = state.employees.find((e) => e.id === b.employee_id);
      csv += csvRow([fullName(emp) || "—", b.kind === "bonus" ? "Бонус" : "Штраф", b.amount, b.reason || ""]);
    });
    return { csv, name: `данные_${state.year}_${state.month + 1}.csv` };
  }

  // ---------------- ДАННЫЕ (выгрузки за прошлый и текущий месяц) ----------------
  // База хранит два месяца: 1-го числа удаляется всё старше прошлого (purge_old_shift_data).
  let dataPeriod = "full";

  function setDataPeriod(period) {
    dataPeriod = period;
    renderDataBlock();
    refreshIcons();
  }

  function renderDataBlock() {
    const el = document.getElementById("dataBlock");
    if (!el) return;
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth();
    const prev = new Date(y, m - 1, 1), cur = new Date(y, m, 1);
    const next = new Date(y, m + 1, 1), after = new Date(y, m + 2, 1);
    const daysLeft = new Date(y, m + 1, 0).getDate() - now.getDate() + 1;
    const soon = daysLeft <= 6; // последние 6 дней месяца — значок на свёрнутом блоке
    const name = (d) => MONTHS[d.getMonth()];
    const first = (d) => `1 ${MONTHS_GEN[d.getMonth()]}`;
    const opt = (val, label) => `<button type="button" class="${dataPeriod === val ? "active" : ""}" onclick="App.setDataPeriod('${val}')">${label}</button>`;
    const btn = (d, kind, icon, title, hint) => `<button type="button" class="data-btn" onclick="App.exportData('${kind}', ${d.getFullYear()}, ${d.getMonth()})">
        <i data-lucide="${icon}"></i><span><b>${title}</b><small>${hint}</small></span></button>`;
    const card = (d, note, warn) => `<div class="data-month">
        <div class="data-month-head"><b>${name(d)} ${d.getFullYear()}</b><span class="${warn ? "warn" : ""}">${note}</span></div>
        ${btn(d, "payroll", "wallet", "Ведомость по зарплате", "по сотрудникам, за выбранный период")}
        ${btn(d, "shifts", "calendar-days", "Список смен", "по датам и ПВЗ, за выбранный период")}
        ${btn(d, "all", "archive", "Всё за месяц", "смены, бонусы и штрафы")}
      </div>`;

    document.getElementById("dataAlert").style.display = soon ? "inline-flex" : "none";
    el.innerHTML = `
      <div class="purge-warning"><b>${ico("triangle-alert")} ${first(next)} удалится ${name(prev).toLowerCase()}</b>${soon ? ` (через ${daysLeft} дн.)` : ""}.
        Смены, заявки, бонусы, штрафы, пожелания и приёмка. Скачайте файлы заранее. ${name(cur)} останется до ${first(after)}.</div>
      <div class="period-toggle">${opt("full", "Весь месяц")}${opt("first", "1–15")}${opt("second", "16–конец")}</div>
      ${card(prev, `удалится ${first(next)}`, true)}
      ${card(cur, `хранится до ${first(after)}`, false)}
      <div class="imp-hint">Файлы приходят в чат с ботом (.csv, открываются в Excel).</div>`;
  }

  // Выгрузка за любой месяц: грузим его данные, на время расчёта подставляем в state и сразу возвращаем.
  async function exportData(kind, year, month) {
    if (state.demo) { toast("В демо-режиме экспорт недоступен"); return; }
    try {
      const [shifts, bonusesFines, acceptance] = await Promise.all([
        Api.getShiftsForMonth(year, month),
        Api.getBonusesFines(year, month),
        kind === "payroll" ? Api.getAcceptance(year, month) : [],
      ]);
      const keep = { year: state.year, month: state.month, shifts: state.shifts, bonusesFines: state.bonusesFines, acceptance: state.acceptance, payPeriod: state.payPeriod };
      let file;
      try {
        Object.assign(state, { year, month, shifts, bonusesFines, acceptance, payPeriod: kind === "all" ? "full" : dataPeriod });
        file = kind === "payroll" ? buildPayroll() : kind === "shifts" ? buildShifts() : buildMonth();
      } finally { Object.assign(state, keep); }
      await deliverCsv(file.csv, file.name);
    } catch (e) {
      toast("🚫 " + (e.message || e));
    }
  }

  // ---------------- МОДАЛКА ----------------
  function openModal(title, bodyHtml, onConfirm, extraAction) {
    const box = document.getElementById("modalBox");
    box.innerHTML = `
      <h3>${escapeHtml(title)}</h3>
      ${bodyHtml}
      <div class="modal-actions">
        <button class="btn-cancel" onclick="App.closeModal()">Закрыть</button>
        ${extraAction ? `<button class="btn-danger" id="modalExtraBtn">${escapeHtml(extraAction.label)}</button>` : ""}
        ${onConfirm ? `<button class="btn-confirm" id="modalConfirmBtn">Сохранить</button>` : ""}
      </div>
    `;
    box.classList.remove("emp-box");
    card = null;
    document.getElementById("modalOverlay").classList.add("show");
    wireTimeChips();
    if (onConfirm) {
      document.getElementById("modalConfirmBtn").onclick = async (ev) => {
        const btn = ev.currentTarget;
        if (btn.disabled) return; // защита от двойного нажатия
        btn.disabled = true;
        try { await onConfirm(); } finally { btn.disabled = false; }
      };
    }
    if (extraAction) {
      document.getElementById("modalExtraBtn").onclick = async () => { await extraAction.action(); closeModal(); };
    }
    refreshIcons();
  }

  function closeModal() {
    document.getElementById("modalOverlay").classList.remove("show");
    document.getElementById("modalBox").classList.remove("wide", "emp-box");
    card = null;
  }

  document.getElementById("modalOverlay").addEventListener("click", (e) => {
    if (e.target.id === "modalOverlay") closeModal();
  });

  // шторка закрывается свайпом вниз: за верхнюю полоску или когда содержимое прокручено до верха
  function enableSheetSwipe(box, close) {
    let y0 = null, dy = 0;
    box.addEventListener("touchstart", (e) => {
      if (box.classList.contains("emp-box")) return;
      const inHandle = e.touches[0].clientY - box.getBoundingClientRect().top < 28;
      y0 = (inHandle || box.scrollTop <= 0) ? e.touches[0].clientY : null;
      dy = 0;
    }, { passive: true });
    box.addEventListener("touchmove", (e) => {
      if (y0 === null) return;
      dy = e.touches[0].clientY - y0;
      if (dy > 0 && box.scrollTop <= 0) { box.style.transition = "none"; box.style.transform = `translateY(${dy}px)`; }
    }, { passive: true });
    box.addEventListener("touchend", () => {
      if (y0 === null) return;
      box.style.transition = "";
      if (dy > 110) close();
      box.style.transform = "";
      y0 = null; dy = 0;
    });
  }
  enableSheetSwipe(document.getElementById("modalBox"), closeModal);
  enableSheetSwipe(document.getElementById("confirmBox"), () => askDone?.(false));
  document.getElementById("confirmOverlay").addEventListener("click", (e) => {
    if (e.target.id === "confirmOverlay") askDone?.(false);
  });

  // ---------------- ТУТОРИАЛ: ПЕСОЧНИЦА ----------------
  // js/tour.js подменяет данные демо-набором и заглушает Api, а здесь только подменяется состояние
  // приложения и возвращается обратно. Настоящие данные лежат в tourSaved и не теряются.
  const TOUR_KEYS = ["demo", "employee", "isAdminView", "pvz", "shifts", "employees", "requests", "myRequests", "next", "overlaps",
    "bonusesFines", "allowances", "acceptance", "payouts", "wishEnabled", "wishes", "wishOpen", "market", "year", "month", "calFolded", "accStaged"];
  let tourSaved = null;

  function tourInfo() {
    return { ready: !!state.employee, admin: !!state.employee?.is_admin, active: !!state.tour };
  }

  async function tourEnter(pack) {
    // повторный вызов (туториал пересобирает состояние после лишнего нажатия или шага «Назад») настоящие данные не перезаписывает
    if (!tourSaved) {
      if (!state.employee) return false;
      tourSaved = {};
      TOUR_KEYS.forEach((k) => { tourSaved[k] = state[k]; });
      tourSaved.badgeHidden = document.getElementById("headerBadge")?.classList.contains("hidden");
    }
    closeModal();
    document.getElementById("confirmOverlay")?.classList.remove("show");
    state.tour = true;
    state.demo = false;
    state.next = { list: [], mates: [] };
    state.calFolded = {};
    state.accStaged = null;
    state.wishOpen = false;
    Object.assign(state, pack);
    const badge = document.getElementById("headerBadge");
    if (badge) badge.classList.toggle("hidden", !state.employee.is_admin);
    updateAdminBadge();
    applyAdminClass();
    await loadNextShifts();
    renderAll();
    switchTab("tab1");
    return true;
  }

  function tourExit() {
    if (!tourSaved) return;
    const saved = tourSaved;
    tourSaved = null;
    closeModal();
    TOUR_KEYS.forEach((k) => { state[k] = saved[k]; });
    delete state.tour;
    document.getElementById("headerBadge")?.classList.toggle("hidden", !!saved.badgeHidden);
    updateAdminBadge();
    applyAdminClass();
    updateMonthLabel();
    switchTab("tab1");
    renderAll();
    // тихо подтягиваем свежие данные: пока шёл туториал, график мог поменяться
    reloadAll().catch((e) => console.warn("Обновление после туториала не удалось:", e));
  }

  return {
    tourInfo, tourEnter, tourExit,
    init, switchTab, toggleAdmin, updateAdminBadge, changeMonth, switchMarket,
    setTheme, openThemePickerModal,
    toggleCollapsible, toggleTodaySummary, toggleCalCard, openClashesModal,
    openWishModal, toggleWishBlock, toggleWishMonth, deleteWishConfirm, deleteAllWishesConfirm,
    _wishToggleDay, _wishSelectAll, _wishClearSel, _wishField, _wishSetMode, _wishApply,
    openApplyModal, _setApplyMode,
    openDayShiftsModal, openDayViewModal, openShiftForm, _recalcAmount, _toggleShort, deleteShiftConfirm,
    openShiftRequestsModal, approveRequest, rejectRequest, rejectAllRequests,
    _filterEmpPicker, _selectEmp,
    filterEmployees, setEmpFilter, openPvzFilter, openAddEmployeeModal, openEditEmployeeModal, callEmployee, openDeleteEmployeeModal, hardDeleteNow, exportEmployeeHistory,
    openEmployeeScheduleModal, grantAccess, openChat, openEmpCard, pickCardDay, goToEmployee, _timePreset, showCardNext, showCardToday, openShiftInCalendar, clearSpot,
    heroSlide, pickMiniDay, changeAvatar, _pickAvatar, _pickTelegramPhoto, openAvatarFrameModal, _pickFrameColor, saveNotificationSettings,
    openPvzRateModal,
    openPaySettingsModal,
    openBonusFineModal, deleteBonusFine, openAllowanceModal, deleteAllowanceConfirm, openAddPvzModal, deletePvzConfirm, bulkFreeMonthConfirm,
    openSyncModal, _syncRunNow, _syncAdd, _syncToggle, _syncDelete, openImportModal, _importPick, _importSetPvz, _importSetEmp, _importApply,
    exportData, setDataPeriod, setPayPeriod, setPayView, setPayoutHalf, markPayout,
    _accPick, _accCalc, _accSet, _accOnly, _accBulk, _accAssign, _accDel, _accDelAll, _accClear, setRoundPay,
    openCheckModal, _checkSend, _checkResend,
    closeModal,
  };
})();

window.addEventListener("DOMContentLoaded", () => App.init());
