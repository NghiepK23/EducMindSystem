begin;

create or replace function public.submit_assignment_attempt(
  p_assignment uuid,p_attempt_token uuid,p_answers jsonb
) returns setof public.assignment_submissions
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_assignment public.assignments%rowtype;
  v_submission public.assignment_submissions%rowtype;
  v_answer jsonb;
  v_question uuid;
  v_count integer;
  v_attempt_number integer;
  v_status text;
  v_practice boolean;
  v_previous_write text:=coalesce(current_setting('educmind.practice_attempt_write',true),'');
  v_previous_system_write text:=coalesce(current_setting('educmind.system_write',true),'');
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then
    raise exception 'Only students can submit an assignment';
  end if;
  if p_attempt_token is null or jsonb_typeof(p_answers)<>'array' then
    raise exception 'Assignment answers are invalid';
  end if;

  select a.* into v_assignment
  from public.assignments a
  where a.id=p_assignment and a.status='PUBLISHED' and a.deleted_at is null
  for update;
  if not found or not public.student_content(v_assignment.course_id,v_assignment.topic_id,v_assignment.lesson_id)
     or not public.student_assignment_unlocked(p_assignment) then
    raise exception 'Assignment unavailable';
  end if;

  select count(*) into v_count
  from public.assignment_questions aq
  where aq.assignment_id=p_assignment;
  if v_count=0 or jsonb_array_length(p_answers)<>v_count then
    raise exception 'Every assignment question must have one answer';
  end if;
  if exists(
    select 1
    from jsonb_array_elements(p_answers) as item(value)
    where jsonb_typeof(item.value)<>'object'
       or jsonb_typeof(item.value->'question_id')<>'string'
       or item.value->'answer_content' is null
       or jsonb_typeof(item.value->'answer_content')='null'
       or not exists(
         select 1 from public.assignment_questions aq
         where aq.assignment_id=p_assignment
           and aq.question_id=(item.value->>'question_id')::uuid
       )
  ) or (
    select count(distinct (item.value->>'question_id')::uuid)
    from jsonb_array_elements(p_answers) as item(value)
  )<>v_count then
    raise exception 'Assignment answers contain duplicate or unrelated questions';
  end if;

  v_practice:=clock_timestamp()>case when v_assignment.allow_late then v_assignment.late_close_at else v_assignment.due_at end;
  if v_practice then
    select s.* into v_submission
    from public.assignment_submissions s
    where s.assignment_id=p_assignment and s.student_id=auth.uid()
      and s.is_practice_attempt and s.submission_token=p_attempt_token;
    if not found then
      if not public.student_can_retake_assignment(p_assignment) then
        raise exception 'Maximum post-deadline practice attempts reached';
      end if;
      select count(*)+1 into v_attempt_number
      from public.assignment_submissions s
      where s.assignment_id=p_assignment and s.student_id=auth.uid()
        and s.is_practice_attempt;
      perform set_config('educmind.practice_attempt_write','on',true);
      insert into public.assignment_submissions(
        assignment_id,student_id,status,is_practice_attempt,practice_attempt_number,submission_token
      ) values (
        p_assignment,auth.uid(),'LATE',true,v_attempt_number,p_attempt_token
      ) returning * into v_submission;
    end if;
  else
    if not public.student_can_submit(p_assignment) then
      raise exception 'Assignment submission window is closed';
    end if;
    select s.* into v_submission
    from public.assignment_submissions s
    where s.assignment_id=p_assignment and s.student_id=auth.uid()
      and not s.is_practice_attempt
    for update;
    if found then
      if v_submission.score is not null or v_submission.graded_at is not null then
        perform public.clear_evidence('ASSIGNMENT',v_assignment.id,auth.uid());
        perform set_config('educmind.system_write','on',true);
        update public.assignment_submissions
        set status=case when clock_timestamp()<=v_assignment.due_at then 'SUBMITTED' else 'LATE' end,
            submitted_at=clock_timestamp(),
            score=null,
            feedback='',
            graded_by=null,
            graded_at=null,
            correct_count=0,
            evaluated_count=0
        where id=v_submission.id
        returning * into v_submission;
        delete from public.assignment_submission_answers
        where submission_id=v_submission.id;
      else
        update public.assignment_submissions
        set status=case when clock_timestamp()<=v_assignment.due_at then 'SUBMITTED' else 'LATE' end,
            submitted_at=clock_timestamp()
        where id=v_submission.id
        returning * into v_submission;
      end if;
    else
      v_status:=case when clock_timestamp()<=v_assignment.due_at then 'SUBMITTED' else 'LATE' end;
      insert into public.assignment_submissions(assignment_id,student_id,status)
      values(p_assignment,auth.uid(),v_status)
      returning * into v_submission;
    end if;
  end if;

  for v_answer in select value from jsonb_array_elements(p_answers)
  loop
    v_question:=(v_answer->>'question_id')::uuid;
    insert into public.assignment_submission_answers(submission_id,question_id,answer_content)
    values(v_submission.id,v_question,v_answer->'answer_content')
    on conflict(submission_id,question_id) do update
      set answer_content=excluded.answer_content;
  end loop;

  perform set_config('educmind.practice_attempt_write',v_previous_write,true);
  perform set_config('educmind.system_write',v_previous_system_write,true);
  select s.* into v_submission from public.assignment_submissions s where s.id=v_submission.id;
  return next v_submission;
end $$;

revoke all on function public.submit_assignment_attempt(uuid,uuid,jsonb) from public,anon;
grant execute on function public.submit_assignment_attempt(uuid,uuid,jsonb) to authenticated;

commit;
