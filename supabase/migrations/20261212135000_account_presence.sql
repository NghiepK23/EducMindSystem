create table public.account_presence_sessions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id text not null check (char_length(session_id) between 1 and 100),
  last_seen_at timestamptz not null default now(),
  primary key (user_id, session_id)
);

alter table public.account_presence_sessions enable row level security;
revoke all on table public.account_presence_sessions from public, anon, authenticated;
create index account_presence_sessions_last_seen_idx on public.account_presence_sessions(last_seen_at);

create or replace function public.update_account_presence(p_session_id text, p_active boolean)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_session_id is null or char_length(btrim(p_session_id)) not between 1 and 100 or p_active is null then
    raise exception 'Invalid account presence request';
  end if;

  if p_active then
    delete from public.account_presence_sessions
    where user_id=v_user_id and last_seen_at<now()-interval '5 minutes';

    insert into public.account_presence_sessions(user_id,session_id,last_seen_at)
    values(v_user_id,btrim(p_session_id),now())
    on conflict(user_id,session_id) do update set last_seen_at=excluded.last_seen_at;
  else
    delete from public.account_presence_sessions
    where user_id=v_user_id and session_id=btrim(p_session_id);
  end if;
end
$$;

create or replace function public.admin_list_online_account_ids()
returns table(user_id uuid)
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
  perform public.admin_require();

  delete from public.account_presence_sessions
  where last_seen_at<now()-interval '5 minutes';

  return query
  select distinct presence.user_id
  from public.account_presence_sessions presence
  where presence.last_seen_at>=now()-interval '90 seconds'
  order by presence.user_id;
end
$$;

revoke all on function public.update_account_presence(text,boolean) from public,anon;
grant execute on function public.update_account_presence(text,boolean) to authenticated;
revoke all on function public.admin_list_online_account_ids() from public,anon;
grant execute on function public.admin_list_online_account_ids() to authenticated;
