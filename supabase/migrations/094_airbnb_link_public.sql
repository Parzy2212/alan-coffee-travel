-- Migration 094: visitors may read the homepage's Airbnb link (airbnb_url), as they already can its pictures.
-- Every other site setting stays closed. Works with the site version before and after it.
ALTER POLICY "anon: select public site_settings" ON public.site_settings
  USING (key IN ('hero_image_url', 'room_image_url', 'airbnb_url'));
