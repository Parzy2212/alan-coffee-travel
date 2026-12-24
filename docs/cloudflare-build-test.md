# Testing routes on a real Cloudflare build

`main` deploys straight to the live site and `next build` does not exercise the `next-on-pages` output.
On 2026-10-05 the homepage passed `next build` and then returned the bytes of `favicon.ico` with status 200 on the live site.
Run this before a change to how any route is served.

```bash
# from a clean export of the commit you want to test
git archive HEAD | tar -x -C <scratch>/build-test
docker run -d --name nop-test --env-file <file with NEXT_PUBLIC_SUPABASE_URL/ANON_KEY> \
  -e NEXT_TELEMETRY_DISABLED=1 -p 8788:8788 -v "<scratch>/build-test:/src:ro" node:20 sleep infinity
docker exec nop-test bash -c 'cp -r /src /app && cd /app && npm ci && npm run pages:build'
docker exec -d nop-test bash -c 'cd /app && npx --yes wrangler@3 pages dev .vercel/output/static \
  --ip 0.0.0.0 --port 8788 --compatibility-flag=nodejs_compat --compatibility-date=2024-09-23'
curl -si http://localhost:8788/            # check status AND content-type, not just 200
curl -si http://localhost:8788/<each route you touched>
docker rm -f nop-test
```

- Use `MSYS_NO_PATHCONV=1` before `docker run` in Git Bash on Windows, or the `-v` path gets mangled.
- `next/font/google` fetches inside the container fail intermittently (`Cannot read properties of null (reading '1')`
  in the font loader) — that's network flakiness, just re-run `pages:build`.
- Check `content-type` and body, not only the status code — the favicon incident was a `200`.
- Then open `http://localhost:8788` in Chrome DevTools MCP (desktop 1440 and mobile 390).
- If the bug can't be reproduced/cleared locally, don't push to `main` — there is no preview deploy for Cloudflare.
