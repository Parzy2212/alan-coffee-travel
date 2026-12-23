-- 092: visitors no longer write to inquiries directly, and a guide's contact details are no longer public.
-- Run AFTER 091 and after the website that uses /api/inquiry is live: the pages before it need both.
BEGIN;
SET LOCAL lock_timeout = '5s';

DROP POLICY "public insert inquiries" ON public.inquiries;
REVOKE ALL ON public.inquiries FROM PUBLIC, anon, authenticated;

-- every column except phone, facebook, contact_* and user_id; a column added later stays private until it is listed
REVOKE ALL ON public.guides FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, name, photo_url, province, districts, languages, specialties, bio, experience_years, is_verified, status,
  created_at, slug, profile_photo_url, cover_photo_url, gallery_photos, bio_en, bio_th, bio_lo, languages_spoken,
  years_experience, verified, featured, active, rating_avg, review_count, accepting_bookings) ON public.guides TO anon;
COMMIT;
