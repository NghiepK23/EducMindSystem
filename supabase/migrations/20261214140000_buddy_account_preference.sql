begin;

create table public.buddy_account_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null,
  updated_at timestamptz not null default now()
);

alter table public.buddy_account_preferences enable row level security;
revoke all on public.buddy_account_preferences from public,anon,authenticated;

create or replace function public.buddy_enabled_preference_get()
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_enabled boolean;
begin
  if auth.uid() is null or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN') then
    raise exception 'Buddy preference unavailable';
  end if;

  select p.enabled into v_enabled
  from public.buddy_account_preferences p
  where p.user_id=auth.uid();

  if not found then
    return jsonb_build_object('enabled',true,'configured',false);
  end if;

  return jsonb_build_object('enabled',v_enabled,'configured',true);
end
$$;

create or replace function public.buddy_enabled_preference_set(p_enabled boolean)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_enabled boolean;
begin
  if auth.uid() is null
     or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN')
     or p_enabled is null then
    raise exception 'Invalid Buddy preference request' using errcode='22023';
  end if;

  insert into public.buddy_account_preferences(user_id,enabled)
  values(auth.uid(),p_enabled)
  on conflict(user_id) do update
    set enabled=excluded.enabled,updated_at=now()
  returning enabled into v_enabled;

  return jsonb_build_object('enabled',v_enabled);
end
$$;

revoke all on function public.buddy_enabled_preference_get() from public,anon,authenticated;
revoke all on function public.buddy_enabled_preference_set(boolean) from public,anon,authenticated;
grant execute on function public.buddy_enabled_preference_get() to authenticated;
grant execute on function public.buddy_enabled_preference_set(boolean) to authenticated;

commit;
