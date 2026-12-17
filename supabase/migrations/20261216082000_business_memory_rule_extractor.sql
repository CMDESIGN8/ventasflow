-- VENTA FLOW · Rule-based conversation learning (no external AI)
-- Reviews inbound and outbound text messages and proposes conservative knowledge candidates.
-- Nothing is auto-confirmed and no customer-facing replies are generated.

create or replace function public.process_business_conversation_history(
  p_business_id uuid,
  p_limit integer default 500,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_msg record;
  v_category text;
  v_title text;
  v_key text;
  v_knowledge_id uuid;
  v_processed integer := 0;
  v_created integer := 0;
  v_linked integer := 0;
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
begin
  if auth.uid() is null or not public.is_business_member(p_business_id) then
    raise exception 'Not authorized';
  end if;

  for v_msg in
    select m.id, m.conversation_id, trim(m.body) as body
    from public.messages m
    join public.conversations c
      on c.id = m.conversation_id
     and c.business_id = m.business_id
    where m.business_id = p_business_id
      and m.direction in ('inbound', 'outbound')
      and m.message_type = 'text'
      and m.body is not null
      and length(trim(m.body)) between 8 and 1800
    order by m.received_at, m.id
    limit v_limit
    offset greatest(coalesce(p_offset, 0), 0)
  loop
    v_processed := v_processed + 1;
    v_category := null;
    v_title := null;

    -- Payment facts: require both an affirmative phrase and a payment method.
    if v_msg.body ~* '\m(aceptamos|acepta|recibimos|se puede pagar|pod[eé]s pagar|puede pagar)\M'
       and v_msg.body ~* '\m(transferencia|efectivo|d[eé]bito|cr[eé]dito|mercado pago|modo|uala)\M' then
      v_category := 'payments';
      v_title := 'Medios de pago mencionados';
    elsif v_msg.body ~* '\m(env[ií]os|env[ií]o|delivery|entrega a domicilio|despachamos|retiro por|retirar por)\M'
       and v_msg.body ~* '\m(hacemos|tenemos|ofrecemos|realizamos|disponible|disponibles|s[ií])\M' then
      v_category := 'shipping';
      v_title := 'Entrega o retiro mencionado';
    elsif v_msg.body ~* '\m(horario|abrimos|abierto|abiertos|cerramos|atendemos)\M'
       and v_msg.body ~* '\m(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|hs|horas|am|pm)\M' then
      v_category := 'hours';
      v_title := 'Horario de atención mencionado';
    elsif v_msg.body ~* '\m(precio|precios|sale|cuesta|cuestan|valor|valen)\M'
       and v_msg.body ~* '([$]|\m(ars|pesos)\M|[0-9]{2,})' then
      v_category := 'pricing';
      v_title := 'Precio mencionado';
    elsif v_msg.body ~* '\m(tenemos|hay stock|disponible|disponibles|trabajamos con|vendemos)\M'
       and v_msg.body ~* '\m(producto|productos|modelo|modelos|talle|talles|color|colores|stock)\M' then
      v_category := 'product';
      v_title := 'Producto o disponibilidad mencionada';
    end if;

    if v_category is null then
      continue;
    end if;

    v_key := left(
      v_category || ':' ||
      regexp_replace(lower(v_msg.body), '[^a-z0-9]+', ' ', 'g'),
      180
    );

    select k.id into v_knowledge_id
    from public.business_knowledge k
    where k.business_id = p_business_id
      and k.category = v_category
      and k.normalized_key = v_key
      and k.status in ('suggested', 'confirmed')
    order by (k.status = 'confirmed') desc, k.updated_at desc
    limit 1;

    if v_knowledge_id is null then
      insert into public.business_knowledge (
        business_id, category, title, content, normalized_key,
        status, confidence, metadata
      )
      values (
        p_business_id, v_category, v_title, v_msg.body, v_key,
        'suggested', 0.650,
        jsonb_build_object('extraction_method', 'rules_v1')
      )
      returning id into v_knowledge_id;
      v_created := v_created + 1;
    end if;

    insert into public.business_knowledge_sources (
      business_id, knowledge_id, conversation_id, message_id
    )
    values (
      p_business_id, v_knowledge_id, v_msg.conversation_id, v_msg.id
    )
    on conflict (knowledge_id, message_id) do nothing;

    if found then
      v_linked := v_linked + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'status', 'completed',
    'messages_reviewed', v_processed,
    'knowledge_created', v_created,
    'sources_linked', v_linked,
    'limit_applied', v_limit
  );
end;
$$;

revoke all on function public.process_business_conversation_history(uuid,integer,integer) from public, anon;
grant execute on function public.process_business_conversation_history(uuid,integer,integer) to authenticated;

comment on function public.process_business_conversation_history(uuid,integer,integer) is
  'Rule-based extraction of candidate business facts from conversation text messages. Use p_offset to process subsequent batches. Candidates remain suggested until a business user reviews them.';
