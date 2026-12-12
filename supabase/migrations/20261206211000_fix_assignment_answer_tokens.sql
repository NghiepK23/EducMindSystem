begin;

create or replace function public.check_student_assignment_answer(
  p_assignment uuid,p_question uuid,p_answer jsonb
) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_kind text;
  v_correct_answer jsonb;
  v_answer_text text[];
  v_correct_text text[];
  v_answer_items integer;
  v_correct_items integer;
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT'
     or not public.student_can_submit(p_assignment) then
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
    if p_answer is null or jsonb_typeof(p_answer)<>'array' or jsonb_typeof(v_correct_answer)<>'array'
       or jsonb_array_length(p_answer)<>jsonb_array_length(v_correct_answer) then
      return false;
    end if;
    select array_agg(lower(btrim(x.value #>> '{}')) order by x.ordinality),
           count(*) filter(where jsonb_typeof(x.value)='string')::integer
      into v_answer_text,v_answer_items
    from jsonb_array_elements(p_answer) with ordinality as x(value,ordinality);
    select array_agg(lower(btrim(x.value #>> '{}')) order by x.ordinality),
           count(*) filter(where jsonb_typeof(x.value)='string')::integer
      into v_correct_text,v_correct_items
    from jsonb_array_elements(v_correct_answer) with ordinality as x(value,ordinality);
    return v_answer_items=jsonb_array_length(p_answer)
       and v_correct_items=jsonb_array_length(v_correct_answer)
       and v_answer_text=v_correct_text;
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

commit;
