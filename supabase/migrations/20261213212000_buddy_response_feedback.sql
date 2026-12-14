begin;

create table public.buddy_ai_response_feedback (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  intent text not null check (intent in (
    'work','result','trend','mastery','gaps','practice','unlock','overview','support',
    'learner','submission_rate','waiting','review','query','study_plan','explain','guide','navigate','unknown'
  )),
  helpful boolean not null,
  created_at timestamptz not null default now(),
  primary key(user_id,request_id)
);

create index buddy_ai_response_feedback_created_at on public.buddy_ai_response_feedback(created_at);
create index buddy_ai_response_feedback_user_recent on public.buddy_ai_response_feedback(user_id,created_at desc);
alter table public.buddy_ai_response_feedback enable row level security;
revoke all on public.buddy_ai_response_feedback from public,anon,authenticated;

create or replace function public.buddy_ai_feedback_submit(
  p_request_id uuid,p_intent text,p_helpful boolean
)
returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null
     or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN')
     or p_request_id is null or p_intent is null or p_helpful is null
     or p_intent not in (
       'work','result','trend','mastery','gaps','practice','unlock','overview','support',
       'learner','submission_rate','waiting','review','query','study_plan','explain','guide','navigate','unknown'
     ) then
    raise exception 'Invalid Buddy feedback request' using errcode='22023';
  end if;

  if (select count(*) from public.buddy_ai_response_feedback f
      where f.user_id=auth.uid() and f.created_at>now()-interval '1 minute')>=30 then
    raise exception 'Buddy feedback rate limit exceeded' using errcode='22023';
  end if;

  insert into public.buddy_ai_response_feedback(user_id,request_id,intent,helpful)
  values(auth.uid(),p_request_id,p_intent,p_helpful)
  on conflict(user_id,request_id) do update
    set intent=excluded.intent,helpful=excluded.helpful,created_at=now();
  return true;
end
$$;

create or replace function public.buddy_ai_feedback_summary()
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or public.current_app_role()::text<>'ADMIN'
     or not exists(select 1 from public.buddy_ai_governance_admins g where g.user_id=auth.uid()) then
    raise exception 'AI governance access denied';
  end if;

  select jsonb_build_object(
    'positive',count(*) filter (where f.helpful),
    'negative',count(*) filter (where not f.helpful)
  )
  into v_result
  from public.buddy_ai_response_feedback f
  where f.created_at>=now()-interval '30 days';
  return v_result;
end
$$;

revoke all on function public.buddy_ai_feedback_submit(uuid,text,boolean) from public,anon,authenticated;
revoke all on function public.buddy_ai_feedback_summary() from public,anon,authenticated;
grant execute on function public.buddy_ai_feedback_submit(uuid,text,boolean) to authenticated;
grant execute on function public.buddy_ai_feedback_summary() to authenticated;

do $$
begin
  if not exists(select 1 from cron.job where jobname='buddy-ai-feedback-expiry') then
    perform cron.schedule(
      'buddy-ai-feedback-expiry','0 * * * *',
      'delete from public.buddy_ai_response_feedback where created_at<=now()-interval ''90 days'''
    );
  end if;
end
$$;

notify pgrst,'reload schema';
commit;
