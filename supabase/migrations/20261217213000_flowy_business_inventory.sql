-- FLOWY · Merchant-managed product variants and stock.
-- Apply manually in Supabase SQL Editor before deploying public-lead.

create table if not exists public.business_inventory (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category text not null default 'Otros' check (char_length(category) between 2 and 80),
  product_name text not null check (char_length(product_name) between 1 and 120),
  brand text,
  model text,
  color text,
  size text,
  sku text,
  price numeric(12,2) check (price is null or price >= 0),
  quantity integer not null default 0 check (quantity >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_inventory_lookup_idx
  on public.business_inventory (business_id, product_name, brand, color, size);
create index if not exists business_inventory_stock_idx
  on public.business_inventory (business_id, quantity) where quantity > 0;

alter table public.business_inventory enable row level security;

drop policy if exists "Business members can view inventory" on public.business_inventory;
create policy "Business members can view inventory"
  on public.business_inventory for select to authenticated
  using (exists (
    select 1 from public.business_members bm
    where bm.business_id = business_inventory.business_id
      and bm.user_id = auth.uid()
  ));

drop policy if exists "Business members can insert inventory" on public.business_inventory;
create policy "Business members can insert inventory"
  on public.business_inventory for insert to authenticated
  with check (exists (
    select 1 from public.business_members bm
    where bm.business_id = business_inventory.business_id
      and bm.user_id = auth.uid()
  ));

drop policy if exists "Business members can update inventory" on public.business_inventory;
create policy "Business members can update inventory"
  on public.business_inventory for update to authenticated
  using (exists (
    select 1 from public.business_members bm
    where bm.business_id = business_inventory.business_id
      and bm.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.business_members bm
    where bm.business_id = business_inventory.business_id
      and bm.user_id = auth.uid()
  ));

drop policy if exists "Business members can delete inventory" on public.business_inventory;
create policy "Business members can delete inventory"
  on public.business_inventory for delete to authenticated
  using (exists (
    select 1 from public.business_members bm
    where bm.business_id = business_inventory.business_id
      and bm.user_id = auth.uid()
  ));

grant select, insert, update, delete on public.business_inventory to authenticated;
grant all on public.business_inventory to service_role;
