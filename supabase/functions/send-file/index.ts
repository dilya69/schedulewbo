// supabase/functions/send-file/index.ts
//
// Принимает файл от фронтенда (CSV текстом или .xlsx в base64) и отправляет документом
// в Telegram-чат текущего пользователя через Bot API. Так надёжнее,
// чем <a download> — в WebView Telegram обычное скачивание часто не работает.
//
// Кто получатель — определяется НЕ из тела запроса, а из JWT, который
// выдала функция telegram-auth (чтобы нельзя было прислать файл кому-то ещё).
//
// Кодировка файла — UTF-16LE с BOM (а не UTF-8). Это "родной" юникод-формат
// самого Excel (тот же, что получается при "Сохранить как → Юникод текст"),
// и именно с ним Excel надёжно распознаёт кириллицу на любой версии,
// включая мобильную — в отличие от UTF-8, который часть Excel-клиентов
// ошибочно читает как Windows-1251 (кракозябры), даже если в файле есть
// BOM-метка UTF-8.

import { verify as verifyJwt } from "https://deno.land/x/djwt@v3.0.2/mod.ts";

const BOT_TOKEN = Deno.env.get("BOT_TOKEN")!;
const JWT_SECRET = Deno.env.get("APP_JWT_SECRET")!;
const API = `https://api.telegram.org/bot${BOT_TOKEN}`;

const hmacKeyPromise = crypto.subtle.importKey(
  "raw",
  new TextEncoder().encode(JWT_SECRET),
  { name: "HMAC", hash: "SHA-256" },
  false,
  ["sign", "verify"]
);

// строка (JS-строка — это уже UTF-16 code units) -> байты UTF-16LE с BOM
function toUtf16LEBytes(str: string): Uint8Array {
  const buf = new Uint8Array(2 + str.length * 2);
  buf[0] = 0xff; // BOM: FF FE
  buf[1] = 0xfe;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    buf[2 + i * 2] = code & 0xff;
    buf[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return buf;
}

Deno.serve(async (req) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) {
      return new Response(JSON.stringify({ error: "Требуется авторизация" }), { status: 401, headers: cors });
    }

    const key = await hmacKeyPromise;
    let payload: Record<string, unknown>;
    try {
      payload = await verifyJwt(token, key) as Record<string, unknown>;
    } catch {
      return new Response(JSON.stringify({ error: "Недействительный токен" }), { status: 401, headers: cors });
    }

    const tgId = payload.tg_id as number;
    const { filename, content, base64 } = await req.json();
    if (!filename || (content === undefined && !base64)) {
      return new Response(JSON.stringify({ error: "filename и content или base64 обязательны" }), { status: 400, headers: cors });
    }

    const form = new FormData();
    form.append("chat_id", String(tgId));
    const blob = base64
      ? new Blob([Uint8Array.from(atob(String(base64)), (c) => c.charCodeAt(0))], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
      : new Blob([toUtf16LEBytes(String(content))], { type: "text/csv;charset=utf-16le" });
    form.append("document", blob, filename);
    form.append("caption", `📄 ${filename}`);

    const res = await fetch(`${API}/sendDocument`, { method: "POST", body: form });
    const body = await res.json();
    if (!body.ok) {
      return new Response(JSON.stringify({ error: body.description || "Telegram API вернул ошибку" }), { status: 502, headers: cors });
    }

    return new Response(JSON.stringify({ ok: true }), { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: cors });
  }
});
