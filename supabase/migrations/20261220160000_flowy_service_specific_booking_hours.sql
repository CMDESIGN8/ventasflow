-- FLOWY · Independent schedules per service/resource pair
-- Legacy resource-only schedules remain valid for backward compatibility.
alter table public.business_booking_hours
  add column if not exists service_id uuid;

alter table public.business_booking_exceptions
  add column if not exists service_id uuid;

alter table public.business_booking_hours
  add constraint business_booking_hours_service_fk
  foreign key (business_id, service_id)
  references public.business_services(business_id, id)
  on delete cascade;

alter table public.business_booking_exceptions
  add constraint business_booking_exceptions_service_fk
  foreign key (business_id, service_id)
  references public.business_services(business_id, id)
  on delete cascade;

-- Replace old uniqueness rules so two services may use the same resource/time.
alter table public.business_booking_hours
  drop constraint if exists business_booking_hours_business_id_resource_id_weekday_opens_at_key;

create unique index if not exists business_booking_hours_service_unique
  on public.business_booking_hours (business_id, service_id, resource_id, weekday, opens_at)
  where service_id is not null;

create unique index if not exists business_booking_hours_legacy_unique
  on public.business_booking_hours (business_id, resource_id, weekday, opens_at)
  where service_id is null;

alter table public.business_booking_exceptions
  drop constraint if exists business_booking_exceptions_business_id_resource_id_exception_date_key;

create unique index if not exists business_booking_exceptions_service_unique
  on public.business_booking_exceptions (business_id, service_id, resource_id, exception_date)
  where service_id is not null;

create unique index if not exists business_booking_exceptions_legacy_unique
  on public.business_booking_exceptions (business_id, resource_id, exception_date)
  where service_id is null;

create index if not exists business_booking_hours_service_lookup_idx
  on public.business_booking_hours (business_id, service_id, resource_id, weekday);

create index if not exists business_booking_exceptions_service_date_idx
  on public.business_booking_exceptions (business_id, service_id, resource_id, exception_date);

notify pgrst, 'reload schema';
