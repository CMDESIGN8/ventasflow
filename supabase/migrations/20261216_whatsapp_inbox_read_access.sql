-- VENTA FLOW · Read-only inbox access for authenticated business owners
-- Apply manually in Supabase SQL Editor after reviewing this migration.

grant select on table public.conversations to authenticated;
grant select on table public.messages to authenticated;
grant select on table public.whatsapp_channels to authenticated;

-- No browser-side INSERT, UPDATE or DELETE is granted on these tables.
-- Incoming messages and channel mappings remain backend-managed through service_role.
