begin;

create or replace function public.submit_practice_answer(
  p_session uuid,p_question uuid,p_answer jsonb
) returns table(is_correct boolean,correct_answer jsonb,explain text,completed boolean,score numeric,success_threshold numeric)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_session public.practice_sessions%rowtype;
  v_question public.questions%rowtype;
  v_is_correct boolean:=false;
  v_completed boolean:=false;
  v_score numeric:=0;
  v_threshold numeric;
  v_i integer;
  v_n integer;
  v_answer_text text;
  v_key_text text;
begin
  if auth.uid() is null or public.current_app_role()<> 'STUDENT' then
    raise exception 'Chỉ học sinh mới được trả lời luyện tập';
  end if;
  select s.* into v_session from public.practice_sessions s
  where s.id=p_session and s.student_id=auth.uid();
  if not found or v_session.status='COMPLETED' then
    raise exception 'Phiên luyện tập không khả dụng';
  end if;
  select q.* into v_question
  from public.practice_session_questions pq
  join public.questions q on q.id=pq.question_id
  where pq.session_id=p_session and pq.question_id=p_question;
  if not found or not exists(
    select 1 from public.practice_session_questions pq
    where pq.session_id=p_session and pq.question_id=p_question
  ) then
    raise exception 'Câu hỏi không thuộc phiên luyện tập';
  end if;

  if v_question.kind='SINGLE_CHOICE' or v_question.kind='TRUE_FALSE' then
    v_is_correct:=nullif(p_answer->>0,'') is not null
      and (p_answer->>0)::integer = case
        when v_question.kind='TRUE_FALSE'
          then case when lower(v_question.correct_answer::text)='true' then 0 else 1 end
        else v_question.correct_answer::text::integer
      end;
  elsif v_question.kind='MULTIPLE_CHOICE' then
    select count(*)=jsonb_array_length(v_question.correct_answer)
      and not exists(
        select 1 from jsonb_array_elements(p_answer) a
        where (a->>0)::integer not in (
          select (c->>0)::integer from jsonb_array_elements(v_question.correct_answer) c
        )
      )
      and jsonb_array_length(p_answer)=(
        select count(distinct (c->>0)::integer)
        from jsonb_array_elements(v_question.correct_answer) c
      )
    into v_is_correct;
  elsif v_question.kind='FILL_IN_BLANK' then
    v_is_correct:=jsonb_array_length(p_answer)=jsonb_array_length(v_question.correct_answer);
    v_i:=0;
    while v_is_correct and v_i<jsonb_array_length(v_question.correct_answer) loop
      v_answer_text:=lower(btrim(p_answer->>v_i));
      v_key_text:=lower(btrim(v_question.correct_answer->>v_i));
      v_is_correct:=v_answer_text=v_key_text;
      v_i:=v_i+1;
    end loop;
  elsif v_question.kind='MATCHING' then
    v_is_correct:=jsonb_array_length(p_answer)=jsonb_array_length(v_question.correct_answer);
    v_i:=0;
    while v_is_correct and v_i<jsonb_array_length(v_question.correct_answer) loop
      v_is_correct:=nullif(p_answer->>v_i,'') is not null
        and (p_answer->>v_i)::integer=(v_question.correct_answer->>v_i)::integer;
      v_i:=v_i+1;
    end loop;
  end if;

  update public.practice_session_questions pq
  set answer_content=p_answer,is_correct=v_is_correct,answered_at=clock_timestamp()
  where pq.session_id=p_session and pq.question_id=p_question;

  select count(*) filter(where pq.is_correct) into v_n
  from public.practice_session_questions pq
  where pq.session_id=p_session;

  update public.practice_sessions s
  set correct_count=v_n,
      status=case when not exists(
        select 1 from public.practice_session_questions pq
        where pq.session_id=p_session and pq.answered_at is null
      ) then 'COMPLETED' else 'IN_PROGRESS' end
  where s.id=p_session;

  select s.status='COMPLETED',s.success_threshold
  into v_completed,v_threshold
  from public.practice_sessions s
  where s.id=p_session;

  if v_completed then
    select count(*) filter(where pq.is_correct)::numeric/nullif(count(*),0)
    into v_score
    from public.practice_session_questions pq
    where pq.session_id=p_session;

    update public.practice_sessions s
    set score=v_score,completed_at=clock_timestamp()
    where s.id=p_session;

    perform public.record_evidence(auth.uid(),v_session.objective_id,'PRACTICE',p_session,v_score,true);

    update public.recommendations r
    set status='COMPLETED',responded_at=coalesce(r.responded_at,clock_timestamp())
    where r.student_id=auth.uid()
      and r.objective_id=v_session.objective_id
      and r.kind=v_session.kind
      and r.status in ('ACTIVE','ACCEPTED');
  end if;

  return query
  select v_is_correct,v_question.correct_answer,v_question.explain,
         (select ps.status='COMPLETED' from public.practice_sessions ps where ps.id=p_session),
         (select ps.score from public.practice_sessions ps where ps.id=p_session),
         v_session.success_threshold;
end $$;

commit;
