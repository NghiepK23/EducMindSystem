begin;

delete from public.recommendations
where assessment_id is not null or kind='RETAKE_ASSESSMENT';
delete from public.learning_evidence where source_type='ASSESSMENT';
delete from public.notifications
where payload ? 'assessment_id'
   or type in ('NEW_ASSESSMENT_PUBLISHED','NEW_ASSESSMENT_ATTEMPT_SUBMITTED','ASSESSMENT_GRADED');

alter table public.learning_evidence
  drop constraint if exists learning_evidence_source_type_check;
alter table public.learning_evidence
  add constraint learning_evidence_source_type_check
  check (source_type in ('ASSIGNMENT','PRACTICE'));

create or replace function public.game_questions(p_course uuid)
returns table(id uuid, content text, kind text, options jsonb, correct_answer jsonb, explain text, objective_ids uuid[])
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or not public.can_access_course(p_course) then
    raise exception 'Bạn không thuộc khóa học này';
  end if;
  return query
  select q.id, q.content, q.kind, q.options, q.correct_answer, q.explain,
         coalesce(array_agg(qo.objective_id) filter (where qo.objective_id is not null), '{}') as objective_ids
  from public.questions q
  left join public.question_objectives qo on qo.question_id = q.id
  where q.course_id = p_course and q.deleted_at is null
    and q.correct_answer is not null
    and case q.kind
      when 'SINGLE_CHOICE' then
        case when jsonb_typeof(q.options) = 'array'
                  and jsonb_typeof(q.correct_answer) = 'number' then
          case when jsonb_array_length(q.options) >= 2 then
            (q.correct_answer #>> '{}')::numeric = trunc((q.correct_answer #>> '{}')::numeric)
            and (q.correct_answer #>> '{}')::numeric >= 0
            and (q.correct_answer #>> '{}')::numeric < jsonb_array_length(q.options)
          else false end
        else false end
      when 'MULTIPLE_CHOICE' then
        case when jsonb_typeof(q.options) = 'array'
                  and jsonb_typeof(q.correct_answer) = 'array' then
          case when jsonb_array_length(q.options) >= 2
                    and jsonb_array_length(q.correct_answer) >= 1 then
            not exists (
              select 1 from jsonb_array_elements(q.correct_answer) as answer(value)
              where case when jsonb_typeof(answer.value) = 'number' then
                (answer.value #>> '{}')::numeric <> trunc((answer.value #>> '{}')::numeric)
                or (answer.value #>> '{}')::numeric < 0
                or (answer.value #>> '{}')::numeric >= jsonb_array_length(q.options)
              else true end
            )
            and (select count(distinct value) from jsonb_array_elements(q.correct_answer) as answer(value))
                = jsonb_array_length(q.correct_answer)
          else false end
        else false end
      when 'TRUE_FALSE' then jsonb_typeof(q.correct_answer) = 'boolean'
      when 'FILL_IN_BLANK' then
        case when jsonb_typeof(q.correct_answer) = 'array' then
          case when jsonb_array_length(q.correct_answer) >= 1 then
            jsonb_array_length(q.correct_answer)
              = (select count(*) from regexp_matches(coalesce(q.content, ''), '_{3,}', 'g'))
            and not exists (
              select 1 from jsonb_array_elements(q.correct_answer) as answer(value)
              where jsonb_typeof(answer.value) <> 'string'
                or btrim(answer.value #>> '{}') = ''
            )
          else false end
        else false end
      when 'MATCHING' then
        case when jsonb_typeof(q.options) = 'object'
                  and jsonb_typeof(q.options->'left') = 'array'
                  and jsonb_typeof(q.options->'right') = 'array'
                  and jsonb_typeof(q.correct_answer) = 'array' then
          case when jsonb_array_length(q.options->'left') >= 2
                    and jsonb_array_length(q.options->'left') <= 20
                    and jsonb_array_length(q.options->'left') = jsonb_array_length(q.options->'right')
                    and jsonb_array_length(q.correct_answer) = jsonb_array_length(q.options->'left') then
            not exists (
              select 1 from jsonb_array_elements(q.options->'left') as item(value)
              where jsonb_typeof(item.value) <> 'string' or btrim(item.value #>> '{}') = ''
            )
            and not exists (
              select 1 from jsonb_array_elements(q.options->'right') as item(value)
              where jsonb_typeof(item.value) <> 'string' or btrim(item.value #>> '{}') = ''
            )
            and not exists (
              select 1 from jsonb_array_elements(q.correct_answer) as answer(value)
              where case when jsonb_typeof(answer.value) = 'number' then
                (answer.value #>> '{}')::numeric <> trunc((answer.value #>> '{}')::numeric)
                or (answer.value #>> '{}')::numeric < 0
                or (answer.value #>> '{}')::numeric >= jsonb_array_length(q.options->'right')
              else true end
            )
            and (select count(distinct value) from jsonb_array_elements(q.correct_answer) as answer(value))
                = jsonb_array_length(q.correct_answer)
          else false end
        else false end
      else false
    end
  group by q.id, q.content, q.kind, q.options, q.correct_answer, q.explain;
end $$;
revoke all on function public.game_questions(uuid) from public, anon;
grant execute on function public.game_questions(uuid) to authenticated;

create or replace function public.notify_content_item(p_kind text,p_id uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  it record;
  v_type text;
  v_title text;
  v_key text;
  v_payload jsonb;
begin
  if p_kind='lesson' then
    select l.id,l.title,l.course_id,c.class_id,k.name as class_name into it
    from public.lessons l
    join public.course_topics tp on tp.id=l.topic_id
    join public.courses c on c.id=l.course_id
    join public.classes k on k.id=c.class_id
    where l.id=p_id and l.status='PUBLISHED' and l.deleted_at is null
      and tp.status='PUBLISHED' and tp.deleted_at is null and c.deleted_at is null and k.deleted_at is null;
    if not found then return; end if;
    v_type := 'NEW_LESSON_PUBLISHED'; v_title := 'Bài học mới: '||it.title; v_key := 'lesson_id';
    v_payload := jsonb_build_object('page','lessons','class_id',it.class_id,'course_id',it.course_id,'lesson_id',it.id);
  elsif p_kind='assignment' then
    select x.id,x.title,x.course_id,x.due_at,c.class_id,k.name as class_name into it
    from public.assignments x
    join public.courses c on c.id=x.course_id
    join public.classes k on k.id=c.class_id
    where x.id=p_id and x.status='PUBLISHED' and x.deleted_at is null and c.deleted_at is null and k.deleted_at is null
      and (x.topic_id is null or exists(select 1 from public.course_topics tp where tp.id=x.topic_id and tp.status='PUBLISHED' and tp.deleted_at is null))
      and (x.lesson_id is null or exists(select 1 from public.lessons l join public.course_topics tp on tp.id=l.topic_id
        where l.id=x.lesson_id and l.status='PUBLISHED' and l.deleted_at is null and tp.status='PUBLISHED' and tp.deleted_at is null));
    if not found then return; end if;
    v_type := 'NEW_ASSIGNMENT_PUBLISHED'; v_title := 'Bài tập mới: '||it.title; v_key := 'assignment_id';
    v_payload := jsonb_build_object('page','assignments','class_id',it.class_id,'course_id',it.course_id,'assignment_id',it.id,'due_at',it.due_at);
  else
    return;
  end if;
  insert into public.notifications(user_id,type,title,content,payload)
  select m.student_id,v_type,v_title,'Lớp '||it.class_name,v_payload
  from public.class_members m
  where m.class_id=it.class_id
    and not exists(select 1 from public.notifications n where n.user_id=m.student_id and n.type=v_type and n.payload->>v_key=p_id::text);
end $$;

create or replace function public.on_content_published() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare r record;
begin
  if new.status<>'PUBLISHED' or new.deleted_at is not null then return null; end if;
  if tg_op='UPDATE' and old.status='PUBLISHED' and old.deleted_at is null then return null; end if;
  if tg_table_name='assignments' then
    perform public.notify_content_item('assignment',new.id);
  else
    for r in
      select l.id from public.lessons l
      where (tg_table_name='lessons' and l.id=new.id) or (tg_table_name='course_topics' and l.topic_id=new.id)
      order by l.display_order
    loop
      perform public.notify_content_item('lesson',r.id);
    end loop;
    for r in
      select x.id from public.assignments x
      where (tg_table_name='lessons' and x.lesson_id=new.id)
         or (tg_table_name='course_topics' and (x.topic_id=new.id or x.lesson_id in (select l.id from public.lessons l where l.topic_id=new.id)))
    loop
      perform public.notify_content_item('assignment',r.id);
    end loop;
  end if;
  return null;
end $$;

create or replace function public.guard_student_submission_state() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if public.educmind_is_system() then return new; end if;
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then return new; end if;
  if tg_table_name='assignment_submissions' and tg_op='UPDATE' then
    if old.student_id<>auth.uid() or new.status is distinct from old.status
       or new.submitted_at is distinct from old.submitted_at or new.graded_at is distinct from old.graded_at
       or new.graded_by is distinct from old.graded_by then
      raise exception 'Submission state and timestamps cannot be changed by students';
    end if;
    if new.text_content is distinct from old.text_content or new.storage_path is distinct from old.storage_path then
      new.is_edited=true;
    end if;
  end if;
  return new;
end $$;

create or replace function public.protect_student_grades() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if public.educmind_is_system() then return new; end if;
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then return new; end if;
  if tg_table_name='assignment_submissions' then
    if tg_op='INSERT' then
      if new.student_id<>auth.uid() or new.score is not null or new.feedback is not null
         or new.graded_by is not null or new.graded_at is not null then
        raise exception 'Students cannot submit grading fields or another student’s work';
      end if;
      return new;
    end if;
    if new.student_id is distinct from old.student_id or new.assignment_id is distinct from old.assignment_id
       or new.score is distinct from old.score or new.feedback is distinct from old.feedback
       or new.graded_by is distinct from old.graded_by or new.graded_at is distinct from old.graded_at then
      raise exception 'Students cannot change grades or submission ownership';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists educmind_question_objective_sync on public.question_objectives;
drop function if exists public.sync_question_objective_link();

drop function if exists public.trash_item_dependencies(text,uuid);
create function public.trash_item_dependencies(p_type text, p_id uuid)
returns table(dependency_key text, label text, item_count bigint, preserves_history boolean, impact text)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_course uuid;
  v_found boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  case p_type
    when 'topic' then select course_id into v_course from public.course_topics where id=p_id and deleted_at is not null;
    when 'lesson' then select course_id into v_course from public.lessons where id=p_id and deleted_at is not null;
    when 'assignment' then select course_id into v_course from public.assignments where id=p_id and deleted_at is not null;
    when 'question' then select course_id into v_course from public.questions where id=p_id and deleted_at is not null;
    else raise exception 'Unsupported trash item type' using errcode='22023';
  end case;
  v_found := found;
  if not v_found or not public.can_manage_course(v_course) then
    raise exception 'Trashed item is unavailable' using errcode='42501';
  end if;

  case p_type
    when 'topic' then
      return query
        select 'lessons', 'Bài học', count(*), false, 'Cần xử lý các bài học liên kết trước.'
        from public.lessons where topic_id=p_id
      union all
        select 'assignments', 'Bài tập', count(*), false, 'Cần xử lý các bài tập liên kết trước.'
        from public.assignments where topic_id=p_id;
    when 'lesson' then
      return query
        select 'learning_objectives', 'Mục tiêu học tập', count(*), false, 'Mục tiêu có thể được dùng trong bài nộp hoặc bằng chứng học tập; hãy kiểm tra các liên kết trước.'
        from public.learning_objectives where lesson_id=p_id
      union all
        select 'resources', 'Tài liệu đính kèm', count(*), false, 'Cần xử lý tài liệu đính kèm trước.'
        from public.resources where lesson_id=p_id
      union all
        select 'assignments', 'Bài tập', count(*), false, 'Cần xử lý các bài tập liên kết trước.'
        from public.assignments where lesson_id=p_id;
    when 'assignment' then
      return query
        select 'assignment_questions', 'Liên kết câu hỏi', count(*), false, 'Cần xử lý liên kết câu hỏi trước.'
        from public.assignment_questions where assignment_id=p_id
      union all
        select 'assignment_objectives', 'Liên kết mục tiêu học tập', count(*), false, 'Cần xử lý liên kết mục tiêu học tập trước.'
        from public.assignment_objectives where assignment_id=p_id
      union all
        select 'rubric_criteria', 'Tiêu chí chấm điểm', count(*), false, 'Cần xử lý tiêu chí chấm điểm trước.'
        from public.rubric_criteria where assignment_id=p_id
      union all
        select 'assignment_submissions', 'Bài nộp của học sinh', count(*), true, 'Bài nộp và kết quả chấm được giữ nguyên.'
        from public.assignment_submissions where assignment_id=p_id
      union all
        select 'learning_evidence', 'Bằng chứng học tập', count(*), true, 'Bằng chứng học tập được giữ nguyên để bảo toàn kết quả.'
        from public.learning_evidence where source_type='ASSIGNMENT' and source_id=p_id;
    when 'question' then
      return query
        select 'assignment_questions', 'Bài tập đang dùng câu hỏi', count(*), false, 'Cần gỡ câu hỏi khỏi các bài tập liên kết trước.'
        from public.assignment_questions where question_id=p_id
      union all
        select 'assignment_submission_answers', 'Câu trả lời trong bài tập', count(*), true, 'Câu trả lời của học sinh được giữ nguyên.'
        from public.assignment_submission_answers where question_id=p_id
      union all
        select 'question_objectives', 'Liên kết mục tiêu học tập', count(*), false, 'Cần xử lý liên kết mục tiêu học tập trước.'
        from public.question_objectives where question_id=p_id;
  end case;
end $$;
revoke all on function public.trash_item_dependencies(text,uuid) from public,anon,authenticated;
grant execute on function public.trash_item_dependencies(text,uuid) to authenticated;

drop function if exists public.purge_trashed_item(text,uuid);
create function public.purge_trashed_item(p_type text, p_id uuid)
returns table(bucket_name text, object_path text)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_course uuid;
  v_found boolean;
  v_topics uuid[] := '{}';
  v_lessons uuid[] := '{}';
  v_assignments uuid[] := '{}';
  v_objectives uuid[] := '{}';
  v_questions uuid[] := '{}';
  v_practice_sessions uuid[] := '{}';
  v_question_practice_sessions uuid[] := '{}';
  v_question_submissions uuid[] := '{}';
  v_assignment uuid;
  v_practice_session uuid;
  v_practice_record record;
  v_submission uuid;
  v_previous_system_write text := coalesce(current_setting('educmind.system_write', true), '');
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  case p_type
    when 'topic' then select course_id into v_course from public.course_topics where id=p_id and deleted_at is not null for update;
    when 'lesson' then select course_id into v_course from public.lessons where id=p_id and deleted_at is not null for update;
    when 'assignment' then select course_id into v_course from public.assignments where id=p_id and deleted_at is not null for update;
    when 'question' then select course_id into v_course from public.questions where id=p_id and deleted_at is not null for update;
    else raise exception 'Unsupported trash item type' using errcode='22023';
  end case;
  v_found := found;
  if not v_found or not public.can_manage_course(v_course) then
    raise exception 'Trashed item is unavailable' using errcode='42501';
  end if;

  if p_type='topic' then
    v_topics := array[p_id];
    select coalesce(array_agg(id), '{}') into v_lessons from public.lessons where course_id=v_course and topic_id=p_id;
  elsif p_type='lesson' then
    v_lessons := array[p_id];
  elsif p_type='assignment' then
    v_assignments := array[p_id];
  else
    v_questions := array[p_id];
  end if;
  if cardinality(v_lessons)>0 then
    select coalesce(array_agg(id), '{}') into v_objectives from public.learning_objectives where lesson_id=any(v_lessons);
  end if;
  if p_type in ('topic','lesson') then
    select coalesce(array_agg(id), '{}') into v_assignments from public.assignments
    where course_id=v_course and (topic_id=any(v_topics) or lesson_id=any(v_lessons));
  end if;
  if p_type<>'question' then
    select coalesce(array_agg(distinct question_id), '{}') into v_questions
    from public.assignment_questions where assignment_id=any(v_assignments);
  end if;

  if cardinality(v_questions)>0 then
    select coalesce(array_agg(distinct s.id), '{}') into v_question_submissions
    from public.assignment_submissions s
    where s.assignment_id=any(v_assignments)
       or exists(select 1 from public.assignment_submission_answers a where a.submission_id=s.id and a.question_id=any(v_questions));
  end if;
  select coalesce(array_agg(distinct s.id), '{}') into v_practice_sessions
  from public.practice_sessions s
  where s.objective_id=any(v_objectives)
     or (cardinality(v_questions)>0 and exists(select 1 from public.practice_session_questions q where q.session_id=s.id and q.question_id=any(v_questions)));
  select coalesce(array_agg(distinct s.id), '{}') into v_question_practice_sessions
  from public.practice_sessions s
  where cardinality(v_questions)>0 and exists(select 1 from public.practice_session_questions q where q.session_id=s.id and q.question_id=any(v_questions));

  return query
    select 'educmind-resources'::text, r.storage_path from public.resources r
    where cardinality(v_lessons)>0 and r.lesson_id=any(v_lessons) and r.storage_path is not null
    union all
    select 'educmind-submissions'::text, s.storage_path from public.assignment_submissions s
    where cardinality(v_assignments)>0 and s.assignment_id=any(v_assignments) and s.storage_path is not null;

  perform set_config('educmind.system_write', 'on', true);
  if cardinality(v_questions)>0 then
    delete from public.question_objectives where question_id=any(v_questions);
    delete from public.assignment_submission_answers where question_id=any(v_questions);
    delete from public.assignment_questions where question_id=any(v_questions);
    delete from public.practice_session_questions where question_id=any(v_questions);
  end if;
  foreach v_assignment in array v_assignments loop
    perform public.clear_evidence('ASSIGNMENT',v_assignment);
  end loop;
  foreach v_practice_session in array v_practice_sessions loop
    perform public.clear_evidence('PRACTICE',v_practice_session);
  end loop;
  delete from public.assignment_submissions where assignment_id=any(v_assignments);
  if cardinality(v_questions)>0 then delete from public.questions where id=any(v_questions); end if;

  update public.practice_sessions s
  set correct_count=coalesce((select count(*) filter(where q.is_correct) from public.practice_session_questions q where q.session_id=s.id),0),
      status=case when not exists(select 1 from public.practice_session_questions q where q.session_id=s.id)
                    or not exists(select 1 from public.practice_session_questions q where q.session_id=s.id and q.answered_at is null)
                  then 'COMPLETED' else 'IN_PROGRESS' end,
      score=case when exists(select 1 from public.practice_session_questions q where q.session_id=s.id)
                   and not exists(select 1 from public.practice_session_questions q where q.session_id=s.id and q.answered_at is null)
                 then (select count(*) filter(where q.is_correct)::numeric/nullif(count(*),0) from public.practice_session_questions q where q.session_id=s.id)
                 else null end,
      completed_at=case when not exists(select 1 from public.practice_session_questions q where q.session_id=s.id)
                          or not exists(select 1 from public.practice_session_questions q where q.session_id=s.id and q.answered_at is null)
                        then coalesce(s.completed_at,clock_timestamp()) else null end
  where s.id=any(v_question_practice_sessions) and not (s.objective_id=any(v_objectives));
  for v_practice_record in
    select s.id,s.student_id,s.objective_id,s.score from public.practice_sessions s
    where s.id=any(v_question_practice_sessions) and s.status='COMPLETED' and s.score is not null
      and not (s.objective_id=any(v_objectives))
  loop
    perform public.record_evidence(v_practice_record.student_id,v_practice_record.objective_id,'PRACTICE',v_practice_record.id,v_practice_record.score);
  end loop;
  foreach v_submission in array v_question_submissions loop
    if exists(select 1 from public.assignment_submissions s where s.id=v_submission and s.question_grading_enabled)
       and not exists(select 1 from public.assignment_questions aq where aq.assignment_id=(select s.assignment_id from public.assignment_submissions s where s.id=v_submission)) then
      perform public.educmind_write_assignment_grade(v_submission,null,null,null);
    else
      perform public.autograde_assignment_submission(v_submission);
    end if;
  end loop;

  delete from public.practice_sessions where objective_id=any(v_objectives);
  delete from public.assignments where id=any(v_assignments);
  delete from public.resources where cardinality(v_lessons)>0 and lesson_id=any(v_lessons);
  delete from public.notifications n
  where exists(select 1 from unnest(v_assignments) as x(id) where n.payload->>'assignment_id'=x.id::text)
     or exists(select 1 from unnest(v_lessons) as x(id) where n.payload->>'lesson_id'=x.id::text);
  if cardinality(v_objectives)>0 then
    delete from public.learning_evidence where objective_id=any(v_objectives);
    delete from public.mastery where objective_id=any(v_objectives);
    delete from public.knowledge_gaps where objective_id=any(v_objectives);
    delete from public.recommendations where objective_id=any(v_objectives);
  end if;
  if cardinality(v_lessons)>0 then delete from public.lessons where id=any(v_lessons); end if;
  if cardinality(v_topics)>0 then delete from public.course_topics where id=any(v_topics); end if;
  perform set_config('educmind.system_write',v_previous_system_write,true);
end $$;
revoke all on function public.purge_trashed_item(text,uuid) from public,anon,authenticated;
grant execute on function public.purge_trashed_item(text,uuid) to authenticated;

drop table if exists public.assessment_extra_attempts cascade;
drop table if exists public.submission_answers cascade;
drop table if exists public.assessment_attempts cascade;
drop table if exists public.assessment_questions cascade;
drop table if exists public.assessments cascade;
alter table public.recommendations drop column if exists assessment_id;

drop function if exists public.validate_submission_answer();
drop function if exists public.answer_tokens(jsonb);
drop function if exists public.refresh_attempt_grade(uuid);
drop function if exists public.autograde_attempt(uuid);
drop function if exists public.on_answer_change();
drop function if exists public.sync_retake_recommendation(uuid,uuid);
drop function if exists public.sync_assessment_evidence(uuid,uuid,uuid);
drop function if exists public.on_attempt_change();
drop function if exists public.guard_assessment_questions_lock();
drop function if exists public.guard_assessment_answer_window();
drop function if exists public.guard_student_attempt_start();
drop function if exists public.educmind_write_attempt_state(uuid,public.assessment_state,timestamptz,timestamptz,numeric);
drop function if exists public.educmind_write_answer_score(uuid,uuid,numeric);
drop function if exists public.start_assessment_attempt(uuid);
drop function if exists public.submit_assessment_attempt(uuid);
drop function if exists public.finalize_expired_attempts(uuid);
drop function if exists public.regrade_assessment(uuid);
drop function if exists public.student_attempt_review(uuid);
drop function if exists public.student_assessment_questions(uuid);
drop function if exists public.student_can_take(uuid);
drop function if exists public.can_manage_assessment(uuid);
drop function if exists public.grant_extra_attempts(uuid,uuid,integer,text);
drop function if exists public.guard_assessment_unpublish();
drop type if exists public.assessment_state;

create or replace function public.recalc_mastery_core(p_student uuid,p_objective uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  c_half_life_days constant numeric := 30;
  c_open constant numeric := 0.5;
  c_close constant numeric := 0.65;
  c_min_evidence constant integer := 2;
  v_score numeric;
  v_count integer;
  v_sig text;
  v_has_gap boolean;
  g public.knowledge_gaps%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_student::text||':'||p_objective::text,0));
  select sum(t.w*t.score)/nullif(sum(t.w),0),count(*) into v_score,v_count
  from (
    select e.score,
           power(0.5::numeric,extract(epoch from (max(e.observed_at) over ()-e.observed_at))/86400.0/c_half_life_days) as w
    from public.learning_evidence e
    where e.student_id=p_student and e.objective_id=p_objective
  ) t;
  v_sig := public.evidence_signature(p_student,p_objective);
  if coalesce(v_count,0)=0 then
    delete from public.mastery where student_id=p_student and objective_id=p_objective;
    update public.knowledge_gaps
    set status='DISMISSED',dismissed_at=clock_timestamp(),dismiss_reason='Không còn bằng chứng học tập',evidence_signature=v_sig
    where student_id=p_student and objective_id=p_objective and status='OPEN';
    update public.recommendations set status='COMPLETED',responded_at=coalesce(responded_at,clock_timestamp())
    where student_id=p_student and objective_id=p_objective and status in ('ACTIVE','ACCEPTED');
    return;
  end if;
  v_score := round(least(greatest(v_score,0),1),4);
  insert into public.mastery(student_id,objective_id,mastery_score,evidence_count,updated_at)
  values(p_student,p_objective,v_score,v_count,now())
  on conflict(student_id,objective_id) do update
    set mastery_score=excluded.mastery_score,evidence_count=excluded.evidence_count,updated_at=excluded.updated_at;
  select k.* into g from public.knowledge_gaps k
  where k.student_id=p_student and k.objective_id=p_objective
  order by (k.status='OPEN') desc,coalesce(k.dismissed_at,k.resolved_at,k.opened_at) desc
  limit 1;
  v_has_gap := found;
  if v_has_gap and g.status='OPEN' then
    if v_score>=c_close then
      update public.knowledge_gaps set status='RESOLVED',resolved_at=clock_timestamp() where id=g.id;
    end if;
  elsif v_score<c_open and v_count>=c_min_evidence
        and not (v_has_gap and g.status='DISMISSED' and g.evidence_signature is not distinct from v_sig) then
    insert into public.knowledge_gaps(student_id,objective_id,status,reason,opened_at)
    values(p_student,p_objective,'OPEN','Mức nắm vững '||round(v_score*100)||'% với '||v_count||' bằng chứng',clock_timestamp());
  end if;
  perform public.sync_objective_recommendation(p_student,p_objective,v_score);
end $$;

create or replace function public.dismiss_knowledge_gap(p_gap uuid,p_reason text default null)
returns public.knowledge_gaps language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v public.knowledge_gaps%rowtype;
begin
  select g.* into v from public.knowledge_gaps g where g.id=p_gap for update;
  if not found or not exists(
    select 1 from public.learning_objectives o
    join public.lessons l on l.id=o.lesson_id
    join public.courses c on c.id=l.course_id
    join public.class_members m on m.class_id=c.class_id and m.student_id=v.student_id
    where o.id=v.objective_id and public.can_manage_class(c.class_id)
  ) then raise exception 'Knowledge gap not found'; end if;
  if v.status<>'OPEN' then raise exception 'Only an open knowledge gap can be dismissed'; end if;
  update public.knowledge_gaps
  set status='DISMISSED',dismissed_by=auth.uid(),dismiss_reason=nullif(btrim(coalesce(p_reason,'')),''),
      dismissed_at=clock_timestamp(),evidence_signature=public.evidence_signature(v.student_id,v.objective_id)
  where id=p_gap returning * into v;
  return v;
end $$;

commit;
