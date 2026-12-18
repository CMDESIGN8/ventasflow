-- FLOWY · Preserve merchant-confirmed quantities when learning inventory.
-- Apply manually in Supabase SQL Editor after merging this PR.
-- Existing generic/historical rows are not deleted or rewritten.

create or replace function public.flowy_apply_inventory_answer(
  p_pair_id uuid,
  p_business_id uuid,
  p_question text,
  p_answer text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_context text := coalesce(p_question, '') || ' ' || coalesce(p_answer, '');
  v_product_match text[];
  v_brand_match text[];
  v_model_match text[];
  v_size_match text[];
  v_color_match text[];
  v_quantity_match text[];
  v_product text;
  v_brand text;
  v_model text;
  v_category text;
  v_sizes text[] := array[]::text[];
  v_colors text[] := array[]::text[];
  v_size text;
  v_color text;
  v_color_pattern text;
  v_quantity integer;
  v_explicit_quantity boolean;
  v_existing_id uuid;
  v_existing_quantity integer;
  v_existing_source text;
  v_existing_pair_id uuid;
  v_key text;
begin
  -- Require an explicit product and brand. Do not learn generic "marca de botines" answers.
  v_product_match := regexp_match(v_context,
    '\m(botines?|zapatillas?|zapas|zapatos?|remeras?|camisetas?|musculosas?|shorts?|medias?|pantalones?|buzos?|camperas?|mochilas?|gorras?|pelotas?)\M',
    'i');
  if v_product_match is null then return; end if;
  v_product := initcap(lower(v_product_match[1]));

  v_brand_match := regexp_match(v_context, '\mmarca\s+([[:alpha:]][[:alnum:]&.-]{1,30})', 'i');
  if v_brand_match is null then return; end if;
  v_brand := initcap(v_brand_match[1]);

  v_model_match := regexp_match(v_context, '\mmodelo\s+([[:alpha:][:digit:]&.-]{2,40})', 'i');
  if v_model_match is not null then v_model := initcap(v_model_match[1]); end if;

  v_category := case
    when lower(v_product) in ('botines', 'zapatillas', 'zapas', 'zapatos') then 'Calzado'
    when lower(v_product) = 'pelotas' then 'Deportes'
    else 'Indumentaria'
  end;

  -- Read sizes explicitly mentioned in the approved question/answer.
  for v_size_match in
    select regexp_matches(v_context,
      '\mtalles?\s*(?::|son|de)?\s*((?:[0-9]{2}|XXL|XL|XS|[SML])(?:\s*[,/;y-]\s*(?:[0-9]{2}|XXL|XL|XS|[SML]))*)',
      'gi')
  loop
    select coalesce(array_agg(distinct upper(trim(part))), array[]::text[])
      into v_sizes
    from regexp_split_to_table(v_size_match[1], '\s*[,/;y-]\s*') as parts(part)
    where trim(part) <> '';
  end loop;
  if cardinality(v_sizes) = 0 then v_sizes := array[null::text]; end if;

  -- Collect every color as an independent variant.
  for v_color_match in
    select regexp_matches(v_context,
      '\m(negro|negra|negros|negras|blanco|blanca|blancos|blancas|azul|azules|rojo|roja|rojos|rojas|verde|verdes|gris|grises)\M',
      'gi')
  loop
    v_color := case lower(v_color_match[1])
      when 'negra' then 'Negro' when 'negros' then 'Negro' when 'negras' then 'Negro'
      when 'blanca' then 'Blanco' when 'blancos' then 'Blanco' when 'blancas' then 'Blanco'
      when 'azules' then 'Azul'
      when 'roja' then 'Rojo' when 'rojos' then 'Rojo' when 'rojas' then 'Rojo'
      when 'verdes' then 'Verde'
      when 'grises' then 'Gris'
      else initcap(lower(v_color_match[1]))
    end;
    if not (v_color = any(v_colors)) then v_colors := array_append(v_colors, v_color); end if;
  end loop;
  if cardinality(v_colors) = 0 then v_colors := array[null::text]; end if;

  foreach v_color in array v_colors loop
    foreach v_size in array v_sizes loop
      v_quantity := null;
      v_explicit_quantity := false;

      -- Supported forms: "2 en negro", "2 unidades en negro", "negro: 2", "negro 2".
      if v_color is not null then
        v_color_pattern := case v_color
          when 'Negro' then '(negro|negra|negros|negras)'
          when 'Blanco' then '(blanco|blanca|blancos|blancas)'
          when 'Azul' then '(azul|azules)'
          when 'Rojo' then '(rojo|roja|rojos|rojas)'
          when 'Verde' then '(verde|verdes)'
          when 'Gris' then '(gris|grises)'
          else v_color
        end;

        v_quantity_match := regexp_match(coalesce(p_answer, ''),
          '\m([0-9]{1,4})\s*(unidades?|pares?)?\s*(en|de)\s*' || v_color_pattern || '\M', 'i');
        if v_quantity_match is not null then
          v_quantity := v_quantity_match[1]::integer;
          v_explicit_quantity := true;
        else
          v_quantity_match := regexp_match(coalesce(p_answer, ''),
            '\m' || v_color_pattern || '\M\s*[:=-]?\s*([0-9]{1,4})\M', 'i');
          if v_quantity_match is not null then
            v_quantity := v_quantity_match[2]::integer;
            v_explicit_quantity := true;
          end if;
        end if;
      end if;

      v_key := lower(concat_ws('|', p_business_id::text, v_product, v_brand,
        coalesce(v_model, ''), coalesce(v_color, ''), coalesce(v_size, '')));
      perform pg_advisory_xact_lock(hashtextextended(v_key, 0));

      v_existing_id := null;
      v_existing_quantity := null;
      v_existing_source := null;
      v_existing_pair_id := null;
      select id, quantity, source, source_answer_pair_id
        into v_existing_id, v_existing_quantity, v_existing_source, v_existing_pair_id
      from public.business_inventory
      where business_id = p_business_id
        and lower(product_name) = lower(v_product)
        and lower(coalesce(brand, '')) = lower(v_brand)
        and lower(coalesce(model, '')) = lower(coalesce(v_model, ''))
        and lower(coalesce(color, '')) = lower(coalesce(v_color, ''))
        and lower(coalesce(size, '')) = lower(coalesce(v_size, ''))
      order by created_at
      limit 1
      for update;

      if v_existing_id is null then
        insert into public.business_inventory (
          business_id, category, product_name, brand, model, color, size,
          quantity, source, source_answer_pair_id, updated_at
        ) values (
          p_business_id, v_category, v_product, v_brand, v_model, v_color, v_size,
          coalesce(v_quantity, 1), 'knowledge', p_pair_id, now()
        );
      elsif v_explicit_quantity and
        (v_existing_source = 'knowledge' or v_existing_pair_id = p_pair_id) then
        -- Correct prior default-1 rows created from this same learning flow.
        update public.business_inventory
        set quantity = v_quantity, source = 'knowledge',
            source_answer_pair_id = p_pair_id, updated_at = now()
        where id = v_existing_id;
      elsif coalesce(v_existing_quantity, 0) = 0 then
        update public.business_inventory
        set quantity = 1, source = 'knowledge',
            source_answer_pair_id = p_pair_id, updated_at = now()
        where id = v_existing_id;
      end if;
    end loop;
  end loop;
end;
$$;

create or replace function public.flowy_learn_inventory_from_approved_answer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.flowy_apply_inventory_answer(new.id, new.business_id, new.question, new.answer);
  return new;
end;
$$;

drop trigger if exists business_answer_pairs_learn_inventory on public.business_answer_pairs;
create trigger business_answer_pairs_learn_inventory
after update of status on public.business_answer_pairs
for each row
when (new.status = 'approved' and old.status is distinct from new.status)
execute function public.flowy_learn_inventory_from_approved_answer();

-- Repair only variants already linked to an approved learning answer.
-- This intentionally leaves older generic/manual rows untouched.
do $$
declare
  item record;
begin
  for item in
    select distinct bap.id, bap.business_id, bap.question, bap.answer
    from public.business_answer_pairs bap
    join public.business_inventory bi on bi.source_answer_pair_id = bap.id
    where bap.status = 'approved'
      and bi.source = 'knowledge'
  loop
    perform public.flowy_apply_inventory_answer(item.id, item.business_id, item.question, item.answer);
  end loop;
end;
$$;

revoke all on function public.flowy_apply_inventory_answer(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.flowy_learn_inventory_from_approved_answer() from public, anon, authenticated;
