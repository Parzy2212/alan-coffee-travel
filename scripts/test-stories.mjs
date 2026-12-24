// /history and /food in three languages: fits every width, tappable links, every section leads to a listed source,
// nothing marked as unchecked. Needs a production build; no database.
//   node scripts/test-stories.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await chromium.launch({ channel: 'chrome' })
for (const path of ['/history', '/food']) {
  for (const lang of ['th', 'lo', 'en']) {
    const context = await browser.newContext({ serviceWorkers: 'block' }), errors = []
    await context.addInitScript(l => localStorage.setItem('alan_lang', l), lang)
    await context.route(u => u.origin !== APP, r => r.abort())
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message))
    const status = (await page.goto(APP + path, { timeout: 60000 })).status()
    if (status === 404) { check(`${path} ${lang}: no text yet, so the page is closed`, await page.locator('main section').count() === 0); await context.close(); continue }
    check(`${path} ${lang}: opens`, status === 200, String(status))
    await page.waitForFunction(l => document.documentElement.dataset.lang === l && document.querySelector('main h1'), lang)
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 }); await page.waitForTimeout(300)
      const r = await page.evaluate(() => ({
        wide: document.documentElement.scrollWidth > innerWidth, h1: document.querySelectorAll('h1').length,
        small: [...document.querySelectorAll('main a')].filter(a => { const b = a.getBoundingClientRect(); return b.height < 43.5 || b.width < 43.5 }).map(a => a.outerHTML.slice(0, 120)),
        clipped: [...document.querySelectorAll('main :is(h1,h2,p,li)')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.slice(0, 60)),
        pictures: [...document.querySelectorAll('main img')].filter(i => i.complete && !i.naturalWidth).map(i => i.src),
      }))
      check(`${path} ${lang} ${width}: fits, one h1, 44px links, pictures open`, !r.wide && r.h1 === 1 && !r.small.length && !r.clipped.length && !r.pictures.length, JSON.stringify(r))
      if (SHOTS && (width === 390 || width === 1440)) await page.screenshot({ path: `${SHOTS}/${path.slice(1)}-${lang}-${width}.png`, fullPage: true })
    }
    const s = await page.evaluate(() => {
      const refs = [...document.querySelectorAll('main a[href^="#source-"]')], list = [...document.querySelectorAll('main ol li')]
      return { without: [...document.querySelectorAll('main section[id]')].filter(x => !x.querySelector('a[href^="#source-"]')).map(x => x.id), wrong: refs.filter(a => list[Number(a.textContent) - 1]?.id !== a.hash.slice(1)).map(a => a.hash),
        plain: [...document.querySelectorAll('main section a')].filter(a => !getComputedStyle(a).textDecorationLine.includes('underline')).length, numbered: getComputedStyle(list[0]).listStyleType === 'decimal',
        links: list.filter(l => !l.querySelector('a[href^="https://"]')).length, unchecked: /ต้องเช็ค|\[|undefined/.test(document.querySelector('main').innerText) }
    })
    check(`${path} ${lang}: every section leads to its source, nothing unchecked`, !s.without.length && !s.wrong.length && !s.links && !s.plain && s.numbered && !s.unchecked, JSON.stringify(s))
    check(`${path} ${lang}: hidden from search engines, no page errors`, await page.locator('meta[name=robots]').getAttribute('content') === 'noindex' && !errors.length, errors.join())
    await context.close()
  }
}
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
