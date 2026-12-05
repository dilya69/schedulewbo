-- Кому слать сообщения об ошибках автоимпорта графика (замечания по сменам идут всем админам).
-- Если список пуст, ошибки тоже получают все активные админы.
create table if not exists public.schedule_sync_alert_recipients (
  employee_id uuid primary key references public.employees(id) on delete cascade
);
comment on table public.schedule_sync_alert_recipients is 'Получатели сообщений об ошибках автоимпорта. Пусто = все админы';
-- политик нет намеренно: читает и пишет только service role
alter table public.schedule_sync_alert_recipients enable row level security;

insert into public.schedule_sync_alert_recipients (employee_id)
select id from public.employees where lower(tg_username) = 'justaman_69'
on conflict do nothing;
