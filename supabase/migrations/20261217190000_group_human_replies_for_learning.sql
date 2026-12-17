-- VENTA FLOW: collect consecutive merchant messages as one answer to a customer question.
-- A later inbound customer message closes the association with the previous question.
create or replace function public.send_web_chat_human_reply(
  p_business_id uuid, p_conversation_id uuid, p_body text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message_id uuid;
  v_body text := trim(coalesce(p_body,''));
  v_conversation public.conversations%rowtype;
  v_pair_id uuid;
  v_previous_answer text;
begin
  if auth.uid() is null or not public.is_business_member(p_business_id) then
    raise exception 'Not authorized';
  end if;
  if length(v_body)<1 or length(v_body)>4096 then
    raise exception 'Invalid message';
  end if;

  select * into v_conversation
  from public.conversations
  where id=p_conversation_id
    and business_id=p_business_id
    and channel='web'
    and status='open'
  for update;
  if not found then
    raise exception 'Web conversation not found or closed';
  end if;

  insert into public.messages
    (business_id,conversation_id,direction,author,message_type,body,status,received_at)
  values
    (p_business_id,p_conversation_id,'outbound','human','text',v_body,'sent',now())
  returning id into v_message_id;

  -- Attach this reply to the newest unanswered customer question. Keep the pair
  -- eligible for additional merchant messages until the customer sends again.
  select a.id,a.answer
    into v_pair_id,v_previous_answer
  from public.business_answer_pairs a
  join public.messages q
    on q.id=a.question_message_id
   and q.business_id=a.business_id
   and q.conversation_id=a.conversation_id
  where a.business_id=p_business_id
    and a.conversation_id=p_conversation_id
    and a.status in ('awaiting_human','needs_review')
    and not exists (
      select 1
      from public.messages later_customer
      where later_customer.business_id=p_business_id
        and later_customer.conversation_id=p_conversation_id
        and later_customer.direction='inbound'
        and later_customer.author='customer'
        and (
          later_customer.received_at > q.received_at
          or (later_customer.received_at = q.received_at and later_customer.id > q.id)
        )
    )
  order by q.received_at desc,q.id desc
  limit 1
  for update of a;

  if v_pair_id is not null then
    update public.business_answer_pairs
    set answer = case
          when nullif(trim(coalesce(v_previous_answer,'')),'') is null then v_body
          else trim(v_previous_answer) || E'\n' || v_body
        end,
        answer_message_id=v_message_id,
        status='needs_review',
        updated_at=now()
    where id=v_pair_id
      and business_id=p_business_id;
  end if;

  update public.conversations
  set last_message_at=now(),updated_at=now(),human_takeover=true
  where id=p_conversation_id
    and business_id=p_business_id;

  return jsonb_build_object(
    'status','sent',
    'message_id',v_message_id,
    'answer_pair_id',v_pair_id
  );
end;
$$;

revoke all on function public.send_web_chat_human_reply(uuid,uuid,text) from public,anon;
grant execute on function public.send_web_chat_human_reply(uuid,uuid,text) to authenticated;
