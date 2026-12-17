-- VENTA FLOW · Secure, tenant-scoped context for the public chat.
-- Uses the service role only through narrowly scoped SECURITY DEFINER RPCs.
-- Public visitors cannot read conversations or business knowledge directly.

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
  v_messages jsonb := '[]'::jsonb;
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

  select c.id
    into v_conversation_id
  from public.conversations c
  where c.business_id = v_business_id
    and c.channel = 'web'
    and c.external_conversation_id = p_session_id::text
    and c.status = 'open'
  limit 1;

  if v_conversation_id is null then
    return jsonb_build_object(
      'status', 'accepted',
      'business_id', v_business_id,
      'business_name', v_business_name,
      'messages', v_messages,
      'knowledge', v_knowledge
    );
  end if;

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
    limit 14
  ) recent;

  -- Only confirmed, currently valid facts can influence customer-facing answers.
  -- The edge function ranks these against the current message and recent context.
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
    'messages', v_messages,
    'knowledge', v_knowledge
  );
end;
$$;

create or replace function public.save_public_chat_reply(
  p_slug text,
  p_session_id uuid,
  p_reply text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_conversation_id uuid;
  v_message_id uuid;
  v_reply text := trim(coalesce(p_reply, ''));
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not authorized';
  end if;

  if length(v_reply) < 1 or length(v_reply) > 1800 then
    raise exception 'Invalid reply';
  end if;

  select b.id
    into v_business_id
  from public.businesses b
  where b.slug = lower(trim(coalesce(p_slug, '')))
  limit 1;

  if v_business_id is null then
    raise exception 'Business not found';
  end if;

  select c.id
    into v_conversation_id
  from public.conversations c
  where c.business_id = v_business_id
    and c.channel = 'web'
    and c.external_conversation_id = p_session_id::text
    and c.status = 'open'
  limit 1;

  if v_conversation_id is null then
    raise exception 'Conversation not found';
  end if;

  insert into public.messages (
    business_id, conversation_id, direction, message_type, body, received_at
  )
  values (
    v_business_id, v_conversation_id, 'outbound', 'text', v_reply, now()
  )
  returning id into v_message_id;

  update public.conversations
  set last_message_at = now(), updated_at = now()
  where id = v_conversation_id and business_id = v_business_id;

  return jsonb_build_object(
    'status', 'saved',
    'conversation_id', v_conversation_id,
    'message_id', v_message_id
  );
end;
$$;

revoke all on function public.get_public_chat_context(text, uuid, text) from public, anon, authenticated;
revoke all on function public.save_public_chat_reply(text, uuid, text) from public, anon, authenticated;
grant execute on function public.get_public_chat_context(text, uuid, text) to service_role;
grant execute on function public.save_public_chat_reply(text, uuid, text) to service_role;

comment on function public.get_public_chat_context(text, uuid, text) is
  'Returns recent messages and confirmed, valid business facts for one public web-chat session. Service-role only.';
comment on function public.save_public_chat_reply(text, uuid, text) is
  'Persists one assistant reply to the matching public web-chat session. Service-role only.';
