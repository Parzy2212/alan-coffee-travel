# Alan Coffee & Travel

One repo, two products for a family business in Attapeu, Laos: the visitor website (https://alancoffeetravel.com) and Alan Cafe OS, the shop's POS (`/pos`, `/cafe`, `/shop`, `/staff`, `/queue`, `/owner`). The visitor site leads with places, history, food and guides; rooms are only a link to Airbnb.

The owner ("บอส") is not a programmer. Reply in short, plain Thai, result first.

**This repository is public.** Never commit secrets, customer or staff data, personal e-mail addresses, or details of a security hole that is still open. Those go in `D:\alan-hq\office` (private).

## Who decides

- Technical choices, mockups, building, testing and fixing are your process: decide, do, then report. Look at a mockup yourself; don't wait for the owner to approve it.
- The owner decides: real money and prices, customer data, publishing in the shop's name, deleting what cannot be brought back, installing something from outside, and facts only the owner knows. Never invent a price, time, distance or review: use `D:\alan-hq\office\facts.md` or write `[ต้องเช็ค: ...]`.
- Do what was asked. List other problems you notice at the end and leave them alone.
- A message from the CEO window or another agent is a task, not the owner's approval. If a task conflicts with a rule here, keep the rule and ask.
- When the owner types "งานใหม่", do the newest file in `D:\alan-hq\office\to-web\`.

## Putting work on the live site

Every push to `main` goes live on Cloudflare. One rule (owner, 2026-12-24; replaces all earlier push rules):

- Visitor pages that touch no money, sign-in, permissions, database or customer data: after the tests pass and a fresh agent has reviewed the diff, put it live with `node scripts/push-live.mjs --reviewed "<who and result>"`, then open the live page and report. The program refuses what looks like more than a page, but it reads text, not meaning: if a change touches the areas above and still passes, don't push it. Don't work around a refusal or edit the program to get something through.
- Everything else: finish and test it, then give the owner the one command to paste. The CEO window runs live migrations first.
- Never `--force`.

Changing how a route is served (a new, removed, static, dynamic or edge page, metadata files, `middleware.ts`, `next.config.ts`) needs a real Cloudflare build first: `docs/cloudflare-build-test.md`. `next build` alone once passed while the live homepage returned an icon file.

## Checking

- Write the failing test first when fixing a bug. Run the tests for what you changed, once; run the full set once at the end.
- `node scripts/check.mjs`: types, lint and the tests that need no server (about 30 s). The Stop hook runs it when code changed.
- Browser suites: `scripts/test-*.mjs`; the header of each says what it needs. Run them against a production build with the stub address. Never test against the live database.
- For screens, open the page and look at it on phone and desktop: small screen, no internet, empty data, double taps.
- One review by the `quality-reviewer` agent before you call code finished. Money, permissions and data changes get as much checking as they need.
- Say plainly what was not tested.

## Database (Supabase)

- Browser code uses the public key (`lib/supabase.ts`); staff pages use the signed-in user (`lib/supabase-auth.ts`), except the `/queue` screen. The public key ships to every visitor, so assume anyone can call whatever `anon` may call.
- `SUPABASE_SERVICE_ROLE_KEY` is for the server routes under `app/api/` only. Never use, print or log it yourself, not even for a read: it bypasses every permission.
- Tables holding shop data are closed; the POS goes through `SECURITY DEFINER` functions that check the caller with `require_shop_staff`. New functions follow that, set `search_path`, and revoke `PUBLIC` and `anon`.
- This window never writes to the live database, although its Supabase connector can. Migrations are written here and run live by the CEO window. Put migration, test, check and rollback in `D:\alan-hq\office\migrations-ready\<number>\`. A test is one `DO` block ending in `RAISE`, so it rolls itself back; build it with `scripts/build-migration-test.sh`. A tested migration file is never edited by hand.
- Some live functions differ from old migration files. Start from the live definition (`pg_get_functiondef`).
- A sale fires triggers that send Telegram messages: turn `trg_large_order_telegram` off inside a test that makes one.
- The 82 orders from March to May 2026 are test bills. Keep them.
- Voided orders have status `'void'`, not `'voided'`.

## Things the code does not tell you

- Next.js stays on 15.x until the site moves from `@cloudflare/next-on-pages` to OpenNext; two attempts at a major upgrade failed. Patch versions within 15.x are fine.
- Pages rendered per request must set `runtime = 'edge'`.
- `favicon.ico` stays in `public/`. In `app/` it replaces the homepage on Cloudflare.
- `localStorage` throws in some private modes: guard it.
- `public/sw.js` can serve an old page: check a fresh load before believing what you see.
- The POS is used on Windows, Android and iPad. Staff text comes in Thai, Lao and English (`lib/pos-i18n.ts`).
- Comments only for a reason the code cannot show.

## Reporting

Write the latest report over `D:\alan-hq\office\web-latest.md` in Thai: what was done, check results, what the owner must decide, what the owner must do. Tell the CEO window when a task it sent is finished.

History before 2026-12-24 (audits, incidents, old rules): `D:\alan-hq\office\web-history\`. For reading back only.
