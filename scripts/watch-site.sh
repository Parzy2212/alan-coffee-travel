#!/usr/bin/env bash
# Fails when a page of the shop does not answer in two rounds a minute apart. Used by .github/workflows/watch-site.yml.
set -uo pipefail
site="${1:-https://alancoffeetravel.com}"
pause="${2:-60}"

round() {
  bad=()
  for path in / /destinations /pos /api/ping; do
    # A redirect counts as an answer, as in the watcher on the shop's own PC
    code=$(curl -s -o /dev/null -m 20 --retry 2 --retry-connrefused -w '%{http_code}' "$site$path")
    [[ "$code" =~ ^[23] ]] || bad+=("$path ($code)")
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
