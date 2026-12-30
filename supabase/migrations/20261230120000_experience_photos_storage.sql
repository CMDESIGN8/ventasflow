-- Fotos públicas de la experiencia; cada comercio escribe solo en su carpeta.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('experience', 'experience', true, 2097152, array['image/jpeg'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Members upload experience photos" on storage.objects;
create policy "Members upload experience photos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'experience' and
    case when (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_business_member(((storage.foldername(name))[1])::uuid) else false end
  );
