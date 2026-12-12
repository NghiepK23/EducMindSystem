-- Loại bỏ hoàn toàn dữ liệu và RPC AI prototype khỏi cơ sở dữ liệu.
-- Migration này là checkpoint dọn dẹp; lịch sử migration cũ vẫn được giữ để
-- có thể dựng lại môi trường từ đầu mà sau đó migration này loại sạch schema.

drop function if exists public.run_ai_generation(uuid);
drop function if exists public.create_ai_request(uuid,integer,jsonb);
drop function if exists public.complete_ai_generation_job(uuid,jsonb,text);

delete from public.notifications
where type like 'AI_%'
   or type='AI_FB_SENT';

drop table if exists public.ai_generation_outputs cascade;
drop table if exists public.ai_generation_jobs cascade;
drop table if exists public.ai_generation_requests cascade;
