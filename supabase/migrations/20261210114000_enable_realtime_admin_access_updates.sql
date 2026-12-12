-- Send account and class access changes to active sessions without requiring a page reload.
do $$
declare
  v_table text;
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    foreach v_table in array array['profiles','classes','class_members'] loop
      if not exists(
        select 1
        from pg_publication_tables pt
        where pt.pubname='supabase_realtime'
          and pt.schemaname='public'
          and pt.tablename=v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I',v_table);
      end if;
    end loop;
  end if;
end $$;

drop policy if exists educmind_receive_own_access_broadcasts on realtime.messages;
create policy educmind_receive_own_access_broadcasts
  on realtime.messages for select to authenticated
  using (realtime.topic() = 'educmind-access:' || auth.uid()::text);

create or replace function public.broadcast_class_access_change()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_class_id uuid;
  v_old_owner_id uuid;
  v_new_owner_id uuid;
  v_user_id uuid;
begin
  if tg_op='DELETE' then
    v_class_id := old.id;
    v_old_owner_id := old.owner_teacher_id;
  else
    v_class_id := new.id;
    if tg_op='UPDATE' then v_old_owner_id := old.owner_teacher_id; end if;
    v_new_owner_id := new.owner_teacher_id;
  end if;

  for v_user_id in
    select distinct recipient_id
    from (
      select v_old_owner_id as recipient_id
      union all select v_new_owner_id
      union all select cm.student_id from public.class_members cm where cm.class_id=v_class_id
    ) recipients
    where recipient_id is not null
  loop
    perform realtime.send(
      jsonb_build_object('class_id',v_class_id,'operation',tg_op),
      'class_access_changed',
      'educmind-access:' || v_user_id::text,
      true
    );
  end loop;

  if tg_op='DELETE' then return old; end if;
  return new;
end
$$;

create or replace function public.broadcast_class_member_access_change()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_class_id uuid;
  v_student_id uuid;
  v_old_student_id uuid;
  v_owner_id uuid;
  v_old_owner_id uuid;
  v_user_id uuid;
begin
  if tg_op='DELETE' then
    v_class_id := old.class_id;
    v_student_id := old.student_id;
    v_old_student_id := old.student_id;
  else
    v_class_id := new.class_id;
    v_student_id := new.student_id;
    if tg_op='UPDATE' then
      v_old_student_id := old.student_id;
      select c.owner_teacher_id into v_old_owner_id from public.classes c where c.id=old.class_id;
    end if;
  end if;
  select c.owner_teacher_id into v_owner_id from public.classes c where c.id=v_class_id;

  for v_user_id in
    select distinct recipient_id
    from (
      select v_old_owner_id as recipient_id
      union all select v_owner_id
      union all select v_student_id
      union all select v_old_student_id
    ) recipients
    where recipient_id is not null
  loop
    perform realtime.send(
      jsonb_build_object('class_id',v_class_id,'operation',tg_op),
      'class_access_changed',
      'educmind-access:' || v_user_id::text,
      true
    );
  end loop;

  if tg_op='DELETE' then return old; end if;
  return new;
end
$$;

drop trigger if exists classes_broadcast_access_change on public.classes;
create trigger classes_broadcast_access_change
  before insert or update or delete on public.classes
  for each row execute function public.broadcast_class_access_change();

drop trigger if exists class_members_broadcast_access_change on public.class_members;
create trigger class_members_broadcast_access_change
  before insert or update or delete on public.class_members
  for each row execute function public.broadcast_class_member_access_change();

revoke all on function public.broadcast_class_access_change() from public,anon,authenticated;
revoke all on function public.broadcast_class_member_access_change() from public,anon,authenticated;
