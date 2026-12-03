-- Cấu trúc hoạt động cho gợi ý học tập:
-- mỗi gợi ý có cách thực hiện, tiêu chí đánh giá và ngưỡng hoàn thành rõ ràng.
alter table public.recommendations
  add column if not exists activity_title text,
  add column if not exists activity_steps text,
  add column if not exists evaluation_method text,
  add column if not exists success_threshold numeric(5,4)
    check (success_threshold between 0 and 1);

create or replace function public.sync_objective_recommendation(p_student uuid,p_objective uuid,p_score numeric) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  c_kinds constant text[] := array['REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY'];
  v_kind text;
  v_label text;
  v_reason text;
  v_activity_title text;
  v_activity_steps text;
  v_evaluation text;
  v_threshold numeric;
  v_has boolean;
  v_id uuid;
  r public.recommendations%rowtype;
  o record;
begin
  if p_score<0.4 then
    v_kind := 'REVIEW_CONTENT'; v_label := 'Ôn lại nội dung';
    v_reason := 'Mức nắm vững '||round(p_score*100)||'% (dưới 40%)';
    v_activity_title := 'Hoạt động củng cố';
    v_activity_steps := 'Đọc lại bài học gắn mục tiêu, ghi 3 ý chính bằng lời của em, rồi giải lại một ví dụ hoặc câu đã sai.';
    v_evaluation := 'Hoàn thành hoạt động và làm lại câu liên quan. Mục tiêu được xem là cải thiện khi mức nắm vững đạt ít nhất 40%.';
    v_threshold := 0.4;
  elsif p_score<0.7 then
    v_kind := 'TARGETED_PRACTICE'; v_label := 'Luyện tập có mục tiêu';
    v_reason := 'Mức nắm vững '||round(p_score*100)||'% (40–69%)';
    v_activity_title := 'Luyện tập có mục tiêu';
    v_activity_steps := 'Làm bài tập gắn mục tiêu; sau mỗi câu sai, ghi lý do sai và xem lại kiến thức liên quan trước khi làm lại.';
    v_evaluation := 'Điểm mục tiêu tối thiểu 70%. Kết quả được lấy từ điểm từng câu gắn mục tiêu, không chỉ điểm tổng bài.';
    v_threshold := 0.7;
  else
    v_kind := 'ADVANCED_ACTIVITY'; v_label := 'Hoạt động nâng cao';
    v_reason := 'Mức nắm vững '||round(p_score*100)||'% (từ 70%)';
    v_activity_title := 'Thách thức ứng dụng';
    v_activity_steps := 'Áp dụng mục tiêu vào tình huống mới, giải thích cách lựa chọn và dùng bằng chứng để biện minh cho kết quả.';
    v_evaluation := 'Đánh giá độ chính xác, lập luận và khả năng vận dụng; cần đạt tối thiểu 70% tổng điểm mục tiêu.';
    v_threshold := 0.7;
  end if;

  select x.* into r from public.recommendations x
  where x.student_id=p_student and x.objective_id=p_objective and x.kind=any(c_kinds)
  order by x.created_at desc limit 1;
  v_has := found;

  if v_has and r.kind=v_kind and r.status<>'COMPLETED' then
    update public.recommendations
    set reason=v_reason,
        activity_title=v_activity_title,
        activity_steps=v_activity_steps,
        evaluation_method=v_evaluation,
        success_threshold=v_threshold
    where id=r.id
      and (reason is distinct from v_reason
        or activity_title is distinct from v_activity_title
        or activity_steps is distinct from v_activity_steps
        or evaluation_method is distinct from v_evaluation
        or success_threshold is distinct from v_threshold);
    return;
  end if;

  update public.recommendations set status='COMPLETED',responded_at=coalesce(responded_at,clock_timestamp())
  where student_id=p_student and objective_id=p_objective and kind=any(c_kinds) and status in ('ACTIVE','ACCEPTED');

  insert into public.recommendations(
    student_id,objective_id,kind,reason,status,created_at,
    activity_title,activity_steps,evaluation_method,success_threshold
  )
  values(
    p_student,p_objective,v_kind,v_reason,'ACTIVE',clock_timestamp(),
    v_activity_title,v_activity_steps,v_evaluation,v_threshold
  )
  returning id into v_id;

  select ob.code,ob.description,l.id as lesson_id,l.course_id,c.class_id into o
  from public.learning_objectives ob
  join public.lessons l on l.id=ob.lesson_id
  join public.courses c on c.id=l.course_id
  where ob.id=p_objective;

  perform public.notify_user(p_student,'NEW_RECOMMENDATION','Gợi ý học tập: '||v_label,
    o.code||' · '||o.description||'. '||v_reason||'. '||v_activity_title||': '||v_activity_steps,
    jsonb_build_object('page','recommend','class_id',o.class_id,'course_id',o.course_id,'lesson_id',o.lesson_id,
                       'objective_id',p_objective,'recommendation_id',v_id,'kind',v_kind,
                       'activity_title',v_activity_title,'activity_steps',v_activity_steps,
                       'evaluation_method',v_evaluation,'success_threshold',v_threshold));
end $$;
