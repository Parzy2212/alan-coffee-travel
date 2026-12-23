// What visitors may read of a guide. The database refuses the rest (phone, contact_*, facebook, user_id; migration 092),
// so never select('*') from guides with the public key.
export const GUIDE_COLUMNS = 'id, name, slug, photo_url, profile_photo_url, cover_photo_url, gallery_photos, province, districts, languages, languages_spoken, specialties, bio, bio_en, bio_th, bio_lo, experience_years, years_experience, is_verified, verified, featured, active, status, rating_avg, review_count'
