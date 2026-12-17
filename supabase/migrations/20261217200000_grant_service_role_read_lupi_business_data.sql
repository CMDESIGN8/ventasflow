-- Lupi public chat reads the business identity and its private setup using
-- the server-side service_role client. Keep these grants server-only.
-- RLS remains enabled; no privileges are granted to anon or authenticated.

grant select on table public.businesses to service_role;
grant select on table public.business_lupi_settings to service_role;
