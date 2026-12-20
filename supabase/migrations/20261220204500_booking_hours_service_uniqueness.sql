-- FLOWY · Allow independent schedules per service and resource.
-- The previous unique key ignored service_id, so two services assigned to the
-- same professional/resource could not share the same weekday opening time.
alter table public.business_booking_hours
  drop constraint if exists business_booking_hours_business_id_resource_id_weekday_open_key;

-- If the legacy key was created as a standalone index rather than a table
-- constraint, remove it as well.
drop index if exists public.business_booking_hours_business_id_resource_id_weekday_open_key;

-- Keep duplicate protection, but scope it to the service too. COALESCE makes
-- legacy rows with a NULL service_id participate in uniqueness consistently.
create unique index if not exists business_booking_hours_service_slot_key
  on public.business_booking_hours (
    business_id,
    resource_id,
    weekday,
    opens_at,
    (coalesce(service_id, '00000000-0000-0000-0000-000000000000'::uuid))
  );

notify pgrst, 'reload schema';
