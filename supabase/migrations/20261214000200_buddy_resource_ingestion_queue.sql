alter table public.buddy_resource_ingestion
  drop constraint if exists buddy_resource_ingestion_status_check;

alter table public.buddy_resource_ingestion
  add constraint buddy_resource_ingestion_status_check
  check (status in ('PENDING','READY','FAILED'));

create index if not exists buddy_resource_ingestion_pending_idx
  on public.buddy_resource_ingestion(updated_at)
  where status='PENDING';

create or replace function public.queue_buddy_resource_ingestion(
  p_resource uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_course uuid;
begin
  select course_id into v_course
  from public.resources
  where id = p_resource and kind = 'FILE' and deleted_at is null;

  if not found or not public.can_manage_course(v_course) then
    raise exception using errcode = '42501', message = 'ACCESS_DENIED';
  end if;

  insert into public.buddy_resource_ingestion(resource_id,status,chunk_count,error_code,updated_at)
  values (p_resource,'PENDING',0,null,now())
  on conflict (resource_id) do update
    set status='PENDING', error_code=null, updated_at=now();
end
$$;

revoke all on function public.queue_buddy_resource_ingestion(uuid) from public, anon, authenticated;
grant execute on function public.queue_buddy_resource_ingestion(uuid) to authenticated;

notify pgrst, 'reload schema';
