begin;

-- Toàn bộ câu hỏi mới chỉ đến từ tệp/tài liệu import.
-- LEGACY chỉ dùng để bảo toàn dữ liệu câu hỏi đã có trước migration.
alter table public.questions
  add column source_type text not null default 'IMPORTED'
    check (source_type in ('IMPORTED','LEGACY')),
  add column source_file_name text,
  add column imported_at timestamptz;

update public.questions
set source_type='LEGACY',
    source_file_name=null,
    imported_at=null;

-- Bảo toàn dữ liệu cũ và mặc định về Đấu trường tri thức.
alter table public.assignments
  add column game_mode text not null default 'MILLIONAIRE'
    check (game_mode in ('MILLIONAIRE','QUIZ','RACE','FLASHCARDS'));

alter table public.assessments
  add column game_mode text not null default 'MILLIONAIRE'
    check (game_mode in ('MILLIONAIRE','QUIZ','RACE','FLASHCARDS'));

comment on column public.questions.source_type is 'Nguồn câu hỏi: IMPORTED từ tệp hoặc LEGACY dữ liệu hiện hữu.';
comment on column public.questions.source_file_name is 'Tên tệp đã dùng để import câu hỏi.';
comment on column public.questions.imported_at is 'Thời điểm câu hỏi được import.';
comment on column public.assignments.game_mode is 'Chế độ trò chơi của bài tập.';
comment on column public.assessments.game_mode is 'Chế độ trò chơi của bài kiểm tra.';

commit;
