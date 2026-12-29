// Nobody can shut themselves out of the shop from the security page: the only owner stays its owner, and nobody is
// signed out as if the account were gone. Switching staff off stays on the team page. No database: shop_users is played
// here with the write rules of the real one (the owner any row, a manager cashiers and the own row, others 0 rows without an error).
// App built/run with NEXT_PUBLIC_SUPABASE_URL=http://stub.localhost:54999:  node scripts/test-fault-31.mjs [http://localhost:3150] [shotsDir]
import { mkdirSync } from 'node:fs'
import { launch, SHOP } from './pos-look-stub.mjs'
const { openContext, STUB } = await import('./local-copy-browser.mjs')
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const PHONE = { width: 360, height: 740 }, TABLET = { width: 768, height: 1024 }, DESKTOP = { width: 1366, height: 768 }
const PHRASE = 'ลบบัญชี'
const person = (n, role) => ({ id: `aaaaaaaa-0000-4000-8000-00000000000${n}`, email: `${role}@local.test`, role })
const OWNER = person(1, 'owner'), MANAGER = person(2, 'manager'), CASHIER = person(3, 'cashier')
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }

function database(me) {
  const rows = [OWNER, MANAGER, CASHIER].map((p, i) => ({ id: `row-${i}`, shop_id: SHOP, user_id: p.id, email: p.email, role: p.role, active: true, full_name: null, display_name: null, last_seen_at: null, accepted_at: '2026-01-01T00:00:00Z' }))
  const events = [{ id: 'e1', user_id: me.id, event_type: 'account_deleted', description: null, created_at: '2026-06-01T00:00:00Z' }]
  const mine = rows.find(r => r.user_id === me.id)
  const matches = (u, r) => [...u.searchParams].every(([k, v]) => !(k in r) || (v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('in.(') ? v.slice(4, -1).split(',').includes(r[k]) : true))
  const mayWrite = r => mine.active && (me.role === 'owner' || (me.role === 'manager' && (r.role === 'cashier' || r === mine)))
  return {
    rows, mine,
    owners: () => rows.filter(r => r.role === 'owner' && r.active).length,
    answer: (u, q) => {
      if (!u.pathname.startsWith('/rest/v1/')) return
      const what = u.pathname.slice('/rest/v1/'.length), method = q.method()
      if (what === 'shop_users') {
        const hit = rows.filter(r => matches(u, r) && (method === 'GET' || mayWrite(r)))
        if (method === 'PATCH') for (const r of hit) Object.assign(r, q.postDataJSON())
        if (method === 'DELETE') for (const r of hit) rows.splice(rows.indexOf(r), 1)
        return { status: 200, body: hit }
      }
      if (what === 'account_events') {
        if (method === 'POST') { events.unshift({ id: `e${events.length + 1}`, created_at: new Date().toISOString(), description: null, ...q.postDataJSON() }); return { status: 201, body: [] } }
        return { status: 200, body: events }
      }
      if (what === 'shops') return { status: 200, body: [{ id: SHOP, slug: 'test', name: 'Test Shop', currency: 'LAK', language: 'th' }] }
      if (what.startsWith('rpc/')) return { status: 500, body: { message: 'no figures in this test' } }
      return { status: 200, body: [] }
    },
  }
}

const browser = await launch()
const signedIn = page => page.evaluate(() => !!localStorage.getItem('alan_pos_session'))
const allDevices = page => page.getByRole('button', { name: 'ออกจากระบบทุกอุปกรณ์' })
const deleteButton = page => page.getByRole('button', { name: PHRASE, exact: true })

async function start(name, { me = OWNER, size = PHONE }, steps) {
  const db = database(me), link = { off: false }
  const x = await openContext(browser, { size, users: { [me.email]: me }, signedIn: me, intercept: db.answer })
  const { page } = x
  page.setDefaultTimeout(10000)
  await x.context.route(u => link.off && u.host === STUB, r => r.abort('internetdisconnected'))
  const t = {
    page, db,
    say: (what, ok, extra) => check(`${name}: ${what}`, ok, extra),
    shot: async what => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${what}-${size.width}.png`, fullPage: true }) },
    offline: async off => { link.off = off; await x.context.setOffline(off) },
    open: async () => { await page.goto(`${APP}/account/security`); await allDevices(page).waitFor() },
    // what the page lets a person do to delete the account; nothing when it offers no such button
    tryToDelete: async (typed = PHRASE, press = 'click') => {
      if (!await deleteButton(page).count()) return
      await deleteButton(page).click()
      await page.getByPlaceholder(PHRASE).fill(typed)
      const last = deleteButton(page).last()
      if (await last.isEnabled()) await last[press]()
      await page.waitForTimeout(2500)
    },
    staysIn: async () => t.say('still signed in on the security page', await signedIn(page) && new URL(page.url()).pathname === '/account/security', page.url()),
    shopOpens: async () => {
      t.say('the shop still has an owner', db.owners() === 1, `${db.owners()} active owners`)
      await page.goto(`${APP}/shop/team`)
      t.say('the team page opens', await page.getByText('สมาชิกในทีม').waitFor().then(() => true, () => false), page.url())
    },
  }
  try { await steps(t) } catch (e) { t.say('finished', false, String(e).slice(0, 300)) } finally {
    if (x.leaks.length || x.errors.length) t.say('no page error, nothing sent outside', false, [...x.leaks, ...x.errors].join(' ').slice(0, 300))
    await x.context.close()
  }
}
const cases = []
const run = (name, setup, steps) => cases.push([name, setup, steps])

run('the only owner deletes the account on a phone', {}, async t => {
  await t.open()
  await t.tryToDelete()
  await t.staysIn()
  await t.shopOpens()
  await t.shot('team-after')
})

run('the only owner presses twice on a computer', { size: DESKTOP }, async t => {
  await t.open()
  await t.tryToDelete(PHRASE, 'dblclick')
  await t.staysIn()
  await t.shopOpens()
})

run('the only owner goes back and reloads afterwards', {}, async t => {
  await t.page.goto(`${APP}/shop/team`)
  await t.page.getByText('สมาชิกในทีม').waitFor()
  await t.open()
  await t.tryToDelete()
  await t.page.goBack()
  await t.page.reload()
  await t.page.waitForTimeout(1500)
  t.say('signed in after going back', await signedIn(t.page), t.page.url())
  await t.shopOpens()
  await t.page.reload()
  t.say('the team page opens after a reload', await t.page.getByText('สมาชิกในทีม').waitFor().then(() => true, () => false), t.page.url())
})

run('no internet', {}, async t => {
  await t.open()
  await t.offline(true)
  await t.tryToDelete()
  await t.staysIn()
  await t.offline(false)
  await t.shopOpens()
})

for (const [what, typed] of [['an empty phrase', ''], ['a wrong phrase', 'ลบ']]) run(what, {}, async t => {
  await t.open()
  await t.tryToDelete(typed)
  await t.staysIn()
  await t.shopOpens()
})

for (const me of [CASHIER, MANAGER]) run(`a ${me.role} deletes the account`, { me }, async t => {
  await t.open()
  await t.tryToDelete()
  await t.staysIn()
  t.say('the account still works in the shop', t.db.mine.active)
})

for (const size of [PHONE, TABLET, DESKTOP]) run(`the security page at ${size.width}`, { size }, async t => {
  await t.open()
  const { page } = t
  for (const text of ['เปลี่ยนรหัสผ่าน', 'เซสชันที่ใช้งานอยู่', 'กิจกรรมล่าสุด']) t.say(`"${text}" is there`, await page.getByText(text).first().waitFor().then(() => true, () => false))
  t.say('an old entry in the activity list is still named', await page.getByText(PHRASE, { exact: true }).first().waitFor().then(() => true, () => false))
  t.say('nothing is wider than the screen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await t.shot('security')
  // .acct-content scrolls inside itself on a computer, so a full page picture ends above the last section
  await page.locator('.acct-inner > :last-child').scrollIntoViewIfNeeded()
  await t.shot('security-end')
  t.say('it offers no button that deletes the account', await deleteButton(page).count() === 0)
})

run('the owner suspends a cashier on the team page', { size: DESKTOP }, async t => {
  const { page, db } = t, cashier = db.rows.find(r => r.role === 'cashier')
  await page.goto(`${APP}/shop/team`)
  const menus = page.getByRole('button', { name: 'จัดการสมาชิก' })
  await menus.first().waitFor()
  t.say('only the manager and the cashier have a menu, the owner has none', await menus.count() === 2, String(await menus.count()))
  for (const [press, active] of [['ระงับการเข้าถึง', false], ['เปิดการเข้าถึง', true]]) {
    const row = page.getByText(CASHIER.email, { exact: true }).locator('xpath=ancestor::div[.//button][1]')
    await row.getByRole('button', { name: 'จัดการสมาชิก' }).click()
    await page.getByRole('button', { name: press }).click()
    await page.getByRole('button', { name: 'ยืนยัน', exact: true }).click()
    await page.getByText('ยืนยันการดำเนินการ').waitFor({ state: 'detached' })
    await page.waitForTimeout(500)
    t.say(`"${press}" works`, cashier.active === active)
  }
  t.say('the shop still has an owner', db.owners() === 1)
})

await Promise.all(Array.from({ length: 5 }, async () => { while (cases.length) await start(...cases.shift()) }))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS')
process.exit(bad ? 1 : 0)
