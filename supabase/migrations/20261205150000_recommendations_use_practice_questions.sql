begin;

alter table public.recommendations
  drop column if exists activity_title,
  drop column if exists activity_steps,
  drop column if exists evaluation_method,
  drop column if exists success_threshold;

update public.notifications
set content = regexp_replace(content, '\. (Hoạt động củng cố|Luyện tập có mục tiêu|Thách thức ứng dụng): .*$', ''),
    payload = payload - 'activity_title' - 'activity_steps' - 'evaluation_method' - 'success_threshold'
where type='NEW_RECOMMENDATION'
  and (payload ? 'activity_title' or payload ? 'activity_steps' or payload ? 'evaluation_method' or payload ? 'success_threshold');

create or replace function public.sync_objective_recommendation(p_student uuid,p_objective uuid,p_score numeric) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  c_kinds constant text[] := array['REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY'];
  v_kind text;
  v_label text;
  v_reason text;
  v_id uuid;
  r public.recommendations%rowtype;
  o record;
begin
  if p_score<0.4 then
    v_kind := 'REVIEW_CONTENT'; v_label := 'Ôn lại nội dung';
    v_reason := 'Mức nắm vững '||round(p_score*100)||'% (dưới 40%)';
  elsif p_score<0.7 then
    v_kind := 'TARGETED_PRACTICE'; v_label := 'Luyện tập có mục tiêu';
    v_reason := 'Mức nắm vững '||round(p_score*100)||'% (40–69%)';
  else
    v_kind := 'ADVANCED_ACTIVITY'; v_label := 'Hoạt động nâng cao';
    v_reason := 'Mức nắm vững '||round(p_score*100)||'% (từ 70%)';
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

commit;
