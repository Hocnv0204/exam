-- questions.prompt có thể chứa lời giải/đáp án, nên học sinh không được đọc thẳng
-- bảng này qua PostgREST. Đề được trả qua Edge Function (service_role) sau khi lọc.
-- Quyền của admin và service_role giữ nguyên.
DROP POLICY IF EXISTS "Student read assigned homework questions" ON public.questions;
