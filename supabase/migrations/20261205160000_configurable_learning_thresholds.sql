begin;

alter table public.courses
  add column if not exists lesson_unlock_mastery_threshold numeric not null default 0.8,
  add column if not exists gap_open_threshold numeric not null default 0.4,
  add column if not exists gap_close_threshold numeric not null default 0.5,
  add column if not exists recommendation_review_threshold numeric not null default 0.4,
  add column if not exists recommendation_advanced_threshold numeric not null default 0.7;

alter table public.courses
  add constraint courses_lesson_unlock_mastery_threshold_range
    check (lesson_unlock_mastery_threshold between 0 and 1),
  add constraint courses_gap_threshold_order
    check (gap_open_threshold >= 0 and gap_open_threshold < gap_close_threshold and gap_close_threshold <= 1),
  add constraint courses_recommendation_threshold_order
    check (recommendation_review_threshold >= 0
      and recommendation_review_threshold < recommendation_advanced_threshold
      and recommendation_advanced_threshold <= 1);

create or replace function public.sync_objective_recommendation(p_student uuid,p_objective uuid,p_score numeric) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  c_kinds constant text[] := array['REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY'];
  v_review numeric := 0.4;
  v_advanced numeric := 0.7;
  v_kind text;
  v_label text;
  v_reason text;
  v_id uuid;
  r public.recommendations%rowtype;
  o record;
begin
  select c.recommendation_review_threshold,c.recommendation_advanced_threshold
    into v_review,v_advanced
  from public.learning_objectives ob
  join public.lessons l on l.id=ob.lesson_id
  join public.courses c on c.id=l.course_id
  where ob.id=p_objective;
  v_review := coalesce(v_review,0.4);
  v_advanced := coalesce(v_advanced,0.7);

  if p_score<v_review then
    v_kind := 'REVIEW_CONTENT'; v_label := 'Ôn lại nội dung';
    v_reason := 'Mức nắm vững '||round(p_score*100)||'% (dưới '||round(v_review*100)||'%)';
  elsif p_score<v_advanced then
    v_kind := 'TARGETED_PRACTICE'; v_label := 'Luyện tập có mục tiêu';
    v_reason := 'Mức nắm vững '||round(p_score*100)||'% ('||round(v_review*100)||'–dưới '||round(v_advanced*100)||'%)';
  else
    v_kind := 'ADVANCED_ACTIVITY'; v_label := 'Hoạt động nâng cao';
    v_reason := 'Mức nắm vững '||round(p_score*100)||'% (từ '||round(v_advanced*100)||'%)';
  end if;

  select x.* into r from public.recommendations x
  where x.student_id=p_student and x.objective_id=p_objective and x.kind=any(c_kinds)
  order by x.created_at desc limit 1;

  if found and r.kind=v_kind and r.status<>'COMPLETED' then
    update public.recommendations set reason=v_reason
    where id=r.id and reason is distinct from v_reason;
    return;
  end if;

  update public.recommendations set status='COMPLETED',responded_at=coalesce(responded_at,clock_timestamp())
  where student_id=p_student and objective_id=p_objective and kind=any(c_kinds) and status in ('ACTIVE','ACCEPTED');

  insert into public.recommendations(student_id,objective_id,kind,reason,status,created_at)
  values(p_student,p_objective,v_kind,v_reason,'ACTIVE',clock_timestamp())
  returning id into v_id;

  select ob.code,ob.description,l.id as lesson_id,l.course_id,c.class_id into o
  from public.learning_objectives ob
  join public.lessons l on l.id=ob.lesson_id
  join public.courses c on c.id=l.course_id
  where ob.id=p_objective;

  perform public.notify_user(p_student,'NEW_RECOMMENDATION','Gợi ý học tập: '||v_label,
    o.code||' · '||o.description||'. '||v_reason||'.',
    jsonb_build_object('page','recommend','class_id',o.class_id,'course_id',o.course_id,'lesson_id',o.lesson_id,
                       'objective_id',p_objective,'recommendation_id',v_id,'kind',v_kind));
end $$;

create or replace function public.recalc_mastery_core(p_student uuid,p_objective uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  c_open numeric := 0.4;
  c_close numeric := 0.5;
  v_score numeric;
  v_count integer;
  v_sig text;
  v_has_gap boolean;
  g public.knowledge_gaps%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_student::text||':'||p_objective::text,0));

  select c.gap_open_threshold,c.gap_close_threshold
    into c_open,c_close
  from public.learning_objectives o
  join public.lessons l on l.id=o.lesson_id
  join public.courses c on c.id=l.course_id
  where o.id=p_objective;
  c_open := coalesce(c_open,0.4);
  c_close := coalesce(c_close,0.5);

  select e.score into v_score
  from public.learning_evidence e
  where e.student_id=p_student and e.objective_id=p_objective
  order by e.observed_at desc,e.source_type desc,e.source_id desc
  limit 1;
  select count(*) into v_count
  from public.learning_evidence e
  where e.student_id=p_student and e.objective_id=p_objective;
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
  elsif v_score<c_open
        and not (v_has_gap and g.status='DISMISSED' and g.evidence_signature is not distinct from v_sig) then
    insert into public.knowledge_gaps(student_id,objective_id,status,reason,opened_at)
    values(p_student,p_objective,'OPEN','Mức nắm vững mới nhất '||round(v_score*100)||'%',clock_timestamp());
  end if;

  perform public.sync_objective_recommendation(p_student,p_objective,v_score);
end $$;

create function public.recalc_course_learning_settings() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  r record;
begin
  if old.gap_open_threshold is not distinct from new.gap_open_threshold
    and old.gap_close_threshold is not distinct from new.gap_close_threshold
    and old.recommendation_review_threshold is not distinct from new.recommendation_review_threshold
    and old.recommendation_advanced_threshold is not distinct from new.recommendation_advanced_threshold then
    return new;
  end if;
  for r in
    select e.student_id,e.objective_id
    from public.learning_evidence e
    join public.learning_objectives o on o.id=e.objective_id
    join public.lessons l on l.id=o.lesson_id
    where l.course_id=new.id
    group by e.student_id,e.objective_id
  loop
    perform public.recalc_mastery_core(r.student_id,r.objective_id);
  end loop;
  return new;
end $$;

create trigger courses_recalc_learning_settings
after update of gap_open_threshold,gap_close_threshold,recommendation_review_threshold,recommendation_advanced_threshold
on public.courses
for each row
execute function public.recalc_course_learning_settings();

create function public.update_learning_settings(
  p_class uuid,
  p_sequential_unlock boolean,
  p_lesson_unlock_mastery_threshold numeric,
  p_gap_open_threshold numeric,
  p_gap_close_threshold numeric,
  p_recommendation_review_threshold numeric,
  p_recommendation_advanced_threshold numeric,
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
    or p_recommendation_advanced_threshold > 1 then
    raise exception 'Các ngưỡng phần trăm không hợp lệ.' using errcode='22023';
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
      recommendation_advanced_threshold=p_recommendation_advanced_threshold
  where class_id=p_class;
  get diagnostics v_courses = row_count;
  if v_courses=0 then
    raise exception 'Lớp chưa có khóa học để lưu cài đặt.' using errcode='P0002';
  end if;
end $$;

revoke all on function public.recalc_course_learning_settings() from public,anon,authenticated;
revoke all on function public.update_learning_settings(uuid,boolean,numeric,numeric,numeric,numeric,numeric,boolean) from public,anon;
grant execute on function public.update_learning_settings(uuid,boolean,numeric,numeric,numeric,numeric,numeric,boolean) to authenticated;
commit;
