drop function public.student_assignment_questions(uuid);

create function public.student_assignment_questions(x uuid)
returns table(
  question_id uuid,
  content text,
  kind text,
  options jsonb,
  display_order integer,
  weight numeric,
  media jsonb,
  difficulty text
)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_course uuid;
begin
  select a.course_id into v_course
  from public.assignments a
  where a.id=x and a.deleted_at is null;
  if auth.uid() is null or v_course is null or not public.can_access_course(v_course) then
    raise exception 'Assignment unavailable';
  end if;
  if public.current_app_role()='TEACHER' and not public.can_manage_assignment(x) then
    raise exception 'Assignment unavailable';
  end if;
  if public.current_app_role()='STUDENT' and not exists(
    select 1 from public.assignments a
    where a.id=x and a.status='PUBLISHED' and a.deleted_at is null
      and public.student_content(a.course_id,a.topic_id,a.lesson_id)
      and public.student_assignment_unlocked(a.id)
  ) then
    raise exception 'Assignment unavailable';
  end if;

  return query
    select q.id,q.content,q.kind,q.options,aq.display_order,aq.weight,q.media,q.difficulty
    from public.assignment_questions aq
    join public.questions q on q.id=aq.question_id
    where aq.assignment_id=x
    order by
      case q.difficulty when 'EASY' then 1 when 'MEDIUM' then 2 when 'HARD' then 3 else 2 end,
      aq.display_order,
      aq.question_id;
end $$;

revoke all on function public.student_assignment_questions(uuid) from public,anon;
grant execute on function public.student_assignment_questions(uuid) to authenticated;
