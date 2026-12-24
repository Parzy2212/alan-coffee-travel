// Amounts of 9 and 10 digits on the POS: each number stays on one line and none of it is cut off, in both looks.
// Needs a production build with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999.   node scripts/test-pos-large-bill.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, openPos, RECIPES } from './pos-look-stub.mjs'

const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let failed = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) failed++ }
RECIPES[2].price_lak = 90_000_000 // croissant: goes into the bill without options

// numbers of 8 digits or more that break over two lines, or reach outside a box that hides what does not fit
const broken = page => page.evaluate(() => {
  const bad = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) for (const m of walk.currentNode.data.matchAll(/\d{2,3}(,\d{3}){2,}|\d(,\d{3}){3,}/g)) {
    const range = document.createRange(); range.setStart(walk.currentNode, m.index); range.setEnd(walk.currentNode, m.index + m[0].length)
    const r = range.getBoundingClientRect(), own = walk.currentNode.parentElement; if (!r.width || !own.checkVisibility()) continue
    const top = document.elementFromPoint(r.left + 4, r.top + 8); if (!top || !(top === own || top.contains(own) || own.contains(top))) continue // behind another sheet
    const lines = new Set([...range.getClientRects()].map(x => Math.round(x.top))).size
    let cut = r.left < -1 || r.right > innerWidth + 1
    for (let a = own; a && a !== document.body; a = a.parentElement) { const b = a.getBoundingClientRect(); if (getComputedStyle(a).overflowX !== 'visible' && (r.right > b.right + 1 || r.left < b.left - 1)) cut = true }
    const button = own.closest('button')?.getBoundingClientRect(); if (button && (r.top < button.top - 1 || r.bottom > button.bottom + 1)) cut = true
    if (lines > 1 || cut) bad.push(`${m[0]} ${lines > 1 ? 'on two lines' : 'cut off'}`)
  }
  return bad
})

async function sell(browser, look, [width, height], cups, keys, total) {
  const name = `${look} ${width}x${height} ${total}`, x = await openPos(browser, APP, { look, size: { width, height } }), p = x.page, fresh = look === 'new'
  p.setDefaultTimeout(8000)
  const see = async step => { await p.waitForTimeout(400); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name.replaceAll(/[ ,]/g, '-')}-${step}.png` }); const b = await broken(p); check(`${name}: ${step}`, !b.length, b.join(' | ')) }
  try {
    const item = p.locator(fresh ? 'main button' : 'button', { hasText: 'ครัวซองต์' }).first()
    for (let i = 0; i < cups; i++) await item.click()
    await see('bill')
    const wide = p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true })
    await (!fresh ? p.locator('button', { hasText: /^ชำระเงิน/ }) : await wide.isVisible() ? wide : p.locator('button', { hasText: `รับเงิน ${total}` })).click()
    const box = fresh ? p.getByRole('dialog') : p
    if (keys) for (const k of keys) await box.getByRole('button', { name: k, exact: true }).last().click(); else await box.getByRole('button', { name: 'พอดี', exact: true }).click()
    await see('cash')
    await p.locator('button', { hasText: fresh ? /^รับเงินแล้ว/ : /^ยืนยันชำระ/ }).click()
    await p.getByRole('button', { name: fresh ? 'บิลใหม่' : 'ทำออเดอร์ใหม่', exact: fresh }).waitFor()
    await see('done')
    const sent = x.state.rpc.filter(r => r.fn === 'checkout_order').map(r => r.args.p_expected_total)
    check(`${name}: sold once at that amount`, sent.length === 1 && sent[0].toLocaleString('en-US') === total && !x.errors.length, `${sent} ${x.errors}`)
  } catch (e) { check(`${name}: finished`, false, e.message.split('\n')[0]) }
  await p.context().close()
}

const browser = await launch(), NINE = ['9', '00', '00', '00', '00'], jobs = []
for (const look of ['new', 'classic']) for (const size of [[1024, 768], [844, 600], [390, 844], [360, 740]]) jobs.push([look, size, 3, NINE, '270,000,000'])
jobs.push(['new', [1024, 768], 12, null, '1,080,000,000'], ['new', [360, 740], 12, null, '1,080,000,000'])
await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) await sell(browser, ...jobs.shift()) }))
await browser.close(); console.log(failed ? `${failed} FAILED` : 'ALL PASS'); process.exit(failed ? 1 : 0)
