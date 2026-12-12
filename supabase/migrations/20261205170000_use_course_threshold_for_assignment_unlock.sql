begin;

create or replace function public.student_assignment_unlocked(p_assignment uuid)
returns boolean
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_lesson uuid;
  v_course uuid;
  v_threshold numeric;
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then return false; end if;

  select a.lesson_id,a.course_id,coalesce(c.lesson_unlock_mastery_threshold,0.8)
  into v_lesson,v_course,v_threshold
  from public.assignments a
  join public.courses c on c.id=a.course_id
  where a.id=p_assignment and a.deleted_at is null;
  if not found or not public.can_access_course(v_course) then return false; end if;

  if v_lesson is not null then
    return public.student_lesson_unlocked_at(v_lesson,v_threshold);
  end if;

  return not exists(
    select 1
    from (
      select ao.objective_id
      from public.assignment_objectives ao
      where ao.assignment_id=p_assignment
      union
      select qo.objective_id
      from public.assignment_questions aq
      join public.question_objectives qo on qo.question_id=aq.question_id
      where aq.assignment_id=p_assignment
    ) linked_objectives
    join public.learning_objectives o on o.id=linked_objectives.objective_id
    where not public.student_lesson_unlocked_at(o.lesson_id,v_threshold)
  );
end $$;

commit;
