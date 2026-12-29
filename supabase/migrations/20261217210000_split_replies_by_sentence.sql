-- Divide respuestas largas solo al final de una oración.
create or replace function public.save_public_chat_reply(
  p_slug text, p_session_id uuid, p_reply text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_conversation_id uuid;
  v_message_id uuid;
  v_second_message_id uuid;
  v_reply text := trim(coalesce(p_reply,''));
  v_first text;
  v_second text;
  v_split integer := 0;
  v_boundary integer := 0;
  v_parts jsonb;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Not authorized'; end if;
  if length(v_reply)<1 or length(v_reply)>1800 then raise exception 'Invalid reply'; end if;
  select id into v_business_id from public.businesses where slug=lower(trim(coalesce(p_slug,''))) limit 1;
  if v_business_id is null then raise exception 'Business not found'; end if;
  select id into v_conversation_id from public.conversations
  where business_id=v_business_id and channel='web' and external_conversation_id=p_session_id::text and status='open'
  limit 1;
  if v_conversation_id is null then raise exception 'Conversation not found'; end if;

  if length(v_reply)>260 then
    v_boundary := position('. ' in substring(v_reply from 160));
    if v_boundary>0 then
      v_split := 159 + v_boundary;
    end if;
  end if;

  if v_split>0 and v_split<length(v_reply) then
    v_first := trim(substring(v_reply from 1 for v_split));
    v_second := trim(substring(v_reply from v_split+1));
  else
    v_first := v_reply;
    v_second := null;
  end if;

  insert into public.messages (business_id,conversation_id,direction,author,message_type,body,received_at)
  values (v_business_id,v_conversation_id,'outbound','bot','text',v_first,now())
  returning id into v_message_id;

  v_parts := jsonb_build_array(v_first);
  if v_second is not null and v_second<>'' then
    insert into public.messages (business_id,conversation_id,direction,author,message_type,body,received_at)
    values (v_business_id,v_conversation_id,'outbound','bot','text',v_second,now()+interval '1 millisecond')
    returning id into v_second_message_id;
    v_parts := v_parts || jsonb_build_array(v_second);
  end if;

  update public.conversations set last_message_at=now(),updated_at=now()
  where id=v_conversation_id and business_id=v_business_id;
  return jsonb_build_object('status','saved','conversation_id',v_conversation_id,
    'message_id',v_message_id,'reply_parts',v_parts);
end;
$$;
