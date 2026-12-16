-- VENTA FLOW · Capture public-chat contact details and reuse customer history.
-- Apply manually in Supabase SQL Editor before deploying public-lead.

create index if not exists idx_customers_business_email_normalized
  on public.customers (business_id, lower(trim(email)))
  where email is not null and trim(email) <> '';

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
    update public.conversations
    set customer_id = v_customer_id, updated_at = now()
    where id = v_conversation_id and business_id = v_business_id;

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
      where business_id = v_business_id and conversation_id = v_conversation_id and direction = 'inbound'
        and lower(trim(body)) !~ '^(hola|holi|buenas|buen dia|buenas tardes|buenas noches|hey|hello)      insert into public.opportunities (business_id, customer_id, title, amount, status, source, notes)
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

-- Extend context retrieval: a returning contact can resume with the customer's
-- previous web-chat messages even when a new browser session is used.
create or replace function public.get_public_chat_context(
  p_slug text,
  p_session_id uuid,
  p_query text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_business_name text;
  v_conversation_id uuid;
  v_customer_id uuid;
  v_messages jsonb := '[]'::jsonb;
  v_customer_history jsonb := '[]'::jsonb;
  v_knowledge jsonb := '[]'::jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not authorized';
  end if;

  select b.id, b.name
    into v_business_id, v_business_name
  from public.businesses b
  where b.slug = lower(trim(coalesce(p_slug, '')))
  limit 1;

  if v_business_id is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  select c.id, c.customer_id
    into v_conversation_id, v_customer_id
  from public.conversations c
  where c.business_id = v_business_id
    and c.channel = 'web'
    and c.external_conversation_id = p_session_id::text
    and c.status = 'open'
  limit 1;

  if v_conversation_id is not null then
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'direction', recent.direction,
        'body', recent.body,
        'received_at', recent.received_at
      ) order by recent.received_at asc
    ), '[]'::jsonb)
    into v_messages
    from (
      select m.direction, m.body, m.received_at
      from public.messages m
      where m.business_id = v_business_id
        and m.conversation_id = v_conversation_id
        and m.message_type = 'text'
        and m.body is not null
      order by m.received_at desc, m.id desc
      limit 20
    ) recent;

    select coalesce(jsonb_agg(
      jsonb_build_object(
        'direction', recent.direction,
        'body', recent.body,
        'received_at', recent.received_at
      ) order by recent.received_at asc
    ), '[]'::jsonb)
    into v_customer_history
    from (
      select m.direction, m.body, m.received_at
      from public.messages m
      join public.conversations c
        on c.id = m.conversation_id and c.business_id = m.business_id
      where m.business_id = v_business_id
        and c.customer_id = v_customer_id
        and m.message_type = 'text'
        and m.body is not null
      order by m.received_at desc, m.id desc
      limit 30
    ) recent;
  end if;

  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into v_knowledge
  from (
    select jsonb_build_object(
      'category', k.category,
      'title', k.title,
      'content', k.content,
      'normalized_key', k.normalized_key,
      'updated_at', k.updated_at
    ) as item
    from public.business_knowledge k
    where k.business_id = v_business_id
      and k.status = 'confirmed'
      and (k.valid_from is null or k.valid_from <= now())
      and (k.valid_until is null or k.valid_until > now())
    order by k.updated_at desc
    limit 50
  ) facts;

  return jsonb_build_object(
    'status', 'accepted',
    'business_id', v_business_id,
    'business_name', v_business_name,
    'conversation_id', v_conversation_id,
    'customer_id', v_customer_id,
    'messages', v_messages,
    'customer_history', v_customer_history,
    'knowledge', v_knowledge
  );
end;
$$;

revoke all on function public.get_public_chat_context(text, uuid, text) from public, anon, authenticated;
grant execute on function public.get_public_chat_context(text, uuid, text) to service_role;

      order by received_at asc, id asc limit 1;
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

-- Extend context retrieval: a returning contact can resume with the customer's
-- previous web-chat messages even when a new browser session is used.
revoke all on function public.get_public_chat_context(text, uuid, text) from public, anon, authenticated;
grant execute on function public.get_public_chat_context(text, uuid, text) to service_role;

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

-- Extend context retrieval: a returning contact can resume with the customer's
-- previous web-chat messages even when a new browser session is used.
create or replace function public.get_public_chat_context(
  p_slug text,
  p_session_id uuid,
  p_query text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_business_name text;
  v_conversation_id uuid;
  v_customer_id uuid;
  v_messages jsonb := '[]'::jsonb;
  v_customer_history jsonb := '[]'::jsonb;
  v_knowledge jsonb := '[]'::jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not authorized';
  end if;

  select b.id, b.name
    into v_business_id, v_business_name
  from public.businesses b
  where b.slug = lower(trim(coalesce(p_slug, '')))
  limit 1;

  if v_business_id is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  select c.id, c.customer_id
    into v_conversation_id, v_customer_id
  from public.conversations c
  where c.business_id = v_business_id
    and c.channel = 'web'
    and c.external_conversation_id = p_session_id::text
    and c.status = 'open'
  limit 1;

  if v_conversation_id is not null then
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'direction', recent.direction,
        'body', recent.body,
        'received_at', recent.received_at
      ) order by recent.received_at asc
    ), '[]'::jsonb)
    into v_messages
    from (
      select m.direction, m.body, m.received_at
      from public.messages m
      where m.business_id = v_business_id
        and m.conversation_id = v_conversation_id
        and m.message_type = 'text'
        and m.body is not null
      order by m.received_at desc, m.id desc
      limit 20
    ) recent;

    select coalesce(jsonb_agg(
      jsonb_build_object(
        'direction', recent.direction,
        'body', recent.body,
        'received_at', recent.received_at
      ) order by recent.received_at asc
    ), '[]'::jsonb)
    into v_customer_history
    from (
      select m.direction, m.body, m.received_at
      from public.messages m
      join public.conversations c
        on c.id = m.conversation_id and c.business_id = m.business_id
      where m.business_id = v_business_id
        and c.customer_id = v_customer_id
        and m.message_type = 'text'
        and m.body is not null
      order by m.received_at desc, m.id desc
      limit 30
    ) recent;
  end if;

  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into v_knowledge
  from (
    select jsonb_build_object(
      'category', k.category,
      'title', k.title,
      'content', k.content,
      'normalized_key', k.normalized_key,
      'updated_at', k.updated_at
    ) as item
    from public.business_knowledge k
    where k.business_id = v_business_id
      and k.status = 'confirmed'
      and (k.valid_from is null or k.valid_from <= now())
      and (k.valid_until is null or k.valid_until > now())
    order by k.updated_at desc
    limit 50
  ) facts;

  return jsonb_build_object(
    'status', 'accepted',
    'business_id', v_business_id,
    'business_name', v_business_name,
    'conversation_id', v_conversation_id,
    'customer_id', v_customer_id,
    'messages', v_messages,
    'customer_history', v_customer_history,
    'knowledge', v_knowledge
  );
end;
$$;

revoke all on function public.get_public_chat_context(text, uuid, text) from public, anon, authenticated;
grant execute on function public.get_public_chat_context(text, uuid, text) to service_role;

