// ============================================================
// API — авторизация и все обращения к Supabase
// ============================================================
const Api = (() => {
  let client = null;
  let currentEmployee = null;
  let jwt = null;

  // ---------- АВТОРИЗАЦИЯ ЧЕРЕЗ TELEGRAM ----------
  async function login() {
    const tg = window.Telegram?.WebApp;
    tg?.ready();
    tg?.expand();

    let initData = tg?.initData;

    // Локальная отладка вне Telegram (например, открыли index.html в браузере)
    if (!initData) {
      console.warn("Telegram initData отсутствует — работаем в демо-режиме без бэкенда.");
      return { demo: true };
    }

    const res = await fetch(CONFIG.AUTH_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData }),
    });

    const body = await res.json();
    if (!res.ok) {
      if (body.error === "not_whitelisted") {
        throw new Error("Диля просто немного поабракадабрит и вернёт доступ");
      }
      throw new Error(body.error || "Ошибка авторизации");
    }

    jwt = body.token;
    currentEmployee = body.employee;

    client = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    return { demo: false, employee: currentEmployee };
  }

  function getCurrentEmployee() {
    return currentEmployee;
  }

  function isReady() {
    return !!client;
  }

  // отправляет файл прямо в Telegram-чат текущего пользователя (обходит
  // блокировку скачивания в WebView)
  async function postFile(payload) {
    const res = await fetch(CONFIG.SEND_FILE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
      body: JSON.stringify(payload),
    });
    const body = await res.json();
    if (!res.ok || !body.ok) throw new Error(body.error || "Не удалось отправить файл");
  }
  // content — текст CSV; base64 — готовый двоичный файл (.xlsx)
  const sendFileToMe = (filename, content) => postFile({ filename, content });
  const sendBinaryToMe = (filename, base64) => postFile({ filename, base64 });

  // ---------- АВТОИМПОРТ ГРАФИКА (только админ) ----------
  // Несколько ссылок: например, текущий месяц и следующий одновременно.
  async function getSyncLinks() {
    const { data, error } = await client
      .from("schedule_sync_links")
      .select("id, url, enabled, last_month, last_run_at, last_status, last_message")
      .order("created_at", { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function addSyncLink(url) {
    const { error } = await client.from("schedule_sync_links").insert({ url, enabled: true });
    if (error) {
      if (error.code === "23505") throw new Error("Такая ссылка уже добавлена");
      throw error;
    }
  }

  async function setSyncLinkEnabled(id, enabled) {
    const { error } = await client.from("schedule_sync_links").update({ enabled: !!enabled }).eq("id", id);
    if (error) throw error;
  }

  async function deleteSyncLink(id) {
    const { error } = await client.from("schedule_sync_links").delete().eq("id", id);
    if (error) throw error;
  }

  // запускает синхронизацию прямо сейчас; сервер проверяет, что вызвал админ
  async function runScheduleSync() {
    const res = await fetch(CONFIG.SYNC_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}`, apikey: CONFIG.SUPABASE_ANON_KEY },
      body: "{}",
    });
    let body = {};
    try { body = await res.json(); } catch (_) { /* не JSON */ }
    if (!res.ok) throw new Error(body.error === "forbidden" ? "Нет прав на запуск" : (body.error || `Ошибка ${res.status}`));
    return body; // { status, message }
  }

  // ---------- СВЕРКА СМЕН (рассылка «проверьте свои смены» с кнопкой «Всё в порядке») ----------
  // payload: { title, body } — новая рассылка всем; { resend_check_id } — повтор тем, кто ещё не отметился
  async function sendScheduleCheck(payload) {
    const url = CONFIG.BROADCAST_FUNCTION_URL || CONFIG.SYNC_FUNCTION_URL.replace(/\/[^/]+$/, "/broadcast-check");
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}`, apikey: CONFIG.SUPABASE_ANON_KEY },
      body: JSON.stringify(payload),
    });
    let body = {};
    try { body = await res.json(); } catch (_) { /* не JSON */ }
    if (!res.ok) throw new Error(body.error === "forbidden" ? "Нет прав на рассылку" : (body.error || `Ошибка ${res.status}`));
    return body; // { check_id, sent, failed: [имена] }
  }

  // последние рассылки из бота («📢 Рассылка») со списком, кто принял
  async function getBroadcasts(limit = 10) {
    const { data: list, error } = await client.from("broadcasts").select("*").order("created_at", { ascending: false }).limit(limit);
    if (error) throw error;
    if (!list?.length) return [];
    const { data: rows, error: e2 } = await client.from("broadcast_replies")
      .select("broadcast_id, employee_id, status, confirmed_at, employees:employee_id(full_name, real_name)")
      .in("broadcast_id", list.map((b) => b.id));
    if (e2) throw e2;
    return list.map((b) => ({ ...b, replies: (rows || []).filter((r) => r.broadcast_id === b.id) }));
  }

  // удалить рассылку из истории (ответы уходят каскадом); сообщения в Telegram у людей остаются
  async function deleteBroadcast(id) {
    const { data, error } = await client.from("broadcasts").delete().eq("id", id).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("Не удалилось: нет права на удаление (нужно применить sql/migration_broadcasts_delete.sql)");
  }

  // последняя рассылка со списком, кто отметился
  async function getLatestScheduleCheck() {
    const { data: c, error } = await client.from("schedule_checks").select("*").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    if (!c) return null;
    const { data: rows, error: e2 } = await client
      .from("schedule_check_replies")
      .select("employee_id, status, confirmed_at, employees:employee_id(full_name, real_name)")
      .eq("check_id", c.id);
    if (e2) throw e2;
    return { ...c, replies: rows || [] };
  }

  // ---------- ПВЗ ----------
  async function getPvzList() {
    const { data, error } = await client.from("pvz").select("*").eq("is_active", true).order("sort_order");
    if (error) throw error;
    return data;
  }

  async function addPvz(name, marketplace, color) {
    const { error } = await client.from("pvz").insert({
      name, marketplace, color, css_class: marketplace,
    });
    if (error) throw error;
  }

  async function updatePvz(id, fields) {
    const { error } = await client.from("pvz").update(fields).eq("id", id);
    if (error) throw error;
  }

  async function deletePvz(id) {
    const { error } = await client.from("pvz").update({ is_active: false }).eq("id", id);
    if (error) throw error;
  }

  // ---------- Фиксированные суммы за смены по промежуткам (pvz_pay_rules, правила читает js/pay.js) ----------
  async function getPayRules() {
    const { data, error } = await client.from("pvz_pay_rules").select("*").eq("rate_type", "fixed")
      .order("start_time").order("end_time").order("valid_from");
    if (error) throw error;
    return data;
  }
  // Личные ставки сотрудника (employee_pay_rules): админ видит все, сотрудник — только свои (RLS)
  async function getPersonalRates() {
    const { data, error } = await client.from("employee_pay_rules").select("*").order("valid_from");
    if (error) throw error;
    return data;
  }
  // Личные ставки: пишут только админы (RLS employee_pay_rules)
  async function addPersonalRate(rule) {
    const { error } = await client.from("employee_pay_rules").insert(rule);
    if (error) throw error;
  }
  async function updatePersonalRate(id, fields) {
    const { error } = await client.from("employee_pay_rules").update(fields).eq("id", id);
    if (error) throw error;
  }
  async function deletePersonalRate(id) {
    const { error } = await client.from("employee_pay_rules").delete().eq("id", id);
    if (error) throw error;
  }
  async function addPayRule(rule) {
    const { error } = await client.from("pvz_pay_rules").insert({ ...rule, rate_type: "fixed" });
    if (error) throw error;
  }
  async function updatePayRule(id, fields) {
    const { error } = await client.from("pvz_pay_rules").update(fields).eq("id", id);
    if (error) throw error;
  }
  async function deletePayRule(id) {
    const { error } = await client.from("pvz_pay_rules").delete().eq("id", id);
    if (error) throw error;
  }

  // ---------- Общие ставки оплаты (pay_settings, с историей по датам; читает js/pay.js) ----------
  async function getPaySettings() {
    const { data, error } = await client.from("pay_settings").select("*").order("valid_from");
    if (error) throw error;
    return data;
  }
  // Сокращённые дни: все ПВЗ закрываются раньше
  async function getShortDays() {
    const { data, error } = await client.from("short_days").select("day, close_time").gte("day", new Date(Date.now() - 62 * 86400000).toISOString().slice(0, 10));
    if (error) throw error;
    return data;
  }
  async function addPaySetting(fields) {
    const { error } = await client.from("pay_settings").insert(fields);
    if (error) throw error;
  }
  async function updatePaySetting(id, fields) {
    const { error } = await client.from("pay_settings").update(fields).eq("id", id);
    if (error) throw error;
  }
  async function deletePaySetting(id) {
    const { error } = await client.from("pay_settings").delete().eq("id", id);
    if (error) throw error;
  }

  // массово создаёт свободные смены на весь месяц для всех ПВЗ,
  // но только для тех дней/ПВЗ, где ещё вообще нет ни одной смены
  async function bulkCreateFreeMonth(year, month) {
    const pvzList = await getPvzList();
    const existing = await getShiftsForMonth(year, month);
    const existingKey = new Set(existing.map((s) => `${s.pvz_id}_${s.shift_date}`));
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const rows = [];
    for (const pvz of pvzList) {
      for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const key = `${pvz.id}_${dateStr}`;
        if (existingKey.has(key)) continue;
        rows.push({
          pvz_id: pvz.id, shift_date: dateStr,
          start_time: pvz.default_start_time || "09:00",
          end_time: pvz.default_end_time || "21:00",
          employee_id: null, status: "free",
        });
      }
    }
    if (rows.length === 0) return 0;
    const { error } = await client.from("shifts").insert(rows);
    if (error) throw error;
    return rows.length;
  }

  // ---------- СМЕНЫ ----------
  async function getShiftsForMonth(year, month) {
    const from = `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const lastDay = new Date(year, month + 1, 0).getDate();
    const to = `${year}-${String(month + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;

    const { data, error } = await client
      .from("shifts")
      .select("*, employees:employee_id(id, full_name, real_name, avatar_emoji)")
      .gte("shift_date", from)
      .lte("shift_date", to);
    if (error) throw error;
    return data;
  }

  // ---------- ВЫДАННАЯ ЗАРПЛАТА (salary_payouts, только админы) ----------
  async function getPayouts(year, month) {
    const mm = `${year}-${String(month + 1).padStart(2, "0")}`;
    const lastDay = new Date(year, month + 1, 0).getDate();
    const { data, error } = await client.from("salary_payouts").select("employee_id, payday, amount")
      .gte("payday", `${mm}-01`).lte("payday", `${mm}-${lastDay}`);
    if (error) throw error;
    return data;
  }
  async function addPayout({ employee_id, payday, amount, paid_before }) {
    const { error } = await client.from("salary_payouts").insert({ employee_id, payday, amount, paid_before });
    if (error?.code === "23505") throw new Error("Эту выдачу уже отметили, список обновлён");
    if (error) throw error;
  }
  async function deletePayouts(employeeId, payday) {
    const { data, error } = await client.from("salary_payouts").delete().eq("employee_id", employeeId).eq("payday", payday).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("Отменять нечего: отметка уже снята или нет прав");
  }

  // Пересечения смен (один человек на разных ПВЗ в одно время) за месяц; считает база (shift_overlaps).
  // Не критично для работы: если функции в базе ещё нет, возвращаем пустой список.
  async function getShiftOverlaps(year, month) {
    const mm = String(month + 1).padStart(2, "0");
    const lastDay = new Date(year, month + 1, 0).getDate();
    const { data, error } = await client.rpc("shift_overlaps", { p_from: `${year}-${mm}-01`, p_to: `${year}-${mm}-${String(lastDay).padStart(2, "0")}` });
    if (error) { console.warn("Пересечения смен не загрузились:", error.message); return []; }
    return data || [];
  }

  // Смены сотрудника начиная с даты (для «ближайшей смены»): не зависит от открытого в приложении месяца
  async function getUpcomingShifts(employeeId, fromDate, limit = 6) {
    const { data, error } = await client
      .from("shifts")
      .select("*")
      .eq("employee_id", employeeId)
      .gte("shift_date", fromDate)
      .order("shift_date")
      .order("start_time")
      .limit(limit);
    if (error) throw error;
    return data;
  }

  // Все занятые смены на перечисленные даты — чтобы показать, кто работает вместе
  async function getShiftsOnDates(dates) {
    const { data, error } = await client
      .from("shifts")
      .select("pvz_id, shift_date, start_time, end_time, duration_minutes, employee_id, status, plus, no_time")
      .in("shift_date", dates)
      .not("employee_id", "is", null);
    if (error) throw error;
    return data;
  }

  async function upsertShift({ id, pvz_id, shift_date, start_time, end_time, employee_id, status, custom_amount, duration_minutes }) {
    const payload = { pvz_id, shift_date, start_time, end_time, employee_id, status, custom_amount: custom_amount ?? null, duration_minutes: duration_minutes ?? null };
    if (id) payload.id = id;
    const { error } = await client.from("shifts").upsert(payload);
    if (error) throw error;
  }

  // применяет план импорта из Excel пакетами (чтобы не упереться в лимит размера запроса).
  // Порядок: обновления -> новые -> удаления. Если оборвалось посередине, импорт
  // можно запустить ещё раз: он досчитает только то, что осталось.
  async function applySheetPlan(plan, onProgress) {
    const CH = 150;
    const total = plan.updates.length + plan.inserts.length + plan.deletes.length;
    let done = 0;
    const tick = (n) => { done += n; if (onProgress) onProgress(done, total); };

    for (let i = 0; i < plan.updates.length; i += CH) {
      const chunk = plan.updates.slice(i, i + CH);
      const { error } = await client.from("shifts").upsert(chunk, { onConflict: "id" });
      if (error) throw error;
      tick(chunk.length);
    }
    for (let i = 0; i < plan.inserts.length; i += CH) {
      const chunk = plan.inserts.slice(i, i + CH);
      const { error } = await client.from("shifts").insert(chunk);
      if (error) throw error;
      tick(chunk.length);
    }
    for (let i = 0; i < plan.deletes.length; i += CH) {
      const chunk = plan.deletes.slice(i, i + CH);
      const { error } = await client.from("shifts").delete().in("id", chunk);
      if (error) throw error;
      tick(chunk.length);
    }
  }

  // даты назначенных смен всех сотрудников (для «Потеряшек» в админке): от новых к старым
  async function getAssignedShiftDates() {
    const { data, error } = await client.from("shifts").select("employee_id, shift_date")
      .not("employee_id", "is", null).in("status", ["assigned", "confirmed"]).order("shift_date", { ascending: false }).limit(10000);
    if (error) throw error;
    return data || [];
  }

  async function deleteShift(id) {
    const { error } = await client.from("shifts").delete().eq("id", id);
    if (error) throw error;
  }

  // ---------- ЗАЯВКИ НА СМЕНЫ ----------
  // requestedStart/requestedEnd — если сотрудник хочет выйти не на весь
  // день, а с какого-то часа (например, помочь вечером)
  async function applyForShift(shiftId, requestedStart, requestedEnd) {
    const payload = { shift_id: shiftId, employee_id: currentEmployee.id };
    if (requestedStart) payload.requested_start_time = requestedStart;
    if (requestedEnd) payload.requested_end_time = requestedEnd;

    const { error: reqErr } = await client.from("shift_requests").insert(payload);
    if (reqErr) {
      if (reqErr.code === "23505") throw new Error("Вы уже откликнулись на эту смену");
      throw reqErr;
    }

    // free -> pending; если уже pending (кто-то ещё откликнулся раньше) — ничего не меняем
    await client.from("shifts").update({ status: "pending" }).eq("id", shiftId).eq("status", "free");
  }

  async function getMyPendingRequests() {
    const { data, error } = await client
      .from("shift_requests")
      .select("*, shifts:shift_id(shift_date, start_time, end_time, pvz:pvz_id(name, color))")
      .eq("employee_id", currentEmployee.id)
      .eq("status", "pending");
    if (error) throw error;
    return data;
  }

  async function getPendingRequests() {
    const { data, error } = await client
      .from("shift_requests")
      .select("*, employees:employee_id(full_name, real_name), shifts:shift_id(pvz_id, shift_date, start_time, end_time, pvz:pvz_id(name))")
      .eq("status", "pending")
      .order("created_at", { ascending: true });
    if (error) throw error;
    return data;
  }

  // если на исходную смену больше нет активных откликов и сотрудник не назначен —
  // возвращаем её в «свободно» (иначе оранжевая точка «есть отклики» висит навсегда)
  async function freeShiftIfNoPending(shiftId) {
    if (!shiftId) return;
    const { count, error } = await client
      .from("shift_requests")
      .select("id", { count: "exact", head: true })
      .eq("shift_id", shiftId)
      .eq("status", "pending");
    if (error) throw error;
    if (!count) {
      const { error: e2 } = await client
        .from("shifts")
        .update({ status: "free" })
        .eq("id", shiftId)
        .eq("status", "pending")
        .is("employee_id", null);
      if (e2) throw e2;
    }
  }

  // action: 'approve_as_is' | 'approve_with_time' | 'reject'
  async function resolveRequest({ requestId, shiftId, employeeId, action, pvzId, shiftDate, overrideStart, overrideEnd }) {
    const nowIso = new Date().toISOString();

    if (action === "reject") {
      const { error: rejErr } = await client
        .from("shift_requests")
        .update({ status: "rejected", resolved_at: nowIso })
        .eq("id", requestId);
      if (rejErr) throw rejErr;
      await freeShiftIfNoPending(shiftId);
      return;
    }

    const { error: reqErr } = await client
      .from("shift_requests")
      .update({ status: "approved", resolved_at: nowIso })
      .eq("id", requestId);
    if (reqErr) throw reqErr;

    if (action === "approve_with_time") {
      // отдельная смена на указанное время — исходная (на весь день) остаётся свободной для других
      const { error } = await client.from("shifts").insert({
        pvz_id: pvzId, shift_date: shiftDate, start_time: overrideStart, end_time: overrideEnd,
        employee_id: employeeId, status: "confirmed",
      });
      if (error) throw error;
      await freeShiftIfNoPending(shiftId);
    } else {
      // approve_as_is: остальные отклики на эту же смену больше не актуальны
      const { error: othersErr } = await client
        .from("shift_requests")
        .update({ status: "rejected", resolved_at: nowIso })
        .eq("shift_id", shiftId)
        .eq("status", "pending");
      if (othersErr) throw othersErr;

      const { error: shiftErr } = await client
        .from("shifts")
        .update({ employee_id: employeeId, status: "confirmed" })
        .eq("id", shiftId);
      if (shiftErr) throw shiftErr;
    }
  }

  // путь «карандаш» (изменить время и принять): смена создаётся формой,
  // здесь только закрываем заявку и освобождаем исходную смену, если откликов не осталось
  async function markRequestApproved(requestId) {
    const { data: req, error: selErr } = await client
      .from("shift_requests")
      .select("shift_id")
      .eq("id", requestId)
      .maybeSingle();
    if (selErr) throw selErr;

    const { error } = await client
      .from("shift_requests")
      .update({ status: "approved", resolved_at: new Date().toISOString() })
      .eq("id", requestId);
    if (error) throw error;

    await freeShiftIfNoPending(req?.shift_id);
  }

  async function rejectAllPendingRequests() {
    const { data: pending, error: selErr } = await client.from("shift_requests").select("id, shift_id").eq("status", "pending");
    if (selErr) throw selErr;
    if (!pending || pending.length === 0) return 0;

    const ids = pending.map((r) => r.id);
    const { error: updErr } = await client
      .from("shift_requests")
      .update({ status: "rejected", resolved_at: new Date().toISOString() })
      .in("id", ids);
    if (updErr) throw updErr;

    const shiftIds = [...new Set(pending.map((r) => r.shift_id))];
    const { error: freeErr } = await client.from("shifts").update({ status: "free" }).in("id", shiftIds).is("employee_id", null);
    if (freeErr) throw freeErr;
    return pending.length;
  }

  // ---------- СОТРУДНИКИ ----------
  // явный список: зарплатные колонки (default_rate, rating, pay_type, fixed_salary) закрыты от чтения
  const EMP_COLS = "id,tg_id,tg_username,full_name,position,avatar_emoji,is_admin,is_active,created_at,avatar_frame,sheet_alias,avatar_photo_url,avatar_use_photo,birth_day,birth_month,phone,camera_access,real_name,last_seen_at,trainee_from,help_pvz_ids,terminated_at,delete_after";
  async function getEmployees() {
    const { data, error } = await client.from("employees").select(EMP_COLS).order("full_name");
    if (error) throw error;
    return data;
  }

  async function addEmployee({ full_name, position, tg_username, real_name = null }) {
    // отрицательный уникальный "плейсхолдер" вместо 0 — иначе второй такой же
    // сотрудник не сохранится (tg_id должен быть уникальным).
    // Когда человек сам откроет бота, telegram-auth сама привяжет его
    // настоящий tg_id к этой записи по совпадению username.
    const placeholderTgId = -(Date.now() * 1000 + Math.floor(Math.random() * 1000));
    const { error } = await client.from("employees").insert({
      full_name, real_name, position, tg_username, tg_id: placeholderTgId, is_active: true,
    });
    if (error) throw error;
  }

  // рабочие чаты бота (/settings): список и правка настроек
  async function getHelpChats() {
    const { data, error } = await client.from("help_chats").select("*").order("created_at", { ascending: true });
    if (error) throw error;
    return data || [];
  }
  async function updateHelpChat(chatId, patch) {
    const { data, error } = await client.from("help_chats").update(patch).eq("chat_id", chatId).select().single();
    if (error) throw error;
    return data;
  }

  async function updateEmployee(id, fields) {
    const { error } = await client.from("employees").update(fields).eq("id", id);
    if (error) throw error;
  }

  // увольнение: доступ закрывается сразу, данные удаляются 1-го числа следующего месяца
  async function deleteEmployee(id) {
    const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(new Date()).split("-").map(Number);
    const delete_after = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
    const { error } = await client.from("employees").update({ is_active: false, terminated_at: new Date().toISOString(), delete_after }).eq("id", id);
    if (error) throw error;
  }

  async function hardDeleteEmployee(id) {
    const { error } = await client.from("employees").delete().eq("id", id);
    if (error) throw error;
  }

  // вся история сотрудника за всё время — используется для экспорта перед увольнением
  async function getEmployeeFullHistory(employeeId) {
    const [{ data: shifts, error: e1 }, { data: bf, error: e2 }] = await Promise.all([
      client.from("shifts").select("*, pvz:pvz_id(name)").eq("employee_id", employeeId).order("shift_date"),
      client.from("bonuses_fines").select("*").eq("employee_id", employeeId).order("period_month"),
    ]);
    if (e1) throw e1;
    if (e2) throw e2;
    return { shifts: shifts || [], bonusesFines: bf || [] };
  }

  // ---------- БОНУСЫ / ШТРАФЫ ----------
  // periodMonth — строка "YYYY-MM-01" (месяц, который сейчас открыт в приложении).
  // Если не передан — месяц проставит база по умолчанию (как раньше).
  async function addBonusFine(employeeId, kind, amount, reason, periodMonth) {
    const row = {
      employee_id: employeeId, kind, amount, reason, created_by: currentEmployee.id,
    };
    if (periodMonth) row.period_month = periodMonth;
    const { error } = await client.from("bonuses_fines").insert(row);
    if (error) throw error;
  }

  async function deleteBonusFine(id) {
    // .select() нужен, чтобы заметить «тихий» отказ: если база ничего не удалила, вернётся пустой список
    const { data, error } = await client.from("bonuses_fines").delete().eq("id", id).select("id");
    if (error) throw error;
    if (!data || data.length === 0) throw new Error("Не удалось удалить: запись не найдена или нет прав");
  }

  async function getBonusesFines(year, month) {
    const period = `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const { data, error } = await client.from("bonuses_fines").select("*").eq("period_month", period);
    if (error) throw error;
    return data;
  }


  // ---------- ПРИЁМКА (WB) ----------
  // записи за месяц; админ видит все, сотрудник — только те, где у него есть доля (так решает база)
  async function getAcceptance(year, month) {
    const from = `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const to = `${year}-${String(month + 1).padStart(2, "0")}-${String(new Date(year, month + 1, 0).getDate()).padStart(2, "0")}`;
    const { data, error } = await client.from("acceptance_bonuses").select("*").gte("bonus_date", from).lte("bonus_date", to).order("bonus_date").order("wb_pvz_id");
    if (error) throw error;
    return data || [];
  }
  // повторная загрузка того же дня обновляет сумму и доли, а решение «засчитано/нет» (status) не трогает
  async function upsertAcceptance(records) {
    if (records.length) {
      const dates = records.map((r) => r.bonus_date).sort();
      const { data, error } = await client.from("acceptance_bonuses").select("wb_pvz_id,bonus_date,shares").gte("bonus_date", dates[0]).lte("bonus_date", dates[dates.length - 1]);
      if (error) throw error;
      records = Acceptance.keepChoice(records, data || []);
    }
    for (let i = 0; i < records.length; i += 200) {
      const { error } = await client.from("acceptance_bonuses").upsert(records.slice(i, i + 200), { onConflict: "wb_pvz_id,bonus_date" });
      if (error) throw error;
    }
  }
  async function setAcceptanceShares(id, shares) {
    const { data, error } = await client.from("acceptance_bonuses").update({ shares }).eq("id", id).select("id");
    if (error) throw error;
    if (!data || !data.length) throw new Error("Не удалось сохранить (нет прав или запись удалена)");
  }

  async function deleteAcceptance(ids) {
    if (!ids.length) return;
    const { data, error } = await client.from("acceptance_bonuses").delete().in("id", ids).select("id");
    if (error) throw error;
    if (!data || data.length === 0) throw new Error("Не удалось удалить: запись не найдена или нет прав");
  }
  async function setAcceptanceStatus(ids, status) {
    if (!ids.length) return;
    const { data, error } = await client.from("acceptance_bonuses").update({ status }).in("id", ids).select("id");
    if (error) throw error;
    if (!data || data.length === 0) throw new Error("Не удалось сохранить: запись не найдена или нет прав");
  }

  // ---------- НАДБАВКИ К ЗАРПЛАТЕ ----------
  // админ получает все строки, сотрудник — только свои (так решает база)
  async function getAllowances() {
    const { data, error } = await client.from("employee_allowances").select("*").order("created_at");
    if (error) throw error;
    return data || [];
  }
  async function addAllowance(employee_id, type_id, amount, kind) {
    const { error } = await client.from("employee_allowances").insert({ employee_id, type_id, amount: amount || null, kind });
    if (error) throw error;
  }
  async function updateAllowance(id, type_id, amount, kind) {
    const { error } = await client.from("employee_allowances").update({ type_id, amount: amount || null, kind }).eq("id", id);
    if (error) throw error;
  }
  async function getAllowanceTypes() {
    const { data, error } = await client.from("allowance_types").select("*").order("created_at");
    if (error) throw error;
    return data || [];
  }
  async function addAllowanceType(name, rule) {
    const { error } = await client.from("allowance_types").insert({ name, rule });
    if (error) throw error;
  }
  async function updateAllowanceType(id, name, rule) {
    const { error } = await client.from("allowance_types").update({ name, rule }).eq("id", id);
    if (error) throw error;
    // имя типа дублируется в назначениях (на случай, если тип удалят) — обновим
    await client.from("employee_allowances").update({ kind: name }).eq("type_id", id);
  }
  async function deleteAllowanceType(id) {
    const { error } = await client.from("allowance_types").delete().eq("id", id);
    if (error) throw error;
  }
  async function deleteAllowance(id) {
    const { error } = await client.from("employee_allowances").delete().eq("id", id);
    if (error) throw error;
  }

  // ---------- ПОЖЕЛАНИЯ ПО ГРАФИКУ ----------
  // month — строка "YYYY-MM-01". Сотрудник по правилам базы видит только свои записи, админ — все.
  async function getWishMonth(month) {
    const { data, error } = await client.from("wish_months").select("enabled").eq("month", month).maybeSingle();
    if (error) throw error;
    return !!data?.enabled;
  }

  async function setWishMonthEnabled(month, enabled) {
    const { error } = await client.from("wish_months").upsert({ month, enabled: !!enabled, updated_at: new Date().toISOString() });
    if (error) throw error;
  }

  async function getWishes(month) {
    const { data, error } = await client
      .from("availability_wishes")
      .select("*, employees:employee_id(full_name, real_name)")
      .eq("month", month)
      .order("updated_at", { ascending: false });
    if (error) throw error;
    return data || [];
  }

  // своё пожелание пишет сотрудник (пока приём открыт), за других — только админ (RLS)
  async function saveWish(employeeId, month, days, comment) {
    const { error } = await client.from("availability_wishes").upsert(
      { employee_id: employeeId, month, days, comment: comment || null, updated_at: new Date().toISOString() },
      { onConflict: "employee_id,month" }
    );
    if (error) throw error;
  }

  async function deleteWish(id) {
    const { error } = await client.from("availability_wishes").delete().eq("id", id);
    if (error) throw error;
  }

  async function deleteAllWishes(month) {
    const { error } = await client.from("availability_wishes").delete().eq("month", month);
    if (error) throw error;
  }

  // ---------- НАСТРОЙКИ УВЕДОМЛЕНИЙ ----------
  async function getNotificationSettings() {
    const { data, error } = await client
      .from("notification_settings")
      .select("*")
      .eq("employee_id", currentEmployee.id)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async function saveNotificationSettings(fields) {
    const { error } = await client
      .from("notification_settings")
      .upsert({ employee_id: currentEmployee.id, ...fields });
    if (error) throw error;
  }

  // ---------- ОБУЧЕНИЕ (доступ выдаётся вручную, таблица training_access) ----------
  async function hasTrainingAccess() {
    const { data, error } = await client
      .from("training_access")
      .select("employee_id")
      .eq("employee_id", currentEmployee.id)
      .maybeSingle();
    if (error) throw error;
    return !!data;
  }

  // ---------- АВТОГРАФИК (только админы) ----------
  async function getAutoStaff() {
    const { data, error } = await client.from("auto_staff").select("*");
    if (error) throw error;
    return data || [];
  }
  // одна строка или сразу несколько (выбор пунктов для группы)
  async function saveAutoStaff(rows) {
    const updated_at = new Date().toISOString();
    const { error } = await client.from("auto_staff").upsert([].concat(rows).map((r) => ({ ...r, updated_at })));
    if (error) throw error;
  }
  async function getAutoPvz() {
    const { data, error } = await client.from("auto_pvz").select("*");
    if (error) throw error;
    return data || [];
  }
  async function saveAutoPvz(rows) {
    const updated_at = new Date().toISOString();
    const { error } = await client.from("auto_pvz").upsert(rows.map((r) => ({ ...r, updated_at })));
    if (error) throw error;
  }

  // черновик графика на месяц (month — "YYYY-MM-01")
  async function getAutoDraft(month) {
    const { data, error } = await client.from("auto_drafts").select("shifts, updated_at").eq("month", month).maybeSingle();
    if (error) throw error;
    return data;
  }
  async function saveAutoDraft(month, shifts) {
    const { error } = await client.from("auto_drafts").upsert({ month, shifts, updated_at: new Date().toISOString() });
    if (error) throw error;
  }
  async function deleteAutoDraft(month) {
    const { error } = await client.from("auto_drafts").delete().eq("month", month);
    if (error) throw error;
  }

  return {
    getAutoStaff, saveAutoStaff, getAutoPvz, saveAutoPvz, getAutoDraft, saveAutoDraft, deleteAutoDraft,
    hasTrainingAccess,
    login, getCurrentEmployee, isReady, sendFileToMe, sendBinaryToMe,
    getSyncLinks, addSyncLink, setSyncLinkEnabled, deleteSyncLink, runScheduleSync, sendScheduleCheck, getLatestScheduleCheck, getBroadcasts, deleteBroadcast, getPvzList, addPvz, updatePvz, deletePvz, getPayRules, addPayRule, updatePayRule, deletePayRule, getPaySettings, getShortDays, addPaySetting, updatePaySetting, deletePaySetting, bulkCreateFreeMonth,
    getShiftsForMonth, getPayouts, addPayout, deletePayouts, getShiftOverlaps, getUpcomingShifts, getShiftsOnDates, upsertShift, deleteShift, applySheetPlan,
    applyForShift, getMyPendingRequests, getPendingRequests, resolveRequest, markRequestApproved, rejectAllPendingRequests,
    getEmployees, getHelpChats, updateHelpChat, addEmployee, updateEmployee, deleteEmployee, hardDeleteEmployee, getEmployeeFullHistory,
    getAssignedShiftDates, addBonusFine, getBonusesFines, deleteBonusFine, getAllowances, addAllowance, updateAllowance, deleteAllowance, getAllowanceTypes, getPersonalRates, addPersonalRate, updatePersonalRate, deletePersonalRate, getAcceptance, upsertAcceptance, setAcceptanceStatus, setAcceptanceShares, deleteAcceptance, addAllowanceType, updateAllowanceType, deleteAllowanceType,
    getNotificationSettings, saveNotificationSettings,
    getWishMonth, setWishMonthEnabled, getWishes, saveWish, deleteWish, deleteAllWishes,
  };
})();
