begin;

alter table public.courses
  add column if not exists practice_review_question_count integer not null default 8,
  add column if not exists practice_targeted_question_count integer not null default 10,
  add column if not exists practice_advanced_question_count integer not null default 12,
  add constraint courses_practice_review_question_count_range
    check (practice_review_question_count between 1 and 50),
  add constraint courses_practice_targeted_question_count_range
    check (practice_targeted_question_count between 1 and 50),
  add constraint courses_practice_advanced_question_count_range
    check (practice_advanced_question_count between 1 and 50);

drop function public.update_learning_settings(
  uuid,boolean,numeric,numeric,numeric,numeric,numeric,boolean
);

create function public.update_learning_settings(
  p_class uuid,
  p_sequential_unlock boolean,
  p_lesson_unlock_mastery_threshold numeric,
  p_gap_open_threshold numeric,
  p_gap_close_threshold numeric,
  p_recommendation_review_threshold numeric,
  p_recommendation_advanced_threshold numeric,
  p_practice_review_question_count integer,
  p_practice_targeted_question_count integer,
  p_practice_advanced_question_count integer,
  p_allow_advanced_recommendation_skip boolean
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_courses integer;
begin
  if p_class is null or auth.uid() is null or public.current_app_role() is distinct from 'TEACHER'
    or not public.can_manage_class(p_class) then
    raise exception 'Chỉ giáo viên phụ trách lớp mới được thay đổi cài đặt học tập.' using errcode='42501';
  end if;
  if p_sequential_unlock is null or p_allow_advanced_recommendation_skip is null
    or p_lesson_unlock_mastery_threshold is null or p_lesson_unlock_mastery_threshold not between 0 and 1
    or p_gap_open_threshold is null or p_gap_close_threshold is null
    or p_gap_open_threshold < 0 or p_gap_open_threshold >= p_gap_close_threshold or p_gap_close_threshold > 1
    or p_recommendation_review_threshold is null or p_recommendation_advanced_threshold is null
    or p_recommendation_review_threshold < 0
    or p_recommendation_review_threshold >= p_recommendation_advanced_threshold
    or p_recommendation_advanced_threshold > 1
    or p_practice_review_question_count is null or p_practice_review_question_count not between 1 and 50
    or p_practice_targeted_question_count is null or p_practice_targeted_question_count not between 1 and 50
    or p_practice_advanced_question_count is null or p_practice_advanced_question_count not between 1 and 50 then
    raise exception 'Các giá trị cài đặt học tập không hợp lệ.' using errcode='22023';
  end if;

  update public.classes
  set allow_advanced_recommendation_skip=p_allow_advanced_recommendation_skip
  where id=p_class;

  update public.courses
  set sequential_unlock=p_sequential_unlock,
      lesson_unlock_mastery_threshold=p_lesson_unlock_mastery_threshold,
      gap_open_threshold=p_gap_open_threshold,
      gap_close_threshold=p_gap_close_threshold,
      recommendation_review_threshold=p_recommendation_review_threshold,
      recommendation_advanced_threshold=p_recommendation_advanced_threshold,
      practice_review_question_count=p_practice_review_question_count,
      practice_targeted_question_count=p_practice_targeted_question_count,
      practice_advanced_question_count=p_practice_advanced_question_count
  where class_id=p_class;
  get diagnostics v_courses = row_count;
  if v_courses=0 then
    raise exception 'Lớp chưa có khóa học để lưu cài đặt.' using errcode='P0002';
  end if;
end $$;

revoke all on function public.update_learning_settings(
  uuid,boolean,numeric,numeric,numeric,numeric,numeric,integer,integer,integer,boolean
) from public,anon;
grant execute on function public.update_learning_settings(
  uuid,boolean,numeric,numeric,numeric,numeric,numeric,integer,integer,integer,boolean
) to authenticated;

create or replace function public.start_practice_session(p_recommendation uuid)
returns table(session_id uuid,question_id uuid,content text,kind text,options jsonb,difficulty text,display_order integer)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_rec public.recommendations%rowtype;
  v_score numeric;
  v_count integer;
  v_threshold numeric;
  v_session uuid;
  v_review_question_count integer;
  v_targeted_question_count integer;
  v_advanced_question_count integer;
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

  select c.practice_review_question_count,
         c.practice_targeted_question_count,
         c.practice_advanced_question_count
  into v_review_question_count,v_targeted_question_count,v_advanced_question_count
  from public.learning_objectives ob
  join public.lessons l on l.id=ob.lesson_id
  join public.courses c on c.id=l.course_id
  where ob.id=v_rec.objective_id;
  if not found then
    raise exception 'Không tìm thấy cài đặt luyện tập cho mục tiêu này';
  end if;

  select coalesce(m.mastery_score,0) into v_score
  from public.mastery m
  where m.student_id=auth.uid() and m.objective_id=v_rec.objective_id;
  v_score:=coalesce(v_score,0);

  if v_rec.kind='REVIEW_CONTENT' then
    v_threshold:=0.4; v_count:=v_review_question_count;
    v_difficulty:=array['EASY','MEDIUM']; v_kinds:=array['SINGLE_CHOICE','TRUE_FALSE','MULTIPLE_CHOICE','FILL_IN_BLANK','MATCHING'];
  elsif v_rec.kind='TARGETED_PRACTICE' then
    v_threshold:=0.7; v_count:=v_targeted_question_count;
    v_difficulty:=array['EASY','MEDIUM','HARD']; v_kinds:=array['SINGLE_CHOICE','TRUE_FALSE','MULTIPLE_CHOICE','FILL_IN_BLANK','MATCHING'];
  else
    v_threshold:=0.7; v_count:=v_advanced_question_count;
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

  update public.practice_sessions s
  set question_count=v_order
  where s.id=v_session;

  return query
  select v_session,pq.question_id,question.content,question.kind,question.options,question.difficulty,pq.display_order
  from public.practice_session_questions pq
  join public.questions question on question.id=pq.question_id
  where pq.session_id=v_session
  order by pq.display_order;
end $$;

commit;
