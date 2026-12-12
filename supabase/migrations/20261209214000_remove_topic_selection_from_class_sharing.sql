begin;

delete from public.class_content_share_item_settings
where item_type='TOPIC';

create or replace function public.class_content_share_item_enabled(p_share uuid,p_type text,p_source uuid,p_default boolean)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select case
    when p_type='TOPIC' then exists(
      select 1 from public.class_content_share_items i
      where i.share_id=p_share and i.item_type='TOPIC' and i.source_id=p_source
    )
    else coalesce((
      select i.enabled from public.class_content_share_item_settings i
      where i.share_id=p_share and i.item_type=p_type and i.source_id=p_source
    ),p_default)
  end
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
  v_lesson public.lessons%rowtype;
  v_topic public.course_topics%rowtype;
  v_topic_target uuid;
begin
  if auth.uid() is null or public.current_app_role()<>'TEACHER' then
    raise exception 'Only teachers can share class content';
  end if;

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
    when 'TOPIC' then raise exception 'Topics are shared automatically by their selected lessons';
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

  insert into public.class_content_share_item_settings(share_id,item_type,source_id,enabled,updated_at)
  values(p_share,p_item_type,p_item_id,p_enabled,now())
  on conflict(share_id,item_type,source_id) do update set enabled=excluded.enabled,updated_at=now();

  if not p_enabled then return; end if;

  perform set_config('app.class_content_sync','off',true);
  if p_item_type='LESSON' then
    select l.* into v_lesson
    from public.lessons l
    where l.id=p_item_id;

    if v_lesson.topic_id is not null then
      v_topic_target:=public.class_content_share_target(p_share,'TOPIC',v_lesson.topic_id);
      if v_topic_target is null then
        select t.* into v_topic
        from public.course_topics t
        where t.id=v_lesson.topic_id;
        if found then
          v_topic_target:=gen_random_uuid();
          insert into public.class_content_share_items(share_id,item_type,source_id,target_id)
          values(p_share,'TOPIC',v_lesson.topic_id,v_topic_target);
          insert into public.course_topics(id,course_id,title,description,display_order,status,created_at,deleted_at)
          values(v_topic_target,v_share.target_course_id,v_topic.title,coalesce(v_topic.description,''),
            coalesce(v_topic.display_order,0),v_topic.status,coalesce(v_topic.created_at,now()),v_topic.deleted_at)
          on conflict(id) do update set title=excluded.title,description=excluded.description,
            display_order=excluded.display_order,status=excluded.status,deleted_at=excluded.deleted_at;
        end if;
      end if;
    end if;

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
