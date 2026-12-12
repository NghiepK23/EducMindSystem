begin;

alter table public.assignment_submissions
  alter column assignment_id drop not null;
alter table public.assignment_submissions
  drop constraint if exists assignment_submissions_assignment_id_fkey;
alter table public.assignment_submissions
  add constraint assignment_submissions_assignment_id_fkey
  foreign key (assignment_id) references public.assignments(id) on delete set null;

alter table public.assignment_questions
  drop constraint if exists assignment_questions_question_id_fkey;
alter table public.assignment_questions
  add constraint assignment_questions_question_id_fkey
  foreign key (question_id) references public.questions(id) on delete cascade;

alter table public.assignment_submission_answers
  add column id uuid default gen_random_uuid();
alter table public.assignment_submission_answers
  alter column id set not null;
alter table public.assignment_submission_answers
  drop constraint if exists assignment_submission_answers_pkey;
alter table public.assignment_submission_answers
  add constraint assignment_submission_answers_pkey primary key (id);
alter table public.assignment_submission_answers
  add constraint assignment_submission_answers_submission_id_question_id_key unique (submission_id, question_id);
alter table public.assignment_submission_answers
  alter column question_id drop not null;
alter table public.assignment_submission_answers
  drop constraint if exists assignment_submission_answers_question_id_fkey;
alter table public.assignment_submission_answers
  add constraint assignment_submission_answers_question_id_fkey
  foreign key (question_id) references public.questions(id) on delete set null;

alter table public.rubric_scores
  add column id uuid default gen_random_uuid();
alter table public.rubric_scores
  alter column id set not null;
alter table public.rubric_scores
  drop constraint if exists rubric_scores_pkey;
alter table public.rubric_scores
  add constraint rubric_scores_pkey primary key (id);
alter table public.rubric_scores
  add constraint rubric_scores_submission_id_criterion_id_key unique (submission_id, criterion_id);
alter table public.rubric_scores
  alter column criterion_id drop not null;
alter table public.rubric_scores
  drop constraint if exists rubric_scores_criterion_id_fkey;
alter table public.rubric_scores
  add constraint rubric_scores_criterion_id_fkey
  foreign key (criterion_id) references public.rubric_criteria(id) on delete set null;

alter table public.lessons
  drop constraint if exists lessons_topic_id_course_id_fkey;
alter table public.lessons
  add constraint lessons_topic_id_course_id_fkey
  foreign key (topic_id, course_id) references public.course_topics(id, course_id) on delete cascade;

alter table public.resources
  drop constraint if exists resources_lesson_id_fkey;
alter table public.resources
  add constraint resources_lesson_id_fkey
  foreign key (lesson_id) references public.lessons(id) on delete cascade;

alter table public.assignments
  drop constraint if exists assignments_topic_id_course_id_fkey;
alter table public.assignments
  add constraint assignments_topic_id_course_id_fkey
  foreign key (topic_id, course_id) references public.course_topics(id, course_id) on delete set null (topic_id);
alter table public.assignments
  drop constraint if exists assignments_lesson_id_course_id_fkey;
alter table public.assignments
  add constraint assignments_lesson_id_course_id_fkey
  foreign key (lesson_id, course_id) references public.lessons(id, course_id) on delete set null (lesson_id);

alter table public.learning_evidence
  drop constraint if exists learning_evidence_objective_id_fkey;
alter table public.learning_evidence
  add constraint learning_evidence_objective_id_fkey
  foreign key (objective_id) references public.learning_objectives(id) on delete cascade;
alter table public.mastery
  drop constraint if exists mastery_objective_id_fkey;
alter table public.mastery
  add constraint mastery_objective_id_fkey
  foreign key (objective_id) references public.learning_objectives(id) on delete cascade;
alter table public.knowledge_gaps
  drop constraint if exists knowledge_gaps_objective_id_fkey;
alter table public.knowledge_gaps
  add constraint knowledge_gaps_objective_id_fkey
  foreign key (objective_id) references public.learning_objectives(id) on delete cascade;
alter table public.recommendations
  drop constraint if exists recommendations_objective_id_fkey;
alter table public.recommendations
  add constraint recommendations_objective_id_fkey
  foreign key (objective_id) references public.learning_objectives(id) on delete cascade;
alter table public.analytics_errors
  drop constraint if exists analytics_errors_objective_id_fkey;
alter table public.analytics_errors
  add constraint analytics_errors_objective_id_fkey
  foreign key (objective_id) references public.learning_objectives(id) on delete cascade;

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
  if tg_op='DELETE' and (
    not exists(select 1 from public.assignments a where a.id=v_assignment)
    or not exists(select 1 from public.questions q where q.id=old.question_id)
  ) then
    return old;
  end if;
  if exists(select 1 from public.assignment_submissions s where s.assignment_id=v_assignment) then
    raise exception 'Assignment questions are locked after the first submission';
  end if;
  if tg_op='DELETE' then return old; end if;
  select a.course_id into v_course from public.assignments a where a.id=v_assignment;
  if v_course is null or not exists(
    select 1 from public.questions q
    where q.id=new.question_id and q.course_id=v_course and q.deleted_at is null
  ) then
    raise exception 'Question is not in the assignment course';
  end if;
  return new;
end $$;

create or replace function public.guard_assignment_submission_answer() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_assignment uuid;
  v_weight numeric;
begin
  if public.educmind_is_system() then return new; end if;
  if tg_op='UPDATE' and old.question_id is not null and new.question_id is null
     and not exists(select 1 from public.questions q where q.id=old.question_id) then
    return new;
  end if;
  select s.assignment_id,aq.weight into v_assignment,v_weight
  from public.assignment_submissions s
  join public.assignment_questions aq on aq.assignment_id=s.assignment_id and aq.question_id=new.question_id
  where s.id=new.submission_id;
  if v_assignment is null then raise exception 'Question is not part of this assignment'; end if;
  if new.score is not null and (new.score<0 or new.score>v_weight) then
    raise exception 'Score must be between 0 and the question weight';
  end if;
  if auth.uid() is not null and public.current_app_role()='STUDENT' then
    if tg_op='INSERT' then
      if new.score is not null or new.feedback<>'' or new.graded_by is not null or new.graded_at is not null then
        raise exception 'Students cannot submit grading fields';
      end if;
    elsif new.score is distinct from old.score or new.feedback is distinct from old.feedback
       or new.graded_by is distinct from old.graded_by or new.graded_at is distinct from old.graded_at then
      raise exception 'Students cannot change grades';
    elsif new.answer_content is distinct from old.answer_content then
      new.score:=null;
      new.feedback:='';
      new.graded_by:=null;
      new.graded_at:=null;
    end if;
  end if;
  return new;
end $$;

create or replace function public.rebalance_assignment_questions_after_change() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_assignment uuid;
  v_max_score numeric;
begin
  v_assignment := case when tg_op='DELETE' then old.assignment_id else new.assignment_id end;
  if exists(select 1 from public.assignment_submissions s where s.assignment_id=v_assignment) then
    return null;
  end if;
  select max_score into v_max_score from public.assignments where id=v_assignment;
  if v_max_score is not null then
    perform public.rebalance_assignment_question_weights(v_assignment,v_max_score);
  end if;
  return null;
end $$;

create or replace function public.validate_assignment_submission_bounds()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_due timestamptz;
  v_allow boolean;
  v_close timestamptz;
  v_max numeric;
begin
  if tg_op='UPDATE' and old.assignment_id is not null and new.assignment_id is null
     and not exists(select 1 from public.assignments a where a.id=old.assignment_id) then
    return new;
  end if;
  select due_at,allow_late,late_close_at,max_score
    into v_due,v_allow,v_close,v_max
  from public.assignments
  where id=new.assignment_id;
  if v_max is null then raise exception 'Assignment not found'; end if;
  if new.score is not null and new.score>v_max then raise exception 'Score exceeds assignment maximum'; end if;
  if new.score is not null and new.score<0 then raise exception 'Score cannot be negative'; end if;
  if auth.uid() is not null and public.current_app_role()='STUDENT' and tg_op='INSERT' then
    if new.student_id<>auth.uid() then raise exception 'Submission owner must be signed-in student'; end if;
    if now()<=v_due and new.status<>'SUBMITTED' then raise exception 'Submission status is not valid for current time'; end if;
    if now()>v_due and (not v_allow or now()>v_close or new.status<>'LATE') then raise exception 'Late submission is not allowed'; end if;
  end if;
  return new;
end $$;

create or replace function public.validate_rubric_score_bound()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_max numeric;
begin
  if tg_op='UPDATE' and old.criterion_id is not null and new.criterion_id is null
     and not exists(select 1 from public.rubric_criteria c where c.id=old.criterion_id) then
    return new;
  end if;
  select max_score into v_max from public.rubric_criteria where id=new.criterion_id;
  if v_max is null or new.score>v_max then raise exception 'Rubric score exceeds criterion maximum'; end if;
  return new;
end $$;

create or replace function public.delete_ungraded_submission(p_submission uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v public.assignment_submissions%rowtype;
begin
  select s.* into v
  from public.assignment_submissions s
  where s.id=p_submission
  for update;
  if not found then raise exception 'SUBMISSION_UNAVAILABLE' using errcode='P0002'; end if;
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

drop policy if exists assignment_deleted_read on public.assignments;
drop function if exists public.soft_delete_topic(uuid);
drop function if exists public.restore_topic(uuid);
drop function if exists public.restore_class(uuid);
drop function if exists public.trash_item_dependencies(text,uuid);
drop function if exists public.purge_trashed_item(text,uuid);

drop policy if exists notification_delete on public.notifications;
create policy notification_delete on public.notifications
  for delete to authenticated
  using (user_id = auth.uid());
grant delete on public.notifications to authenticated;

delete from public.assignment_submissions where deleted_at is not null;
delete from public.resources where deleted_at is not null;
delete from public.assignments where deleted_at is not null;
delete from public.questions where deleted_at is not null;
delete from public.lessons where deleted_at is not null;
delete from public.course_topics where deleted_at is not null;
delete from public.courses where deleted_at is not null;
delete from public.classes where deleted_at is not null;
delete from public.notifications where deleted_at is not null;

create or replace function public.prevent_soft_delete()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.deleted_at is not null then
    raise exception 'Soft deletion is disabled; delete the row instead' using errcode='23514';
  end if;
  return new;
end $$;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'classes', 'courses', 'course_topics', 'lessons', 'resources',
    'assignments', 'questions', 'assignment_submissions', 'notifications'
  ] loop
    execute format('drop trigger if exists prevent_soft_delete on public.%I', v_table);
    execute format(
      'create trigger prevent_soft_delete before insert or update on public.%I for each row execute function public.prevent_soft_delete()',
      v_table
    );
  end loop;
end $$;

commit;
