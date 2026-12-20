-- FLOWY: secure self-service business name updates.
create or replace function public.update_business_name_for_current_user(
  p_business_id uuid,
  p_business_name text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_business_name, ''));
begin
  if auth.uid() is null then
    raise exception 'Debés iniciar sesión para modificar el comercio.';
  end if;

  if length(v_name) < 2 or length(v_name) > 100 then
    raise exception 'El nombre del comercio debe tener entre 2 y 100 caracteres.';
  end if;

  if not exists (
    select 1
    from public.business_members bm
    where bm.business_id = p_business_id
      and bm.user_id = auth.uid()
  ) then
    raise exception 'No tenés permisos para modificar este comercio.';
  end if;

  update public.businesses
  set name = v_name
  where id = p_business_id;

  if not found then
    raise exception 'No se encontró el comercio.';
  end if;
end;
$$;

revoke all on function public.update_business_name_for_current_user(uuid, text) from public;
grant execute on function public.update_business_name_for_current_user(uuid, text) to authenticated;
