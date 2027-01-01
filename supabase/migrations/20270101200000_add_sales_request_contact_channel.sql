alter table public.sales_requests
  add column if not exists preferred_contact_channel text not null default 'web'
  check (preferred_contact_channel in ('web','whatsapp','email'));
