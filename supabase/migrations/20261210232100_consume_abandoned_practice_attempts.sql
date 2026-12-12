begin;

alter table public.assignment_submissions
  add column is_abandoned boolean not null default false;
alter table public.assignment_submissions
  add constraint assignment_submissions_abandoned_practice_check
  check (
    not is_abandoned
    or (
      is_practice_attempt and score is null and graded_at is null
      and correct_count=0 and evaluated_count=0
    )
  );

create or replace function public.guard_assignment_attempt_metadata()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if public.educmind_is_system() then return new; end if;
  if new.is_practice_attempt is distinct from old.is_practice_attempt
     or new.practice_attempt_number is distinct from old.practice_attempt_number
     or new.submission_token is distinct from old.submission_token
     or new.is_abandoned is distinct from old.is_abandoned then
    raise exception 'Submission attempt metadata is immutable';
  end if;
  return new;
end $$;
drop trigger if exists assignment_attempt_metadata_guard on public.assignment_submissions;
create trigger assignment_attempt_metadata_guard
before update of is_practice_attempt,practice_attempt_number,submission_token,is_abandoned
on public.assignment_submissions
for each row execute function public.guard_assignment_attempt_metadata();
revoke all on function public.guard_assignment_attempt_metadata() from public,anon,authenticated;

create function public.prevent_abandoned_practice_answer_write()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if exists(
    select 1 from public.assignment_submissions s
    where s.id=new.submission_id and s.is_abandoned
  ) then
    raise exception 'Answers cannot be added to an abandoned practice attempt';
  end if;
  return new;
end $$;
create trigger abandoned_practice_answer_guard
before insert or update on public.assignment_submission_answers
for each row execute function public.prevent_abandoned_practice_answer_write();
revoke all on function public.prevent_abandoned_practice_answer_write() from public,anon,authenticated;

create function public.abandon_assignment_attempt(
  p_assignment uuid,p_attempt_token uuid
) returns setof public.assignment_submissions
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_assignment public.assignments%rowtype;
  v_submission public.assignment_submissions%rowtype;
  v_attempt_number integer;
  v_previous_write text:=coalesce(current_setting('educmind.practice_attempt_write',true),'');
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then
    raise exception 'Only students can abandon an assignment attempt';
  end if;
  if p_attempt_token is null then
    raise exception 'Assignment attempt token is required';
  end if;

  select a.* into v_assignment
  from public.assignments a
  where a.id=p_assignment and a.status='PUBLISHED' and a.deleted_at is null
  for update;
  if not found then
    raise exception 'Assignment unavailable';
  end if;
  if not public.student_content(v_assignment.course_id,v_assignment.topic_id,v_assignment.lesson_id)
     or not public.student_assignment_unlocked(p_assignment) then
    raise exception 'Assignment unavailable';
  end if;

  select s.* into v_submission
  from public.assignment_submissions s
  where s.assignment_id=p_assignment and s.student_id=auth.uid()
    and s.is_practice_attempt and s.submission_token=p_attempt_token;
  if found then
    if not v_submission.is_abandoned then
      raise exception 'Practice attempt has already been submitted';
    end if;
    return next v_submission;
    return;
  end if;
  if not public.student_can_retake_assignment(p_assignment) then
    raise exception 'Maximum post-deadline practice attempts reached';
  end if;

  select count(*)+1 into v_attempt_number
  from public.assignment_submissions s
  where s.assignment_id=p_assignment and s.student_id=auth.uid()
    and s.is_practice_attempt;

  perform set_config('educmind.practice_attempt_write','on',true);
  insert into public.assignment_submissions(
    assignment_id,student_id,status,is_practice_attempt,practice_attempt_number,submission_token,is_abandoned
  ) values (
    p_assignment,auth.uid(),'LATE',true,v_attempt_number,p_attempt_token,true
  ) returning * into v_submission;
  perform set_config('educmind.practice_attempt_write',v_previous_write,true);

  return next v_submission;
end $$;
revoke all on function public.abandon_assignment_attempt(uuid,uuid) from public,anon;
grant execute on function public.abandon_assignment_attempt(uuid,uuid) to authenticated;

create or replace function public.on_submission_notify() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  a record;
  v_group text := 'assignment:'||new.assignment_id;
  v_payload jsonb;
  v_total integer;
  v_incorrect integer;
  v_pending integer;
  v_result_changed boolean;
  v_feedback_changed boolean;
  v_content text;
begin
  if tg_op='INSERT' and new.is_practice_attempt then return null; end if;

  select x.title,x.course_id,c.class_id,k.owner_teacher_id,k.name as class_name into a
  from public.assignments x
  join public.courses c on c.id=x.course_id
  join public.classes k on k.id=c.class_id
  where x.id=new.assignment_id;
  if not found then return null; end if;

  select count(*) into v_total
  from public.assignment_questions
  where assignment_id=new.assignment_id;
  v_payload := jsonb_build_object(
    'page','assignments',
    'class_id',a.class_id,
    'course_id',a.course_id,
    'assignment_id',new.assignment_id
  );

  if tg_op='INSERT' then
    perform public.notify_grouped(
      a.owner_teacher_id,'NEW_SUBMISSION',v_group,
      'Bài nộp mới: '||a.title,'bài nộp mới: '||a.title,
      'Lớp '||a.class_name,v_payload
    );
    return null;
  end if;

  if new.status is distinct from old.status
     or new.submitted_at is distinct from old.submitted_at then
    perform public.notify_grouped(
      a.owner_teacher_id,'SUBMISSION_RESUBMITTED',v_group,
      'Bài nộp được cập nhật: '||a.title,'bài nộp được cập nhật: '||a.title,
      'Lớp '||a.class_name,v_payload
    );
  end if;

  v_result_changed := new.correct_count is distinct from old.correct_count
    or new.evaluated_count is distinct from old.evaluated_count;
  v_feedback_changed := new.feedback is distinct from old.feedback;

  if v_feedback_changed or (new.graded_at is not null and (old.graded_at is null or v_result_changed)) then
    v_incorrect := greatest(coalesce(new.evaluated_count,0)-coalesce(new.correct_count,0),0);
    v_pending := greatest(v_total-coalesce(new.evaluated_count,0),0);
    v_content := 'Câu đúng: '||coalesce(new.correct_count,0)||' · Câu sai: '||v_incorrect;
    if v_pending>0 then
      v_content := v_content||' · Chờ đánh giá: '||v_pending;
    end if;
    if v_feedback_changed then
      if nullif(btrim(coalesce(new.feedback,'')),'') is not null then
        v_content := v_content||E'\nNhận xét: '||btrim(new.feedback);
      else
        v_content := v_content||E'\nNhận xét của giáo viên đã được cập nhật.';
      end if;
    end if;

    perform public.notify_grouped(
      new.student_id,'ASSIGNMENT_GRADED','submission:'||new.id,
      case when v_feedback_changed and not v_result_changed
        then 'Nhận xét bài tập: '||a.title
        else 'Kết quả bài tập: '||a.title
      end,
      null,v_content,
      v_payload||jsonb_build_object('submission_id',new.id)
    );
  end if;

  return null;
end $$;

commit;
