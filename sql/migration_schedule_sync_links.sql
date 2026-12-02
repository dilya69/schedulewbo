-- Несколько ссылок на график (автоимпорт). Таблица schedule_sync_links.
-- Восстановлено 2026-12-02 по живой базе: на проекте уже применено, повторно запускать не нужно.
-- Файл нужен для справки и для установки с нуля (старая одиночная таблица schedule_sync осталась, но функция её больше не читает).
-- Читает и пишет: edge-функция sync-schedule (на проде под именем dynamic-endpoint) и раздел «Автоимпорт» в приложении.

create table if not exists public.schedule_sync_links (
  id           uuid primary key default gen_random_uuid(),
  url          text not null,
  enabled      boolean not null default true,
  last_month   text,
  last_run_at  timestamptz,
  last_status  text,
  last_message text,
  last_alert   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index if not exists schedule_sync_links_url_uq on public.schedule_sync_links (url);

-- Проверка ссылки, лимит 6 штук, сброс «последней тревоги» при смене адреса
create or replace function public.schedule_sync_links_before_write()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  new.url := btrim(new.url);
  if new.url is null or new.url = '' then
    raise exception 'Вставьте ссылку на файл';
  end if;
  if new.url !~* '^https://(disk\.yandex\.[a-z]+|yadi\.sk|1drv\.ms|onedrive\.live\.com|photos\.onedrive\.com|[a-z0-9.-]+\.sharepoint\.(com|de|cn))/' then
    raise exception 'Ссылка должна вести на Яндекс Диск, OneDrive или SharePoint';
  end if;
  if tg_op = 'INSERT' then
    if (select count(*) from public.schedule_sync_links) >= 6 then
      raise exception 'Можно добавить не больше 6 ссылок: удалите старые';
    end if;
  elsif new.url is distinct from old.url then
    new.last_alert := null;
  end if;
  new.updated_at := now();
  return new;
end; $$;

drop trigger if exists trg_schedule_sync_links_before_write on public.schedule_sync_links;
create trigger trg_schedule_sync_links_before_write
  before insert or update on public.schedule_sync_links
  for each row execute function public.schedule_sync_links_before_write();

alter table public.schedule_sync_links enable row level security;

drop policy if exists only_active on public.schedule_sync_links;
create policy only_active on public.schedule_sync_links
  for all to authenticated using (auth_active()) with check (auth_active());

drop policy if exists schedule_sync_links_admin_select on public.schedule_sync_links;
create policy schedule_sync_links_admin_select on public.schedule_sync_links
  for select to authenticated using (auth_is_admin());

drop policy if exists schedule_sync_links_admin_insert on public.schedule_sync_links;
create policy schedule_sync_links_admin_insert on public.schedule_sync_links
  for insert to authenticated with check (auth_is_admin());

drop policy if exists schedule_sync_links_admin_update on public.schedule_sync_links;
create policy schedule_sync_links_admin_update on public.schedule_sync_links
  for update to authenticated using (auth_is_admin()) with check (auth_is_admin());

drop policy if exists schedule_sync_links_admin_delete on public.schedule_sync_links;
create policy schedule_sync_links_admin_delete on public.schedule_sync_links
  for delete to authenticated using (auth_is_admin());

-- Клиент (authenticated) пишет только url и enabled; статусы проставляет функция через service role.
revoke all on public.schedule_sync_links from anon, authenticated;
grant select on public.schedule_sync_links to authenticated;
grant insert (url, enabled), update (url, enabled) on public.schedule_sync_links to authenticated;
grant delete on public.schedule_sync_links to authenticated;
