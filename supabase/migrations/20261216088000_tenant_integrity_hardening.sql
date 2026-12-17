-- VENTA FLOW · Tenant integrity hardening
-- Apply after 20261216_auth_onboarding.sql.
-- This migration intentionally fails if existing rows link records across businesses;
-- resolve those rows before retrying rather than silently rewriting customer data.

create unique index if not exists customers_business_id_id_uidx
  on public.customers (business_id, id);
create unique index if not exists opportunities_business_id_id_uidx
  on public.opportunities (business_id, id);
create unique index if not exists conversations_business_id_id_uidx
  on public.conversations (business_id, id);

do $$
begin
  if exists (
    select 1 from public.opportunities o
    left join public.customers c on c.id = o.customer_id and c.business_id = o.business_id
    where c.id is null
  ) then
    raise exception 'Tenant integrity check failed: opportunities reference customers from another business or missing customers.';
  end if;
  if exists (
    select 1 from public.follow_ups f
    left join public.opportunities o on o.id = f.opportunity_id and o.business_id = f.business_id
    where o.id is null
  ) then
    raise exception 'Tenant integrity check failed: follow_ups reference opportunities from another business or missing opportunities.';
  end if;
  if exists (
    select 1 from public.conversations c
    left join public.customers cu on cu.id = c.customer_id and cu.business_id = c.business_id
    where cu.id is null
  ) then
    raise exception 'Tenant integrity check failed: conversations reference customers from another business or missing customers.';
  end if;
  if exists (
    select 1 from public.conversations c
    join public.opportunities o on o.id = c.opportunity_id
    where c.opportunity_id is not null and c.business_id <> o.business_id
  ) then
    raise exception 'Tenant integrity check failed: conversations reference opportunities from another business.';
  end if;
  if exists (
    select 1 from public.activity_logs a
    join public.opportunities o on o.id = a.opportunity_id
    where a.opportunity_id is not null and a.business_id <> o.business_id
  ) then
    raise exception 'Tenant integrity check failed: activity_logs reference opportunities from another business.';
  end if;
  if exists (
    select 1 from public.messages m
    left join public.conversations c on c.id = m.conversation_id and c.business_id = m.business_id
    where c.id is null
  ) then
    raise exception 'Tenant integrity check failed: messages reference conversations from another business or missing conversations.';
  end if;
end;
$$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'opportunities_business_customer_fk') then
    alter table public.opportunities
      add constraint opportunities_business_customer_fk
      foreign key (business_id, customer_id)
      references public.customers (business_id, id)
      on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'follow_ups_business_opportunity_fk') then
    alter table public.follow_ups
      add constraint follow_ups_business_opportunity_fk
      foreign key (business_id, opportunity_id)
      references public.opportunities (business_id, id)
      on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'conversations_business_customer_fk') then
    alter table public.conversations
      add constraint conversations_business_customer_fk
      foreign key (business_id, customer_id)
      references public.customers (business_id, id)
      on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'conversations_business_opportunity_fk') then
    alter table public.conversations
      add constraint conversations_business_opportunity_fk
      foreign key (business_id, opportunity_id)
      references public.opportunities (business_id, id)
      on delete set null (opportunity_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'activity_logs_business_opportunity_fk') then
    alter table public.activity_logs
      add constraint activity_logs_business_opportunity_fk
      foreign key (business_id, opportunity_id)
      references public.opportunities (business_id, id)
      on delete set null (opportunity_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'messages_business_conversation_fk') then
    alter table public.messages
      add constraint messages_business_conversation_fk
      foreign key (business_id, conversation_id)
      references public.conversations (business_id, id)
      on delete cascade;
  end if;
end;
$$;

-- Minimum browser privileges. RLS policies remain responsible for tenant-level access.
grant select on public.businesses, public.business_members to authenticated;
grant select, insert, update, delete on
  public.customers, public.opportunities, public.follow_ups, public.activity_logs,
  public.conversations, public.messages, public.whatsapp_channels
to authenticated;
