-- VENTA FLOW · Auth + first business onboarding
-- Run once in Supabase SQL Editor after applying supabase/schema.sql.

create or replace function public.create_business_for_current_user(p_business_name text)
returns table(id uuid, name text, slug text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_name text := trim(coalesce(p_business_name, ''));
  v_slug text;
  v_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if length(v_name) < 2 or length(v_name) > 80 then
    raise exception 'Business name must contain between 2 and 80 characters';
  end if;

  if exists (select 1 from public.business_members where user_id = v_user_id) then
    raise exception 'This user already belongs to a business';
  end if;

  v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  if v_slug = '' then
    v_slug := 'comercio';
  end if;

  if exists (select 1 from public.businesses b where b.slug = v_slug) then
    v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  end if;

  insert into public.businesses(name, slug)
  values (v_name, v_slug)
  returning businesses.id into v_id;

  insert into public.business_members(business_id, user_id, role)
  values (v_id, v_user_id, 'owner');

  return query select b.id, b.name, b.slug
  from public.businesses b
  where b.id = v_id;
end;
$$;

revoke all on function public.create_business_for_current_user(text) from public, anon;
grant execute on function public.create_business_for_current_user(text) to authenticated;
