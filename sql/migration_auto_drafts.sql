-- Автографик: черновик графика на месяц (до одобрения в shifts не попадает). Только админы.
create table if not exists public.auto_drafts (
  month date primary key,
  shifts jsonb not null default '[]'::jsonb,  -- [{pvz_id, date, employee_id|null, start, end}]
  updated_at timestamptz not null default now()
);
alter table public.auto_drafts enable row level security;
drop policy if exists auto_drafts_admin on public.auto_drafts;
create policy auto_drafts_admin on public.auto_drafts for all to authenticated using (auth_is_admin()) with check (auth_is_admin());
drop policy if exists only_active on public.auto_drafts;
create policy only_active on public.auto_drafts as restrictive for all to authenticated using (auth_active()) with check (auth_active());
