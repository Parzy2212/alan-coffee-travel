-- Undo 095. Look first: SELECT count(*) FROM public.pos_reports; the reports in it are lost.
DROP FUNCTION public.pos_report_submit(uuid, uuid, text, boolean, text, jsonb, uuid, timestamptz);
DROP TABLE public.pos_reports;
