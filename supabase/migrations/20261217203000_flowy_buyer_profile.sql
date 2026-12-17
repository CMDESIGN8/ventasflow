-- FLOWY · Progressive buyer profile captured from public chat messages.
-- Apply manually in Supabase SQL Editor before deploying public-lead.

alter table public.customers
  add column if not exists buyer_profile jsonb not null default '{}'::jsonb;
alter table public.opportunities
  add column if not exists buyer_profile jsonb not null default '{}'::jsonb;

alter table public.customers
  drop constraint if exists customers_buyer_profile_object;
alter table public.customers
  add constraint customers_buyer_profile_object check (jsonb_typeof(buyer_profile) = 'object');
alter table public.opportunities
  drop constraint if exists opportunities_buyer_profile_object;
alter table public.opportunities
  add constraint opportunities_buyer_profile_object check (jsonb_typeof(buyer_profile) = 'object');

create or replace function public.merge_public_buyer_profile(
  p_slug text,
  p_session_id uuid,
  p_profile jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_customer_id uuid;
  v_opportunity_id uuid;
  v_existing jsonb;
  v_merged jsonb := '{}'::jsonb;
  v_key text;
  v_values jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not authorized'; end if;
  if p_session_id is null or jsonb_typeof(coalesce(p_profile, '{}'::jsonb)) <> 'object' then
    raise exception 'Invalid buyer profile';
  end if;

  select id into v_business_id
  from public.businesses
  where slug = lower(trim(coalesce(p_slug, '')))
  limit 1;
  if v_business_id is null then return jsonb_build_object('status', 'not_found'); end if;

  select customer_id, opportunity_id
    into v_customer_id, v_opportunity_id
  from public.conversations
  where business_id = v_business_id
    and channel = 'web'
    and external_conversation_id = p_session_id::text
    and status = 'open'
  limit 1;
  if v_customer_id is null then return jsonb_build_object('status', 'conversation_not_found'); end if;

  select buyer_profile into v_existing
  from public.customers
  where id = v_customer_id and business_id = v_business_id
  for update;
  v_existing := coalesce(v_existing, '{}'::jsonb);

  for v_key, v_values in select key, value from jsonb_each(coalesce(p_profile, '{}'::jsonb))
  loop
    if v_key not in ('products','brands','models','sports','colors','sizes','categories') or jsonb_typeof(v_values) <> 'array' then
      continue;
    end if;
    v_merged := jsonb_set(
      v_merged,
      array[v_key],
      (
        select coalesce(jsonb_agg(to_jsonb(value) order by first_seen), '[]'::jsonb)
        from (
          select value, min(ord) as first_seen
          from (
            select value, ord
            from jsonb_array_elements_text(coalesce(v_existing -> v_key, '[]'::jsonb)) with ordinality as old(value, ord)
            union all
            select value, 1000 + ord
            from jsonb_array_elements_text(v_values) with ordinality as incoming(value, ord)
          ) combined
          group by value
        ) unique_values
      ),
      true
    );
  end loop;

  v_merged := v_existing || v_merged;
  update public.customers
  set buyer_profile = v_merged, updated_at = now()
  where id = v_customer_id and business_id = v_business_id;

  if v_opportunity_id is not null then
    update public.opportunities
    set buyer_profile = coalesce(buyer_profile, '{}'::jsonb) || v_merged,
        updated_at = now()
    where id = v_opportunity_id and business_id = v_business_id;
  end if;

  return jsonb_build_object('status', 'updated', 'customer_id', v_customer_id, 'opportunity_id', v_opportunity_id);
end;
$$;

revoke all on function public.merge_public_buyer_profile(text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.merge_public_buyer_profile(text,uuid,jsonb) to service_role;


-- Durable per-conversation cadence; unlike a capped message-history window,
-- this counter keeps working in long conversations.
alter table public.conversations
  add column if not exists customer_message_count integer not null default 0;

update public.conversations c
set customer_message_count = (
  select count(*)::integer
  from public.messages m
  where m.business_id = c.business_id
    and m.conversation_id = c.id
    and m.direction = 'inbound'
    and m.author = 'customer'
)
where c.channel = 'web';

create or replace function public.increment_web_customer_message_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.direction = 'inbound' and coalesce(new.author, 'customer') = 'customer' then
    update public.conversations
    set customer_message_count = customer_message_count + 1
    where id = new.conversation_id
      and business_id = new.business_id
      and channel = 'web';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_increment_web_customer_message_count on public.messages;
create trigger trg_increment_web_customer_message_count
after insert on public.messages
for each row execute function public.increment_web_customer_message_count();


-- When a conversation becomes a qualified opportunity later, carry over
-- the profile already collected while the visitor was still anonymous.
create or replace function public.copy_customer_buyer_profile_to_opportunity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.buyer_profile, '{}'::jsonb) = '{}'::jsonb then
    select coalesce(c.buyer_profile, '{}'::jsonb)
      into new.buyer_profile
    from public.customers c
    where c.id = new.customer_id
      and c.business_id = new.business_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_copy_customer_buyer_profile_to_opportunity on public.opportunities;
create trigger trg_copy_customer_buyer_profile_to_opportunity
before insert on public.opportunities
for each row execute function public.copy_customer_buyer_profile_to_opportunity();
