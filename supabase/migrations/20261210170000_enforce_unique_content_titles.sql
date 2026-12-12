do $$
begin
  if exists (
    select 1
    from public.course_topics
    group by course_id, lower(regexp_replace(btrim(title), '[[:space:]]+', ' ', 'g'))
    having count(*) > 1
  ) then
    raise exception 'Duplicate topic titles exist; resolve them before applying this migration';
  end if;

  if exists (
    select 1
    from public.lessons
    group by course_id, lower(regexp_replace(btrim(title), '[[:space:]]+', ' ', 'g'))
    having count(*) > 1
  ) then
    raise exception 'Duplicate lesson titles exist; resolve them before applying this migration';
  end if;

  if exists (
    select 1
    from public.assignments
    group by course_id, lower(regexp_replace(btrim(title), '[[:space:]]+', ' ', 'g'))
    having count(*) > 1
  ) then
    raise exception 'Duplicate assignment titles exist; resolve them before applying this migration';
  end if;
end
$$;

create unique index course_topics_course_title_normalized_uq
  on public.course_topics (
    course_id,
    lower(regexp_replace(btrim(title), '[[:space:]]+', ' ', 'g'))
  );

create unique index lessons_course_title_normalized_uq
  on public.lessons (
    course_id,
    lower(regexp_replace(btrim(title), '[[:space:]]+', ' ', 'g'))
  );

create unique index assignments_course_title_normalized_uq
  on public.assignments (
    course_id,
    lower(regexp_replace(btrim(title), '[[:space:]]+', ' ', 'g'))
  );
