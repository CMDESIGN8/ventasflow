create table if not exists public.sales_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  request_key text not null,
  source text not null default 'web',
  status text not null default 'received'
    check (status in ('received','verifying','stock_verified','awaiting_customer','confirmed','unavailable','cancelled')),
  items jsonb not null default '[]'::jsonb
    check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  stock_verified boolean not null default false,
  stock_verified_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  confirmed_total numeric(12,2) check (confirmed_total is null or confirmed_total >= 0),
  currency text not null default 'ARS',
  vendor_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, request_key)
);

create index if not exists sales_requests_business_created_idx
  on public.sales_requests (business_id, created_at desc);

create index if not exists sales_requests_customer_idx
  on public.sales_requests (business_id, customer_id);

alter table public.sales_requests enable row level security;

grant select, insert, update on public.sales_requests to authenticated;
grant all on public.sales_requests to service_role;

drop policy if exists "Business members can read sales requests" on public.sales_requests;
create policy "Business members can read sales requests"
  on public.sales_requests for select to authenticated
  using (exists (
    select 1 from public.business_members member
    where member.business_id = sales_requests.business_id
      and member.user_id = auth.uid()
  ));

drop policy if exists "Business members can create sales requests" on public.sales_requests;
create policy "Business members can create sales requests"
  on public.sales_requests for insert to authenticated
  with check (exists (
    select 1 from public.business_members member
    where member.business_id = sales_requests.business_id
      and member.user_id = auth.uid()
  ));

drop policy if exists "Business members can update sales requests" on public.sales_requests;
create policy "Business members can update sales requests"
  on public.sales_requests for update to authenticated
  using (exists (
    select 1 from public.business_members member
    where member.business_id = sales_requests.business_id
      and member.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.business_members member
    where member.business_id = sales_requests.business_id
      and member.user_id = auth.uid()
  ));
