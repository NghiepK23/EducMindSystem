begin;

create extension if not exists pg_cron with schema pg_catalog;

create table public.buddy_memory_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.buddy_user_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_type text not null check (memory_type='preference'),
  memory_key text not null check (memory_key='response_style'),
  memory_value jsonb not null check (
    jsonb_typeof(memory_value)='object'
    and memory_value ? 'style'
    and jsonb_typeof(memory_value->'style')='string'
    and memory_value->>'style' in ('concise','step_by_step','examples')
  ),
  provenance jsonb not null default '{"source_type":"user_stated"}'::jsonb
    check (provenance='{"source_type":"user_stated"}'::jsonb),
  confidence numeric(4,3) not null default 1.000 check (confidence=1.000),
  consent_status text not null default 'allowed' check (consent_status='allowed'),
  expires_at timestamptz not null default (now()+interval '10 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id,memory_type,memory_key)
);

create index buddy_user_memories_expiry on public.buddy_user_memories(expires_at);

create table public.buddy_memory_audit (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_id uuid null,
  action text not null check (action in (
    'consent_enabled','consent_disabled','preference_saved','preference_deleted','expired'
  )),
  actor_type text not null check (actor_type in ('user','system')),
  created_at timestamptz not null default now()
);

alter table public.buddy_memory_preferences enable row level security;
alter table public.buddy_user_memories enable row level security;
alter table public.buddy_memory_audit enable row level security;
revoke all on public.buddy_memory_preferences,public.buddy_user_memories,public.buddy_memory_audit
  from public,anon,authenticated;

create or replace function public.buddy_memory_get()
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_enabled boolean := false;
  v_style text;
  v_expires_at timestamptz;
begin
  if auth.uid() is null or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN') then
    raise exception 'Buddy memory unavailable';
  end if;

  select p.enabled into v_enabled
  from public.buddy_memory_preferences p
  where p.user_id=auth.uid();

  if coalesce(v_enabled,false) then
    select m.memory_value->>'style',m.expires_at
    into v_style,v_expires_at
    from public.buddy_user_memories m
    where m.user_id=auth.uid()
      and m.memory_type='preference'
      and m.memory_key='response_style'
      and m.consent_status='allowed'
      and m.expires_at>now();
  end if;

  return jsonb_build_object(
    'enabled',coalesce(v_enabled,false),
    'responseStyle',v_style,
    'expiresAt',v_expires_at
  );
end
$$;

create or replace function public.buddy_memory_context()
returns text
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_style text;
begin
  if auth.uid() is null or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN') then
    raise exception 'Buddy memory unavailable';
  end if;

  select m.memory_value->>'style' into v_style
  from public.buddy_memory_preferences p
  join public.buddy_user_memories m on m.user_id=p.user_id
  where p.user_id=auth.uid()
    and p.enabled
    and m.memory_type='preference'
    and m.memory_key='response_style'
    and m.consent_status='allowed'
    and m.expires_at>now();

  return v_style;
end
$$;

create or replace function public.buddy_memory_save(p_enabled boolean,p_response_style text default null)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_previous_enabled boolean;
  v_memory_id uuid;
  v_deleted integer;
begin
  if auth.uid() is null
     or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN')
     or p_enabled is null
     or (p_response_style is not null and p_response_style not in ('concise','step_by_step','examples'))
     or (not p_enabled and p_response_style is not null) then
    raise exception 'Invalid Buddy memory request' using errcode='22023';
  end if;

  select p.enabled into v_previous_enabled
  from public.buddy_memory_preferences p
  where p.user_id=auth.uid()
  for update;

  insert into public.buddy_memory_preferences(user_id,enabled)
  values(auth.uid(),p_enabled)
  on conflict(user_id) do update
    set enabled=excluded.enabled,updated_at=now();

  if not p_enabled then
    delete from public.buddy_user_memories m where m.user_id=auth.uid();
    get diagnostics v_deleted = row_count;
    if v_previous_enabled is distinct from false or v_deleted>0 then
      insert into public.buddy_memory_audit(user_id,action,actor_type)
      values(auth.uid(),'consent_disabled','user');
    end if;
    return public.buddy_memory_get();
  end if;

  if v_previous_enabled is distinct from true then
    insert into public.buddy_memory_audit(user_id,action,actor_type)
    values(auth.uid(),'consent_enabled','user');
  end if;

  if p_response_style is null then
    delete from public.buddy_user_memories m
    where m.user_id=auth.uid() and m.memory_type='preference' and m.memory_key='response_style'
    returning m.id into v_memory_id;
    if v_memory_id is not null then
      insert into public.buddy_memory_audit(user_id,memory_id,action,actor_type)
      values(auth.uid(),v_memory_id,'preference_deleted','user');
    end if;
  else
    insert into public.buddy_user_memories(
      user_id,memory_type,memory_key,memory_value,provenance,confidence,consent_status,expires_at
    )
    values(
      auth.uid(),'preference','response_style',jsonb_build_object('style',p_response_style),
      '{"source_type":"user_stated"}'::jsonb,1.000,'allowed',now()+interval '10 days'
    )
    on conflict(user_id,memory_type,memory_key) do update
      set memory_value=excluded.memory_value,
          provenance=excluded.provenance,
          confidence=excluded.confidence,
          consent_status=excluded.consent_status,
          expires_at=excluded.expires_at,
          updated_at=now()
    returning id into v_memory_id;

    insert into public.buddy_memory_audit(user_id,memory_id,action,actor_type)
    values(auth.uid(),v_memory_id,'preference_saved','user');
  end if;

  return public.buddy_memory_get();
end
$$;

create or replace function public.buddy_memory_purge_expired()
returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_deleted integer;
begin
  with expired as (
    delete from public.buddy_user_memories m
    where m.expires_at<=now()
    returning m.user_id,m.id
  )
  insert into public.buddy_memory_audit(user_id,memory_id,action,actor_type)
  select e.user_id,e.id,'expired','system' from expired e;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end
$$;

revoke all on function public.buddy_memory_get() from public,anon,authenticated;
revoke all on function public.buddy_memory_context() from public,anon,authenticated;
revoke all on function public.buddy_memory_save(boolean,text) from public,anon,authenticated;
revoke all on function public.buddy_memory_purge_expired() from public,anon,authenticated;
grant execute on function public.buddy_memory_get() to authenticated;
grant execute on function public.buddy_memory_context() to authenticated;
grant execute on function public.buddy_memory_save(boolean,text) to authenticated;

do $$
begin
  if not exists(select 1 from cron.job where jobname='buddy-memory-expiry') then
    perform cron.schedule(
      'buddy-memory-expiry','0 * * * *',
      'select public.buddy_memory_purge_expired()'
    );
  end if;
end
$$;

notify pgrst,'reload schema';
commit;
