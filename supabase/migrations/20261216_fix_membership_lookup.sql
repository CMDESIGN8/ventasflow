-- VENTA FLOW · Fix authenticated workspace lookup permissions
-- Safe to run after the base schema and auth onboarding migration.

grant select on table public.business_members to authenticated;
grant select on table public.businesses to authenticated;
