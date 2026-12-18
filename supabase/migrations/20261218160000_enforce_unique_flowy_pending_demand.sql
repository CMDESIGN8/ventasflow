-- FLOWY: enforce one active pending demand per business/category/question.
-- This closes the race that an Edge Function pre-check cannot prevent across sessions.
with ranked as (
  select id,
    row_number() over (
      partition by business_id, category,
        lower(regexp_replace(trim(question), '[[:punct:][:space:]]+', '', 'g'))
      order by created_at, id
    ) as position
  from public.business_answer_pairs
  where status in ('awaiting_human', 'needs_review')
)
update public.business_answer_pairs p
set status = 'dismissed', updated_at = now()
from ranked r
where p.id = r.id and r.position > 1;

create unique index if not exists business_answer_pairs_one_active_demand_idx
on public.business_answer_pairs (
  business_id,
  category,
  lower(regexp_replace(trim(question), '[[:punct:][:space:]]+', '', 'g'))
)
where status in ('awaiting_human', 'needs_review');

create or replace function public.create_pending_chat_question(
  p_slug text, p_session_id uuid, p_question text, p_category text, p_context_question text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_conversation_id uuid;
  v_customer_id uuid;
  v_message_id uuid;
  v_pair_id uuid;
  v_original_question text := trim(coalesce(p_question, ''));
  v_context_question text := trim(coalesce(p_context_question, ''));
  v_category text := case when p_category in ('shipping','payments','hours','pricing','product','general') then p_category else 'general' end;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Not authorized'; end if;
  if length(v_original_question) < 1 or length(v_original_question) > 1800 then raise exception 'Invalid original question'; end if;
  if length(v_context_question) < 3 or length(v_context_question) > 1800 then raise exception 'Invalid contextual question'; end if;

  select id into v_business_id from public.businesses
  where slug = lower(trim(coalesce(p_slug,''))) limit 1;
  if v_business_id is null then return jsonb_build_object('status','not_found'); end if;

  select id, customer_id into v_conversation_id, v_customer_id
  from public.conversations
  where business_id = v_business_id and channel = 'web'
    and external_conversation_id = p_session_id::text and status = 'open'
  limit 1;
  if v_conversation_id is null then return jsonb_build_object('status','conversation_not_found'); end if;

  select id into v_message_id
  from public.messages
  where business_id = v_business_id and conversation_id = v_conversation_id
    and direction = 'inbound' and author = 'customer' and body = v_original_question
  order by received_at desc, id desc limit 1;
  if v_message_id is null then return jsonb_build_object('status','message_not_found'); end if;

  insert into public.business_answer_pairs
    (business_id, conversation_id, customer_id, question_message_id, question, category, status)
  values
    (v_business_id, v_conversation_id, v_customer_id, v_message_id, v_context_question, v_category, 'awaiting_human')
  on conflict do nothing
  returning id into v_pair_id;

  if v_pair_id is null then
    select id into v_pair_id from public.business_answer_pairs
    where business_id = v_business_id and question_message_id = v_message_id limit 1;
  end if;

  if v_pair_id is null then
    select id into v_pair_id from public.business_answer_pairs
    where business_id = v_business_id and category = v_category
      and status in ('awaiting_human', 'needs_review')
      and lower(regexp_replace(trim(question), '[[:punct:][:space:]]+', '', 'g')) =
          lower(regexp_replace(trim(v_context_question), '[[:punct:][:space:]]+', '', 'g'))
    order by created_at, id limit 1;
  end if;

  return jsonb_build_object('status','pending','answer_pair_id',v_pair_id);
end;
$$;

revoke all on function public.create_pending_chat_question(text,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.create_pending_chat_question(text,uuid,text,text,text) to service_role;
