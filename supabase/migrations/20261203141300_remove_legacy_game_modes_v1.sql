begin;

-- Giao diện hiện tại chỉ dùng dạng bài tập "Ai là triệu phú".
-- Các RPC/bảng lịch sử của lobby ôn tập Nhanh / Đua tốc độ / Sinh tồn
-- không còn được frontend sử dụng; dọn chúng khỏi backend hiện hành.
drop function if exists public.game_questions(uuid);
drop table if exists public.game_sessions;

commit;
