-- VENTA FLOW · Conversation analysis v2
-- Separates customer demand signals from verified business knowledge.
-- No external AI, no automatic confirmation, and no customer-facing replies.

begin;

create table if not exists public.business_conversation_insights (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category text not null check (category in ('product_interest','purchase_intent','frequent_question','objection')),
  title text not null check (length(trim(title)) between 2 and 160),
  content text not null check (length(trim(content)) between 2 and 1800),
  normalized_key text not null check (length(trim(normalized_key)) between 2 and 240),
  occurrences integer not null default 1 check (occurrences > 0),
  status text not null default 'new' check (status in ('new','reviewed','dismissed')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  unique (id, business_id),
  unique (business_id, normalized_key)
);

create table if not exists public.business_conversation_insight_sources (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  insight_id uuid not null,
  conversation_id uuid not null,
  message_id uuid not null,
  created_at timestamptz not null default now(),
  unique (insight_id, message_id),
  foreign key (insight_id, business_id)
    references public.business_conversation_insights(id, business_id) on delete cascade,
  foreign key (conversation_id, business_id)
    references public.conversations(id, business_id) on delete cascade,
  foreign key (message_id, business_id)
    references public.messages(id, business_id) on delete cascade
);

create index if not exists idx_conversation_insights_tenant_status
  on public.business_conversation_insights (business_id, status, category, last_seen_at desc);
create index if not exists idx_conversation_insight_sources_insight
  on public.business_conversation_insight_sources (business_id, insight_id);

alter table public.business_conversation_insights enable row level security;
alter table public.business_conversation_insight_sources enable row level security;

drop policy if exists "business members read conversation insights" on public.business_conversation_insights;
create policy "business members read conversation insights"
  on public.business_conversation_insights for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "business members update conversation insights" on public.business_conversation_insights;
create policy "business members update conversation insights"
  on public.business_conversation_insights for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "business members read conversation insight sources" on public.business_conversation_insight_sources;
create policy "business members read conversation insight sources"
  on public.business_conversation_insight_sources for select to authenticated
  using (public.is_business_member(business_id));

grant select, update on public.business_conversation_insights to authenticated;
grant select on public.business_conversation_insight_sources to authenticated;

-- Business facts may only be learned from outbound merchant-side replies.
-- Customer inbound questions and requests are stored in the separate insights table.
create or replace function public.process_business_conversation_history(
  p_business_id uuid,
  p_limit integer default 500,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $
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
      and m.direction = 'outbound'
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

    if v_msg.body ~* '\\m(aceptamos|acepta|recibimos|se puede pagar|pod[eé]s pagar|puede pagar)\\M'
       and v_msg.body ~* '\\m(transferencia|efectivo|d[eé]bito|cr[eé]dito|mercado pago|modo|uala)\\M' then
      v_category := 'payments';
      v_title := 'Medios de pago mencionados';
    elsif v_msg.body ~* '\\m(env[ií]os|env[ií]o|delivery|entrega a domicilio|despachamos|retiro por|retirar por)\\M'
       and v_msg.body ~* '\\m(hacemos|tenemos|ofrecemos|realizamos|disponible|disponibles|s[ií])\\M' then
      v_category := 'shipping';
      v_title := 'Entrega o retiro mencionado';
    elsif v_msg.body ~* '\\m(horario|abrimos|abierto|abiertos|cerramos|atendemos)\\M'
       and v_msg.body ~* '\\m(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|hs|horas|am|pm)\\M' then
      v_category := 'hours';
      v_title := 'Horario de atención mencionado';
    elsif v_msg.body ~* '\\m(precio|precios|sale|cuesta|cuestan|valor|valen)\\M'
       and v_msg.body ~* '([$]|\\m(ars|pesos)\\M|[0-9]{2,})' then
      v_category := 'pricing';
      v_title := 'Precio mencionado';
    elsif v_msg.body ~* '\\m(tenemos|hay stock|disponible|disponibles|trabajamos con|vendemos)\\M'
       and v_msg.body ~* '\\m(producto|productos|modelo|modelos|talle|talles|color|colores|stock)\\M' then
      v_category := 'product';
      v_title := 'Producto o disponibilidad mencionada';
    end if;

    if v_category is null then continue; end if;

    v_key := left(v_category || ':' || regexp_replace(lower(v_msg.body), '[^a-z0-9]+', ' ', 'g'), 180);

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
        jsonb_build_object('extraction_method', 'rules_v2_outbound_only')
      )
      returning id into v_knowledge_id;
      v_created := v_created + 1;
    end if;

    insert into public.business_knowledge_sources (business_id, knowledge_id, conversation_id, message_id)
    values (p_business_id, v_knowledge_id, v_msg.conversation_id, v_msg.id)
    on conflict (knowledge_id, message_id) do nothing;

    if found then v_linked := v_linked + 1; end if;
  end loop;

  return jsonb_build_object(
    'status', 'completed',
    'messages_reviewed', v_processed,
    'knowledge_created', v_created,
    'sources_linked', v_linked,
    'limit_applied', v_limit
  );
end;
$;

revoke all on function public.process_business_conversation_history(uuid,integer,integer) from public, anon;
grant execute on function public.process_business_conversation_history(uuid,integer,integer) to authenticated;

create or replace function public.analyze_business_conversations(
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
  v_insight_id uuid;
  v_processed integer := 0;
  v_new_insights integer := 0;
  v_sources integer := 0;
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
  v_body text;
  v_normalized text;
  v_business_result jsonb;
  v_existing boolean;
begin
  if auth.uid() is null or not public.is_business_member(p_business_id) then
    raise exception 'Not authorized';
  end if;

  -- Keep the existing conservative extractor for explicit business facts.
  v_business_result := public.process_business_conversation_history(p_business_id, v_limit, p_offset);

  -- Customer messages are analyzed separately: they represent demand and questions,
  -- never confirmed facts about the merchant's catalog or stock.
  for v_msg in
    select m.id, m.conversation_id, c.customer_id, trim(m.body) as body, m.received_at
    from public.messages m
    join public.conversations c
      on c.id = m.conversation_id
     and c.business_id = m.business_id
    where m.business_id = p_business_id
      and m.direction = 'inbound'
      and m.message_type = 'text'
      and m.body is not null
      and length(trim(m.body)) between 3 and 1800
      and trim(m.body) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
      and trim(m.body) !~ '^[+]?[0-9 ()-]{8,}$'
    order by m.received_at, m.id
    limit v_limit
    offset greatest(coalesce(p_offset, 0), 0)
  loop
    v_processed := v_processed + 1;
    v_body := v_msg.body;
    v_normalized := lower(translate(v_body,
      'áéíóúüñÁÉÍÓÚÜÑ','aeiouunAEIOUUN'));
    v_normalized := trim(regexp_replace(v_normalized, '[^a-z0-9]+', ' ', 'g'));

    v_category := null;
    v_title := null;

    if v_normalized ~ '\m(quiero comprar|me lo llevo|me interesa|quiero uno|quiero una|necesito comprar|reservar|hacer un pedido)\M' then
      v_category := 'purchase_intent';
      v_title := 'Intención de compra';
    elsif v_normalized ~ '\m(muy caro|demasiado caro|no me sirve|no me queda|no llega|tarda mucho|es caro|esta caro)\M' then
      v_category := 'objection';
      v_title := 'Objeción o freno de compra';
    elsif v_normalized ~ '\m(zapatos?|zapatillas?|zapas|remeras?|camisetas?|musculosas?|shorts?|medias?|botines?|pantalones?|buzos?|camperas?|mochilas?|gorras?|producto|modelo|talle|talles|color|colores)\M' then
      v_category := 'product_interest';
      v_title := 'Producto o característica buscada';
    elsif v_normalized ~ '\m(cuanto|cuanto sale|precio|precios|tienen|tenes|hay stock|disponible|hacen envios|envian|aceptan|como puedo pagar|que horario)\M'
       or v_body like '%?%' then
      v_category := 'frequent_question';
      v_title := 'Pregunta frecuente';
    end if;

    if v_category is null then
      continue;
    end if;

    v_key := left(v_category || ':' || v_normalized, 240);

    select exists (
      select 1 from public.business_conversation_insights
      where business_id = p_business_id and normalized_key = v_key
    ) into v_existing;

    insert into public.business_conversation_insights (
      business_id, category, title, content, normalized_key,
      occurrences, status, first_seen_at, last_seen_at, metadata
    )
    values (
      p_business_id, v_category, v_title, v_body, v_key,
      1, 'new', coalesce(v_msg.received_at, now()), coalesce(v_msg.received_at, now()),
      jsonb_build_object('extraction_method', 'rules_v2')
    )
    on conflict (business_id, normalized_key) do update
      set last_seen_at = greatest(public.business_conversation_insights.last_seen_at, excluded.last_seen_at),
          content = case
            when length(excluded.content) > length(public.business_conversation_insights.content)
            then excluded.content else public.business_conversation_insights.content end
    returning id into v_insight_id;

    insert into public.business_conversation_insight_sources (
      business_id, insight_id, conversation_id, message_id
    )
    values (p_business_id, v_insight_id, v_msg.conversation_id, v_msg.id)
    on conflict (insight_id, message_id) do nothing;

    if found then
      if v_existing then
        update public.business_conversation_insights
        set occurrences = occurrences + 1,
            last_seen_at = greatest(last_seen_at, coalesce(v_msg.received_at, now()))
        where id = v_insight_id and business_id = p_business_id;
      end if;
      v_sources := v_sources + 1;
    end if;
  end loop;

  select count(*) into v_new_insights
  from public.business_conversation_insights
  where business_id = p_business_id and status = 'new';

  return jsonb_build_object(
    'status', 'completed',
    'messages_reviewed', coalesce((v_business_result->>'messages_reviewed')::integer, 0) + v_processed,
    'business_facts_created', coalesce((v_business_result->>'knowledge_created')::integer, 0),
    'customer_messages_reviewed', v_processed,
    'customer_insights_pending', v_new_insights,
    'insight_sources_linked', v_sources
  );
end;
$$;

revoke all on function public.analyze_business_conversations(uuid,integer,integer) from public, anon;
grant execute on function public.analyze_business_conversations(uuid,integer,integer) to authenticated;

comment on table public.business_conversation_insights is
  'Customer demand signals extracted from inbound conversations. These are not verified business facts and are never used as merchant knowledge.';
comment on function public.analyze_business_conversations(uuid,integer,integer) is
  'Separates explicit business knowledge candidates from customer interests, purchase intent, questions and objections. Rule-based; no automatic confirmation or AI provider.';

commit;
