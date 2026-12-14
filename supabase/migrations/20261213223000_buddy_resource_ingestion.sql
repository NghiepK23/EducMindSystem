create table public.buddy_resource_ingestion (
  resource_id uuid primary key references public.resources(id) on delete cascade,
  status text not null check (status in ('READY','FAILED')),
  content_hash text,
  chunk_count integer not null default 0 check (chunk_count between 0 and 160),
  error_code text check (error_code is null or error_code in (
    'UNSUPPORTED_FORMAT','EMPTY_CONTENT','CONTENT_LIMIT','EXTRACTION_FAILED'
  )),
  updated_at timestamptz not null default now()
);

create table public.buddy_resource_chunks (
  resource_id uuid not null references public.resources(id) on delete cascade,
  chunk_index integer not null check (chunk_index between 0 and 159),
  source_locator text not null default '' check (length(source_locator) <= 120),
  content text not null check (length(content) between 1 and 1400),
  search_text text not null check (length(search_text) between 1 and 2800),
  primary key (resource_id, chunk_index)
);

create index buddy_resource_chunks_resource_idx
  on public.buddy_resource_chunks(resource_id, chunk_index);

alter table public.buddy_resource_ingestion enable row level security;
alter table public.buddy_resource_chunks enable row level security;

create policy buddy_resource_ingestion_teacher_read
  on public.buddy_resource_ingestion for select to authenticated
  using (exists (
    select 1
    from public.resources r
    where r.id = resource_id
      and r.kind = 'FILE'
      and r.deleted_at is null
      and public.can_manage_course(r.course_id)
  ));

create policy buddy_resource_chunks_read
  on public.buddy_resource_chunks for select to authenticated
  using (exists (
    select 1
    from public.resources r
    where r.id = resource_id
      and r.kind = 'FILE'
      and r.deleted_at is null
      and public.can_read_resource(r.storage_path)
  ));

grant select on public.buddy_resource_ingestion, public.buddy_resource_chunks to authenticated;

create or replace function public.save_buddy_resource_chunks(
  p_resource uuid,
  p_content_hash text,
  p_chunks jsonb
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_course uuid;
  v_count integer;
begin
  select course_id into v_course
  from public.resources
  where id = p_resource and kind = 'FILE' and deleted_at is null;

  if not found or not public.can_manage_course(v_course) then
    raise exception using errcode = '42501', message = 'ACCESS_DENIED';
  end if;
  if p_content_hash is null or p_content_hash !~ '^[0-9a-f]{64}$'
     or jsonb_typeof(p_chunks) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'INVALID_INPUT';
  end if;

  v_count := jsonb_array_length(p_chunks);
  if v_count < 1 or v_count > 160
     or exists (
       select 1
       from jsonb_array_elements(p_chunks) item
       where jsonb_typeof(item) is distinct from 'object'
          or jsonb_typeof(item->'content') is distinct from 'string'
          or (item ? 'source_locator' and jsonb_typeof(item->'source_locator') is distinct from 'string')
          or jsonb_typeof(item->'search_text') is distinct from 'string'
          or length(item->>'content') not between 1 and 1400
          or length(item->>'search_text') not between 1 and 2800
          or item->>'search_text' !~ '^[a-z0-9 ]+$'
          or length(coalesce(item->>'source_locator','')) > 120
     )
     or (select coalesce(sum(length(item->>'content')),0)
         from jsonb_array_elements(p_chunks) item) > 224000 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT';
  end if;

  delete from public.buddy_resource_chunks where resource_id = p_resource;
  insert into public.buddy_resource_chunks(resource_id,chunk_index,source_locator,content,search_text)
  select p_resource, (entry.ordinality - 1)::integer,
         coalesce(entry.chunk->>'source_locator',''), entry.chunk->>'content',entry.chunk->>'search_text'
  from jsonb_array_elements(p_chunks) with ordinality as entry(chunk,ordinality);

  insert into public.buddy_resource_ingestion(resource_id,status,content_hash,chunk_count,error_code,updated_at)
  values (p_resource,'READY',p_content_hash,v_count,null,now())
  on conflict (resource_id) do update
    set status='READY', content_hash=excluded.content_hash,
        chunk_count=excluded.chunk_count, error_code=null, updated_at=now();

  return v_count;
end
$$;

create or replace function public.search_buddy_resource_chunks(
  p_course uuid,
  p_lesson_ids uuid[],
  p_terms text[],
  p_limit integer default 8
)
returns table (
  resource_id uuid,
  lesson_id uuid,
  lesson_title text,
  topic_title text,
  file_name text,
  source_locator text,
  content text,
  matched_terms integer
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with terms as (
    select distinct term
    from unnest(p_terms) term
    where term ~ '^[a-z0-9]{2,40}$'
    limit 10
  ),
  matches as (
    select r.id as resource_id,r.lesson_id,l.title as lesson_title,t.title as topic_title,
      r.file_name,c.source_locator,c.content,
      count(*) filter (where position(term in c.search_text)>0)::integer as matched_terms
    from public.resources r
    join public.buddy_resource_chunks c on c.resource_id=r.id
    join public.lessons l on l.id=r.lesson_id
    join public.course_topics t on t.id=l.topic_id
    cross join terms
    where cardinality(p_lesson_ids) between 1 and 80
      and cardinality(p_terms) between 1 and 10
      and r.course_id=p_course
      and r.kind='FILE'
      and r.deleted_at is null
      and r.lesson_id=any(p_lesson_ids)
      and l.status='PUBLISHED' and l.deleted_at is null
      and t.status='PUBLISHED' and t.deleted_at is null
      and position(term in c.search_text)>0
    group by r.id,r.lesson_id,l.title,t.title,r.file_name,c.chunk_index,c.source_locator,c.content
  )
  select m.resource_id,m.lesson_id,m.lesson_title,m.topic_title,m.file_name,
    m.source_locator,m.content,m.matched_terms
  from matches m
  where m.matched_terms>0
  order by m.matched_terms desc,m.resource_id,m.source_locator
  limit least(greatest(coalesce(p_limit,8),1),12)
$$;

create or replace function public.record_buddy_resource_ingestion_failure(
  p_resource uuid,
  p_error_code text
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
  if p_error_code is null or p_error_code not in (
    'UNSUPPORTED_FORMAT','EMPTY_CONTENT','CONTENT_LIMIT','EXTRACTION_FAILED'
  ) then
    raise exception using errcode = '22023', message = 'INVALID_INPUT';
  end if;

  insert into public.buddy_resource_ingestion(resource_id,status,chunk_count,error_code,updated_at)
  values (p_resource,'FAILED',0,p_error_code,now())
  on conflict (resource_id) do update
    set status = case when public.buddy_resource_ingestion.chunk_count > 0 then 'READY' else 'FAILED' end,
        error_code=excluded.error_code, updated_at=now();
end
$$;

revoke all on function public.save_buddy_resource_chunks(uuid,text,jsonb) from public, anon, authenticated;
revoke all on function public.search_buddy_resource_chunks(uuid,uuid[],text[],integer) from public, anon, authenticated;
revoke all on function public.record_buddy_resource_ingestion_failure(uuid,text) from public, anon, authenticated;
grant execute on function public.save_buddy_resource_chunks(uuid,text,jsonb) to authenticated;
grant execute on function public.search_buddy_resource_chunks(uuid,uuid[],text[],integer) to authenticated;
grant execute on function public.record_buddy_resource_ingestion_failure(uuid,text) to authenticated;

notify pgrst, 'reload schema';
