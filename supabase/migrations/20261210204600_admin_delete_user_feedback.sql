begin;

create or replace function public.admin_can_delete_user_feedback(p_feedback_id uuid)
returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public.admin_require();
  return exists (
    select 1 from public.user_feedback f where f.id = p_feedback_id
  );
end
$$;

revoke all on function public.admin_can_delete_user_feedback(uuid) from public, anon;
grant execute on function public.admin_can_delete_user_feedback(uuid) to authenticated;

create or replace function public.admin_delete_user_feedback(p_feedback_id uuid)
returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_attachments jsonb;
begin
  perform public.admin_require();

  select f.attachments into v_attachments
  from public.user_feedback f
  where f.id = p_feedback_id
  for update;
  if not found then return false; end if;

  if exists (
    select 1
    from jsonb_array_elements(v_attachments) as items(item)
    join storage.objects stored_object
      on stored_object.bucket_id = 'user-feedback-files'
      and stored_object.name = items.item->>'storage_path'
  ) then
    raise exception 'Không thể xóa phản hồi khi vẫn còn tệp đính kèm';
  end if;

  delete from public.user_feedback where id = p_feedback_id;
  delete from public.notifications
  where type = 'USER_FEEDBACK'
    and payload->>'feedback_id' = p_feedback_id::text;

  return true;
end
$$;

revoke all on function public.admin_delete_user_feedback(uuid) from public, anon;
grant execute on function public.admin_delete_user_feedback(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
