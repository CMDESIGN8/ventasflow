-- VENTA FLOW · Least privilege + role-aware tenant policies
-- Apply after 20261216_tenant_integrity_hardening.sql.
-- This migration is intentionally limited to browser roles (anon/authenticated).
-- service_role/backend webhook behavior is not changed.

begin;

-- Browser users do not need direct access to CRM tables anonymously.
revoke all privileges on table
  public.businesses,
  public.business_members,
  public.customers,
  public.opportunities,
  public.follow_ups,
  public.activity_logs,
  public.conversations,
  public.messages,
  public.whatsapp_channels
from anon;

-- Reset authenticated table privileges, then grant only what the current UI uses.
-- RLS remains the row-level tenant boundary; SQL grants are the operation boundary.
revoke all privileges on table
  public.businesses,
  public.business_members,
  public.customers,
  public.opportunities,
  public.follow_ups,
  public.activity_logs,
  public.conversations,
  public.messages,
  public.whatsapp_channels
from authenticated;

grant select on table public.businesses, public.business_members to authenticated;
grant select, insert, update, delete on table public.customers, public.opportunities to authenticated;

-- Role-aware authorization helper. Membership roles are owner, admin, member.
create or replace function public.has_business_role(
  target_business uuid,
  allowed_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.business_members m
    where m.business_id = target_business
      and m.user_id = auth.uid()
      and m.role = any(allowed_roles)
  );
$$;

revoke all on function public.has_business_role(uuid, text[]) from public, anon;
grant execute on function public.has_business_role(uuid, text[]) to authenticated;

-- Customers: all members can read/create/update; only owner/admin can delete.
drop policy if exists "members manage customers" on public.customers;
create policy "members view customers"
  on public.customers for select to authenticated
  using (public.is_business_member(business_id));
create policy "members create customers"
  on public.customers for insert to authenticated
  with check (public.is_business_member(business_id));
create policy "members update customers"
  on public.customers for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));
create policy "admins delete customers"
  on public.customers for delete to authenticated
  using (public.has_business_role(business_id, array['owner','admin']));

-- Opportunities: all members can manage commercial activity; deletion is admin-only.
drop policy if exists "members manage opportunities" on public.opportunities;
create policy "members view opportunities"
  on public.opportunities for select to authenticated
  using (public.is_business_member(business_id));
create policy "members create opportunities"
  on public.opportunities for insert to authenticated
  with check (public.is_business_member(business_id));
create policy "members update opportunities"
  on public.opportunities for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));
create policy "admins delete opportunities"
  on public.opportunities for delete to authenticated
  using (public.has_business_role(business_id, array['owner','admin']));

-- Follow-ups and conversations are not directly used by the current browser UI.
-- Keep their existing tenant isolation but remove broad ALL policies; service_role
-- continues to support trusted backend/webhook operations.
drop policy if exists "members manage follow ups" on public.follow_ups;
create policy "members view follow ups"
  on public.follow_ups for select to authenticated
  using (public.is_business_member(business_id));
create policy "members create follow ups"
  on public.follow_ups for insert to authenticated
  with check (public.is_business_member(business_id));
create policy "members update follow ups"
  on public.follow_ups for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));
create policy "admins delete follow ups"
  on public.follow_ups for delete to authenticated
  using (public.has_business_role(business_id, array['owner','admin']));

drop policy if exists "members manage conversations" on public.conversations;
create policy "members view conversations"
  on public.conversations for select to authenticated
  using (public.is_business_member(business_id));
create policy "members create conversations"
  on public.conversations for insert to authenticated
  with check (public.is_business_member(business_id));
create policy "members update conversations"
  on public.conversations for update to authenticated
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));
create policy "admins delete conversations"
  on public.conversations for delete to authenticated
  using (public.has_business_role(business_id, array['owner','admin']));

-- activity_logs remains append-only for authenticated users (existing policies).
-- messages and whatsapp_channels remain backend-managed/read-only for the browser.
-- Their existing SELECT/INSERT policies do not grant access without table privileges.

-- Fail the migration if any browser-facing CRM table accidentally lost RLS.
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'businesses','business_members','customers','opportunities',
    'follow_ups','activity_logs','conversations','messages','whatsapp_channels'
  ] loop
    if not exists (
      select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = v_table
        and c.relrowsecurity
    ) then
      raise exception 'RLS must be enabled on public.%', v_table;
    end if;
  end loop;
end;
$$;

commit;
