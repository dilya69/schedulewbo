-- Квест «Посылка» свёрнут после корпоратива (2026-12-27). Прогресс сохранён.
update public.quest_players set is_player = false, is_organizer = false, is_tester = false, notify = false;
