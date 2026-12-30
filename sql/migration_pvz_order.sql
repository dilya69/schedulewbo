-- Порядок пунктов по адресам: пункты одного адреса идут рядом (сначала WB, потом Ozon).
-- sort_order читают приложение, админка, бот и объявления.
update public.pvz p set sort_order = v.n
from (values
  ('Серебрянка WB', 10), ('Серебрянка Ozon', 20),
  ('Ярославский 1 WB', 30), ('Ярославский 1 Ozon', 40),
  ('Ярославский 4 WB', 50), ('Ярославский 4 Ozon', 60),
  ('Тургенева WB', 70), ('Тургенева Ozon', 80),
  ('Некрасовский WB', 90), ('Некрасовский Ozon', 100)
) as v(name, n)
where p.name = v.name;

-- Новый пункт без номера встаёт в конец списка, а не в начало (по умолчанию был 0).
create or replace function public.pvz_set_sort_order() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(new.sort_order, 0) = 0 then
    select coalesce(max(sort_order), 0) + 10 into new.sort_order from public.pvz;
  end if;
  return new;
end $$;

drop trigger if exists pvz_sort_order on public.pvz;
create trigger pvz_sort_order before insert on public.pvz
  for each row execute function public.pvz_set_sort_order();
