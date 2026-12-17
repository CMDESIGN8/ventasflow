-- VENTA FLOW · Public chat: persist every visitor turn without forcing contact details.
-- Apply manually in Supabase SQL Editor before deploying the updated public-lead function.

create table if not exists public.public_chat_rate_limits (
  business_id uuid not null references public.businesses(id) on delete cascade,
  ip_hash text not null,
  window_started_at timestamptz not null,
  attempts integer not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (business_id, ip_hash, window_started_at)
);

create index if not exists idx_public_chat_rate_limits_window
  on public.public_chat_rate_limits(window_started_at);

alter table public.public_chat_rate_limits enable row level security;
revoke all on table public.public_chat_rate_limits from public, anon, authenticated;
grant all on table public.public_chat_rate_limits to service_role;

create or replace function public.ingest_public_chat_message(
  p_slug text,
  p_session_id uuid,
  p_message text,
  p_ip_hash text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_customer_id uuid;
  v_conversation_id uuid;
  v_opportunity_id uuid;
  v_window timestamptz;
  v_attempts integer;
  v_message text := trim(coalesce(p_message, ''));
begin
  if p_session_id is null
     or length(v_message) < 1 or length(v_message) > 1800
     or p_ip_hash is null or length(p_ip_hash) < 32 or length(p_ip_hash) > 128 then
    return jsonb_build_object('status', 'invalid');
  end if;

  select id into v_business_id
  from public.businesses
  where slug = lower(trim(coalesce(p_slug, '')))
  limit 1;

  if v_business_id is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  v_window := to_timestamp(floor(extract(epoch from now()) / 900) * 900);
  perform pg_advisory_xact_lock(hashtextextended(v_business_id::text || ':' || p_ip_hash || ':' || v_window::text, 0));

  insert into public.public_chat_rate_limits (business_id, ip_hash, window_started_at, attempts)
  values (v_business_id, p_ip_hash, v_window, 1)
  on conflict (business_id, ip_hash, window_started_at)
  do update set attempts = public.public_chat_rate_limits.attempts + 1, updated_at = now()
  returning attempts into v_attempts;

  if v_attempts > 30 then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  select c.id, c.customer_id, c.opportunity_id
    into v_conversation_id, v_customer_id, v_opportunity_id
  from public.conversations c
  where c.business_id = v_business_id
    and c.channel = 'web'
    and c.external_conversation_id = p_session_id::text
    and c.status = 'open'
  limit 1;

  if v_conversation_id is null then
    insert into public.customers (business_id, name, phone)
    values (v_business_id, 'Visitante web', null)
    returning id into v_customer_id;

    insert into public.opportunities (business_id, customer_id, title, amount, status, source, notes)
    values (v_business_id, left(v_message, 180), 0, 'new', 'Chat web', null)
    returning id into v_opportunity_id;

    insert into public.conversations (
      business_id, customer_id, opportunity_id, channel, external_conversation_id, last_message_at
    )
    values (
      v_business_id, v_customer_id, v_opportunity_id, 'web', p_session_id::text, now()
    )
    returning id into v_conversation_id;
  else
    update public.opportunities
    set title = case when title = 'Consulta desde el chat' then left(v_message, 180) else title end,
        updated_at = now()
    where id = v_opportunity_id and business_id = v_business_id;
  end if;

  insert into public.messages (business_id, conversation_id, direction, message_type, body, received_at)
  values (v_business_id, v_conversation_id, 'inbound', 'text', v_message, now());

  update public.conversations
  set last_message_at = now(), updated_at = now()
  where id = v_conversation_id and business_id = v_business_id;

  return jsonb_build_object(
    'status', 'accepted',
    'conversation_id', v_conversation_id,
    'opportunity_id', v_opportunity_id
  );
end;
$$;

revoke all on function public.ingest_public_chat_message(text,uuid,text,text) from public, anon, authenticated;
grant execute on function public.ingest_public_chat_message(text,uuid,text,text) to service_role;
