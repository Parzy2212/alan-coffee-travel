// The POS moves to another tab of the same device: the bill goes along, and is never in two places or in none.
// What one tab writes reaches the other one a little later (they can be different browser processes). Here that is one
// second every time, so the test does not wait for a busy computer. Stub only, see pos-look-stub.mjs.
//   node scripts/test-fault-75.mjs [http://localhost:3190] [shotsDir]   (ONLY="brought back" runs the cases with that in their name)
import { mkdirSync } from 'node:fs'
import { openPos, launch } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3190', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`, ok ? '' : extra); if (!ok) bad++; return ok }

// the tab sees its own writes at once and those of the other tab after `lag`, in their order, as the browser does
const slowDevice = () => {
  if (!location.protocol.startsWith('http')) return
  const lag = 1000, ls = localStorage, P = Storage.prototype, { getItem, setItem, removeItem } = P
  const view = new Map(Object.keys(ls).map(k => [k, getItem.call(ls, k)])), mine = new Map()
  P.getItem = function (k) { return this === ls ? view.get(k) ?? null : getItem.call(this, k) }
  P.setItem = function (k, v) { setItem.call(this, k, v); if (this === ls) { view.set(k, String(v)); mine.set(k, performance.now()) } }
  P.removeItem = function (k) { removeItem.call(this, k); if (this === ls) { view.delete(k); mine.set(k, performance.now()) } }
  window.addEventListener('storage', e => {
    if (e.passed || e.storageArea !== ls) return
    e.stopImmediatePropagation()
    const came = performance.now(), { key, newValue, oldValue } = e
    setTimeout(() => {
      if ((mine.get(key) ?? -1) > came) return
      if (newValue === null) view.delete(key); else view.set(key, newValue)
      dispatchEvent(Object.assign(new StorageEvent('storage', { key, newValue, oldValue, storageArea: ls }), { passed: true }))
    }, lag)
  }, true)
}

const LOOKS = {
  new: {
    pay: p => p.getByRole('button', { name: 'รับเงิน', exact: true }).first(), done: /^รับเงินแล้ว/, again: 'บิลใหม่',
    item: p => p.locator('main button', { hasText: 'ครัวซองต์' }).first(), inBill: p => p.locator('aside').getByText('ครัวซองต์'),
    hold: async p => { await p.locator('aside').getByRole('button', { name: 'พักบิลนี้ไว้', exact: true }).click(); const d = p.getByRole('dialog', { name: 'พักบิลนี้ไว้' }); await d.getByLabel('ชื่อลูกค้า').fill('Table 4'); await d.getByRole('button', { name: 'พักบิลนี้ไว้', exact: true }).click() },
    list: async p => { if (p.viewportSize().width < 500) await p.getByRole('button', { name: 'ฝึกขาย / แจ้งปัญหา' }).click(); await p.getByRole('button', { name: /^เรียกบิลที่พักไว้/ }).click() },
  },
  classic: {
    pay: p => p.locator('button', { hasText: /ชำระเงิน/ }).first(), done: /^ยืนยันชำระ/, again: 'ทำออเดอร์ใหม่',
    item: p => p.locator('button', { hasText: 'ครัวซองต์' }).first(), inBill: p => p.getByText('ชำระเงิน 28,000 LAK'),
    hold: async p => { await p.locator('button', { hasText: /พักออเดอร์$/ }).click(); await p.getByPlaceholder('(ไม่บังคับ)').fill('Table 4'); await p.locator('button', { hasText: /^พักออเดอร์$/ }).last().click() },
    list: p => p.locator('button', { hasText: /^📋 พัก/ }).first().click(),
  },
}
const until = async (f, ms = 12000) => { const end = Date.now() + ms; while (!(await f()) && Date.now() < end) await new Promise(r => setTimeout(r, 50)); return !!(await f()) }
const seen = (l, ms = 12000) => l.first().waitFor({ timeout: ms }).then(() => true, () => false)
const settle = p => p.waitForTimeout(1800) // longer than the lag: what is still under way has arrived
const cart = p => p.evaluate(() => JSON.parse(localStorage.getItem('pos_cart') ?? '[]').length)
const kept = p => p.evaluate(() => JSON.parse(localStorage.getItem('pos_held_unsure') ?? '[]').length)

const browser = await launch()
// a few cases side by side: one after another takes minutes, all together measures the computer instead of the POS
let free = 6
const queue = [], jobs = []
const run = (...a) => { jobs.push((async () => {
  if (free > 0) free--; else await new Promise(r => queue.push(r))
  try { await runNow(...a) } finally { const next = queue.shift(); if (next) next(); else free++ }
})()) }
async function runNow(what, look, steps, opts = {}) {
  const name = `${look}: ${what}`
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return
  let x
  try { x = await openPos(browser, APP, { look, init: slowDevice, ...opts }) }
  catch (e) { check(`${name}: finished`, false, String(e).slice(0, 300)); return }
  const L = LOOKS[look], p = x.page
  const u = {
    ...L, elsewhere: t => t.getByText('หน้าขายเปิดอยู่ในอีกแท็บ'), here: t => t.getByRole('button', { name: 'ใช้แท็บนี้', exact: true }),
    told: t => t.getByRole('button', { name: 'เข้าใจแล้ว', exact: true }),
    second: async () => {
      const q = await x.context.newPage(); q.setDefaultTimeout(12000); q.on('pageerror', e => x.errors.push(String(e)))
      await q.goto(`${APP}/pos`, { timeout: 30000 }); await u.elsewhere(q).waitFor(); return q
    },
    add: async t => { await L.item(t).click(); await L.inBill(t).waitFor() },
    held: async t => { await u.add(t); await L.hold(t); await until(() => x.state.held.length === 1); await until(async () => await cart(t) === 0); await L.inBill(t).waitFor({ state: 'detached' }) },
    bringBack: async t => { await L.list(t); await t.locator('button', { hasText: 'เรียกคืน' }).first().click() },
    press: async t => {
      await L.pay(t).click(); await t.getByRole('button', { name: 'พอดี', exact: true }).click(); const go = t.getByRole('button', { name: L.done }); await go.click()
      while (await t.getByText('ยังโหลดข้อมูลร้านไม่เสร็จ').count()) { await t.waitForTimeout(200); await go.click() } // as the screen asks
    },
    bills: () => x.state.rpc.filter(r => r.fn === 'checkout_order'), ids: () => new Set(u.bills().map(r => r.args.p_client_uuid)).size,
    // the server is asked now and answers when go() is called
    slowHeld: async method => {
      let go, asked; const free = new Promise(r => { go = r }), sent = new Promise(r => { asked = r })
      await x.context.route(v => v.pathname.endsWith('/held_orders'), async r => { if (r.request().method() !== method) return r.fallback(); asked(); await free; await r.fallback() })
      return { go, sent }
    },
    shot: async (t, file) => { if (SHOTS) await t.screenshot({ path: `${SHOTS}/${file}-${look}.png` }) },
  }
  try { await steps(p, u, x, name); check(`${name}, no page errors`, !x.errors.length, x.errors.join().slice(0, 300)) }
  catch (e) { check(name, false, String(e).slice(0, 300).replace(/\n/g, ' | ')); let n = 0; for (const t of x.context.pages()) await u.shot(t, `fail-${what.replace(/\W+/g, '-')}-${n++}`).catch(() => {}) }
  await x.context.close()
}
const onTillOnly = async (t, u, x) => { const there = await seen(u.inBill(t)); await settle(t); return there && await u.inBill(t).count() > 0 && await cart(t) === 1 && x.state.held.length === 0 && await kept(t) === 0 }
const where = async (t, x) => `held ${x.state.held.length}, on the till ${await cart(t)}, kept copies ${await kept(t)}`

for (const look of ['new', 'classic']) {
  run('an empty till moves to and fro', look, async (p, u, x, name) => {
    const q = await u.second(); await u.here(q).click(); await u.item(q).waitFor(); await u.here(p).click(); await u.item(p).waitFor(); await settle(p)
    check(`${name}: no bill appears`, await cart(p) === 0 && await u.inBill(p).count() === 0)
    await u.add(p); await u.press(p); check(`${name}: sells`, await seen(p.getByRole('button', { name: u.again })) && u.bills().length === 1)
  })
  for (const back of [false, true]) run(`moved while a held bill is brought back${back ? ', there and back' : ''}`, look, async (p, u, x, name) => {
    await u.held(p); const q = await u.second(), w = await u.slowHeld('DELETE'); await u.bringBack(p); await w.sent
    await u.here(q).click(); await u.elsewhere(p).waitFor(); if (back) { await u.here(p).click(); await u.elsewhere(q).waitFor() }
    const at = back ? p : q; w.go()
    check(name, await onTillOnly(at, u, x), await where(at, x)); await u.shot(at, back ? 'back-again' : 'brought-back')
  })
  run('moved the moment a held bill is on the till', look, async (p, u, x, name) => {
    await u.held(p); const q = await u.second(); await u.bringBack(p); await until(() => x.state.held.length === 0); await u.here(q).click()
    check(name, await onTillOnly(q, u, x), await where(q, x))
  })
  run('two quick taps on "use this tab" while a bill is brought back', look, async (p, u, x, name) => {
    await u.held(p); const q = await u.second(), w = await u.slowHeld('DELETE'); await u.bringBack(p); await w.sent
    await u.here(q).evaluate(b => { b.click(); b.click() }); await u.elsewhere(p).waitFor(); w.go()
    check(name, await onTillOnly(q, u, x), await where(q, x))
  })
  run('phone: moved while a held bill is brought back', look, async (p, u, x, name) => {
    // held on the device before: the phone shows the bill behind a button, so the till is read from the device
    x.state.held = [{ id: '80000000-0000-4000-8000-000000000001', created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 9e6).toISOString(), note: null, table_number: null, customer_name: 'Table 4', total_lak: 28000, bill: { discount: null, customer_id: null }, cart_items: [{ cartKey: 'c0000000-0000-4000-8000-000000000003::::', recipe: { id: 'c0000000-0000-4000-8000-000000000003', product_name: 'Butter Croissant', product_name_th: 'ครัวซองต์', product_name_lo: null, category_id: null, price_lak: 28000, image_url: null, requires_customization: false, default_sweetness: 'normal', category: null, variants: [] }, qty: 1, customization: '', variantId: null, sweetness: 'normal', extraShots: 0, unitPrice: 28000 }] }]
    await p.reload(); await u.item(p).waitFor(); const q = await u.second(), w = await u.slowHeld('DELETE'); await u.shot(q, 'phone-elsewhere')
    await u.bringBack(p); await w.sent; await u.here(q).click(); await u.elsewhere(p).waitFor(); await u.shot(q, 'phone-waits'); w.go()
    await u.item(q).waitFor(); await settle(q); await u.shot(q, 'phone')
    check(name, await cart(q) === 1 && x.state.held.length === 0 && await kept(q) === 0, await where(q, x))
  }, { size: { width: 390, height: 844 } })
  run('reload the moment a held bill comes back', look, async (p, u, x, name) => {
    await u.held(p); await u.bringBack(p); await until(() => x.state.held.length === 0); await p.reload(); await u.item(p).waitFor(); await settle(p)
    check(name, await cart(p) === 1 || await kept(p) === 1, await where(p, x)) // cut off before the answer: the copy is on the held list
  })
  run('moved while a bill is being held', look, async (p, u, x, name) => {
    await u.add(p); const q = await u.second(), w = await u.slowHeld('POST'); await u.hold(p); await w.sent
    await u.here(q).click(); await u.elsewhere(p).waitFor(); w.go(); await u.item(q).waitFor(); await settle(q)
    check(name, x.state.held.length === 1 && await cart(q) === 0 && await u.inBill(q).count() === 0, await where(q, x))
  })
  run('moved while a payment waits for its answer', look, async (p, u, x, name) => {
    await u.add(p); const q = await u.second(); let go; x.state.hold.checkout_order = new Promise(r => { go = r })
    await u.press(p); await until(() => u.bills().length === 1); await u.here(q).click()
    const told = await seen(u.told(q)); await u.shot(q, 'payment-kept'); if (told) await u.told(q).click()
    go(); delete x.state.hold.checkout_order; await seen(u.item(q)); await settle(q)
    check(name, told && await cart(q) === 0 && await u.inBill(q).count() === 0, `told ${told}, on the till ${await cart(q)}`)
    if (await u.inBill(q).count()) { await u.press(q); await until(() => u.bills().length > 1) }
    check(`${name}: one sale for the database`, u.ids() === 1, `${u.ids()} numbers`)
  })
  run('moved the moment a payment is done', look, async (p, u, _, name) => {
    await u.add(p); const q = await u.second(); await u.press(p); await seen(p.getByRole('button', { name: u.again })); await u.here(q).click()
    if (await seen(u.told(q), 3000)) await u.told(q).click()
    await u.item(q).waitFor(); await settle(q)
    check(name, await cart(q) === 0 && await u.inBill(q).count() === 0 && u.ids() === 1, `on the till ${await cart(q)}, ${u.ids()} numbers`)
  })
  run('moved the moment an item is added', look, async (p, u, x, name) => {
    const q = await u.second(); await u.add(p); await u.here(q).click(); check(name, await onTillOnly(q, u, x), await where(q, x))
  })
  run('paid without internet, moved at once', look, async (p, u, x, name) => {
    await u.add(p); const q = await u.second(), server = v => v.host === 'stub.localhost:54999', cut = r => r.abort(); await x.context.route(server, cut)
    await u.press(p); await seen(p.getByRole('button', { name: u.again })); await u.here(q).click()
    if (await seen(u.told(q), 3000)) await u.told(q).click()
    await seen(u.item(q), 20000); await settle(q); const left = await cart(q)
    await x.context.unroute(server, cut); await until(() => u.bills().length > 0, 25000)
    check(name, left === 0 && u.ids() === 1, `on the till ${left}, ${u.ids()} numbers`)
  })
  const broken = {
    'the device database does not exist': () => { IDBFactory.prototype.open = () => { throw new DOMException('no database', 'InvalidStateError') } },
    'the device database never answers': () => { IDBFactory.prototype.open = () => ({}) },
    'the storage of the device is full': () => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/^pos_(cart|bill|sending|held)/.test(k)) throw new DOMException('full', 'QuotaExceededError'); real.call(this, k, v) } },
  }
  for (const [why, init] of Object.entries(broken)) run(`${why}: the shop still sells`, look, async (p, u, _, name) => {
    await u.add(p); await u.press(p); const from = Date.now(), first = await seen(p.getByRole('button', { name: u.again })), took = Date.now() - from
    check(name, first && took < 6000 && u.bills().length === 1, `${took} ms, ${u.bills().length} bills`)
    await p.getByRole('button', { name: u.again }).click(); await u.add(p); await u.press(p)
    check(`${name}, and the next one`, await seen(p.getByRole('button', { name: u.again })) && u.ids() === 2)
  }, { init })
  run('a power cut lost the last writes', look, async (p, u, _, name) => {
    await u.add(p); await settle(p)
    await p.evaluate(() => new Promise((ok, no) => { const r = indexedDB.open('alan-cafe-offline'); r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction('menu-cache', 'readwrite'); t.objectStore('menu-cache').put({ key: 'pos-bill-mark', data: 9999, cachedAt: 1 }); t.oncomplete = () => { r.result.close(); ok() } } }))
    const start = async () => { const from = Date.now(); await p.reload(); return await seen(u.inBill(p), 20000) ? Date.now() - from : Infinity }
    const first = await start(); await settle(p); const second = await start()
    check(`${name}: opens with the bill`, first < 15000, `${first} ms`); check(`${name}: the next start does not wait`, second < 4500, `${first} ms, then ${second} ms`)
  })
}
await Promise.all(jobs)
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
