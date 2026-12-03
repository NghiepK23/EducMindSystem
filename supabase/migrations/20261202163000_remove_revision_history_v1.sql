drop trigger if exists educmind_revision_log on public.course_topics;
drop trigger if exists educmind_revision_log on public.lessons;
drop trigger if exists educmind_revision_log on public.learning_objectives;
drop trigger if exists educmind_revision_log on public.resources;
drop trigger if exists educmind_revision_log on public.assignments;
drop trigger if exists educmind_revision_log on public.rubric_criteria;
drop trigger if exists educmind_revision_log on public.assignment_objectives;
drop trigger if exists educmind_revision_log on public.questions;
drop trigger if exists educmind_revision_log on public.question_objectives;
drop trigger if exists educmind_revision_log on public.assessments;
drop trigger if exists educmind_revision_log on public.assessment_questions;
drop trigger if exists educmind_revision_log on public.assignment_submissions;
drop trigger if exists educmind_revision_log on public.rubric_scores;
drop trigger if exists educmind_revision_log on public.submission_answers;

drop table if exists public.content_revisions;
drop function if exists public.log_content_revision();
