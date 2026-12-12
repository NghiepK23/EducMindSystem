begin;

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
  if v_kind not in (
    'SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE',
    'FILL_IN_BLANK','MATCHING','SHORT_ANSWER'
  ) then
    raise exception 'Unsupported question type';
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

commit;
