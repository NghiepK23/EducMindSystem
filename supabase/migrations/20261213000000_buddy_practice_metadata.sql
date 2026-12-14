begin;

create or replace function public.buddy_practice_plan_summaries(
  p_course uuid,p_status text,p_limit integer
) returns table(
  total_count bigint,
  student_name text,
  lesson_title text,
  objective_code text,
  activity_kind text,
  question_count integer,
  recommendation_status text
)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_role text;
begin
  v_role:=public.current_app_role()::text;
  if auth.uid() is null or v_role is null or v_role not in ('STUDENT','TEACHER')
     or p_course is null or p_limit is null or p_limit not between 1 and 5
     or (p_status is not null and p_status not in ('ACTIVE','ACCEPTED','COMPLETED','DISMISSED')) then
    raise exception 'Invalid Buddy practice-plan request';
  end if;

  if not exists (
    select 1
    from public.courses c
    join public.classes cl on cl.id=c.class_id
    where c.id=p_course and c.deleted_at is null and cl.deleted_at is null
      and (
        (v_role='TEACHER' and public.can_manage_class(cl.id))
        or (v_role='STUDENT' and public.can_access_course(c.id))
      )
  ) then
    raise exception 'Course unavailable';
  end if;

  return query
  with visible_plans as (
    select p.recommendation_id,p.student_id,p.scope_id,p.kind,p.question_count,r.status,
      r.created_at,pr.full_name,l.title as lesson_title,o.code as objective_code
    from public.recommendation_practice_plans p
    join public.recommendations r on r.id=p.recommendation_id and r.student_id=p.student_id
    join public.profiles pr on pr.id=p.student_id
    join public.learning_objectives o on o.id=r.objective_id
    join public.lessons l on l.id=p.scope_id and l.id=o.lesson_id
    join public.course_topics t on t.id=l.topic_id
    join public.courses c on c.id=l.course_id
    join public.classes cl on cl.id=c.class_id
    where c.id=p_course and c.deleted_at is null and cl.deleted_at is null
      and l.deleted_at is null and l.status='PUBLISHED'
      and t.deleted_at is null and t.status='PUBLISHED'
      and (p_status is null or r.status::text=p_status)
      and (
        (v_role='TEACHER' and public.can_manage_class(cl.id))
        or (
          v_role='STUDENT' and p.student_id=auth.uid()
          and public.student_lesson_unlocked_at(l.id,c.lesson_unlock_mastery_threshold)
        )
      )
  ), counted_plans as (
    select count(*) over() as total_count,*
    from visible_plans
  )
  select cp.total_count,cp.full_name,cp.lesson_title,cp.objective_code,
    cp.kind,cp.question_count,cp.status::text
  from counted_plans cp
  order by cp.created_at desc,cp.scope_id,cp.objective_code,cp.recommendation_id
  limit p_limit;
end
$$;

create or replace function public.buddy_practice_content_alert_count(p_class uuid)
returns bigint
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or public.current_app_role()<>'TEACHER'
     or p_class is null or not public.can_manage_class(p_class) then
    raise exception 'Class unavailable';
  end if;

  return (
    select count(*)
    from public.adaptive_practice_shortage_alerts a
    where a.class_id=p_class and a.teacher_id=auth.uid()
  );
end
$$;

revoke all on function public.buddy_practice_plan_summaries(uuid,text,integer)
  from public,anon,authenticated;
revoke all on function public.buddy_practice_content_alert_count(uuid)
  from public,anon,authenticated;
grant execute on function public.buddy_practice_plan_summaries(uuid,text,integer) to authenticated;
grant execute on function public.buddy_practice_content_alert_count(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
