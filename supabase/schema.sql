-- VENTA FLOW · Supabase schema v0.1
-- Ejecutar en el SQL Editor de un proyecto Supabase NUEVO.
create extension if not exists pgcrypto;

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  created_at timestamptz not null default now()
);
create table if not exists public.business_members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  created_at timestamptz not null default now(),
  primary key (business_id,user_id)
);
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  phone text,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete restrict,
  title text not null,
  amount numeric(14,2) not null default 0 check (amount >= 0),
  status text not null default 'new' check (status in ('new','quoted','negotiation','won','lost')),
  source text not null default 'Otro',
  next_follow_up date,
  notes text,
  lost_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  due_at timestamptz not null,
  notes text,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_members_user on public.business_members(user_id);
alter table public.customers add column if not exists updated_at timestamptz not null default now();
create index if not exists idx_customers_business on public.customers(business_id);
create index if not exists idx_opportunities_business_status on public.opportunities(business_id,status);
create index if not exists idx_opportunities_followup on public.opportunities(business_id,next_follow_up);
create index if not exists idx_followups_business_due on public.follow_ups(business_id,due_at) where completed_at is null;
create index if not exists idx_activity_business_created on public.activity_logs(business_id,created_at desc);

create or replace function public.is_business_member(target_business uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.business_members m where m.business_id=target_business and m.user_id=auth.uid()); $$;
revoke all on function public.is_business_member(uuid) from public;
grant execute on function public.is_business_member(uuid) to authenticated;

alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.customers enable row level security;
alter table public.opportunities enable row level security;
alter table public.follow_ups enable row level security;
alter table public.activity_logs enable row level security;

create policy "members can view their businesses" on public.businesses for select to authenticated using (public.is_business_member(id));
create policy "members can view memberships in their businesses" on public.business_members for select to authenticated using (public.is_business_member(business_id));
create policy "members manage customers" on public.customers for all to authenticated using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
create policy "members manage opportunities" on public.opportunities for all to authenticated using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
create policy "members manage follow ups" on public.follow_ups for all to authenticated using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
create policy "members view activity" on public.activity_logs for select to authenticated using (public.is_business_member(business_id));
create policy "members add activity" on public.activity_logs for insert to authenticated with check (public.is_business_member(business_id));

-- IMPORTANTE: el alta de negocios y la vinculación del primer owner deben hacerse
-- mediante un flujo backend confiable (Edge Function/RPC controlada), nunca exponiendo
-- service_role en el navegador. El formulario público también requiere endpoint server-side
-- con validación, rate limiting y honeypot; no habilitar INSERT anónimo directo aquí.

-- Captura omnicanal: conversaciones y mensajes recibidos/enviados.
-- Los webhooks deben insertar usando una Edge Function/backend confiable;
-- nunca exponer tokens de Meta ni permitir INSERT anónimo desde el navegador.
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  channel text not null check (channel in ('whatsapp','instagram','web','other')),
  external_conversation_id text,
  status text not null default 'open' check (status in ('open','closed','archived')),
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  direction text not null check (direction in ('inbound','outbound')),
  message_type text not null default 'text',
  body text,
  external_message_id text,
  provider_payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (business_id, external_message_id)
);
create index if not exists idx_conversations_business_recent on public.conversations(business_id,last_message_at desc);
create index if not exists idx_messages_conversation_recent on public.messages(conversation_id,received_at desc);
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
create policy "members manage conversations" on public.conversations for all to authenticated using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
create policy "members view messages" on public.messages for select to authenticated using (public.is_business_member(business_id));
create policy "members add outbound messages" on public.messages for insert to authenticated with check (direction='outbound' and public.is_business_member(business_id));

-- WhatsApp Cloud API: channel-to-tenant mapping. Tokens/secrets stay in server-side secrets,
-- never in this table or the browser.
create table if not exists public.whatsapp_channels (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  phone_number_id text not null unique,
  display_phone_number text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists idx_whatsapp_channels_business on public.whatsapp_channels(business_id);
create unique index if not exists idx_customers_business_phone_unique
  on public.customers(business_id, phone) where phone is not null and phone <> '';
create unique index if not exists idx_conversations_one_open_per_customer_channel
  on public.conversations(business_id, customer_id, channel) where status = 'open';
alter table public.whatsapp_channels enable row level security;
create policy "members view whatsapp channels" on public.whatsapp_channels
  for select to authenticated using (public.is_business_member(business_id));
-- Channel registration/management is intentionally server-side during initial onboarding.

-- Atomic and idempotent webhook ingestion. Only service_role may execute this function.
create or replace function public.ingest_whatsapp_message(
  p_business_id uuid,
  p_phone text,
  p_customer_name text,
  p_message_body text,
  p_external_message_id text,
  p_external_conversation_id text,
  p_received_at timestamptz,
  p_message_type text default 'text'
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_customer_id uuid;
  v_conversation_id uuid;
  v_opportunity_id uuid;
  v_phone text;
begin
  v_phone := regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g');
  if v_phone = '' or p_external_message_id is null or p_business_id is null then
    raise exception 'Missing required WhatsApp message identity';
  end if;

  -- Serialize events for this tenant/contact so retries or near-simultaneous messages
  -- cannot create multiple open conversations/opportunities.
  perform pg_advisory_xact_lock(hashtextextended(p_business_id::text || ':' || v_phone, 0));

  if exists (select 1 from public.messages where business_id=p_business_id and external_message_id=p_external_message_id) then
    return jsonb_build_object('status','duplicate');
  end if;

  insert into public.customers (business_id, name, phone)
  values (p_business_id, coalesce(nullif(trim(p_customer_name),''), 'Contacto WhatsApp'), v_phone)
  on conflict (business_id, phone) where phone is not null and phone <> ''
  do update set
    name = case when public.customers.name in ('Contacto WhatsApp','') and excluded.name <> 'Contacto WhatsApp' then excluded.name else public.customers.name end,
    updated_at = now()
  returning id into v_customer_id;

  select id, opportunity_id into v_conversation_id, v_opportunity_id
  from public.conversations
  where business_id=p_business_id and customer_id=v_customer_id and channel='whatsapp' and status='open'
  order by last_message_at desc nulls last limit 1;

  if v_conversation_id is null then
    insert into public.opportunities (business_id, customer_id, title, amount, status, source, notes)
    values (p_business_id, v_customer_id, left(coalesce(nullif(trim(p_message_body),''),'Consulta por WhatsApp'), 180), 0, 'new', 'WhatsApp', 'Consulta recibida automáticamente por WhatsApp.')
    returning id into v_opportunity_id;

    insert into public.conversations (business_id, customer_id, opportunity_id, channel, external_conversation_id, last_message_at)
    values (p_business_id, v_customer_id, v_opportunity_id, 'whatsapp', p_external_conversation_id, coalesce(p_received_at, now()))
    returning id into v_conversation_id;
  end if;

  insert into public.messages (business_id, conversation_id, direction, message_type, body, external_message_id, received_at)
  values (p_business_id, v_conversation_id, 'inbound', coalesce(p_message_type,'text'), p_message_body, p_external_message_id, coalesce(p_received_at,now()));

  update public.conversations set last_message_at=coalesce(p_received_at,now()), updated_at=now()
  where id=v_conversation_id;

  return jsonb_build_object('status','stored','customer_id',v_customer_id,'conversation_id',v_conversation_id,'opportunity_id',v_opportunity_id);
end;
$$;
revoke all on function public.ingest_whatsapp_message(uuid,text,text,text,text,text,timestamptz,text) from public, anon, authenticated;
grant execute on function public.ingest_whatsapp_message(uuid,text,text,text,text,text,timestamptz,text) to service_role;
