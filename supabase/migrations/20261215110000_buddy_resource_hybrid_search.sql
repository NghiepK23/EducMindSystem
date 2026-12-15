create extension if not exists vector with schema extensions;

alter table public.buddy_resource_chunks
  add column if not exists embedding extensions.vector(768);

create index if not exists buddy_resource_chunks_embedding_idx
  on public.buddy_resource_chunks using hnsw (embedding extensions.vector_cosine_ops)
  with (m=16,ef_construction=64)
  where embedding is not null;

alter table public.buddy_resource_ingestion
  drop constraint if exists buddy_resource_ingestion_status_check;

alter table public.buddy_resource_ingestion
  add constraint buddy_resource_ingestion_status_check
  check (status in ('PENDING','INDEXING','READY','FAILED'));

alter table public.buddy_resource_ingestion
  drop constraint if exists buddy_resource_ingestion_error_code_check;

alter table public.buddy_resource_ingestion
  add constraint buddy_resource_ingestion_error_code_check
  check (error_code is null or error_code in (
    'UNSUPPORTED_FORMAT','EMPTY_CONTENT','CONTENT_LIMIT','EXTRACTION_FAILED',
    'EMBEDDING_FAILED','EMBEDDING_UNAVAILABLE'
  ));

update public.buddy_resource_ingestion
set status='PENDING',error_code=null,updated_at=now()
where status='READY' and chunk_count>0;

create or replace function public.claim_buddy_resource_indexing(
  p_resource uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_course uuid;
  v_status text;
begin
  select r.course_id,i.status into v_course,v_status
  from public.resources r
  join public.buddy_resource_ingestion i on i.resource_id=r.id
  where r.id=p_resource and r.kind='FILE' and r.deleted_at is null
  for update of i;

  if not found or not public.can_manage_course(v_course) then
    raise exception using errcode = '42501', message = 'ACCESS_DENIED';
  end if;
  if v_status <> 'PENDING' then
    raise exception using errcode = '55000', message = 'INDEXING_IN_PROGRESS';
  end if;

  update public.buddy_resource_ingestion
  set status='INDEXING',updated_at=now()
  where resource_id=p_resource;
  return true;
end
$$;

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
  v_embedding_count integer;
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
          or jsonb_typeof(item->'source_locator') is distinct from 'string'
          or jsonb_typeof(item->'search_text') is distinct from 'string'
          or length(item->>'content') not between 1 and 1400
          or length(item->>'search_text') not between 1 and 2800
          or item->>'search_text' !~ '^[a-z0-9 ]+$'
          or length(item->>'source_locator') > 120
     )
     or (select coalesce(sum(length(item->>'content')),0)
         from jsonb_array_elements(p_chunks) item) > 224000 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT';
  end if;
  select count(*) filter (where item ? 'embedding')::integer into v_embedding_count
  from jsonb_array_elements(p_chunks) item;
  if v_embedding_count not in (0,v_count) then
    raise exception using errcode = '22023', message = 'INVALID_INPUT';
  end if;
  if v_embedding_count>0 and exists (
    select 1 from jsonb_array_elements(p_chunks) item
    where jsonb_typeof(item->'embedding') is distinct from 'array'
  ) then
    raise exception using errcode = '22023', message = 'INVALID_INPUT';
  end if;
  if v_embedding_count>0 and exists (
    select 1 from jsonb_array_elements(p_chunks) item
    where jsonb_array_length(item->'embedding') <> 768
  ) then
    raise exception using errcode = '22023', message = 'INVALID_INPUT';
  end if;
  if v_embedding_count>0 and exists (
    select 1
    from jsonb_array_elements(p_chunks) item
    cross join lateral jsonb_array_elements(item->'embedding') as embedding_item(value)
    where jsonb_typeof(embedding_item.value) is distinct from 'number'
  ) then
    raise exception using errcode = '22023', message = 'INVALID_INPUT';
  end if;

  delete from public.buddy_resource_chunks where resource_id = p_resource;
  insert into public.buddy_resource_chunks(
    resource_id,chunk_index,source_locator,content,search_text,embedding
  )
  select p_resource,(entry.ordinality-1)::integer,
    entry.chunk->>'source_locator',entry.chunk->>'content',entry.chunk->>'search_text',
    case when entry.chunk ? 'embedding' then (
      '[' || (
        select string_agg(value.value #>> '{}',',' order by value.ordinality)
        from jsonb_array_elements(entry.chunk->'embedding') with ordinality as value(value,ordinality)
      ) || ']'
    )::extensions.vector else null end
  from jsonb_array_elements(p_chunks) with ordinality as entry(chunk,ordinality);

  insert into public.buddy_resource_ingestion(resource_id,status,content_hash,chunk_count,error_code,updated_at)
  values (p_resource,'READY',p_content_hash,v_count,null,now())
  on conflict (resource_id) do update
    set status='READY',content_hash=excluded.content_hash,
        chunk_count=excluded.chunk_count,error_code=null,updated_at=now();

  return v_count;
end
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
    'UNSUPPORTED_FORMAT','EMPTY_CONTENT','CONTENT_LIMIT','EXTRACTION_FAILED',
    'EMBEDDING_FAILED','EMBEDDING_UNAVAILABLE'
  ) then
    raise exception using errcode = '22023', message = 'INVALID_INPUT';
  end if;

  insert into public.buddy_resource_ingestion(resource_id,status,chunk_count,error_code,updated_at)
  values (p_resource,'FAILED',0,p_error_code,now())
  on conflict (resource_id) do update
    set status=case when public.buddy_resource_ingestion.chunk_count>0 then 'READY' else 'FAILED' end,
        error_code=excluded.error_code,updated_at=now();
end
$$;

create or replace function public.search_buddy_resource_chunks_hybrid(
  p_course uuid,
  p_lesson_ids uuid[],
  p_terms text[],
  p_embedding extensions.vector(768),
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
  matched_terms integer,
  semantic_score double precision,
  hybrid_score double precision
)
language sql
stable
security invoker
set search_path = public, pg_temp
set hnsw.ef_search = 100
as $$
  with terms as (
    select distinct term
    from unnest(coalesce(p_terms,array[]::text[])) term
    where term ~ '^[a-z0-9]{2,40}$'
    limit 10
  ),
  scoped as not materialized (
    select r.id as resource_id,r.lesson_id,l.title as lesson_title,
      t.title as topic_title,r.file_name,c.chunk_index,c.source_locator,c.content,c.search_text,c.embedding
    from public.resources r
    join public.buddy_resource_chunks c on c.resource_id=r.id
    join public.lessons l on l.id=r.lesson_id
    join public.course_topics t on t.id=l.topic_id
    where cardinality(p_lesson_ids) between 1 and 80
      and r.course_id=p_course and r.kind='FILE' and r.deleted_at is null
      and r.lesson_id=any(p_lesson_ids)
      and l.status='PUBLISHED' and l.deleted_at is null
      and t.status='PUBLISHED' and t.deleted_at is null
  ),
  lexical as (
    select s.resource_id,s.lesson_id,s.lesson_title,s.topic_title,s.file_name,
      s.chunk_index,s.source_locator,s.content,
      count(*)::integer as matched_terms
    from scoped s
    cross join terms term
    where position(term.term in s.search_text)>0
    group by s.resource_id,s.lesson_id,s.lesson_title,s.topic_title,s.file_name,
      s.chunk_index,s.source_locator,s.content
  ),
  lexical_ranked as (
    select l.*,row_number() over (
      order by l.matched_terms desc,l.resource_id,l.chunk_index
    ) as result_rank
    from lexical l
  ),
  semantic_ranked as (
    select s.resource_id,s.lesson_id,s.lesson_title,s.topic_title,s.file_name,
      s.chunk_index,s.source_locator,s.content,
      (1-(s.embedding OPERATOR(extensions.<=>) p_embedding))::double precision as semantic_score,
      row_number() over (
        order by s.embedding OPERATOR(extensions.<=>) p_embedding,s.resource_id,s.chunk_index
      ) as result_rank
    from scoped s
    where p_embedding is not null and s.embedding is not null
      and 1-(s.embedding OPERATOR(extensions.<=>) p_embedding) >= 0.35
    order by s.embedding OPERATOR(extensions.<=>) p_embedding
    limit 60
  ),
  candidates as (
    select l.resource_id,l.lesson_id,l.lesson_title,l.topic_title,l.file_name,
      l.chunk_index,l.source_locator,l.content,l.matched_terms,
      null::double precision as semantic_score,
      (1.0/(60+l.result_rank))::double precision as rank_score
    from lexical_ranked l
    union all
    select s.resource_id,s.lesson_id,s.lesson_title,s.topic_title,s.file_name,
      s.chunk_index,s.source_locator,s.content,0,s.semantic_score,
      (1.0/(60+s.result_rank))::double precision
    from semantic_ranked s
  ),
  fused as (
    select c.resource_id,c.lesson_id,c.lesson_title,c.topic_title,c.file_name,
      c.chunk_index,c.source_locator,c.content,max(c.matched_terms)::integer as matched_terms,
      max(c.semantic_score) as semantic_score,sum(c.rank_score)::double precision as hybrid_score
    from candidates c
    group by c.resource_id,c.lesson_id,c.lesson_title,c.topic_title,c.file_name,
      c.chunk_index,c.source_locator,c.content
  )
  select f.resource_id,f.lesson_id,f.lesson_title,f.topic_title,f.file_name,
    f.source_locator,f.content,f.matched_terms,f.semantic_score,f.hybrid_score
  from fused f
  order by f.hybrid_score desc,f.matched_terms desc,f.resource_id,f.chunk_index
  limit least(greatest(coalesce(p_limit,8),1),12)
$$;

create or replace function public.search_buddy_resource_file_chunks_hybrid(
  p_course uuid,
  p_resource uuid,
  p_terms text[],
  p_embedding extensions.vector(768),
  p_limit integer default 8
)
returns table (
  resource_id uuid,
  lesson_id uuid,
  topic_id uuid,
  lesson_title text,
  topic_title text,
  file_name text,
  source_locator text,
  content text,
  matched_terms integer,
  semantic_score double precision,
  hybrid_score double precision
)
language sql
stable
security invoker
set search_path = public, pg_temp
set hnsw.ef_search = 100
as $$
  with terms as (
    select distinct term
    from unnest(coalesce(p_terms,array[]::text[])) term
    where term ~ '^(?:[a-z0-9]{2,40}|[0-9]{1,3})$'
    limit 10
  ),
  scoped as not materialized (
    select r.id as resource_id,r.lesson_id,l.topic_id,l.title as lesson_title,
      t.title as topic_title,r.file_name,c.chunk_index,c.source_locator,c.content,c.search_text,c.embedding
    from public.resources r
    join public.buddy_resource_chunks c on c.resource_id=r.id
    join public.lessons l on l.id=r.lesson_id
    join public.course_topics t on t.id=l.topic_id
    where p_resource is not null
      and r.id=p_resource and r.course_id=p_course and r.kind='FILE' and r.deleted_at is null
      and r.lesson_id is not null and public.can_read_resource(r.storage_path)
      and l.status='PUBLISHED' and l.deleted_at is null
      and t.status='PUBLISHED' and t.deleted_at is null
  ),
  lexical as (
    select s.resource_id,s.lesson_id,s.topic_id,s.lesson_title,s.topic_title,s.file_name,
      s.chunk_index,s.source_locator,s.content,count(*)::integer as matched_terms
    from scoped s
    cross join terms term
    where position(term.term in s.search_text)>0
      or s.source_locator ~* ('(^|[^a-z0-9])' || term.term || '([^a-z0-9]|$)')
    group by s.resource_id,s.lesson_id,s.topic_id,s.lesson_title,s.topic_title,s.file_name,
      s.chunk_index,s.source_locator,s.content
  ),
  lexical_ranked as (
    select l.*,row_number() over (
      order by l.matched_terms desc,l.chunk_index
    ) as result_rank
    from lexical l
  ),
  semantic_ranked as (
    select s.resource_id,s.lesson_id,s.topic_id,s.lesson_title,s.topic_title,s.file_name,
      s.chunk_index,s.source_locator,s.content,
      (1-(s.embedding OPERATOR(extensions.<=>) p_embedding))::double precision as semantic_score,
      row_number() over (
        order by s.embedding OPERATOR(extensions.<=>) p_embedding,s.chunk_index
      ) as result_rank
    from scoped s
    where p_embedding is not null and s.embedding is not null
      and 1-(s.embedding OPERATOR(extensions.<=>) p_embedding) >= 0.35
    order by s.embedding OPERATOR(extensions.<=>) p_embedding
    limit 60
  ),
  candidates as (
    select l.resource_id,l.lesson_id,l.topic_id,l.lesson_title,l.topic_title,l.file_name,
      l.chunk_index,l.source_locator,l.content,l.matched_terms,
      null::double precision as semantic_score,
      (1.0/(60+l.result_rank))::double precision as rank_score
    from lexical_ranked l
    union all
    select s.resource_id,s.lesson_id,s.topic_id,s.lesson_title,s.topic_title,s.file_name,
      s.chunk_index,s.source_locator,s.content,0,s.semantic_score,
      (1.0/(60+s.result_rank))::double precision
    from semantic_ranked s
  ),
  fused as (
    select c.resource_id,c.lesson_id,c.topic_id,c.lesson_title,c.topic_title,c.file_name,
      c.chunk_index,c.source_locator,c.content,max(c.matched_terms)::integer as matched_terms,
      max(c.semantic_score) as semantic_score,sum(c.rank_score)::double precision as hybrid_score
    from candidates c
    group by c.resource_id,c.lesson_id,c.topic_id,c.lesson_title,c.topic_title,c.file_name,
      c.chunk_index,c.source_locator,c.content
  )
  select f.resource_id,f.lesson_id,f.topic_id,f.lesson_title,f.topic_title,f.file_name,
    f.source_locator,f.content,f.matched_terms,f.semantic_score,f.hybrid_score
  from fused f
  order by f.hybrid_score desc,f.matched_terms desc,f.chunk_index
  limit least(greatest(coalesce(p_limit,8),1),12)
$$;

revoke all on function public.claim_buddy_resource_indexing(uuid) from public,anon,authenticated;
grant execute on function public.claim_buddy_resource_indexing(uuid) to authenticated;
revoke all on function public.save_buddy_resource_chunks(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_buddy_resource_chunks(uuid,text,jsonb) to authenticated;
revoke all on function public.record_buddy_resource_ingestion_failure(uuid,text) from public,anon,authenticated;
grant execute on function public.record_buddy_resource_ingestion_failure(uuid,text) to authenticated;
revoke all on function public.search_buddy_resource_chunks_hybrid(uuid,uuid[],text[],extensions.vector,integer) from public,anon,authenticated;
grant execute on function public.search_buddy_resource_chunks_hybrid(uuid,uuid[],text[],extensions.vector,integer) to authenticated;
revoke all on function public.search_buddy_resource_file_chunks_hybrid(uuid,uuid,text[],extensions.vector,integer) from public,anon,authenticated;
grant execute on function public.search_buddy_resource_file_chunks_hybrid(uuid,uuid,text[],extensions.vector,integer) to authenticated;

notify pgrst,'reload schema';
