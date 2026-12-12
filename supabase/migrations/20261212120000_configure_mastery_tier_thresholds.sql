begin;

alter table public.courses
  add column if not exists mastery_need_threshold numeric not null default 0.4,
  add column if not exists mastery_good_threshold numeric not null default 0.7,
  add constraint courses_mastery_tier_threshold_order
    check (
      mastery_need_threshold >= 0
      and mastery_need_threshold < mastery_good_threshold
      and mastery_good_threshold <= 1
    );

drop function public.update_learning_settings(
  uuid,boolean,numeric,numeric,numeric,numeric,numeric,integer,integer,integer,boolean
);

create function public.update_learning_settings(
  p_class uuid,
  p_sequential_unlock boolean,
  p_lesson_unlock_mastery_threshold numeric,
  p_gap_open_threshold numeric,
  p_gap_close_threshold numeric,
  p_recommendation_review_threshold numeric,
  p_recommendation_advanced_threshold numeric,
  p_mastery_need_threshold numeric,
  p_mastery_good_threshold numeric,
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
    or p_mastery_need_threshold is null or p_mastery_good_threshold is null
    or p_mastery_need_threshold < 0
    or p_mastery_need_threshold >= p_mastery_good_threshold
    or p_mastery_good_threshold > 1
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
      mastery_need_threshold=p_mastery_need_threshold,
      mastery_good_threshold=p_mastery_good_threshold,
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
  uuid,boolean,numeric,numeric,numeric,numeric,numeric,numeric,numeric,integer,integer,integer,boolean
) from public,anon;
grant execute on function public.update_learning_settings(
  uuid,boolean,numeric,numeric,numeric,numeric,numeric,numeric,numeric,integer,integer,integer,boolean
) to authenticated;

commit;
