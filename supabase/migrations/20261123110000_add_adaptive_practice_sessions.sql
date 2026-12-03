-- Phiên luyện tập cá nhân hóa theo mục tiêu.
create table if not exists public.practice_sessions(
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  objective_id uuid not null references public.learning_objectives(id) on delete cascade,
  recommendation_id uuid references public.recommendations(id) on delete set null,
  kind text not null check(kind in ('REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY')),
  status text not null default 'IN_PROGRESS' check(status in ('IN_PROGRESS','COMPLETED')),
  question_count integer not null check(question_count between 1 and 30),
  correct_count integer not null default 0,
  score numeric(5,4) check(score between 0 and 1),
  success_threshold numeric(5,4) not null check(success_threshold between 0 and 1),
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.practice_session_questions(
  session_id uuid not null references public.practice_sessions(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  display_order integer not null check(display_order>=1),
  answer_content jsonb,
  is_correct boolean,
  answered_at timestamptz,
  primary key(session_id,question_id),
  unique(session_id,display_order)
);

create index if not exists practice_sessions_student_objective_idx
  on public.practice_sessions(student_id,objective_id,started_at desc);
create index if not exists practice_session_questions_session_idx
  on public.practice_session_questions(session_id,display_order);

alter table public.learning_evidence
  drop constraint if exists learning_evidence_source_type_check;
alter table public.learning_evidence
  add constraint learning_evidence_source_type_check
  check(source_type in ('ASSIGNMENT','ASSESSMENT','PRACTICE'));

alter table public.practice_sessions enable row level security;
alter table public.practice_session_questions enable row level security;

create policy practice_session_read on public.practice_sessions for select to authenticated
  using(student_id=auth.uid() or exists(
    select 1 from public.learning_objectives o
    join public.lessons l on l.id=o.lesson_id
    join public.courses c on c.id=l.course_id
    where o.id=objective_id and public.can_manage_class(c.class_id)
  ));
create policy practice_session_question_read on public.practice_session_questions for select to authenticated
  using(exists(select 1 from public.practice_sessions s
               where s.id=session_id
                 and (s.student_id=auth.uid() or exists(
                   select 1 from public.learning_objectives o
                   join public.lessons l on l.id=o.lesson_id
                   join public.courses c on c.id=l.course_id
                   where o.id=s.objective_id and public.can_manage_class(c.class_id)))));

revoke all on public.practice_sessions,public.practice_session_questions from public,anon,authenticated;
grant select on public.practice_sessions,public.practice_session_questions to authenticated;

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
  q record;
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

  for q in
    select q0.id,q0.content,q0.kind,q0.options,q0.difficulty
    from public.questions q0
    join public.question_objectives qo on qo.question_id=q0.id
    join public.learning_objectives ob on ob.id=qo.objective_id
    join public.lessons l on l.id=ob.lesson_id
    join public.courses c on c.id=l.course_id
    where qo.objective_id=v_rec.objective_id
      and c.class_id=(select c2.class_id from public.learning_objectives ob2 join public.lessons l2 on l2.id=ob2.lesson_id join public.courses c2 on c2.id=l2.course_id where ob2.id=v_rec.objective_id)
      and q0.deleted_at is null
      and q0.correct_answer is not null
      and q0.kind=any(v_kinds)
      and q0.difficulty=any(v_difficulty)
    order by random()
    limit v_count
  loop
    v_order:=v_order+1;
    insert into public.practice_session_questions(session_id,question_id,display_order)
    values(v_session,q.id,v_order);
  end loop;

  if v_order=0 then
    delete from public.practice_sessions where id=v_session;
    raise exception 'Chưa có câu hỏi phù hợp trong ngân hàng cho mục tiêu này';
  end if;

  return query
  select v_session,pq.question_id,q.content,q.kind,q.options,q.difficulty,pq.display_order
  from public.practice_session_questions pq
  join public.questions q on q.id=pq.question_id
  where pq.session_id=v_session
  order by pq.display_order;
end $$;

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
  select q.* into v_question from public.practice_session_questions pq
  join public.questions q on q.id=pq.question_id
  where pq.session_id=p_session and pq.question_id=p_question;
  if not found or not exists(select 1 from public.practice_session_questions pq
                             where pq.session_id=p_session and pq.question_id=p_question) then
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

  update public.practice_session_questions
  set answer_content=p_answer,is_correct=v_is_correct,answered_at=clock_timestamp()
  where session_id=p_session and question_id=p_question;

  select count(*) filter(where pq.is_correct) into v_n
  from public.practice_session_questions pq
  where pq.session_id=p_session;

  update public.practice_sessions s
  set correct_count=v_n,
      status=case when not exists(select 1 from public.practice_session_questions pq
                                  where pq.session_id=p_session and pq.answered_at is null)
                  then 'COMPLETED' else 'IN_PROGRESS' end
  where s.id=p_session;

  select s.status='COMPLETED',s.success_threshold
  into v_completed,v_threshold
  from public.practice_sessions s where s.id=p_session;

  if v_completed then
    select count(*) filter(where pq.is_correct)::numeric/nullif(count(*),0)
    into v_score
    from public.practice_session_questions pq
    where pq.session_id=p_session;

    update public.practice_sessions s
    set score=v_score,
        completed_at=clock_timestamp()
    where s.id=p_session;

    perform public.record_evidence(auth.uid(),v_session.objective_id,'PRACTICE',p_session,
      v_score,true);

    if v_score>=v_threshold then
      update public.recommendations set status='COMPLETED',
        responded_at=coalesce(responded_at,clock_timestamp())
      where id=v_session.recommendation_id and student_id=auth.uid();
    end if;
  end if;

  return query
  select v_is_correct,v_question.correct_answer,v_question.explain,
         (select status='COMPLETED' from public.practice_sessions where id=p_session),
         (select score from public.practice_sessions where id=p_session),
         v_session.success_threshold;
end $$;

revoke all on function public.start_practice_session(uuid),public.submit_practice_answer(uuid,uuid,jsonb)
  from public,anon;
grant execute on function public.start_practice_session(uuid),public.submit_practice_answer(uuid,uuid,jsonb)
  to authenticated;
