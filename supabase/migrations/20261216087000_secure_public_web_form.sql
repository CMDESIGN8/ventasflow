-- VENTA FLOW · Secure public web lead capture
-- Apply manually in Supabase SQL Editor after reviewing this migration.

create table if not exists public.public_form_rate_limits (
  business_id uuid not null references public.businesses(id) on delete cascade,
  ip_hash text not null,
  window_started_at timestamptz not null,
  attempts integer not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (business_id, ip_hash, window_started_at)
);

create index if not exists idx_public_form_rate_limits_window
  on public.public_form_rate_limits(window_started_at);

alter table public.public_form_rate_limits enable row level security;
revoke all on table public.public_form_rate_limits from public, anon, authenticated;
grant all on table public.public_form_rate_limits to service_role;

create or replace function public.ingest_public_form_submission(
  p_slug text,
  p_name text,
  p_phone text,
  p_title text,
  p_notes text default null,
  p_ip_hash text default null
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
  v_phone text;
  v_name text;
  v_title text;
  v_notes text;
  v_window timestamptz;
  v_attempts integer;
begin
  v_name := trim(coalesce(p_name, ''));
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_title := trim(coalesce(p_title, ''));
  v_notes := nullif(trim(coalesce(p_notes, '')), '');

  if length(v_name) < 2 or length(v_name) > 100
     or length(v_phone) < 8 or length(v_phone) > 16
     or length(v_title) < 3 or length(v_title) > 180
     or length(coalesce(v_notes, '')) > 2000 then
    return jsonb_build_object('status', 'invalid');
  end if;

  if p_ip_hash is null or length(p_ip_hash) < 32 or length(p_ip_hash) > 128 then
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

  insert into public.public_form_rate_limits (business_id, ip_hash, window_started_at, attempts)
  values (v_business_id, p_ip_hash, v_window, 1)
  on conflict (business_id, ip_hash, window_started_at)
  do update set attempts = public.public_form_rate_limits.attempts + 1, updated_at = now()
  returning attempts into v_attempts;

  if v_attempts > 5 then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  insert into public.customers (business_id, name, phone)
  values (v_business_id, v_name, v_phone)
  on conflict (business_id, phone) where phone is not null and phone <> ''
  do update set
    name = case when public.customers.name in ('Contacto web', 'Contacto WhatsApp', '') then excluded.name else public.customers.name end,
    updated_at = now()
  returning id into v_customer_id;

  select id, opportunity_id
    into v_conversation_id, v_opportunity_id
  from public.conversations
  where business_id = v_business_id
    and customer_id = v_customer_id
    and channel = 'web'
    and status = 'open'
  order by last_message_at desc nulls last
  limit 1;

  if v_conversation_id is null then
    insert into public.opportunities (business_id, customer_id, title, amount, status, source, notes)
    values (v_business_id, v_customer_id, v_title, 0, 'new', 'Formulario web', v_notes)
    returning id into v_opportunity_id;

    insert into public.conversations (business_id, customer_id, opportunity_id, channel, last_message_at)
    values (v_business_id, v_customer_id, v_opportunity_id, 'web', now())
    returning id into v_conversation_id;
  else
    if v_opportunity_id is null then
      insert into public.opportunities (business_id, customer_id, title, amount, status, source, notes)
      values (v_business_id, v_customer_id, v_title, 0, 'new', 'Formulario web', v_notes)
      returning id into v_opportunity_id;

      update public.conversations
      set opportunity_id = v_opportunity_id
      where id = v_conversation_id and business_id = v_business_id;
    else
      update public.opportunities
      set title = v_title,
          notes = case when v_notes is not null then v_notes else notes end,
          updated_at = now()
      where id = v_opportunity_id and business_id = v_business_id;
    end if;
  end if;

  insert into public.messages (business_id, conversation_id, direction, message_type, body, received_at)
  values (
    v_business_id,
    v_conversation_id,
    'inbound',
    'text',
    v_title || case when v_notes is not null then E'\n' || v_notes else '' end,
    now()
  );

  update public.conversations
  set last_message_at = now(), updated_at = now()
  where id = v_conversation_id and business_id = v_business_id;

  return jsonb_build_object(
    'status', 'accepted',
    'customer_id', v_customer_id,
    'opportunity_id', v_opportunity_id,
    'conversation_id', v_conversation_id
  );
end;
$$;

revoke all on function public.ingest_public_form_submission(text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.ingest_public_form_submission(text,text,text,text,text,text) to service_role;
