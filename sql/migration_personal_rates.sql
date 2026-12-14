-- Личные фиксированные суммы сотрудника (employee_pay_rules).
-- Отдельная таблица, а не строки pvz_pay_rules: ту таблицу читает любой сотрудник, а личные ставки конфиденциальны.
-- Видят: админы и сам сотрудник (только свои строки). Пишут только админы.
-- Правило сильнее общего правила ПВЗ на тот же промежуток; стажёров, как и общие правила, не касается.
-- Первый случай: Лера — смена 9–17 на WB (раньше приходит, раскладывает склад) = 2500 вместо 2200.

-- откат первой версии (личные строки в pvz_pay_rules)
delete from public.pvz_pay_rules where employee_id is not null;
drop index if exists public.pvz_pay_rules_uq;
alter table public.pvz_pay_rules drop column if exists employee_id;
create unique index if not exists pvz_pay_rules_uq
  on public.pvz_pay_rules (pvz_id, start_time, end_time, valid_from) where rate_type = 'fixed';

create table if not exists public.employee_pay_rules (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  pvz_id      uuid not null references public.pvz(id) on delete cascade,
  start_time  time not null,
  end_time    time not null,
  amount      numeric not null check (amount >= 0),
  valid_from  date not null default date '2026-11-01',
  label       text,
  created_at  timestamptz not null default now()
);
create unique index if not exists employee_pay_rules_uq on public.employee_pay_rules (employee_id, pvz_id, start_time, end_time, valid_from);
create index if not exists employee_pay_rules_emp_idx on public.employee_pay_rules (employee_id);

alter table public.employee_pay_rules enable row level security;
create policy only_active on public.employee_pay_rules as restrictive for all to authenticated using (auth_active()) with check (auth_active());
create policy epr_select on public.employee_pay_rules for select to authenticated using (auth_is_admin() or employee_id = auth_employee_id());
create policy epr_write_admin on public.employee_pay_rules for all to authenticated using (auth_is_admin()) with check (auth_is_admin());

insert into public.employee_pay_rules (employee_id, pvz_id, start_time, end_time, amount, label)
select e.id, p.id, '09:00', '17:00', 2500, 'Личная ставка'
from public.employees e, public.pvz p
where e.full_name = 'Лера' and p.name in ('Некрасовский WB', 'Серебрянка WB', 'Ярославский 4 WB')
on conflict do nothing;
