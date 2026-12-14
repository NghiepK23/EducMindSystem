create or replace function public.buddy_memory_purge_expired()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted integer;
begin
  with expired as (
    delete from public.buddy_user_memories memory
    where memory.expires_at <= now()
    returning memory.user_id, memory.id
  )
  insert into public.buddy_memory_audit(user_id,memory_id,action,actor_type)
  select expired_memory.user_id,expired_memory.id,'expired','system'
  from expired as expired_memory;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end
$$;
