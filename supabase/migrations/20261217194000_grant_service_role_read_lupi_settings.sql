-- Allow the public-lead Edge Function (service role client) to read
-- the per-business Lupi configuration. RLS remains enabled; service_role
-- bypasses RLS and is only used server-side by the Edge Function.
grant select on table public.business_lupi_settings to service_role;
