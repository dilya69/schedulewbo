-- Увольнение с хранением данных до конца месяца + доступ по рабочему чату.
-- Выполнять целиком, ДО пуша приложения (оно читает новые колонки).

alter table public.employees add column if not exists terminated_at timestamptz;
alter table public.employees add column if not exists delete_after date;
grant select (terminated_at, delete_after) on public.employees to authenticated;

alter table public.help_chats add column if not exists access_on boolean not null default false;

-- вернули доступ (кнопкой, правкой карточки или возвращением в чат) — увольнение отменяется
create or replace function public.employees_clear_termination()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.is_active then
    new.terminated_at := null;
    new.delete_after := null;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_employees_clear_termination on public.employees;
create trigger trg_employees_clear_termination before update on public.employees
  for each row execute function public.employees_clear_termination();

-- уволенных (пока не удалены) все видят в графике по имени
drop policy if exists employees_select_terminated on public.employees;
create policy employees_select_terminated on public.employees
  for select to authenticated using (terminated_at is not null);

-- доступ закрывается сразу, даже если у человека остался выданный раньше токен (живёт 7 дней)
create or replace function public.auth_active()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from employees where id = auth_employee_id() and is_active)
$$;
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and rowsecurity loop
    execute format('drop policy if exists only_active on public.%I', t.tablename);
    execute format('create policy only_active on public.%I as restrictive for all to authenticated using (public.auth_active()) with check (public.auth_active())', t.tablename);
  end loop;
end $$;

-- 1-го числа удаляем уволенных, у которых подошёл срок
create or replace function public.purge_terminated_employees()
returns void language plpgsql security definer set search_path = public as $$
begin
  update bonuses_fines set created_by = null
   where created_by in (select id from employees where terminated_at is not null and delete_after <= current_date);
  delete from employees where terminated_at is not null and not is_active and delete_after <= current_date;
end;
$$;
revoke execute on function public.purge_terminated_employees() from public, anon, authenticated;
select cron.schedule('purge-terminated-employees', '5 3 1 * *', 'select public.purge_terminated_employees();');
