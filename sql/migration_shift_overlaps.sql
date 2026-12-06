-- Пересечения смен: один человек в одно время на разных ПВЗ.
-- Единственный источник правды: эту функцию вызывают бот (sync-schedule), админка и мини-приложение.
-- Смены «на N часов» (duration_minutes) и смены без сотрудника не считаются: у них нет точного времени / человека.
-- security invoker: права решает RLS таблицы shifts (читать могут все вошедшие), service_role (бот) обходит RLS.

create or replace function public.shift_overlaps(p_from date default current_date, p_to date default null)
returns table (
  a_id uuid, b_id uuid,
  employee_id uuid, employee_name text, shift_date date,
  a_pvz_id uuid, a_pvz text, a_start time, a_end time,
  b_pvz_id uuid, b_pvz text, b_start time, b_end time
)
language sql
stable
security invoker
set search_path = public
as $$
  select a.id, b.id,
         e.id, e.full_name, a.shift_date,
         pa.id, pa.name, a.start_time, a.end_time,
         pb.id, pb.name, b.start_time, b.end_time
  from shifts a
  join shifts b
    on b.employee_id = a.employee_id
   and b.shift_date = a.shift_date
   and b.id > a.id
   and b.pvz_id <> a.pvz_id
   and a.start_time < b.end_time
   and b.start_time < a.end_time
  join employees e on e.id = a.employee_id
  join pvz pa on pa.id = a.pvz_id
  join pvz pb on pb.id = b.pvz_id
  where a.employee_id is not null
    and a.duration_minutes is null
    and b.duration_minutes is null
    and a.shift_date >= p_from
    and (p_to is null or a.shift_date <= p_to)
  order by a.shift_date, e.full_name;
$$;

revoke all on function public.shift_overlaps(date, date) from public, anon;
grant execute on function public.shift_overlaps(date, date) to authenticated, service_role;
