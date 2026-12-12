begin;

alter table public.assignment_submissions
  add column if not exists correct_count integer not null default 0,
  add column if not exists evaluated_count integer not null default 0;

alter table public.assignment_submissions
  drop constraint if exists assignment_submissions_answer_count_check;
alter table public.assignment_submissions
  add constraint assignment_submissions_answer_count_check
  check (correct_count >= 0 and evaluated_count >= correct_count);

alter table public.assignment_submission_answers
  add column if not exists is_correct boolean;

create or replace function public.assignment_answer_tokens(p_answer jsonb) returns text[]
language sql immutable set search_path=public,pg_temp as $$
  select coalesce(array_agg(x.token order by x.token),'{}'::text[])
  from (
    select lower(btrim(e.value #>> '{}')) as token
    from jsonb_array_elements(
      case when p_answer is null or jsonb_typeof(p_answer)='null' then '[]'::jsonb
           when jsonb_typeof(p_answer)='array' then p_answer
           else jsonb_build_array(p_answer) end
    ) as e(value)
    where jsonb_typeof(e.value)<>'null'
  ) x
  where x.token<>''
$$;

drop trigger if exists educmind_submission_storage_path on public.assignment_submissions;
drop trigger if exists guard_student_assignment_update on public.assignment_submissions;
drop trigger if exists educmind_submission_notify on public.assignment_submissions;

create or replace function public.guard_student_submission_state() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if public.educmind_is_system() then return new; end if;
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then return new; end if;

  if tg_table_name='assignment_submissions' and tg_op='UPDATE' then
    if old.student_id<>auth.uid() or new.status is distinct from old.status
       or new.submitted_at is distinct from old.submitted_at
       or new.graded_at is distinct from old.graded_at
       or new.graded_by is distinct from old.graded_by
       or new.correct_count is distinct from old.correct_count
       or new.evaluated_count is distinct from old.evaluated_count then
      raise exception 'Submission state and results cannot be changed by students';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists guard_student_assignment_update on public.assignment_submissions;
create trigger guard_student_assignment_update
before update on public.assignment_submissions
for each row execute function public.guard_student_submission_state();

drop policy if exists assignment_submission_update on public.assignment_submissions;
create policy assignment_submission_update on public.assignment_submissions
for update to authenticated
using ((student_id=auth.uid() and graded_at is null) or public.can_manage_assignment(assignment_id))
with check ((student_id=auth.uid() and graded_at is null) or public.can_manage_assignment(assignment_id));

create or replace function public.guard_assignment_submission_answer() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_assignment uuid;
begin
  if public.educmind_is_system() then return new; end if;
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

create or replace function public.educmind_write_assignment_answer_result(
  p_submission uuid,p_question uuid,p_is_correct boolean,p_feedback text,p_graded_by uuid
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_prev text := coalesce(current_setting('educmind.system_write',true),'');
begin
  perform set_config('educmind.system_write','on',true);
  update public.assignment_submission_answers
  set is_correct=p_is_correct,score=null,feedback=coalesce(p_feedback,''),
      graded_by=p_graded_by,graded_at=now()
  where submission_id=p_submission and question_id=p_question
    and (is_correct is distinct from p_is_correct
      or score is not null
      or feedback is distinct from coalesce(p_feedback,'')
      or graded_by is distinct from p_graded_by
      or graded_at is null);
  perform set_config('educmind.system_write',v_prev,true);
end $$;

create or replace function public.educmind_write_assignment_result(
  p_submission uuid,p_correct_count integer,p_evaluated_count integer,p_total_count integer
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_prev text := coalesce(current_setting('educmind.system_write',true),'');
begin
  perform set_config('educmind.system_write','on',true);
  update public.assignment_submissions
  set correct_count=p_correct_count,
      evaluated_count=p_evaluated_count,
      graded_at=case
        when p_total_count>0 and p_evaluated_count=p_total_count then coalesce(graded_at,now())
        else null
      end
  where id=p_submission
    and (correct_count is distinct from p_correct_count
      or evaluated_count is distinct from p_evaluated_count
      or (p_total_count>0 and p_evaluated_count=p_total_count and graded_at is null)
      or (p_evaluated_count<p_total_count and graded_at is not null));
  perform set_config('educmind.system_write',v_prev,true);
end $$;

create or replace function public.refresh_assignment_submission_grade(p_submission uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_assignment uuid;
  v_total integer;
  v_evaluated integer;
  v_correct integer;
begin
  select assignment_id into v_assignment
  from public.assignment_submissions where id=p_submission;
  if not found then return; end if;

  select count(aq.question_id),
         count(sa.is_correct),
         count(*) filter(where sa.is_correct is true)
    into v_total,v_evaluated,v_correct
  from public.assignment_questions aq
  left join public.assignment_submission_answers sa
    on sa.submission_id=p_submission and sa.question_id=aq.question_id
  where aq.assignment_id=v_assignment;
  if v_total=0 then return; end if;

  perform public.educmind_write_assignment_result(
    p_submission,coalesce(v_correct,0),coalesce(v_evaluated,0),v_total
  );
end $$;

create or replace function public.autograde_assignment_submission(p_submission uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  q record;
  v_correct boolean;
  v_answer_text text[];
  v_correct_text text[];
  v_answer_items integer;
  v_correct_items integer;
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
      elsif q.kind='FILL_IN_BLANK'
        and jsonb_typeof(q.answer_content)='array'
        and jsonb_typeof(q.correct_answer)='array'
        and jsonb_array_length(q.answer_content)=jsonb_array_length(q.correct_answer) then
        select array_agg(lower(btrim(x.value #>> '{}')) order by x.ordinality),
               count(*) filter(where jsonb_typeof(x.value)='string')::integer
          into v_answer_text,v_answer_items
        from jsonb_array_elements(q.answer_content) with ordinality as x(value,ordinality);
        select array_agg(lower(btrim(x.value #>> '{}')) order by x.ordinality),
               count(*) filter(where jsonb_typeof(x.value)='string')::integer
          into v_correct_text,v_correct_items
        from jsonb_array_elements(q.correct_answer) with ordinality as x(value,ordinality);
        v_correct:=v_answer_items=jsonb_array_length(q.answer_content)
          and v_correct_items=jsonb_array_length(q.correct_answer)
          and v_answer_text=v_correct_text;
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

create or replace function public.sync_assignment_objective_evidence(
  p_submission uuid,p_objective uuid
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_student uuid;
  v_assignment uuid;
  v_correct integer;
  v_evaluated integer;
begin
  select student_id,assignment_id into v_student,v_assignment
  from public.assignment_submissions where id=p_submission;
  if not found then return; end if;

  select count(*) filter(where sa.is_correct is true),
         count(sa.is_correct)
    into v_correct,v_evaluated
  from public.assignment_questions aq
  join public.question_objectives qo on qo.question_id=aq.question_id
  left join public.assignment_submission_answers sa
    on sa.submission_id=p_submission and sa.question_id=aq.question_id
  where aq.assignment_id=v_assignment and qo.objective_id=p_objective;

  if v_evaluated>0 then
    perform public.record_evidence(
      v_student,p_objective,'ASSIGNMENT',v_assignment,v_correct::numeric/v_evaluated
    );
  else
    perform public.clear_evidence('ASSIGNMENT',v_assignment,v_student,p_objective);
  end if;
end $$;

create or replace function public.on_assignment_answer_change() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_submission uuid;
  v_question uuid;
  r record;
begin
  v_submission:=case when tg_op='DELETE' then old.submission_id else new.submission_id end;
  v_question:=case when tg_op='DELETE' then old.question_id else new.question_id end;

  if tg_op='INSERT' or (tg_op='UPDATE' and new.answer_content is distinct from old.answer_content) then
    perform public.autograde_assignment_submission(v_submission);
  else
    perform public.refresh_assignment_submission_grade(v_submission);
  end if;

  for r in select objective_id from public.question_objectives where question_id=v_question
  loop
    perform public.sync_assignment_objective_evidence(v_submission,r.objective_id);
  end loop;
  return null;
end $$;

drop trigger if exists assignment_submission_answer_autograde on public.assignment_submission_answers;
create trigger assignment_submission_answer_autograde
after insert or update of answer_content,is_correct or delete on public.assignment_submission_answers
for each row execute function public.on_assignment_answer_change();

create or replace function public.grade_assignment_answer(
  p_submission uuid,p_question uuid,p_is_correct boolean,p_feedback text default ''
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_kind text;
begin
  if auth.uid() is null or public.current_app_role()<>'TEACHER' then
    raise exception 'Only teachers can evaluate assignment answers';
  end if;
  select q.kind into v_kind
  from public.assignment_submissions s
  join public.assignment_questions aq on aq.assignment_id=s.assignment_id
  join public.questions q on q.id=aq.question_id
  where s.id=p_submission and aq.question_id=p_question
    and public.can_manage_assignment(s.assignment_id);
  if v_kind is null then raise exception 'Question is not part of this assignment'; end if;
  if v_kind<>'SHORT_ANSWER' then
    raise exception 'Only short-answer questions can be evaluated manually';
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

drop function if exists public.grade_assignment_answer(uuid,uuid,numeric,text);

create or replace function public.sync_assignment_evidence() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if tg_op='DELETE' then
    perform public.clear_evidence('ASSIGNMENT',old.assignment_id,old.student_id);
  end if;
  return null;
end $$;

drop trigger if exists educmind_submission_evidence on public.assignment_submissions;
create trigger educmind_submission_evidence
after delete on public.assignment_submissions
for each row execute function public.sync_assignment_evidence();

drop trigger if exists educmind_assignment_objective_sync on public.assignment_objectives;
drop trigger if exists educmind_assignment_max_score_sync on public.assignments;

create or replace function public.on_submission_notify() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  a record;
  v_group text := 'assignment:'||new.assignment_id;
  v_payload jsonb;
begin
  select x.title,x.course_id,c.class_id,k.owner_teacher_id,k.name as class_name into a
  from public.assignments x
  join public.courses c on c.id=x.course_id
  join public.classes k on k.id=c.class_id
  where x.id=new.assignment_id;
  v_payload:=jsonb_build_object(
    'page','grading','class_id',a.class_id,'course_id',a.course_id,
    'assignment_id',new.assignment_id
  );

  if tg_op='INSERT' then
    perform public.notify_grouped(
      a.owner_teacher_id,'NEW_SUBMISSION',v_group,
      'Bài nộp mới: '||a.title,'bài nộp mới: '||a.title,'Lớp '||a.class_name,v_payload
    );
    return null;
  end if;

  if new.correct_count is distinct from old.correct_count
     or new.evaluated_count is distinct from old.evaluated_count then
    perform public.notify_grouped(
      new.student_id,'ASSIGNMENT_GRADED','submission:'||new.id,
      'Kết quả bài tập: '||a.title,null,
      new.correct_count||'/'||new.evaluated_count||' câu đã đánh giá đúng',
      jsonb_build_object('page','results','class_id',a.class_id,'course_id',a.course_id,
        'assignment_id',new.assignment_id,'submission_id',new.id)
    );
  end if;

  if new.graded_at is not null and old.graded_at is null then
    update public.notifications set is_read=true,read_at=now()
    where user_id=a.owner_teacher_id and type='NEW_SUBMISSION' and not is_read
      and payload->>'group'=v_group;
  end if;
  return null;
end $$;

create trigger educmind_submission_notify
after insert or update on public.assignment_submissions
for each row execute function public.on_submission_notify();

create or replace function public.sync_assignment_objective_link() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  return null;
end $$;

create or replace function public.sync_assignment_max_score() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  return null;
end $$;

create or replace function public.sync_question_objective_evidence() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  r record;
begin
  if tg_op='UPDATE' or tg_op='DELETE' then
    for r in
      select distinct s.id,old.objective_id as objective_id
      from public.assignment_questions aq
      join public.assignment_submissions s on s.assignment_id=aq.assignment_id
      where aq.question_id=old.question_id
    loop
      perform public.sync_assignment_objective_evidence(r.id,r.objective_id);
    end loop;
  end if;
  if tg_op='INSERT' or tg_op='UPDATE' then
    for r in
      select distinct s.id,new.objective_id as objective_id
      from public.assignment_questions aq
      join public.assignment_submissions s on s.assignment_id=aq.assignment_id
      where aq.question_id=new.question_id
    loop
      perform public.sync_assignment_objective_evidence(r.id,r.objective_id);
    end loop;
  end if;
  return null;
end $$;

drop trigger if exists question_objective_evidence_sync on public.question_objectives;
create trigger question_objective_evidence_sync
after insert or update or delete on public.question_objectives
for each row execute function public.sync_question_objective_evidence();

delete from public.assignment_submission_answers
where question_id in (select id from public.questions where kind='ESSAY');
alter table public.assignment_questions disable trigger assignment_question_guard;
delete from public.assignment_questions
where question_id in (select id from public.questions where kind='ESSAY');
alter table public.assignment_questions enable trigger assignment_question_guard;
delete from public.questions where kind='ESSAY';

alter table public.questions
  drop constraint if exists questions_kind_check;
alter table public.questions
  add constraint questions_kind_check check(kind in (
    'SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE',
    'FILL_IN_BLANK','MATCHING','SHORT_ANSWER'
  ));

drop function if exists public.grade_assignment_answer(uuid,uuid,numeric,text);
revoke all on function public.grade_assignment_answer(uuid,uuid,boolean,text) from public,anon;
grant execute on function public.grade_assignment_answer(uuid,uuid,boolean,text) to authenticated;
revoke all on function public.educmind_write_assignment_answer_result(uuid,uuid,boolean,text,uuid) from public,anon,authenticated;
revoke all on function public.educmind_write_assignment_result(uuid,integer,integer,integer) from public,anon,authenticated;
revoke all on function public.sync_assignment_objective_evidence(uuid,uuid) from public,anon,authenticated;
revoke all on function public.sync_question_objective_evidence() from public,anon,authenticated;
revoke all on function public.assignment_answer_tokens(jsonb) from public,anon,authenticated;
revoke all on function public.on_assignment_answer_change() from public,anon,authenticated;
revoke all on function public.autograde_assignment_submission(uuid) from public,anon,authenticated;
revoke all on function public.refresh_assignment_submission_grade(uuid) from public,anon,authenticated;

do $$
declare
  r record;
  v_prev text := coalesce(current_setting('educmind.system_write',true),'');
begin
  perform set_config('educmind.system_write','on',true);

  update public.assignment_submission_answers sa
  set is_correct=(sa.score>=aq.weight)
  from public.assignment_submissions s
  join public.assignment_questions aq on aq.assignment_id=s.assignment_id
  where sa.submission_id=s.id and sa.question_id=aq.question_id
    and sa.is_correct is null and sa.score is not null;

  for r in
    select id from public.assignment_submissions where question_grading_enabled
  loop
    perform public.autograde_assignment_submission(r.id);
    perform public.refresh_assignment_submission_grade(r.id);
  end loop;

  create temporary table assignment_evidence_pairs on commit drop as
    select e.student_id,e.objective_id
    from public.learning_evidence e
    where e.source_type='ASSIGNMENT'
    union
    select s.student_id,qo.objective_id
    from public.assignment_submissions s
    join public.assignment_questions aq on aq.assignment_id=s.assignment_id
    join public.question_objectives qo on qo.question_id=aq.question_id;

  delete from public.learning_evidence where source_type='ASSIGNMENT';

  for r in
    select student_id,objective_id from assignment_evidence_pairs
  loop
    perform public.recalc_mastery_core(r.student_id,r.objective_id);
  end loop;

  for r in
    select s.id,qo.objective_id
    from public.assignment_submissions s
    join public.assignment_questions aq on aq.assignment_id=s.assignment_id
    join public.question_objectives qo on qo.question_id=aq.question_id
    group by s.id,qo.objective_id
  loop
    perform public.sync_assignment_objective_evidence(r.id,r.objective_id);
  end loop;

  perform set_config('educmind.system_write',v_prev,true);
end $$;

commit;
