-- FLOWY: secure self-service business deletion.
create or replace function public.delete_business_for_current_user(p_business_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Debés iniciar sesión para eliminar un comercio.'; end if;
  if not exists (select 1 from public.business_members bm where bm.business_id=p_business_id and bm.user_id=auth.uid()) then
    raise exception 'No tenés permisos para eliminar este comercio.';
  end if;
  delete from public.businesses where id=p_business_id;
  if not found then raise exception 'No se encontró el comercio.'; end if;
end;
$$;
revoke all on function public.delete_business_for_current_user(uuid) from public;
grant execute on function public.delete_business_for_current_user(uuid) to authenticated;
