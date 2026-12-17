create table if not exists public.business_lupi_settings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references public.businesses(id) on delete cascade,
  profile jsonb not null default '{}'::jsonb,
  special_dates jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint business_lupi_settings_profile_object check (jsonb_typeof(profile) = 'object'),
  constraint business_lupi_settings_special_dates_array check (jsonb_typeof(special_dates) = 'array')
);

alter table public.business_lupi_settings enable row level security;

drop policy if exists "Business members can read Lupi settings" on public.business_lupi_settings;
create policy "Business members can read Lupi settings"
  on public.business_lupi_settings for select to authenticated
  using (public.is_business_member(business_id));

drop policy if exists "Business members can insert Lupi settings" on public.business_lupi_settings;
create policy "Business members can insert Lupi settings"
  on public.business_lupi_settings for insert to authenticated
  with check (public.is_business_member(business_id));

drop policy if exists "Business members can update Lupi settings" on public.business_lupi_settings;
create policy "Business members can update Lupi settings"
  on public.business_lupi_settings for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

grant select, insert, update on public.business_lupi_settings to authenticated;
