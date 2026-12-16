# VENTA FLOW · Security verification

Run these read-only checks in the Supabase SQL Editor after applying
`20261216_least_privilege_role_policies.sql`.

## 1. Browser-role table privileges

Expected direct privileges:
- `anon`: no privileges on the nine private CRM tables.
- `authenticated`: SELECT on businesses and business_members; SELECT/INSERT/UPDATE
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

- **owner**: full commercial access; can delete customers, opportunities, follow-ups,
  and conversations. Ownership transfer/member administration remains backend-only.
- **admin**: same operational permissions as owner except ownership transfer and
  membership administration remain backend-only.
- **member**: can read/create/update customers, opportunities, follow-ups and
  conversations; cannot delete.
- All roles can read their business and its memberships. Activity logs remain
  tenant-scoped and append-only.
- The current UI only uses authenticated SELECT on memberships and
  SELECT/INSERT/UPDATE on customers and opportunities. Other tables are not granted
  to browser roles until their UI workflows are implemented and reviewed.

## Important scope

This migration does not change Edge Functions or the service_role webhook path.
Do not expose the service_role key in the browser. Do not enable public customer
submission directly against these tables; use a rate-limited server endpoint.
