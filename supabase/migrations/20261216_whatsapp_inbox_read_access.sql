-- VENTA FLOW · Column-scoped, tenant-isolated inbox read access
-- Apply manually in Supabase SQL Editor after reviewing this migration.

grant select (id, business_id, customer_id, opportunity_id, channel, status, last_message_at)
  on table public.conversations to authenticated;

grant select (id, business_id, conversation_id, direction, message_type, body, received_at)
  on table public.messages to authenticated;

grant select (business_id, display_phone_number, is_active)
  on table public.whatsapp_channels to authenticated;

-- No browser-side INSERT, UPDATE or DELETE is granted on these tables.
-- Sensitive provider payloads and WhatsApp phone_number_id remain unavailable to browser roles.
-- Incoming messages and channel mappings are managed by the backend with service_role.
