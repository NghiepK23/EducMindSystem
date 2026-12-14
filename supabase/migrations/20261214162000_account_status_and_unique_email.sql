create or replace function public.account_auth_status(p_email text)
returns jsonb
language plpgsql
security definer
set search_path=public,extensions,pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_exists boolean := false;
  v_locked boolean := false;
  v_role text;
  v_role_count integer := 0;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Email không hợp lệ';
  end if;

  select true,
         coalesce(p.account_locked, false)
           or coalesce(u.banned_until is not null and u.banned_until > now(), false)
  into v_exists, v_locked
  from auth.users u
  left join public.profiles p on p.id = u.id
  where lower(btrim(coalesce(u.email, ''))) = v_email
    and u.deleted_at is null
  order by u.created_at desc
  limit 1;

  select count(distinct p.role::text)
  into v_role_count
  from public.profiles p
  where lower(btrim(coalesce(p.email, ''))) = v_email;

  if v_role_count = 1 then
    select p.role::text
    into v_role
    from public.profiles p
    where lower(btrim(coalesce(p.email, ''))) = v_email
    limit 1;
  elsif v_role_count > 1 then
    raise exception 'Email này được gán cho nhiều vai trò tài khoản';
  end if;

  return jsonb_build_object(
    'exists', coalesce(v_exists, false),
    'locked', coalesce(v_locked, false),
    'role', v_role
  );
end;
$$;

create or replace function public.account_exists_for_password_recovery(p_email text)
returns boolean
language plpgsql
security definer
set search_path=public,extensions,pg_temp
as $$
begin
  return coalesce((public.account_auth_status(p_email)->>'exists')::boolean, false);
end;
$$;

create or replace function public.enforce_unique_auth_account_email()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(new.email, '')));
begin
  if v_email = '' then
    return new;
  end if;

  if exists (
    select 1
    from auth.users u
    where u.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
      and lower(btrim(coalesce(u.email, ''))) = v_email
      and u.deleted_at is null
  ) or exists (
    select 1
    from public.profiles p
    where p.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
      and lower(btrim(coalesce(p.email, ''))) = v_email
  ) then
    raise exception 'Email đã được sử dụng cho một tài khoản khác';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_unique_auth_account_email on auth.users;
create trigger enforce_unique_auth_account_email
before insert or update of email on auth.users
for each row execute function public.enforce_unique_auth_account_email();

revoke all on function public.account_auth_status(text) from public;
revoke all on function public.account_exists_for_password_recovery(text) from public;
revoke all on function public.enforce_unique_auth_account_email() from public,anon,authenticated;
grant execute on function public.account_auth_status(text) to anon,authenticated;
grant execute on function public.account_exists_for_password_recovery(text) to anon,authenticated;

notify pgrst, 'reload schema';
