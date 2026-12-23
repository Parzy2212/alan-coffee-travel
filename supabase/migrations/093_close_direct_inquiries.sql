-- 093: visitors no longer write to inquiries directly; only /api/inquiry does (submit_inquiry, 091).
-- Run at least 35 days AFTER that website is live: public/sw.js keeps an old page's files for 30 days and shows that page on
-- a slow network. Such a page still writes directly and says "sent" without
-- looking at the answer, so closing this too early would lose those requests silently.
BEGIN;
SET LOCAL lock_timeout = '5s';

DROP POLICY "public insert inquiries" ON public.inquiries;
REVOKE ALL ON public.inquiries FROM PUBLIC, anon, authenticated;
COMMIT;
