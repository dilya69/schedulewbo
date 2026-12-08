-- notify-event принимает запросы только от триггера базы (с тем же секретом, что и cron).
-- Порядок: сначала этот SQL, потом деплой notify-event (так уведомления не прерываются).

-- security definer: заявку создаёт сотрудник, а bot_secrets ему недоступна.
create or replace function public.notify_shift_request_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ev text;
begin
  if tg_op = 'INSERT' then
    ev := 'new_request';
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status in ('approved', 'rejected') then
    ev := 'resolved';
  else
    return new;
  end if;

  perform net.http_post(
    url := 'https://gwkurcwggttztchmhvzy.functions.supabase.co/notify-event',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select value from public.bot_secrets where key = 'cron')),
    body := jsonb_build_object('event', ev, 'shift_request_id', new.id)
  );
  return new;
end;
$$;

-- Замечания Supabase Advisors: триггерные функции не должны вызываться через API,
-- auth_active нужна только вошедшим, search_path фиксируем.
revoke execute on function public.notify_shift_request_event() from public, anon, authenticated;
revoke execute on function public.set_trainee_from_on_shift() from public, anon, authenticated;
revoke execute on function public.auth_active() from public, anon;
grant execute on function public.auth_active() to authenticated;
alter function public.set_trainee_from_on_employee() set search_path = public;
alter function public.force_push_enabled() set search_path = public;
