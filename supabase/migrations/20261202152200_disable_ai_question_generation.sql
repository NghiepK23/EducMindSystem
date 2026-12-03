begin;

drop function if exists public.approve_ai_output_for_assignment(uuid,text,jsonb,jsonb,text,text,smallint,uuid);
drop function if exists public.approve_ai_output(uuid,text,jsonb,jsonb,text,text,smallint);
drop function if exists public.create_ai_request(uuid,integer,jsonb);
drop function if exists public.run_ai_generation(uuid);
drop function if exists public.enqueue_ai_generation(uuid,boolean);
drop function if exists public.claim_next_ai_generation_job(uuid);
drop function if exists public.release_ai_generation_job(uuid);
drop function if exists public.complete_ai_generation_job(uuid,jsonb,text);

revoke all on table public.ai_generation_requests,
  public.ai_generation_outputs,
  public.ai_generation_jobs
  from public, anon, authenticated, service_role;

drop table if exists public.teacher_ai_credentials;

comment on table public.ai_generation_requests is
  'Retained history only. AI question generation was disabled by migration 20261202152200.';
comment on table public.ai_generation_outputs is
  'Retained draft history only. AI question generation was disabled by migration 20261202152200.';
comment on table public.ai_generation_jobs is
  'Retained job history only. AI question generation was disabled by migration 20261202152200.';

commit;
