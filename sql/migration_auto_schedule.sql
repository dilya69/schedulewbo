-- Автографик: настройки сотрудников и пунктов. Видят и правят только админы.
create table if not exists public.auto_staff (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  enabled boolean not null default true,
  full_count smallint check (full_count between 0 and 31),   -- полных смен в месяц, null = без ограничения
  full_exact boolean not null default false,                 -- true = ровно, false = не больше
  part_count smallint check (part_count between 0 and 31),
  part_exact boolean not null default false,
  priority smallint not null default 2 check (priority between 1 and 3), -- 1 высокий, 3 низкий
  district text,
  places jsonb not null default '{}'::jsonb,    -- {pvz_id: "good"|"no"}, нет ключа = «может»
  busy jsonb not null default '{}'::jsonb,      -- {день недели 1..7: {t:"no"} | {t:"range",from,to}}
  vacations jsonb not null default '[]'::jsonb, -- [{from,to}]
  updated_at timestamptz not null default now()
);
create table if not exists public.auto_pvz (
  pvz_id uuid primary key references public.pvz(id) on delete cascade,
  weekday_people smallint not null default 1 check (weekday_people between 0 and 10),
  weekend_people smallint not null default 1 check (weekend_people between 0 and 10),
  closed_dates date[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.auto_staff enable row level security;
alter table public.auto_pvz enable row level security;
drop policy if exists auto_staff_admin on public.auto_staff;
create policy auto_staff_admin on public.auto_staff for all to authenticated using (auth_is_admin()) with check (auth_is_admin());
drop policy if exists only_active on public.auto_staff;
create policy only_active on public.auto_staff as restrictive for all to authenticated using (auth_active()) with check (auth_active());
drop policy if exists auto_pvz_admin on public.auto_pvz;
create policy auto_pvz_admin on public.auto_pvz for all to authenticated using (auth_is_admin()) with check (auth_is_admin());
drop policy if exists only_active on public.auto_pvz;
create policy only_active on public.auto_pvz as restrictive for all to authenticated using (auth_active()) with check (auth_active());
