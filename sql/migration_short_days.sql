-- Сокращённые дни: в эту дату все ПВЗ закрываются раньше. Влияет только на то, что видят люди
-- (приложение, бот, напоминания). Смены и расчёт зарплаты не меняются: платим как обычно.
create table if not exists public.short_days (
  day        date primary key,
  close_time time not null,
  created_at timestamptz not null default now()
);
comment on table public.short_days is 'Дни с ранним закрытием всех ПВЗ (только отображение, на оплату не влияет)';

alter table public.short_days enable row level security;
drop policy if exists only_active on public.short_days;
drop policy if exists sd_select on public.short_days;
drop policy if exists sd_write_admin on public.short_days;
create policy only_active on public.short_days as restrictive for all to authenticated using (auth_active()) with check (auth_active());
create policy sd_select on public.short_days for select to authenticated using (true);
create policy sd_write_admin on public.short_days for all to authenticated using (auth_is_admin()) with check (auth_is_admin());

insert into public.short_days (day, close_time) values (date '2026-12-31', '19:00')
on conflict (day) do update set close_time = excluded.close_time;
