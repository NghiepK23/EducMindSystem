begin;

create or replace function public.educmind_fill_blank_value_matches(p_answer text,p_correct text)
returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare
  v_answer text:=regexp_replace(lower(btrim(coalesce(p_answer,''))),'[[:space:]]+',' ','g');
  v_correct text:=regexp_replace(lower(btrim(coalesce(p_correct,''))),'[[:space:]]+',' ','g');
  v_answer_compact text;
  v_correct_compact text;
  v_answer_parts text[];
  v_correct_parts text[];
  v_answer_unit text;
  v_correct_unit text;
  v_answer_power integer;
  v_correct_power integer;
  v_answer_value numeric;
  v_correct_value numeric;
  v_answer_bytes numeric;
  v_correct_bytes numeric;
  v_i integer;
begin
  if v_answer='' or v_correct='' then return false; end if;
  if v_answer=v_correct then return true; end if;

  v_answer_compact:=regexp_replace(v_answer,'[[:space:]]+','','g');
  v_correct_compact:=regexp_replace(v_correct,'[[:space:]]+','','g');
  v_answer_parts:=regexp_match(v_answer_compact,'^([+-]?[0-9]+([.,][0-9]+)?)([[:alpha:]]*)$');
  v_correct_parts:=regexp_match(v_correct_compact,'^([+-]?[0-9]+([.,][0-9]+)?)([[:alpha:]]*)$');
  if v_answer_parts is null or v_correct_parts is null then return false; end if;

  v_answer_value:=replace(v_answer_parts[1],',','.')::numeric;
  v_correct_value:=replace(v_correct_parts[1],',','.')::numeric;
  v_answer_unit:=v_answer_parts[3];
  v_correct_unit:=v_correct_parts[3];
  v_answer_power:=case v_answer_unit
    when '' then null
    when 'b' then 0 when 'byte' then 0 when 'bytes' then 0
    when 'kb' then 1 when 'kib' then 1 when 'kbyte' then 1 when 'kbytes' then 1
    when 'kilobyte' then 1 when 'kilobytes' then 1
    when 'mb' then 2 when 'mib' then 2 when 'mbyte' then 2 when 'mbytes' then 2
    when 'megabyte' then 2 when 'megabytes' then 2
    when 'gb' then 3 when 'gib' then 3 when 'gbyte' then 3 when 'gbytes' then 3
    when 'gigabyte' then 3 when 'gigabytes' then 3
    when 'tb' then 4 when 'tib' then 4 when 'tbyte' then 4 when 'tbytes' then 4
    when 'terabyte' then 4 when 'terabytes' then 4
    else null
  end;
  v_correct_power:=case v_correct_unit
    when '' then null
    when 'b' then 0 when 'byte' then 0 when 'bytes' then 0
    when 'kb' then 1 when 'kib' then 1 when 'kbyte' then 1 when 'kbytes' then 1
    when 'kilobyte' then 1 when 'kilobytes' then 1
    when 'mb' then 2 when 'mib' then 2 when 'mbyte' then 2 when 'mbytes' then 2
    when 'megabyte' then 2 when 'megabytes' then 2
    when 'gb' then 3 when 'gib' then 3 when 'gbyte' then 3 when 'gbytes' then 3
    when 'gigabyte' then 3 when 'gigabytes' then 3
    when 'tb' then 4 when 'tib' then 4 when 'tbyte' then 4 when 'tbytes' then 4
    when 'terabyte' then 4 when 'terabytes' then 4
    else null
  end;
  if (v_answer_unit<>'' and v_answer_power is null)
     or (v_correct_unit<>'' and v_correct_power is null) then
    return false;
  end if;

  if v_answer_unit='' or v_correct_unit='' then
    return v_answer_value=v_correct_value;
  end if;

  v_answer_bytes:=v_answer_value;
  v_i:=0;
  while v_i<v_answer_power loop
    v_answer_bytes:=v_answer_bytes*1024;
    v_i:=v_i+1;
  end loop;
  v_correct_bytes:=v_correct_value;
  v_i:=0;
  while v_i<v_correct_power loop
    v_correct_bytes:=v_correct_bytes*1024;
    v_i:=v_i+1;
  end loop;
  return v_answer_bytes=v_correct_bytes;
end $$;

create or replace function public.educmind_fill_blank_answers_match(p_answer jsonb,p_correct jsonb)
returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare
  v_i integer:=0;
begin
  if p_answer is null or p_correct is null
     or jsonb_typeof(p_answer)<>'array' or jsonb_typeof(p_correct)<>'array'
     or jsonb_array_length(p_answer)<>jsonb_array_length(p_correct) then
    return false;
  end if;
  while v_i<jsonb_array_length(p_correct) loop
    if jsonb_typeof(p_answer->v_i)<>'string' or jsonb_typeof(p_correct->v_i)<>'string'
       or not public.educmind_fill_blank_value_matches(p_answer->>v_i,p_correct->>v_i) then
      return false;
    end if;
    v_i:=v_i+1;
  end loop;
  return true;
end $$;

create or replace function public.check_student_assignment_answer(
  p_assignment uuid,p_question uuid,p_answer jsonb
) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_kind text;
  v_correct_answer jsonb;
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

create or replace function public.autograde_assignment_submission(p_submission uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  q record;
  v_correct boolean;
begin
  if not exists(
    select 1 from public.assignment_submissions s
    where s.id=p_submission and s.question_grading_enabled
  ) then return; end if;

  for q in
    select aq.question_id,qu.kind,qu.correct_answer,sa.answer_content,sa.is_correct
    from public.assignment_submissions s
    join public.assignment_questions aq on aq.assignment_id=s.assignment_id
    join public.questions qu on qu.id=aq.question_id
    left join public.assignment_submission_answers sa
      on sa.submission_id=s.id and sa.question_id=aq.question_id
    where s.id=p_submission
      and qu.kind in ('SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','FILL_IN_BLANK','MATCHING')
      and qu.correct_answer is not null and jsonb_typeof(qu.correct_answer)<>'null'
    order by aq.display_order,aq.question_id
  loop
    v_correct:=false;
    if q.answer_content is not null and jsonb_typeof(q.answer_content)<>'null' then
      if q.kind in ('SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE') then
        v_correct:=public.assignment_answer_tokens(q.answer_content)=public.assignment_answer_tokens(q.correct_answer);
      elsif q.kind='FILL_IN_BLANK' then
        v_correct:=public.educmind_fill_blank_answers_match(q.answer_content,q.correct_answer);
      elsif q.kind='MATCHING'
        and jsonb_typeof(q.answer_content)='array'
        and jsonb_typeof(q.correct_answer)='array'
        and jsonb_array_length(q.correct_answer)>0
        and jsonb_array_length(q.answer_content)=jsonb_array_length(q.correct_answer) then
        v_correct:=not exists(
          select 1
          from jsonb_array_elements(q.correct_answer) with ordinality as expected(value,ordinality)
          left join jsonb_array_elements(q.answer_content) with ordinality as actual(value,ordinality)
            on actual.ordinality=expected.ordinality
          where jsonb_typeof(expected.value)<>'number'
             or jsonb_typeof(actual.value)<>'number'
             or actual.value is distinct from expected.value
        );
      end if;
    end if;

    if q.is_correct is distinct from v_correct then
      perform public.educmind_write_assignment_answer_result(
        p_submission,q.question_id,v_correct,'',null
      );
    end if;
  end loop;
  perform public.refresh_assignment_submission_grade(p_submission);
end $$;

do $$
declare
  v_submission uuid;
begin
  for v_submission in
    select distinct sa.submission_id
    from public.assignment_submission_answers sa
    join public.assignment_submissions s on s.id=sa.submission_id
    join public.assignment_questions aq on aq.assignment_id=s.assignment_id and aq.question_id=sa.question_id
    join public.questions q on q.id=aq.question_id
    where q.source_type='IMPORTED' and q.kind='FILL_IN_BLANK'
  loop
    perform public.autograde_assignment_submission(v_submission);
  end loop;
end $$;

revoke all on function public.educmind_fill_blank_value_matches(text,text),
  public.educmind_fill_blank_answers_match(jsonb,jsonb)
from public,anon,authenticated;
revoke all on function public.check_student_assignment_answer(uuid,uuid,jsonb) from public,anon;
grant execute on function public.check_student_assignment_answer(uuid,uuid,jsonb) to authenticated;

commit;
