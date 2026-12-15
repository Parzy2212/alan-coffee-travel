#!/usr/bin/env bash
# Local copy only (Docker pgf), never Supabase: five phones send the same one-time code at the same moment;
# exactly one may win.
# usage: scripts/test-clock-concurrent.sh <copy with 084> <active staff id of the real shop> [rounds]
set -euo pipefail
db=$1; staff=$2; rounds=${3:-20}; bad=0
q() { docker exec -i pgf psql -U postgres -d "$db" -qAtX -v ON_ERROR_STOP=1 -c "$1"; }
for i in $(seq "$rounds"); do
  code="concurrent-$i-$RANDOM$RANDOM"
  q "DELETE FROM attendance WHERE staff_id = '$staff' AND date = (now() AT TIME ZONE 'Asia/Vientiane')::date;
     INSERT INTO clock_verifications (code_hash, staff_id, action, expires_at, photo_path)
     VALUES (encode(sha256('$code'), 'hex'), '$staff', 'in', now() + interval '2 minutes', '$staff/$code.jpg');
     INSERT INTO storage.objects (bucket_id, name) VALUES ('clock-proofs', '$staff/$code.jpg')"
  lat=$(q "SELECT trim(value) FROM site_settings WHERE key = 'shop_lat'")
  lng=$(q "SELECT trim(value) FROM site_settings WHERE key = 'shop_lng'")
  # every session sleeps until the same instant, so they really collide
  at=$(q "SELECT extract(epoch FROM clock_timestamp()) + 2")
  out=$(for _ in 1 2 3 4 5; do
    q "SELECT pg_sleep(greatest(0, $at - extract(epoch FROM clock_timestamp())));
       SET ROLE anon;
       SELECT r->>'success', coalesce(r->>'error', r->>'result') FROM (SELECT clock_code_submit('$code', $lat, $lng, 5) r) x" &
  done; wait)
  ok=$(grep -c '^true|ok$' <<<"$out" || true)
  used=$(grep -c '^false|CODE_USED$' <<<"$out" || true)
  if [ "$ok" != 1 ] || [ "$used" != 4 ]; then bad=$((bad + 1)); echo "round $i: $out"; fi
done
echo "$((rounds - bad))/$rounds rounds: one phone accepted, four refused"
[ "$bad" = 0 ]
