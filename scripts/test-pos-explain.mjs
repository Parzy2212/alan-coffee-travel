// Explain mode of the new POS look: every control on the screen (also disabled ones) and every shortcut is tried
// while it is on, with mouse, touch and keyboard. Nothing may be sent, changed or saved.
//   node scripts/test-pos-explain.mjs [http://localhost:3160] [screenshot folder]
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160', SHOTS = process.argv[3]
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
const NAME = { th: 'อธิบายหน้านี้', lo: 'ອະທິບາຍໜ້ານີ້', en: 'Explain this page' }
const testUntil = () => new Date(Date.now() + 15e5).toISOString()

async function run(label, { size, touch, lang = 'th', prepare, least }) {
  const x = await openPos(browser, APP, { look: 'new', lang, size, storage: { pos_test_mode: testUntil() } }), { page: p, state } = x
  await prepare(p, x)
  // everything an action could leave behind: requests, saved data, what is on the bill, open windows, typed text
  const snapshot = async () => JSON.stringify({
    rpc: state.rpc.length, writes: state.writes.length, calls: x.calls.filter(c => !c.startsWith('GET')).length, prints: await p.evaluate(() => window.__prints),
    page: await p.evaluate(() => ({
      local: { ...localStorage }, url: location.href, bill: document.querySelector('aside').innerText, dialogs: document.querySelectorAll('[role=dialog]').length,
      
      // an amount shows 5000 while focused and 5,000 after: the same value
      fields: [...document.querySelectorAll('input')].map(i => i.value.replaceAll(',', '')), pressed: [...document.querySelectorAll('[aria-pressed=true]:not([data-help-ui])')].map(b => b.textContent || b.ariaLabel),
      focusInField: document.activeElement.matches('input, textarea'), scrollItems: document.querySelectorAll('main [class*=itemMain]').length,
    })),
  })
  await p.evaluate(() => document.activeElement?.blur()); await p.waitForTimeout(600)
  // a window over the page has a button of its own; without one it is in the drawer
  const sw = p.getByRole('button', { name: NAME[lang] }).locator('visible=true').last()
  if (!await sw.count()) await p.locator('header button[aria-haspopup]').last().click()
  await (touch ? sw.tap() : sw.click())
  const before = await snapshot(), changed = [], silent = []
  const compare = async what => { const now = await snapshot(); if (now !== before) changed.push(what) }
  const boxes = await p.evaluate(() => [...document.querySelectorAll('button, a, input, select, textarea')].filter(el => !el.closest('[data-help-ui]') && el.checkVisibility()).map(el => {
    el.scrollIntoView({ block: 'nearest' });
    return { name: el.ariaLabel || el.textContent.trim().slice(0, 30) || el.placeholder, n: [...document.querySelectorAll('button, a, input, select, textarea')].indexOf(el), off: el.disabled }
  }))
  const hidden = []
  let tried = 0
  for (const b of boxes) {
    // the card of the control before may cover this one: a tap on the card closes it
    const card = await p.evaluate(() => { const r = document.querySelector('[class*=helpTip]')?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
    if (card) { await (touch ? p.touchscreen.tap(card.x, card.y) : p.mouse.click(card.x, card.y)); await p.locator('[class*=helpTip]').waitFor({ state: 'detached' }) }
    const at = await p.evaluate(async n => { const el = document.querySelectorAll('button, a, input, select, textarea')[n]; el.scrollIntoView({ block: 'center' })
      // scrolling hides the card, and its event comes a frame later: tap after that, as a finger would
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
      const r = el.getBoundingClientRect(), px = r.x + r.width / 2, py = r.y + r.height / 2, hit = document.elementFromPoint(px, py); return el.contains(hit) || hit?.contains(el) ? { px, py } : null }, b.n)
    if (!at) { hidden.push(b.name); continue } // under the bottom bar or outside the screen: a finger cannot reach it either
    tried++
    if (touch) await p.touchscreen.tap(at.px, at.py); else await p.mouse.click(at.px, at.py)
    await p.waitForTimeout(40)
    // the gold ring must be on this control, or the text is left over from the one before
    const own = await p.evaluate(({ px, py }) => { const r = document.querySelector('[class*=helpRing]')?.getBoundingClientRect(); return !!r && px >= r.x && px <= r.right && py >= r.y && py <= r.bottom && !!document.querySelector('[role=status] b') }, at)
    if (!own) silent.push(b.name)
    await compare(`tap ${b.name}`)
  }
  check(`${label}: ${tried} controls tapped (${boxes.filter(b => b.off).length} disabled), each shows its own text${hidden.length ? ` · not reachable now: ${hidden.join(', ')}` : ''}`, tried >= (least ?? 30) && !silent.length, silent.join(' | '))
  if (!touch) {
    for (const key of ['Space', 'Enter', '1', '2', '3', '9', '/', '?', '@', 'F1', 'Control+p', 'Control+h', 'Control+l', 'Backspace', 'Delete', 'a']) { await p.keyboard.press(key); await p.waitForTimeout(30); await compare(`key ${key}`) }
    // Tab to controls, then Enter, Space and typing on each
    for (let i = 0; i < boxes.length + 4; i++) {
      await p.keyboard.press('Tab')
      const where = await p.evaluate(() => { const el = document.activeElement; return el.closest('[data-help-ui]') || el === document.body ? null : el.matches('input') ? 'field' : 'button' })
      if (!where) continue
      for (const key of ['Enter', 'Space', '5']) await p.keyboard.press(key)
      if (where === 'field') { await p.keyboard.insertText('x'); await p.evaluate(() => document.activeElement.blur()) }
      const now = JSON.parse(await snapshot()), was = JSON.parse(before); now.page.focusInField = was.page.focusInField
      if (JSON.stringify(now) !== JSON.stringify(was)) changed.push(`keyboard on control ${i}: ${Object.keys(was.page).filter(k => JSON.stringify(was.page[k]) !== JSON.stringify(now.page[k])).map(k => `${k} ${JSON.stringify(was.page[k])} -> ${JSON.stringify(now.page[k])}`)} rpc ${was.rpc}->${now.rpc} calls ${was.calls}->${now.calls} ${x.calls.slice(-2)}`)
    }
  }
  check(`${label}: no request, no bill change, nothing saved, no window opened`, !changed.length, changed.join(' | '))
  if (SHOTS) { await p.locator('aside [data-help=holdBill], [data-help=viewBill]').locator('visible=true').first().dispatchEvent('click'); await p.waitForTimeout(100); await p.screenshot({ path: `${SHOTS}/${label}.png` }) }
  if (touch) await p.locator('[class*=helpClose]').last().tap(); else { await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press('Escape') }
  check(`${label}: mode closes`, !await p.locator('[class*=helpBar]').count())
  const pay = p.locator('[data-help=takeMoney]').locator('visible=true').first()
  if (await pay.isEnabled()) { await (touch ? pay.tap() : pay.click()); check(`${label}: buttons work again afterwards`, await p.getByRole('dialog').count() === 1)
    if (!touch) { await p.keyboard.press('Escape'); await p.keyboard.press('Space'); check(`${label}: shortcuts work again afterwards`, await p.getByRole('dialog').count() === 1) } }
  check(`${label}: no page errors`, !x.errors.length && !state.unknown.length, [...x.errors, ...state.unknown].join())
  await x.context.close()
}
const fullBill = async p => {
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click(); await p.locator('main button', { hasText: 'ชาดำเย็น' }).first().click(); await p.locator('button', { hasText: 'เพิ่มลงบิล' }).click()
  await p.keyboard.press('@'); await p.getByLabel('เบอร์โทรลูกค้า').fill('02055550001'); await p.keyboard.press('Enter'); await p.locator('button', { hasText: 'Test Customer' }).last().click()
  await p.getByRole('button', { name: 'ส่วนลด', exact: true }).click(); await p.locator('aside button', { hasText: 'ใส่จำนวนเอง' }).click(); await p.getByPlaceholder('จำนวนเงิน').fill('5000')
  await p.locator('nav').getByRole('button', { name: 'Coffee' }).click(); await p.getByLabel('ค้นหาเมนู (กด /)').fill('a'); await p.getByRole('button', { name: 'ล้างบิล' }).click()
}
const PC = { width: 1366, height: 768 }, PHONE = { width: 390, height: 844 }
// A new day ends the shift by itself (checked once a minute): the PIN pad must take keys, and the next person
// must not start in explain mode.
async function newDay() {
  // clocked in yesterday, but the server does not answer yet, so the shift may go on
  const yesterday = new Date(Date.now() - 864e5).toISOString()
  const x = await openPos(browser, APP, { look: 'new', size: PC, clockedInAt: yesterday, noShifts: true }), { page: p, state } = x
  await p.locator('header button[aria-haspopup]').last().click(); await p.locator('header').getByRole('button', { name: NAME.th }).click()
  state.noShifts = false
  await p.getByRole('button', { name: 'ลืม PIN?' }).waitFor({ timeout: 75000 })
  check('new day: explain mode ends when the PIN pad comes up', !await p.locator('[class*=helpBar]').count())
  // typed, not tapped: the digits must reach the PIN pad only, not the 1-9 menu shortcuts behind it
  await p.keyboard.type('1234')
  await p.getByRole('button', { name: 'ลืม PIN?' }).waitFor({ state: 'detached' })
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click()
  check('new day: the next person can sell at once', !await p.locator('[class*=helpBar]').count() && (await p.locator('aside').innerText()).includes('1 รายการ'))
  await x.context.close()
}
// the report opens over the payment window: what is typed or closed there must not reach the money behind it
async function overPayment() {
  const x = await openPos(browser, APP, { look: 'new', size: PC }), { page: p, state } = x
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click(); await p.locator('aside').getByRole('button', { name: 'รับเงิน', exact: true }).click()
  const pay = p.getByRole('dialog').filter({ has: p.locator('[class*=payRight]') }); await pay.waitFor()
  await p.keyboard.type('50000'); await pay.getByText('22,000').first().waitFor(); const before = await pay.innerText() // 50,000 typed for 28,000: one Enter away from sold
  await p.getByRole('dialog').locator('[data-help-ui]').first().click(); await p.locator('[class*=helpBar] button').first().click()
  const note = p.locator('textarea'); await note.click(); await p.keyboard.type('50000 broken 123'); await p.keyboard.press('Enter')
  check('over payment: digits stay in the report', (await note.inputValue()).startsWith('50000 broken 123'))
  await note.evaluate(e => e.blur()); for (const k of ['Enter', '1', '2']) await p.keyboard.press(k)
  await p.keyboard.press('Escape'); await note.waitFor({ state: 'detached' })
  check('over payment: Escape closes the report only, the payment is as it was, nothing sold', await pay.isVisible() && await pay.innerText() === before && !state.orders.length)
  await x.context.close()
}
// two quick taps close the report once: the second must not press what lies behind it
async function doubleTap(label, size, spot, touch = false) {
  const x = await openPos(browser, APP, { look: 'new', size, touch }), { page: p, state } = x
  await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click()
  await p.getByRole('button', { name: /^รับเงิน/ }).locator('visible=true').first().click()
  const pay = p.locator('[class*=payRight]'); await pay.waitFor(); await p.keyboard.type('50000')
  const twice = async (px, py) => { if (!touch) return p.mouse.dblclick(px, py); await p.touchscreen.tap(px, py); await p.touchscreen.tap(px, py) }
  const middle = async l => { const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
  await p.getByRole('dialog').locator('[data-help-ui]').first().click()
  await twice(...await middle(p.locator('[class*=helpBar] button').first())); const note = p.locator('textarea'); await p.waitForTimeout(600)
  check(`${label}: two taps on "report a problem" leave it open`, await note.isVisible())
  if (!await note.isVisible()) { await p.getByRole('dialog').locator('[data-help-ui]').first().click(); await p.locator('[class*=helpBar] button').first().click(); await note.waitFor(); await p.waitForTimeout(600) }
  await twice(...await spot(p, middle)); await p.waitForTimeout(600)
  check(`${label}: two taps close the report only: not sold, payment and amount still there`, !await note.count() && await pay.isVisible() && !state.rpc.some(r => r.fn === 'checkout_order') && (await p.locator('body').innerText()).includes('22,000'), `sold ${state.rpc.filter(r => r.fn === 'checkout_order').length}, payment open ${await pay.isVisible()}`)
  await x.context.close()
}
// somebody who meets a broken screen looks here first: the strip leads to the report, on every screen size without spilling
async function toReport(label, size, lang) {
  const x = await openPos(browser, APP, { look: 'new', size, lang }), { page: p, state } = x
  await p.locator('header button[aria-haspopup]').last().click(); await p.getByRole('button', { name: NAME[lang] }).click(); const bar = p.locator('[class*=helpBar]'); await bar.waitFor()
  check(`${label}: the strip holds its words`, await bar.evaluate(e => { const r = e.getBoundingClientRect(); return e.scrollWidth <= e.clientWidth && [...e.children].every(c => { const b = c.getBoundingClientRect(); return !b.width || (b.top >= r.top && b.bottom <= r.bottom && b.right <= r.right) }) }))
  await bar.getByRole('button').first().click(); await p.getByRole('dialog').waitFor()
  check(`${label}: opens the report and leaves explain mode, nothing sent`, await bar.count() === 0 && !state.rpc.some(r => /report/.test(r.fn)))
  await x.context.close()
}
await Promise.all([
  ...[[PC, 'pc'], [PHONE, 'phone'], [{ width: 320, height: 640 }, 'small phone']].flatMap(([size, n]) => ['th', 'en', 'lo'].map(l => toReport(`report ${n} ${l}`, size, l).catch(e => check(`report ${n} ${l}`, false, String(e).slice(0, 300))))),
  ...[['double tap pc, beside the window', PC, async () => [20, 400]], ['double tap tablet, on the money button', { width: 820, height: 1180 }, async (p, middle) => middle(p.getByRole('button', { name: /^รับเงินแล้ว/ }).first()), true],
    ['double tap pc, on the close button', PC, async (p, middle) => middle(p.getByRole('dialog').last().getByRole('button', { name: 'ปิด', exact: true }))]].map(([l, s, spot, touch]) => doubleTap(l, s, spot, touch).catch(e => check(`${l} finished`, false, String(e).slice(0, 400)))),
  overPayment().catch(e => check('over payment finished', false, String(e.stack).slice(0, 500))),
  newDay().catch(e => check('new day finished', false, String(e.stack).slice(0, 500))),
  ...[
  ['explain-pc-full-bill', { size: PC, prepare: fullBill }],
  ['explain-pc-empty-bill', { size: PC, prepare: async () => {} }],
  ['explain-pc', { size: PC, prepare: async p => { await p.locator('main button', { hasText: 'ครัวซองต์' }).first().click() } }],
  ['explain-phone', { size: PHONE, touch: true, prepare: async p => { await p.locator('main button', { hasText: 'ครัวซองต์' }).first().tap() } }],
  ['explain-phone-bill', { least: 10, size: PHONE, touch: true, prepare: async p => { await p.locator('main button', { hasText: 'ครัวซองต์' }).first().tap(); await p.locator('[data-help=viewBill]').tap() } }],
  ['explain-lo', { size: PC, lang: 'lo', prepare: async p => { await p.locator('main button', { hasText: 'ຄົວຊອງ' }).first().click() } }],
  ].map(([n, o]) => run(n, o).catch(e => check(`${n} finished`, false, String(e.stack).slice(0, 500)))),
])
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
