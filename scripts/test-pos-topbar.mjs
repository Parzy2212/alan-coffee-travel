// The names in the top bar must fit their buttons on every screen a till can have, in three languages.
//   node scripts/test-pos-topbar.mjs [http://localhost:3160] [screenshot folder]
import { mkdirSync } from 'node:fs'
import { launch, openPos } from './pos-look-stub.mjs'
import { audit } from './pos-look-audit.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
for (const [width, height] of [[1920, 1080], [1366, 768], [1300, 800], [1280, 800], [1100, 700], [1024, 768], [900, 600], [800, 600], [700, 520], [390, 844]]) for (const lang of ['th', 'en', 'lo']) {
  const x = await openPos(browser, APP, { look: 'new', lang, size: { width, height } })
  await x.page.locator('header button').first().waitFor(); await x.page.waitForTimeout(400)
  const a = await x.page.evaluate(audit), wrong = [...a.spill, ...a.small, ...(a.wide ? ['sideways scroll'] : [])]
  check(`${width}x${height} ${lang}: names inside, 44px, no sideways scroll`, !wrong.length, wrong.join(' | '))
  if (SHOTS) await x.page.screenshot({ path: `${SHOTS}/top-${width}-${lang}.png` })
  await x.context.close()
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
