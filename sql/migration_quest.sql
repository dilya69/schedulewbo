-- Квест «Посылка». Тексты загадок и ответы здесь НЕ лежат (репозиторий публичный):
-- они добавляются отдельным скриптом только в базу. Напрямую таблицы никто не читает — только через функции.
create table if not exists public.quest_steps (
  step int primary key,
  open_at timestamptz not null,
  riddle text,                       -- null = приветствие без загадки
  answer text,
  word text,
  hint text,
  spot text not null,                -- где лежит коробка: calendar | under | shifts | staff | profile
  needs_release boolean not null default false
);
create table if not exists public.quest_players (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  is_player boolean not null default true,
  is_organizer boolean not null default false,
  is_tester boolean not null default false,  -- проверка: без дат, можно начать заново
  solved int not null default 0,     -- сколько шагов пройдено
  tries int not null default 0,      -- ошибки на текущем шаге
  finished boolean not null default false
);
create table if not exists public.quest_settings (
  id int primary key default 1 check (id = 1),
  phrase text not null,
  released boolean not null default false
);
alter table public.quest_steps enable row level security;
alter table public.quest_players enable row level security;
alter table public.quest_settings enable row level security;
revoke all on public.quest_steps, public.quest_players, public.quest_settings from anon, authenticated;

create or replace function public.quest_norm(t text) returns text language sql immutable as $$
  select regexp_replace(translate(lower(coalesce(t,'')), 'ёЁ', 'ее'), '[^а-яa-z0-9]', '', 'g')
$$;

create or replace function public.quest_me() returns public.quest_players
language sql stable security definer set search_path = public as $$
  select * from quest_players where employee_id = auth_employee_id() and auth_active()
$$;

create or replace function public.quest_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p quest_players; s quest_steps; cfg quest_settings; total int; res jsonb;
begin
  p := quest_me();
  if p.employee_id is null then return null; end if;
  select * into cfg from quest_settings where id = 1;
  select count(*) into total from quest_steps;
  res := jsonb_build_object('player', p.is_player, 'organizer', p.is_organizer, 'tester', p.is_tester);

  if p.is_player then
    res := res || jsonb_build_object('finished', p.finished,
      'words', coalesce((select jsonb_agg(word order by md5(word)) from quest_steps
                          where step < p.solved and word is not null), '[]'::jsonb),
      'assemble', p.solved >= total and not p.finished);
    if p.finished then res := res || jsonb_build_object('phrase', cfg.phrase); end if;
    select * into s from quest_steps where step = p.solved;
    if found and (p.is_tester or now() >= s.open_at) then
      if s.needs_release and not cfg.released and not p.is_tester then
        res := res || jsonb_build_object('waiting', true, 'spot', s.spot);
      else
        res := res || jsonb_build_object('box', jsonb_build_object(
          'step', s.step, 'spot', s.spot, 'riddle', s.riddle,
          'hint', case when p.tries >= 3 then s.hint end,
          'half', case when p.tries >= 7 then left(s.word, ceil(length(s.word) / 2.0)::int) end));
      end if;
    elsif p.solved >= total then
      res := res || jsonb_build_object('spot', 'calendar');
    end if;
  end if;

  if p.is_organizer then
    res := res || jsonb_build_object('panel', jsonb_build_object(
      'released', cfg.released,
      'canRelease', not cfg.released and now() >= (select max(open_at) from quest_steps where needs_release),
      'total', total,
      'players', coalesce((select jsonb_agg(jsonb_build_object(
                   'name', coalesce(e.real_name, e.full_name), 'solved', q.solved, 'finished', q.finished))
                 from quest_players q join employees e on e.id = q.employee_id where q.is_player), '[]'::jsonb)));
  end if;
  return res;
end $$;

-- ответ на загадку (для приветствия p_answer не важен). Попыток сколько угодно.
-- Прогресс у игроков общий (проверяющий идёт отдельно).
create or replace function public.quest_answer(p_step int, p_answer text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p quest_players; s quest_steps; total int;
begin
  p := quest_me();
  if p.employee_id is null or not p.is_player then raise exception 'нет доступа'; end if;
  -- блокируем всех игроков разом, чтобы два ответа не засчитались дважды
  perform 1 from quest_players where is_player order by employee_id for update;
  select * into p from quest_players where employee_id = p.employee_id;
  select * into s from quest_steps where step = p.solved;
  if not found or s.step <> p_step or (not p.is_tester and (now() < s.open_at
     or (s.needs_release and not (select released from quest_settings where id = 1)))) then
    return jsonb_build_object('ok', false, 'stale', true);
  end if;
  if s.answer is not null and quest_norm(s.answer) <> quest_norm(p_answer) then
    update quest_players set tries = tries + 1
     where employee_id = p.employee_id or (not p.is_tester and is_player and not is_tester);
    return jsonb_build_object('ok', false);
  end if;
  update quest_players set solved = p.solved + 1, tries = 0
   where employee_id = p.employee_id or (not p.is_tester and is_player and not is_tester);
  select count(*) into total from quest_steps;
  return jsonb_build_object('ok', true, 'word', s.word, 'last', s.step = total - 1);
end $$;

create or replace function public.quest_assemble(p_phrase text) returns boolean
language plpgsql security definer set search_path = public as $$
declare p quest_players;
begin
  p := quest_me();
  if p.employee_id is null or not p.is_player or p.solved < (select count(*) from quest_steps) then return false; end if;
  if quest_norm(p_phrase) <> quest_norm((select phrase from quest_settings where id = 1)) then return false; end if;
  update quest_players set finished = true
   where employee_id = p.employee_id or (not p.is_tester and is_player and not is_tester);
  return true;
end $$;

create or replace function public.quest_release() returns boolean
language plpgsql security definer set search_path = public as $$
declare p quest_players;
begin
  p := quest_me();
  if p.employee_id is null or not p.is_organizer then raise exception 'нет доступа'; end if;
  if now() < (select max(open_at) from quest_steps where needs_release) then return false; end if;
  update quest_settings set released = true where id = 1;
  return true;
end $$;

create or replace function public.quest_reset() returns boolean
language plpgsql security definer set search_path = public as $$
declare p quest_players;
begin
  p := quest_me();
  if p.employee_id is null or not p.is_tester then raise exception 'нет доступа'; end if;
  update quest_players set solved = 0, tries = 0, finished = false where employee_id = p.employee_id;
  return true;
end $$;

revoke execute on function public.quest_reset() from public, anon;
grant execute on function public.quest_reset() to authenticated;

revoke execute on function public.quest_me(), public.quest_state(), public.quest_answer(int, text),
  public.quest_assemble(text), public.quest_release() from public, anon;
revoke execute on function public.quest_me() from authenticated;
grant execute on function public.quest_state(), public.quest_answer(int, text),
  public.quest_assemble(text), public.quest_release() to authenticated;
