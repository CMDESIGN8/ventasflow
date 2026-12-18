-- FLOWY: repair malformed legacy color values and collapse duplicate pending questions.
-- Apply manually in Supabase SQL Editor after merging this PR.
create or replace function public.normalize_flowy_profile_colors(p_profile jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare v_result jsonb := coalesce(p_profile, '{}'::jsonb); v_colors jsonb;
begin
  if jsonb_typeof(v_result) <> 'object' or jsonb_typeof(v_result -> 'colors') <> 'array' then return v_result; end if;
  select coalesce(jsonb_agg(to_jsonb(color) order by first_seen), '[]'::jsonb) into v_colors
  from (
    select min(ord) as first_seen,
      case lower(trim(value))
        when 'egro' then 'Negro' when 'negro' then 'Negro' when 'negra' then 'Negro'
        when 'ojo' then 'Rojo' when 'rojo' then 'Rojo' when 'roja' then 'Rojo'
        when 'blanco' then 'Blanco' when 'blanca' then 'Blanco'
        when 'azul' then 'Azul' when 'verde' then 'Verde' when 'gris' then 'Gris'
        else initcap(trim(value)) end as color
    from jsonb_array_elements_text(v_result -> 'colors') with ordinality item(value, ord)
    where trim(value) <> '' group by 2
  ) normalized;
  return jsonb_set(v_result, '{colors}', v_colors, true);
end; $$;
update public.customers set buyer_profile=public.normalize_flowy_profile_colors(buyer_profile), updated_at=now() where buyer_profile ? 'colors';
update public.opportunities set buyer_profile=public.normalize_flowy_profile_colors(buyer_profile), updated_at=now() where buyer_profile ? 'colors';
with ranked as (
  select id,row_number() over(partition by business_id,category,lower(regexp_replace(trim(question),'[[:punct:][:space:]]+','','g')) order by created_at,id) position
  from public.business_answer_pairs where status in ('awaiting_human','needs_review')
)
update public.business_answer_pairs p set status='dismissed' from ranked r where p.id=r.id and r.position>1;
revoke all on function public.normalize_flowy_profile_colors(jsonb) from public,anon,authenticated;
grant execute on function public.normalize_flowy_profile_colors(jsonb) to service_role;
