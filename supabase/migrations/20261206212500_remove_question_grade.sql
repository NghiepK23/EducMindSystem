begin;

drop index if exists public.questions_grade_idx;
alter table public.questions drop column if exists grade;

commit;
