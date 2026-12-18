-- FLOWY · Normalize buyer-profile values before merging.
-- Apply manually in Supabase SQL Editor after merging this PR.

create or replace function public.normalize_flowy_buyer_profile(p_profile jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_result jsonb := coalesce(p_profile, '{}'::jsonb);
  v_key text;
  v_values jsonb;
begin
  if jsonb_typeof(v_result) <> 'object' then
    return '{}'::jsonb;
  end if;

  for v_key in select key from jsonb_each(v_result)
  loop
    if v_key not in ('products','brands','models','sports','colors','sizes','categories','budgets','purchase_intents','quantities')
       or jsonb_typeof(v_result -> v_key) <> 'array' then
      continue;
    end if;

    select coalesce(jsonb_agg(to_jsonb(display_value) order by first_seen), '[]'::jsonb)
      into v_values
    from (
      select
        min(ord) as first_seen,
        case
          when v_key = 'colors' then
            case lower(clean_value)
              when 'negro' then 'Negro' when 'negra' then 'Negro'
              when 'blanco' then 'Blanco' when 'blanca' then 'Blanco'
              when 'rojo' then 'Rojo' when 'roja' then 'Rojo'
              when 'azul' then 'Azul' when 'azules' then 'Azul'
              when 'verde' then 'Verde' when 'verdes' then 'Verde'
              when 'gris' then 'Gris' when 'grises' then 'Gris'
              when 'amarillo' then 'Amarillo' when 'amarilla' then 'Amarillo'
              when 'rosa' then 'Rosa' when 'violeta' then 'Violeta'
              when 'bordo' then 'Bordó'
              else clean_value
            end
          when v_key = 'brands' then initcap(clean_value)
          else clean_value
        end as display_value,
        lower(clean_value) as dedupe_key
      from (
        select
          ord,
          btrim(regexp_replace(value, '[[:punct:]]+$', ''), E' \\t\\n\\r') as clean_value
        from jsonb_array_elements_text(v_result -> v_key) with ordinality as item(value, ord)
      ) cleaned
      where clean_value <> ''
      group by lower(clean_value),
        case
          when v_key = 'colors' then
            case lower(clean_value)
              when 'negro' then 'Negro' when 'negra' then 'Negro'
              when 'blanco' then 'Blanco' when 'blanca' then 'Blanco'
              when 'rojo' then 'Rojo' when 'roja' then 'Rojo'
              when 'azul' then 'Azul' when 'azules' then 'Azul'
              when 'verde' then 'Verde' when 'verdes' then 'Verde'
              when 'gris' then 'Gris' when 'grises' then 'Gris'
              when 'amarillo' then 'Amarillo' when 'amarilla' then 'Amarillo'
              when 'rosa' then 'Rosa' when 'violeta' then 'Violeta'
              when 'bordo' then 'Bordó'
              else clean_value
            end
          when v_key = 'brands' then initcap(clean_value)
          else clean_value
        end
    ) normalized;

    v_result := jsonb_set(v_result, array[v_key], v_values, true);
  end loop;
  return v_result;
end;
$$;

-- Repair profiles already stored with case/punctuation duplicates.
update public.customers
set buyer_profile = public.normalize_flowy_buyer_profile(buyer_profile),
    updated_at = now()
where buyer_profile <> public.normalize_flowy_buyer_profile(buyer_profile);

update public.opportunities
set buyer_profile = public.normalize_flowy_buyer_profile(buyer_profile),
    updated_at = now()
where buyer_profile <> public.normalize_flowy_buyer_profile(buyer_profile);

create or replace function public.merge_public_buyer_profile(
  p_slug text,
  p_session_id uuid,
  p_profile jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_customer_id uuid;
  v_opportunity_id uuid;
  v_existing jsonb;
  v_merged jsonb;
  v_key text;
  v_values jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not authorized'; end if;
  if p_session_id is null or jsonb_typeof(coalesce(p_profile, '{}'::jsonb)) <> 'object' then
    raise exception 'Invalid buyer profile';
  end if;

  select id into v_business_id
  from public.businesses
  where slug = lower(trim(coalesce(p_slug, '')))
  limit 1;
  if v_business_id is null then return jsonb_build_object('status', 'not_found'); end if;

  select customer_id, opportunity_id
    into v_customer_id, v_opportunity_id
  from public.conversations
  where business_id = v_business_id
    and channel = 'web'
    and external_conversation_id = p_session_id::text
    and status = 'open'
  limit 1;
  if v_customer_id is null then return jsonb_build_object('status', 'conversation_not_found'); end if;

  select buyer_profile into v_existing
  from public.customers
  where id = v_customer_id and business_id = v_business_id
  for update;
  v_merged := coalesce(v_existing, '{}'::jsonb);

  for v_key, v_values in select key, value from jsonb_each(coalesce(p_profile, '{}'::jsonb))
  loop
    if v_key not in ('products','brands','models','sports','colors','sizes','categories','budgets','purchase_intents','quantities')
       or jsonb_typeof(v_values) <> 'array' then
      continue;
    end if;
    v_merged := jsonb_set(
      v_merged,
      array[v_key],
      coalesce(v_merged -> v_key, '[]'::jsonb) || v_values,
      true
    );
  end loop;

  v_merged := public.normalize_flowy_buyer_profile(v_merged);

  update public.customers
  set buyer_profile = v_merged, updated_at = now()
  where id = v_customer_id and business_id = v_business_id;

  if v_opportunity_id is not null then
    update public.opportunities
    set buyer_profile = public.normalize_flowy_buyer_profile(coalesce(buyer_profile, '{}'::jsonb) || v_merged),
        updated_at = now()
    where id = v_opportunity_id and business_id = v_business_id;
  end if;

  return jsonb_build_object('status', 'updated', 'customer_id', v_customer_id, 'opportunity_id', v_opportunity_id);
end;
$$;

revoke all on function public.normalize_flowy_buyer_profile(jsonb) from public, anon, authenticated;
grant execute on function public.normalize_flowy_buyer_profile(jsonb) to service_role;
revoke all on function public.merge_public_buyer_profile(text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.merge_public_buyer_profile(text,uuid,jsonb) to service_role;
