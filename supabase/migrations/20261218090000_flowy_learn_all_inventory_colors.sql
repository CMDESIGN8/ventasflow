-- FLOWY · Learn every confirmed color as a separate inventory variant.
-- Preserve one unit per color when the merchant confirms one unit of each color.
-- Existing positive quantities are never overwritten.

create or replace function public.flowy_learn_inventory_from_approved_answer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_context text;
  v_product_match text[];
  v_brand_match text[];
  v_model_match text[];
  v_size_match text[];
  v_product text;
  v_brand text;
  v_model text;
  v_category text;
  v_sizes text[] := array[]::text[];
  v_colors text[] := array[]::text[];
  v_size text;
  v_color text;
  v_existing_id uuid;
  v_existing_quantity integer;
  v_key text;
  v_color_match text[];
begin
  v_context := coalesce(new.question, '') || ' ' || coalesce(new.answer, '');

  v_product_match := regexp_match(v_context,
    '\m(botines?|zapatillas?|zapas|zapatos?|remeras?|camisetas?|musculosas?|shorts?|medias?|pantalones?|buzos?|camperas?|mochilas?|gorras?|pelotas?)\M',
    'i');
  if v_product_match is null then return new; end if;
  v_product := initcap(lower(v_product_match[1]));

  v_brand_match := regexp_match(v_context,
    '\mmarca\s+([[:alpha:]][[:alnum:]&.-]{1,30})', 'i');
  if v_brand_match is null then return new; end if;
  v_brand := initcap(v_brand_match[1]);

  v_model_match := regexp_match(v_context, '\mmodelo\s+([[:alpha:][:digit:]&.-]{2,40})', 'i');
  if v_model_match is not null then v_model := initcap(v_model_match[1]); end if;

  v_category := case
    when lower(v_product) in ('botines', 'zapatillas', 'zapas', 'zapatos') then 'Calzado'
    when lower(v_product) = 'pelotas' then 'Deportes'
    else 'Indumentaria'
  end;

  -- Read requested/confirmed sizes from the full question + answer context.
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

  -- Collect ALL colors, not just the first regex match.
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

  -- Create one independent variant for each color/size combination.
  foreach v_color in array v_colors loop
    foreach v_size in array v_sizes loop
      v_key := lower(concat_ws('|', new.business_id::text, v_product, v_brand,
        coalesce(v_model, ''), coalesce(v_color, ''), coalesce(v_size, '')));
      perform pg_advisory_xact_lock(hashtextextended(v_key, 0));

      v_existing_id := null;
      v_existing_quantity := null;
      select id, quantity into v_existing_id, v_existing_quantity
      from public.business_inventory
      where business_id = new.business_id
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
          new.business_id, v_category, v_product, v_brand, v_model, v_color, v_size,
          1, 'knowledge', new.id, now()
        );
      elsif coalesce(v_existing_quantity, 0) = 0 then
        update public.business_inventory
        set quantity = 1, source = 'knowledge', source_answer_pair_id = new.id, updated_at = now()
        where id = v_existing_id;
      end if;
    end loop;
  end loop;

  return new;
end;
$$;
