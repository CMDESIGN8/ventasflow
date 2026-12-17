-- VENTA FLOW · Official WhatsApp sending and delivery status
-- Apply manually in Supabase SQL Editor after reviewing this migration.

alter table public.messages
  add column if not exists status text not null default 'received',
  add column if not exists error_detail text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.messages'::regclass
      and conname = 'messages_status_check'
  ) then
    alter table public.messages
      add constraint messages_status_check
      check (status in ('received','pending','sent','delivered','read','failed'));
  end if;
end $$;

grant select (status) on table public.messages to authenticated;

create or replace function public.apply_whatsapp_message_status(
  p_business_id uuid,
  p_external_message_id text,
  p_status text,
  p_error_detail text default null
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer := 0;
begin
  if p_status not in ('sent','delivered','read','failed') then
    raise exception 'Invalid WhatsApp message status';
  end if;

  update public.messages m
  set status = case
        when m.status = 'failed' then m.status
        when p_status = 'failed' then 'failed'
        when (case p_status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else -1 end)
           > (case m.status when 'pending' then 0 when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else -1 end)
          then p_status
        else m.status
      end,
      error_detail = case when p_status = 'failed' then left(coalesce(p_error_detail, 'WhatsApp delivery failed'), 1000) else m.error_detail end
  where m.business_id = p_business_id
    and m.external_message_id = p_external_message_id
    and m.direction = 'outbound';

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

revoke all on function public.apply_whatsapp_message_status(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.apply_whatsapp_message_status(uuid,text,text,text) to service_role;
