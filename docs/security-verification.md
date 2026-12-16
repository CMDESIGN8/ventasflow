# VENTA FLOW · Security verification

Run these read-only checks in the Supabase SQL Editor after applying
`20261216_least_privilege_role_policies.sql`.

## 1. Browser-role table privileges

Expected direct privileges:
- `anon`: no privileges on the nine private CRM tables.
- `authenticated`: SELECT on businesses and business_members; SELECT/INSERT/UPDATE/DELETE
  on customers and opportunities; no other table privileges.

```sql
select
  c.relname as table_name,
  case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee,
  a.privilege_type
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relname in (
    'businesses','business_members','customers','opportunities',
    'follow_ups','activity_logs','conversations','messages','whatsapp_channels'
  )
  and a.grantee in (0, 'anon'::regrole, 'authenticated'::regrole)
order by c.relname, grantee, a.privilege_type;
```

Also inspect effective grants (this includes inherited privileges):

```sql
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in (
    'businesses','business_members','customers','opportunities',
    'follow_ups','activity_logs','conversations','messages','whatsapp_channels'
  )
  and grantee in ('anon','authenticated')
order by table_name, grantee, privilege_type;
```

## 2. RLS status

```sql
select c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relname in (
    'businesses','business_members','customers','opportunities',
    'follow_ups','activity_logs','conversations','messages','whatsapp_channels'
  )
order by c.relname;
```

## 3. Role policy review

```sql
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
order by tablename, policyname;
```

## Current role contract

- **owner**: can read/create/update commercial records and delete customers or
  opportunities. Member administration and ownership transfer remain backend-only.
- **admin**: same browser-visible commercial permissions as owner; member
  administration and ownership transfer remain backend-only.
- **member**: can read/create/update customers and opportunities; cannot delete.
- The RLS policies also define owner/admin-only deletion for follow-ups and
  conversations, but browser table privileges for those tables are intentionally
  withheld until their UI workflows are implemented.
- Activity logs, messages, follow-ups, conversations and WhatsApp channels are not
  directly accessible to browser roles under this migration. Trusted backend
  operations using `service_role` are not changed.
- The current UI uses authenticated SELECT on memberships and
  SELECT/INSERT/UPDATE on customers and opportunities. DELETE is granted on those
  two tables but RLS restricts it to owner/admin.

## Important scope

This migration does not change Edge Functions or the service_role webhook path.
Do not expose the service_role key in the browser. Do not enable public customer
submission directly against these tables; use a rate-limited server endpoint.
