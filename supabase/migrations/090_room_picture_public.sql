-- Migration 090: visitors may read the homepage's room picture setting (room_image_url), as they already can hero_image_url.
-- Every other site setting stays closed. Works with the site version before and after it.
ALTER POLICY "anon: select public site_settings" ON public.site_settings
  USING (key IN ('hero_image_url', 'room_image_url'));
