-- The public-lead Edge Function uses the service-role client to link a
-- newly captured purchase request to its existing conversation.
-- Grant only the read privilege required by that lookup; RLS remains enabled
-- for normal application roles and no browser-facing role receives access.
grant select on table public.conversations to service_role;
