create or replace function public.buddy_chat_history_delete(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_deleted uuid;
begin
  if auth.uid() is null
     or coalesce(public.current_app_role()::text,'') not in ('TEACHER','STUDENT','ADMIN')
     or p_id is null then
    raise exception 'Invalid Buddy history delete request' using errcode='22023';
  end if;

  delete from public.buddy_chat_conversations c
  where c.id=p_id and c.user_id=auth.uid()
  returning c.id into v_deleted;

  return v_deleted is not null;
end;
$$;

revoke all on function public.buddy_chat_history_delete(uuid) from public,anon,authenticated;
grant execute on function public.buddy_chat_history_delete(uuid) to authenticated;
