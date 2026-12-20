-- FLOWY · General booking foundation
-- Services, reservable resources, weekly availability, date overrides and reservations.
-- Apply manually in Supabase SQL Editor after merging this migration.

create extension if not exists btree_gist;

create table if not exists public.business_services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 120),
  description text,
  duration_minutes integer not null default 60 check (duration_minutes between 5 and 1440),
  buffer_minutes integer not null default 0 check (buffer_minutes between 0 and 240),
  price numeric(12,2) check (price is null or price >= 0),
  currency text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);

create table if not exists public.business_booking_resources (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 120),
  resource_type text not null default 'general' check (resource_type in ('general','person','room','table','court','equipment','other')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);

create table if not exists public.business_service_resources (
  business_id uuid not null references public.businesses(id) on delete cascade,
  service_id uuid not null,
  resource_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (business_id, service_id, resource_id),
  foreign key (business_id, service_id) references public.business_services(business_id, id) on delete cascade,
  foreign key (business_id, resource_id) references public.business_booking_resources(business_id, id) on delete cascade
);

create table if not exists public.business_booking_hours (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  resource_id uuid not null,
  weekday smallint not null check (weekday between 0 and 6),
  opens_at time not null,
  closes_at time not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (closes_at > opens_at),
  unique (business_id, resource_id, weekday, opens_at),
  foreign key (business_id, resource_id) references public.business_booking_resources(business_id, id) on delete cascade
);

create table if not exists public.business_booking_exceptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  resource_id uuid not null,
  exception_date date not null,
  is_closed boolean not null default true,
  opens_at time,
  closes_at time,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (is_closed and opens_at is null and closes_at is null)
    or
    (not is_closed and opens_at is not null and closes_at is not null and closes_at > opens_at)
  ),
  unique (business_id, resource_id, exception_date),
  foreign key (business_id, resource_id) references public.business_booking_resources(business_id, id) on delete cascade
);

create table if not exists public.business_reservations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  service_id uuid not null,
  resource_id uuid not null,
  customer_id uuid references public.customers(id) on delete set null,
  guest_name text not null check (char_length(trim(guest_name)) between 2 and 120),
  guest_phone text,
  guest_email text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','confirmed','cancelled','completed','no_show','rejected')),
  source text not null default 'dashboard' check (source in ('dashboard','web','whatsapp','instagram','other')),
  notes text,
  cancellation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  foreign key (business_id, service_id) references public.business_services(business_id, id) on delete restrict,
  foreign key (business_id, resource_id) references public.business_booking_resources(business_id, id) on delete restrict
);

-- A resource can never have two active reservations for overlapping time ranges.
-- Cancelled/rejected reservations release the slot; pending requests temporarily hold it.
alter table public.business_reservations
  add constraint business_reservations_no_overlap
  exclude using gist (
    business_id with =,
    resource_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status in ('pending','confirmed'));

create index if not exists business_services_active_idx
  on public.business_services (business_id, is_active, name);
create index if not exists business_booking_resources_active_idx
  on public.business_booking_resources (business_id, is_active, name);
create index if not exists business_booking_hours_lookup_idx
  on public.business_booking_hours (business_id, resource_id, weekday);
create index if not exists business_booking_exceptions_date_idx
  on public.business_booking_exceptions (business_id, resource_id, exception_date);
create index if not exists business_reservations_calendar_idx
  on public.business_reservations (business_id, starts_at, status);
create index if not exists business_reservations_customer_idx
  on public.business_reservations (business_id, customer_id, starts_at desc);

-- Keep customer links tenant-safe even though customer IDs are globally unique.
create or replace function public.validate_business_reservation_customer()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.customer_id is not null and not exists (
    select 1 from public.customers c
    where c.id = new.customer_id and c.business_id = new.business_id
  ) then
    raise exception 'Reservation customer must belong to the same business';
  end if;

  if not exists (
    select 1 from public.business_services s
    where s.id = new.service_id and s.business_id = new.business_id and s.is_active
  ) then
    raise exception 'Reservation service is not active for this business';
  end if;

  if not exists (
    select 1 from public.business_booking_resources r
    where r.id = new.resource_id and r.business_id = new.business_id and r.is_active
  ) then
    raise exception 'Reservation resource is not active for this business';
  end if;

  if exists (
    select 1 from public.business_service_resources sr
    where sr.business_id = new.business_id and sr.service_id = new.service_id
  ) and not exists (
    select 1 from public.business_service_resources sr
    where sr.business_id = new.business_id
      and sr.service_id = new.service_id
      and sr.resource_id = new.resource_id
  ) then
    raise exception 'Resource is not enabled for this service';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_business_reservation_customer on public.business_reservations;
create trigger validate_business_reservation_customer
before insert or update of business_id, service_id, resource_id, customer_id
on public.business_reservations
for each row execute function public.validate_business_reservation_customer();

alter table public.business_services enable row level security;
alter table public.business_booking_resources enable row level security;
alter table public.business_service_resources enable row level security;
alter table public.business_booking_hours enable row level security;
alter table public.business_booking_exceptions enable row level security;
alter table public.business_reservations enable row level security;

drop policy if exists "Business members manage services" on public.business_services;
create policy "Business members manage services" on public.business_services
  for all to authenticated using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Business members manage booking resources" on public.business_booking_resources;
create policy "Business members manage booking resources" on public.business_booking_resources
  for all to authenticated using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Business members manage service resources" on public.business_service_resources;
create policy "Business members manage service resources" on public.business_service_resources
  for all to authenticated using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Business members manage booking hours" on public.business_booking_hours;
create policy "Business members manage booking hours" on public.business_booking_hours
  for all to authenticated using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Business members manage booking exceptions" on public.business_booking_exceptions;
create policy "Business members manage booking exceptions" on public.business_booking_exceptions
  for all to authenticated using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

drop policy if exists "Business members manage reservations" on public.business_reservations;
create policy "Business members manage reservations" on public.business_reservations
  for all to authenticated using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

grant select, insert, update, delete on public.business_services to authenticated;
grant select, insert, update, delete on public.business_booking_resources to authenticated;
grant select, insert, update, delete on public.business_service_resources to authenticated;
grant select, insert, update, delete on public.business_booking_hours to authenticated;
grant select, insert, update, delete on public.business_booking_exceptions to authenticated;
grant select, insert, update, delete on public.business_reservations to authenticated;
grant all on public.business_services to service_role;
grant all on public.business_booking_resources to service_role;
grant all on public.business_service_resources to service_role;
grant all on public.business_booking_hours to service_role;
grant all on public.business_booking_exceptions to service_role;
grant all on public.business_reservations to service_role;
