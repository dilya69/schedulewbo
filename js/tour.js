// ============================================================
// ТУТОРИАЛ — интерактивный тур по приложению
// Поверх настоящих экранов: нужный элемент подсвечен, остальное затемнено и не нажимается.
// Шаг засчитывается, когда человек сам нажал подсвеченное. Работает в «песочнице»:
// демо-данные вместо настоящих и заглушки вместо записи в базу (Api), поэтому ничего не сохраняется.
// Два сценария: employee (сотрудник) и admin (админ). Новый шаг = новый объект в SCENARIOS.
// ============================================================
const Tour = (() => {
  const KEY = { employee: "tour_done_employee", admin: "tour_done_admin", seen: "tour_seen" };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* без хранилища просто не запоминаем */ } },
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pad = (n) => String(n).padStart(2, "0");
  const $ = (sel) => document.querySelector(sel);

  // ---------------- ДЕМО-ДАННЫЕ ----------------
  // Учебные дни (dayA, dayB, dayG, dayM) очищаются от посторонних смен: так в туториале
  // не бывает «пересечений смен» и окон подтверждения, которые сбили бы сценарий.
  function buildDemo(role) {
    const now = new Date();
    const anchor = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const year = anchor.getFullYear(), month = anchor.getMonth();
    const dim = new Date(year, month + 1, 0).getDate();
    const dayA = anchor.getDate();
    const dayB = dayA + 1 <= dim ? dayA + 1 : dayA - 1;
    const dayM = dayA + 2 <= dim ? dayA + 2 : dayA - 2;
    const dayG = dayA + 3 <= dim ? dayA + 3 : dayA - 3;
    const dStr = (d) => `${year}-${pad(month + 1)}-${pad(d)}`;
    const isAdmin = role === "admin";

    const pvz = [
      { id: "demo-pvz-1", name: "ПВЗ «Центральный»", marketplace: "wb", color: "#8e44ad", css_class: "wb", sort_order: 1 },
      { id: "demo-pvz-2", name: "ПВЗ «Северный»", marketplace: "wb", color: "#2d9cdb", css_class: "wb", sort_order: 2 },
      { id: "demo-pvz-3", name: "Ozon «Южный»", marketplace: "ozon", color: "#005bff", css_class: "ozon", sort_order: 3 },
    ].map((p) => ({ ...p, is_active: true, default_start_time: "09:00:00", default_end_time: "21:00:00", full_shift_pay: 2400 }));

    let n = 0;
    const person = (id, name, real, extra) => ({
      id, tg_id: 9000 + (++n), tg_username: null, full_name: name, real_name: real, position: "Сотрудник ПВЗ", avatar_emoji: "🙂",
      is_admin: false, is_active: true, created_at: new Date(Date.now() - 86400000 * 90).toISOString(), avatar_frame: null,
      sheet_alias: null, avatar_photo_url: null, avatar_use_photo: false, birth_day: null, birth_month: null, phone: null,
      camera_access: false, last_seen_at: null, trainee_from: null, help_pvz_ids: null, terminated_at: null, delete_after: null, ...extra,
    });
    const max = person("demo-e-max", "Максим", "Максим Орлов");
    const olga = person("demo-e-olga", "Ольга", "Ольга Миронова");
    const igor = person("demo-e-igor", "Игорь", "Игорь Власов");
    const me = isAdmin
      ? person("demo-me", "Анна", "Анна Соколова", { is_admin: true, position: "Администратор" })
      : person("demo-me", "Алиса", "Алиса Демина");
    const employees = [max, olga, igor, me];
    const staff = [max, olga, igor];

    let seq = 0;
    const mk = (pvzId, day, emp, status, start = "09:00:00", end = "21:00:00") => ({
      id: `demo-s-${++seq}`, pvz_id: pvzId, shift_date: dStr(day), start_time: start, end_time: end,
      employee_id: emp ? emp.id : null, status: status || (emp ? "confirmed" : "free"),
      custom_amount: null, duration_minutes: null, no_time: false, plus: false,
      employees: emp ? { id: emp.id, full_name: emp.full_name, real_name: emp.real_name, avatar_emoji: emp.avatar_emoji } : null,
    });

    const training = new Set([dayA, dayB, dayG, dayM]);
    let shifts = [];
    for (let d = 1; d <= dim; d++) {
      if (training.has(d)) continue;
      let who = staff[d % 3];
      if (!isAdmin && d % 4 === 0) who = me;
      shifts.push(mk("demo-pvz-1", d, who));
      if (d % 2 === 1) shifts.push(mk("demo-pvz-2", d, staff[(d + 1) % 3]));
      if (d % 3 === 0) shifts.push(mk("demo-pvz-3", d, staff[(d + 2) % 3]));
    }

    const requests = [];
    const reqOf = (shift, emp, start, end, minutesAgo) => {
      const p = pvz.find((x) => x.id === shift.pvz_id);
      return {
        id: `demo-r-${requests.length + 1}`, shift_id: shift.id, employee_id: emp.id, status: "pending",
        requested_start_time: start || null, requested_end_time: end || null,
        created_at: new Date(Date.now() - minutesAgo * 60000).toISOString(),
        employees: { full_name: emp.full_name, real_name: emp.real_name },
        shifts: { pvz_id: shift.pvz_id, shift_date: shift.shift_date, start_time: shift.start_time, end_time: shift.end_time, pvz: { id: p.id, name: p.name, color: p.color } },
      };
    };

    if (isAdmin) {
      // две заявки на одну смену (одна с особым временем) и ещё одна заявка на другую
      const s1 = mk("demo-pvz-2", dayA, null, "pending");
      const s2 = mk("demo-pvz-1", dayB, null, "pending");
      shifts.push(s1, s2);
      requests.push(reqOf(s1, max, null, null, 50), reqOf(s1, olga, "15:00:00", "21:00:00", 20), reqOf(s2, igor, null, null, 5));
    } else {
      // свободные смены для отклика + своя ближайшая смена, разбитая пополам с коллегой
      shifts.push(mk("demo-pvz-2", dayA, null, "free"), mk("demo-pvz-1", dayB, null, "free"));
      shifts.push(mk("demo-pvz-1", dayM, me, "confirmed", "09:00:00", "15:00:00"), mk("demo-pvz-1", dayM, olga, "confirmed", "15:00:00", "21:00:00"));
    }

    return {
      role, year, month, dayA, dayB, dayG, dayM, dStr, shifts, requests, employees, pvz,
      state: {
        employee: me, isAdminView: isAdmin, pvz, shifts, employees,
        requests: isAdmin ? requests.slice() : [], myRequests: [], overlaps: [],
        bonusesFines: [], allowances: [], acceptance: [], payouts: [], wishEnabled: false, wishes: [],
        market: "wb", year, month,
      },
    };
  }

  // ---------------- ЗАГЛУШКИ Api ----------------
  const KEEP_REAL = new Set(["login", "getCurrentEmployee", "isReady", "hasTrainingAccess"]);
  let realApi = null;

  function installApi(demo) {
    if (!realApi) {
      realApi = {};
      Object.keys(Api).forEach((k) => { realApi[k] = Api[k]; });
    }
    // по умолчанию: чтение отдаёт пустой список, любая запись молча «успешна», настоящая база не трогается
    Object.keys(realApi).forEach((k) => {
      if (KEEP_REAL.has(k)) return;
      Api[k] = /^get/.test(k) ? async () => [] : async () => ({});
    });

    const me = () => demo.state.employee;
    const byId = (id) => demo.shifts.find((s) => s.id === id);
    const join = (emp) => (emp ? { id: emp.id, full_name: emp.full_name, real_name: emp.real_name, avatar_emoji: emp.avatar_emoji } : null);
    const empById = (id) => demo.employees.find((e) => e.id === id);
    const pending = () => demo.requests.filter((r) => r.status === "pending");
    const freeIfNoRequests = (shiftId) => {
      const s = byId(shiftId);
      if (s && !s.employee_id && !pending().some((r) => r.shift_id === shiftId)) s.status = "free";
    };

    const mk0 = () => ({ custom_amount: null, duration_minutes: null, no_time: false, plus: false });

    Api.getPvzList = async () => demo.pvz;
    Api.getEmployees = async () => demo.employees;
    Api.getShiftsForMonth = async (y, m) => demo.shifts.filter((s) => s.shift_date.startsWith(`${y}-${pad(m + 1)}-`));
    Api.getShiftOverlaps = async () => [];
    Api.getUpcomingShifts = async (empId, from) => demo.shifts
      .filter((s) => s.employee_id === empId && s.shift_date >= from)
      .sort((a, b) => (a.shift_date + a.start_time).localeCompare(b.shift_date + b.start_time));
    Api.getShiftsOnDates = async (dates) => demo.shifts.filter((s) => s.employee_id && dates.includes(s.shift_date));
    Api.getMyPendingRequests = async () => pending().filter((r) => r.employee_id === me().id);
    Api.getPendingRequests = async () => pending();

    Api.applyForShift = async (shiftId, start, end) => {
      const s = byId(shiftId);
      if (!s) return;
      const p = demo.pvz.find((x) => x.id === s.pvz_id);
      demo.requests.push({
        id: `demo-r-${demo.requests.length + 1}`, shift_id: s.id, employee_id: me().id, status: "pending",
        requested_start_time: start || null, requested_end_time: end || null, created_at: new Date().toISOString(),
        employees: { full_name: me().full_name, real_name: me().real_name },
        shifts: { pvz_id: s.pvz_id, shift_date: s.shift_date, start_time: s.start_time, end_time: s.end_time, pvz: { id: p.id, name: p.name, color: p.color } },
      });
      if (s.status === "free") s.status = "pending";
    };

    Api.resolveRequest = async ({ requestId, shiftId, employeeId, action, pvzId, shiftDate, overrideStart, overrideEnd }) => {
      const r = demo.requests.find((x) => x.id === requestId);
      if (r) r.status = action === "reject" ? "rejected" : "approved";
      if (action === "approve_as_is") {
        const s = byId(shiftId);
        const emp = empById(employeeId);
        if (s && emp) { s.employee_id = emp.id; s.status = "confirmed"; s.employees = join(emp); }
        pending().filter((x) => x.shift_id === shiftId).forEach((x) => { x.status = "rejected"; });
      } else if (action === "approve_with_time") {
        const emp = empById(employeeId);
        const base = byId(shiftId);
        demo.shifts.push({ ...mk0(), id: `demo-s-new-${demo.shifts.length}`, pvz_id: pvzId || base?.pvz_id, shift_date: shiftDate || base?.shift_date,
          start_time: overrideStart, end_time: overrideEnd, employee_id: emp?.id || null, status: "confirmed", employees: join(emp) });
        freeIfNoRequests(shiftId);
      } else {
        freeIfNoRequests(shiftId);
      }
    };
    Api.rejectAllPendingRequests = async () => {
      const ids = new Set(pending().map((r) => r.shift_id));
      pending().forEach((r) => { r.status = "rejected"; });
      ids.forEach(freeIfNoRequests);
    };

    Api.upsertShift = async (p) => {
      const emp = p.employee_id ? empById(p.employee_id) : null;
      const row = p.id ? byId(p.id) : null;
      const fields = { pvz_id: p.pvz_id, shift_date: p.shift_date, start_time: p.start_time.length === 5 ? p.start_time + ":00" : p.start_time,
        end_time: p.end_time.length === 5 ? p.end_time + ":00" : p.end_time, employee_id: emp ? emp.id : null,
        status: p.status || (emp ? "confirmed" : "free"), custom_amount: p.custom_amount ?? null, duration_minutes: p.duration_minutes ?? null, employees: join(emp) };
      if (row) Object.assign(row, fields);
      else demo.shifts.push({ ...mk0(), id: `demo-s-new-${demo.shifts.length}`, ...fields });
    };
    Api.deleteShift = async (id) => { demo.shifts = demo.shifts.filter((s) => s.id !== id); };
    Api.markRequestApproved = async (id) => { const r = demo.requests.find((x) => x.id === id); if (r) r.status = "approved"; };
  }

  function restoreApi() {
    if (!realApi) return;
    Object.keys(realApi).forEach((k) => { Api[k] = realApi[k]; });
    realApi = null;
  }

  const stats = { resyncs: 0 }; // сколько раз тур сам пересобирал экран (для проверок)

  // ---------------- СЦЕНАРИИ ----------------
  // find: селектор или функция, возвращающая элемент (ждём, пока он появится)
  // click: шаг засчитывается нажатием на подсвеченное; иначе кнопка «Далее»
  // until: после нажатия ждём, пока выполнится условие (например, закроется шторка)
  // optional: если элемента нет, шаг тихо пропускается
  const modalOpen = () => !!$("#modalOverlay.show");
  const modalClosed = () => !modalOpen();
  const tabActive = (id) => { const f = () => !!$(`#${id}.active`); f.tab = id; return f; };
  const nav = (tab) => `#bottomNav .nav-item[data-tab="${tab}"]`;
  const cell = (pvzId, date) => `.pc-day[data-pvz="${pvzId}"][data-date="${date}"]`;

  const SCENARIOS = {
    employee: (d) => [
      { title: "Туториал", next: "Начать",
        text: "Покажу основное. Ничего из сделанного здесь не сохраняется. Крестик справа сверху закрывает туториал." },
      { find: "#monthNav", title: "Месяц", text: "Стрелками листается месяц. Он общий для всех вкладок." },
      { find: "#marketSwitcher", title: "WB и OZON", text: "Пункты выдачи разделены по маркетплейсам." },
      { find: ".pc-sh.mine", title: "Твои смены", text: "Смены с твоим именем подсвечены." },
      { find: cell("demo-pvz-1", d.dStr(d.dayM)), click: true, title: "Кто работает в день",
        text: "Нажми на день, чтобы увидеть всех на пункте выдачи.", until: modalOpen },
      { find: "#modalBox .day-shift-row", title: "Смены дня",
        text: "Имя открывает карточку человека, значок сообщения пишет ему в Telegram." },
      { find: "#modalBox .btn-cancel", click: true, title: "Закрыть окно", text: "Окна закрываются кнопкой или свайпом вниз.", until: modalClosed },
      { find: `${cell("demo-pvz-2", d.dStr(d.dayA))} .pc-free`, click: true, title: "Свободная смена",
        text: "Плюс значит, что на смену никто не записан. Нажми, чтобы откликнуться.", until: modalOpen },
      { find: "#modalBox .pay-type-toggle", title: "Время отклика",
        text: "Можно взять полную смену или указать своё время, например только вечер." },
      { find: "#modalConfirmBtn", click: true, title: "Отклик", text: "Заявка уйдёт администратору.", until: modalClosed },
      { find: `${cell("demo-pvz-2", d.dStr(d.dayA))} .pc-wait`, title: "Ждёт решения",
        text: "После одобрения смена появится у тебя, а в Telegram придёт сообщение." },
      { find: nav("tab2"), click: true, title: "Смены", text: "Все твои смены в одном месте.", until: tabActive("tab2") },
      { find: "#myShiftsContainer", title: "Мои смены",
        text: "Смены за месяц и отправленные заявки. Нажатие на смену открывает её в календаре." },
      { find: "#nextShift", optional: true, title: "Ближайшая смена", text: "Когда она и с кем ты работаешь." },
      { find: nav("tab3"), click: true, title: "Сотрудники", text: "Коллеги.", until: tabActive("tab3") },
      { find: "#searchInput", title: "Поиск", text: "По имени или @username. В карточке человека видны его смены." },
      { find: nav("tab4"), click: true, title: "Профиль", text: "Твои данные и настройки.", until: tabActive("tab4") },
      { find: ".profile-total", title: "Доход", text: "Заработок по сменам, бонусам и штрафам. Итог за месяц внизу." },
      { find: ".notification-settings", title: "Напоминания",
        text: "За сколько напоминать о смене и во сколько присылать список смен на день." },
      { find: ".hero-tools", title: "Оформление", text: "Тема приложения и рамка аватара." },
      { title: "Готово", next: "Завершить", text: "Туториал можно пройти снова: Профиль → Туториал." },
    ],

    admin: (d) => [
      { title: "Туториал для админов", next: "Начать",
        text: "График, заявки, сотрудники и деньги. Ничего из сделанного здесь не сохраняется. Крестик справа сверху закрывает туториал." },
      { find: "#headerBadge", title: "Режим админа",
        text: "Переключает между видом админа и обычного сотрудника, так можно проверить, как график видят остальные." },
      { find: `.pc-card[data-pvz="demo-pvz-1"] .pc-stats`, title: "Итоги по ПВЗ",
        text: "Сколько смен в месяце и на какую сумму. Полоска внизу карточки показывает, сколько дней закрыто людьми." },
      { find: `${cell("demo-pvz-2", d.dStr(d.dayA))} .pc-wait`, click: true, title: "Есть отклики",
        text: "Оранжевая плашка: на свободную смену откликнулись.", until: modalOpen },
      { find: "#modalBox .request-card", title: "Отклики",
        text: "Кто откликнулся раньше, тот выше. Видно, на какое время человек готов выйти." },
      { find: "#modalBox .request-card .approve", click: true, title: "Принять",
        text: "Галочка закрепляет смену за сотрудником, крестик отклоняет, карандаш даёт поправить время.", until: modalClosed },
      { find: `${cell("demo-pvz-2", d.dStr(d.dayA))} .pc-sh`, title: "Смена закрыта",
        text: "Остальные отклики на неё закрылись сами, сотруднику ушло уведомление." },
      { find: cell("demo-pvz-2", d.dStr(d.dayG)), click: true, title: "День без смен",
        text: "Дни без смен подсвечены, это дыры в графике. Нажми, чтобы добавить смену.", until: modalOpen },
      { find: "#modalBox .add-shift-btn", click: true, title: "Новая смена", text: "Добавление смены.", until: () => !!$("#empPickerList") },
      { find: "#empPickerList .emp-picker-item:not([data-always])", click: true, title: "Кого назначить",
        text: "С пунктом «Свободно» на смену смогут откликнуться сами.", until: () => !!$("#f_emp_hidden")?.value },
      { find: "#modalBox .time-chips", title: "Время",
        text: "Кнопки подставляют типичное время, поля ниже принимают своё. Ставка считается сама, её можно поправить." },
      { find: "#modalConfirmBtn", click: true, title: "Сохранить", text: "Смена появится в графике.", until: () => !!$("#dayShiftsList") },
      { find: "#dayShiftsList", title: "Смены дня", text: "Нажатие на смену открывает её для правки, корзина удаляет." },
      { find: "#modalBox .btn-cancel", click: true, title: "Закрыть окно", text: "Закрой окно.", until: modalClosed },
      { find: nav("tab2"), click: true, title: "Смены",
        text: "Цифра на значке показывает, сколько заявок ждёт решения.", until: tabActive("tab2") },
      { find: "#tab2 .collapsible-header", click: true, title: "Заявки на смены", text: "Вся очередь откликов в одном месте.",
        until: () => !!$("#requestsBlock") && !$("#requestsBlock").classList.contains("collapsed") },
      { find: "#requestsContainer .request-card", title: "Разбор без календаря",
        text: "Заявки принимаются и отклоняются прямо здесь. «Отклонить все» очищает список." },
      { find: nav("tab3"), click: true, title: "Сотрудники", text: "Люди и доступы.", until: tabActive("tab3") },
      { find: 'button[onclick="App.openAddEmployeeModal()"]', title: "Новый сотрудник",
        text: "Добавляется по имени и @username, к записи он привяжется сам, когда откроет бота. Ставки, должность и доступы правятся в карточке." },
      { find: nav("tab5"), click: true, title: "Управление", text: "Деньги и настройки.", until: tabActive("tab5") },
      { find: "#tab5 .finance-summary", title: "Фонд оплаты труда", text: "Сумма зарплат за месяц по всем сменам." },
      { find: '#tab5 .collapsible-header[onclick*="financeBlock"]', title: "Зарплата",
        text: "Зарплата по сотрудникам, бонусы и штрафы, тикеты, приёмка WB и рассылка «Сверка смен»." },
      { find: '#tab5 button[onclick*="bulkFreeMonthConfirm"]', title: "Освободить месяц",
        text: "Делает все смены месяца свободными, чтобы сотрудники выбрали сами." },
      { find: '#tab5 button[onclick*="openImportModal"]', title: "Импорт графика",
        text: "График из Excel: перед применением показывается, что изменится." },
      { find: '#tab5 button[onclick*="openSyncModal"]', title: "Автоимпорт",
        text: "По ссылке на таблицу график подтягивается сам раз в 30 минут." },
      { find: '#tab5 .collapsible-header[onclick*="pvzBlock"]', title: "Управление ПВЗ",
        text: "Пункты выдачи, часы работы и тарифы." },
      { title: "Готово", next: "Завершить", text: "Туториал можно пройти снова: Профиль → Туториал." },
    ],
  };

  // Для каждого шага считаем, какой экран должен быть на нём (вкладка и открыта ли шторка).
  // Если человек случайно ушёл в сторону, тур сам пересобирает состояние (см. syncTo).
  function annotate(steps) {
    let tab = "tab1", modal = false;
    steps.forEach((s) => {
      s.exp = { tab, modal };
      if (s.until === modalOpen) modal = true;
      else if (s.until === modalClosed) modal = false;
      else if (s.until?.tab) tab = s.until.tab;
    });
    return steps;
  }

  // ---------------- СЛОЙ ПОДСКАЗОК ----------------
  let run = null; // { role, steps, i, step, alive, raf, layer, cancel, finishStep }
  let layer = null;

  function mountLayer() {
    layer = document.createElement("div");
    layer.className = "tour-layer";
    layer.innerHTML = `
      <div class="tour-shade" data-s="t"></div><div class="tour-shade" data-s="b"></div>
      <div class="tour-shade" data-s="l"></div><div class="tour-shade" data-s="r"></div>
      <div class="tour-hole"></div>
      <div class="tour-ring"></div>
      <div class="tour-block"></div>
      <div class="tour-tip" role="dialog" aria-live="polite">
        <div class="tour-step"></div>
        <div class="tour-title"></div>
        <div class="tour-text"></div>
        <div class="tour-actions"><span class="tour-hint"></span><button type="button" class="tour-next"></button></div>
        <span class="tour-arrow"></span>
      </div>
      <button type="button" class="tour-back" aria-label="Назад"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg></button>
      <button type="button" class="tour-x" aria-label="Закрыть туториал"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>`;
    document.body.appendChild(layer);
    layer.querySelector(".tour-x").onclick = () => stop();
    layer.querySelector(".tour-back").onclick = () => run?.cancel?.("back"); // работает, пока шаг показан; между шагами тихо игнорируется
    layer.querySelectorAll(".tour-shade, .tour-block, .tour-hole").forEach((s) => {
      s.addEventListener("click", nudge);
      s.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
    });
  }

  function nudge() {
    const tip = layer?.querySelector(".tour-tip");
    if (!tip) return;
    tip.classList.remove("shake");
    void tip.offsetWidth; // перезапуск анимации
    tip.classList.add("shake");
  }

  function resolveEl(find) {
    if (!find) return null;
    try { return typeof find === "function" ? find() : $(find); } catch (e) { return null; }
  }
  const visible = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  async function waitFor(find, ms) {
    const end = Date.now() + ms;
    while (run?.alive && Date.now() < end) {
      const el = resolveEl(find);
      if (visible(el)) return el;
      await sleep(60);
    }
    return null;
  }
  async function waitUntil(cond, ms) {
    const end = Date.now() + ms;
    while (run?.alive && Date.now() < end) {
      let ok = false;
      try { ok = !!cond(); } catch (e) { ok = false; }
      if (ok) return true;
      await sleep(60);
    }
    return false;
  }

  // положение «окошка», затемнения и подсказки; вызывается каждый кадр, потому что экран живой (шторки выезжают, список перерисовывается)
  let lastKey = "";
  function layout(el, step) {
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const shades = {}; layer.querySelectorAll(".tour-shade").forEach((s) => { shades[s.dataset.s] = s; });
    const ring = layer.querySelector(".tour-ring"), holeEl = layer.querySelector(".tour-hole"), tip = layer.querySelector(".tour-tip"), arrow = layer.querySelector(".tour-arrow");
    const setBox = (n, x, y, w, h) => { n.style.cssText = `left:${x}px;top:${y}px;width:${Math.max(0, w)}px;height:${Math.max(0, h)}px;`; };

    let hole = null;
    if (el) {
      const r = el.getBoundingClientRect(), pad = step.pad ?? 6;
      const x = Math.max(0, r.left - pad), y = Math.max(0, r.top - pad);
      hole = { x, y, w: Math.min(vw, r.right + pad) - x, h: Math.min(vh, r.bottom + pad) - y };
    }
    layer.classList.toggle("ctrl-left", !!hole && hole.y < 64 && hole.x + hole.w > vw - 116);
    const key = `${hole ? [hole.x, hole.y, hole.w, hole.h].map(Math.round).join() : "-"}|${vw}|${vh}|${tip.offsetHeight}`;
    if (key === lastKey) return;
    lastKey = key;

    if (!hole) {
      // без «окошка» (вступление, финал) всё затемняет и закрывает панель .tour-block
      ["t", "b", "l", "r"].forEach((k) => setBox(shades[k], 0, 0, 0, 0));
      ring.style.display = "none"; holeEl.style.display = "none"; arrow.style.display = "none";
      tip.style.left = `${Math.max(12, (vw - Math.min(340, vw - 24)) / 2)}px`;
      tip.style.top = `${Math.max(12, (vh - tip.offsetHeight) / 2)}px`;
      return;
    }
    setBox(shades.t, 0, 0, vw, hole.y);
    setBox(shades.b, 0, hole.y + hole.h, vw, vh - hole.y - hole.h);
    setBox(shades.l, 0, hole.y, hole.x, hole.h);
    setBox(shades.r, hole.x + hole.w, hole.y, vw - hole.x - hole.w, hole.h);
    ring.style.display = "block"; holeEl.style.display = "block"; arrow.style.display = "block";
    [ring, holeEl].forEach((n) => { n.style.left = `${hole.x}px`; n.style.top = `${hole.y}px`; n.style.width = `${hole.w}px`; n.style.height = `${hole.h}px`; });

    const tw = tip.offsetWidth, th = tip.offsetHeight, gap = 14;
    const below = vh - (hole.y + hole.h) - gap >= th + 8;
    const above = hole.y - gap >= th + 8;
    let top, dir;
    if (step.placement === "top" && above) { top = hole.y - gap - th; dir = "down"; }
    else if (below) { top = hole.y + hole.h + gap; dir = "up"; }
    else if (above) { top = hole.y - gap - th; dir = "down"; }
    else { top = vh - th - 12; dir = "none"; } // окошко занимает почти весь экран: подсказка внизу поверх него
    const left = Math.min(Math.max(12, hole.x + hole.w / 2 - tw / 2), vw - tw - 12);
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(12, top)}px`;
    tip.dataset.dir = dir;
    arrow.style.left = `${Math.min(Math.max(18, hole.x + hole.w / 2 - left), tw - 18)}px`;
  }

  function renderTip(step, index, total) {
    const tip = layer.querySelector(".tour-tip");
    layer.querySelector(".tour-step").textContent = `Шаг ${index + 1} из ${total}`;
    layer.querySelector(".tour-title").textContent = step.title || "";
    layer.querySelector(".tour-text").textContent = step.text || "";
    const next = layer.querySelector(".tour-next"), hint = layer.querySelector(".tour-hint");
    if (step.click) {
      next.style.display = "none";
      hint.textContent = "Нажми на подсвеченное";
      hint.style.display = "";
    } else {
      next.style.display = "";
      next.textContent = step.next || "Далее";
      hint.style.display = "none";
    }
    layer.querySelector(".tour-back").style.display = index > 0 ? "" : "none";
    layer.classList.toggle("tour-passive", !step.click); // на шагах «Далее» нажатие в окошко не доходит до настоящей кнопки
    tip.classList.remove("shake");
    lastKey = "";
  }

  // ждём, пока шаг будет пройден: «Далее» или нажатие на подсвеченное
  function waitDone(step) {
    return new Promise((resolve) => {
      const cleanups = [];
      const done = (v) => { cleanups.forEach((f) => f()); if (run) run.cancel = null; resolve(v); };
      run.cancel = (why) => done(why || "abort");
      const next = layer.querySelector(".tour-next");
      if (!step.click) {
        next.onclick = () => done("next");
      } else {
        const onClick = (e) => {
          const el = run.el;
          if (el && el.contains(e.target)) {
            layer?.classList.add("busy"); // уже после этого нажатия всё закрыто: двойное касание не пройдёт
            setTimeout(() => done("click"), 0);
          }
        };
        document.addEventListener("click", onClick, true);
        cleanups.push(() => document.removeEventListener("click", onClick, true));
      }
    });
  }

  async function showStep(step, index, total) {
    run.step = step;
    layer.classList.add("busy");
    let el = null;
    if (step.find) {
      el = await waitFor(step.find, step.optional ? 1500 : 5000);
      if (!run?.alive) return "abort";
      if (!el) {
        if (step.optional) return "skip";
        // элемента нет: один раз пересобираем экран, если и тогда нет, шаг тихо пропускаем
        if (!step.retried) { step.retried = true; stats.resyncs++; return "resync"; }
        return "skip";
      }
      step.retried = false;
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    }
    if (!run?.alive) return "abort";
    run.el = el;
    run.badSince = 0;
    renderTip(step, index, total);
    layer.classList.remove("busy");
    layer.classList.toggle("centered", !el);

    const loop = () => {
      if (!run?.alive) return;
      if (step.find) {
        const fresh = resolveEl(step.find);
        if (visible(fresh)) run.el = fresh;
      }
      layout(run.el, step);
      // сторожок: экран ушёл от ожидаемого (случайно открылась шторка, сменилась вкладка), и так дольше полсекунды
      if (step.exp && !step.noCheck) {
        const bad = !$(`#${step.exp.tab}.active`) || modalOpen() !== step.exp.modal || !!$("#confirmOverlay.show");
        if (!bad) run.badSince = 0;
        else if (!run.badSince) run.badSince = performance.now();
        else if (performance.now() - run.badSince > 500) { run.badSince = 0; run.cancel?.("resync"); }
      }
      run.raf = requestAnimationFrame(loop);
    };
    cancelAnimationFrame(run.raf);
    loop();

    const result = await waitDone(step);
    if (result === "abort" || !run?.alive) return "abort"; // закрыли крестиком: слой уже убран
    cancelAnimationFrame(run.raf);
    layer.classList.add("busy");
    if (result === "back") return "back";
    if (result === "resync") {
      stats.resyncs++;
      step.resyncs = (step.resyncs || 0) + 1;
      if (step.resyncs > 2) step.noCheck = true; // не зацикливаемся: дальше шаг идёт без сторожка
      return "resync";
    }
    await sleep(step.delay ?? 220);
    if (step.until) await waitUntil(step.until, 5000);
    return result;
  }

  // Приводит приложение к состоянию «перед шагом i»: свежие демо-данные, первая вкладка, и дальше без показа
  // выполняются нажатия всех предыдущих шагов. Так работают и «Назад», и самолечение после лишнего нажатия.
  async function syncTo(steps, i) {
    layer?.classList.add("busy");
    const demo = buildDemo(run.role);
    installApi(demo);
    collapseRequests();
    const ok = await App.tourEnter(demo.state);
    for (let j = 0; ok && j < i && run?.alive; j++) {
      const s = steps[j];
      if (!s.click) continue;
      const el = await waitFor(s.find, 4000);
      if (!el || !run?.alive) break;
      el.click();
      await sleep(150);
      if (s.until) await waitUntil(s.until, 4000);
    }
  }

  // блок «Заявки на смены» в html свёрнут по умолчанию, а шаг его раскрывает; на время тура всегда начинаем со свёрнутого
  function collapseRequests() {
    $("#requestsBlock")?.classList.add("collapsed");
    $("#requestsBlockArrow")?.classList.add("collapsed");
  }

  async function runScenario(role) {
    const demo = buildDemo(role);
    const steps = annotate(SCENARIOS[role](demo));
    run = { role, alive: true, raf: 0, cancel: null, el: null, step: null, badSince: 0,
      reqCollapsed: $("#requestsBlock")?.classList.contains("collapsed") };
    mountLayer();
    layer.classList.add("busy");
    installApi(demo);
    collapseRequests();
    const ok = await App.tourEnter(demo.state);
    if (!ok) { cleanup(); return; }
    run.sandbox = true;

    let completed = false, i = 0;
    while (i < steps.length && run?.alive) {
      const r = await showStep(steps[i], i, steps.length);
      if (r === "abort" || !run?.alive) break;
      if (r === "back") { i = Math.max(0, i - 1); await syncTo(steps, i); continue; }
      if (r === "resync") { await syncTo(steps, i); continue; }
      if (i === steps.length - 1) completed = true;
      i++;
    }
    const wasAlive = run?.alive;
    await stop(completed && wasAlive);
  }

  // закрытие: убираем слой, возвращаем настоящие данные; done=true запоминает прохождение
  async function stop(done) {
    if (!run) return;
    const role = run.role;
    run.alive = false;
    cancelAnimationFrame(run.raf);
    run.cancel?.();
    cleanup();
    if (done === true) store.set(KEY[role], "1");
    refreshButton();
  }

  function cleanup() {
    layer?.remove();
    layer = null;
    if (run && run.reqCollapsed !== undefined) {
      $("#requestsBlock")?.classList.toggle("collapsed", run.reqCollapsed);
      $("#requestsBlockArrow")?.classList.toggle("collapsed", run.reqCollapsed);
    }
    if (run?.sandbox) {
      restoreApi();
      App.tourExit();
    } else {
      restoreApi();
    }
    run = null;
  }

  // ---------------- КНОПКА И ВЫБОР СЦЕНАРИЯ ----------------
  function refreshButton() {
    const chip = document.getElementById("tourNew");
    if (!chip) return;
    const info = App.tourInfo?.() || {};
    const doneAll = store.get(KEY.employee) && (!info.admin || store.get(KEY.admin));
    chip.style.display = !store.get(KEY.seen) ? "" : "none";
    const sub = document.getElementById("tourSub");
    if (sub) sub.textContent = doneAll ? "Пройден, можно повторить" : "Интерактивная подсказка по приложению";
  }

  function open() {
    if (run) return;
    const info = App.tourInfo?.() || {};
    if (!info.ready) return;
    store.set(KEY.seen, "1");
    if (!info.admin) { runScenario("employee"); return; }
    pickRole();
  }

  function pickRole() {
    const wrap = document.createElement("div");
    wrap.className = "tour-pick";
    const tag = (role) => (store.get(KEY[role]) ? `<span class="tour-done">пройден</span>` : "");
    wrap.innerHTML = `
      <div class="tour-pick-box">
        <div class="tour-pick-title">Туториал</div>
        <div class="tour-pick-sub">Выбери, какую часть приложения показать</div>
        <button type="button" data-role="employee"><b>Для сотрудников ${tag("employee")}</b><span>График, отклик на смену, профиль</span></button>
        <button type="button" data-role="admin"><b>Для админов ${tag("admin")}</b><span>Заявки, назначение смен, сотрудники, деньги</span></button>
        <button type="button" class="tour-pick-close">Закрыть</button>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.addEventListener("click", (e) => { if (e.target === wrap) close(); });
    wrap.querySelector(".tour-pick-close").onclick = close;
    wrap.querySelectorAll("button[data-role]").forEach((b) => { b.onclick = () => { close(); runScenario(b.dataset.role); }; });
  }

  // Запуск по ссылке: ?tour=employee|admin или Telegram startapp=tour / tour_admin (кнопка бота)
  function autostart() {
    let want = null;
    try {
      const q = new URLSearchParams(location.search).get("tour");
      const sp = window.Telegram?.WebApp?.initDataUnsafe?.start_param || "";
      if (q) want = q === "admin" ? "admin" : "employee";
      else if (sp === "tour") want = "employee";
      else if (sp === "tour_admin") want = "admin";
    } catch (e) { /* без параметров просто не запускаем */ }
    if (!want) return;
    (async () => {
      const end = Date.now() + 20000;
      while (Date.now() < end && !(App.tourInfo?.().ready && $("#appBody")?.style.display === "block")) await sleep(150);
      const info = App.tourInfo?.() || {};
      if (!info.ready) return;
      store.set(KEY.seen, "1");
      runScenario(want === "admin" && info.admin ? "admin" : "employee");
    })();
  }

  window.addEventListener("DOMContentLoaded", () => { setTimeout(refreshButton, 0); autostart(); });
  // кнопка появляется после загрузки данных
  window.addEventListener("load", () => { setTimeout(refreshButton, 600); });

  return { open, stop, stats };
})();
