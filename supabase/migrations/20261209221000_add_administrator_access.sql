create or replace function public.is_administrator()
returns boolean
language sql
stable
security definer
set search_path=public,pg_temp
as $$
  select public.current_app_role()='ADMIN';
$$;

revoke all on function public.is_administrator() from public,anon;
grant execute on function public.is_administrator() to authenticated;

create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_administrator() then
    raise exception 'Only administrators can view system overview';
  end if;

  select jsonb_build_object(
    'accounts', (select count(*) from public.profiles),
    'teachers', (select count(*) from public.profiles where role='TEACHER'),
    'students', (select count(*) from public.profiles where role='STUDENT'),
    'administrators', (select count(*) from public.profiles where role='ADMIN'),
    'classes', (select count(*) from public.classes where deleted_at is null),
    'courses', (select count(*) from public.courses where deleted_at is null),
    'assignments', (select count(*) from public.assignments where deleted_at is null)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.admin_overview() from public,anon;
grant execute on function public.admin_overview() to authenticated;

create or replace function public.admin_list_accounts()
returns table(
  user_id uuid,
  email text,
  full_name text,
  role text,
  account_locked boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
begin
  if auth.uid() is null or not public.is_administrator() then
    raise exception 'Only administrators can list accounts';
  end if;

  return query
  select
    p.id,
    p.email,
    p.full_name,
    p.role::text,
    coalesce(u.banned_until is not null and u.banned_until > now(), false),
    p.created_at
  from public.profiles p
  left join auth.users u on u.id=p.id
  order by p.created_at desc;
end;
$$;

revoke all on function public.admin_list_accounts() from public,anon;
grant execute on function public.admin_list_accounts() to authenticated;

create or replace function public.admin_list_classes()
returns table(
  class_id uuid,
  class_name text,
  grade smallint,
  school_year text,
  owner_id uuid,
  owner_name text,
  owner_email text,
  member_count bigint,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
begin
  if auth.uid() is null or not public.is_administrator() then
    raise exception 'Only administrators can list classes';
  end if;

  return query
  select
    c.id,
    c.name,
    c.grade,
    c.school_year,
    c.owner_teacher_id,
    p.full_name,
    p.email,
    count(m.student_id),
    c.updated_at
  from public.classes c
  join public.profiles p on p.id=c.owner_teacher_id
  left join public.class_members m on m.class_id=c.id
  where c.deleted_at is null
  group by c.id,c.name,c.grade,c.school_year,c.owner_teacher_id,p.full_name,p.email,c.updated_at
  order by c.updated_at desc;
end;
$$;

revoke all on function public.admin_list_classes() from public,anon;
grant execute on function public.admin_list_classes() to authenticated;

create or replace function public.admin_set_account_role(p_user_id uuid,p_role text)
returns public.profiles
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_role public.app_role;
  v_profile public.profiles;
begin
  if auth.uid() is null or not public.is_administrator() then
    raise exception 'Only administrators can change account roles';
  end if;
  if p_user_id=auth.uid() then
    raise exception 'Administrators cannot change their own role';
  end if;

  v_role := upper(trim(p_role))::public.app_role;
  if v_role='ADMIN' then
    raise exception 'Use account provisioning to create another administrator';
  end if;

  update public.profiles
  set role=v_role,updated_at=now()
  where id=p_user_id
  returning * into v_profile;

  if v_profile.id is null then
    raise exception 'Account not found';
  end if;
  return v_profile;
end;
$$;

revoke all on function public.admin_set_account_role(uuid,text) from public,anon;
grant execute on function public.admin_set_account_role(uuid,text) to authenticated;

create or replace function public.admin_set_account_locked(p_user_id uuid,p_locked boolean)
returns boolean
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
  if auth.uid() is null or not public.is_administrator() then
    raise exception 'Only administrators can lock accounts';
  end if;
  if p_user_id=auth.uid() then
    raise exception 'Administrators cannot lock their own account';
  end if;
  if not exists(select 1 from public.profiles where id=p_user_id) then
    raise exception 'Account not found';
  end if;

  update auth.users
  set banned_until=case when p_locked then 'infinity'::timestamptz else null end,
      updated_at=now()
  where id=p_user_id;

  return p_locked;
end;
$$;

revoke all on function public.admin_set_account_locked(uuid,boolean) from public,anon;
grant execute on function public.admin_set_account_locked(uuid,boolean) to authenticated;

create or replace function public.auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_role public.app_role := 'STUDENT';
begin
  if upper(btrim(coalesce(new.raw_user_meta_data->>'role','')))='TEACHER' then
    v_role := 'TEACHER';
  end if;

  insert into public.profiles(id,email,full_name,role)
  values(
    new.id,
    coalesce(new.email,''),
    coalesce(new.raw_user_meta_data->>'full_name',''),
    v_role
  )
  on conflict(id) do update set email=excluded.email;
  return new;
end;
$$;
