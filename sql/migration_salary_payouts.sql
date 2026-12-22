-- Учёт выданной зарплаты («Когда выдать»). Одна строка — одна передача денег за день зарплаты payday.
-- Доплата (после выдачи добавилась приёмка или бонус) — отдельная строка.
create table if not exists public.salary_payouts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  payday date not null,                                  -- 15-е или последний день месяца
  amount numeric not null check (amount > 0),
  paid_before numeric not null default 0,                -- сколько было выдано до этой строки
  paid_by uuid default public.auth_employee_id() references public.employees(id) on delete set null,
  paid_at timestamptz not null default now(),
  -- два админа со старых экранов не отметят одну и ту же выдачу дважды
  unique (employee_id, payday, paid_before)
);
create index if not exists salary_payouts_payday_idx on public.salary_payouts(payday);
create index if not exists salary_payouts_paid_by_idx on public.salary_payouts(paid_by);
alter table public.salary_payouts enable row level security;

-- это деньги: читать и писать могут только админы
drop policy if exists sp_admin on public.salary_payouts;
create policy sp_admin on public.salary_payouts
  for all to authenticated using (public.auth_is_admin()) with check (public.auth_is_admin());
