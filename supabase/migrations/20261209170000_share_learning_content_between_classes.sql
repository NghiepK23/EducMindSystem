begin;

create table public.class_content_shares (
  id uuid primary key default gen_random_uuid(),
  source_class_id uuid not null references public.classes(id) on delete cascade,
  target_class_id uuid not null references public.classes(id) on delete cascade,
  source_course_id uuid not null references public.courses(id) on delete cascade,
  target_course_id uuid not null references public.courses(id) on delete cascade,
  enabled boolean not null default false,
  share_learning_folder boolean not null default false,
  share_assignments boolean not null default false,
  share_questions boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(source_class_id,target_class_id),
  check(source_class_id<>target_class_id)
);

create table public.class_content_share_items (
  share_id uuid not null references public.class_content_shares(id) on delete cascade,
  item_type text not null check(item_type in ('TOPIC','LESSON','OBJECTIVE','RESOURCE','ASSIGNMENT','QUESTION')),
  source_id uuid not null,
  target_id uuid not null,
  primary key(share_id,item_type,source_id),
  unique(share_id,item_type,target_id)
);

create table public.class_content_share_item_settings (
  share_id uuid not null references public.class_content_shares(id) on delete cascade,
  item_type text not null check(item_type in ('TOPIC','LESSON','ASSIGNMENT','QUESTION')),
  source_id uuid not null,
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key(share_id,item_type,source_id)
);

alter table public.class_content_shares enable row level security;
alter table public.class_content_share_items enable row level security;
alter table public.class_content_share_item_settings enable row level security;
create policy class_content_shares_read on public.class_content_shares
  for select to authenticated using(public.can_manage_class(source_class_id));
create policy class_content_share_items_read on public.class_content_share_items
  for select to authenticated using(exists(
    select 1 from public.class_content_shares s
    where s.id=share_id and public.can_manage_class(s.source_class_id)
  ));
create policy class_content_share_item_settings_read on public.class_content_share_item_settings
  for select to authenticated using(exists(
    select 1 from public.class_content_shares s
    where s.id=share_id and public.can_manage_class(s.source_class_id)
  ));
revoke all on public.class_content_shares,public.class_content_share_items,public.class_content_share_item_settings from anon,authenticated;
grant select on public.class_content_shares,public.class_content_share_items,public.class_content_share_item_settings to authenticated;

create or replace function public.class_content_share_target(p_share uuid,p_type text,p_source uuid)
returns uuid
language sql stable security definer set search_path=public,pg_temp as $$
  select i.target_id from public.class_content_share_items i
  where i.share_id=p_share and i.item_type=p_type and i.source_id=p_source
$$;

create or replace function public.class_content_share_item_enabled(p_share uuid,p_type text,p_source uuid,p_default boolean)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce((
    select i.enabled from public.class_content_share_item_settings i
    where i.share_id=p_share and i.item_type=p_type and i.source_id=p_source
  ),p_default)
$$;

create or replace function public.class_content_share_question_media(p_share uuid,p_question uuid,p_media jsonb)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_target_question uuid;
  v_class uuid;
  v_result jsonb;
begin
  v_target_question:=public.class_content_share_target(p_share,'QUESTION',p_question);
  select target_class_id into v_class from public.class_content_shares where id=p_share;
  select coalesce(jsonb_agg(
    case when asset.value->>'storage_path' is null then asset.value
      else jsonb_set(asset.value,'{storage_path}',to_jsonb(
        v_class::text||'/share-'||p_share::text||'/question-'||v_target_question::text||'/'||
        asset.ordinality::text||'-'||
        regexp_replace(split_part(asset.value->>'storage_path','/',array_length(string_to_array(asset.value->>'storage_path','/'),1)),'[^A-Za-z0-9._-]','-','g')
      ),true)
    end order by asset.ordinality
  ),'[]'::jsonb) into v_result
  from jsonb_array_elements(coalesce(p_media,'[]'::jsonb)) with ordinality as asset(value,ordinality);
  return v_result;
end $$;

create or replace function public.sync_class_content_share_row()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_question jsonb;
  v_course uuid;
  v_item_type text;
  v_target_id uuid;
  v_target_course uuid;
  v_share record;
  v_topic uuid;
  v_lesson uuid;
  v_enabled boolean;
begin
  if current_setting('app.class_content_sync',true)='on' then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  v_old:=case when tg_op='DELETE' then to_jsonb(old) else null end;
  v_new:=case when tg_op='DELETE' then null else to_jsonb(new) end;
  v_row:=coalesce(v_new,v_old);
  v_course:=nullif(v_row->>'course_id','')::uuid;
  if tg_table_name='learning_objectives' then
    select c.id into v_course from public.lessons l join public.courses c on c.id=l.course_id
    where l.id=(v_row->>'lesson_id')::uuid;
  end if;
  if tg_table_name='assignment_questions' then
    select a.course_id into v_course from public.assignments a where a.id=(v_row->>'assignment_id')::uuid;
  elsif tg_table_name='assignment_objectives' then
    select a.course_id into v_course from public.assignments a where a.id=(v_row->>'assignment_id')::uuid;
  elsif tg_table_name='question_objectives' then
    select q.course_id into v_course from public.questions q where q.id=(v_row->>'question_id')::uuid;
  end if;
  if v_course is null then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;

  for v_share in
    select s.* from public.class_content_shares s
    where s.source_course_id=v_course and s.enabled
  loop
    perform set_config('app.class_content_sync','on',true);
    if tg_table_name='course_topics' and v_share.share_learning_folder
       and public.class_content_share_item_enabled(v_share.id,'TOPIC',(v_row->>'id')::uuid,true) then
      v_item_type:='TOPIC';
      if tg_op='DELETE' then
        v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_old->>'id')::uuid);
        if v_target_id is not null then delete from public.course_topics where id=v_target_id; end if;
        delete from public.class_content_share_items where share_id=v_share.id and item_type=v_item_type and source_id=(v_old->>'id')::uuid;
      else
        v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_new->>'id')::uuid);
        if v_target_id is null then v_target_id:=gen_random_uuid(); insert into public.class_content_share_items values(v_share.id,v_item_type,(v_new->>'id')::uuid,v_target_id); end if;
        insert into public.course_topics(id,course_id,title,description,display_order,status,created_at,deleted_at)
        values(v_target_id,v_share.target_course_id,v_new->>'title',coalesce(v_new->>'description',''),coalesce((v_new->>'display_order')::integer,0),(v_new->>'status')::public.publish_status,coalesce((v_new->>'created_at')::timestamptz,now()),(v_new->>'deleted_at')::timestamptz)
        on conflict(id) do update set title=excluded.title,description=excluded.description,display_order=excluded.display_order,status=excluded.status,deleted_at=excluded.deleted_at;
      end if;
    elsif tg_table_name='lessons' and v_share.share_learning_folder
       and public.class_content_share_item_enabled(v_share.id,'LESSON',(v_row->>'id')::uuid,true) then
      v_item_type:='LESSON';
      if tg_op='DELETE' then
        v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_old->>'id')::uuid);
        if v_target_id is not null then delete from public.lessons where id=v_target_id; end if;
        delete from public.class_content_share_items where share_id=v_share.id and item_type=v_item_type and source_id=(v_old->>'id')::uuid;
      else
        v_topic:=public.class_content_share_target(v_share.id,'TOPIC',(v_new->>'topic_id')::uuid);
        if v_topic is not null then
          v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_new->>'id')::uuid);
          if v_target_id is null then v_target_id:=gen_random_uuid(); insert into public.class_content_share_items values(v_share.id,v_item_type,(v_new->>'id')::uuid,v_target_id); end if;
          insert into public.lessons(id,course_id,topic_id,title,description,status,display_order,created_at,deleted_at)
          values(v_target_id,v_share.target_course_id,v_topic,v_new->>'title',coalesce(v_new->>'description',''),(v_new->>'status')::public.publish_status,coalesce((v_new->>'display_order')::integer,0),coalesce((v_new->>'created_at')::timestamptz,now()),(v_new->>'deleted_at')::timestamptz)
          on conflict(id) do update set topic_id=excluded.topic_id,title=excluded.title,description=excluded.description,status=excluded.status,display_order=excluded.display_order,deleted_at=excluded.deleted_at;
        end if;
      end if;
    elsif tg_table_name='learning_objectives' and v_share.share_learning_folder
       and public.class_content_share_item_enabled(v_share.id,'LESSON',(v_row->>'lesson_id')::uuid,true) then
      v_item_type:='OBJECTIVE';
      if tg_op='DELETE' then
        v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_old->>'id')::uuid);
        if v_target_id is not null then delete from public.learning_objectives where id=v_target_id; end if;
        delete from public.class_content_share_items where share_id=v_share.id and item_type=v_item_type and source_id=(v_old->>'id')::uuid;
      else
        v_lesson:=public.class_content_share_target(v_share.id,'LESSON',(v_new->>'lesson_id')::uuid);
        if v_lesson is not null then
          v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_new->>'id')::uuid);
          if v_target_id is null then v_target_id:=gen_random_uuid(); insert into public.class_content_share_items values(v_share.id,v_item_type,(v_new->>'id')::uuid,v_target_id); end if;
          insert into public.learning_objectives(id,lesson_id,code,description)
          values(v_target_id,v_lesson,v_new->>'code',v_new->>'description')
          on conflict(id) do update set lesson_id=excluded.lesson_id,code=excluded.code,description=excluded.description;
        end if;
      end if;
    elsif tg_table_name='resources' and v_share.share_learning_folder
       and (v_row->>'lesson_id' is null or public.class_content_share_item_enabled(v_share.id,'LESSON',(v_row->>'lesson_id')::uuid,true)) then
      v_item_type:='RESOURCE';
      if tg_op='DELETE' then
        v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_old->>'id')::uuid);
        if v_target_id is not null then delete from public.resources where id=v_target_id; end if;
        delete from public.class_content_share_items where share_id=v_share.id and item_type=v_item_type and source_id=(v_old->>'id')::uuid;
      else
        v_lesson:=case when v_new->>'lesson_id' is null then null else public.class_content_share_target(v_share.id,'LESSON',(v_new->>'lesson_id')::uuid) end;
        v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_new->>'id')::uuid);
        if v_target_id is null then v_target_id:=gen_random_uuid(); insert into public.class_content_share_items values(v_share.id,v_item_type,(v_new->>'id')::uuid,v_target_id); end if;
        v_target_course:=v_share.target_course_id;
        insert into public.resources(id,course_id,lesson_id,kind,url,file_name,storage_path,file_size_bytes,mime_type,uploaded_by,created_at,deleted_at)
        values(v_target_id,v_target_course,v_lesson,coalesce(v_new->>'kind','FILE'),v_new->>'url',v_new->>'file_name',
          case when v_new->>'storage_path' is null then null else v_share.target_class_id::text||'/share-'||v_share.id::text||'/'||v_target_id::text||'/'||regexp_replace(v_new->>'file_name','[^A-Za-z0-9._-]','-','g') end,
          nullif(v_new->>'file_size_bytes','')::bigint,v_new->>'mime_type',auth.uid(),coalesce((v_new->>'created_at')::timestamptz,now()),(v_new->>'deleted_at')::timestamptz)
        on conflict(id) do update set lesson_id=excluded.lesson_id,kind=excluded.kind,url=excluded.url,file_name=excluded.file_name,storage_path=excluded.storage_path,file_size_bytes=excluded.file_size_bytes,mime_type=excluded.mime_type,deleted_at=excluded.deleted_at;
      end if;
    elsif tg_table_name='questions' and (
      (v_share.share_questions and public.class_content_share_item_enabled(v_share.id,'QUESTION',(v_row->>'id')::uuid,true))
      or (v_share.share_assignments and exists(
        select 1 from public.assignment_questions aq join public.assignments a on a.id=aq.assignment_id
        where aq.question_id=(v_row->>'id')::uuid and a.course_id=v_course
          and public.class_content_share_item_enabled(v_share.id,'ASSIGNMENT',a.id,true)
      ))
    ) then
      v_item_type:='QUESTION';
      if tg_op='DELETE' then
        v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_old->>'id')::uuid);
        if v_target_id is not null then delete from public.questions where id=v_target_id; end if;
        delete from public.class_content_share_items where share_id=v_share.id and item_type=v_item_type and source_id=(v_old->>'id')::uuid;
      else
        v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_new->>'id')::uuid);
        if v_target_id is null then v_target_id:=gen_random_uuid(); insert into public.class_content_share_items values(v_share.id,v_item_type,(v_new->>'id')::uuid,v_target_id); end if;
        insert into public.questions(id,course_id,content,kind,options,correct_answer,explain,difficulty,bloom_level,media,source_type,source_file_name,imported_at,created_by,deleted_at)
        values(v_target_id,v_share.target_course_id,v_new->>'content',v_new->>'kind',coalesce(v_new->'options','[]'::jsonb),case when v_new->>'correct_answer' is null then null else v_new->'correct_answer' end,v_new->>'explain',coalesce(v_new->>'difficulty','MEDIUM'),v_new->>'bloom_level',public.class_content_share_question_media(v_share.id,(v_new->>'id')::uuid,coalesce(v_new->'media','[]'::jsonb)),coalesce(v_new->>'source_type','IMPORTED'),v_new->>'source_file_name',(v_new->>'imported_at')::timestamptz,auth.uid(),(v_new->>'deleted_at')::timestamptz)
        on conflict(id) do update set content=excluded.content,kind=excluded.kind,options=excluded.options,correct_answer=excluded.correct_answer,explain=excluded.explain,difficulty=excluded.difficulty,bloom_level=excluded.bloom_level,media=excluded.media,source_type=excluded.source_type,source_file_name=excluded.source_file_name,imported_at=excluded.imported_at,deleted_at=excluded.deleted_at;
      end if;
    elsif tg_table_name='assignments' and v_share.share_assignments
       and public.class_content_share_item_enabled(v_share.id,'ASSIGNMENT',(v_row->>'id')::uuid,true) then
      v_item_type:='ASSIGNMENT';
      if tg_op='DELETE' then
        v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_old->>'id')::uuid);
        if v_target_id is not null then delete from public.assignments where id=v_target_id; end if;
        delete from public.class_content_share_items where share_id=v_share.id and item_type=v_item_type and source_id=(v_old->>'id')::uuid;
      else
        v_topic:=case when v_new->>'topic_id' is null then null else public.class_content_share_target(v_share.id,'TOPIC',(v_new->>'topic_id')::uuid) end;
        v_lesson:=case when v_new->>'lesson_id' is null then null else public.class_content_share_target(v_share.id,'LESSON',(v_new->>'lesson_id')::uuid) end;
        v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_new->>'id')::uuid);
        if v_target_id is null then v_target_id:=gen_random_uuid(); insert into public.class_content_share_items values(v_share.id,v_item_type,(v_new->>'id')::uuid,v_target_id); end if;
        insert into public.assignments(id,course_id,topic_id,lesson_id,title,description,due_at,allow_late,late_close_at,max_score,max_attempts,status,created_by,created_at,deleted_at,unlock_mastery_threshold,post_deadline_attempts)
        values(v_target_id,v_share.target_course_id,v_topic,v_lesson,v_new->>'title',coalesce(v_new->>'description',''),(v_new->>'due_at')::timestamptz,coalesce((v_new->>'allow_late')::boolean,false),(v_new->>'late_close_at')::timestamptz,coalesce((v_new->>'max_score')::numeric,100),coalesce((v_new->>'max_attempts')::integer,1),case when (v_new->>'status')='PUBLISHED' and coalesce(trim(v_new->>'description'),'')='' then 'DRAFT'::public.publish_status else (v_new->>'status')::public.publish_status end,auth.uid(),coalesce((v_new->>'created_at')::timestamptz,now()),(v_new->>'deleted_at')::timestamptz,(v_new->>'unlock_mastery_threshold')::numeric,coalesce((v_new->>'post_deadline_attempts')::integer,0))
        on conflict(id) do update set topic_id=excluded.topic_id,lesson_id=excluded.lesson_id,title=excluded.title,description=excluded.description,due_at=excluded.due_at,allow_late=excluded.allow_late,late_close_at=excluded.late_close_at,max_score=excluded.max_score,max_attempts=excluded.max_attempts,status=case when excluded.status='PUBLISHED' and coalesce(trim(excluded.description),'')='' and not exists(select 1 from public.assignment_questions aq where aq.assignment_id=excluded.id) then 'DRAFT'::public.publish_status else excluded.status end,deleted_at=excluded.deleted_at,unlock_mastery_threshold=excluded.unlock_mastery_threshold,post_deadline_attempts=excluded.post_deadline_attempts;
      end if;
    elsif tg_table_name in ('assignment_questions','assignment_objectives','question_objectives') then
      if tg_table_name='assignment_questions' then
        v_item_type:='ASSIGNMENT';
        v_lesson:=public.class_content_share_target(v_share.id,'QUESTION',(v_row->>'question_id')::uuid);
        if v_share.share_assignments and v_lesson is null then
          select to_jsonb(q) into v_question from public.questions q where q.id=(v_row->>'question_id')::uuid;
          if v_question is not null then
            v_lesson:=gen_random_uuid();
            insert into public.class_content_share_items values(v_share.id,'QUESTION',(v_row->>'question_id')::uuid,v_lesson);
            insert into public.questions(id,course_id,content,kind,options,correct_answer,explain,difficulty,bloom_level,media,source_type,source_file_name,imported_at,created_by,deleted_at)
            values(v_lesson,v_share.target_course_id,v_question->>'content',v_question->>'kind',coalesce((v_question->>'options')::jsonb,'[]'::jsonb),(v_question->>'correct_answer')::jsonb,v_question->>'explain',coalesce(v_question->>'difficulty','MEDIUM'),v_question->>'bloom_level',public.class_content_share_question_media(v_share.id,(v_question->>'id')::uuid,coalesce((v_question->>'media')::jsonb,'[]'::jsonb)),coalesce(v_question->>'source_type','IMPORTED'),v_question->>'source_file_name',(v_question->>'imported_at')::timestamptz,auth.uid(),(v_question->>'deleted_at')::timestamptz);
          end if;
        end if;
        v_target_id:=public.class_content_share_target(v_share.id,v_item_type,(v_row->>'assignment_id')::uuid);
        v_enabled:=v_share.share_assignments
          and public.class_content_share_item_enabled(v_share.id,'ASSIGNMENT',(v_row->>'assignment_id')::uuid,true)
          and v_target_id is not null and v_lesson is not null;
        if v_enabled then
          if tg_op='DELETE' then
            delete from public.assignment_questions where assignment_id=v_target_id and question_id=v_lesson;
            if not v_share.share_questions and not exists(
              select 1 from public.assignment_questions aq
              join public.assignments a on a.id=aq.assignment_id
              where aq.question_id=(v_row->>'question_id')::uuid and a.course_id=v_course
            ) then
              delete from public.questions where id=v_lesson;
              delete from public.class_content_share_items
              where share_id=v_share.id and item_type='QUESTION' and source_id=(v_row->>'question_id')::uuid;
            end if;
          else insert into public.assignment_questions(assignment_id,question_id,display_order,weight)
            values(v_target_id,v_lesson,coalesce((v_new->>'display_order')::integer,0),coalesce((v_new->>'weight')::numeric,1))
            on conflict(assignment_id,question_id) do update set display_order=excluded.display_order,weight=excluded.weight;
          end if;
          update public.assignments target_assignment
          set status=source_assignment.status
          from public.assignments source_assignment
          where source_assignment.id=(v_row->>'assignment_id')::uuid
            and target_assignment.id=v_target_id
            and (source_assignment.status<>'PUBLISHED' or coalesce(trim(source_assignment.description),'')<>'' or exists(
              select 1 from public.assignment_questions aq where aq.assignment_id=v_target_id
            ));
        end if;
      elsif tg_table_name='assignment_objectives' then
        v_target_id:=public.class_content_share_target(v_share.id,'ASSIGNMENT',(v_row->>'assignment_id')::uuid);
        v_lesson:=public.class_content_share_target(v_share.id,'OBJECTIVE',(v_row->>'objective_id')::uuid);
        v_enabled:=v_share.share_assignments
          and public.class_content_share_item_enabled(v_share.id,'ASSIGNMENT',(v_row->>'assignment_id')::uuid,true)
          and v_target_id is not null and v_lesson is not null;
        if v_enabled then
          if tg_op='DELETE' then delete from public.assignment_objectives where assignment_id=v_target_id and objective_id=v_lesson;
          else insert into public.assignment_objectives(assignment_id,objective_id) values(v_target_id,v_lesson) on conflict do nothing; end if;
        end if;
      else
        v_target_id:=public.class_content_share_target(v_share.id,'QUESTION',(v_row->>'question_id')::uuid);
        v_lesson:=public.class_content_share_target(v_share.id,'OBJECTIVE',(v_row->>'objective_id')::uuid);
        v_enabled:=v_share.share_questions
          and public.class_content_share_item_enabled(v_share.id,'QUESTION',(v_row->>'question_id')::uuid,true)
          and v_target_id is not null and v_lesson is not null;
        if v_enabled then
          if tg_op='DELETE' then delete from public.question_objectives where question_id=v_target_id and objective_id=v_lesson;
          else insert into public.question_objectives(question_id,objective_id) values(v_target_id,v_lesson) on conflict do nothing; end if;
        end if;
      end if;
    end if;
    perform set_config('app.class_content_sync','off',true);
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

create trigger share_course_topics after insert or update or delete on public.course_topics for each row execute function public.sync_class_content_share_row();
create trigger share_lessons after insert or update or delete on public.lessons for each row execute function public.sync_class_content_share_row();
create trigger share_learning_objectives after insert or update or delete on public.learning_objectives for each row execute function public.sync_class_content_share_row();
create trigger share_resources after insert or update or delete on public.resources for each row execute function public.sync_class_content_share_row();
create trigger share_questions after insert or update or delete on public.questions for each row execute function public.sync_class_content_share_row();
create trigger share_assignments after insert or update or delete on public.assignments for each row execute function public.sync_class_content_share_row();
create trigger share_assignment_questions after insert or update or delete on public.assignment_questions for each row execute function public.sync_class_content_share_row();
create trigger share_assignment_objectives after insert or update or delete on public.assignment_objectives for each row execute function public.sync_class_content_share_row();
create trigger share_question_objectives after insert or update or delete on public.question_objectives for each row execute function public.sync_class_content_share_row();

create or replace function public.cleanup_shared_assignment_questions()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_share record;
  v_question record;
begin
  if current_setting('app.class_content_sync',true)='on' then return old; end if;
  for v_share in
    select * from public.class_content_shares
    where source_course_id=old.course_id and enabled and share_assignments and not share_questions
      and public.class_content_share_item_enabled(id,'ASSIGNMENT',old.id,true)
  loop
    for v_question in
      select m.source_id,m.target_id
      from public.assignment_questions aq
      join public.class_content_share_items m
        on m.share_id=v_share.id and m.item_type='QUESTION' and m.source_id=aq.question_id
      where aq.assignment_id=old.id
        and not exists(
          select 1 from public.assignment_questions other_aq
          join public.assignments other_assignment on other_assignment.id=other_aq.assignment_id
          where other_aq.question_id=aq.question_id
            and other_aq.assignment_id<>old.id
            and other_assignment.course_id=old.course_id
        )
    loop
      perform set_config('app.class_content_sync','on',true);
      delete from public.questions where id=v_question.target_id;
      delete from public.class_content_share_items
      where share_id=v_share.id and item_type='QUESTION' and source_id=v_question.source_id;
      perform set_config('app.class_content_sync','off',true);
    end loop;
  end loop;
  return old;
end $$;
create trigger cleanup_shared_assignment_questions
  before delete on public.assignments
  for each row execute function public.cleanup_shared_assignment_questions();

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
    select 1
    from public.lessons l
    join public.class_content_share_items topic_map
      on topic_map.share_id=p_share and topic_map.item_type='TOPIC' and topic_map.source_id=l.topic_id
    where l.id=p_item_id
  ) then
    raise exception 'Enable sharing for the lesson topic first';
  end if;
  if p_enabled and p_item_type='ASSIGNMENT' and exists(
    select 1
    from public.assignments a
    where a.id=p_item_id and (
      (a.topic_id is not null and not exists(
        select 1 from public.class_content_share_items topic_map
        where topic_map.share_id=p_share and topic_map.item_type='TOPIC' and topic_map.source_id=a.topic_id
      ))
      or (a.lesson_id is not null and not exists(
        select 1 from public.class_content_share_items lesson_map
        where lesson_map.share_id=p_share and lesson_map.item_type='LESSON' and lesson_map.source_id=a.lesson_id
      ))
    )
  ) then
    raise exception 'Enable sharing for the assignment topic or lesson first';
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
    perform set_config('app.class_content_sync','on',true);
    if v_share.share_assignments then
      insert into public.assignment_objectives(assignment_id,objective_id)
      select am.target_id,om.target_id
      from public.assignment_objectives ao
      join public.assignments a on a.id=ao.assignment_id
      join public.learning_objectives o on o.id=ao.objective_id
      join public.class_content_share_items am on am.share_id=p_share and am.item_type='ASSIGNMENT' and am.source_id=a.id
      join public.class_content_share_items om on om.share_id=p_share and om.item_type='OBJECTIVE' and om.source_id=o.id
      where a.course_id=v_share.source_course_id and o.lesson_id=p_item_id
        and public.class_content_share_item_enabled(p_share,'ASSIGNMENT',a.id,true)
      on conflict do nothing;
    end if;
    if v_share.share_questions then
      insert into public.question_objectives(question_id,objective_id)
      select qm.target_id,om.target_id
      from public.question_objectives qo
      join public.questions q on q.id=qo.question_id
      join public.learning_objectives o on o.id=qo.objective_id
      join public.class_content_share_items qm on qm.share_id=p_share and qm.item_type='QUESTION' and qm.source_id=q.id
      join public.class_content_share_items om on om.share_id=p_share and om.item_type='OBJECTIVE' and om.source_id=o.id
      where q.course_id=v_share.source_course_id and o.lesson_id=p_item_id
        and public.class_content_share_item_enabled(p_share,'QUESTION',q.id,true)
      on conflict do nothing;
    end if;
    perform set_config('app.class_content_sync','off',true);
  elsif p_item_type='ASSIGNMENT' then
    update public.assignments set title=title where id=p_item_id;
    update public.questions q set content=content
    where exists(select 1 from public.assignment_questions aq where aq.assignment_id=p_item_id and aq.question_id=q.id);
    perform set_config('app.class_content_sync','on',true);
    insert into public.assignment_questions(assignment_id,question_id,display_order,weight)
    select am.target_id,qm.target_id,aq.display_order,aq.weight
    from public.assignment_questions aq
    join public.class_content_share_items am on am.share_id=p_share and am.item_type='ASSIGNMENT' and am.source_id=aq.assignment_id
    join public.class_content_share_items qm on qm.share_id=p_share and qm.item_type='QUESTION' and qm.source_id=aq.question_id
    where aq.assignment_id=p_item_id
    on conflict(assignment_id,question_id) do update set display_order=excluded.display_order,weight=excluded.weight;
    insert into public.assignment_objectives(assignment_id,objective_id)
    select am.target_id,om.target_id
    from public.assignment_objectives ao
    join public.class_content_share_items am on am.share_id=p_share and am.item_type='ASSIGNMENT' and am.source_id=ao.assignment_id
    join public.class_content_share_items om on om.share_id=p_share and om.item_type='OBJECTIVE' and om.source_id=ao.objective_id
    where ao.assignment_id=p_item_id
    on conflict do nothing;
    update public.assignments target_assignment set status=source_assignment.status
    from public.class_content_share_items item
    join public.assignments source_assignment on source_assignment.id=item.source_id
    where item.share_id=p_share and item.item_type='ASSIGNMENT' and item.source_id=p_item_id
      and target_assignment.id=item.target_id
      and (source_assignment.status<>'PUBLISHED' or coalesce(trim(source_assignment.description),'')<>'' or exists(
        select 1 from public.assignment_questions aq where aq.assignment_id=target_assignment.id
      ));
    perform set_config('app.class_content_sync','off',true);
  elsif p_item_type='QUESTION' then
    update public.questions set content=content where id=p_item_id;
    perform set_config('app.class_content_sync','on',true);
    insert into public.question_objectives(question_id,objective_id)
    select qm.target_id,om.target_id
    from public.question_objectives qo
    join public.class_content_share_items qm on qm.share_id=p_share and qm.item_type='QUESTION' and qm.source_id=qo.question_id
    join public.class_content_share_items om on om.share_id=p_share and om.item_type='OBJECTIVE' and om.source_id=qo.objective_id
    where qo.question_id=p_item_id
    on conflict do nothing;
    perform set_config('app.class_content_sync','off',true);
  end if;
end $$;

create or replace function public.set_class_content_share(
  p_source_class uuid,p_target_class uuid,p_enabled boolean,
  p_share_learning_folder boolean,p_share_assignments boolean,p_share_questions boolean
) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_source_course uuid;
  v_target_course uuid;
  v_grade smallint;
  v_share uuid;
begin
  if auth.uid() is null or public.current_app_role()<>'TEACHER' then raise exception 'Only teachers can share class content'; end if;
  select c.grade into v_grade from public.classes c
  where c.id=p_source_class and c.owner_teacher_id=auth.uid() and c.deleted_at is null;
  if v_grade is null or p_source_class=p_target_class then raise exception 'Classes must have the same grade'; end if;
  if not exists(select 1 from public.classes t where t.id=p_target_class and t.owner_teacher_id=auth.uid() and t.grade=v_grade and t.deleted_at is null) then
    raise exception 'Classes must have the same grade and teacher';
  end if;
  select id into v_source_course from public.courses where class_id=p_source_class and deleted_at is null order by created_at limit 1;
  if v_source_course is null then raise exception 'Source class has no course'; end if;
  select id into v_target_course from public.courses where class_id=p_target_class and deleted_at is null order by created_at limit 1;
  if v_target_course is null then
    insert into public.courses(class_id,title,description) select p_target_class,title,description from public.courses where id=v_source_course returning id into v_target_course;
  end if;
  insert into public.class_content_shares(source_class_id,target_class_id,source_course_id,target_course_id,enabled,share_learning_folder,share_assignments,share_questions)
  values(p_source_class,p_target_class,v_source_course,v_target_course,p_enabled,p_share_learning_folder,p_share_assignments,p_share_questions)
  on conflict(source_class_id,target_class_id) do update set source_course_id=excluded.source_course_id,target_course_id=excluded.target_course_id,enabled=excluded.enabled,share_learning_folder=excluded.share_learning_folder,share_assignments=excluded.share_assignments,share_questions=excluded.share_questions,updated_at=now()
  returning id into v_share;
  if p_enabled then
    perform set_config('app.class_content_sync','off',true);
    update public.course_topics set title=title where course_id=v_source_course;
    update public.lessons set title=title where course_id=v_source_course;
    update public.learning_objectives o set code=code where exists(select 1 from public.lessons l where l.id=o.lesson_id and l.course_id=v_source_course);
    update public.resources set file_name=file_name where course_id=v_source_course;
    update public.questions set content=content where course_id=v_source_course;
    update public.assignments set title=title where course_id=v_source_course;
    perform set_config('app.class_content_sync','on',true);
    if p_share_assignments then
      insert into public.assignment_questions(assignment_id,question_id,display_order,weight)
      select am.target_id,qm.target_id,aq.display_order,aq.weight
      from public.assignment_questions aq
      join public.class_content_share_items am on am.share_id=v_share and am.item_type='ASSIGNMENT' and am.source_id=aq.assignment_id
      join public.class_content_share_items qm on qm.share_id=v_share and qm.item_type='QUESTION' and qm.source_id=aq.question_id
      where public.class_content_share_item_enabled(v_share,'ASSIGNMENT',aq.assignment_id,true)
      on conflict(assignment_id,question_id) do update set display_order=excluded.display_order,weight=excluded.weight;

      insert into public.assignment_objectives(assignment_id,objective_id)
      select am.target_id,om.target_id
      from public.assignment_objectives ao
      join public.class_content_share_items am on am.share_id=v_share and am.item_type='ASSIGNMENT' and am.source_id=ao.assignment_id
      join public.class_content_share_items om on om.share_id=v_share and om.item_type='OBJECTIVE' and om.source_id=ao.objective_id
      where public.class_content_share_item_enabled(v_share,'ASSIGNMENT',ao.assignment_id,true)
      on conflict do nothing;
    end if;
    if p_share_questions then
      insert into public.question_objectives(question_id,objective_id)
      select qm.target_id,om.target_id
      from public.question_objectives qo
      join public.class_content_share_items qm on qm.share_id=v_share and qm.item_type='QUESTION' and qm.source_id=qo.question_id
      join public.class_content_share_items om on om.share_id=v_share and om.item_type='OBJECTIVE' and om.source_id=qo.objective_id
      where public.class_content_share_item_enabled(v_share,'QUESTION',qo.question_id,true)
      on conflict do nothing;
    end if;
    update public.assignments target_assignment
      set status=source_assignment.status
      from public.class_content_share_items item
      join public.assignments source_assignment on source_assignment.id=item.source_id
      where item.share_id=v_share and item.item_type='ASSIGNMENT'
        and public.class_content_share_item_enabled(v_share,'ASSIGNMENT',item.source_id,true)
        and target_assignment.id=item.target_id
        and (source_assignment.status<>'PUBLISHED' or coalesce(trim(source_assignment.description),'')<>'' or exists(
          select 1 from public.assignment_questions aq where aq.assignment_id=target_assignment.id
        ));
    perform set_config('app.class_content_sync','off',true);
  end if;
  return v_share;
end $$;

create or replace function public.list_class_content_share_files(p_source_class uuid)
returns table(
  share_id uuid,item_type text,item_id uuid,parent_type text,parent_id uuid,
  related_assignment_ids uuid[],source_path text,target_path text
)
language sql stable security definer set search_path=public,pg_temp as $$
  select s.id,'RESOURCE'::text,src.id,'LESSON'::text,src.lesson_id,'{}'::uuid[],
    src.storage_path,dst.storage_path
  from public.class_content_shares s
  join public.class_content_share_items m on m.share_id=s.id and m.item_type='RESOURCE'
  join public.resources src on src.id=m.source_id
  join public.resources dst on dst.id=m.target_id
  where s.source_class_id=p_source_class and s.enabled and s.share_learning_folder
    and src.kind='FILE' and src.storage_path is not null and dst.storage_path is not null
    and public.can_manage_class(p_source_class)
    and (src.lesson_id is null or public.class_content_share_item_enabled(s.id,'LESSON',src.lesson_id,true))
  union all
  select s.id,'QUESTION_MEDIA'::text,source_question.id,'QUESTION'::text,source_question.id,
    coalesce(related.assignments,'{}'::uuid[]),source_asset.value->>'storage_path',target_asset.value->>'storage_path'
  from public.class_content_shares s
  join public.class_content_share_items question_map on question_map.share_id=s.id and question_map.item_type='QUESTION'
  join public.questions source_question on source_question.id=question_map.source_id
  join public.questions target_question on target_question.id=question_map.target_id
  cross join lateral jsonb_array_elements(source_question.media) with ordinality source_asset(value,ordinality)
  join lateral jsonb_array_elements(target_question.media) with ordinality target_asset(value,ordinality)
    on target_asset.ordinality=source_asset.ordinality
  left join lateral (
    select array_agg(distinct aq.assignment_id) as assignments
    from public.assignment_questions aq
    join public.assignments a on a.id=aq.assignment_id
    where aq.question_id=source_question.id
      and public.class_content_share_item_enabled(s.id,'ASSIGNMENT',a.id,true)
  ) related on true
  where s.source_class_id=p_source_class and s.enabled and public.can_manage_class(p_source_class)
    and source_asset.value->>'storage_path' is not null
    and target_asset.value->>'storage_path' is not null
    and (
      (s.share_questions and public.class_content_share_item_enabled(s.id,'QUESTION',source_question.id,true))
      or coalesce(cardinality(related.assignments),0)>0
    )
$$;

revoke all on function public.class_content_share_target(uuid,text,uuid),public.class_content_share_item_enabled(uuid,text,uuid,boolean),public.class_content_share_question_media(uuid,uuid,jsonb),public.sync_class_content_share_row(),public.cleanup_shared_assignment_questions() from public,anon,authenticated;
revoke all on function public.set_class_content_share(uuid,uuid,boolean,boolean,boolean,boolean),public.list_class_content_share_files(uuid) from public,anon;
revoke all on function public.set_class_content_share_item(uuid,text,uuid,boolean) from public,anon;
grant execute on function public.set_class_content_share(uuid,uuid,boolean,boolean,boolean,boolean),public.set_class_content_share_item(uuid,text,uuid,boolean),public.list_class_content_share_files(uuid) to authenticated;

commit;
