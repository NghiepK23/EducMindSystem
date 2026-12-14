begin;

create table public.login_appearance_settings (
  singleton boolean primary key default true check(singleton),
  login_background text not null default '',
  card_theme text not null default 'light' check(card_theme in ('light','dark')),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check(length(login_background) <= 6000000),
  check(login_background = '' or login_background ~ '^(https?://|data:image/(jpeg|png|webp|gif);base64,)')
);

alter table public.login_appearance_settings enable row level security;
revoke all on public.login_appearance_settings from public,anon,authenticated;

create or replace function public.login_appearance_get()
returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object(
    'background',coalesce(settings.login_background,''),
    'card_theme',coalesce(settings.card_theme,'light')
  )
  from (select true as singleton) defaults
  left join public.login_appearance_settings settings on settings.singleton=defaults.singleton
$$;

create or replace function public.login_appearance_set(p_background text,p_card_theme text)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.current_app_role()::text,'') <> 'ADMIN' then
    raise exception 'Only administrators can change login appearance' using errcode='42501';
  end if;
  if p_background is null or p_card_theme is null or length(p_background) > 6000000
     or (p_background <> '' and p_background !~ '^(https?://|data:image/(jpeg|png|webp|gif);base64,)')
     or p_card_theme not in ('light','dark') then
    raise exception 'Invalid login appearance' using errcode='22023';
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
  return v_result;
end
$$;

revoke all on function public.login_appearance_get() from public,authenticated;
grant execute on function public.login_appearance_get() to anon,authenticated;
revoke all on function public.login_appearance_set(text,text) from public,anon,authenticated;
grant execute on function public.login_appearance_set(text,text) to authenticated;

create table public.account_login_appearance_overrides (
  user_id uuid primary key references auth.users(id) on delete cascade,
  login_background text,
  card_theme text check(card_theme is null or card_theme in ('light','dark')),
  updated_at timestamptz not null default now(),
  check(login_background is null or length(login_background) <= 6000000),
  check(login_background is null or login_background = ''
    or login_background ~ '^(https?://|data:image/(jpeg|png|webp|gif);base64,)')
);

alter table public.account_login_appearance_overrides enable row level security;
revoke all on public.account_login_appearance_overrides from public,anon,authenticated;

create or replace function public.account_login_appearance_get()
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN') then
    raise exception 'Account login appearance unavailable';
  end if;

  select jsonb_build_object('background',o.login_background,'card_theme',o.card_theme)
  into v_result
  from public.account_login_appearance_overrides o
  where o.user_id=auth.uid();

  return coalesce(v_result,jsonb_build_object('background',null,'card_theme',null));
end
$$;

create or replace function public.account_login_appearance_set(p_background text,p_card_theme text)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN') then
    raise exception 'Account login appearance unavailable';
  end if;
  if (p_background is not null and (
        length(p_background) > 6000000
        or (p_background <> '' and p_background !~ '^(https?://|data:image/(jpeg|png|webp|gif);base64,)')
      ))
     or (p_card_theme is not null and p_card_theme not in ('light','dark')) then
    raise exception 'Invalid account login appearance' using errcode='22023';
  end if;

  if p_background is null and p_card_theme is null then
    delete from public.account_login_appearance_overrides where user_id=auth.uid();
    return jsonb_build_object('background',null,'card_theme',null);
  end if;

  insert into public.account_login_appearance_overrides(user_id,login_background,card_theme)
  values(auth.uid(),p_background,p_card_theme)
  on conflict(user_id) do update
    set login_background=excluded.login_background,
        card_theme=excluded.card_theme,
        updated_at=now()
  returning jsonb_build_object('background',login_background,'card_theme',card_theme)
  into v_result;
  return v_result;
end
$$;

revoke all on function public.account_login_appearance_get() from public,anon,authenticated;
grant execute on function public.account_login_appearance_get() to authenticated;
revoke all on function public.account_login_appearance_set(text,text) from public,anon,authenticated;
grant execute on function public.account_login_appearance_set(text,text) to authenticated;

notify pgrst,'reload schema';
commit;
