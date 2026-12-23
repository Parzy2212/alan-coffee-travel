-- 093: visitors no longer write to inquiries directly; only /api/inquiry does (submit_inquiry, 091).
-- Run at least 7 days AFTER that website is live. A page opened before it still writes directly and says "sent" without
-- looking at the answer, so closing this too early would lose those requests silently.
BEGIN;
SET LOCAL lock_timeout = '5s';

DROP POLICY "public insert inquiries" ON public.inquiries;
REVOKE ALL ON public.inquiries FROM PUBLIC, anon, authenticated;
COMMIT;
