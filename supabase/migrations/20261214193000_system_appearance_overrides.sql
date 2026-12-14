begin;

create table public.system_appearance_events (
  singleton boolean primary key default true check(singleton),
  updated_at timestamptz not null default now()
);

alter table public.system_appearance_events enable row level security;
revoke all on public.system_appearance_events from public,anon,authenticated;
grant select on public.system_appearance_events to authenticated;
drop policy if exists "authenticated can read system appearance events" on public.system_appearance_events;
create policy "authenticated can read system appearance events"
on public.system_appearance_events for select to authenticated using(true);

do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime')
     and not exists(
       select 1 from pg_publication_tables
       where pubname='supabase_realtime'
         and schemaname='public'
         and tablename='system_appearance_events'
     ) then
    alter publication supabase_realtime add table public.system_appearance_events;
  end if;
end
$$;

create or replace function public.login_appearance_set(p_background text,p_card_theme text)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.current_app_role()::text,'') <> 'ADMIN' then
    raise exception 'Only administrators can change system appearance' using errcode='42501';
  end if;
  if p_background is null or p_card_theme is null or length(p_background) > 6000000
     or (p_background <> '' and p_background !~ '^(https?://|data:image/(jpeg|png|webp|gif);base64,)')
     or p_card_theme not in ('light','dark') then
    raise exception 'Invalid system appearance' using errcode='22023';
  end if;

  insert into public.login_appearance_settings(singleton,login_background,card_theme,updated_by)
  values(true,p_background,p_card_theme,auth.uid())
  on conflict(singleton) do update
    set login_background=excluded.login_background,
        card_theme=excluded.card_theme,
        updated_by=excluded.updated_by,
        updated_at=now()
  returning jsonb_build_object('background',login_background,'card_theme',card_theme)
  into v_result;

  update public.account_preferences
  set preferences=preferences-'theme'-'background',
      updated_at=now()
  where preferences ? 'theme' or preferences ? 'background';

  insert into public.system_appearance_events(singleton,updated_at)
  values(true,now())
  on conflict(singleton) do update set updated_at=excluded.updated_at;

  return v_result;
end
$$;

revoke all on function public.login_appearance_set(text,text) from public,anon,authenticated;
grant execute on function public.login_appearance_set(text,text) to authenticated;

create or replace function public.account_preference_reset_theme()
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_preferences jsonb;
begin
  if auth.uid() is null
     or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN') then
    raise exception 'Account theme preference unavailable' using errcode='42501';
  end if;

  update public.account_preferences
  set preferences=preferences-'theme',
      updated_at=now()
  where user_id=auth.uid()
  returning preferences into v_preferences;

  return coalesce(v_preferences,'{}'::jsonb);
end
$$;

revoke all on function public.account_preference_reset_theme() from public,anon,authenticated;
grant execute on function public.account_preference_reset_theme() to authenticated;

notify pgrst,'reload schema';
commit;
