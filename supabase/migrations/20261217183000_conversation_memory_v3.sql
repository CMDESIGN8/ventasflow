-- VENTA FLOW · Conversation memory v3
-- Author-aware learning, incremental analysis, approved answer pairs and human web replies.
-- Forward-only migration: does not rewrite previously applied migration files.

begin;

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
set local search_path = public, extensions;

-- Historical outbound messages cannot reliably be attributed to a human or bot.
-- Keep them as unknown so they are never silently treated as merchant knowledge.
alter table public.messages add column if not exists author text;
update public.messages
set author = case when direction = 'inbound' then 'customer' else 'unknown' end
where author is null;
alter table public.messages alter column author set default 'customer';
alter table public.messages alter column author set not null;
alter table public.messages drop constraint if exists messages_author_check;
alter table public.messages
  add constraint messages_author_check check (author in ('customer','bot','human','unknown'));
create index if not exists idx_messages_business_author_received
  on public.messages (business_id, author, received_at, id);

-- Human handoff state must exist before column-scoped grants and functions reference it.
alter table public.conversations
  add column if not exists human_takeover boolean not null default false;

-- Extend the existing column-scoped inbox grants; do not expose provider payloads.
grant select (author) on table public.messages to authenticated;
grant select (human_takeover) on table public.conversations to authenticated;

-- A durable cursor per business; new messages are processed once, regardless of
-- how many historical messages already exist.
create table if not exists public.business_conversation_analysis_state (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  last_processed_at timestamptz,
  last_message_id uuid,
  processed_count bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.business_conversation_analysis_state enable row level security;
drop policy if exists "business members read analysis state" on public.business_conversation_analysis_state;
create policy "business members read analysis state"
  on public.business_conversation_analysis_state for select to authenticated
  using (public.is_business_member(business_id));
grant select on public.business_conversation_analysis_state to authenticated;

alter table public.businesses add column if not exists chat_tone text not null default 'cercano';
alter table public.businesses drop constraint if exists businesses_chat_tone_check;
alter table public.businesses add constraint businesses_chat_tone_check check (chat_tone in ('cercano','formal','directo'));
grant update (chat_tone) on public.businesses to authenticated;
drop policy if exists "owners update business chat tone" on public.businesses;
create policy "owners update business chat tone"
  on public.businesses for update to authenticated
  using (public.has_business_role(id, array['owner']))
  with check (public.has_business_role(id, array['owner']));

-- Unanswered questions become reviewable answer pairs after a human reply.
create table if not exists public.business_answer_pairs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  conversation_id uuid not null,
  customer_id uuid,
  question_message_id uuid not null,
  answer_message_id uuid,
  question text not null check (length(trim(question)) between 3 and 1800),
  answer text,
  valid_until timestamptz,
  category text not null default 'general'
    check (category in ('shipping','payments','hours','pricing','product','general')),
  status text not null default 'awaiting_human'
    check (status in ('awaiting_human','needs_review','approved','dismissed')),
  similarity_threshold numeric(4,3) not null default 0.380
    check (similarity_threshold between 0.200 and 0.950),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  approved_at timestamptz,
  unique (business_id, question_message_id),
  foreign key (conversation_id, business_id)
    references public.conversations(id, business_id) on delete cascade,
  foreign key (business_id, customer_id)
    references public.customers(business_id, id) on delete set null (customer_id),
  foreign key (question_message_id, business_id)
    references public.messages(id, business_id) on delete cascade,
  foreign key (answer_message_id, business_id)
    references public.messages(id, business_id) on delete set null (answer_message_id)
);

create index if not exists idx_answer_pairs_business_status
  on public.business_answer_pairs (business_id, status, updated_at desc);
create index if not exists idx_answer_pairs_question_trgm
  on public.business_answer_pairs using gin (question gin_trgm_ops);
create index if not exists idx_answer_pairs_question_fts
  on public.business_answer_pairs using gin (to_tsvector('simple', question));

alter table public.business_answer_pairs enable row level security;
drop policy if exists "business members read answer pairs" on public.business_answer_pairs;
create policy "business members read answer pairs"
  on public.business_answer_pairs for select to authenticated
  using (public.is_business_member(business_id));
drop policy if exists "business members review answer pairs" on public.business_answer_pairs;
create policy "business members review answer pairs"
  on public.business_answer_pairs for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));
grant select, update on public.business_answer_pairs to authenticated;

-- Fix the historical extractor permanently: only explicit human-authored
-- outbound messages can become candidate business facts.
create or replace function public.process_business_conversation_history(
  p_business_id uuid,
  p_limit integer default 500,
  p_offset integer default 0
) returns jsonb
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
    join public.conversations c on c.id = m.conversation_id and c.business_id = m.business_id
    where m.business_id = p_business_id
      and m.direction = 'outbound'
      and m.author = 'human'
      and m.message_type = 'text'
      and m.body is not null
      and length(trim(m.body)) between 8 and 1800
    order by m.created_at, m.id
    limit v_limit offset greatest(coalesce(p_offset, 0), 0)
  loop
    v_processed := v_processed + 1;
    v_category := null;
    v_title := null;

    if v_msg.body ~* '\m(aceptamos|acepta|recibimos|se puede pagar|pod[eé]s pagar|puede pagar)\M'
       and v_msg.body ~* '\m(transferencia|efectivo|d[eé]bito|cr[eé]dito|mercado pago|modo|uala)\M' then
      v_category := 'payments'; v_title := 'Medios de pago mencionados';
    elsif v_msg.body ~* '\m(env[ií]os|env[ií]o|delivery|entrega a domicilio|despachamos|retiro por|retirar por)\M'
       and v_msg.body ~* '\m(hacemos|tenemos|ofrecemos|realizamos|disponible|disponibles|s[ií])\M' then
      v_category := 'shipping'; v_title := 'Entrega o retiro mencionado';
    elsif v_msg.body ~* '\m(horario|abrimos|abierto|abiertos|cerramos|atendemos)\M'
       and v_msg.body ~* '\m(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|hs|horas|am|pm)\M' then
      v_category := 'hours'; v_title := 'Horario de atención mencionado';
    end if;
    if v_category is null then continue; end if;

    v_key := left(v_category || ':' || regexp_replace(lower(v_msg.body), '[^a-z0-9]+', ' ', 'g'), 180);
    select k.id into v_knowledge_id
    from public.business_knowledge k
    where k.business_id = p_business_id and k.category = v_category
      and k.normalized_key = v_key and k.status in ('suggested','confirmed')
    order by (k.status = 'confirmed') desc, k.updated_at desc limit 1;

    if v_knowledge_id is null then
      insert into public.business_knowledge
        (business_id, category, title, content, normalized_key, status, confidence, metadata)
      values
        (p_business_id, v_category, v_title, v_msg.body, v_key, 'suggested', 0.650,
         jsonb_build_object('extraction_method','rules_v3_human_only'))
      returning id into v_knowledge_id;
      v_created := v_created + 1;
    end if;

    insert into public.business_knowledge_sources (business_id, knowledge_id, conversation_id, message_id)
    values (p_business_id, v_knowledge_id, v_msg.conversation_id, v_msg.id)
    on conflict (knowledge_id, message_id) do nothing;
    if found then v_linked := v_linked + 1; end if;
  end loop;

  return jsonb_build_object('status','completed','messages_reviewed',v_processed,
    'knowledge_created',v_created,'sources_linked',v_linked,'limit_applied',v_limit);
end;
$$;
revoke all on function public.process_business_conversation_history(uuid,integer,integer) from public, anon;
grant execute on function public.process_business_conversation_history(uuid,integer,integer) to authenticated;

-- Incremental combined analyzer: one chronological cursor per business.
create or replace function public.analyze_business_conversations(
  p_business_id uuid,
  p_limit integer default 500,
  p_offset integer default 0
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_msg record;
  v_limit integer := least(greatest(coalesce(p_limit,500),1),1000);
  v_processed integer := 0;
  v_facts_created integer := 0;
  v_insights_added integer := 0;
  v_pending_count integer := 0;
  v_sources integer := 0;
  v_last_at timestamptz;
  v_last_id uuid;
  v_category text;
  v_title text;
  v_key text;
  v_knowledge_id uuid;
  v_insight_id uuid;
  v_normalized text;
  v_existing boolean;
begin
  if auth.uid() is null or not public.is_business_member(p_business_id) then
    raise exception 'Not authorized';
  end if;

  insert into public.business_conversation_analysis_state (business_id)
  values (p_business_id) on conflict (business_id) do nothing;

  select last_processed_at, last_message_id
    into v_last_at, v_last_id
  from public.business_conversation_analysis_state
  where business_id = p_business_id
  for update;

  for v_msg in
    select m.id, m.conversation_id, m.direction, m.author, trim(m.body) as body, m.received_at, m.created_at
    from public.messages m
    join public.conversations c on c.id = m.conversation_id and c.business_id = m.business_id
    where m.business_id = p_business_id
      and m.message_type = 'text'
      and m.body is not null
      and length(trim(m.body)) between 3 and 1800
      and (v_last_at is null or (m.created_at, m.id) > (v_last_at, v_last_id))
    order by m.created_at, m.id
    limit v_limit
  loop
    v_processed := v_processed + 1;
    v_category := null;
    v_title := null;

    if v_msg.direction = 'outbound' and v_msg.author = 'human' and length(v_msg.body) >= 8 then
      if v_msg.body ~* '\m(aceptamos|acepta|recibimos|se puede pagar|pod[eé]s pagar|puede pagar)\M'
         and v_msg.body ~* '\m(transferencia|efectivo|d[eé]bito|cr[eé]dito|mercado pago|modo|uala)\M' then
        v_category := 'payments'; v_title := 'Medios de pago mencionados';
      elsif v_msg.body ~* '\m(env[ií]os|env[ií]o|delivery|entrega a domicilio|despachamos|retiro por|retirar por)\M'
         and v_msg.body ~* '\m(hacemos|tenemos|ofrecemos|realizamos|disponible|disponibles|s[ií])\M' then
        v_category := 'shipping'; v_title := 'Entrega o retiro mencionado';
      elsif v_msg.body ~* '\m(horario|abrimos|abierto|abiertos|cerramos|atendemos)\M'
         and v_msg.body ~* '\m(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|hs|horas|am|pm)\M' then
        v_category := 'hours'; v_title := 'Horario de atención mencionado';
      end if;

      if v_category is not null then
        v_key := left(v_category || ':' || regexp_replace(lower(v_msg.body), '[^a-z0-9]+', ' ', 'g'), 180);
        select id into v_knowledge_id from public.business_knowledge
        where business_id = p_business_id and normalized_key = v_key
          and status in ('suggested','confirmed') limit 1;
        if v_knowledge_id is null then
          insert into public.business_knowledge
            (business_id,category,title,content,normalized_key,status,confidence,metadata)
          values
            (p_business_id,v_category,v_title,v_msg.body,v_key,'suggested',0.650,
             jsonb_build_object('extraction_method','rules_v3_human_only'))
          returning id into v_knowledge_id;
          v_facts_created := v_facts_created + 1;
        end if;
        insert into public.business_knowledge_sources (business_id,knowledge_id,conversation_id,message_id)
        values (p_business_id,v_knowledge_id,v_msg.conversation_id,v_msg.id)
        on conflict (knowledge_id,message_id) do nothing;
        if found then v_sources := v_sources + 1; end if;
      end if;

    elsif v_msg.direction = 'inbound' and v_msg.author = 'customer' then
      v_normalized := lower(translate(v_msg.body,'áéíóúüñÁÉÍÓÚÜÑ','aeiouunAEIOUUN'));
      v_normalized := trim(regexp_replace(v_normalized,'[^a-z0-9]+',' ','g'));
      if v_normalized ~ '\m(quiero comprar|me lo llevo|me interesa|quiero uno|quiero una|necesito comprar|reservar|hacer un pedido)\M' then
        v_category := 'purchase_intent'; v_title := 'Intención de compra';
      elsif v_normalized ~ '\m(muy caro|demasiado caro|no me sirve|no me queda|no llega|tarda mucho|es caro|esta caro)\M' then
        v_category := 'objection'; v_title := 'Objeción o freno de compra';
      elsif v_normalized ~ '\m(zapatos?|zapatillas?|zapas|remeras?|camisetas?|musculosas?|shorts?|medias?|botines?|pantalones?|buzos?|camperas?|mochilas?|gorras?|producto|modelo|talle|talles|color|colores)\M' then
        v_category := 'product_interest'; v_title := 'Producto o característica buscada';
      elsif v_normalized ~ '\m(cuanto|precio|precios|tienen|tenes|hay stock|disponible|envios|envian|aceptan|pagar|horario)\M' or v_msg.body like '%?%' then
        v_category := 'frequent_question'; v_title := 'Pregunta frecuente';
      end if;

      if v_category is not null then
        v_key := left(v_category || ':' || v_normalized,240);
        select exists(select 1 from public.business_conversation_insights
          where business_id = p_business_id and normalized_key = v_key) into v_existing;
        insert into public.business_conversation_insights
          (business_id,category,title,content,normalized_key,occurrences,status,first_seen_at,last_seen_at,metadata)
        values
          (p_business_id,v_category,v_title,v_msg.body,v_key,1,'new',coalesce(v_msg.received_at,now()),coalesce(v_msg.received_at,now()),
           jsonb_build_object('extraction_method','rules_v3_customer_only'))
        on conflict (business_id,normalized_key) do update
          set last_seen_at = greatest(public.business_conversation_insights.last_seen_at,excluded.last_seen_at),
              content = case when length(excluded.content)>length(public.business_conversation_insights.content)
                then excluded.content else public.business_conversation_insights.content end
        returning id into v_insight_id;
        insert into public.business_conversation_insight_sources (business_id,insight_id,conversation_id,message_id)
        values (p_business_id,v_insight_id,v_msg.conversation_id,v_msg.id)
        on conflict (insight_id,message_id) do nothing;
        if found then v_sources := v_sources + 1; v_insights_added := v_insights_added + 1; end if;
      end if;
    end if;

    v_last_at := v_msg.created_at;
    v_last_id := v_msg.id;
  end loop;

  update public.business_conversation_analysis_state
  set last_processed_at = v_last_at,
      last_message_id = v_last_id,
      processed_count = processed_count + v_processed,
      updated_at = now()
  where business_id = p_business_id;

  select count(*) into v_pending_count from public.business_conversation_insights
  where business_id=p_business_id and status='new';

  return jsonb_build_object(
    'status','completed',
    'messages_reviewed',v_processed,
    'business_facts_created',v_facts_created,
    'customer_insights_pending',v_pending_count,
    'sources_linked',v_sources,
    'cursor_at',v_last_at,
    'cursor_message_id',v_last_id,
    'processed_total',(select processed_count from public.business_conversation_analysis_state where business_id=p_business_id),
    'has_more',v_processed = v_limit
  );
end;
$$;
revoke all on function public.analyze_business_conversations(uuid,integer,integer) from public, anon;
grant execute on function public.analyze_business_conversations(uuid,integer,integer) to authenticated;

-- Pending question intake: service-role only, scoped by public business slug and session.
create or replace function public.create_pending_chat_question(
  p_slug text, p_session_id uuid, p_question text, p_category text default 'general'
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_conversation_id uuid;
  v_customer_id uuid;
  v_message_id uuid;
  v_pair_id uuid;
  v_question text := trim(coalesce(p_question,''));
  v_category text := case when p_category in ('shipping','payments','hours','pricing','product','general') then p_category else 'general' end;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Not authorized'; end if;
  if length(v_question) < 3 or length(v_question) > 1800 then raise exception 'Invalid question'; end if;
  select id into v_business_id from public.businesses where slug=lower(trim(coalesce(p_slug,''))) limit 1;
  if v_business_id is null then return jsonb_build_object('status','not_found'); end if;
  select id,customer_id into v_conversation_id,v_customer_id from public.conversations
  where business_id=v_business_id and channel='web' and external_conversation_id=p_session_id::text and status='open'
  limit 1;
  if v_conversation_id is null then return jsonb_build_object('status','conversation_not_found'); end if;
  select id into v_message_id from public.messages
  where business_id=v_business_id and conversation_id=v_conversation_id and direction='inbound'
    and author='customer' and body=v_question
  order by received_at desc,id desc limit 1;
  if v_message_id is null then return jsonb_build_object('status','message_not_found'); end if;
  insert into public.business_answer_pairs
    (business_id,conversation_id,customer_id,question_message_id,question,category,status)
  values
    (v_business_id,v_conversation_id,v_customer_id,v_message_id,v_question,v_category,'awaiting_human')
  on conflict (business_id,question_message_id) do nothing
  returning id into v_pair_id;
  if v_pair_id is null then
    select id into v_pair_id from public.business_answer_pairs
    where business_id=v_business_id and question_message_id=v_message_id;
  end if;
  return jsonb_build_object('status','pending','answer_pair_id',v_pair_id);
end;
$$;
revoke all on function public.create_pending_chat_question(text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.create_pending_chat_question(text,uuid,text,text) to service_role;

-- Human answer from the CRM web inbox. This is the only browser path that writes
-- human-authored web messages and completes the pending Q/A pair.
create or replace function public.send_web_chat_human_reply(
  p_business_id uuid, p_conversation_id uuid, p_body text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message_id uuid;
  v_body text := trim(coalesce(p_body,''));
  v_conversation public.conversations%rowtype;
  v_pair_id uuid;
begin
  if auth.uid() is null or not public.is_business_member(p_business_id) then raise exception 'Not authorized'; end if;
  if length(v_body)<1 or length(v_body)>4096 then raise exception 'Invalid message'; end if;
  select * into v_conversation from public.conversations
  where id=p_conversation_id and business_id=p_business_id and channel='web' and status='open'
  for update;
  if not found then raise exception 'Web conversation not found or closed'; end if;

  insert into public.messages (business_id,conversation_id,direction,author,message_type,body,status,received_at)
  values (p_business_id,p_conversation_id,'outbound','human','text',v_body,'sent',now())
  returning id into v_message_id;

  select id into v_pair_id from public.business_answer_pairs
  where business_id=p_business_id and conversation_id=p_conversation_id and status='awaiting_human'
  order by created_at desc limit 1 for update;
  if v_pair_id is not null then
    update public.business_answer_pairs
    set answer=v_body,answer_message_id=v_message_id,status='needs_review',updated_at=now()
    where id=v_pair_id and business_id=p_business_id;
  end if;

  update public.conversations set last_message_at=now(),updated_at=now(),human_takeover=true
  where id=p_conversation_id and business_id=p_business_id;
  return jsonb_build_object('status','sent','message_id',v_message_id,'answer_pair_id',v_pair_id);
end;
$$;
revoke all on function public.send_web_chat_human_reply(uuid,uuid,text) from public,anon;
grant execute on function public.send_web_chat_human_reply(uuid,uuid,text) to authenticated;

-- Search only approved pairs. The caller supplies the detected intent category;
-- similarity is combined with PostgreSQL full-text matching.
create or replace function public.search_approved_chat_answers(
  p_business_id uuid, p_query text, p_category text default 'general', p_limit integer default 5
) returns table(answer_pair_id uuid, question text, answer text, category text, score real)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Not authorized'; end if;
  perform set_config('pg_trgm.similarity_threshold','0.28',true);
  return query
  select a.id,a.question,a.answer,a.category,
    (
      greatest(
        similarity(a.question,trim(coalesce(p_query,''))),
        case when to_tsvector('simple',a.question) @@ plainto_tsquery('simple',trim(coalesce(p_query,''))) then 0.55 else 0 end
      ) + case when a.category=p_category and p_category<>'general' then 0.08 else 0 end
    )::real as score
  from public.business_answer_pairs a
  where a.business_id=p_business_id and a.status='approved' and a.answer is not null
    and (a.valid_until is null or a.valid_until>now())
    and (
      a.question % trim(coalesce(p_query,''))
      or to_tsvector('simple',a.question) @@ plainto_tsquery('simple',trim(coalesce(p_query,'')))
    )
  order by score desc,a.updated_at desc
  limit least(greatest(coalesce(p_limit,5),1),10);
end;
$$;
revoke all on function public.search_approved_chat_answers(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.search_approved_chat_answers(uuid,text,text,integer) to service_role;

-- Extend the existing context RPC without losing returning-customer history.
create or replace function public.get_public_chat_context(
  p_slug text, p_session_id uuid, p_query text default ''
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_business_name text;
  v_chat_tone text;
  v_conversation_id uuid;
  v_customer_id uuid;
  v_human_takeover boolean := false;
  v_messages jsonb := '[]'::jsonb;
  v_customer_history jsonb := '[]'::jsonb;
  v_knowledge jsonb := '[]'::jsonb;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Not authorized'; end if;
  select b.id,b.name,b.chat_tone into v_business_id,v_business_name,v_chat_tone
  from public.businesses b where b.slug=lower(trim(coalesce(p_slug,''))) limit 1;
  if v_business_id is null then return jsonb_build_object('status','not_found'); end if;

  select c.id,c.customer_id,c.human_takeover into v_conversation_id,v_customer_id,v_human_takeover
  from public.conversations c
  where c.business_id=v_business_id and c.channel='web'
    and c.external_conversation_id=p_session_id::text and c.status='open'
  limit 1;

  if v_conversation_id is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
      'direction',recent.direction,'author',recent.author,'body',recent.body,'received_at',recent.received_at
    ) order by recent.received_at asc),'[]'::jsonb)
    into v_messages
    from (
      select m.direction,m.author,m.body,m.received_at
      from public.messages m
      where m.business_id=v_business_id and m.conversation_id=v_conversation_id
        and m.message_type='text' and m.body is not null
      order by m.received_at desc,m.id desc limit 20
    ) recent;

    select coalesce(jsonb_agg(jsonb_build_object(
      'direction',recent.direction,'author',recent.author,'body',recent.body,'received_at',recent.received_at
    ) order by recent.received_at asc),'[]'::jsonb)
    into v_customer_history
    from (
      select m.direction,m.author,m.body,m.received_at
      from public.messages m
      join public.conversations c on c.id=m.conversation_id and c.business_id=m.business_id
      where m.business_id=v_business_id and c.customer_id=v_customer_id
        and m.message_type='text' and m.body is not null
      order by m.received_at desc,m.id desc limit 30
    ) recent;
  end if;

  select coalesce(jsonb_agg(item),'[]'::jsonb) into v_knowledge
  from (
    select jsonb_build_object('category',k.category,'title',k.title,'content',k.content,
      'normalized_key',k.normalized_key,'updated_at',k.updated_at) as item
    from public.business_knowledge k
    where k.business_id=v_business_id and k.status='confirmed'
      and (k.valid_from is null or k.valid_from<=now())
      and (k.valid_until is null or k.valid_until>now())
      and k.category <> 'pricing'
      and not (k.category='product' and k.content ~* '\m(stock|quedan|queda|disponible|agotado|talle|talles)\M')
    order by k.updated_at desc limit 50
  ) facts;

  return jsonb_build_object('status','accepted','business_id',v_business_id,
    'business_name',v_business_name,'chat_tone',v_chat_tone,
    'conversation_id',v_conversation_id,'customer_id',v_customer_id,'human_takeover',v_human_takeover,
    'messages',v_messages,'customer_history',v_customer_history,'knowledge',v_knowledge);
end;
$$;
revoke all on function public.get_public_chat_context(text,uuid,text) from public,anon,authenticated;
grant execute on function public.get_public_chat_context(text,uuid,text) to service_role;

-- Existing automated assistant replies must be marked as bot, never human.
create or replace function public.save_public_chat_reply(
  p_slug text, p_session_id uuid, p_reply text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_conversation_id uuid;
  v_message_id uuid;
  v_second_message_id uuid;
  v_reply text := trim(coalesce(p_reply,''));
  v_first text;
  v_second text;
  v_split integer := 0;
  v_boundary integer := 0;
  v_parts jsonb;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Not authorized'; end if;
  if length(v_reply)<1 or length(v_reply)>1800 then raise exception 'Invalid reply'; end if;
  select id into v_business_id from public.businesses where slug=lower(trim(coalesce(p_slug,''))) limit 1;
  if v_business_id is null then raise exception 'Business not found'; end if;
  select id into v_conversation_id from public.conversations
  where business_id=v_business_id and channel='web' and external_conversation_id=p_session_id::text and status='open'
  limit 1;
  if v_conversation_id is null then raise exception 'Conversation not found'; end if;

  if length(v_reply)>260 then
    v_boundary := position('. ' in substring(v_reply from 160));
    if v_boundary>0 then
      v_split := 159 + v_boundary;
    else
      v_boundary := position(' ' in substring(v_reply from 180));
      if v_boundary>0 then v_split := 179 + v_boundary; end if;
    end if;
  end if;

  if v_split>0 and v_split<length(v_reply) then
    v_first := trim(substring(v_reply from 1 for v_split));
    v_second := trim(substring(v_reply from v_split+1));
  else
    v_first := v_reply;
    v_second := null;
  end if;

  insert into public.messages (business_id,conversation_id,direction,author,message_type,body,received_at)
  values (v_business_id,v_conversation_id,'outbound','bot','text',v_first,now())
  returning id into v_message_id;

  v_parts := jsonb_build_array(v_first);
  if v_second is not null and v_second<>'' then
    insert into public.messages (business_id,conversation_id,direction,author,message_type,body,received_at)
    values (v_business_id,v_conversation_id,'outbound','bot','text',v_second,now()+interval '1 millisecond')
    returning id into v_second_message_id;
    v_parts := v_parts || jsonb_build_array(v_second);
  end if;

  update public.conversations set last_message_at=now(),updated_at=now()
  where id=v_conversation_id and business_id=v_business_id;
  return jsonb_build_object('status','saved','conversation_id',v_conversation_id,
    'message_id',v_message_id,'reply_parts',v_parts);
end;
$$;
revoke all on function public.save_public_chat_reply(text,uuid,text) from public,anon,authenticated;
grant execute on function public.save_public_chat_reply(text,uuid,text) to service_role;


-- Human handoff: once the merchant replies in the web inbox, automation pauses
-- until the merchant explicitly returns the conversation to Lupi.
create or replace function public.set_web_chat_human_takeover(
  p_business_id uuid, p_conversation_id uuid, p_enabled boolean
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_business_member(p_business_id) then
    raise exception 'Not authorized';
  end if;
  update public.conversations
  set human_takeover=coalesce(p_enabled,false),updated_at=now()
  where id=p_conversation_id and business_id=p_business_id and channel='web';
  if not found then raise exception 'Web conversation not found'; end if;
  return jsonb_build_object('status','updated','human_takeover',coalesce(p_enabled,false));
end;
$$;
revoke all on function public.set_web_chat_human_takeover(uuid,uuid,boolean) from public,anon;
grant execute on function public.set_web_chat_human_takeover(uuid,uuid,boolean) to authenticated;

commit;
