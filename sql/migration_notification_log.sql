-- Журнал отправленных напоминаний (функция send-reminders): защита от дублей и досылка
-- после пропущенного запуска крона. Пишет и читает только service role, поэтому политик нет.
create table if not exists public.notification_log (
  employee_id uuid not null references public.employees(id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (employee_id, key)
);
alter table public.notification_log enable row level security;
revoke all on public.notification_log from anon, authenticated;
create index if not exists notification_log_sent_at_idx on public.notification_log (sent_at);

select cron.schedule('purge-notification-log', '30 3 * * *',
  $$delete from public.notification_log where sent_at < now() - interval '45 days'$$);
