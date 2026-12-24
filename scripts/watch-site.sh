#!/usr/bin/env bash
# Fails when a page of the shop does not answer in two rounds a minute apart. Used by .github/workflows/watch-site.yml.
set -uo pipefail
site="${1:-https://alancoffeetravel.com}"
pause="${2:-60}"
wait="${3:-20}"

round() {
  bad=()
  for path in / /destinations /pos /api/ping; do
    # No curl retries: with every page hanging, both rounds must end before the job's timeout, because a job
    # stopped by the timeout is cancelled and not failed
    got=$(curl -sL -o /dev/null -m "$wait" -w '%{http_code} %{content_type}' "$site$path")
    # A page must also be a web page: the home page once answered 200 with an icon file
    want='200 text/html*'
    [[ "$path" == /api/* ]] && want='200 *'
    [[ "$got" == $want ]] || bad+=("$path ($got)")
  done
}

round
if ((${#bad[@]})); then
  echo "Round 1 failed: ${bad[*]}"
  sleep "$pause"
  round
fi
if ((${#bad[@]})); then
  echo "::error title=Website down::${bad[*]}"
  exit 1
fi
echo "OK: all pages answer"
