-- Use the latest evidence as mastery. Historical evidence remains available for analysis.
begin;

alter table public.classes
  add column if not exists allow_advanced_recommendation_skip boolean not null default false;

create or replace function public.recalc_mastery_core(p_student uuid,p_objective uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  c_open constant numeric := 0.4;
  c_close constant numeric := 0.5;
  v_score numeric;
  v_count integer;
  v_sig text;
  v_has_gap boolean;
  g public.knowledge_gaps%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_student::text||':'||p_objective::text,0));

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

-- Recompute existing mastery rows immediately under the latest-score rule.
do $$
declare
  r record;
begin
  for r in
    select e.student_id,e.objective_id
    from public.learning_evidence e
    group by e.student_id,e.objective_id
  loop
    perform public.recalc_mastery_core(r.student_id,r.objective_id);
  end loop;
  delete from public.mastery m
  where not exists(
    select 1 from public.learning_evidence e
    where e.student_id=m.student_id and e.objective_id=m.objective_id
  );
end $$;

alter policy recommendation_respond on public.recommendations
  using (student_id=auth.uid() and status in ('ACTIVE','ACCEPTED'))
  with check (
    student_id=auth.uid()
    and (
      status='ACCEPTED'
      or (
        status='DISMISSED'
        and kind='ADVANCED_ACTIVITY'
        and exists(
          select 1
          from public.learning_objectives o
          join public.lessons l on l.id=o.lesson_id
          join public.courses c on c.id=l.course_id
          join public.classes cl on cl.id=c.class_id
          join public.class_members m on m.class_id=cl.id and m.student_id=auth.uid()
          where o.id=objective_id and cl.allow_advanced_recommendation_skip
        )
      )
    )
  );

revoke all on function public.recalc_mastery_core(uuid,uuid) from public,anon,authenticated;

commit;
