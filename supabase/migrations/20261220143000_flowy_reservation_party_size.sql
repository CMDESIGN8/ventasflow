-- FLOWY · Party size on reservations
-- Existing reservations default to one guest; new chat/dashboard bookings persist the requested party size.
alter table public.business_reservations
  add column if not exists party_size integer not null default 1
  check (party_size between 1 and 100);
