begin;

alter table public.assignments
  add column post_deadline_attempts integer not null default 0
    check (post_deadline_attempts >= 0);

alter table public.assignment_submissions
  add column is_practice_attempt boolean not null default false,
  add column practice_attempt_number integer not null default 0,
  add column submission_token uuid,
  add constraint assignment_submissions_practice_attempt_fields_check
    check (
      (not is_practice_attempt and practice_attempt_number=0 and submission_token is null)
      or (is_practice_attempt and practice_attempt_number>=1 and submission_token is not null)
    );

alter table public.assignment_submissions
  drop constraint if exists assignment_submissions_assignment_id_student_id_key;
create unique index assignment_submissions_one_regular_attempt
  on public.assignment_submissions(assignment_id,student_id)
  where not is_practice_attempt;
create unique index assignment_submissions_practice_attempt_number
  on public.assignment_submissions(assignment_id,student_id,practice_attempt_number)
  where is_practice_attempt;
create unique index assignment_submissions_practice_token
  on public.assignment_submissions(assignment_id,student_id,submission_token)
  where submission_token is not null;

create function public.student_can_retake_assignment(p_assignment uuid)
returns boolean
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_due timestamptz;
  v_allow_late boolean;
  v_late_close timestamptz;
  v_limit integer;
  v_used integer;
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then return false; end if;
  select a.due_at,a.allow_late,a.late_close_at,a.post_deadline_attempts
    into v_due,v_allow_late,v_late_close,v_limit
  from public.assignments a
  where a.id=p_assignment and a.status='PUBLISHED' and a.deleted_at is null
    and public.student_content(a.course_id,a.topic_id,a.lesson_id)
    and public.student_assignment_unlocked(a.id);
  if not found or v_limit<1
     or clock_timestamp()<=(case when v_allow_late then v_late_close else v_due end) then
    return false;
  end if;
  select count(*) into v_used
  from public.assignment_submissions s
  where s.assignment_id=p_assignment and s.student_id=auth.uid()
    and s.is_practice_attempt;
  return v_used<v_limit;
end $$;
revoke all on function public.student_can_retake_assignment(uuid) from public,anon,authenticated;

create or replace function public.validate_assignment_submission_bounds()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_due timestamptz;
  v_allow boolean;
  v_close timestamptz;
  v_max numeric;
  v_attempt_count integer;
begin
  select due_at,allow_late,late_close_at,max_score
    into v_due,v_allow,v_close,v_max
  from public.assignments where id=new.assignment_id;
  if v_max is null then raise exception 'Assignment not found'; end if;
  if new.score is not null and (new.score>v_max or new.score<0) then
    raise exception 'Score is outside assignment bounds';
  end if;

  if auth.uid() is not null and public.current_app_role()='STUDENT' and tg_op='INSERT' then
    if new.student_id<>auth.uid() then raise exception 'Submission owner must be signed-in student'; end if;
    if new.is_practice_attempt then
      if coalesce(current_setting('educmind.practice_attempt_write',true),'')<>'on'
         or new.status<>'LATE'
         or not public.student_can_retake_assignment(new.assignment_id) then
        raise exception 'Post-deadline practice attempt is not allowed';
      end if;
      select count(*) into v_attempt_count
      from public.assignment_submissions s
      where s.assignment_id=new.assignment_id and s.student_id=auth.uid()
        and s.is_practice_attempt;
      if new.practice_attempt_number<>v_attempt_count+1 then
        raise exception 'Practice attempt number is invalid';
      end if;
    else
      if new.practice_attempt_number<>0 or new.submission_token is not null then
        raise exception 'Regular submissions cannot contain practice attempt metadata';
      end if;
      if clock_timestamp()<=v_due and new.status<>'SUBMITTED' then
        raise exception 'Submission status is not valid for current time';
      end if;
      if clock_timestamp()>v_due
         and (not v_allow or clock_timestamp()>v_close or new.status<>'LATE') then
        raise exception 'Late submission is not allowed';
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists assignment_submission_bounds on public.assignment_submissions;
create trigger assignment_submission_bounds
before insert or update of assignment_id,score,is_practice_attempt,practice_attempt_number,submission_token
on public.assignment_submissions
for each row execute function public.validate_assignment_submission_bounds();

create function public.guard_assignment_attempt_metadata()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if public.educmind_is_system() then return new; end if;
  if new.is_practice_attempt is distinct from old.is_practice_attempt
     or new.practice_attempt_number is distinct from old.practice_attempt_number
     or new.submission_token is distinct from old.submission_token then
    raise exception 'Submission attempt metadata is immutable';
  end if;
  return new;
end $$;
create trigger assignment_attempt_metadata_guard
before update of is_practice_attempt,practice_attempt_number,submission_token
on public.assignment_submissions
for each row execute function public.guard_assignment_attempt_metadata();
revoke all on function public.guard_assignment_attempt_metadata() from public,anon,authenticated;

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
    where s.assignment_id=v_assignment.id and s.student_id=auth.uid()
      and not s.is_practice_attempt;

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

create or replace function public.sync_assignment_objective_evidence(
  p_submission uuid,p_objective uuid
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_student uuid;
  v_assignment uuid;
  v_is_practice boolean;
  v_correct integer;
  v_evaluated integer;
begin
  select student_id,assignment_id,is_practice_attempt
    into v_student,v_assignment,v_is_practice
  from public.assignment_submissions where id=p_submission;
  if not found or v_is_practice then return; end if;

  select count(*) filter(where sa.is_correct is true),
         count(sa.is_correct)
    into v_correct,v_evaluated
  from public.assignment_questions aq
  join public.question_objectives qo on qo.question_id=aq.question_id
  left join public.assignment_submission_answers sa
    on sa.submission_id=p_submission and sa.question_id=aq.question_id
  where aq.assignment_id=v_assignment and qo.objective_id=p_objective;

  if v_evaluated>0 then
    perform public.record_evidence(
      v_student,p_objective,'ASSIGNMENT',v_assignment,v_correct::numeric/v_evaluated
    );
  else
    perform public.clear_evidence('ASSIGNMENT',v_assignment,v_student,p_objective);
  end if;
end $$;
revoke all on function public.sync_assignment_objective_evidence(uuid,uuid) from public,anon,authenticated;

create or replace function public.sync_assignment_evidence()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if tg_op='DELETE' and not old.is_practice_attempt then
    perform public.clear_evidence('ASSIGNMENT',old.assignment_id,old.student_id);
  end if;
  return null;
end $$;

create or replace function public.sync_graded_assignment_recommendations()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_objective record;
begin
  if new.is_practice_attempt or new.graded_at is null
     or new.graded_at is not distinct from old.graded_at then
    return new;
  end if;
  for v_objective in
    select distinct qo.objective_id
    from public.assignment_questions aq
    join public.question_objectives qo on qo.question_id=aq.question_id
    where aq.assignment_id=new.assignment_id
    order by qo.objective_id
  loop
    perform public.sync_assignment_objective_evidence(new.id,v_objective.objective_id);
  end loop;
  return new;
end $$;
revoke all on function public.sync_graded_assignment_recommendations() from public,anon,authenticated;

drop policy if exists assignment_submission_read on public.assignment_submissions;
create policy assignment_submission_read on public.assignment_submissions
for select to authenticated
using (
  student_id=auth.uid()
  or (not is_practice_attempt and public.can_manage_assignment(assignment_id))
);

drop policy if exists assignment_submission_update on public.assignment_submissions;
create policy assignment_submission_update on public.assignment_submissions
for update to authenticated
using (
  (student_id=auth.uid() and not is_practice_attempt and graded_at is null
    and public.student_can_submit(assignment_id))
  or (not is_practice_attempt and public.can_manage_assignment(assignment_id))
)
with check (
  (student_id=auth.uid() and not is_practice_attempt and graded_at is null
    and public.student_can_submit(assignment_id))
  or (not is_practice_attempt and public.can_manage_assignment(assignment_id))
);

drop policy if exists assignment_submission_delete on public.assignment_submissions;
create policy assignment_submission_delete on public.assignment_submissions
for delete to authenticated
using (not is_practice_attempt and public.can_manage_assignment(assignment_id));

drop policy if exists assignment_submission_answers_read on public.assignment_submission_answers;
create policy assignment_submission_answers_read on public.assignment_submission_answers
for select to authenticated
using (exists(
  select 1 from public.assignment_submissions s
  where s.id=submission_id
    and (s.student_id=auth.uid() or (not s.is_practice_attempt and public.can_manage_assignment(s.assignment_id)))
));

create or replace function public.delete_ungraded_submission(p_submission uuid)
returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v public.assignment_submissions%rowtype;
begin
  select s.* into v
  from public.assignment_submissions s
  where s.id=p_submission
  for update;
  if not found or v.is_practice_attempt then
    raise exception 'SUBMISSION_UNAVAILABLE' using errcode='P0002';
  end if;
  if v.student_id<>auth.uid() or public.current_app_role()<>'STUDENT' then
    raise exception 'SUBMISSION_NOT_OWNER' using errcode='42501';
  end if;
  if v.score is not null or v.graded_at is not null then
    raise exception 'SUBMISSION_ALREADY_GRADED' using errcode='23514';
  end if;
  if not public.student_can_submit(v.assignment_id) then
    raise exception 'SUBMISSION_WINDOW_CLOSED' using errcode='23514';
  end if;

  perform public.clear_evidence('ASSIGNMENT',v.assignment_id,v.student_id);
  delete from public.assignment_submissions where id=p_submission;
end $$;
revoke all on function public.delete_ungraded_submission(uuid) from public,anon,authenticated;
grant execute on function public.delete_ungraded_submission(uuid) to authenticated;

create or replace function public.grade_assignment_answer(
  p_submission uuid,p_question uuid,p_is_correct boolean,p_feedback text default ''
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_kind text;
  v_is_practice boolean;
begin
  if auth.uid() is null or public.current_app_role()<>'TEACHER' then
    raise exception 'Only teachers can evaluate assignment answers';
  end if;
  select q.kind,s.is_practice_attempt into v_kind,v_is_practice
  from public.assignment_submissions s
  join public.assignment_questions aq on aq.assignment_id=s.assignment_id
  join public.questions q on q.id=aq.question_id
  where s.id=p_submission and aq.question_id=p_question
    and public.can_manage_assignment(s.assignment_id);
  if v_kind is null or v_is_practice then raise exception 'Submission unavailable for teacher grading'; end if;
  if v_kind<>'SHORT_ANSWER' then
    raise exception 'Only short-answer questions can be evaluated manually';
  end if;
  if not exists(
    select 1 from public.assignment_submission_answers sa
    where sa.submission_id=p_submission and sa.question_id=p_question
  ) then
    raise exception 'No submitted answer exists for this question';
  end if;

  perform public.educmind_write_assignment_answer_result(
    p_submission,p_question,p_is_correct,coalesce(p_feedback,''),auth.uid()
  );
end $$;
revoke all on function public.grade_assignment_answer(uuid,uuid,boolean,text) from public,anon;
grant execute on function public.grade_assignment_answer(uuid,uuid,boolean,text) to authenticated;

create or replace function public.check_student_assignment_answer(
  p_assignment uuid,p_question uuid,p_answer jsonb
) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_kind text;
  v_correct_answer jsonb;
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT'
     or not (public.student_can_submit(p_assignment) or public.student_can_retake_assignment(p_assignment)) then
    raise exception 'Assignment unavailable';
  end if;

  select q.kind,q.correct_answer into v_kind,v_correct_answer
  from public.assignment_questions aq
  join public.questions q on q.id=aq.question_id
  where aq.assignment_id=p_assignment and aq.question_id=p_question;
  if not found then raise exception 'Question is not part of this assignment'; end if;
  if v_correct_answer is null or jsonb_typeof(v_correct_answer)='null' then return null; end if;

  if v_kind in ('SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE') then
    return public.assignment_answer_tokens(p_answer)=public.assignment_answer_tokens(v_correct_answer);
  elsif v_kind='FILL_IN_BLANK' then
    return public.educmind_fill_blank_answers_match(p_answer,v_correct_answer);
  elsif v_kind='MATCHING' then
    if p_answer is null or jsonb_typeof(p_answer)<>'array' or jsonb_typeof(v_correct_answer)<>'array'
       or jsonb_array_length(v_correct_answer)=0
       or jsonb_array_length(p_answer)<>jsonb_array_length(v_correct_answer) then
      return false;
    end if;
    return not exists(
      select 1
      from jsonb_array_elements(v_correct_answer) with ordinality as correct(value,ordinality)
      left join jsonb_array_elements(p_answer) with ordinality as answer(value,ordinality)
        on answer.ordinality=correct.ordinality
      where jsonb_typeof(correct.value)<>'number'
         or jsonb_typeof(answer.value)<>'number'
         or answer.value is distinct from correct.value
    );
  end if;
  return null;
end $$;
revoke all on function public.check_student_assignment_answer(uuid,uuid,jsonb) from public,anon;
grant execute on function public.check_student_assignment_answer(uuid,uuid,jsonb) to authenticated;

create function public.submit_assignment_attempt(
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
        raise exception 'SUBMISSION_ALREADY_GRADED';
      end if;
      update public.assignment_submissions
      set status=case when clock_timestamp()<=v_assignment.due_at then 'SUBMITTED' else 'LATE' end
      where id=v_submission.id
      returning * into v_submission;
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
  select s.* into v_submission from public.assignment_submissions s where s.id=v_submission.id;
  return next v_submission;
end $$;
revoke all on function public.submit_assignment_attempt(uuid,uuid,jsonb) from public,anon;
grant execute on function public.submit_assignment_attempt(uuid,uuid,jsonb) to authenticated;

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
      and (
        public.student_assignment_unlocked(a.id)
        or public.student_can_retake_assignment(a.id)
        or exists(
          select 1 from public.assignment_submissions s
          where s.assignment_id=a.id and s.student_id=auth.uid()
            and s.is_practice_attempt
        )
      )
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

drop trigger if exists educmind_submission_notify on public.assignment_submissions;
create trigger educmind_submission_notify
after insert or update on public.assignment_submissions
for each row
when (not new.is_practice_attempt)
execute function public.on_submission_notify();

commit;
