alter table public.assignments
  add column if not exists unlock_mastery_threshold numeric(5,4)
  check (unlock_mastery_threshold between 0 and 1);

create or replace function public.student_lesson_unlocked_at(p_lesson uuid,p_threshold numeric)
returns boolean
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_course uuid;
  v_sequential boolean;
  v_topic_order integer;
  v_topic_created timestamptz;
  v_topic_id uuid;
  v_lesson_order integer;
  v_lesson_created timestamptz;
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT'
     or p_threshold is null or p_threshold<0 or p_threshold>1 then
    return false;
  end if;

  select l.course_id,c.sequential_unlock,t.display_order,t.created_at,t.id,l.display_order,l.created_at
  into v_course,v_sequential,v_topic_order,v_topic_created,v_topic_id,v_lesson_order,v_lesson_created
  from public.lessons l
  join public.course_topics t on t.id=l.topic_id
  join public.courses c on c.id=l.course_id
  where l.id=p_lesson and l.deleted_at is null and t.deleted_at is null;
  if not found or not public.can_access_course(v_course) then return false; end if;
  if not v_sequential then return true; end if;

  return not exists(
    select 1
    from public.lessons previous_lesson
    join public.course_topics previous_topic on previous_topic.id=previous_lesson.topic_id
    where previous_lesson.course_id=v_course
      and previous_lesson.status='PUBLISHED' and previous_lesson.deleted_at is null
      and previous_topic.status='PUBLISHED' and previous_topic.deleted_at is null
      and (previous_topic.display_order,previous_topic.created_at,previous_topic.id,
           previous_lesson.display_order,previous_lesson.created_at,previous_lesson.id)
          < (v_topic_order,v_topic_created,v_topic_id,v_lesson_order,v_lesson_created,p_lesson)
      and exists(
        select 1 from public.learning_objectives o
        where o.lesson_id=previous_lesson.id
          and coalesce((
            select m.mastery_score
            from public.mastery m
            where m.student_id=auth.uid() and m.objective_id=o.id
          ),0)<p_threshold
      )
  );
end $$;

create or replace function public.student_assignment_unlocked(p_assignment uuid)
returns boolean
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_lesson uuid;
  v_course uuid;
  v_threshold numeric;
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then return false; end if;

  select a.lesson_id,a.course_id,coalesce(a.unlock_mastery_threshold,0.8)
  into v_lesson,v_course,v_threshold
  from public.assignments a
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

create or replace function public.student_can_submit(x uuid)
returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select exists(
    select 1 from public.assignments a
    where a.id=x and a.status='PUBLISHED' and a.deleted_at is null
      and public.student_content(a.course_id,a.topic_id,a.lesson_id)
      and public.student_assignment_unlocked(a.id)
      and (now()<=a.due_at or (a.allow_late and now()<=a.late_close_at))
  )
$$;

create or replace function public.student_assignment_questions(x uuid)
returns table(question_id uuid,content text,kind text,options jsonb,display_order integer,weight numeric)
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
      and (
        public.student_assignment_unlocked(a.id)
        or exists(
          select 1 from public.assignment_submissions s
          where s.assignment_id=a.id and s.student_id=auth.uid()
        )
      )
  ) then
    raise exception 'Assignment unavailable';
  end if;
  return query
    select q.id,q.content,q.kind,q.options,aq.display_order,aq.weight
    from public.assignment_questions aq
    join public.questions q on q.id=aq.question_id
    where aq.assignment_id=x
    order by aq.display_order,aq.question_id;
end $$;

revoke all on function
  public.student_lesson_unlocked_at(uuid,numeric),
  public.student_assignment_unlocked(uuid),
  public.student_can_submit(uuid),
  public.student_assignment_questions(uuid)
from public,anon;
grant execute on function
  public.student_lesson_unlocked_at(uuid,numeric),
  public.student_assignment_unlocked(uuid),
  public.student_can_submit(uuid),
  public.student_assignment_questions(uuid)
to authenticated;
