-- VENTA FLOW · Fix returning-customer session linking and business memory permissions.
-- Safe to re-run. RLS policies remain the tenant boundary for browser access.

begin;

-- Browser UI reads, creates, reviews and updates knowledge records.
-- Row-level policies still restrict every operation to the authenticated business.
grant select, insert, update, delete on table public.business_knowledge to authenticated;
grant select on table public.business_knowledge_sources to authenticated;

-- Replace the public-chat ingestion routine. When a contact matches a customer
-- with another open web conversation, close the old session before relinking.
create or replace function public.ingest_public_chat_message_with_contact(
  p_slug text,
  p_session_id uuid,
  p_message text,
  p_ip_hash text,
  p_name text default null,
  p_phone text default null,
  p_email text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_customer_id uuid;
  v_session_customer_id uuid;
  v_match_customer_id uuid;
  v_previous_conversation_id uuid;
  v_previous_opportunity_id uuid;
  v_conversation_id uuid;
  v_opportunity_id uuid;
  v_window timestamptz;
  v_attempts integer;
  v_message text := trim(coalesce(p_message, ''));
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '');
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_match_count integer := 0;
  v_first_message text;
  v_customer_name text;
  v_is_identified boolean := false;
  v_has_name boolean := false;
  v_has_contact boolean := false;
begin
  if p_session_id is null
     or length(v_message) < 1 or length(v_message) > 1800
     or p_ip_hash is null or length(p_ip_hash) < 32 or length(p_ip_hash) > 128
     or (v_name is not null and length(v_name) > 100)
     or (v_phone is not null and length(v_phone) not between 8 and 16)
     or (v_email is not null and (length(v_email) > 254 or v_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$')) then
    return jsonb_build_object('status', 'invalid');
  end if;

  select id into v_business_id
  from public.businesses
  where slug = lower(trim(coalesce(p_slug, '')))
  limit 1;
  if v_business_id is null then return jsonb_build_object('status', 'not_found'); end if;

  v_window := to_timestamp(floor(extract(epoch from now()) / 900) * 900);
  perform pg_advisory_xact_lock(hashtextextended(v_business_id::text || ':' || p_ip_hash || ':' || v_window::text, 0));
  insert into public.public_chat_rate_limits (business_id, ip_hash, window_started_at, attempts)
  values (v_business_id, p_ip_hash, v_window, 1)
  on conflict (business_id, ip_hash, window_started_at)
  do update set attempts = public.public_chat_rate_limits.attempts + 1, updated_at = now()
  returning attempts into v_attempts;
  if v_attempts > 30 then return jsonb_build_object('status', 'rate_limited'); end if;

  select c.id, c.customer_id, c.opportunity_id
    into v_conversation_id, v_session_customer_id, v_opportunity_id
  from public.conversations c
  where c.business_id = v_business_id
    and c.channel = 'web'
    and c.external_conversation_id = p_session_id::text
    and c.status = 'open'
  limit 1;

  if v_conversation_id is null then
    insert into public.customers (business_id, name)
    values (v_business_id, 'Visitante web')
    returning id into v_session_customer_id;
    insert into public.conversations (business_id, customer_id, channel, external_conversation_id, last_message_at)
    values (v_business_id, v_session_customer_id, 'web', p_session_id::text, now())
    returning id into v_conversation_id;
  end if;

  -- Match only inside this business. If email and phone point to different
  -- records, do not merge identities automatically.
  if v_phone is not null or v_email is not null then
    select count(distinct c.id), min(c.id::text)::uuid
      into v_match_count, v_match_customer_id
    from public.customers c
    where c.business_id = v_business_id
      and ((v_phone is not null and regexp_replace(coalesce(c.phone,''), '[^0-9]', '', 'g') = v_phone)
        or (v_email is not null and lower(trim(coalesce(c.email,''))) = v_email));

    if v_match_count > 1 then
      v_match_customer_id := null;
    end if;
  end if;

  if v_match_customer_id is not null and v_match_customer_id <> v_session_customer_id then
    update public.customers
    set name = case when name is null or name = '' or name = 'Visitante web' then coalesce(v_name, name) else name end,
        phone = case when v_match_count <= 1 then coalesce(phone, v_phone) else phone end,
        email = case when v_match_count <= 1 then coalesce(email, v_email) else email end,
        updated_at = now()
    where id = v_match_customer_id and business_id = v_business_id;
    v_customer_id := v_match_customer_id;

    -- A customer can have only one open web conversation. Close the previous
    -- session before linking this new browser session to the matched customer.
    select c.id, c.opportunity_id
      into v_previous_conversation_id, v_previous_opportunity_id
    from public.conversations c
    where c.business_id = v_business_id
      and c.customer_id = v_customer_id
      and c.channel = 'web'
      and c.status = 'open'
      and c.id <> v_conversation_id
    order by c.last_message_at desc nulls last
    limit 1
    for update;

    if v_previous_conversation_id is not null then
      update public.conversations
      set status = 'closed', updated_at = now()
      where id = v_previous_conversation_id
        and business_id = v_business_id;

      if v_opportunity_id is null then
        v_opportunity_id := v_previous_opportunity_id;
      end if;
    end if;

    update public.conversations
    set
      customer_id = v_customer_id,
      opportunity_id = coalesce(v_opportunity_id, opportunity_id),
      updated_at = now()
    where id = v_conversation_id
      and business_id = v_business_id;

    -- Remove the temporary visitor record if it is no longer referenced.
    delete from public.customers c
    where c.id = v_session_customer_id
      and c.business_id = v_business_id
      and c.name = 'Visitante web'
      and not exists (
        select 1 from public.conversations x
        where x.business_id = v_business_id and x.customer_id = c.id
      )
      and not exists (
        select 1 from public.opportunities x
        where x.business_id = v_business_id and x.customer_id = c.id
      );

    if v_opportunity_id is not null then
      update public.opportunities
      set customer_id = v_customer_id, updated_at = now()
      where id = v_opportunity_id and business_id = v_business_id;
    end if;
  else
    v_customer_id := v_session_customer_id;
    update public.customers
    set name = case when v_name is not null and (name is null or name = '' or name = 'Visitante web') then v_name else name end,
        phone = case when v_match_count <= 1 then coalesce(phone, v_phone) else phone end,
        email = case when v_match_count <= 1 then coalesce(email, v_email) else email end,
        updated_at = now()
    where id = v_customer_id and business_id = v_business_id;
  end if;

  insert into public.messages (business_id, conversation_id, direction, message_type, body, received_at)
  values (v_business_id, v_conversation_id, 'inbound', 'text', v_message, now());

  update public.conversations
  set last_message_at = now(), updated_at = now()
  where id = v_conversation_id and business_id = v_business_id;

  select
    name,
    coalesce(nullif(trim(name), ''), '') not in ('Visitante web', 'Cliente'),
    ((phone is not null and trim(phone) <> '') or (email is not null and trim(email) <> ''))
  into v_customer_name, v_has_name, v_has_contact
  from public.customers
  where id = v_customer_id and business_id = v_business_id;
  v_is_identified := coalesce(v_has_name, false) and coalesce(v_has_contact, false);

  -- A qualified lead requires a real name and at least one direct contact method.
  -- Keep the conversation alive without creating an anonymous opportunity.
  if coalesce(v_is_identified, false) then
    if v_opportunity_id is null then
      select left(body, 180) into v_first_message
      from public.messages
      where business_id = v_business_id
        and conversation_id = v_conversation_id
        and direction = 'inbound'
        and lower(trim(body)) !~ '^(hola|holi|buenas|buen dia|buenas tardes|buenas noches|hey|hello)
      returning id into v_opportunity_id;
      update public.conversations
      set opportunity_id = v_opportunity_id, updated_at = now()
      where id = v_conversation_id and business_id = v_business_id;
    end if;
  end if;

  return jsonb_build_object(
    'status', 'accepted',
    'conversation_id', v_conversation_id,
    'customer_id', v_customer_id,
    'customer_name', v_customer_name,
    'opportunity_id', v_opportunity_id,
    'identified', coalesce(v_is_identified, false),
    'has_name', coalesce(v_has_name, false),
    'has_contact', coalesce(v_has_contact, false),
    'identity_conflict', v_match_count > 1
  );
end;
$$;
revoke all on function public.ingest_public_chat_message_with_contact(text,uuid,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.ingest_public_chat_message_with_contact(text,uuid,text,text,text,text,text) to service_role;

-- The analyzer must read messages and conversations that are intentionally not
-- directly exposed to browser roles. SECURITY DEFINER is safe here because the
-- function validates the authenticated user's membership before processing.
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
security definer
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


commit;

      order by received_at asc, id asc
      limit 1;

      insert into public.opportunities (business_id, customer_id, title, amount, status, source, notes)
      values (v_business_id, v_customer_id, coalesce(nullif(v_first_message,''),'Consulta desde el chat'), 0, 'new', 'Chat web', 'Oportunidad creada al identificar al visitante desde el chat.')
      returning id into v_opportunity_id;
      update public.conversations
      set opportunity_id = v_opportunity_id, updated_at = now()
      where id = v_conversation_id and business_id = v_business_id;
    end if;
  end if;

  return jsonb_build_object(
    'status', 'accepted',
    'conversation_id', v_conversation_id,
    'customer_id', v_customer_id,
    'customer_name', v_customer_name,
    'opportunity_id', v_opportunity_id,
    'identified', coalesce(v_is_identified, false),
    'has_name', coalesce(v_has_name, false),
    'has_contact', coalesce(v_has_contact, false),
    'identity_conflict', v_match_count > 1
  );
end;
$$;

      order by received_at asc, id asc
      limit 1;

      insert into public.opportunities (business_id, customer_id, title, amount, status, source, notes)
      values (v_business_id, v_customer_id, coalesce(nullif(v_first_message,''),'Consulta desde el chat'), 0, 'new', 'Chat web', 'Oportunidad creada al identificar al visitante desde el chat.')
      returning id into v_opportunity_id;
      update public.conversations
      set opportunity_id = v_opportunity_id, updated_at = now()
      where id = v_conversation_id and business_id = v_business_id;
    end if;
  end if;

  return jsonb_build_object(
    'status', 'accepted',
    'conversation_id', v_conversation_id,
    'customer_id', v_customer_id,
    'customer_name', v_customer_name,
    'opportunity_id', v_opportunity_id,
    'identified', coalesce(v_is_identified, false),
    'has_name', coalesce(v_has_name, false),
    'has_contact', coalesce(v_has_contact, false),
    'identity_conflict', v_match_count > 1
  );
end;
$$;


revoke all on function public.ingest_public_chat_message_with_contact(text,uuid,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.ingest_public_chat_message_with_contact(text,uuid,text,text,text,text,text) to service_role;

-- The analyzer must read messages and conversations that are intentionally not
-- directly exposed to browser roles. SECURITY DEFINER is safe here because the
-- function validates the authenticated user's membership before processing.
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
security definer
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


commit;
