begin;

create or replace function public.sync_shared_question_for_class_content()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_share record;
  v_source jsonb;
  v_target_id uuid;
  v_should_sync boolean;
begin
  if coalesce(current_setting('app.class_content_sync',true),'')='on' then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;

  v_source:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;

  for v_share in
    select s.*
    from public.class_content_shares s
    where s.source_course_id=(v_source->>'course_id')::uuid
      and s.enabled
  loop
    v_should_sync:=(
      (v_share.share_questions and public.class_content_share_item_enabled(v_share.id,'QUESTION',(v_source->>'id')::uuid,true))
      or (
        v_share.share_assignments
        and exists (
          select 1
          from public.assignment_questions aq
          join public.assignments a on a.id=aq.assignment_id
          where aq.question_id=(v_source->>'id')::uuid
            and a.course_id=v_share.source_course_id
            and public.class_content_share_item_enabled(v_share.id,'ASSIGNMENT',a.id,true)
        )
      )
    );

    if not v_should_sync then continue; end if;

    if tg_op='DELETE' then
      v_target_id:=public.class_content_share_target(v_share.id,'QUESTION',(v_source->>'id')::uuid);
      if v_target_id is not null then
        perform set_config('app.class_content_sync','on',true);
        delete from public.questions where id=v_target_id;
        perform set_config('app.class_content_sync','off',true);
        delete from public.class_content_share_items
        where share_id=v_share.id and item_type='QUESTION' and source_id=(v_source->>'id')::uuid;
      end if;
      continue;
    end if;

    v_target_id:=public.class_content_share_target(v_share.id,'QUESTION',(v_source->>'id')::uuid);
    if v_target_id is null then
      v_target_id:=gen_random_uuid();
      insert into public.class_content_share_items(share_id,item_type,source_id,target_id)
      values(v_share.id,'QUESTION',(v_source->>'id')::uuid,v_target_id);
    end if;

    perform set_config('app.class_content_sync','on',true);
    insert into public.questions(
      id,course_id,content,kind,options,correct_answer,explain,difficulty,bloom_level,
      media,source_type,source_file_name,imported_at,created_by,deleted_at
    )
    values(
      v_target_id,v_share.target_course_id,v_source->>'content',v_source->>'kind',
      coalesce(v_source->'options','[]'::jsonb),
      case when v_source->>'correct_answer' is null then null else v_source->'correct_answer' end,
      v_source->>'explain',coalesce(v_source->>'difficulty','MEDIUM'),v_source->>'bloom_level',
      public.class_content_share_question_media(v_share.id,(v_source->>'id')::uuid,coalesce(v_source->'media','[]'::jsonb)),
      coalesce(v_source->>'source_type','IMPORTED'),v_source->>'source_file_name',
      (v_source->>'imported_at')::timestamptz,auth.uid(),(v_source->>'deleted_at')::timestamptz
    )
    on conflict(id) do update set
      content=excluded.content,
      kind=excluded.kind,
      options=excluded.options,
      correct_answer=excluded.correct_answer,
      explain=excluded.explain,
      difficulty=excluded.difficulty,
      bloom_level=excluded.bloom_level,
      media=excluded.media,
      source_type=excluded.source_type,
      source_file_name=excluded.source_file_name,
      imported_at=excluded.imported_at,
      deleted_at=excluded.deleted_at;
    perform set_config('app.class_content_sync','off',true);
  end loop;

  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists share_questions on public.questions;
create trigger share_questions
  after insert or update or delete on public.questions
  for each row execute function public.sync_shared_question_for_class_content();

revoke all on function public.sync_shared_question_for_class_content() from public,anon,authenticated;
notify pgrst, 'reload schema';

commit;
