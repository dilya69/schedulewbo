-- Общие ставки оплаты (раньше зашиты в js/pay.js и send-monthly-report: 250/200 ₽/ч, порог 17:00, стажёры 2700/200).
-- Теперь живут в pay_settings с историей: запись действует для смен с даты valid_from, берётся самая поздняя не позже даты смены.
-- Базовая запись (valid_from = 2000-01-01) повторяет прежние значения, поэтому расчёт прошлых месяцев не меняется.
-- Читают все активные (сотрудник считает свою оплату), правит только админ.
-- Применено на проде 2026-12-19 (Supabase MCP); send-monthly-report задеплоен обёрткой на коммит 94c4503.

create table if not exists public.pay_settings (
  id             uuid primary key default gen_random_uuid(),
  valid_from     date not null,
  rate_early     numeric not null check (rate_early >= 0),      -- ₽/ч, смена началась до late_from
  rate_late      numeric not null check (rate_late >= 0),       -- ₽/ч, смена началась с late_from и позже
  late_from      smallint not null check (late_from between 0 and 23), -- час, с которого действует вечерняя ставка
  trainee_full   numeric not null check (trainee_full >= 0),    -- стажёр: полная смена (не больше суммы ПВЗ)
  trainee_hourly numeric not null check (trainee_hourly >= 0),  -- стажёр: остальные смены, ₽/ч
  created_at     timestamptz not null default now(),
  constraint pay_settings_valid_from_uq unique (valid_from)
);
comment on table public.pay_settings is 'Общие ставки оплаты с историей по датам (читает js/pay.js и send-monthly-report)';

alter table public.pay_settings enable row level security;
drop policy if exists only_active on public.pay_settings;
drop policy if exists ps_select on public.pay_settings;
drop policy if exists ps_write_admin on public.pay_settings;
create policy only_active on public.pay_settings as restrictive for all to authenticated using (auth_active()) with check (auth_active());
create policy ps_select on public.pay_settings for select to authenticated using (true);
create policy ps_write_admin on public.pay_settings for all to authenticated using (auth_is_admin()) with check (auth_is_admin());

-- Базовая запись = прежние значения из кода
insert into public.pay_settings (valid_from, rate_early, rate_late, late_from, trainee_full, trainee_hourly)
values (date '2000-01-01', 250, 200, 17, 2700, 200)
on conflict (valid_from) do nothing;
