begin;

alter table public.assignments
  alter column unlock_mastery_threshold set default 0.8;

update public.assignments a
set unlock_mastery_threshold=coalesce(c.lesson_unlock_mastery_threshold,0.8)
from public.courses c
where c.id=a.course_id and a.unlock_mastery_threshold is null;

create or replace function public.student_lesson_unlock_status(p_lesson uuid)
returns table(
  unlocked boolean,
  block_reason text,
  blocking_assignment_id uuid,
  blocking_assignment_title text,
  threshold numeric,
  objective_ids uuid[]
)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_course uuid;
  v_sequential boolean;
  v_topic_order integer;
  v_topic_created timestamptz;
  v_topic_id uuid;
  v_lesson_order integer;
  v_lesson_created timestamptz;
  v_previous_lesson uuid;
  v_assignment record;
  v_submission record;
begin
  unlocked := false;
  block_reason := 'UNAVAILABLE';
  blocking_assignment_id := null;
  blocking_assignment_title := null;
  threshold := null;
  objective_ids := '{}';

  if auth.uid() is null or public.current_app_role()<>'STUDENT' then
    return next;
    return;
  end if;

  select l.course_id,c.sequential_unlock,t.display_order,t.created_at,t.id,l.display_order,l.created_at
  into v_course,v_sequential,v_topic_order,v_topic_created,v_topic_id,v_lesson_order,v_lesson_created
  from public.lessons l
  join public.course_topics t on t.id=l.topic_id
  join public.courses c on c.id=l.course_id
  where l.id=p_lesson and l.status='PUBLISHED' and l.deleted_at is null
    and t.status='PUBLISHED' and t.deleted_at is null;
  if not found or not public.can_access_course(v_course) then
    return next;
    return;
  end if;

  select coalesce(array_agg(o.id), '{}') into objective_ids
  from public.learning_objectives o
  where o.lesson_id=p_lesson;

  if not v_sequential then
    unlocked := true;
    block_reason := null;
    return next;
    return;
  end if;

  select previous_lesson.id into v_previous_lesson
  from public.lessons previous_lesson
  join public.course_topics previous_topic on previous_topic.id=previous_lesson.topic_id
  where previous_lesson.course_id=v_course
    and previous_lesson.status='PUBLISHED' and previous_lesson.deleted_at is null
    and previous_topic.status='PUBLISHED' and previous_topic.deleted_at is null
    and (previous_topic.display_order,previous_topic.created_at,previous_topic.id,
         previous_lesson.display_order,previous_lesson.created_at,previous_lesson.id)
        < (v_topic_order,v_topic_created,v_topic_id,v_lesson_order,v_lesson_created,p_lesson)
  order by previous_topic.display_order desc,previous_topic.created_at desc,previous_topic.id desc,
           previous_lesson.display_order desc,previous_lesson.created_at desc,previous_lesson.id desc
  limit 1;

  if v_previous_lesson is null then
    unlocked := true;
    block_reason := null;
    return next;
    return;
  end if;

  for v_assignment in
    select a.id,a.title,coalesce(a.unlock_mastery_threshold,c.lesson_unlock_mastery_threshold,0.8) as threshold
    from public.assignments a
    join public.courses c on c.id=a.course_id
    where a.course_id=v_course and a.status='PUBLISHED' and a.deleted_at is null
      and (
        a.lesson_id=v_previous_lesson
        or (
          a.lesson_id is null
          and exists(
            select 1
            from (
              select ao.objective_id
              from public.assignment_objectives ao
              where ao.assignment_id=a.id
              union
              select qo.objective_id
              from public.assignment_questions aq
              join public.question_objectives qo on qo.question_id=aq.question_id
              where aq.assignment_id=a.id
            ) linked_objectives
            join public.learning_objectives o on o.id=linked_objectives.objective_id
            having count(distinct o.lesson_id)=1 and bool_or(o.lesson_id=v_previous_lesson)
          )
        )
      )
    order by a.created_at,a.id
  loop
    select s.graded_at,s.correct_count,s.evaluated_count into v_submission
    from public.assignment_submissions s
    where s.assignment_id=v_assignment.id and s.student_id=auth.uid();

    if not found then
      unlocked := false;
      block_reason := 'WAITING_SUBMISSION';
    elsif v_submission.graded_at is null then
      unlocked := false;
      block_reason := 'WAITING_GRADING';
    elsif v_submission.evaluated_count=0 then
      unlocked := false;
      block_reason := 'BELOW_THRESHOLD';
    elsif v_submission.correct_count::numeric / v_submission.evaluated_count < v_assignment.threshold then
      unlocked := false;
      block_reason := 'BELOW_THRESHOLD';
    else
      continue;
    end if;

    blocking_assignment_id := v_assignment.id;
    blocking_assignment_title := v_assignment.title;
    threshold := v_assignment.threshold;
    return next;
    return;
  end loop;

  unlocked := true;
  block_reason := null;
  return next;
end $$;

create or replace function public.student_lesson_unlocked_at(p_lesson uuid,p_threshold numeric)
returns boolean
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_unlocked boolean;
begin
  if p_threshold is null or p_threshold<0 or p_threshold>1 then return false; end if;
  select s.unlocked into v_unlocked
  from public.student_lesson_unlock_status(p_lesson) s;
  return coalesce(v_unlocked,false);
end $$;

create or replace function public.student_assignment_unlocked(p_assignment uuid)
returns boolean
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_lesson uuid;
  v_course uuid;
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then return false; end if;

  select a.lesson_id,a.course_id into v_lesson,v_course
  from public.assignments a
  where a.id=p_assignment;
  if not found or not public.can_access_course(v_course) then return false; end if;

  if v_lesson is not null then
    return public.student_lesson_unlocked_at(v_lesson,0.8);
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
    where not public.student_lesson_unlocked_at(o.lesson_id,0.8)
  );
end $$;

create or replace function public.student_can_submit(x uuid)
returns boolean
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  return exists(
    select 1 from public.assignments a
    where a.id=x and a.status='PUBLISHED' and a.deleted_at is null
      and public.student_content(a.course_id,a.topic_id,a.lesson_id)
      and public.student_assignment_unlocked(a.id)
      and (now()<=a.due_at or (a.allow_late and now()<=a.late_close_at))
  );
end $$;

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
      and public.student_assignment_unlocked(a.id)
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

create function public.student_course_lesson_unlock_states(p_course uuid)
returns table(
  lesson_id uuid,
  unlocked boolean,
  block_reason text,
  blocking_assignment_id uuid,
  blocking_assignment_title text,
  threshold numeric,
  objective_ids uuid[]
)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT'
    or not public.can_access_course(p_course) then
    raise exception 'Không có quyền xem trạng thái mở bài học.' using errcode='42501';
  end if;

  return query
  select l.id,s.unlocked,s.block_reason,s.blocking_assignment_id,
         s.blocking_assignment_title,s.threshold,s.objective_ids
  from public.lessons l
  join public.course_topics t on t.id=l.topic_id
  cross join lateral public.student_lesson_unlock_status(l.id) s
  where l.course_id=p_course and l.status='PUBLISHED' and l.deleted_at is null
    and t.status='PUBLISHED' and t.deleted_at is null
  order by t.display_order,t.created_at,t.id,l.display_order,l.created_at,l.id;
end $$;

create or replace function public.can_read_resource(p text)
returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select exists(
    select 1
    from public.resources r
    where r.storage_path=p and r.deleted_at is null
      and public.can_access_course(r.course_id)
      and (
        public.current_app_role()='TEACHER'
        or r.lesson_id is null
        or exists(
          select 1
          from public.lessons l
          join public.course_topics t on t.id=l.topic_id
          where l.id=r.lesson_id and l.status='PUBLISHED' and t.status='PUBLISHED'
            and public.student_lesson_unlocked_at(l.id,0.8)
        )
      )
  )
$$;

drop policy if exists objective_read on public.learning_objectives;
create policy objective_read on public.learning_objectives for select to authenticated
  using(exists(
    select 1
    from public.lessons l
    where l.id=lesson_id and public.can_access_course(l.course_id)
      and (
        public.current_app_role()='TEACHER'
        or (l.status='PUBLISHED' and public.student_lesson_unlocked_at(l.id,0.8))
      )
  ));

drop policy if exists assignment_read on public.assignments;
create policy assignment_read on public.assignments for select to authenticated
  using(
    public.can_access_course(course_id)
    and (
      public.can_manage_course(course_id)
      or (
        status='PUBLISHED' and deleted_at is null
        and public.student_content(course_id,topic_id,lesson_id)
        and public.student_assignment_unlocked(id)
      )
    )
  );

drop policy if exists assignment_deleted_read on public.assignments;
create policy assignment_deleted_read on public.assignments for select to authenticated
  using(
    deleted_at is not null and public.can_access_course(course_id)
    and (
      public.can_manage_course(course_id)
      or (public.current_app_role()='STUDENT' and public.student_assignment_unlocked(id))
    )
  );

drop policy if exists resource_read on public.resources;
create policy resource_read on public.resources for select to authenticated
  using (
    public.can_read_resource(storage_path)
    or (
      storage_path is null and deleted_at is null and public.can_access_course(course_id)
      and (
        public.current_app_role()='TEACHER'
        or lesson_id is null
        or exists(
          select 1
          from public.lessons l
          join public.course_topics t on t.id=l.topic_id
          where l.id=lesson_id and l.status='PUBLISHED' and t.status='PUBLISHED'
            and public.student_lesson_unlocked_at(l.id,0.8)
        )
      )
    )
  );

revoke all on function public.student_lesson_unlock_status(uuid) from public,anon,authenticated;
revoke all on function public.student_course_lesson_unlock_states(uuid) from public,anon;
grant execute on function public.student_lesson_unlocked_at(uuid,numeric) to authenticated;
grant execute on function public.student_assignment_unlocked(uuid) to authenticated;
grant execute on function public.student_can_submit(uuid) to authenticated;
grant execute on function public.student_assignment_questions(uuid) to authenticated;
grant execute on function public.student_course_lesson_unlock_states(uuid) to authenticated;
grant execute on function public.can_read_resource(text) to authenticated;

notify pgrst, 'reload schema';

commit;
