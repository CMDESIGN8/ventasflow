-- FLOWY · Fix the legacy booking-hours uniqueness constraint.
-- Migration 20261220160000 added service-specific indexes, but its DROP
-- CONSTRAINT identifier exceeded PostgreSQL's 63-byte name limit. PostgreSQL
-- truncated that identifier, leaving the old resource-only constraint active.
alter table public.business_booking_hours
  drop constraint if exists business_booking_hours_business_id_resource_id_weekday_open_key;

-- Retain separate uniqueness rules for service-specific and legacy schedules.
create unique index if not exists business_booking_hours_service_unique
  on public.business_booking_hours (business_id, service_id, resource_id, weekday, opens_at)
  where service_id is not null;

create unique index if not exists business_booking_hours_legacy_unique
  on public.business_booking_hours (business_id, resource_id, weekday, opens_at)
  where service_id is null;

notify pgrst, 'reload schema';
