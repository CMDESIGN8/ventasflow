-- Restaurant services may request party size; appointments default to one attendee.
alter table public.business_services
  add column if not exists requires_party_size boolean not null default false;
notify pgrst, 'reload schema';
