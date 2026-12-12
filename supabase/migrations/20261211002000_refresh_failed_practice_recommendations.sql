begin;

create or replace function public.sync_objective_recommendation(
  p_student uuid,p_objective uuid,p_score numeric
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_review numeric:=0.4;
  v_advanced numeric:=0.7;
  v_kind text;
  v_label text;
  v_reason text;
  v_id uuid;
  v_lesson uuid;
  v_class uuid;
  v_source_type text;
  v_source_id uuid;
  v_source_observed_at timestamptz;
  v_count integer;
  v_objectives uuid[];
  v_plan jsonb;
  v_has_set boolean;
  v_existing public.recommendations%rowtype;
  v_existing_source_at timestamptz;
  v_existing_source_type text;
  v_existing_source_id uuid;
  v_existing_plan_count integer;
  v_existing_objectives uuid[];
  o record;
begin
  select c.recommendation_review_threshold,c.recommendation_advanced_threshold,
         ob.lesson_id,c.class_id
    into v_review,v_advanced,v_lesson,v_class
  from public.learning_objectives ob
  join public.lessons l on l.id=ob.lesson_id
  join public.courses c on c.id=l.course_id
  where ob.id=p_objective;
  v_review:=coalesce(v_review,0.4);
  v_advanced:=coalesce(v_advanced,0.7);

  if p_score<v_review then
    v_kind:='REVIEW_CONTENT'; v_label:='Ôn lại nội dung';
    v_reason:='Mức nắm vững '||round(p_score*100)||'% (dưới '||round(v_review*100)||'%)';
  elsif p_score<v_advanced then
    v_kind:='TARGETED_PRACTICE'; v_label:='Luyện tập có mục tiêu';
    v_reason:='Mức nắm vững '||round(p_score*100)||'% ('||round(v_review*100)||'–dưới '||round(v_advanced*100)||'%)';
  else
    v_kind:='ADVANCED_ACTIVITY'; v_label:='Hoạt động nâng cao';
    v_reason:='Mức nắm vững '||round(p_score*100)||'% (từ '||round(v_advanced*100)||'%)';
  end if;

  select e.source_type,e.source_id into v_source_type,v_source_id
  from public.learning_evidence e
  where e.student_id=p_student and e.objective_id=p_objective and e.class_id=v_class
    and e.source_type in ('ASSIGNMENT','PRACTICE')
  order by e.observed_at desc,e.source_type desc,e.source_id desc
  limit 1;
  if not found then
    update public.recommendations
    set status='COMPLETED',responded_at=coalesce(responded_at,clock_timestamp())
    where student_id=p_student and objective_id=p_objective
      and kind in ('REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY')
      and status in ('ACTIVE','ACCEPTED');
    return;
  end if;
  if v_source_type='ASSIGNMENT' then
    select s.graded_at into v_source_observed_at
    from public.assignment_submissions s
    where s.assignment_id=v_source_id and s.student_id=p_student
      and s.class_id=v_class and s.graded_at is not null
    order by s.graded_at desc,s.id limit 1;
  else
    select ps.completed_at into v_source_observed_at
    from public.practice_sessions ps
    where ps.id=v_source_id and ps.student_id=p_student
      and ps.class_id=v_class and ps.status='COMPLETED';
  end if;
  if v_source_observed_at is null then return; end if;

  -- Failed sessions are still new evidence, so let the plan refresh or shortage handling below run.
  select case v_kind
    when 'REVIEW_CONTENT' then c.practice_review_question_count
    when 'TARGETED_PRACTICE' then c.practice_targeted_question_count
    else c.practice_advanced_question_count
  end into v_count
  from public.courses c
  where c.id=(select l.course_id from public.lessons l where l.id=v_lesson);
  select array_agg(x.objective_id order by x.objective_id)
    into v_objectives
  from public.adaptive_practice_objectives(p_student,p_objective,v_kind) as x(objective_id);
  select coalesce(jsonb_agg(jsonb_build_object(
      'question_id',x.question_id,'objective_ids',x.objective_ids,
      'selection_order',x.selection_order
    ) order by x.selection_order),'[]'::jsonb)
    into v_plan
  from public.adaptive_practice_question_set(
    p_student,p_objective,v_kind,v_objectives
  ) x;
  v_has_set:=coalesce(jsonb_array_length(v_plan)=v_count,false);

  if v_kind<>'ADVANCED_ACTIVITY' or not v_has_set then
    update public.recommendations r2
    set status='COMPLETED',responded_at=coalesce(r2.responded_at,clock_timestamp())
    where r2.student_id=p_student and r2.kind='ADVANCED_ACTIVITY'
      and r2.status in ('ACTIVE','ACCEPTED')
      and exists (
        select 1 from public.learning_objectives o2
        where o2.id=r2.objective_id and o2.lesson_id=v_lesson
      );
  end if;
  if not v_has_set then
    perform public.notify_adaptive_practice_shortage(
      v_class,v_lesson,v_kind,v_count,v_objectives
    );
    update public.recommendations r
    set status='COMPLETED',responded_at=coalesce(r.responded_at,clock_timestamp())
    from public.recommendation_practice_plans p
    where p.recommendation_id=r.id and p.student_id=p_student
      and p.kind=v_kind and p.scope_id=v_lesson
      and p.source_observed_at<v_source_observed_at
      and r.status in ('ACTIVE','ACCEPTED');
    update public.recommendations
    set status='COMPLETED',responded_at=coalesce(responded_at,clock_timestamp())
    where student_id=p_student and objective_id=p_objective
      and kind in ('REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY')
      and status in ('ACTIVE','ACCEPTED');
    return;
  end if;

  select r.* into v_existing
  from public.recommendations r
  join public.recommendation_practice_plans p on p.recommendation_id=r.id
  where p.student_id=p_student and p.source_type=v_source_type
    and p.source_id=v_source_id and p.kind=v_kind and p.scope_id=v_lesson
  order by r.created_at desc limit 1;
  if found then
    select p.source_observed_at,p.source_type,p.source_id
      into v_existing_source_at,v_existing_source_type,v_existing_source_id
    from public.recommendation_practice_plans p
    where p.recommendation_id=v_existing.id;
    if v_existing.status in ('ACTIVE','ACCEPTED') then
      select count(*) into v_existing_plan_count
      from public.recommendation_practice_plan_questions q
      where q.recommendation_id=v_existing.id;
      select array_agg(distinct po.objective_id order by po.objective_id)
        into v_existing_objectives
      from public.recommendation_practice_plan_objectives po
      where po.recommendation_id=v_existing.id;
      if v_existing_plan_count<>v_count
         or v_existing_source_at<v_source_observed_at
         or v_existing_objectives is distinct from v_objectives then
        perform public.store_adaptive_practice_plan(
          v_existing.id,p_student,v_source_type,v_source_id,v_source_observed_at,
          v_lesson,v_kind,v_count,v_plan
        );
      end if;
      update public.recommendations set reason=v_reason
      where id=v_existing.id and reason is distinct from v_reason;
    end if;
    return;
  end if;

  select r.* into v_existing
  from public.recommendations r
  join public.recommendation_practice_plans p on p.recommendation_id=r.id
  where p.student_id=p_student and p.kind=v_kind and p.scope_id=v_lesson
    and r.status in ('ACTIVE','ACCEPTED')
  order by p.source_observed_at desc,r.created_at desc
  limit 1;
  if found then
    select p.source_observed_at,p.source_type,p.source_id
      into v_existing_source_at,v_existing_source_type,v_existing_source_id
    from public.recommendation_practice_plans p
    where p.recommendation_id=v_existing.id;
  end if;
  if found and (v_existing_source_at,v_existing_source_type,v_existing_source_id)
    >= (v_source_observed_at,v_source_type,v_source_id) then
    return;
  end if;

  if found then
    begin
      update public.recommendations
      set objective_id=p_objective,reason=v_reason
      where id=v_existing.id;
      perform public.store_adaptive_practice_plan(
        v_existing.id,p_student,v_source_type,v_source_id,v_source_observed_at,
        v_lesson,v_kind,v_count,v_plan
      );
    exception when unique_violation then
      return;
    end;
    return;
  end if;

  update public.recommendations r
  set status='COMPLETED',responded_at=coalesce(r.responded_at,clock_timestamp())
  where r.student_id=p_student and r.status in ('ACTIVE','ACCEPTED')
    and r.kind in ('REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY')
    and exists (
      select 1 from public.learning_objectives o2
      where o2.id=r.objective_id and o2.lesson_id=v_lesson
    );
  begin
    insert into public.recommendations(student_id,objective_id,kind,reason,status,created_at)
    values(p_student,p_objective,v_kind,v_reason,'ACTIVE',clock_timestamp())
    returning id into v_id;
    perform public.store_adaptive_practice_plan(
      v_id,p_student,v_source_type,v_source_id,v_source_observed_at,
      v_lesson,v_kind,v_count,v_plan
    );
  exception when unique_violation then
    return;
  end;

  select ob.code,ob.description,l.id as lesson_id,l.course_id,c.class_id
    into o
  from public.learning_objectives ob
  join public.lessons l on l.id=ob.lesson_id
  join public.courses c on c.id=l.course_id
  where ob.id=p_objective;
  perform public.notify_user(p_student,'NEW_RECOMMENDATION','Gợi ý học tập: '||v_label,
    o.code||' · '||o.description||'. '||v_reason||'.',
    jsonb_build_object('page','recommend','class_id',o.class_id,'course_id',o.course_id,
      'lesson_id',o.lesson_id,'objective_id',p_objective,
      'recommendation_id',v_id,'kind',v_kind));
end $$;

commit;
