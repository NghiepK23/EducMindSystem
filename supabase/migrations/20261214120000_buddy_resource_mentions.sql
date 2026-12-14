create or replace function public.list_buddy_resources(p_course uuid)
returns table (
  resource_id uuid,
  file_name text,
  lesson_title text,
  topic_title text,
  chunk_count integer
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select r.id,r.file_name,l.title,t.title,count(c.chunk_index)::integer
  from public.resources r
  join public.buddy_resource_chunks c on c.resource_id=r.id
  join public.lessons l on l.id=r.lesson_id
  join public.course_topics t on t.id=l.topic_id
  where r.course_id=p_course
    and r.kind='FILE'
    and r.deleted_at is null
    and r.lesson_id is not null
    and l.status='PUBLISHED' and l.deleted_at is null
    and t.status='PUBLISHED' and t.deleted_at is null
    and public.can_read_resource(r.storage_path)
  group by r.id,r.file_name,l.title,t.title
  order by r.file_name,r.id
$$;

create or replace function public.search_buddy_resource_file_chunks(
  p_course uuid,
  p_resource uuid,
  p_terms text[],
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
    select r.id as resource_id,r.lesson_id,l.topic_id,l.title as lesson_title,
      t.title as topic_title,r.file_name,c.source_locator,c.content,
      count(*) filter (where position(term in c.search_text)>0)::integer as matched_terms
    from public.resources r
    join public.buddy_resource_chunks c on c.resource_id=r.id
    join public.lessons l on l.id=r.lesson_id
    join public.course_topics t on t.id=l.topic_id
    cross join terms
    where p_resource is not null
      and cardinality(p_terms) between 1 and 10
      and r.id=p_resource
      and r.course_id=p_course
      and r.kind='FILE'
      and r.deleted_at is null
      and r.lesson_id is not null
      and public.can_read_resource(r.storage_path)
      and l.status='PUBLISHED' and l.deleted_at is null
      and t.status='PUBLISHED' and t.deleted_at is null
      and position(term in c.search_text)>0
    group by r.id,r.lesson_id,l.topic_id,l.title,t.title,r.file_name,
      c.chunk_index,c.source_locator,c.content
  )
  select m.resource_id,m.lesson_id,m.topic_id,m.lesson_title,m.topic_title,
    m.file_name,m.source_locator,m.content,m.matched_terms
  from matches m
  where m.matched_terms>0
  order by m.matched_terms desc,m.source_locator,m.resource_id
  limit least(greatest(coalesce(p_limit,8),1),12)
$$;

revoke all on function public.list_buddy_resources(uuid) from public, anon, authenticated;
revoke all on function public.search_buddy_resource_file_chunks(uuid,uuid,text[],integer) from public, anon, authenticated;
grant execute on function public.list_buddy_resources(uuid) to authenticated;
grant execute on function public.search_buddy_resource_file_chunks(uuid,uuid,text[],integer) to authenticated;

notify pgrst, 'reload schema';
