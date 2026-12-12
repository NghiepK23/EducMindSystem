create or replace function public.admin_transfer_class(p_class_id uuid,p_teacher_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_name text;
  v_teacher_name text;
  v_old_owner_id uuid;
begin
  perform public.admin_require();
  select name,owner_teacher_id into v_name,v_old_owner_id
  from public.classes where id=p_class_id for update;
  select full_name into v_teacher_name from public.profiles where id=p_teacher_id and role='TEACHER';
  if v_name is null then raise exception 'Không tìm thấy lớp học'; end if;
  if v_teacher_name is null then raise exception 'Giáo viên đích không hợp lệ'; end if;
  if v_old_owner_id=p_teacher_id then raise exception 'Lớp đã thuộc giáo viên này'; end if;
  update public.classes set owner_teacher_id=p_teacher_id,updated_at=now() where id=p_class_id;
  perform public.admin_audit('TRANSFER_CLASS','CLASS',p_class_id,coalesce(v_name,''),'SUCCESS',
    jsonb_build_object(
      'old_owner_id',v_old_owner_id,
      'old_owner_name',(select full_name from public.profiles where id=v_old_owner_id),
      'new_owner_id',p_teacher_id,
      'new_owner_name',v_teacher_name
    ));
end
$$;

create or replace function public.admin_restore_audit_log(p_log_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_log public.admin_audit_logs%rowtype;
  v_details jsonb;
  v_state boolean;
  v_current_state boolean;
  v_current_role text;
  v_old_role text;
  v_new_role text;
  v_class_name text;
  v_old_owner_id uuid;
  v_new_owner_id uuid;
begin
  perform public.admin_require();
  select * into v_log from public.admin_audit_logs where id=p_log_id for update;
  if not found then raise exception 'Không tìm thấy thao tác trong nhật ký'; end if;
  if v_log.result<>'SUCCESS' then raise exception 'Chỉ có thể khôi phục thao tác thành công'; end if;
  if exists(
    select 1 from public.admin_audit_logs
    where action='RESTORE_ADMIN_ACTION'
      and result='SUCCESS'
      and details->>'restored_log_id'=p_log_id::text
  ) then raise exception 'Thao tác này đã được khôi phục'; end if;

  v_details := coalesce(v_log.details,'{}'::jsonb);
  if v_log.action in ('LOCK_ACCOUNT','UNLOCK_ACCOUNT') then
    if v_log.target_type<>'ACCOUNT' or v_log.target_id is null
      or jsonb_typeof(v_details->'account_locked') is distinct from 'boolean' then
      raise exception 'Nhật ký không có đủ thông tin để khôi phục thao tác';
    end if;
    v_state := (v_details->>'account_locked')::boolean;
    select account_locked,role::text into v_current_state,v_current_role
    from public.profiles where id=v_log.target_id for update;
    if not found then raise exception 'Không tìm thấy tài khoản'; end if;
    if v_current_role='ADMIN' then raise exception 'Không thể khôi phục trạng thái khóa của quản trị viên'; end if;
    if v_current_state is distinct from v_state then
      raise exception 'Trạng thái tài khoản đã thay đổi sau thao tác này';
    end if;
    if exists(
      select 1 from public.admin_audit_logs
      where target_type='ACCOUNT' and target_id=v_log.target_id
        and action in ('LOCK_ACCOUNT','UNLOCK_ACCOUNT')
        and result='SUCCESS' and created_at>v_log.created_at
    ) then raise exception 'Tài khoản đã được khóa hoặc mở khóa sau thao tác này'; end if;
    update auth.users
    set banned_until=case when not v_state then now()+interval '876000 hours' else null end,
        updated_at=now()
    where id=v_log.target_id;
    if not found then raise exception 'Không tìm thấy tài khoản xác thực'; end if;
    update public.profiles
    set account_locked=not v_state,updated_at=now()
    where id=v_log.target_id;
  elsif v_log.action='CHANGE_ACCOUNT_ROLE' then
    v_old_role := v_details->>'old_role';
    v_new_role := v_details->>'new_role';
    if v_log.target_type<>'ACCOUNT' or v_log.target_id is null
      or v_old_role is null or v_old_role not in ('TEACHER','STUDENT')
      or v_new_role is null or v_new_role not in ('TEACHER','STUDENT') then
      raise exception 'Nhật ký không có đủ thông tin để khôi phục thao tác';
    end if;
    select role::text into v_current_role from public.profiles where id=v_log.target_id for update;
    if not found then raise exception 'Không tìm thấy tài khoản'; end if;
    if v_current_role is distinct from v_new_role then
      raise exception 'Vai trò tài khoản đã thay đổi sau thao tác này';
    end if;
    if exists(
      select 1 from public.admin_audit_logs
      where target_type='ACCOUNT' and target_id=v_log.target_id
        and action='CHANGE_ACCOUNT_ROLE'
        and result='SUCCESS' and created_at>v_log.created_at
    ) then raise exception 'Vai trò tài khoản đã được thay đổi sau thao tác này'; end if;
    update public.profiles set role=v_old_role::public.app_role,updated_at=now() where id=v_log.target_id;
  elsif v_log.action in ('LOCK_CLASS','UNLOCK_CLASS') then
    if v_log.target_type<>'CLASS' or v_log.target_id is null
      or jsonb_typeof(v_details->'locked') is distinct from 'boolean' then
      raise exception 'Nhật ký không có đủ thông tin để khôi phục thao tác';
    end if;
    v_state := (v_details->>'locked')::boolean;
    select admin_locked,name into v_current_state,v_class_name from public.classes where id=v_log.target_id for update;
    if not found then raise exception 'Không tìm thấy lớp học'; end if;
    if v_current_state is distinct from v_state then
      raise exception 'Trạng thái lớp đã thay đổi sau thao tác này';
    end if;
    if exists(
      select 1 from public.admin_audit_logs
      where target_type='CLASS' and target_id=v_log.target_id
        and action in ('LOCK_CLASS','UNLOCK_CLASS')
        and result='SUCCESS' and created_at>v_log.created_at
    ) then raise exception 'Lớp đã được khóa hoặc mở khóa sau thao tác này'; end if;
    update public.classes set admin_locked=not v_state,updated_at=now() where id=v_log.target_id;
  elsif v_log.action='TRANSFER_CLASS' then
    begin
      v_old_owner_id := (v_details->>'old_owner_id')::uuid;
      v_new_owner_id := (v_details->>'new_owner_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'Nhật ký không có đủ thông tin để khôi phục thao tác';
    end;
    if v_log.target_type<>'CLASS' or v_log.target_id is null
      or not (v_details ? 'old_owner_id') or v_new_owner_id is null then
      raise exception 'Nhật ký không có đủ thông tin để khôi phục thao tác';
    end if;
    select name into v_class_name from public.classes
    where id=v_log.target_id and owner_teacher_id=v_new_owner_id for update;
    if not found then raise exception 'Chủ sở hữu lớp đã thay đổi hoặc lớp không còn tồn tại'; end if;
    if exists(
      select 1 from public.admin_audit_logs
      where target_type='CLASS' and target_id=v_log.target_id
        and action='TRANSFER_CLASS'
        and result='SUCCESS' and created_at>v_log.created_at
    ) then raise exception 'Lớp đã được chuyển sau thao tác này'; end if;
    if v_old_owner_id is not null
      and not exists(select 1 from public.profiles where id=v_old_owner_id and role='TEACHER') then
      raise exception 'Không thể trả lớp về giáo viên cũ';
    end if;
    update public.classes set owner_teacher_id=v_old_owner_id,updated_at=now() where id=v_log.target_id;
  else
    raise exception 'Thao tác này không thể khôi phục';
  end if;

  perform public.admin_audit(
    'RESTORE_ADMIN_ACTION',v_log.target_type,v_log.target_id,v_log.target_label,'SUCCESS',
    jsonb_build_object('restored_log_id',v_log.id,'restored_action',v_log.action)
  );
end
$$;

revoke all on function public.admin_restore_audit_log(uuid) from public,anon,authenticated;
grant execute on function public.admin_restore_audit_log(uuid) to authenticated;
grant execute on function public.admin_transfer_class(uuid,uuid) to authenticated;

notify pgrst, 'reload schema';
