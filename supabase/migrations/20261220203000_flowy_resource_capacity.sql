-- FLOWY · Concurrent booking capacity per resource
-- A shared resource (for example, a restaurant dining room) can host overlapping
-- reservations until its simultaneous guest capacity is reached.
alter table public.business_booking_resources
  add column if not exists capacity integer not null default 1
  check (capacity between 1 and 1000);

update public.business_booking_resources r
set capacity = 40
where r.resource_type = 'room'
  and r.capacity = 1
  and exists (
    select 1
    from public.business_service_resources sr
    join public.business_services s
      on s.id = sr.service_id and s.business_id = sr.business_id
    where sr.business_id = r.business_id
      and sr.resource_id = r.id
      and s.requires_party_size
  );

-- Replace the one-reservation-per-resource exclusion rule with a serialized
-- capacity check. The advisory lock prevents concurrent requests from
-- consuming the same remaining seats.
alter table public.business_reservations
  drop constraint if exists business_reservations_no_overlap;

create or replace function public.enforce_business_reservation_capacity()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  resource_capacity integer;
  already_reserved integer;
begin
  if new.status not in ('pending', 'confirmed') then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(new.business_id::text || ':' || new.resource_id::text, 0)
  );

  select r.capacity into resource_capacity
  from public.business_booking_resources r
  where r.id = new.resource_id
    and r.business_id = new.business_id
    and r.is_active;

  if resource_capacity is null then
    raise exception 'Booking resource is not active';
  end if;

  select coalesce(sum(coalesce(br.party_size, 1)), 0)::integer
    into already_reserved
  from public.business_reservations br
  where br.business_id = new.business_id
    and br.resource_id = new.resource_id
    and br.status in ('pending', 'confirmed')
    and br.id is distinct from new.id
    and br.starts_at < new.ends_at
    and br.ends_at > new.starts_at;

  if already_reserved + coalesce(new.party_size, 1) > resource_capacity then
    raise exception 'Booking resource capacity exceeded'
      using errcode = '23P01';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_business_reservation_capacity on public.business_reservations;
create trigger enforce_business_reservation_capacity
before insert or update of business_id, resource_id, starts_at, ends_at, status, party_size
on public.business_reservations
for each row execute function public.enforce_business_reservation_capacity();

create index if not exists business_reservations_resource_capacity_idx
  on public.business_reservations (business_id, resource_id, starts_at, ends_at)
  where status in ('pending', 'confirmed');

notify pgrst, 'reload schema';
