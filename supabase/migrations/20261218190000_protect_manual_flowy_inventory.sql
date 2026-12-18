-- FLOWY: knowledge learning must never overwrite merchant-owned inventory rows.
-- A manual row with quantity 0 is an explicit out-of-stock decision, not an empty value.

create or replace function public.protect_manual_inventory_from_knowledge()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Treat NULL/other sources as merchant-owned. Only rows already owned by
  -- FLOWY's knowledge learner may be updated by that learner.
  if old.source is distinct from 'knowledge'
     and new.source = 'knowledge' then
    new.quantity := old.quantity;
    new.source := old.source;
    new.source_answer_pair_id := old.source_answer_pair_id;
    new.updated_at := old.updated_at;
  end if;

  return new;
end;
$$;

drop trigger if exists protect_manual_inventory_from_knowledge
  on public.business_inventory;

create trigger protect_manual_inventory_from_knowledge
before update of quantity, source, source_answer_pair_id, updated_at
on public.business_inventory
for each row
execute function public.protect_manual_inventory_from_knowledge();

revoke all on function public.protect_manual_inventory_from_knowledge()
  from public, anon, authenticated;

comment on function public.protect_manual_inventory_from_knowledge() is
  'Prevents FLOWY knowledge learning from changing merchant-owned inventory rows, including explicit zero-stock rows.';
