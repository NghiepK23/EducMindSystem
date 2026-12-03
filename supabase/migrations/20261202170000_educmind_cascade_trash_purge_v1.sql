begin;

drop function public.purge_trashed_item(text, uuid);

create or replace function public.guard_assignment_question() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_assignment uuid;
  v_course uuid;
begin
  if public.educmind_is_system() then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  v_assignment := case when tg_op='DELETE' then old.assignment_id else new.assignment_id end;
  if tg_op='UPDATE' and old.assignment_id is distinct from new.assignment_id
     and exists(select 1 from public.assignment_submissions s where s.assignment_id=old.assignment_id) then
    raise exception 'Assignment questions are locked after the first submission';
  end if;
  if tg_op='DELETE' and not exists(select 1 from public.assignments a where a.id=v_assignment) then
    return old;
  end if;
  if exists(select 1 from public.assignment_submissions s where s.assignment_id=v_assignment) then
    raise exception 'Assignment questions are locked after the first submission';
  end if;
  if tg_op='DELETE' then return old; end if;
  select a.course_id into v_course from public.assignments a where a.id=v_assignment;
  if v_course is null or not exists(
    select 1 from public.questions q
    where q.id=new.question_id
      and q.course_id=v_course and q.deleted_at is null
  ) then
    raise exception 'Question is not in the assignment course';
  end if;
  return new;
end $$;

create or replace function public.guard_assessment_questions_lock() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if public.educmind_is_system() then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if tg_op='UPDATE' and new.assessment_id=old.assessment_id and new.question_id=old.question_id and new.weight=old.weight then
    return new;
  end if;
  if tg_op in ('UPDATE','DELETE') and exists(select 1 from public.assessment_attempts t where t.assessment_id=old.assessment_id) then
    raise exception 'Assessment questions are locked after the first attempt';
  end if;
  if tg_op in ('INSERT','UPDATE') and exists(select 1 from public.assessment_attempts t where t.assessment_id=new.assessment_id) then
    raise exception 'Assessment questions are locked after the first attempt';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

create function public.purge_trashed_item(p_type text, p_id uuid)
returns table(bucket_name text, object_path text)
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_course uuid;
  v_found boolean;
  v_topics uuid[] := '{}';
  v_lessons uuid[] := '{}';
  v_assignments uuid[] := '{}';
  v_assessments uuid[] := '{}';
  v_objectives uuid[] := '{}';
  v_questions uuid[] := '{}';
  v_practice_sessions uuid[] := '{}';
  v_question_submissions uuid[] := '{}';
  v_question_attempts uuid[] := '{}';
  v_question_practice_sessions uuid[] := '{}';
  v_assignment uuid;
  v_assessment uuid;
  v_practice_session uuid;
  v_practice_record record;
  v_submission uuid;
  v_attempt uuid;
  v_previous_system_write text := coalesce(current_setting('educmind.system_write', true), '');
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;

  case p_type
    when 'topic' then
      select course_id into v_course
      from public.course_topics where id=p_id and deleted_at is not null for update;
    when 'lesson' then
      select course_id into v_course
      from public.lessons where id=p_id and deleted_at is not null for update;
    when 'assignment' then
      select course_id into v_course
      from public.assignments where id=p_id and deleted_at is not null for update;
    when 'question' then
      select course_id into v_course
      from public.questions where id=p_id and deleted_at is not null for update;
    else
      raise exception 'Unsupported trash item type' using errcode='22023';
  end case;
  v_found := found;

  if not v_found or not public.can_manage_course(v_course) then
    raise exception 'Trashed item is unavailable' using errcode='42501';
  end if;

  if p_type='topic' then
    v_topics := array[p_id];
    select coalesce(array_agg(id), '{}') into v_lessons
    from public.lessons where course_id=v_course and topic_id=p_id;
  elsif p_type='lesson' then
    v_lessons := array[p_id];
  elsif p_type='assignment' then
    v_assignments := array[p_id];
  else
    v_questions := array[p_id];
  end if;

  if cardinality(v_lessons)>0 then
    select coalesce(array_agg(id), '{}') into v_objectives
    from public.learning_objectives where lesson_id=any(v_lessons);
  end if;

  if p_type in ('topic','lesson') then
    select coalesce(array_agg(id), '{}') into v_assignments
    from public.assignments
    where course_id=v_course and (topic_id=any(v_topics) or lesson_id=any(v_lessons));
    select coalesce(array_agg(id), '{}') into v_assessments
    from public.assessments
    where course_id=v_course and (topic_id=any(v_topics) or lesson_id=any(v_lessons));
  end if;

  if p_type<>'question' then
    select coalesce(array_agg(q.id), '{}') into v_questions
    from (
      select aq.question_id as id
      from public.assignment_questions aq
      where aq.assignment_id=any(v_assignments)
      union
      select aq.question_id
      from public.assessment_questions aq
      where aq.assessment_id=any(v_assessments)
    ) q;
  end if;

  if cardinality(v_questions)>0 then
    select coalesce(array_agg(affected.id), '{}') into v_question_submissions
    from (
      select s.id
      from public.assignment_submissions s
      join public.assignment_questions aq on aq.assignment_id=s.assignment_id
      where aq.question_id=any(v_questions)
      union
      select a.submission_id
      from public.assignment_submission_answers a
      where a.question_id=any(v_questions)
    ) affected;
    select coalesce(array_agg(affected.id), '{}') into v_question_attempts
    from (
      select t.id
      from public.assessment_attempts t
      join public.assessment_questions aq on aq.assessment_id=t.assessment_id
      where aq.question_id=any(v_questions)
      union
      select a.attempt_id
      from public.submission_answers a
      where a.question_id=any(v_questions)
    ) affected;
  end if;

  select coalesce(array_agg(distinct s.id), '{}') into v_practice_sessions
  from public.practice_sessions s
  where s.objective_id=any(v_objectives)
     or (cardinality(v_questions)>0 and exists(
       select 1 from public.practice_session_questions q
       where q.session_id=s.id and q.question_id=any(v_questions)
     ));
  select coalesce(array_agg(distinct s.id), '{}') into v_question_practice_sessions
  from public.practice_sessions s
  where cardinality(v_questions)>0 and exists(
    select 1 from public.practice_session_questions q
    where q.session_id=s.id and q.question_id=any(v_questions)
  );

  return query
    select 'educmind-resources'::text, r.storage_path
    from public.resources r
    where cardinality(v_lessons)>0 and r.lesson_id=any(v_lessons) and r.storage_path is not null
    union all
    select 'educmind-submissions'::text, s.storage_path
    from public.assignment_submissions s
    where cardinality(v_assignments)>0 and s.assignment_id=any(v_assignments) and s.storage_path is not null;

  perform set_config('educmind.system_write', 'on', true);

  if cardinality(v_questions)>0 then
    delete from public.question_objectives where question_id=any(v_questions);
    delete from public.assignment_submission_answers where question_id=any(v_questions);
    delete from public.submission_answers where question_id=any(v_questions);
    delete from public.assignment_questions where question_id=any(v_questions);
    delete from public.assessment_questions where question_id=any(v_questions);
    delete from public.practice_session_questions where question_id=any(v_questions);
  end if;

  foreach v_assignment in array v_assignments loop
    perform public.clear_evidence('ASSIGNMENT', v_assignment);
  end loop;

  foreach v_assessment in array v_assessments loop
    perform public.clear_evidence('ASSESSMENT', v_assessment);
  end loop;

  foreach v_practice_session in array v_practice_sessions loop
    perform public.clear_evidence('PRACTICE', v_practice_session);
  end loop;

  delete from public.assignment_submissions where assignment_id=any(v_assignments);
  delete from public.assessment_attempts where assessment_id=any(v_assessments);

  if cardinality(v_questions)>0 then
    delete from public.questions where id=any(v_questions);
  end if;

  update public.practice_sessions s
  set correct_count=coalesce((
        select count(*) filter(where q.is_correct)
        from public.practice_session_questions q where q.session_id=s.id
      ),0),
      status=case
        when not exists(select 1 from public.practice_session_questions q where q.session_id=s.id)
          or not exists(select 1 from public.practice_session_questions q where q.session_id=s.id and q.answered_at is null)
          then 'COMPLETED'
        else 'IN_PROGRESS'
      end,
      score=case
        when exists(select 1 from public.practice_session_questions q where q.session_id=s.id)
          and not exists(select 1 from public.practice_session_questions q where q.session_id=s.id and q.answered_at is null)
          then (
            select count(*) filter(where q.is_correct)::numeric/nullif(count(*),0)
            from public.practice_session_questions q where q.session_id=s.id
          )
        else null
      end,
      completed_at=case
        when not exists(select 1 from public.practice_session_questions q where q.session_id=s.id)
          or not exists(select 1 from public.practice_session_questions q where q.session_id=s.id and q.answered_at is null)
          then coalesce(s.completed_at,clock_timestamp())
        else null
      end
  where s.id=any(v_question_practice_sessions)
    and not (s.objective_id=any(v_objectives));

  for v_practice_record in
    select s.id,s.student_id,s.objective_id,s.score
    from public.practice_sessions s
    where s.id=any(v_question_practice_sessions)
      and s.status='COMPLETED' and s.score is not null
      and not (s.objective_id=any(v_objectives))
  loop
    perform public.record_evidence(
      v_practice_record.student_id,
      v_practice_record.objective_id,
      'PRACTICE',
      v_practice_record.id,
      v_practice_record.score
    );
  end loop;

  foreach v_submission in array v_question_submissions loop
    if exists(
      select 1 from public.assignment_submissions s
      where s.id=v_submission and s.question_grading_enabled
    ) and not exists(
      select 1 from public.assignment_questions aq
      where aq.assignment_id=(select s.assignment_id from public.assignment_submissions s where s.id=v_submission)
    ) then
      perform public.educmind_write_assignment_grade(v_submission,null,null,null);
    else
      perform public.autograde_assignment_submission(v_submission);
    end if;
  end loop;

  foreach v_attempt in array v_question_attempts loop
    perform public.autograde_attempt(v_attempt);
  end loop;

  foreach v_assessment in array v_assessments loop
    perform public.clear_evidence('ASSESSMENT', v_assessment);
  end loop;

  delete from public.practice_sessions where objective_id=any(v_objectives);
  delete from public.assessment_extra_attempts where assessment_id=any(v_assessments);
  delete from public.assignments where id=any(v_assignments);
  delete from public.assessments where id=any(v_assessments);
  delete from public.resources where cardinality(v_lessons)>0 and lesson_id=any(v_lessons);
  delete from public.notifications n
  where exists(select 1 from unnest(v_assignments) as x(id) where n.payload->>'assignment_id'=x.id::text)
     or exists(select 1 from unnest(v_assessments) as x(id) where n.payload->>'assessment_id'=x.id::text)
     or exists(select 1 from unnest(v_lessons) as x(id) where n.payload->>'lesson_id'=x.id::text);

  if cardinality(v_objectives)>0 then
    delete from public.learning_evidence where objective_id=any(v_objectives);
    delete from public.mastery where objective_id=any(v_objectives);
    delete from public.knowledge_gaps where objective_id=any(v_objectives);
    delete from public.recommendations where objective_id=any(v_objectives);
  end if;

  if cardinality(v_lessons)>0 then
    delete from public.lessons where id=any(v_lessons);
  end if;
  if cardinality(v_topics)>0 then
    delete from public.course_topics where id=any(v_topics);
  end if;

  perform set_config('educmind.system_write', v_previous_system_write, true);
  return;
end
$$;

revoke all on function public.purge_trashed_item(text,uuid) from public,anon,authenticated;
grant execute on function public.purge_trashed_item(text,uuid) to authenticated;

commit;
