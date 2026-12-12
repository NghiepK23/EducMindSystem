begin;

create or replace function public.on_submission_notify() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  a record;
  v_group text := 'assignment:'||new.assignment_id;
  v_payload jsonb;
  v_total integer;
  v_incorrect integer;
  v_pending integer;
  v_result_changed boolean;
  v_feedback_changed boolean;
  v_content text;
begin
  select x.title,x.course_id,c.class_id,k.owner_teacher_id,k.name as class_name into a
  from public.assignments x
  join public.courses c on c.id=x.course_id
  join public.classes k on k.id=c.class_id
  where x.id=new.assignment_id;
  if not found then return null; end if;

  select count(*) into v_total
  from public.assignment_questions
  where assignment_id=new.assignment_id;
  v_payload := jsonb_build_object(
    'page','assignments',
    'class_id',a.class_id,
    'course_id',a.course_id,
    'assignment_id',new.assignment_id
  );

  if tg_op='INSERT' then
    perform public.notify_grouped(
      a.owner_teacher_id,'NEW_SUBMISSION',v_group,
      'Bài nộp mới: '||a.title,'bài nộp mới: '||a.title,
      'Lớp '||a.class_name,v_payload
    );
    return null;
  end if;

  if new.status is distinct from old.status
     or new.submitted_at is distinct from old.submitted_at then
    perform public.notify_grouped(
      a.owner_teacher_id,'SUBMISSION_RESUBMITTED',v_group,
      'Bài nộp được cập nhật: '||a.title,'bài nộp được cập nhật: '||a.title,
      'Lớp '||a.class_name,v_payload
    );
  end if;

  v_result_changed := new.correct_count is distinct from old.correct_count
    or new.evaluated_count is distinct from old.evaluated_count;
  v_feedback_changed := new.feedback is distinct from old.feedback;

  if v_feedback_changed or (new.graded_at is not null and (old.graded_at is null or v_result_changed)) then
    v_incorrect := greatest(coalesce(new.evaluated_count,0)-coalesce(new.correct_count,0),0);
    v_pending := greatest(v_total-coalesce(new.evaluated_count,0),0);
    v_content := 'Câu đúng: '||coalesce(new.correct_count,0)||' · Câu sai: '||v_incorrect;
    if v_pending>0 then
      v_content := v_content||' · Chờ đánh giá: '||v_pending;
    end if;
    if v_feedback_changed then
      if nullif(btrim(coalesce(new.feedback,'')),'') is not null then
        v_content := v_content||E'\nNhận xét: '||btrim(new.feedback);
      else
        v_content := v_content||E'\nNhận xét của giáo viên đã được cập nhật.';
      end if;
    end if;

    perform public.notify_grouped(
      new.student_id,'ASSIGNMENT_GRADED','submission:'||new.id,
      case when v_feedback_changed and not v_result_changed
        then 'Nhận xét bài tập: '||a.title
        else 'Kết quả bài tập: '||a.title
      end,
      null,v_content,
      v_payload||jsonb_build_object('submission_id',new.id)
    );
  end if;

  return null;
end $$;

drop trigger if exists educmind_submission_notify on public.assignment_submissions;
create trigger educmind_submission_notify
after insert or update on public.assignment_submissions
for each row execute function public.on_submission_notify();

create or replace function public.on_assignment_answer_notify() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  s record;
  a record;
  v_total integer;
  v_incorrect integer;
  v_pending integer;
  v_feedback_changed boolean;
  v_content text;
  v_payload jsonb;
begin
  if new.graded_by is null
     or (new.is_correct is not distinct from old.is_correct
       and new.feedback is not distinct from old.feedback) then
    return null;
  end if;

  select student_id,assignment_id,correct_count,evaluated_count
    into s
  from public.assignment_submissions
  where id=new.submission_id;
  if not found then return null; end if;

  select x.title,x.course_id,c.class_id into a
  from public.assignments x
  join public.courses c on c.id=x.course_id
  where x.id=s.assignment_id;
  if not found then return null; end if;

  select count(*) into v_total
  from public.assignment_questions
  where assignment_id=s.assignment_id;
  v_incorrect := greatest(coalesce(s.evaluated_count,0)-coalesce(s.correct_count,0),0);
  v_pending := greatest(v_total-coalesce(s.evaluated_count,0),0);
  v_feedback_changed := new.feedback is distinct from old.feedback;
  v_content := 'Câu đúng: '||coalesce(s.correct_count,0)||' · Câu sai: '||v_incorrect;
  if v_pending>0 then
    v_content := v_content||' · Chờ đánh giá: '||v_pending;
  end if;
  if v_feedback_changed then
    if nullif(btrim(coalesce(new.feedback,'')),'') is not null then
      v_content := v_content||E'\nNhận xét: '||btrim(new.feedback);
    else
      v_content := v_content||E'\nNhận xét câu trả lời đã được cập nhật.';
    end if;
  end if;
  v_payload := jsonb_build_object(
    'page','assignments',
    'class_id',a.class_id,
    'course_id',a.course_id,
    'assignment_id',s.assignment_id,
    'submission_id',new.submission_id,
    'question_id',new.question_id
  );
  perform public.notify_grouped(
    s.student_id,'ASSIGNMENT_GRADED','submission:'||new.submission_id,
    'Kết quả bài tập: '||a.title,null,v_content,v_payload
  );
  return null;
end $$;

drop trigger if exists assignment_submission_answer_notify on public.assignment_submission_answers;
create trigger assignment_submission_answer_notify
after update on public.assignment_submission_answers
for each row execute function public.on_assignment_answer_notify();

commit;
