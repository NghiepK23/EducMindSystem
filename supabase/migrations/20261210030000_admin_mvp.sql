alter table public.profiles
  add column if not exists account_locked boolean not null default false;

update public.profiles p
set account_locked=coalesce(u.banned_until is not null and u.banned_until>now(),false)
from auth.users u
where u.id=p.id;

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid,
  actor_email text not null default '',
  action text not null,
  target_type text not null,
  target_id uuid,
  target_label text not null default '',
  result text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.admin_audit_logs enable row level security;

drop policy if exists admin_audit_select on public.admin_audit_logs;
create policy admin_audit_select on public.admin_audit_logs
  for select to authenticated using(public.current_app_role()='ADMIN');

grant select on public.admin_audit_logs to authenticated;
revoke all on public.admin_audit_logs from anon;

drop policy if exists profile_admin_select on public.profiles;
create policy profile_admin_select on public.profiles
  for select to authenticated using(public.current_app_role()='ADMIN');
drop policy if exists class_admin_select on public.classes;
create policy class_admin_select on public.classes
  for select to authenticated using(public.current_app_role()='ADMIN');
drop policy if exists class_admin_manage on public.classes;
create policy class_admin_manage on public.classes
  for all to authenticated
  using(public.current_app_role()='ADMIN')
  with check(public.current_app_role()='ADMIN');

create or replace function public.auth_user_profile() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_role public.app_role := 'STUDENT';
begin
  if upper(btrim(coalesce(new.raw_user_meta_data->>'role','')))='TEACHER' then
    v_role := 'TEACHER';
  end if;
  -- ADMIN and other metadata values are intentionally ignored.
  insert into public.profiles(id,email,full_name,role)
  values(new.id,coalesce(new.email,''),coalesce(new.raw_user_meta_data->>'full_name',''),v_role)
  on conflict(id) do update set email=excluded.email;
  return new;
end $$;

create or replace function public.admin_require()
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or public.current_app_role() <> 'ADMIN' then
    raise exception 'Admin permission required';
  end if;
end $$;

create or replace function public.admin_audit(
  p_action text,
  p_target_type text,
  p_target_id uuid default null,
  p_target_label text default '',
  p_result text default 'SUCCESS',
  p_details jsonb default '{}'::jsonb
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_actor uuid; v_email text;
begin
  perform public.admin_require();
  v_actor := auth.uid();
  select p.email into v_email from public.profiles p where p.id=v_actor;
  insert into public.admin_audit_logs(actor_user_id,actor_email,action,target_type,target_id,target_label,result,details)
  values(v_actor,coalesce(v_email,''),btrim(p_action),btrim(p_target_type),p_target_id,btrim(p_target_label),upper(p_result),coalesce(p_details,'{}'::jsonb))
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.admin_require() from public,anon,authenticated;
revoke all on function public.admin_audit(text,text,uuid,text,text,jsonb) from public,anon,authenticated;

create or replace function public.admin_overview()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_users jsonb; v_classes jsonb; v_content jsonb; v_alerts jsonb;
begin
  perform public.admin_require();
  select jsonb_build_object(
    'total',count(*),
    'teachers',count(*) filter(where role='TEACHER'),
    'students',count(*) filter(where role='STUDENT'),
    'administrators',count(*) filter(where role='ADMIN'),
    'new_7d',count(*) filter(where created_at>=now()-interval '7 days'),
    'new_30d',count(*) filter(where created_at>=now()-interval '30 days'),
    'new_teachers_7d',count(*) filter(where role='TEACHER' and created_at>=now()-interval '7 days'),
    'new_students_7d',count(*) filter(where role='STUDENT' and created_at>=now()-interval '7 days'),
    'new_administrators_7d',count(*) filter(where role='ADMIN' and created_at>=now()-interval '7 days'),
    'new_teachers_30d',count(*) filter(where role='TEACHER' and created_at>=now()-interval '30 days'),
    'new_students_30d',count(*) filter(where role='STUDENT' and created_at>=now()-interval '30 days'),
    'new_administrators_30d',count(*) filter(where role='ADMIN' and created_at>=now()-interval '30 days')
  ) into v_users from public.profiles;
  select jsonb_build_object(
    'total',count(*),
    'active',count(*) filter(where deleted_at is null),
    'archived',count(*) filter(where deleted_at is not null)
  ) into v_classes from public.classes;
  select jsonb_build_object(
    'courses',(select count(*) from public.courses where deleted_at is null),
    'lessons',(select count(*) from public.lessons where deleted_at is null),
    'assignments',(select count(*) from public.assignments where deleted_at is null)
  ) into v_content;
  select jsonb_build_object(
    'inactive_users',(select count(*) from public.profiles p where p.account_locked or p.full_name='' or p.full_name is null),
    'data_anomalies',(select count(*) from public.classes c where c.deleted_at is null and (btrim(c.name)='' or c.owner_teacher_id is null))
  ) into v_alerts;
  return jsonb_build_object('users',v_users,'classes',v_classes,'content',v_content,'alerts',v_alerts);
end $$;

create or replace function public.admin_list_accounts()
returns table(
  user_id uuid,
  email text,
  full_name text,
  role text,
  account_locked boolean,
  created_at timestamptz
) language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  perform public.admin_require();
  return query
  select p.id,p.email,p.full_name,p.role::text,p.account_locked,p.created_at
  from public.profiles p
  order by p.created_at desc;
end
$$;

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
) language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  perform public.admin_require();
  return query
  select c.id,c.name,c.grade,c.school_year,c.owner_teacher_id,
    coalesce(p.full_name,''),p.email,
    count(cm.student_id),c.updated_at
  from public.classes c
  left join public.profiles p on p.id=c.owner_teacher_id
  left join public.class_members cm on cm.class_id=c.id
  group by c.id,c.name,c.grade,c.school_year,c.owner_teacher_id,p.full_name,p.email,c.updated_at,c.deleted_at
  order by c.deleted_at nulls first,c.updated_at desc;
end
$$;

create or replace function public.admin_set_account_role(p_user_id uuid,p_role text)
returns public.profiles language plpgsql security definer set search_path=public,pg_temp as $$
declare v_old text; v_email text; v_profile public.profiles;
begin
  perform public.admin_require();
  if p_user_id=auth.uid() then raise exception 'Bạn không thể tự thay đổi vai trò của chính mình'; end if;
  if p_role not in ('TEACHER','STUDENT') then raise exception 'Vai trò không hợp lệ'; end if;
  select role::text,email into v_old,v_email from public.profiles where id=p_user_id;
  if v_old is null then raise exception 'Không tìm thấy tài khoản'; end if;
  if v_old='ADMIN' then raise exception 'Không thể thay đổi vai trò tài khoản quản trị'; end if;
  update public.profiles set role=p_role::public.app_role,updated_at=now() where id=p_user_id returning * into v_profile;
  perform public.admin_audit('CHANGE_ACCOUNT_ROLE','ACCOUNT',p_user_id,coalesce(v_email,''),'SUCCESS',
    jsonb_build_object('old_role',v_old,'new_role',p_role));
  return v_profile;
end $$;

create or replace function public.admin_list_account_logs(p_limit integer default 100)
returns setof jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  perform public.admin_require();
  return query
  select to_jsonb(x) from (
    select * from public.admin_audit_logs order by created_at desc limit greatest(1,least(coalesce(p_limit,100),500))
  ) x;
end
$$;

create or replace function public.admin_delete_class(p_class_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_name text;
begin
  perform public.admin_require();
  select name into v_name from public.classes where id=p_class_id;
  if v_name is null then raise exception 'Không tìm thấy lớp học'; end if;
  perform public.admin_audit('DELETE_CLASS','CLASS',p_class_id,coalesce(v_name,''),'SUCCESS','{}'::jsonb);
  delete from public.classes where id=p_class_id;
end $$;

create or replace function public.admin_lock_class(p_class_id uuid,p_locked boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_name text;
begin
  perform public.admin_require();
  select name into v_name from public.classes where id=p_class_id;
  if v_name is null then raise exception 'Không tìm thấy lớp học'; end if;
  update public.classes set deleted_at=case when p_locked then coalesce(deleted_at,now()) else null end,updated_at=now()
  where id=p_class_id;
  perform public.admin_audit(case when p_locked then 'LOCK_CLASS' else 'RESTORE_CLASS' end,'CLASS',p_class_id,coalesce(v_name,''),'SUCCESS',
    jsonb_build_object('locked',p_locked));
end $$;

create or replace function public.admin_transfer_class(p_class_id uuid,p_teacher_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_name text; v_teacher_name text;
begin
  perform public.admin_require();
  select name into v_name from public.classes where id=p_class_id;
  select full_name into v_teacher_name from public.profiles where id=p_teacher_id and role='TEACHER';
  if v_name is null then raise exception 'Không tìm thấy lớp học'; end if;
  if v_teacher_name is null then raise exception 'Giáo viên đích không hợp lệ'; end if;
  update public.classes set owner_teacher_id=p_teacher_id,updated_at=now() where id=p_class_id;
  perform public.admin_audit('TRANSFER_CLASS','CLASS',p_class_id,coalesce(v_name,''),'SUCCESS',
    jsonb_build_object('new_owner_id',p_teacher_id,'new_owner_name',v_teacher_name));
end $$;

grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_list_accounts() to authenticated;
grant execute on function public.admin_list_classes() to authenticated;
grant execute on function public.admin_set_account_role(uuid,text) to authenticated;
grant execute on function public.admin_list_account_logs(integer) to authenticated;
grant execute on function public.admin_delete_class(uuid) to authenticated;
grant execute on function public.admin_lock_class(uuid,boolean) to authenticated;
grant execute on function public.admin_transfer_class(uuid,uuid) to authenticated;

-- Account lock/unlock must go through Auth Admin API in the Edge Function.
drop function if exists public.admin_set_account_locked(uuid,boolean);

notify pgrst, 'reload schema';
