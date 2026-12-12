begin;

alter table public.practice_sessions
  drop constraint if exists practice_sessions_question_count_check;
alter table public.practice_sessions
  add constraint practice_sessions_question_count_range
  check (question_count between 1 and 50);

alter table public.courses
  drop constraint if exists courses_practice_targeted_question_count_range,
  drop constraint if exists courses_practice_advanced_question_count_range;
update public.courses
set practice_targeted_question_count=greatest(practice_targeted_question_count,5),
    practice_advanced_question_count=greatest(practice_advanced_question_count,5)
where practice_targeted_question_count<5 or practice_advanced_question_count<5;
alter table public.courses
  add constraint courses_practice_targeted_question_count_range
    check (practice_targeted_question_count between 5 and 50),
  add constraint courses_practice_advanced_question_count_range
    check (practice_advanced_question_count between 5 and 50);

create table public.practice_session_question_objectives (
  session_id uuid not null,
  question_id uuid not null,
  objective_id uuid not null references public.learning_objectives(id) on delete cascade,
  primary key (session_id, question_id, objective_id),
  foreign key (session_id, question_id)
    references public.practice_session_questions(session_id, question_id) on delete cascade
);

alter table public.practice_session_question_objectives enable row level security;
create policy practice_session_question_objectives_read
  on public.practice_session_question_objectives for select to authenticated
  using (exists (
    select 1
    from public.practice_sessions s
    join public.learning_objectives o on o.id=practice_session_question_objectives.objective_id
    join public.lessons l on l.id=o.lesson_id
    join public.courses c on c.id=l.course_id
    where s.id=practice_session_question_objectives.session_id
      and (s.student_id=auth.uid() or public.can_manage_class(c.class_id))
  ));
revoke all on public.practice_session_question_objectives from public,anon,authenticated;

insert into public.practice_session_question_objectives(session_id,question_id,objective_id)
select pq.session_id,pq.question_id,qo.objective_id
from public.practice_sessions ps
join public.practice_session_questions pq on pq.session_id=ps.id
join public.learning_objectives target on target.id=ps.objective_id
join public.learning_objectives mapped on mapped.lesson_id=target.lesson_id
join public.question_objectives qo
  on qo.question_id=pq.question_id and qo.objective_id=mapped.id
where ps.status='IN_PROGRESS'
on conflict do nothing;

create table public.recommendation_practice_plans (
  recommendation_id uuid primary key references public.recommendations(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  source_type text not null check (source_type in ('ASSIGNMENT','PRACTICE')),
  source_id uuid not null,
  source_observed_at timestamptz not null,
  scope_id uuid not null references public.lessons(id) on delete cascade,
  kind text not null check (kind in ('REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY')),
  question_count integer not null check (question_count between 1 and 50),
  created_at timestamptz not null default clock_timestamp(),
  unique (student_id,source_type,source_id,kind,scope_id)
);

create table public.recommendation_practice_plan_questions (
  recommendation_id uuid not null references public.recommendation_practice_plans(recommendation_id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  display_order integer not null check (display_order>=1),
  primary key (recommendation_id,question_id),
  unique (recommendation_id,display_order)
);

create table public.recommendation_practice_plan_objectives (
  recommendation_id uuid not null,
  question_id uuid not null,
  objective_id uuid not null references public.learning_objectives(id) on delete cascade,
  primary key (recommendation_id,question_id,objective_id),
  foreign key (recommendation_id,question_id)
    references public.recommendation_practice_plan_questions(recommendation_id,question_id) on delete cascade
);

create table public.adaptive_practice_shortage_alerts (
  class_id uuid not null references public.classes(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  case_key text not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (class_id,teacher_id,case_key)
);

alter table public.recommendation_practice_plans enable row level security;
alter table public.recommendation_practice_plan_questions enable row level security;
alter table public.recommendation_practice_plan_objectives enable row level security;
alter table public.adaptive_practice_shortage_alerts enable row level security;
revoke all on public.recommendation_practice_plans,
  public.recommendation_practice_plan_questions,
  public.recommendation_practice_plan_objectives,
  public.adaptive_practice_shortage_alerts from public,anon,authenticated;

create or replace function public.adaptive_practice_incorrect_questions(
  p_student uuid,p_objective uuid
) returns table(question_id uuid,display_order integer)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_lesson uuid;
  v_class uuid;
  v_source_type text;
  v_source_id uuid;
  v_submission uuid;
begin
  select o.lesson_id,c.class_id into v_lesson,v_class
  from public.learning_objectives o
  join public.lessons l on l.id=o.lesson_id
  join public.courses c on c.id=l.course_id
  where o.id=p_objective and l.deleted_at is null and c.deleted_at is null;
  if not found then return; end if;

  select e.source_type,e.source_id into v_source_type,v_source_id
  from public.learning_evidence e
  where e.student_id=p_student and e.objective_id=p_objective
    and e.class_id=v_class and e.source_type in ('ASSIGNMENT','PRACTICE')
  order by e.observed_at desc,e.source_type desc,e.source_id desc
  limit 1;
  if not found then return; end if;

  if v_source_type='ASSIGNMENT' then
    select s.id into v_submission
    from public.assignment_submissions s
    where s.assignment_id=v_source_id and s.student_id=p_student
      and s.class_id=v_class and s.graded_at is not null
    order by s.graded_at desc,s.id
    limit 1;
    if v_submission is null then return; end if;
    return query
      select sa.question_id,aq.display_order
      from public.assignment_submission_answers sa
      join public.assignment_submissions s on s.id=v_submission
      join public.assignment_questions aq
        on aq.assignment_id=s.assignment_id and aq.question_id=sa.question_id
      where sa.submission_id=v_submission and sa.is_correct is false
        and exists (
          select 1
          from public.question_objectives qo
          join public.learning_objectives o on o.id=qo.objective_id
          where qo.question_id=sa.question_id and o.lesson_id=v_lesson
        )
      order by aq.display_order,sa.question_id;
  elsif v_source_type='PRACTICE' then
    return query
      select pq.question_id,pq.display_order
      from public.practice_sessions ps
      join public.practice_session_questions pq on pq.session_id=ps.id
      where ps.id=v_source_id and ps.student_id=p_student
        and ps.class_id=v_class and ps.status='COMPLETED'
        and pq.is_correct is false
        and exists (
          select 1
          from public.question_objectives qo
          join public.learning_objectives o on o.id=qo.objective_id
          where qo.question_id=pq.question_id and o.lesson_id=v_lesson
        )
      order by pq.display_order,pq.question_id;
  end if;
end $$;

create or replace function public.adaptive_practice_objectives(
  p_student uuid,p_objective uuid,p_kind text
) returns setof uuid
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_lesson uuid;
begin
  select o.lesson_id
    into v_lesson
  from public.learning_objectives o
  join public.lessons l on l.id=o.lesson_id
  join public.courses c on c.id=l.course_id
  where o.id=p_objective and l.deleted_at is null and c.deleted_at is null;
  if not found or p_kind not in ('REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY') then
    return;
  end if;

  if p_kind='ADVANCED_ACTIVITY' then
    if not exists (select 1 from public.learning_objectives o where o.lesson_id=v_lesson) then
      return;
    end if;
    if exists (
      select 1
      from public.learning_objectives o
      join public.lessons l on l.id=o.lesson_id
      join public.courses c on c.id=l.course_id
      left join public.mastery m on m.student_id=p_student and m.objective_id=o.id
      where o.lesson_id=v_lesson
        and coalesce(m.mastery_score,-1)<c.recommendation_advanced_threshold
    ) then
      return;
    end if;
    return query
      select o.id from public.learning_objectives o
      where o.lesson_id=v_lesson order by o.id;
    return;
  end if;

  return query
    select distinct qo.objective_id
    from public.adaptive_practice_incorrect_questions(p_student,p_objective) q
    join public.question_objectives qo on qo.question_id=q.question_id
    join public.learning_objectives o on o.id=qo.objective_id
    where o.lesson_id=v_lesson order by qo.objective_id;
end $$;

create or replace function public.adaptive_practice_question_set(
  p_student uuid,p_objective uuid,p_kind text,p_objectives uuid[]
) returns table(question_id uuid,objective_ids uuid[],selection_order integer)
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  v_lesson uuid;
  v_course uuid;
  v_count integer;
  v_difficulty text[];
  v_required_kinds text[]:='{}';
  v_required_difficulties text[]:='{}';
  v_objectives uuid[];
  v_missing_objectives uuid[]:='{}';
  v_missing_kinds text[]:='{}';
  v_missing_difficulties text[]:='{}';
  v_incorrect uuid[]:='{}';
  v_eligible uuid[]:='{}';
  v_selected uuid[]:='{}';
  v_q uuid;
  v_obj uuid;
  v_i integer;
  v_best_score integer;
begin
  select o.lesson_id,l.course_id,
         case p_kind
           when 'REVIEW_CONTENT' then c.practice_review_question_count
           when 'TARGETED_PRACTICE' then c.practice_targeted_question_count
           when 'ADVANCED_ACTIVITY' then c.practice_advanced_question_count
         end
    into v_lesson,v_course,v_count
  from public.learning_objectives o
  join public.lessons l on l.id=o.lesson_id
  join public.courses c on c.id=l.course_id
  where o.id=p_objective and l.deleted_at is null and c.deleted_at is null;
  if not found or v_count is null then return; end if;

  if p_kind='REVIEW_CONTENT' then
    v_difficulty:=array['EASY','MEDIUM'];
  elsif p_kind='TARGETED_PRACTICE' then
    v_difficulty:=array['EASY','MEDIUM','HARD'];
    v_required_kinds:=array['SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','FILL_IN_BLANK','MATCHING'];
    v_required_difficulties:=array['EASY','MEDIUM','HARD'];
  elsif p_kind='ADVANCED_ACTIVITY' then
    v_difficulty:=array['MEDIUM','HARD'];
    v_required_kinds:=array['SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','FILL_IN_BLANK','MATCHING'];
    v_required_difficulties:=array['MEDIUM','HARD'];
  else
    return;
  end if;

  select array_agg(distinct x.objective_id order by x.objective_id)
    into v_objectives
  from unnest(p_objectives) x(objective_id);
  if coalesce(cardinality(v_objectives),0)=0
     or not (p_objective=any(v_objectives))
     or cardinality(v_objectives)>v_count
     or exists (
       select 1 from unnest(v_objectives) scope(objective_id)
       where not exists (
         select 1 from public.learning_objectives o
         where o.id=scope.objective_id and o.lesson_id=v_lesson
       )
     ) then
    return;
  end if;

  if p_kind='REVIEW_CONTENT' then
    select coalesce(array_agg(q.question_id order by q.display_order,q.question_id),'{}')
      into v_incorrect
    from public.adaptive_practice_incorrect_questions(p_student,p_objective) q;
  end if;

  select array_agg(q.id order by random()) into v_eligible
  from public.questions q
  where q.course_id=v_course and q.deleted_at is null
    and q.correct_answer is not null and jsonb_typeof(q.correct_answer)<>'null'
    and q.kind=any(array['SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','FILL_IN_BLANK','MATCHING'])
    and q.difficulty=any(v_difficulty)
    and exists (
      select 1 from public.question_objectives qo
      where qo.question_id=q.id and qo.objective_id=any(v_objectives)
    );
  if coalesce(cardinality(v_eligible),0)<v_count then return; end if;

  if p_kind='REVIEW_CONTENT' then
    foreach v_obj in array v_objectives loop
      if not exists (
        select 1 from unnest(v_selected) selected(question_id)
        join public.question_objectives qo on qo.question_id=selected.question_id
        where qo.objective_id=v_obj
      ) then
        select incorrect.question_id into v_q
        from unnest(v_incorrect) with ordinality
          as incorrect(question_id,selection_order)
        join public.question_objectives qo on qo.question_id=incorrect.question_id
        where qo.objective_id=v_obj
          and incorrect.question_id=any(v_eligible)
          and not incorrect.question_id=any(v_selected)
        order by incorrect.selection_order
        limit 1;
        if v_q is null then
          select e.question_id into v_q
          from unnest(v_eligible) e(question_id)
          join public.question_objectives qo on qo.question_id=e.question_id
          where qo.objective_id=v_obj and not e.question_id=any(v_selected)
          order by random()
          limit 1;
        end if;
        if v_q is null then return; end if;
        v_selected:=array_append(v_selected,v_q);
      end if;
    end loop;

    foreach v_q in array v_incorrect loop
      if v_q=any(v_eligible) and not v_q=any(v_selected) then
        v_selected:=array_append(v_selected,v_q);
        exit when cardinality(v_selected)>=v_count;
      end if;
    end loop;
  else
    v_missing_objectives:=v_objectives;
    v_missing_kinds:=v_required_kinds;
    v_missing_difficulties:=v_required_difficulties;
    while cardinality(v_missing_objectives)>0
       or cardinality(v_missing_kinds)>0
       or cardinality(v_missing_difficulties)>0 loop
      if cardinality(v_selected)>=v_count then return; end if;
      select e.question_id,
             (
               select count(*)::integer
               from unnest(v_missing_objectives) missing(objective_id)
               where exists (
                 select 1 from public.question_objectives qo
                 where qo.question_id=e.question_id and qo.objective_id=missing.objective_id
               )
             )
             +case when q.kind=any(v_missing_kinds) then 1 else 0 end
             +case when q.difficulty=any(v_missing_difficulties) then 1 else 0 end
        into v_q,v_best_score
      from unnest(v_eligible) e(question_id)
      join public.questions q on q.id=e.question_id
      where not e.question_id=any(v_selected)
      order by 2 desc,random()
      limit 1;
      if v_q is null or coalesce(v_best_score,0)=0 then return; end if;
      v_selected:=array_append(v_selected,v_q);

      select coalesce(array_agg(m.objective_id order by m.objective_id),'{}')
        into v_missing_objectives
      from unnest(v_missing_objectives) m(objective_id)
      where not exists (
        select 1 from unnest(v_selected) selected(question_id)
        join public.question_objectives qo on qo.question_id=selected.question_id
        where qo.objective_id=m.objective_id
      );
      select coalesce(array_agg(m.kind order by m.kind),'{}')
        into v_missing_kinds
      from unnest(v_missing_kinds) m(kind)
      where not exists (
        select 1 from unnest(v_selected) selected(question_id)
        join public.questions q on q.id=selected.question_id
        where q.kind=m.kind
      );
      select coalesce(array_agg(m.difficulty order by m.difficulty),'{}')
        into v_missing_difficulties
      from unnest(v_missing_difficulties) m(difficulty)
      where not exists (
        select 1 from unnest(v_selected) selected(question_id)
        join public.questions q on q.id=selected.question_id
        where q.difficulty=m.difficulty
      );
    end loop;
  end if;
  if cardinality(v_selected)>v_count then return; end if;

  for v_q in
    select e.question_id
    from unnest(v_eligible) e(question_id)
    where not e.question_id=any(v_selected)
    order by random()
    limit v_count-cardinality(v_selected)
  loop
    v_selected:=array_append(v_selected,v_q);
  end loop;
  if cardinality(v_selected)<>v_count then return; end if;
  if exists (
    select 1 from unnest(v_objectives) scope(objective_id)
    where not exists (
      select 1 from unnest(v_selected) selected(question_id)
      join public.question_objectives qo on qo.question_id=selected.question_id
      where qo.objective_id=scope.objective_id
    )
  ) then return; end if;
  if p_kind<>'REVIEW_CONTENT' and (
    exists (
      select 1 from unnest(v_required_kinds) required(kind)
      where not exists (
        select 1 from unnest(v_selected) selected(question_id)
        join public.questions q on q.id=selected.question_id
        where q.kind=required.kind
      )
    )
    or exists (
      select 1 from unnest(v_required_difficulties) required(difficulty)
      where not exists (
        select 1 from unnest(v_selected) selected(question_id)
        join public.questions q on q.id=selected.question_id
        where q.difficulty=required.difficulty
      )
    )
  ) then return; end if;

  for v_i in 1..cardinality(v_selected) loop
    select coalesce(array_agg(scope.objective_id order by scope.objective_id),'{}')
      into objective_ids
    from unnest(v_objectives) scope(objective_id)
    where exists (
      select 1 from public.question_objectives qo
      where qo.question_id=v_selected[v_i] and qo.objective_id=scope.objective_id
    );
    if cardinality(objective_ids)=0 then return; end if;
    question_id:=v_selected[v_i];
    selection_order:=v_i;
    return next;
  end loop;
end $$;

create or replace function public.store_adaptive_practice_plan(
  p_recommendation uuid,p_student uuid,p_source_type text,p_source_id uuid,
  p_source_observed_at timestamptz,p_scope uuid,p_kind text,p_question_count integer,
  p_plan jsonb
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_item record;
  v_objective uuid;
begin
  if jsonb_typeof(p_plan)<>'array'
     or jsonb_array_length(p_plan)<>p_question_count
     or p_question_count not between 1 and 50 then
    raise exception 'Adaptive practice plan is incomplete';
  end if;

  insert into public.recommendation_practice_plans(
    recommendation_id,student_id,source_type,source_id,source_observed_at,
    scope_id,kind,question_count
  ) values (
    p_recommendation,p_student,p_source_type,p_source_id,p_source_observed_at,
    p_scope,p_kind,p_question_count
  )
  on conflict (recommendation_id) do update
  set student_id=excluded.student_id,source_type=excluded.source_type,
      source_id=excluded.source_id,source_observed_at=excluded.source_observed_at,
      scope_id=excluded.scope_id,kind=excluded.kind,question_count=excluded.question_count;

  delete from public.recommendation_practice_plan_questions
  where recommendation_id=p_recommendation;

  for v_item in select value from jsonb_array_elements(p_plan)
  loop
    insert into public.recommendation_practice_plan_questions(
      recommendation_id,question_id,display_order
    ) values (
      p_recommendation,(v_item.value->>'question_id')::uuid,
      (v_item.value->>'selection_order')::integer
    );
    for v_objective in
      select (item.value #>> '{}')::uuid
      from jsonb_array_elements(v_item.value->'objective_ids') item(value)
    loop
      insert into public.recommendation_practice_plan_objectives(
        recommendation_id,question_id,objective_id
      ) values (
        p_recommendation,(v_item.value->>'question_id')::uuid,v_objective
      );
    end loop;
  end loop;
end $$;

create function public.notify_adaptive_practice_shortage(
  p_class uuid,p_lesson uuid,p_kind text,p_question_count integer,p_objectives uuid[]
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_teacher uuid;
  v_course uuid;
  v_class_name text;
  v_lesson_title text;
  v_label text;
  v_objective_names text;
  v_missing_objectives jsonb;
  v_eligible_count integer;
  v_allowed_kinds text[]:=array['SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','FILL_IN_BLANK','MATCHING'];
  v_allowed_difficulties text[];
  v_required_kinds text[]:='{}';
  v_required_difficulties text[]:='{}';
  v_missing_kinds text[]:='{}';
  v_missing_difficulties text[]:='{}';
  v_case_key text;
  v_content text;
  v_missing text;
begin
  if p_class is null or p_lesson is null or p_question_count is null
     or p_kind not in ('REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY')
     or coalesce(cardinality(p_objectives),0)=0 then
    return;
  end if;

  select c.owner_teacher_id,c.name,crs.id,l.title
    into v_teacher,v_class_name,v_course,v_lesson_title
  from public.classes c
  join public.courses crs on crs.class_id=c.id
  join public.lessons l on l.course_id=crs.id
  where c.id=p_class and l.id=p_lesson
    and c.deleted_at is null and crs.deleted_at is null and l.deleted_at is null;
  if not found then return; end if;

  if p_kind='REVIEW_CONTENT' then
    v_label:='Ôn lại nội dung';
    v_allowed_difficulties:=array['EASY','MEDIUM'];
  elsif p_kind='TARGETED_PRACTICE' then
    v_label:='Luyện tập có mục tiêu';
    v_allowed_difficulties:=array['EASY','MEDIUM','HARD'];
    v_required_kinds:=v_allowed_kinds;
    v_required_difficulties:=v_allowed_difficulties;
  else
    v_label:='Hoạt động nâng cao';
    v_allowed_difficulties:=array['MEDIUM','HARD'];
    v_required_kinds:=v_allowed_kinds;
    v_required_difficulties:=v_allowed_difficulties;
  end if;

  select count(distinct q.id)::integer
    into v_eligible_count
  from public.questions q
  where q.course_id=v_course and q.deleted_at is null
    and q.correct_answer is not null and jsonb_typeof(q.correct_answer)<>'null'
    and q.kind=any(v_allowed_kinds)
    and q.difficulty=any(v_allowed_difficulties)
    and exists (
      select 1 from public.question_objectives qo
      where qo.question_id=q.id and qo.objective_id=any(p_objectives)
    );

  select string_agg(o.code||' – '||o.description,', ' order by o.code)
    into v_objective_names
  from unnest(p_objectives) scope(objective_id)
  join public.learning_objectives o on o.id=scope.objective_id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id',o.id,'code',o.code,'description',o.description
    ) order by o.code),'[]'::jsonb)
    into v_missing_objectives
  from unnest(p_objectives) scope(objective_id)
  join public.learning_objectives o on o.id=scope.objective_id
  where not exists (
    select 1
    from public.questions q
    join public.question_objectives qo on qo.question_id=q.id
    where q.course_id=v_course and q.deleted_at is null
      and q.correct_answer is not null and jsonb_typeof(q.correct_answer)<>'null'
      and q.kind=any(v_allowed_kinds)
      and q.difficulty=any(v_allowed_difficulties)
      and qo.objective_id=o.id
  );

  select coalesce(array_agg(required.kind order by required.kind),'{}'::text[])
    into v_missing_kinds
  from unnest(v_required_kinds) required(kind)
  where not exists (
    select 1
    from public.questions q
    where q.course_id=v_course and q.deleted_at is null
      and q.correct_answer is not null and jsonb_typeof(q.correct_answer)<>'null'
      and q.kind=required.kind and q.difficulty=any(v_allowed_difficulties)
      and exists (
        select 1 from public.question_objectives qo
        where qo.question_id=q.id and qo.objective_id=any(p_objectives)
      )
  );

  select coalesce(array_agg(required.difficulty order by required.difficulty),'{}'::text[])
    into v_missing_difficulties
  from unnest(v_required_difficulties) required(difficulty)
  where not exists (
    select 1
    from public.questions q
    where q.course_id=v_course and q.deleted_at is null
      and q.correct_answer is not null and jsonb_typeof(q.correct_answer)<>'null'
      and q.difficulty=required.difficulty and q.kind=any(v_allowed_kinds)
      and exists (
        select 1 from public.question_objectives qo
        where qo.question_id=q.id and qo.objective_id=any(p_objectives)
      )
  );

  v_content:=format(
    'Lớp "%s": không tạo được bộ "%s" cho bài học "%s": cần %s câu, hiện có %s câu hỏi phù hợp. Mục tiêu cần phủ: %s.',
    v_class_name,v_label,v_lesson_title,p_question_count,v_eligible_count,
    coalesce(v_objective_names,'chưa xác định')
  );
  v_missing:='';
  if jsonb_array_length(v_missing_objectives)>0 then
    select string_agg(missing.value->>'code',', ' order by missing.value->>'code')
      into v_missing
    from jsonb_array_elements(v_missing_objectives) missing(value);
    v_content:=v_content||' Chưa có câu hỏi phù hợp cho mục tiêu: '||v_missing||'.';
  end if;
  if cardinality(v_missing_kinds)>0 then
    select string_agg(case kind
      when 'SINGLE_CHOICE' then 'một lựa chọn'
      when 'MULTIPLE_CHOICE' then 'nhiều lựa chọn'
      when 'TRUE_FALSE' then 'đúng/sai'
      when 'FILL_IN_BLANK' then 'điền khuyết'
      when 'MATCHING' then 'nối cặp'
      else kind end,', ' order by kind)
      into v_missing
    from unnest(v_missing_kinds) missing(kind);
    v_content:=v_content||' Thiếu dạng câu hỏi: '||v_missing||'.';
  end if;
  if cardinality(v_missing_difficulties)>0 then
    select string_agg(case difficulty
      when 'EASY' then 'dễ'
      when 'MEDIUM' then 'trung bình'
      when 'HARD' then 'khó'
      else difficulty end,', ' order by difficulty)
      into v_missing
    from unnest(v_missing_difficulties) missing(difficulty);
    v_content:=v_content||' Thiếu mức độ: '||v_missing||'.';
  end if;
  if cardinality(p_objectives)>p_question_count then
    v_content:=v_content||' Số mục tiêu cần phủ nhiều hơn số câu được cấu hình.';
  end if;
  if v_eligible_count>=p_question_count
     and jsonb_array_length(v_missing_objectives)=0
     and cardinality(v_missing_kinds)=0
     and cardinality(v_missing_difficulties)=0 then
    v_content:=v_content||' Các câu hiện có không ghép được thành bộ đáp ứng đồng thời toàn bộ tiêu chí.';
  elsif v_eligible_count<p_question_count then
    v_content:=v_content||format(' Cần bổ sung ít nhất %s câu đủ điều kiện.',p_question_count-v_eligible_count);
  end if;

  v_case_key:=concat_ws('|',v_course::text,p_lesson::text,p_kind,
    p_question_count::text,array_to_string(p_objectives,','));
  insert into public.adaptive_practice_shortage_alerts(class_id,teacher_id,case_key)
  values(p_class,v_teacher,v_case_key)
  on conflict do nothing;
  if not found then return; end if;

  perform public.notify_user(
    v_teacher,'PRACTICE_QUESTION_BANK_SHORTAGE',
    'Thiếu câu hỏi cho gợi ý học tập',v_content,
    jsonb_build_object(
      'page','questions','class_id',p_class,'course_id',v_course,'lesson_id',p_lesson,
      'kind',p_kind,'question_count',p_question_count,'eligible_question_count',v_eligible_count,
      'objective_ids',to_jsonb(p_objectives),'missing_objectives',v_missing_objectives,
      'missing_question_types',to_jsonb(v_missing_kinds),
      'missing_difficulties',to_jsonb(v_missing_difficulties)
    )
  );
end $$;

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
  if v_source_type='PRACTICE' and exists (
    select 1
    from public.practice_sessions ps
    join public.recommendations r on r.id=ps.recommendation_id
    where ps.id=v_source_id and ps.student_id=p_student
      and ps.status='COMPLETED' and ps.score<ps.success_threshold
      and r.status in ('ACTIVE','ACCEPTED')
  ) then
    return;
  end if;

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

create or replace function public.sync_graded_assignment_recommendations()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_objective record;
begin
  if new.graded_at is null or new.graded_at is not distinct from old.graded_at then
    return new;
  end if;
  for v_objective in
    select distinct qo.objective_id
    from public.assignment_questions aq
    join public.question_objectives qo on qo.question_id=aq.question_id
    where aq.assignment_id=new.assignment_id
    order by qo.objective_id
  loop
    perform public.sync_assignment_objective_evidence(new.id,v_objective.objective_id);
  end loop;
  return new;
end $$;

drop trigger if exists assignment_graded_recommendation_sync on public.assignment_submissions;
create trigger assignment_graded_recommendation_sync
after update of graded_at on public.assignment_submissions
for each row
when (old.graded_at is null and new.graded_at is not null)
execute function public.sync_graded_assignment_recommendations();
revoke all on function public.sync_graded_assignment_recommendations() from public,anon,authenticated;

create or replace function public.recalc_course_learning_settings() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  r record;
begin
  if old.gap_open_threshold is not distinct from new.gap_open_threshold
    and old.gap_close_threshold is not distinct from new.gap_close_threshold
    and old.recommendation_review_threshold is not distinct from new.recommendation_review_threshold
    and old.recommendation_advanced_threshold is not distinct from new.recommendation_advanced_threshold
    and old.practice_review_question_count is not distinct from new.practice_review_question_count
    and old.practice_targeted_question_count is not distinct from new.practice_targeted_question_count
    and old.practice_advanced_question_count is not distinct from new.practice_advanced_question_count then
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

drop trigger if exists courses_recalc_learning_settings on public.courses;
create trigger courses_recalc_learning_settings
after update of gap_open_threshold,gap_close_threshold,
  recommendation_review_threshold,recommendation_advanced_threshold,
  practice_review_question_count,practice_targeted_question_count,practice_advanced_question_count
on public.courses
for each row
execute function public.recalc_course_learning_settings();
revoke all on function public.recalc_course_learning_settings() from public,anon,authenticated;

do $$
declare
  r record;
  v_lesson uuid;
  v_class uuid;
  v_source_type text;
  v_source_id uuid;
  v_source_observed_at timestamptz;
  v_count integer;
  v_objectives uuid[];
  v_plan jsonb;
begin
  for r in
    select rec.id,rec.student_id,rec.objective_id,rec.kind
    from public.recommendations rec
    where rec.status in ('ACTIVE','ACCEPTED')
      and rec.kind in ('REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY')
      and rec.objective_id is not null
    order by rec.created_at,rec.id
  loop
    select l.id,c.class_id into v_lesson,v_class
    from public.learning_objectives o
    join public.lessons l on l.id=o.lesson_id
    join public.courses c on c.id=l.course_id
    where o.id=r.objective_id;
    select e.source_type,e.source_id into v_source_type,v_source_id
    from public.learning_evidence e
    where e.student_id=r.student_id and e.objective_id=r.objective_id
      and e.class_id=v_class and e.source_type in ('ASSIGNMENT','PRACTICE')
    order by e.observed_at desc,e.source_type desc,e.source_id desc
    limit 1;
    if v_source_type='ASSIGNMENT' then
      select s.graded_at into v_source_observed_at
      from public.assignment_submissions s
      where s.assignment_id=v_source_id and s.student_id=r.student_id
        and s.class_id=v_class and s.graded_at is not null
      order by s.graded_at desc,s.id limit 1;
    elsif v_source_type='PRACTICE' then
      select ps.completed_at into v_source_observed_at
      from public.practice_sessions ps
      where ps.id=v_source_id and ps.student_id=r.student_id
        and ps.class_id=v_class and ps.status='COMPLETED';
    end if;
    select case r.kind
      when 'REVIEW_CONTENT' then c.practice_review_question_count
      when 'TARGETED_PRACTICE' then c.practice_targeted_question_count
      else c.practice_advanced_question_count end
      into v_count
    from public.lessons l join public.courses c on c.id=l.course_id
    where l.id=v_lesson;
    select array_agg(x.objective_id order by x.objective_id)
      into v_objectives
    from public.adaptive_practice_objectives(r.student_id,r.objective_id,r.kind) as x(objective_id);
    select coalesce(jsonb_agg(jsonb_build_object(
        'question_id',x.question_id,'objective_ids',x.objective_ids,
        'selection_order',x.selection_order
      ) order by x.selection_order),'[]'::jsonb)
      into v_plan
    from public.adaptive_practice_question_set(
      r.student_id,r.objective_id,r.kind,v_objectives
    ) x;
    if v_source_type is null or v_source_id is null or v_source_observed_at is null
       or coalesce(jsonb_array_length(v_plan),0)<>v_count
       or exists (
         select 1 from public.recommendation_practice_plans p
         where p.student_id=r.student_id and p.source_type=v_source_type
           and p.source_id=v_source_id and p.kind=r.kind and p.scope_id=v_lesson
       ) then
      update public.recommendations
      set status='COMPLETED',responded_at=coalesce(responded_at,clock_timestamp())
      where id=r.id;
    else
      perform public.store_adaptive_practice_plan(
        r.id,r.student_id,v_source_type,v_source_id,v_source_observed_at,
        v_lesson,r.kind,v_count,v_plan
      );
    end if;
  end loop;
end $$;

create or replace function public.start_practice_session(p_recommendation uuid)
returns table(session_id uuid,question_id uuid,content text,kind text,options jsonb,difficulty text,display_order integer)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_rec public.recommendations%rowtype;
  v_lesson uuid;
  v_course uuid;
  v_class uuid;
  v_count integer;
  v_plan_count integer;
  v_selected_count integer;
  v_threshold numeric;
  v_session uuid;
  v_plan_source_type text;
  v_plan_source_id uuid;
  v_plan_source_at timestamptz;
  v_current_source_type text;
  v_current_source_id uuid;
  v_current_source_at timestamptz;
  v_objectives uuid[];
  v_plan_objectives uuid[];
  v_selected uuid[];
  v_required_kinds text[]:='{}';
  v_required_difficulties text[]:='{}';
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then
    raise exception 'Chỉ học sinh mới được bắt đầu luyện tập';
  end if;
  select r.* into v_rec from public.recommendations r
  where r.id=p_recommendation and r.student_id=auth.uid()
    and r.status in ('ACTIVE','ACCEPTED');
  if not found or v_rec.objective_id is null then
    raise exception 'Gợi ý không còn khả dụng';
  end if;

  select l.id,l.course_id,c.class_id,
         case v_rec.kind
           when 'REVIEW_CONTENT' then c.practice_review_question_count
           when 'TARGETED_PRACTICE' then c.practice_targeted_question_count
           when 'ADVANCED_ACTIVITY' then c.practice_advanced_question_count
         end,
         case when v_rec.kind='REVIEW_CONTENT' then c.recommendation_review_threshold
              else c.recommendation_advanced_threshold end
    into v_lesson,v_course,v_class,v_count,v_threshold
  from public.learning_objectives o
  join public.lessons l on l.id=o.lesson_id
  join public.courses c on c.id=l.course_id
  where o.id=v_rec.objective_id and l.deleted_at is null and c.deleted_at is null;
  if not found or v_count is null then
    raise exception 'Không tìm thấy cài đặt luyện tập cho mục tiêu này';
  end if;

  select p.question_count,p.source_type,p.source_id,p.source_observed_at
    into v_plan_count,v_plan_source_type,v_plan_source_id,v_plan_source_at
  from public.recommendation_practice_plans p
  where p.recommendation_id=v_rec.id and p.student_id=auth.uid()
    and p.kind=v_rec.kind and p.scope_id=v_lesson;
  if not found then
    raise exception 'Gợi ý chưa có bộ câu hỏi đã xác thực';
  end if;

  select array_agg(x.objective_id order by x.objective_id)
    into v_objectives
  from public.adaptive_practice_objectives(auth.uid(),v_rec.objective_id,v_rec.kind) as x(objective_id);
  if coalesce(cardinality(v_objectives),0)=0 then
    raise exception 'Không còn mục tiêu phù hợp để tạo bộ luyện tập';
  end if;
  select e.source_type,e.source_id
    into v_current_source_type,v_current_source_id
  from public.learning_evidence e
  where e.student_id=auth.uid() and e.objective_id=v_rec.objective_id
    and e.class_id=v_class and e.source_type in ('ASSIGNMENT','PRACTICE')
  order by e.observed_at desc,e.source_type desc,e.source_id desc
  limit 1;
  if v_current_source_type='ASSIGNMENT' then
    select s.graded_at into v_current_source_at
    from public.assignment_submissions s
    where s.assignment_id=v_current_source_id and s.student_id=auth.uid()
      and s.class_id=v_class and s.graded_at is not null
    order by s.graded_at desc,s.id limit 1;
  elsif v_current_source_type='PRACTICE' then
    select ps.completed_at into v_current_source_at
    from public.practice_sessions ps
    where ps.id=v_current_source_id and ps.student_id=auth.uid()
      and ps.class_id=v_class and ps.status='COMPLETED';
  end if;
  if v_current_source_type is distinct from v_plan_source_type
     or v_current_source_id is distinct from v_plan_source_id
     or v_current_source_at is distinct from v_plan_source_at then
    raise exception 'Nguồn dữ liệu đã thay đổi; cần tạo lại gợi ý luyện tập';
  end if;

  select count(*),array_agg(q.question_id order by q.display_order)
    into v_selected_count,v_selected
  from public.recommendation_practice_plan_questions q
  where q.recommendation_id=v_rec.id;
  select array_agg(distinct o.objective_id order by o.objective_id)
    into v_plan_objectives
  from public.recommendation_practice_plan_objectives o
  where o.recommendation_id=v_rec.id;
  if v_plan_count<>v_count or v_selected_count<>v_count
     or v_plan_objectives is distinct from v_objectives
     or coalesce(cardinality(v_selected),0)<>v_count then
    raise exception 'Bộ câu hỏi đã xác thực không còn đáp ứng cài đặt hiện tại';
  end if;

  if v_rec.kind='TARGETED_PRACTICE' then
    v_required_kinds:=array['SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','FILL_IN_BLANK','MATCHING'];
    v_required_difficulties:=array['EASY','MEDIUM','HARD'];
  elsif v_rec.kind='ADVANCED_ACTIVITY' then
    v_required_kinds:=array['SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','FILL_IN_BLANK','MATCHING'];
    v_required_difficulties:=array['MEDIUM','HARD'];
  end if;

  if exists (
    select 1
    from public.recommendation_practice_plan_questions pq
    join public.questions q on q.id=pq.question_id
    where pq.recommendation_id=v_rec.id
      and (
        q.course_id<>v_course or q.deleted_at is not null
        or q.correct_answer is null or jsonb_typeof(q.correct_answer)='null'
        or q.kind not in ('SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','FILL_IN_BLANK','MATCHING')
        or (v_rec.kind='REVIEW_CONTENT' and q.difficulty not in ('EASY','MEDIUM'))
        or (v_rec.kind='TARGETED_PRACTICE' and q.difficulty not in ('EASY','MEDIUM','HARD'))
        or (v_rec.kind='ADVANCED_ACTIVITY' and q.difficulty not in ('MEDIUM','HARD'))
      )
  ) or exists (
    select 1
    from public.recommendation_practice_plan_objectives po
    where po.recommendation_id=v_rec.id
      and (
        not po.objective_id=any(v_objectives)
        or not exists (
          select 1 from public.question_objectives qo
          where qo.question_id=po.question_id and qo.objective_id=po.objective_id
        )
      )
  ) then
    raise exception 'Bộ câu hỏi đã xác thực không còn hợp lệ';
  end if;

  if v_rec.kind<>'REVIEW_CONTENT' and (
    exists (
      select 1 from unnest(v_required_kinds) required(kind)
      where not exists (
        select 1
        from public.recommendation_practice_plan_questions pq
        join public.questions q on q.id=pq.question_id
        where pq.recommendation_id=v_rec.id and q.kind=required.kind
      )
    )
    or exists (
      select 1 from unnest(v_required_difficulties) required(difficulty)
      where not exists (
        select 1
        from public.recommendation_practice_plan_questions pq
        join public.questions q on q.id=pq.question_id
        where pq.recommendation_id=v_rec.id and q.difficulty=required.difficulty
      )
    )
  ) then
    raise exception 'Bộ câu hỏi đã xác thực không bao phủ đủ dạng hoặc mức độ';
  end if;

  insert into public.practice_sessions(
    student_id,objective_id,recommendation_id,kind,question_count,success_threshold,class_id
  ) values(auth.uid(),v_rec.objective_id,v_rec.id,v_rec.kind,v_count,v_threshold,v_class)
  returning id into v_session;

  insert into public.practice_session_questions(session_id,question_id,display_order)
  select v_session,pq.question_id,pq.display_order
  from public.recommendation_practice_plan_questions pq
  where pq.recommendation_id=v_rec.id
  order by pq.display_order;

  insert into public.practice_session_question_objectives(session_id,question_id,objective_id)
  select v_session,po.question_id,po.objective_id
  from public.recommendation_practice_plan_objectives po
  where po.recommendation_id=v_rec.id
  on conflict do nothing;

  return query
  select v_session,pq.question_id,q.content,q.kind,q.options,q.difficulty,pq.display_order
  from public.practice_session_questions pq
  join public.questions q on q.id=pq.question_id
  where pq.session_id=v_session
  order by pq.display_order;
end $$;

create or replace function public.submit_practice_answer(
  p_session uuid,p_question uuid,p_answer jsonb
) returns table(is_correct boolean,correct_answer jsonb,explain text,completed boolean,score numeric,success_threshold numeric)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_session public.practice_sessions%rowtype;
  v_question public.questions%rowtype;
  v_is_correct boolean:=false;
  v_completed boolean:=false;
  v_score numeric:=0;
  v_threshold numeric;
  v_i integer;
  v_n integer;
  v_answer_text text;
  v_key_text text;
  v_objective record;
begin
  if auth.uid() is null or public.current_app_role()<>'STUDENT' then
    raise exception 'Chỉ học sinh mới được trả lời luyện tập';
  end if;
  select s.* into v_session from public.practice_sessions s
  where s.id=p_session and s.student_id=auth.uid();
  if not found or v_session.status='COMPLETED' then
    raise exception 'Phiên luyện tập không khả dụng';
  end if;
  select q.* into v_question
  from public.practice_session_questions pq
  join public.questions q on q.id=pq.question_id
  where pq.session_id=p_session and pq.question_id=p_question;
  if not found then
    raise exception 'Câu hỏi không thuộc phiên luyện tập';
  end if;

  if v_question.kind in ('SINGLE_CHOICE','TRUE_FALSE') then
    v_is_correct:=nullif(p_answer->>0,'') is not null
      and (p_answer->>0)::integer=case
        when v_question.kind='TRUE_FALSE'
          then case when lower(v_question.correct_answer::text)='true' then 0 else 1 end
        else v_question.correct_answer::text::integer end;
  elsif v_question.kind='MULTIPLE_CHOICE' then
    select count(*)=jsonb_array_length(v_question.correct_answer)
      and not exists(
        select 1 from jsonb_array_elements(p_answer) a
        where (a->>0)::integer not in (
          select (c->>0)::integer from jsonb_array_elements(v_question.correct_answer) c
        )
      )
      and jsonb_array_length(p_answer)=(
        select count(distinct (c->>0)::integer)
        from jsonb_array_elements(v_question.correct_answer) c
      )
    into v_is_correct;
  elsif v_question.kind='FILL_IN_BLANK' then
    v_is_correct:=jsonb_array_length(p_answer)=jsonb_array_length(v_question.correct_answer);
    v_i:=0;
    while v_is_correct and v_i<jsonb_array_length(v_question.correct_answer) loop
      v_answer_text:=lower(btrim(p_answer->>v_i));
      v_key_text:=lower(btrim(v_question.correct_answer->>v_i));
      v_is_correct:=v_answer_text=v_key_text;
      v_i:=v_i+1;
    end loop;
  elsif v_question.kind='MATCHING' then
    v_is_correct:=jsonb_array_length(p_answer)=jsonb_array_length(v_question.correct_answer);
    v_i:=0;
    while v_is_correct and v_i<jsonb_array_length(v_question.correct_answer) loop
      v_is_correct:=nullif(p_answer->>v_i,'') is not null
        and (p_answer->>v_i)::integer=(v_question.correct_answer->>v_i)::integer;
      v_i:=v_i+1;
    end loop;
  end if;

  update public.practice_session_questions pq
  set answer_content=p_answer,is_correct=v_is_correct,answered_at=clock_timestamp()
  where pq.session_id=p_session and pq.question_id=p_question;
  select count(*) filter(where pq.is_correct) into v_n
  from public.practice_session_questions pq where pq.session_id=p_session;
  update public.practice_sessions s
  set correct_count=v_n,
      status=case when not exists(
        select 1 from public.practice_session_questions pq
        where pq.session_id=p_session and pq.answered_at is null
      ) then 'COMPLETED' else 'IN_PROGRESS' end
  where s.id=p_session;
  select s.status='COMPLETED',s.success_threshold
    into v_completed,v_threshold
  from public.practice_sessions s where s.id=p_session;

  if v_completed then
    select count(*) filter(where pq.is_correct)::numeric/nullif(count(*),0)
      into v_score
    from public.practice_session_questions pq where pq.session_id=p_session;
    update public.practice_sessions s
    set score=v_score,completed_at=clock_timestamp()
    where s.id=p_session;

    for v_objective in
      select m.objective_id,
             count(*) filter(where pq.is_correct)::numeric/nullif(count(*),0) as objective_score
      from public.practice_session_question_objectives m
      join public.practice_session_questions pq
        on pq.session_id=m.session_id and pq.question_id=m.question_id
      where m.session_id=p_session
      group by m.objective_id
    loop
      perform public.record_evidence(
        auth.uid(),v_objective.objective_id,'PRACTICE',p_session,v_objective.objective_score,true
      );
    end loop;

    if v_score>=v_threshold then
      update public.recommendations r
      set status='COMPLETED',responded_at=coalesce(r.responded_at,clock_timestamp())
      where r.id=v_session.recommendation_id and r.student_id=auth.uid();
    end if;
  end if;

  return query
  select v_is_correct,v_question.correct_answer,v_question.explain,
         (select ps.status='COMPLETED' from public.practice_sessions ps where ps.id=p_session),
         (select ps.score from public.practice_sessions ps where ps.id=p_session),
         v_session.success_threshold;
end $$;

revoke all on function public.adaptive_practice_incorrect_questions(uuid,uuid),
  public.adaptive_practice_objectives(uuid,uuid,text),
  public.adaptive_practice_question_set(uuid,uuid,text,uuid[]),
  public.store_adaptive_practice_plan(uuid,uuid,text,uuid,timestamptz,uuid,text,integer,jsonb),
  public.notify_adaptive_practice_shortage(uuid,uuid,text,integer,uuid[])
from public,anon,authenticated;

commit;
