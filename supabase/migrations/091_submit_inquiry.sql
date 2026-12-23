-- 091: one place that writes a visitor's request. Called only by the website's own server (/api/inquiry, service_role).
-- It checks the fields, limits how many one sender can save, saves once per id, and tells the owner on Telegram.
-- Run BEFORE the website that uses it. Nothing existing changes: the old pages keep working.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.inquiries ADD COLUMN phone text;

-- who sent when, only to count; rows older than a day go at the next request
CREATE TABLE public.inquiry_sends (
  scope   text        NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_inquiry_sends_scope ON public.inquiry_sends (scope, sent_at);
ALTER TABLE public.inquiry_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inquiry_sends FROM PUBLIC, anon, authenticated;

-- Returns 'saved', 'invalid' or 'too_many'.
CREATE FUNCTION public.submit_inquiry(
  p_id uuid, p_scope text, p_kind text, p_name text, p_phone text, p_email text, p_message text,
  p_country text DEFAULT NULL, p_date date DEFAULT NULL, p_group int DEFAULT NULL,
  p_guide_id uuid DEFAULT NULL, p_experience_id uuid DEFAULT NULL
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_name    text := btrim(COALESCE(p_name, ''));
  -- Lao and Thai digits become 0-9, so the number can be checked here and tapped in /admin
  v_phone   text := NULLIF(btrim(translate(COALESCE(p_phone, ''), '໐໑໒໓໔໕໖໗໘໙๐๑๒๓๔๕๖๗๘๙', '01234567890123456789')), '');
  v_email   text := NULLIF(btrim(COALESCE(p_email, '')), '');
  v_message text := btrim(COALESCE(p_message, ''));
  v_country text := NULLIF(btrim(COALESCE(p_country, '')), '');
  v_hour    int;
BEGIN
  IF p_scope IS NULL OR char_length(p_scope) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'invalid scope';
  END IF;
  IF p_id IS NULL OR p_kind IS NULL OR p_kind NOT IN ('web', 'guide_application')
     OR char_length(v_name) NOT BETWEEN 1 AND 100
     OR char_length(v_message) > 3000 OR (p_kind = 'web' AND v_message = '')
     OR (v_phone IS NULL AND v_email IS NULL)
     OR (v_phone IS NOT NULL AND (char_length(v_phone) > 40 OR char_length(regexp_replace(v_phone, '\D', '', 'g')) < 6))
     OR (v_email IS NOT NULL AND (char_length(v_email) > 200 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'))
     OR char_length(v_country) > 100
     OR p_group NOT BETWEEN 1 AND 100 THEN
    RETURN 'invalid';
  END IF;

  -- one request at a time, so the counts below are exact
  PERFORM pg_advisory_xact_lock(hashtextextended('submit_inquiry', 0));

  -- the answer to the first try got lost and the form sent it again
  IF EXISTS (SELECT 1 FROM public.inquiries WHERE id = p_id) THEN RETURN 'saved'; END IF;

  DELETE FROM public.inquiry_sends WHERE sent_at < now() - INTERVAL '1 day';
  IF (SELECT count(*) FROM public.inquiry_sends WHERE scope = p_scope AND sent_at > now() - INTERVAL '1 hour') >= 5 THEN
    RETURN 'too_many';
  END IF;

  -- a guide or trip that is gone must not lose the request
  INSERT INTO public.inquiries (id, name, phone, email, message, country, preferred_date, group_size, guide_id, experience_id, contact_via, status)
  VALUES (p_id, v_name, v_phone, v_email, v_message, v_country, p_date, p_group,
          (SELECT id FROM public.guides WHERE id = p_guide_id),
          (SELECT id FROM public.experiences WHERE id = p_experience_id),
          p_kind, 'new')
  ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN RETURN 'saved'; END IF;
  INSERT INTO public.inquiry_sends (scope) VALUES (p_scope);

  -- no personal data in the chat; at most 20 an hour, then one last alert that says so
  SELECT count(*) INTO v_hour FROM public.inquiry_sends WHERE sent_at > now() - INTERVAL '1 hour';
  IF v_hour = 21 THEN
    PERFORM public.cash_notify(E'มีข้อความจากเว็บเกิน 20 ข้อความใน 1 ชั่วโมง ข้อความต่อไปจะไม่แจ้งทีละข้อความ\nดูทั้งหมดที่ alancoffeetravel.com/admin แท็บข้อความ');
  ELSIF v_hour <= 20 THEN
    PERFORM public.cash_notify(
      CASE p_kind WHEN 'guide_application' THEN 'มีคนสมัครเป็นไกด์' ELSE 'มีข้อความใหม่จากเว็บ' END
      || ' เลขที่ ' || upper(left(p_id::text, 8)) || E'\nดูที่ alancoffeetravel.com/admin แท็บข้อความ');
  END IF;
  RETURN 'saved';
END
$function$;

REVOKE ALL ON FUNCTION public.submit_inquiry(uuid, text, text, text, text, text, text, text, date, int, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_inquiry(uuid, text, text, text, text, text, text, text, date, int, uuid, uuid) TO service_role;
COMMIT;
