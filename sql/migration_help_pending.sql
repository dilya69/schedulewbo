-- /help без пункта: бот спрашивает «Уточните пункт», а запрос ждёт ответа здесь (не дольше суток).
create table if not exists public.help_pending (
  chat_id bigint not null,
  ask_message_id bigint not null,       -- сообщение бота с вопросом, на него отвечают
  request jsonb not null,               -- черновик запроса помощи (HelpDraft)
  created_at timestamptz not null default now(),
  primary key (chat_id, ask_message_id)
);
-- политик нет намеренно: читает и пишет только service role
alter table public.help_pending enable row level security;
