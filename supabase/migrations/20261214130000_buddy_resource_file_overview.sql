create or replace function public.buddy_resource_file_overview(
  p_course uuid,
  p_resource uuid,
  p_limit integer default 12
)
returns table (
  resource_id uuid,
  lesson_id uuid,
  topic_id uuid,
  lesson_title text,
  topic_title text,
  file_name text,
  chunk_index integer,
  source_locator text,
  content text
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select r.id,r.lesson_id,l.topic_id,l.title,t.title,r.file_name,
    c.chunk_index,c.source_locator,c.content
  from public.resources r
  join public.buddy_resource_chunks c on c.resource_id=r.id
  join public.lessons l on l.id=r.lesson_id
  join public.course_topics t on t.id=l.topic_id
  where r.id=p_resource
    and r.course_id=p_course
    and r.kind='FILE'
    and r.deleted_at is null
    and r.lesson_id is not null
    and public.can_read_resource(r.storage_path)
    and l.status='PUBLISHED' and l.deleted_at is null
    and t.status='PUBLISHED' and t.deleted_at is null
  order by c.chunk_index
  limit least(greatest(coalesce(p_limit,12),1),20)
$$;

revoke all on function public.buddy_resource_file_overview(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.buddy_resource_file_overview(uuid,uuid,integer) to authenticated;

notify pgrst, 'reload schema';
