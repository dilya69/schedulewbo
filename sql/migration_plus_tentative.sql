-- «Имя+» и «Имя?» в графике.
--   plus            у записи стоит «+» (в зарплате показываем плюсики с датами)
--   no_time         «Имя+» без времени: человек добавлен, смена как смена не оплачивается
--   status=tentative «Имя?»: ждём отмашки, не оплачивается
--   confirm_*       какие уведомления о смене под вопросом уже ушли и что ответил сотрудник
alter table public.shifts
  add column if not exists plus boolean not null default false,
  add column if not exists no_time boolean not null default false,
  add column if not exists confirm_stage smallint not null default 0,
  add column if not exists confirm_answer text check (confirm_answer in ('yes','no')),
  add column if not exists confirm_answered_at timestamptz;

alter table public.shifts drop constraint if exists shifts_status_check;
alter table public.shifts add constraint shifts_status_check
  check (status in ('free','assigned','pending','confirmed','tentative'));

create or replace function public.shifts_flags() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if new.employee_id is null then
    new.plus := false; new.no_time := false;
    if new.status = 'tentative' then new.status := 'free'; end if;
  end if;
  if tg_op = 'UPDATE' then
    -- админ задал время вручную: запись больше не «без времени»
    if old.no_time and new.no_time and (new.start_time, new.end_time) is distinct from (old.start_time, old.end_time) then
      new.no_time := false;
    end if;
    -- что-то в смене поменялось: спрашиваем заново
    if (new.employee_id, new.shift_date, new.start_time, new.end_time, new.status)
       is distinct from (old.employee_id, old.shift_date, old.start_time, old.end_time, old.status) then
      new.confirm_stage := 0; new.confirm_answer := null; new.confirm_answered_at := null;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_shifts_flags on public.shifts;
create trigger trg_shifts_flags before insert or update on public.shifts
  for each row execute function public.shifts_flags();

-- неподтверждённая смена не начинает стажировку
drop trigger if exists trg_trainee_shift on public.shifts;
create trigger trg_trainee_shift after insert or update of employee_id, shift_date, status on public.shifts
  for each row when (new.status <> 'tentative') execute function public.set_trainee_from_on_shift();

-- пересечения: записи без времени и под вопросом не считаем
create or replace function public.shift_overlaps(p_from date default current_date, p_to date default null::date)
returns table(a_id uuid, b_id uuid, employee_id uuid, employee_name text, shift_date date, a_pvz_id uuid, a_pvz text, a_start time, a_end time, b_pvz_id uuid, b_pvz text, b_start time, b_end time)
language sql stable set search_path to 'public' as $$
  select a.id, b.id, e.id, e.full_name, a.shift_date,
         pa.id, pa.name, a.start_time, a.end_time,
         pb.id, pb.name, b.start_time, b.end_time
  from shifts a
  join shifts b on b.employee_id = a.employee_id and b.shift_date = a.shift_date and b.id > a.id
   and b.pvz_id <> a.pvz_id and a.start_time < b.end_time and b.start_time < a.end_time
  join employees e on e.id = a.employee_id
  join pvz pa on pa.id = a.pvz_id
  join pvz pb on pb.id = b.pvz_id
  where a.employee_id is not null
    and a.duration_minutes is null and b.duration_minutes is null
    and not a.no_time and not b.no_time
    and a.status <> 'tentative' and b.status <> 'tentative'
    and a.shift_date >= p_from and (p_to is null or a.shift_date <= p_to)
  order by a.shift_date, e.full_name;
$$;
