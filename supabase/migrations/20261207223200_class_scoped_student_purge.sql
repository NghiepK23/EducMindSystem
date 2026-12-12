begin;

alter table public.assignment_submissions
  add column if not exists class_id uuid;
alter table public.learning_evidence
  add column if not exists class_id uuid;
alter table public.practice_sessions
  add column if not exists class_id uuid;
alter table public.recommendations
  add column if not exists class_id uuid;

update public.assignment_submissions s
set class_id=c.class_id
from public.assignments a
join public.courses c on c.id=a.course_id
where s.assignment_id=a.id and s.class_id is null;

update public.assignment_submissions s
set class_id=c.id
from public.notifications n
join public.classes c on c.id::text=n.payload->>'class_id'
where s.class_id is null
  and n.user_id=s.student_id
  and n.payload->>'submission_id'=s.id::text;

update public.learning_evidence e
set class_id=c.class_id
from public.learning_objectives o
join public.lessons l on l.id=o.lesson_id
join public.courses c on c.id=l.course_id
where e.objective_id=o.id and e.class_id is null;

update public.practice_sessions s
set class_id=c.class_id
from public.learning_objectives o
join public.lessons l on l.id=o.lesson_id
join public.courses c on c.id=l.course_id
where s.objective_id=o.id and s.class_id is null;

update public.recommendations r
set class_id=c.class_id
from public.learning_objectives o
join public.lessons l on l.id=o.lesson_id
join public.courses c on c.id=l.course_id
where r.objective_id=o.id and r.class_id is null;

update public.recommendations r
set class_id=c.id
from public.notifications n
join public.classes c on c.id::text=n.payload->>'class_id'
where r.class_id is null
  and n.user_id=r.student_id
  and n.payload->>'recommendation_id'=r.id::text;

create index if not exists assignment_submissions_student_class_idx
  on public.assignment_submissions(student_id,class_id);
create index if not exists learning_evidence_student_class_idx
  on public.learning_evidence(student_id,class_id);
create index if not exists practice_sessions_student_class_idx
  on public.practice_sessions(student_id,class_id);
create index if not exists recommendations_student_class_idx
  on public.recommendations(student_id,class_id);

create or replace function public.lock_class_student_scope()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_class uuid;
  v_student uuid;
begin
  if tg_op='DELETE' then
    v_class:=old.class_id;
    v_student:=old.student_id;
  else
    v_class:=new.class_id;
    v_student:=new.student_id;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_class::text||':'||v_student::text,0));
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists class_member_scope_lock on public.class_members;
create trigger class_member_scope_lock
before insert or delete on public.class_members
for each row execute function public.lock_class_student_scope();
revoke all on function public.lock_class_student_scope() from public,anon,authenticated;

create or replace function public.set_assignment_submission_class()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_class uuid;
begin
  if new.assignment_id is null then return new; end if;
  select c.class_id into v_class
  from public.assignments a
  join public.courses c on c.id=a.course_id
  where a.id=new.assignment_id;
  if v_class is null then raise exception 'Assignment class could not be determined'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_class::text||':'||new.student_id::text,0));
  if not exists (
    select 1 from public.class_members m
    where m.class_id=v_class and m.student_id=new.student_id
  ) then
    raise exception 'Student is no longer a member of this class';
  end if;
  if new.class_id is not null and new.class_id is distinct from v_class then
    raise exception 'Submission class does not match assignment class';
  end if;
  new.class_id:=v_class;
  return new;
end $$;

drop trigger if exists assignment_submission_class_scope on public.assignment_submissions;
create trigger assignment_submission_class_scope
before insert or update of assignment_id,class_id,student_id on public.assignment_submissions
for each row execute function public.set_assignment_submission_class();
revoke all on function public.set_assignment_submission_class() from public,anon,authenticated;

create or replace function public.set_learning_evidence_class()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_class uuid;
begin
  select c.class_id into v_class
  from public.learning_objectives o
  join public.lessons l on l.id=o.lesson_id
  join public.courses c on c.id=l.course_id
  where o.id=new.objective_id;
  if v_class is null then raise exception 'Learning objective class could not be determined'; end if;
  if new.class_id is not null and new.class_id is distinct from v_class then
    raise exception 'Evidence class does not match objective class';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_class::text||':'||new.student_id::text,0));
  if not exists (
    select 1 from public.class_members m
    where m.class_id=v_class and m.student_id=new.student_id
  ) then
    raise exception 'Student is no longer a member of this class';
  end if;
  new.class_id:=v_class;
  return new;
end $$;

drop trigger if exists learning_evidence_class_scope on public.learning_evidence;
create trigger learning_evidence_class_scope
before insert or update of objective_id,class_id,student_id on public.learning_evidence
for each row execute function public.set_learning_evidence_class();
revoke all on function public.set_learning_evidence_class() from public,anon,authenticated;

create or replace function public.set_practice_session_class()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_class uuid;
begin
  select c.class_id into v_class
  from public.learning_objectives o
  join public.lessons l on l.id=o.lesson_id
  join public.courses c on c.id=l.course_id
  where o.id=new.objective_id;
  if v_class is null then raise exception 'Practice objective class could not be determined'; end if;
  if new.class_id is not null and new.class_id is distinct from v_class then
    raise exception 'Practice session class does not match objective class';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_class::text||':'||new.student_id::text,0));
  if not exists (
    select 1 from public.class_members m
    where m.class_id=v_class and m.student_id=new.student_id
  ) then
    raise exception 'Student is no longer a member of this class';
  end if;
  new.class_id:=v_class;
  return new;
end $$;

drop trigger if exists practice_session_class_scope on public.practice_sessions;
create trigger practice_session_class_scope
before insert or update of objective_id,class_id,student_id on public.practice_sessions
for each row execute function public.set_practice_session_class();
revoke all on function public.set_practice_session_class() from public,anon,authenticated;

create or replace function public.set_recommendation_class()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_class uuid;
begin
  if new.objective_id is null then
    v_class:=new.class_id;
    if v_class is null then return new; end if;
  else
    select c.class_id into v_class
    from public.learning_objectives o
    join public.lessons l on l.id=o.lesson_id
    join public.courses c on c.id=l.course_id
    where o.id=new.objective_id;
    if v_class is null then raise exception 'Recommendation objective class could not be determined'; end if;
  end if;
  if new.class_id is not null and new.class_id is distinct from v_class then
    raise exception 'Recommendation class does not match objective class';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_class::text||':'||new.student_id::text,0));
  if not exists (
    select 1 from public.class_members m
    where m.class_id=v_class and m.student_id=new.student_id
  ) then
    raise exception 'Student is no longer a member of this class';
  end if;
  new.class_id:=v_class;
  return new;
end $$;

drop trigger if exists recommendation_class_scope on public.recommendations;
create trigger recommendation_class_scope
before insert or update of objective_id,class_id,student_id on public.recommendations
for each row execute function public.set_recommendation_class();
revoke all on function public.set_recommendation_class() from public,anon,authenticated;

create or replace function public.on_assignment_answer_change()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_submission uuid;
  v_question uuid;
  r record;
begin
  if coalesce(current_setting('educmind.class_student_purge',true),'')='on' then
    return null;
  end if;
  v_submission:=case when tg_op='DELETE' then old.submission_id else new.submission_id end;
  v_question:=case when tg_op='DELETE' then old.question_id else new.question_id end;

  if tg_op='INSERT' or (tg_op='UPDATE' and new.answer_content is distinct from old.answer_content) then
    perform public.autograde_assignment_submission(v_submission);
  else
    perform public.refresh_assignment_submission_grade(v_submission);
  end if;

  for r in
    select objective_id from public.question_objectives where question_id=v_question
  loop
    perform public.sync_assignment_objective_evidence(v_submission,r.objective_id);
  end loop;
  return null;
end $$;

create or replace function public.remove_student_from_class(
  p_class uuid,
  p_student uuid
) returns table(removed boolean,unclassified_record_count integer)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_assignment_ids uuid[]:='{}';
  v_course_ids uuid[]:='{}';
  v_objective_ids uuid[]:='{}';
  v_submission_ids uuid[]:='{}';
  v_recommendation_ids uuid[]:='{}';
  v_unclassified integer:=0;
  v_unclassified_submissions integer:=0;
  v_unclassified_recommendations integer:=0;
  v_had_membership boolean;
  v_prev_purge_flag text:=coalesce(current_setting('educmind.class_student_purge',true),'');
begin
  if p_class is null or auth.uid() is null or public.current_app_role() is distinct from 'TEACHER'
    or not public.can_manage_class(p_class) then
    raise exception 'Chỉ giáo viên phụ trách lớp mới được gỡ học sinh.' using errcode='42501';
  end if;
  if p_student is null then
    raise exception 'Không tìm thấy học sinh.' using errcode='22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_class::text||':'||p_student::text,0));

  select exists(
    select 1 from public.class_members
    where class_id=p_class and student_id=p_student
  ) into v_had_membership;

  select coalesce(array_agg(a.id),'{}'::uuid[])
  into v_assignment_ids
  from public.assignments a
  join public.courses c on c.id=a.course_id
  where c.class_id=p_class;

  select coalesce(array_agg(c.id),'{}'::uuid[])
  into v_course_ids
  from public.courses c
  where c.class_id=p_class;

  select coalesce(array_agg(o.id),'{}'::uuid[])
  into v_objective_ids
  from public.learning_objectives o
  join public.lessons l on l.id=o.lesson_id
  join public.courses c on c.id=l.course_id
  where c.class_id=p_class;

  select coalesce(array_agg(s.id),'{}'::uuid[])
  into v_submission_ids
  from public.assignment_submissions s
  where s.student_id=p_student
    and (s.class_id=p_class or s.assignment_id=any(v_assignment_ids));

  select coalesce(array_agg(r.id),'{}'::uuid[])
  into v_recommendation_ids
  from public.recommendations r
  where r.student_id=p_student
    and (r.class_id=p_class or r.objective_id=any(v_objective_ids));

  select count(*)::integer into v_unclassified_submissions
  from public.assignment_submissions s
  where s.student_id=p_student
    and s.class_id is null
    and s.assignment_id is null;

  select count(*)::integer into v_unclassified_recommendations
  from public.recommendations r
  where r.student_id=p_student
    and r.class_id is null
    and r.objective_id is null;
  v_unclassified:=v_unclassified_submissions+v_unclassified_recommendations;

  perform set_config('educmind.class_student_purge','on',true);

  delete from public.assignment_submission_answers a
  where a.submission_id=any(v_submission_ids);

  delete from public.assignment_submissions s
  where s.id=any(v_submission_ids);

  delete from public.practice_sessions s
  where s.student_id=p_student
    and (s.class_id=p_class or s.objective_id=any(v_objective_ids));

  delete from public.learning_evidence e
  where e.student_id=p_student
    and (e.class_id=p_class or e.objective_id=any(v_objective_ids));

  delete from public.mastery m
  where m.student_id=p_student and m.objective_id=any(v_objective_ids);

  delete from public.knowledge_gaps g
  where g.student_id=p_student and g.objective_id=any(v_objective_ids);

  delete from public.recommendations r
  where r.student_id=p_student
    and (r.id=any(v_recommendation_ids) or r.class_id=p_class or r.objective_id=any(v_objective_ids));

  delete from public.notifications n
  where n.user_id=p_student
    and (
      n.payload->>'class_id'=p_class::text
      or n.payload->>'course_id' in (select unnest(v_course_ids)::text)
      or n.payload->>'assignment_id' in (select unnest(v_assignment_ids)::text)
      or n.payload->>'submission_id' in (select unnest(v_submission_ids)::text)
      or n.payload->>'recommendation_id' in (select unnest(v_recommendation_ids)::text)
      or n.payload->>'objective_id' in (select unnest(v_objective_ids)::text)
    );

  delete from public.class_members
  where class_id=p_class and student_id=p_student;

  perform set_config('educmind.class_student_purge',v_prev_purge_flag,true);
  return query select v_had_membership,v_unclassified;
end $$;

revoke all on function public.remove_student_from_class(uuid,uuid) from public,anon;
grant execute on function public.remove_student_from_class(uuid,uuid) to authenticated;

commit;
