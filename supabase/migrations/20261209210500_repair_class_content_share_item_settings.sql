begin;

create table if not exists public.class_content_share_item_settings (
  share_id uuid not null references public.class_content_shares(id) on delete cascade,
  item_type text not null check(item_type in ('TOPIC','LESSON','ASSIGNMENT','QUESTION')),
  source_id uuid not null,
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key(share_id,item_type,source_id)
);

alter table public.class_content_share_item_settings enable row level security;

drop policy if exists class_content_share_item_settings_read on public.class_content_share_item_settings;
create policy class_content_share_item_settings_read on public.class_content_share_item_settings
  for select to authenticated using(exists(
    select 1 from public.class_content_shares s
    where s.id=share_id and public.can_manage_class(s.source_class_id)
  ));

revoke all on public.class_content_share_item_settings from anon,authenticated;
grant select on public.class_content_share_item_settings to authenticated;

create or replace function public.class_content_share_item_enabled(p_share uuid,p_type text,p_source uuid,p_default boolean)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce((
    select i.enabled from public.class_content_share_item_settings i
    where i.share_id=p_share and i.item_type=p_type and i.source_id=p_source
  ),p_default)
$$;

revoke all on function public.class_content_share_item_enabled(uuid,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.class_content_share_item_enabled(uuid,text,uuid,boolean) to authenticated;

create or replace function public.set_class_content_share_item(
  p_share uuid,p_item_type text,p_item_id uuid,p_enabled boolean
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_share public.class_content_shares%rowtype;
  v_belongs boolean:=false;
  v_category_enabled boolean:=false;
begin
  if auth.uid() is null or public.current_app_role()<>'TEACHER' then raise exception 'Only teachers can share class content'; end if;
  select s.* into v_share
  from public.class_content_shares s
  join public.classes source_class on source_class.id=s.source_class_id
  join public.classes target_class on target_class.id=s.target_class_id
  where s.id=p_share and source_class.owner_teacher_id=auth.uid()
    and target_class.owner_teacher_id=auth.uid()
    and source_class.grade is not null and source_class.grade=target_class.grade
    and source_class.deleted_at is null and target_class.deleted_at is null;
  if not found then raise exception 'Sharing is unavailable for these classes'; end if;

  case p_item_type
    when 'TOPIC' then
      v_category_enabled:=v_share.share_learning_folder;
      select exists(select 1 from public.course_topics where id=p_item_id and course_id=v_share.source_course_id) into v_belongs;
    when 'LESSON' then
      v_category_enabled:=v_share.share_learning_folder;
      select exists(select 1 from public.lessons where id=p_item_id and course_id=v_share.source_course_id) into v_belongs;
    when 'ASSIGNMENT' then
      v_category_enabled:=v_share.share_assignments;
      select exists(select 1 from public.assignments where id=p_item_id and course_id=v_share.source_course_id) into v_belongs;
    when 'QUESTION' then
      v_category_enabled:=v_share.share_questions;
      select exists(select 1 from public.questions where id=p_item_id and course_id=v_share.source_course_id) into v_belongs;
    else raise exception 'Unsupported share item type';
  end case;
  if not v_belongs then raise exception 'Share item is not in the source class'; end if;
  if p_enabled and (not v_share.enabled or not v_category_enabled) then
    raise exception 'Enable sharing for this category first';
  end if;
  if p_enabled and p_item_type='LESSON' and not exists(
    select 1 from public.lessons l
    join public.class_content_share_items topic_map
      on topic_map.share_id=p_share and topic_map.item_type='TOPIC' and topic_map.source_id=l.topic_id
    where l.id=p_item_id
  ) then
    raise exception 'Enable sharing for the lesson topic first';
  end if;

  insert into public.class_content_share_item_settings(share_id,item_type,source_id,enabled,updated_at)
  values(p_share,p_item_type,p_item_id,p_enabled,now())
  on conflict(share_id,item_type,source_id) do update set enabled=excluded.enabled,updated_at=now();

  if not p_enabled then return; end if;

  perform set_config('app.class_content_sync','off',true);
  if p_item_type='TOPIC' then
    update public.course_topics set title=title where id=p_item_id;
  elsif p_item_type='LESSON' then
    update public.lessons set title=title where id=p_item_id;
    update public.learning_objectives set code=code where lesson_id=p_item_id;
    update public.resources set file_name=file_name where lesson_id=p_item_id;
  elsif p_item_type='ASSIGNMENT' then
    update public.assignments set title=title where id=p_item_id;
  elsif p_item_type='QUESTION' then
    update public.questions set content=content where id=p_item_id;
  end if;
  perform set_config('app.class_content_sync','off',true);
end $$;

revoke all on function public.set_class_content_share_item(uuid,text,uuid,boolean) from public,anon;
grant execute on function public.set_class_content_share_item(uuid,text,uuid,boolean) to authenticated;

notify pgrst, 'reload schema';

commit;
