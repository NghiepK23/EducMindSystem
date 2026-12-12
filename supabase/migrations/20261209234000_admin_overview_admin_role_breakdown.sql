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
    'users', jsonb_build_object(
      'total', (select count(*) from public.profiles),
      'teachers', (select count(*) from public.profiles where role='TEACHER'),
      'students', (select count(*) from public.profiles where role='STUDENT'),
      'administrators', (select count(*) from public.profiles where role='ADMIN'),
      'new_7d', (select count(*) from public.profiles where created_at >= now()-interval '7 days'),
      'new_teachers_7d', (select count(*) from public.profiles where role='TEACHER' and created_at >= now()-interval '7 days'),
      'new_students_7d', (select count(*) from public.profiles where role='STUDENT' and created_at >= now()-interval '7 days'),
      'new_administrators_7d', (select count(*) from public.profiles where role='ADMIN' and created_at >= now()-interval '7 days'),
      'new_30d', (select count(*) from public.profiles where created_at >= now()-interval '30 days'),
      'new_teachers_30d', (select count(*) from public.profiles where role='TEACHER' and created_at >= now()-interval '30 days'),
      'new_students_30d', (select count(*) from public.profiles where role='STUDENT' and created_at >= now()-interval '30 days'),
      'new_administrators_30d', (select count(*) from public.profiles where role='ADMIN' and created_at >= now()-interval '30 days')
    ),
    'classes', jsonb_build_object(
      'total', (select count(*) from public.classes),
      'active', (select count(*) from public.classes where deleted_at is null),
      'archived', (select count(*) from public.classes where deleted_at is not null)
    ),
    'content', jsonb_build_object(
      'courses', (select count(*) from public.courses where deleted_at is null),
      'lessons', (select count(*) from public.lessons where deleted_at is null),
      'assignments', (select count(*) from public.assignments where deleted_at is null)
    ),
    'alerts', jsonb_build_object(
      'inactive_users', (select count(*) from auth.users where email_confirmed_at is null),
      'data_anomalies',
        (select count(*) from public.profiles where btrim(full_name)='' or btrim(email)='')
        + (select count(*) from public.classes c
           join public.profiles p on p.id=c.owner_teacher_id
           where c.deleted_at is null and p.role<>'TEACHER')
        + (select count(*) from public.classes c
           where c.deleted_at is null
             and not exists(select 1 from public.courses co where co.class_id=c.id and co.deleted_at is null))
    )
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_overview() from public,anon;
grant execute on function public.admin_overview() to authenticated;
