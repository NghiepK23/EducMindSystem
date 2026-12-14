begin;

create extension if not exists pg_cron with schema pg_catalog;

create table public.buddy_chat_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  turns jsonb not null check (jsonb_typeof(turns)='array'),
  context_key text not null check (char_length(context_key) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now()+interval '10 days')
);

create index buddy_chat_conversations_user_recent
  on public.buddy_chat_conversations(user_id,updated_at desc);
create index buddy_chat_conversations_expiry
  on public.buddy_chat_conversations(expires_at);

alter table public.buddy_chat_conversations enable row level security;
revoke all on public.buddy_chat_conversations from public,anon,authenticated;

create or replace function public.buddy_chat_history_list()
returns table(
  id uuid,title text,turns jsonb,context_key text,
  created_at timestamptz,updated_at timestamptz,expires_at timestamptz
)
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN') then
    raise exception 'Buddy history unavailable';
  end if;

  delete from public.buddy_chat_conversations c
  where c.user_id=auth.uid() and c.expires_at<=now();

  return query
  select c.id,c.title,c.turns,c.context_key,c.created_at,c.updated_at,c.expires_at
  from public.buddy_chat_conversations c
  where c.user_id=auth.uid() and c.expires_at>now()
  order by c.updated_at desc;
end
$$;

create or replace function public.buddy_chat_history_save(
  p_id uuid,p_title text,p_turns jsonb,p_context_key text,p_created_at timestamptz
)
returns table(id uuid,created_at timestamptz,updated_at timestamptz,expires_at timestamptz)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_saved public.buddy_chat_conversations%rowtype;
begin
  if auth.uid() is null or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN')
     or p_id is null or p_title is null or char_length(btrim(p_title)) not between 1 and 160
     or p_context_key is null or char_length(p_context_key) not between 1 and 500
     or p_turns is null or jsonb_typeof(p_turns)<>'array' then
    raise exception 'Invalid Buddy history request' using errcode='22023';
  end if;

  if jsonb_array_length(p_turns)<1 or octet_length(p_turns::text)>524288 then
    raise exception 'Invalid Buddy history request' using errcode='22023';
  end if;

  if exists(
    select 1
    from jsonb_array_elements(p_turns) as entries(turn)
    where jsonb_typeof(entries.turn)<>'object'
      or not (entries.turn ?& array['question','answer','advice','explanation','source'])
      or (entries.turn-array['question','answer','advice','explanation','source'])<>'{}'::jsonb
      or jsonb_typeof(entries.turn->'question')<>'string'
      or char_length(btrim(entries.turn->>'question')) not between 1 and 1500
      or jsonb_typeof(entries.turn->'answer')<>'string'
      or char_length(btrim(entries.turn->>'answer')) not between 1 and 15000
      or jsonb_typeof(entries.turn->'advice') not in ('string','null')
      or char_length(coalesce(entries.turn->>'advice',''))>5000
      or jsonb_typeof(entries.turn->'explanation') not in ('string','null')
      or char_length(coalesce(entries.turn->>'explanation',''))>10000
      or jsonb_typeof(entries.turn->'source') not in ('string','null')
      or char_length(coalesce(entries.turn->>'source',''))>500
  ) then
    raise exception 'Invalid Buddy history turn' using errcode='22023';
  end if;

  if p_created_at is null then
    insert into public.buddy_chat_conversations
      (id,user_id,title,turns,context_key)
    values
      (p_id,auth.uid(),btrim(p_title),p_turns,p_context_key)
    on conflict on constraint buddy_chat_conversations_pkey do nothing
    returning * into v_saved;
  else
    if p_created_at<=now()-interval '10 days' or p_created_at>now()+interval '1 minute' then
      raise exception 'Buddy conversation expired' using errcode='22023';
    end if;
    insert into public.buddy_chat_conversations as existing
      (id,user_id,title,turns,context_key,created_at,updated_at,expires_at)
    values
      (p_id,auth.uid(),btrim(p_title),p_turns,p_context_key,p_created_at,now(),p_created_at+interval '10 days')
    on conflict on constraint buddy_chat_conversations_pkey do update
      set title=excluded.title,turns=excluded.turns,context_key=excluded.context_key,updated_at=now()
      where existing.user_id=auth.uid() and existing.created_at=p_created_at and existing.expires_at>now()
    returning * into v_saved;
  end if;

  if v_saved.id is null then
    raise exception 'Buddy conversation unavailable';
  end if;
  return query select v_saved.id,v_saved.created_at,v_saved.updated_at,v_saved.expires_at;
end
$$;

revoke all on function public.buddy_chat_history_list() from public,anon,authenticated;
revoke all on function public.buddy_chat_history_save(uuid,text,jsonb,text,timestamptz) from public,anon,authenticated;
grant execute on function public.buddy_chat_history_list() to authenticated;
grant execute on function public.buddy_chat_history_save(uuid,text,jsonb,text,timestamptz) to authenticated;

do $$
begin
  if not exists(select 1 from cron.job where jobname='buddy-chat-history-expiry') then
    perform cron.schedule(
      'buddy-chat-history-expiry','0 * * * *',
      'delete from public.buddy_chat_conversations where expires_at<=now()'
    );
  end if;
end
$$;

notify pgrst,'reload schema';
commit;
