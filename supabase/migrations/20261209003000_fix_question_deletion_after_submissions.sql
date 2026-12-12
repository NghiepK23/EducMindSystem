create or replace function public.guard_assignment_submission_answer() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_assignment uuid;
begin
  if public.educmind_is_system() then return new; end if;

  -- Let the question FK preserve historical answers by nulling their deleted question reference.
  if tg_op='UPDATE' and old.question_id is not null and new.question_id is null
     and pg_trigger_depth()>1 then
    return new;
  end if;

  select s.assignment_id into v_assignment
  from public.assignment_submissions s where s.id=new.submission_id;
  if v_assignment is null or not exists(
    select 1 from public.assignment_questions aq
    where aq.assignment_id=v_assignment and aq.question_id=new.question_id
  ) then
    raise exception 'Question is not part of this assignment';
  end if;

  if tg_op='INSERT' then
    if new.score is not null or new.is_correct is not null or new.graded_by is not null
       or new.graded_at is not null or new.feedback<>'' then
      raise exception 'Answer evaluation can only be changed through the grading service';
    end if;
  elsif tg_op='UPDATE' then
    if new.score is distinct from old.score
       or new.is_correct is distinct from old.is_correct
       or new.graded_by is distinct from old.graded_by
       or new.graded_at is distinct from old.graded_at then
      raise exception 'Answer evaluation can only be changed through the grading service';
    end if;
  end if;

  if auth.uid() is not null and public.current_app_role()='STUDENT'
     and tg_op='UPDATE' and new.answer_content is distinct from old.answer_content then
    new.is_correct:=null;
    new.score:=null;
    new.feedback:='';
    new.graded_by:=null;
    new.graded_at:=null;
  end if;
  return new;
end $$;
