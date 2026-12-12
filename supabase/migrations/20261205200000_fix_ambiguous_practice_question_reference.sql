begin;

create or replace function public.start_practice_session(p_recommendation uuid)
returns table(session_id uuid,question_id uuid,content text,kind text,options jsonb,difficulty text,display_order integer)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_rec public.recommendations%rowtype;
  v_score numeric;
  v_count integer;
  v_threshold numeric;
  v_session uuid;
  v_difficulty text[];
  v_kinds text[];
  v_question_row record;
  v_order integer:=0;
begin
  if auth.uid() is null or public.current_app_role()<> 'STUDENT' then
    raise exception 'Chỉ học sinh mới được bắt đầu luyện tập';
  end if;
  select r.* into v_rec from public.recommendations r
  where r.id=p_recommendation and r.student_id=auth.uid()
    and r.status in ('ACTIVE','ACCEPTED');
  if not found or v_rec.objective_id is null then
    raise exception 'Gợi ý không còn khả dụng';
  end if;

  select coalesce(m.mastery_score,0) into v_score
  from public.mastery m
  where m.student_id=auth.uid() and m.objective_id=v_rec.objective_id;
  v_score:=coalesce(v_score,0);

  if v_rec.kind='REVIEW_CONTENT' then
    v_threshold:=0.4; v_count:=8;
    v_difficulty:=array['EASY','MEDIUM']; v_kinds:=array['SINGLE_CHOICE','TRUE_FALSE','MULTIPLE_CHOICE','FILL_IN_BLANK','MATCHING'];
  elsif v_rec.kind='TARGETED_PRACTICE' then
    v_threshold:=0.7; v_count:=10;
    v_difficulty:=array['EASY','MEDIUM','HARD']; v_kinds:=array['SINGLE_CHOICE','TRUE_FALSE','MULTIPLE_CHOICE','FILL_IN_BLANK','MATCHING'];
  else
    v_threshold:=0.7; v_count:=12;
    v_difficulty:=array['MEDIUM','HARD']; v_kinds:=array['SINGLE_CHOICE','TRUE_FALSE','MULTIPLE_CHOICE','FILL_IN_BLANK','MATCHING'];
  end if;

  insert into public.practice_sessions(
    student_id,objective_id,recommendation_id,kind,question_count,success_threshold
  ) values(auth.uid(),v_rec.objective_id,v_rec.id,v_rec.kind,v_count,v_threshold)
  returning id into v_session;

  for v_question_row in
    select question.id,question.content,question.kind,question.options,question.difficulty
    from public.questions question
    join public.question_objectives qo on qo.question_id=question.id
    join public.learning_objectives ob on ob.id=qo.objective_id
    join public.lessons l on l.id=ob.lesson_id
    join public.courses c on c.id=l.course_id
    where qo.objective_id=v_rec.objective_id
      and c.class_id=(
        select c2.class_id
        from public.learning_objectives ob2
        join public.lessons l2 on l2.id=ob2.lesson_id
        join public.courses c2 on c2.id=l2.course_id
        where ob2.id=v_rec.objective_id
      )
      and question.deleted_at is null
      and question.correct_answer is not null
      and question.kind=any(v_kinds)
      and question.difficulty=any(v_difficulty)
    order by random()
    limit v_count
  loop
    v_order:=v_order+1;
    insert into public.practice_session_questions(session_id,question_id,display_order)
    values(v_session,v_question_row.id,v_order);
  end loop;

  if v_order=0 then
    delete from public.practice_sessions where id=v_session;
    raise exception 'Chưa có câu hỏi phù hợp trong ngân hàng cho mục tiêu này';
  end if;

  return query
  select v_session,pq.question_id,question.content,question.kind,question.options,question.difficulty,pq.display_order
  from public.practice_session_questions pq
  join public.questions question on question.id=pq.question_id
  where pq.session_id=v_session
  order by pq.display_order;
end $$;

commit;
