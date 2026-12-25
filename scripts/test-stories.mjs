// /history and /food in three languages: fits every width, tappable links, every section leads to a listed source,
// nothing marked as unchecked. The homepage keeps its bomb warning. Needs a production build; no database.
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
    check(`${path} ${lang}: opens`, status === 200, String(status))
    await page.waitForFunction(l => document.documentElement.dataset.lang === l && document.querySelector('main h1'), lang)
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 }); await page.waitForTimeout(300)
      const pictures = await page.evaluate(async () => {
        const broken = []
        for (const i of document.querySelectorAll('main img')) { i.loading = 'eager'; await i.decode().catch(() => broken.push(i.src)) }
        return broken
      })
      const r = await page.evaluate(() => ({
        wide: document.documentElement.scrollWidth > innerWidth, h1: document.querySelectorAll('h1').length,
        small: [...document.querySelectorAll('main a')].filter(a => { const b = a.getBoundingClientRect(); return b.height < 43.5 || b.width < 43.5 }).map(a => a.outerHTML.slice(0, 120)),
        clipped: [...document.querySelectorAll('main :is(h1,h2,p,li)')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.slice(0, 60)),
      }))
      check(`${path} ${lang} ${width}: fits, one h1, 44px links, pictures open`, !r.wide && r.h1 === 1 && !r.small.length && !r.clipped.length && !pictures.length, JSON.stringify({ ...r, pictures }))
      if (SHOTS && (width === 390 || width === 1440)) await page.screenshot({ path: `${SHOTS}/${path.slice(1)}-${lang}-${width}.png`, fullPage: true })
    }
    const s = await page.evaluate(() => {
      const refs = [...document.querySelectorAll('main a[href^="#source-"]')], list = [...document.querySelectorAll('main ol li')]
      return { without: [...document.querySelectorAll('main section[id]')].filter(x => !x.querySelector('a[href^="#source-"]')).map(x => x.id), wrong: refs.filter(a => list[Number(a.textContent) - 1]?.id !== a.hash.slice(1)).map(a => a.hash),
        plain: [...document.querySelectorAll('main section a')].filter(a => !getComputedStyle(a).textDecorationLine.includes('underline')).length, numbered: getComputedStyle(list[0]).listStyleType === 'decimal',
        links: list.filter(l => !l.querySelector('a[href^="https://"]')).length, unchecked: /ต้องเช็ค|\[|undefined/.test(document.querySelector('main').innerText) }
    })
    check(`${path} ${lang}: every section leads to its source, nothing unchecked`, !s.without.length && !s.wrong.length && !s.links && !s.plain && s.numbered && !s.unchecked, JSON.stringify(s))
    check(`${path} ${lang}: may be found by search engines, no page errors`, !(await page.locator('meta[name=robots]').getAttribute('content')).includes('noindex') && !errors.length, errors.join())
    check(`${path} ${lang}: only Lao readers see that the translation is unchecked`, (await page.getByText('ຍັງບໍ່ທັນມີຄົນລາວກວດ').count() === 1) === (lang === 'lo'))
    await context.close()
  }
}
const WARNING = { th: /ต้องไปกับคนนำทาง.*ระเบิด.*เส้นทางหลัก.*ไม่มีเครื่องหมาย.*อย่าจับวัตถุโลหะ/s, lo: /ຕ້ອງໄປກັບຄົນນຳທາງ.*ລະເບີດ.*ເສັ້ນທາງຫຼັກ.*ບໍ່ມີເຄື່ອງໝາຍ.*ຢ່າຈັບວັດຖຸໂລຫະ/s, en: /only with a local guide.*Unexploded bombs.*main routes.*unmarked trails.*do not touch metal/s }
for (const lang of ['th', 'lo', 'en']) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  await context.addInitScript(l => localStorage.setItem('alan_lang', l), lang)
  await context.route(u => u.origin !== APP, r => r.abort())
  const page = await context.newPage(); await page.goto(APP, { timeout: 60000 })
  const trail = page.locator('#history article').nth(1)
  await trail.filter({ hasText: WARNING[lang] }).waitFor({ timeout: 15000 }).catch(() => {}) // the language comes after the first paint; judged below
  check(`home ${lang}: the trail text says guide, bombs, routes and metal, and links to both governments`, WARNING[lang].test(await trail.innerText())
    && await trail.locator('a[href*="travel.gc.ca"], a[href*="gov.uk"]').count() === 2, await trail.innerText())
  await context.close()
}
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
