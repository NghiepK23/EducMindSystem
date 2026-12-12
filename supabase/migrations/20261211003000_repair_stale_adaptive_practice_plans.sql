begin;

do $$
declare
  v_recommendation record;
begin
  for v_recommendation in
    select distinct r.student_id,r.objective_id
    from public.recommendations r
    join public.recommendation_practice_plans p
      on p.recommendation_id=r.id and p.kind=r.kind
    join public.learning_objectives o on o.id=r.objective_id
    join public.lessons l on l.id=o.lesson_id
    join public.courses c on c.id=l.course_id
    join lateral (
      select e.source_type,e.source_id
      from public.learning_evidence e
      where e.student_id=r.student_id and e.objective_id=r.objective_id
        and e.class_id=c.class_id and e.source_type in ('ASSIGNMENT','PRACTICE')
      order by e.observed_at desc,e.source_type desc,e.source_id desc
      limit 1
    ) latest_source on true
    left join lateral (
      select case latest_source.source_type
        when 'ASSIGNMENT' then (
          select s.graded_at
          from public.assignment_submissions s
          where s.assignment_id=latest_source.source_id
            and s.student_id=r.student_id and s.class_id=c.class_id
            and s.graded_at is not null
          order by s.graded_at desc,s.id
          limit 1
        )
        when 'PRACTICE' then (
          select ps.completed_at
          from public.practice_sessions ps
          where ps.id=latest_source.source_id and ps.student_id=r.student_id
            and ps.class_id=c.class_id and ps.status='COMPLETED'
        )
      end as source_observed_at
    ) latest_observation on true
    where r.status in ('ACTIVE','ACCEPTED')
      and r.kind in ('REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY')
      and p.scope_id=l.id
      and (
        p.source_type is distinct from latest_source.source_type
        or p.source_id is distinct from latest_source.source_id
        or p.source_observed_at is distinct from latest_observation.source_observed_at
      )
  loop
    perform public.recalc_mastery_core(
      v_recommendation.student_id,v_recommendation.objective_id
    );
  end loop;
end $$;

commit;
