-- Админ вносит и правит пожелания за сотрудника (тот прислал их в личку),
-- в том числе когда приём пожеланий выключен.
create policy wishes_insert_admin on availability_wishes
  for insert with check (auth_is_admin());

create policy wishes_update_admin on availability_wishes
  for update using (auth_is_admin()) with check (auth_is_admin());
