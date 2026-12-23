-- 092: a guide's contact details are no longer public; visitors ask the shop.
-- Run AFTER the website that uses lib/guide-columns.ts is live: older pages read every column and would show an error.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- every column except phone, facebook, contact_* and user_id; a column added later stays private until it is listed
REVOKE ALL ON public.guides FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, name, photo_url, province, districts, languages, specialties, bio, experience_years, is_verified, status,
  created_at, slug, profile_photo_url, cover_photo_url, gallery_photos, bio_en, bio_th, bio_lo, languages_spoken,
  years_experience, verified, featured, active, rating_avg, review_count, accepting_bookings) ON public.guides TO anon;
COMMIT;
