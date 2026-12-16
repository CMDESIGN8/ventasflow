-- VENTA FLOW · Business memory foundation
-- Stores reviewed business knowledge and its conversation provenance.
-- No AI provider, automatic extraction, or public access is enabled by this migration.

create table if not exists public.business_knowledge (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category text not null default 'other'
    check (category in ('product','pricing','shipping','payments','hours','policy','faq','other')),
  title text not null check (length(trim(title)) between 2 and 160),
  content text not null check (length(trim(content)) between 2 and 4000),
  normalized_key text not null check (length(trim(normalized_key)) between 2 and 180),
  status text not null default 'suggested'
    check (status in ('suggested','confirmed','rejected','archived')),
  confidence numeric(4,3) not null default 0.500
    check (confidence >= 0 and confidence <= 1),
  valid_from timestamptz,
  valid_until timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, business_id),
  check (valid_until is null or valid_from is null or valid_until > valid_from)
);

create index if not exists idx_business_knowledge_tenant_status
  on public.business_knowledge (business_id, status, category, updated_at desc);

create index if not exists idx_business_knowledge_search
  on public.business_knowledge using gin (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(content, '') || ' ' || coalesce(normalized_key, ''))
  );

-- Composite unique keys must exist before the provenance foreign keys are declared.
create unique index if not exists idx_conversations_id_business
  on public.conversations (id, business_id);
create unique index if not exists idx_messages_id_business
  on public.messages (id, business_id);

-- Each knowledge item can cite multiple original messages. This keeps the
-- provenance auditable and allows future re-evaluation when source messages change.
create table if not exists public.business_knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  knowledge_id uuid not null,
  conversation_id uuid not null,
  message_id uuid not null,
  created_at timestamptz not null default now(),
  unique (knowledge_id, message_id),
  foreign key (knowledge_id, business_id)
    references public.business_knowledge(id, business_id) on delete cascade,
  foreign key (conversation_id, business_id)
    references public.conversations(id, business_id) on delete cascade,
  foreign key (message_id, business_id)
    references public.messages(id, business_id) on delete cascade
);

create index if not exists idx_business_knowledge_sources_knowledge
  on public.business_knowledge_sources (business_id, knowledge_id);
create index if not exists idx_business_knowledge_sources_message
  on public.business_knowledge_sources (business_id, message_id);


alter table public.business_knowledge enable row level security;
alter table public.business_knowledge_sources enable row level security;

drop policy if exists "business members read business knowledge" on public.business_knowledge;
create policy "business members read business knowledge"
  on public.business_knowledge for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "business members create business knowledge" on public.business_knowledge;
create policy "business members create business knowledge"
  on public.business_knowledge for insert to authenticated
  with check (public.is_business_member(business_id));

drop policy if exists "business members update business knowledge" on public.business_knowledge;
create policy "business members update business knowledge"
  on public.business_knowledge for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "business members delete business knowledge" on public.business_knowledge;
create policy "business members delete business knowledge"
  on public.business_knowledge for delete to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "business members read knowledge sources" on public.business_knowledge_sources;
create policy "business members read knowledge sources"
  on public.business_knowledge_sources for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "business members create knowledge sources" on public.business_knowledge_sources;
create policy "business members create knowledge sources"
  on public.business_knowledge_sources for insert to authenticated
  with check (
    public.is_business_member(business_id)
    and exists (
      select 1 from public.business_knowledge k
      where k.id = knowledge_id and k.business_id = business_knowledge_sources.business_id
    )
    and exists (
      select 1 from public.messages m
      where m.id = message_id
        and m.business_id = business_knowledge_sources.business_id
        and m.conversation_id = business_knowledge_sources.conversation_id
    )
  );

drop policy if exists "business members delete knowledge sources" on public.business_knowledge_sources;
create policy "business members delete knowledge sources"
  on public.business_knowledge_sources for delete to authenticated
  using (public.is_business_member(business_id));

-- Full-text retrieval is tenant-scoped and returns confirmed knowledge by default.
-- Suggested items can be included explicitly for a future review workflow.
create or replace function public.search_business_knowledge(
  p_business_id uuid,
  p_query text,
  p_limit integer default 8,
  p_include_suggested boolean default false
)
returns table (
  id uuid,
  category text,
  title text,
  content text,
  status text,
  confidence numeric,
  source_count bigint,
  updated_at timestamptz,
  relevance real
)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_query tsquery;
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 20);
begin
  if auth.uid() is null or not public.is_business_member(p_business_id) then
    raise exception 'Not authorized';
  end if;

  if length(trim(coalesce(p_query, ''))) < 2 then
    return;
  end if;

  v_query := websearch_to_tsquery('simple', trim(p_query));

  return query
  select
    k.id,
    k.category,
    k.title,
    k.content,
    k.status,
    k.confidence,
    (select count(*) from public.business_knowledge_sources s
      where s.business_id = k.business_id and s.knowledge_id = k.id) as source_count,
    k.updated_at,
    ts_rank(
      to_tsvector('simple', coalesce(k.title, '') || ' ' || coalesce(k.content, '') || ' ' || coalesce(k.normalized_key, '')),
      v_query
    ) as relevance
  from public.business_knowledge k
  where k.business_id = p_business_id
    and (k.status = 'confirmed' or (p_include_suggested and k.status = 'suggested'))
    and (k.valid_from is null or k.valid_from <= now())
    and (k.valid_until is null or k.valid_until > now())
    and to_tsvector('simple', coalesce(k.title, '') || ' ' || coalesce(k.content, '') || ' ' || coalesce(k.normalized_key, '')) @@ v_query
  order by relevance desc, k.updated_at desc
  limit v_limit;
end;
$$;

revoke all on function public.search_business_knowledge(uuid,text,integer,boolean) from public, anon;
grant execute on function public.search_business_knowledge(uuid,text,integer,boolean) to authenticated;

comment on table public.business_knowledge is
  'Tenant-scoped, reviewable business facts derived from conversations; not an AI model or automatic extractor.';
comment on table public.business_knowledge_sources is
  'Auditable links from each business knowledge item to source conversations and messages.';
comment on function public.search_business_knowledge(uuid,text,integer,boolean) is
  'Tenant-scoped full-text retrieval of currently valid confirmed business knowledge; suggested items are opt-in.';
