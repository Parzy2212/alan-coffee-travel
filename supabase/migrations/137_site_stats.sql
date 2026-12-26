-- 137: visit statistics of the public website. Only adds tables and functions; nothing existing changes.
-- Written by the website's own server (/api/track), read by /admin through it (/api/admin/db/stats), both as
-- service_role. No cookie, no IP address, no name is stored. Days are days in Vientiane.
-- Run BEFORE the website that uses it, inside one transaction. Undo: rollback-137.sql.
SET LOCAL lock_timeout = '5s';

-- the parts of the business that count on their own; add 'stays' or 'cafe' with one INSERT in a later migration
CREATE TABLE public.site_areas (area text PRIMARY KEY CHECK (area ~ '^[a-z]{2,20}$'));
INSERT INTO public.site_areas VALUES ('travel');

-- append only
CREATE TABLE public.site_events (
  id      bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at      timestamptz NOT NULL DEFAULT now(),
  day     date        NOT NULL,
  area    text        NOT NULL REFERENCES public.site_areas(area),
  visitor bigint      NOT NULL, -- hash of a random salt of that day, the address and the browser; says nothing on another day
  visit   bigint      NOT NULL,
  kind    text        NOT NULL CHECK (kind IN ('view', 'alive', 'engage', 'click', 'form', 'photo', 'pin', 'lang', 'vital', 'error')),
  path    text        NOT NULL CHECK (char_length(path) <= 160),
  label   text        CHECK (char_length(label) <= 20),
  target  text        CHECK (char_length(target) <= 120),
  n       integer,
  scroll  smallint    CHECK (scroll BETWEEN 0 AND 100),
  info    jsonb       CHECK (octet_length(info::text) <= 700) -- where the visit came from and on what; on its first row only
);
CREATE INDEX site_events_day ON public.site_events (day);
CREATE INDEX site_events_visitor ON public.site_events (visitor, id);
CREATE SEQUENCE public.site_visit_seq;

-- today's salt only: once it is gone (from the backups too), a stored hash cannot be matched to an address again
CREATE TABLE public.site_salt (day date PRIMARY KEY, salt bytea NOT NULL);
-- how much each sender sent today (bucket 0: everybody), to stop a flood
CREATE TABLE public.site_rate (day date NOT NULL, bucket bigint NOT NULL, minute integer NOT NULL, n integer NOT NULL, PRIMARY KEY (bucket, day, minute));
-- page views of programs that say they are programs; nothing else is kept of them
CREATE TABLE public.site_bots (day date NOT NULL, area text NOT NULL REFERENCES public.site_areas(area), n integer NOT NULL, PRIMARY KEY (day, area));
-- "ready for the next step?": a proposal, the owner changes it in /admin
CREATE TABLE public.site_targets (area text NOT NULL REFERENCES public.site_areas(area), key text NOT NULL CHECK (key IN ('visitors_per_day', 'contacts_30d')),
  value integer NOT NULL CHECK (value BETWEEN 1 AND 100000), PRIMARY KEY (area, key));
INSERT INTO public.site_targets VALUES ('travel', 'visitors_per_day', 30), ('travel', 'contacts_30d', 15);

ALTER TABLE public.site_areas   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_events  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_salt    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_rate    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_bots    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_targets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.site_areas, public.site_events, public.site_salt, public.site_rate, public.site_bots, public.site_targets
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.site_visit_seq, public.site_events_id_seq FROM PUBLIC, anon, authenticated, service_role;

-- ids only grow and only the oldest rows are deleted, so this needs no counting
CREATE FUNCTION public.site_stats_rows() RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT COALESCE(max(id) - min(id) + 1, 0) FROM public.site_events $function$;

-- Returns 'ok', 'bot', 'limited' (this sender or today's total is over) or 'full' (as many rows as the report
-- can still read quickly; the next day the oldest days make room).
CREATE FUNCTION public.site_stats_add(p_ip text, p_ua text, p_bot boolean, p_info jsonb, p_events jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_day     date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
  v_minute  integer := (extract(epoch FROM now()) / 60)::bigint % 1440;
  v_count   integer;
  v_salt    bytea;
  v_sender  bigint;
  v_visitor bigint;
  v_visit   bigint;
  v_new     boolean := false;
BEGIN
  IF p_ip IS NULL OR char_length(p_ip) NOT BETWEEN 1 AND 100 OR p_ua IS NULL OR char_length(p_ua) > 400
     OR jsonb_typeof(p_events) IS DISTINCT FROM 'array' OR jsonb_array_length(p_events) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'invalid call';
  END IF;
  v_count := jsonb_array_length(p_events);
  -- one batch at a time, so the limits are exact and two batches of one visitor do not start two visits
  PERFORM pg_advisory_xact_lock(hashtextextended('site_stats', 0));

  SELECT salt INTO v_salt FROM public.site_salt WHERE day = v_day;
  IF NOT FOUND THEN
    DELETE FROM public.site_salt WHERE day < v_day;
    DELETE FROM public.site_rate WHERE day < v_day;
    v_salt := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));
    INSERT INTO public.site_salt VALUES (v_day, v_salt);
    -- the newest days that fit in 100000 rows stay
    DELETE FROM public.site_events WHERE day < (
      SELECT min(day) FROM (SELECT day, sum(count(*)) OVER (ORDER BY day DESC) AS kept FROM public.site_events GROUP BY day) d WHERE kept <= 100000);
  END IF;
  IF public.site_stats_rows() + v_count > 120000 THEN RETURN 'full'; END IF;
  v_sender := ('x' || encode(substr(sha256(v_salt || convert_to(p_ip, 'UTF8')), 1, 8), 'hex'))::bit(64)::bigint;

  -- 120 a minute and 3000 a day from one address (many phones may share one), 10000 a day from everybody
  IF COALESCE((SELECT n FROM public.site_rate WHERE bucket = v_sender AND day = v_day AND minute = v_minute), 0) + v_count > 120
     OR COALESCE((SELECT sum(n) FROM public.site_rate WHERE bucket = v_sender AND day = v_day), 0) + v_count > 3000
     OR COALESCE((SELECT n FROM public.site_rate WHERE bucket = 0 AND day = v_day AND minute = -1), 0) + v_count > 10000 THEN
    RETURN 'limited';
  END IF;
  INSERT INTO public.site_rate AS r VALUES (v_day, v_sender, v_minute, v_count), (v_day, 0, -1, v_count)
    ON CONFLICT (bucket, day, minute) DO UPDATE SET n = r.n + EXCLUDED.n;

  IF p_bot THEN
    INSERT INTO public.site_bots AS b
      SELECT v_day, e.value->>'a', count(*) FROM jsonb_array_elements(p_events) e WHERE e.value->>'k' = 'view' GROUP BY 2
      ON CONFLICT (day, area) DO UPDATE SET n = b.n + EXCLUDED.n;
    RETURN 'bot';
  END IF;

  v_visitor := ('x' || encode(substr(sha256(v_salt || convert_to(p_ip || '|' || p_ua, 'UTF8')), 1, 8), 'hex'))::bit(64)::bigint;
  -- the same visit until nothing came for 30 minutes; without a page view it is somebody who left the page open
  -- and came back to it, so it goes on with the last visit of the day
  SELECT visit INTO v_visit FROM (SELECT visit, at FROM public.site_events WHERE visitor = v_visitor AND day = v_day ORDER BY id DESC LIMIT 1) last
    WHERE last.at > now() - INTERVAL '30 minutes' OR NOT p_events @> '[{"k":"view"}]';
  IF NOT FOUND THEN
    v_visit := nextval('public.site_visit_seq');
    v_new := true;
  END IF;

  INSERT INTO public.site_events (day, area, visitor, visit, kind, path, label, target, n, scroll, info)
  SELECT v_day, e.value->>'a', v_visitor, v_visit, e.value->>'k', e.value->>'p', e.value->>'l', e.value->>'t',
         (e.value->>'n')::integer, (e.value->>'s')::smallint,
         CASE WHEN v_new AND e.ordinality = 1 AND jsonb_typeof(p_info) = 'object' AND octet_length(p_info::text) <= 700 THEN jsonb_strip_nulls(p_info) END
  FROM jsonb_array_elements(p_events) WITH ORDINALITY e
  -- "a person" is noted once a visit and speed is measured on its first page only: they would fill the space
  WHERE e.value->>'k' NOT IN ('alive', 'vital') OR NOT EXISTS (SELECT 1 FROM public.site_events x
    WHERE x.visitor = v_visitor AND x.visit = v_visit AND x.kind = e.value->>'k' AND x.label IS NOT DISTINCT FROM e.value->>'l')
  ORDER BY e.ordinality;
  RETURN 'ok';
END
$function$;

-- A stored visitor differs every day, so counting different ones over many days counts people per day.
-- The numbers of one period. p_area NULL: every area together, counted from the events themselves, so a person who
-- looked at two areas is one person. A visit counts when it did more than load pages (touched, scrolled, clicked or
-- stayed 10 seconds); the others are listed apart as possible programs.
CREATE FUNCTION public.site_stats_totals(p_area text, p_from date, p_to date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH v AS (
    SELECT visit, visitor, day,
           bool_or(kind NOT IN ('view', 'vital', 'error')) AS alive,
           bool_or(kind = 'view' AND (p_area IS NULL OR area = p_area)) AS seen,
           count(*) FILTER (WHERE kind = 'view' AND (p_area IS NULL OR area = p_area)) AS views,
           count(*) FILTER (WHERE (kind = 'click' AND label IN ('whatsapp', 'phone', 'facebook') OR kind = 'form' AND label = 'sent') AND (p_area IS NULL OR area = p_area)) AS contacts,
           bool_or((info->>'ret')::boolean) AS came_back
    FROM public.site_events WHERE day BETWEEN p_from AND p_to GROUP BY visit, visitor, day
  )
  SELECT jsonb_build_object(
    'visitors', count(DISTINCT visitor) FILTER (WHERE alive AND seen),
    'returning_visitors', count(DISTINCT visitor) FILTER (WHERE alive AND seen AND came_back),
    'visits', count(*) FILTER (WHERE alive AND seen),
    'views', COALESCE(sum(views) FILTER (WHERE alive AND seen), 0),
    'contact_visits', count(*) FILTER (WHERE alive AND seen AND contacts > 0),
    'contact_actions', COALESCE(sum(contacts) FILTER (WHERE alive AND seen), 0),
    'silent_visits', count(*) FILTER (WHERE seen AND NOT alive),
    'bot_views', (SELECT COALESCE(sum(n), 0) FROM public.site_bots WHERE day BETWEEN p_from AND p_to AND (p_area IS NULL OR area = p_area))
  ) FROM v
$function$;

CREATE FUNCTION public.site_stats_report(p_area text, p_days integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' SET jit TO off SET work_mem TO '32MB'
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Vientiane')::date;
  v_from  date;
  v_since date;
  v_lists jsonb;
BEGIN
  IF p_days IS NULL OR p_days NOT IN (1, 7, 30, 90) OR (p_area IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.site_areas WHERE area = p_area)) THEN
    RAISE EXCEPTION 'invalid period or area';
  END IF;
  v_from := v_today - (p_days - 1);
  SELECT min(day) INTO v_since FROM public.site_events WHERE p_area IS NULL OR area = p_area;

  WITH period AS MATERIALIZED (
    SELECT * FROM public.site_events WHERE day BETWEEN v_from AND v_today
  ), alive AS (
    SELECT visit FROM period GROUP BY visit HAVING bool_or(kind NOT IN ('view', 'vital', 'error'))
  ), e AS MATERIALIZED (
    SELECT p.* FROM period p JOIN alive USING (visit) WHERE p_area IS NULL OR p.area = p_area
  ), visits AS MATERIALIZED (
    SELECT visit, visitor, day,
           min(id) FILTER (WHERE kind = 'view' AND path = '/map' OR kind = 'pin' OR kind = 'click' AND label = 'map') AS map_id,
           max(id) FILTER (WHERE kind = 'click' AND label IN ('whatsapp', 'phone', 'facebook') OR kind = 'form' AND label = 'sent') AS contact_id
    FROM e GROUP BY visit, visitor, day HAVING bool_or(kind = 'view')
  ), first_info AS (
    SELECT DISTINCT ON (visit) visit, info FROM period WHERE info IS NOT NULL ORDER BY visit, id
  ), switched AS (
    SELECT DISTINCT ON (visit) visit, label FROM e WHERE kind = 'lang' ORDER BY visit, id DESC
  ), dims AS (
    SELECT v.visit, v.contact_id IS NOT NULL AS contacted, COALESCE(f.info, '{}') AS info, s.label AS switched
    FROM visits v LEFT JOIN first_info f USING (visit) LEFT JOIN switched s USING (visit)
  ), named AS (
    SELECT k.list, k.name, count(*) AS n, count(*) FILTER (WHERE d.contacted) AS contacted
    FROM dims d CROSS JOIN LATERAL (VALUES
      ('sources', COALESCE(lower(d.info->>'us'), d.info->>'ref', '')),
      ('campaigns', NULLIF(concat_ws(' / ', d.info->>'us', d.info->>'um', d.info->>'uc'), '')),
      ('countries', COALESCE(d.info->>'cc', '')),
      ('cities', NULLIF(concat_ws(', ', d.info->>'city', d.info->>'rg', d.info->>'cc'), d.info->>'cc')),
      ('languages', COALESCE(d.switched, d.info->>'lang', '')),
      ('browser_languages', COALESCE(d.info->>'bl', '')),
      ('devices', COALESCE(d.info->>'dev', '')),
      ('browsers', COALESCE(d.info->>'br', '')),
      ('systems', COALESCE(d.info->>'os', '')),
      ('widths', COALESCE(d.info->>'w', '')),
      ('networks', COALESCE(d.info->>'net', ''))
    ) k(list, name)
    WHERE k.name IS NOT NULL GROUP BY k.list, k.name
  ), ranked AS (
    SELECT list, jsonb_agg(jsonb_build_object('name', name, 'n', n, 'contacted', contacted) ORDER BY n DESC, name) AS rows
    FROM (SELECT *, row_number() OVER (PARTITION BY list ORDER BY n DESC, name) AS r FROM named) x WHERE r <= 12 GROUP BY list
  ), per_visit_page AS (
    SELECT path, visit, visitor, day, count(*) FILTER (WHERE kind = 'view') AS views, min(id) FILTER (WHERE kind = 'view') AS first_view,
           COALESCE(sum(n) FILTER (WHERE kind = 'engage'), 0) AS seconds, max(scroll) AS scroll
    FROM e WHERE kind IN ('view', 'engage') GROUP BY path, visit, visitor, day
  ), pages AS (
    SELECT p.path AS name, sum(p.views) AS n, count(DISTINCT p.visitor) AS visitors,
           round(sum(p.seconds)::numeric / NULLIF(sum(p.views), 0)) AS seconds, round(avg(p.scroll)) AS scroll,
           count(*) FILTER (WHERE v.contact_id > p.first_view) AS contacted
    FROM per_visit_page p JOIN visits v USING (visit) GROUP BY p.path HAVING sum(p.views) > 0 ORDER BY 2 DESC, 1 LIMIT 30
  ), entries AS (
    SELECT path AS name, count(*) AS n FROM (SELECT DISTINCT ON (visit) visit, path FROM e WHERE kind = 'view' ORDER BY visit, id) x
    GROUP BY path ORDER BY 2 DESC, 1 LIMIT 12
  ), actions AS (
    SELECT kind, COALESCE(label, '') AS label, COALESCE(target, '') AS target, count(*) AS n, count(DISTINCT visit) AS visits
    FROM e WHERE kind IN ('click', 'form', 'photo', 'pin', 'lang') AND visit IN (SELECT visit FROM visits)
    GROUP BY 1, 2, 3 ORDER BY 4 DESC, 1, 2, 3 LIMIT 60
  ), problems AS (
    -- problems are looked for in every page load, also of visits that left at once
    SELECT label, CASE WHEN label = '404' THEN '' ELSE COALESCE(target, '') END AS target, path, count(*) AS n
    FROM period WHERE kind = 'error' AND (p_area IS NULL OR area = p_area) GROUP BY 1, 2, 3 ORDER BY 4 DESC, 3 LIMIT 30
  ), speed AS (
    SELECT label, CASE WHEN GROUPING(path) = 1 THEN NULL ELSE path END AS path, count(*) AS n,
           round(percentile_cont(0.75) WITHIN GROUP (ORDER BY n)) AS p75
    FROM period WHERE kind = 'vital' AND (p_area IS NULL OR area = p_area) GROUP BY GROUPING SETS ((label), (label, path))
  )
  SELECT jsonb_build_object(
    'lists', COALESCE((SELECT jsonb_object_agg(list, rows) FROM ranked), '{}'),
    'pages', COALESCE((SELECT jsonb_agg(to_jsonb(pages) ORDER BY n DESC, name) FROM pages), '[]'),
    'entries', COALESCE((SELECT jsonb_agg(to_jsonb(entries) ORDER BY n DESC, name) FROM entries), '[]'),
    'actions', COALESCE((SELECT jsonb_agg(to_jsonb(actions) ORDER BY n DESC, kind, label, target) FROM actions), '[]'),
    'problems', COALESCE((SELECT jsonb_agg(to_jsonb(problems) ORDER BY n DESC, path) FROM problems), '[]'),
    'speed', COALESCE((SELECT jsonb_agg(to_jsonb(speed) ORDER BY label, path NULLS FIRST) FROM speed WHERE path IS NULL OR n >= 5), '[]'),
    'funnel', (SELECT jsonb_build_object('visits', count(*), 'map', count(map_id), 'contact_after_map', count(*) FILTER (WHERE contact_id > map_id),
                 'contact', count(contact_id)) FROM visits),
    'days', (
      SELECT jsonb_agg(jsonb_build_object('day', g.day::date, 'visitors', COALESCE(d.visitors, 0), 'views', COALESCE(d.views, 0), 'contacts', COALESCE(d.contacts, 0)) ORDER BY g.day)
      -- one day alone says nothing on a chart: "today" shows the week
      FROM generate_series(v_today - (GREATEST(p_days, 7) - 1), v_today, INTERVAL '1 day') g(day)
      LEFT JOIN (
        SELECT day, count(DISTINCT visitor) AS visitors, sum(views) AS views, count(*) FILTER (WHERE contacts > 0) AS contacts
        FROM (SELECT day, visit, visitor, count(*) FILTER (WHERE kind = 'view' AND (p_area IS NULL OR area = p_area)) AS views,
                     count(*) FILTER (WHERE (kind = 'click' AND label IN ('whatsapp', 'phone', 'facebook') OR kind = 'form' AND label = 'sent') AND (p_area IS NULL OR area = p_area)) AS contacts
              FROM public.site_events WHERE day BETWEEN v_today - (GREATEST(p_days, 7) - 1) AND v_today
              GROUP BY day, visit, visitor HAVING bool_or(kind NOT IN ('view', 'vital', 'error'))) x
        WHERE views > 0 GROUP BY day
      ) d ON d.day = g.day::date)
  ) INTO v_lists;

  RETURN v_lists || jsonb_build_object(
    'area', p_area, 'period_days', p_days, 'today', v_today, 'from', v_from, 'collecting_since', v_since,
    'current', public.site_stats_totals(p_area, v_from, v_today),
    'previous', public.site_stats_totals(p_area, v_from - p_days, v_from - 1),
    -- a comparison is only fair when counting had started before the earlier period did
    'comparable', COALESCE(v_since <= v_from - p_days, false),
    'next_step', jsonb_build_object(
      'full_days', LEAST(30, GREATEST(0, v_today - COALESCE(v_since, v_today) - 1)),
      'last30', public.site_stats_totals(p_area, v_today - 30, v_today - 1),
      'targets', COALESCE((SELECT jsonb_object_agg(key, value) FROM public.site_targets WHERE area = p_area), '{}')),
    'stopped', CASE WHEN public.site_stats_rows() > 119980 THEN 'full'
                    WHEN COALESCE((SELECT n FROM public.site_rate WHERE bucket = 0 AND day = v_today AND minute = -1), 0) > 9980 THEN 'limited' END,
    'rows', public.site_stats_rows(), 'max_rows', 120000
  );
END
$function$;

CREATE FUNCTION public.site_stats_set_target(p_area text, p_key text, p_value integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_value IS NULL OR p_value NOT BETWEEN 1 AND 100000 OR p_key IS NULL OR p_key NOT IN ('visitors_per_day', 'contacts_30d')
     OR NOT EXISTS (SELECT 1 FROM public.site_areas WHERE area = p_area) THEN
    RETURN false;
  END IF;
  INSERT INTO public.site_targets VALUES (p_area, p_key, p_value) ON CONFLICT (area, key) DO UPDATE SET value = EXCLUDED.value;
  RETURN true;
END
$function$;

REVOKE ALL ON FUNCTION public.site_stats_rows(), public.site_stats_add(text, text, boolean, jsonb, jsonb), public.site_stats_totals(text, date, date),
  public.site_stats_report(text, integer), public.site_stats_set_target(text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.site_stats_add(text, text, boolean, jsonb, jsonb), public.site_stats_report(text, integer),
  public.site_stats_set_target(text, text, integer) TO service_role;
