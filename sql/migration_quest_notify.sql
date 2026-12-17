-- Квест «Посылка»: уведомления в боте (шлёт send-reminders в 10:00 и 22:00 мск)
alter table public.quest_players
  add column if not exists notify boolean not null default false,  -- кому писать
  add column if not exists notified text;                          -- последняя отправка: «дата am|pm»
