// One frame round every page of the back office: five places, the till's colours, "หน้าขาย" always there, old addresses.
// Every answer is made up (back-office-stub.mjs, pos-look-stub.mjs), no database.
//   COPY_JWT_SECRET=any-long-text node scripts/test-fault-66.mjs [http://localhost:3150] [folder for pictures] [--part=1/3] [--only="pressed|stockWords"]
// The parts share nothing and can run at the same time; --only takes the jobs whose name fits.
// The buttons and fields a page must have are in fault-66-controls.json, taken from the pages before the change (--list).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { launch, openContext } from './local-copy-browser.mjs'
import { id, intercept, NOTHING, PAGES, SHOP } from './back-office-stub.mjs'
import { openPos } from './pos-look-stub.mjs'

const [app, ...rest] = process.argv.slice(2), APP = app ?? 'http://localhost:3150', LIST = rest.includes('--list'), SHOTS = rest.find(a => !a.startsWith('--'))
const [PART, PARTS] = (rest.find(a => a.startsWith('--part='))?.slice(7) ?? '1/1').split('/').map(Number)
const only = rest.find(a => a.startsWith('--only='))?.slice(7), ONLY = only ? new RegExp(only) : null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const CONTROLS = new URL('./fault-66-controls.json', import.meta.url)
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name + (ok || !extra ? '' : `: ${extra}`)); if (!ok) bad++ }

const PHONE = { width: 393, height: 830 }, PC = { width: 1366, height: 900 }
const FIVE = ['ภาพรวม', 'เมนู', 'สต็อก', 'พนักงาน', 'ตั้งค่า']
const ALL = { ...PAGES, profile: '/account/profile', security: '/account/security', activity: '/account/activity', notifications: '/account/notifications', loyalty: '/shop/settings/loyalty', billing: '/shop/billing', auditlog: '/shop/audit-log' }
// name of the page: the place it belongs to
const PLACE = { dashboard: 0, owner: 0, menu: 1, categories: 1, recipecost: 1, import: 1, templates: 1, stock: 2, staff: 3, schedule: 3, employees: 3, team: 3, settings: 4, health: 4, profile: 4, security: 4, activity: 4, notifications: 4, loyalty: 4, billing: 4, auditlog: 4 }

const browser = await launch()
const open = async (o = {}) => {
  const x = await openContext(browser, { size: PHONE, signedIn: { id: id('b1'), email: 'x@local.test' }, intercept, ...o })
  x.page.setDefaultTimeout(8000)
  x.page.setDefaultNavigationTimeout(60000) // a busy computer loads slowly; that is not what these tests measure
  return x
}
const where = page => { const u = new URL(page.url()); return u.pathname + u.search }
const nav = page => page.getByRole('navigation', { name: 'เมนูหลัก' }).filter({ visible: true })
const place = (page, name) => nav(page).getByRole('link', { name, exact: true })
const title = page => page.locator('header h1:visible').innerText()
const go = async (page, name) => { await page.goto(APP + ALL[name]); await page.locator('body').getByText(/กำลังโหลด|กำลังตรวจสอบ/).filter({ visible: true }).first().waitFor({ state: 'hidden', timeout: 15000 }); await page.waitForTimeout(900) }
const at = async (page, address) => { await page.waitForURL(u => u.pathname + u.search === address, { timeout: 8000 }).catch(() => {}); return where(page) === address }

// what can be pressed or filled in on the page, without the frame of before and of now
const controls = page => page.evaluate(() => [...document.querySelectorAll('a[href], button, input, select, textarea')]
  .filter(e => e.checkVisibility() && !e.closest('nav, header, .cafe-sidebar, .shop-sidebar, .shop-topbar, .acct-topbar, .ticker, .cafe-quick, .cafe-menu-btn, .shop-menu-btn, nextjs-portal'))
  .map(e => (e.getAttribute('aria-label') || e.placeholder || e.innerText || e.closest('label')?.innerText || e.title || (e.type ?? e.tagName)).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').replace(/\d+/g, '#').trim())
  .filter(Boolean).sort())

function measure() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1
  const paint = canvas.getContext('2d', { willReadFrequently: true })
  // any way of writing a colour, as [r, g, b, a]
  const rgb = c => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = c; paint.fillRect(0, 0, 1, 1); const d = paint.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1)
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b) }
  const ground = el => { const layers = []; for (let b = el; b; b = b.parentElement) { const c = rgb(getComputedStyle(b).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] > .99) break } return layers.reduceRight((under, c) => over(c, under), [255, 255, 255, 1]) }
  const out = { contrast: [], black: [], gold: [], broken: [], wide: document.documentElement.scrollWidth > innerWidth + 1 ? document.documentElement.scrollWidth : 0, small: [] }
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement, text = walk.currentNode.data.trim()
    if (!/[\p{L}\p{N}]/u.test(text) || el.closest('style, script, svg, :disabled, [aria-disabled=true], iframe') || !el.checkVisibility({ opacityProperty: true })) continue
    const bg = ground(el), [a, b] = [lum(over(rgb(getComputedStyle(el).color), bg)), lum(bg)].sort((x, y) => y - x), ratio = (a + .05) / (b + .05)
    if (ratio < 4.5) out.contrast.push(`${text.slice(0, 24)} ${ratio.toFixed(1)}`)
  }
  // the example in an empty field is a word too
  for (const el of document.querySelectorAll(':is(input, textarea):placeholder-shown:enabled')) {
    const s = getComputedStyle(el, '::placeholder'), c = rgb(s.color); c[3] *= s.opacity
    if (!el.placeholder.trim() || !el.checkVisibility({ opacityProperty: true })) continue
    const bg = ground(el), [a, b] = [lum(over(c, bg)), lum(bg)].sort((x, y) => y - x), ratio = (a + .05) / (b + .05)
    if (ratio < 4.5) out.contrast.push(`example ${el.placeholder.slice(0, 20)} ${ratio.toFixed(1)}`)
  }
  for (const el of document.querySelectorAll('body, body *')) {
    if (el.closest('svg, script, style, iframe') || !el.checkVisibility()) continue
    const s = getComputedStyle(el), r = el.getBoundingClientRect(), bg = rgb(s.backgroundColor), name = `${el.tagName}.${(el.className || el.textContent).toString().trim().slice(0, 24)}`
    // a strength glued to a colour name, as in var(--site-ok)18: the browser drops the whole ground or border
    if (/var\(--[\w-]+\)(\/\*\*\/)?[0-9a-f]{2}\b/i.test(el.getAttribute('style') ?? '')) out.broken.push(name)
    // the till's own dark green has a clear green in it
    if (bg[3] > .5 && r.width * r.height > 400 && Math.max(bg[0], bg[1], bg[2]) < 48) out.black.push(name)
    const gold = c => { const [x, y, z, al] = rgb(c); return al > .03 && Math.abs(x - 201) < 4 && Math.abs(y - 168) < 4 && Math.abs(z - 76) < 6 }
    if (gold(s.backgroundColor) || gold(s.color) || (parseFloat(s.borderTopWidth) && gold(s.borderTopColor))) out.gold.push(name)
  }
  for (const el of document.querySelectorAll('header a, header button, nav a')) if (el.checkVisibility()) { const r = el.getBoundingClientRect(); if (r.height < 43.5 || r.width < 43.5) out.small.push(`${el.textContent.trim()} ${Math.round(r.width)}x${Math.round(r.height)}`) }
  // the empty part of a ring or the lines behind a chart, as strong as the figures themselves
  for (const el of document.querySelectorAll('svg [stroke*="--site-mute"], svg [fill*="--site-mute"]')) if (!el.closest('text')) out.broken.push(`${el.tagName} too strong`)
  for (const k of ['contrast', 'black', 'gold', 'broken']) out[k] = [...new Set(out[k])].slice(0, 6)
  return out
}

async function look(name, size) {
  const tag = `${name} ${size.width}`, x = await open({ size }), { page } = x
  await go(page, name)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${tag.replace(' ', '-')}.png`, fullPage: size.width < 900 })
  const m = await page.evaluate(measure), links = await nav(page).getByRole('link').allInnerTexts().catch(() => [])
  check(`${tag}: the five places and nothing else`, links.map(t => t.trim()).join() === FIVE.join(), links.join().slice(0, 120))
  check(`${tag}: no black, no gold`, !m.black.length && !m.gold.length, JSON.stringify([m.black, m.gold]))
  check(`${tag}: every word can be read (4.5)`, !m.contrast.length, m.contrast.join(' | '))
  check(`${tag}: no colour dropped by the browser, no chart line as strong as words`, !m.broken.length, m.broken.join(' | '))
  check(`${tag}: not wider than the screen`, !m.wide, `${m.wide}`)
  check(`${tag}: no page error`, !x.errors.filter(e => !e.includes('sandboxed') && !e.includes("'sessionStorage' property")).length, x.errors.join().slice(0, 200))
  if (links.length !== 5) { check(`${tag}: frame`, false, 'no bar with five places'); return x.context.close() }
  const marked = await nav(page).locator('[aria-current]').allInnerTexts(), box = await nav(page).boundingBox()
  check(`${tag}: its place is marked`, marked.map(t => t.trim()).join() === FIVE[PLACE[name]], marked.join())
  check(`${tag}: one title, "หน้าขาย" beside it`, await page.locator('h1:visible').count() === 1 && (await title(page)).length > 0 && await page.locator('header').getByRole('link', { name: 'หน้าขาย', exact: true }).getAttribute('href') === '/pos')
  check(`${tag}: targets of the frame are 44 px`, !m.small.length, m.small.join(' | '))
  check(`${tag}: no strip of figures, no round button`, !await page.locator('.ticker, .cafe-quick').count())
  if (size.width < 900) {
    check(`${tag}: the places are at the bottom`, Math.round(box.y + box.height) === size.height && box.width === size.width, JSON.stringify(box))
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(200)
    const under = await page.evaluate(top => Math.max(0, ...[...document.querySelectorAll('main :is(a, button, input, p, span, div)')].filter(e => e.checkVisibility() && !e.children.length && e.textContent.trim() && getComputedStyle(e).position !== 'fixed').map(e => e.getBoundingClientRect().bottom)) - top, box.y)
    check(`${tag}: the end of the page is not under the bar`, under <= 0, `${under}`)
  } else check(`${tag}: the places are on the left`, box.x === 0 && box.width < 300 && box.height > 300, JSON.stringify(box))
  await x.context.close()
}

async function sameControls(name) {
  const x = await open(), { page } = x, was = JSON.parse(readFileSync(CONTROLS, 'utf8'))[name]
  await go(page, name)
  const missing = async () => { const now = await controls(page); return was.filter(c => { const i = now.indexOf(c); if (i < 0) return true; now.splice(i, 1); return false }) }
  // a busy computer shows the lists late: wait for them, not for a fixed time
  let lost = await missing(); for (const end = Date.now() + 15000; lost.length && Date.now() < end; lost = await missing()) await page.waitForTimeout(200)
  check(`${name}: old address opens the page with every button and field it had`, was.length > 0 && !lost.length, lost.join(' | ')); await x.context.close()
}

// every line of the old menu, pressed from the bottom bar
const ROADS = [
  ['ภาพรวมวันนี้', 'ภาพรวม', '/cafe'], ['ภาพรวม (มือถือ)', 'ภาพรวม', '/owner', 'ภาพรวม (มือถือ)'],
  ['เมนูและราคา', 'เมนู', '/cafe?tab=menu'], ['หมวดหมู่', 'เมนู', '/cafe?tab=categories', 'หมวดหมู่'], ['ต้นทุนเมนู', 'เมนู', '/cafe?tab=recipe-cost', 'ต้นทุนและกำไร'],
  ['เมนูสำเร็จรูป', 'เมนู', '/cafe/templates', 'เมนูสำเร็จรูป (ร้านใหม่)'], ['นำเข้าหลายรายการ', 'เมนู', '/cafe/import', 'นำเข้าหลายรายการ'],
  ['วัตถุดิบ', 'สต็อก', '/cafe?tab=stock'],
  ['พนักงาน & ลงเวลา', 'พนักงาน', '/cafe?tab=staff'], ['ตารางงาน', 'พนักงาน', '/cafe?tab=schedule', 'ตารางงาน'], ['พนักงานและ PIN', 'พนักงาน', '/shop/team/employees', 'รายชื่อและ PIN'], ['บัญชีและสิทธิ์', 'พนักงาน', '/shop/team', 'สิทธิ์'], ['จอลงเวลา', 'พนักงาน', '/staff', 'จอลงเวลา'],
  ['ตั้งค่าร้าน', 'ตั้งค่า', '/cafe?tab=settings'], ['บัญชีของฉัน', 'ตั้งค่า', '/account/profile', 'บัญชีของฉัน'], ['จอคิว TV', 'ตั้งค่า', '/queue', 'จอคิว'], ['ตรวจความพร้อม', 'ตั้งค่า', '/cafe/health-check', 'ตรวจความพร้อม'], ['ปัญหาจากหน้าขาย', 'ตั้งค่า', '/admin', 'ปัญหาและข้อความลูกค้า'],
]
async function roads([was, first, address, then]) {
  // starts on another place, so the press on the bar is a real one
  const x = await open(), { page } = x; await go(page, first === 'สต็อก' ? 'dashboard' : 'stock')
  await place(page, first).click()
  if (then) await page.locator('body').getByRole('link', { name: then, exact: true }).filter({ visible: true }).first().click()
  // /admin has a password of its own and sends everybody without it to its sign-in page
  const ok = address === '/admin' ? await page.waitForURL(u => /^\/admin(\/login)?$/.test(u.pathname)).then(() => true, () => false) : await at(page, address)
  let word = first
  if (ok && !['/queue', '/staff', '/admin'].includes(address)) { await page.waitForTimeout(700); word = await title(page) }
  check(`"${was}" is found under "${first}"`, ok, where(page)); check(`"${was}": the title is the word that was pressed`, [first, then].includes(word), word); await x.context.close()
}

// the made-up till has no staff, so it is a shop with one person until the menus for a team are turned on
async function till(style, team) {
  const tag = `☰ of the till (${style}, ${team ? 'team' : 'one person'})`
  const x = await openPos(browser, APP, { look: style, size: PHONE, storage: team ? { alan_show_advanced_features: 'true' } : {} }), p = x.page
  if (style === 'new') { await p.getByRole('button', { name: 'เพิ่มเติม', exact: true }).click(); const link = p.getByRole('dialog').getByRole('link'); await link.waitFor(); check(`${tag}: one way to the back office`, await link.count() === 1 && await link.getAttribute('href') === '/cafe'); await x.context.close(); return }
  else await p.getByRole('button', { name: 'เมนูหลัก', exact: true }).click()
  const links = p.getByRole('dialog', { name: 'เมนูหลัก' }).getByRole('link'); await links.first().waitFor()
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/till-${style}.png` })
  const words = (await links.allInnerTexts()).map(t => t.trim()), hrefs = await links.evaluateAll(a => a.map(e => e.getAttribute('href')))
  check(`${tag}: the same five`, words.join() === FIVE.join(), words.join().slice(0, 200))
  check(`${tag}: they lead to the back office`, hrefs.join() === `/cafe,/cafe?tab=menu,/cafe?tab=stock,${team ? '/cafe?tab=staff' : '/shop/team/employees'},/cafe?tab=settings`, hrefs.join().slice(0, 200)); await x.context.close()
}

async function backAndReload() {
  const x = await open(), { page } = x; await go(page, 'dashboard')
  await place(page, 'เมนู').click(); await at(page, '/cafe?tab=menu'); await place(page, 'สต็อก').click(); await at(page, '/cafe?tab=stock')
  await page.goBack(); check('Back: the place before, and the bar follows', await at(page, '/cafe?tab=menu') && await place(page, 'เมนู').getAttribute('aria-current') === 'page' && await title(page) === 'เมนู', where(page))
  await page.goForward(); await at(page, '/cafe?tab=stock'); await page.reload(); await page.waitForTimeout(1500)
  check('reload: the same place', where(page) === '/cafe?tab=stock' && await place(page, 'สต็อก').getAttribute('aria-current') === 'page', where(page)); await x.context.close()
}

async function twice() {
  const x = await open(), { page } = x; await go(page, 'dashboard')
  await place(page, 'สต็อก').dblclick(); await at(page, '/cafe?tab=stock'); await page.goBack(); check('pressed twice: one step back', await at(page, '/cafe'), where(page))
  await page.evaluate(() => { for (const n of ['เมนู', 'สต็อก', 'ตั้งค่า']) [...document.querySelectorAll('nav[aria-label="เมนูหลัก"] a')].find(a => a.textContent.trim() === n).click() })
  await page.waitForTimeout(1200); check('three places in a hurry: the last one counts', where(page) === '/cafe?tab=settings' && await title(page) === 'ตั้งค่า' && await place(page, 'ตั้งค่า').getAttribute('aria-current') === 'page', where(page)); await x.context.close()
}

async function typedText() {
  const x = await open(), { page } = x; let asked = 0; page.on('dialog', d => { asked++; void d.dismiss() })
  await go(page, 'stock'); await page.getByRole('button', { name: /วัตถุดิบชนิดใหม่/ }).click(); const field = page.getByPlaceholder('Fresh Milk'); await field.fill('พิมพ์ค้างไว้')
  await place(page, 'เมนู').click(); await at(page, '/cafe?tab=menu'); await place(page, 'สต็อก').click(); await at(page, '/cafe?tab=stock')
  check('typed text is still there after going to another place', await field.inputValue() === 'พิมพ์ค้างไว้' && asked === 0, `asked ${asked}`)
  await page.locator('header').getByRole('link', { name: 'หน้าขาย', exact: true }).click(); await page.waitForTimeout(1000)
  check('typed text, then "หน้าขาย": asked once, and stays', asked === 1 && where(page) === '/cafe?tab=stock', `${asked} ${where(page)}`); await x.context.close()
  const y = await open(); asked = 0; y.page.on('dialog', d => { asked++; void d.dismiss() })
  await go(y.page, 'profile'); await y.page.getByLabel('เบอร์โทรศัพท์').fill('0201'); await place(y.page, 'สต็อก').click(); await y.page.waitForTimeout(1000)
  check('typed on "บัญชีของฉัน", then another place: asked once, and stays', asked === 1 && where(y.page) === '/account/profile', `${asked} ${where(y.page)}`); await y.context.close()
}

async function offline() {
  const x = await open(), { page } = x; await go(page, 'categories')
  await page.getByRole('button', { name: /เพิ่มหมวดหมู่/ }).first().click(); const field = page.locator('main input[type=text]:visible, main input:not([type]):visible').first(); await field.fill('ค้าง')
  await x.context.setOffline(true); await place(page, 'พนักงาน').click(); await page.waitForTimeout(2500)
  const text = await page.locator('main').innerText().catch(() => '')
  check('no internet, a tab not opened yet: says so, with "ลองใหม่", and the bar stays', /ไม่ได้|ไม่มีอินเทอร์เน็ต/.test(text) && await page.getByRole('button', { name: 'ลองใหม่' }).filter({ visible: true }).count() > 0 && await nav(page).getByRole('link').count() === 5, text.slice(0, 200))
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline.png` })
  const sell = page.locator('header').getByRole('link', { name: 'หน้าขาย', exact: true }), notice = page.getByRole('status').filter({ hasText: 'ไม่มีเน็ต' })
  check('no internet: said in Thai, and nothing lies over "หน้าขาย"', await notice.isVisible() && await sell.click({ trial: true, timeout: 2000 }).then(() => true, () => false))
  await x.context.setOffline(false); await page.getByRole('button', { name: 'ลองใหม่' }).filter({ visible: true }).first().click(); await page.getByText('Test Person A').filter({ visible: true }).first().waitFor({ timeout: 10000 }).catch(() => {})
  check('internet back: the notice is gone, nothing lies over "หน้าขาย"', await notice.count() === 0 && await sell.click({ trial: true, timeout: 2000 }).then(() => true, () => false))
  check('internet back, "ลองใหม่": the page comes', (await page.locator('main').innerText()).includes('Test Person A'))
  await place(page, 'เมนู').click(); await page.getByRole('link', { name: 'หมวดหมู่', exact: true }).click(); check('what was typed before is still there', await field.inputValue() === 'ค้าง'); await x.context.close()
}

async function answers(what, answer) {
  for (const name of ['dashboard', 'menu', 'stock', 'staff', 'employees', 'settings', 'owner']) {
    const x = await open({ intercept: (u, q) => u.pathname.startsWith('/rest/v1/') && !/shop_users|shops$/.test(u.pathname) ? answer(u.pathname.replace('/rest/v1/', '')) : intercept(u, q) }), { page } = x
    await go(page, name); check(`${name}, ${what}: the frame stays`, await nav(page).getByRole('link').count() === 5 && !x.errors.length, x.errors.join().slice(0, 200)); await x.context.close()
  }
}

async function alone() {
  const x = await open({ intercept: (u, q) => u.pathname.endsWith('/rpc/get_all_staff') ? { status: 200, body: [] } : intercept(u, q) }), { page } = x; await go(page, 'dashboard')
  await place(page, 'พนักงาน').click(); check('shop with one person: "พนักงาน" opens the list with PINs', await at(page, '/shop/team/employees'), where(page)); await page.waitForTimeout(1200)
  const parts = async () => (await page.getByRole('link', { name: /^(วันนี้|ตารางงาน|สิทธิ์|จอลงเวลา)$/ }).filter({ visible: true }).allInnerTexts()).map(t => t.trim()).join()
  check('shop with one person: the pages for a team stay hidden', await parts() === '', await parts()); await page.getByRole('button', { name: /เปิดเมนูทีมงาน/ }).click(); await page.waitForTimeout(500)
  check('"เปิดเมนูทีมงาน" brings them back', (await parts()).split(',').sort().join() === ['วันนี้', 'ตารางงาน', 'สิทธิ์', 'จอลงเวลา'].sort().join(), await parts()); await x.context.close()
}

async function signOut() {
  const x = await open(), { page } = x; await go(page, 'settings'); let asked = 0; page.on('dialog', d => { asked++; void d.accept() })
  check('ตั้งค่า says who is signed in', await page.locator('main').getByText('x@local.test').filter({ visible: true }).count() > 0)
  await page.getByRole('button', { name: 'ออกจากระบบ' }).dblclick({ timeout: 8000 }).catch(() => {}); await page.waitForURL('**/login**').catch(() => {})
  check('sign out, pressed twice: the sign-in page, signed out', where(page).startsWith('/login') && asked === 0 && await page.evaluate(() => !localStorage.getItem('alan_pos_session')), `${asked} ${where(page)}`); await x.context.close()
}

// what the made-up shop does not show by itself: the start list with ticks and finished, and the window before deleting
async function filledColours() {
  const storage = { pos_last_print_info: JSON.stringify({ result: 'success', time: new Date().toISOString() }) }, white = l => l.evaluate(e => getComputedStyle(e).color === 'rgb(255, 255, 255)')
  const x = await open({ storage, intercept: (u, q) => u.pathname.endsWith('/rpc/get_site_settings') ? { status: 200, body: { shop_name: 'Test Shop', shop_address: 'x', shop_phone: '0201' } } : intercept(u, q) }), { page } = x
  await go(page, 'dashboard'); const tick = page.getByText('✓', { exact: true }).filter({ visible: true }).first(); await tick.waitFor()
  check('start list: the tick on green is white', await white(tick))
  await page.goto(APP + ALL.stock); await page.getByRole('button', { name: 'ลบ', exact: true }).first().click()
  check('stock, the window before deleting: the words on red are white', await white(page.getByRole('button', { name: /^ยืนยัน ลบ/ })))
  // every count is 12, so all tasks are done
  await page.route(u => /\/rest\/v1\/(recipes|inventory|employees|orders)$/.test(u.pathname), r => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*', 'content-range': '0-11/12' }, contentType: 'application/json', body: r.request().url().includes('/employees') ? '[{"role":"manager"}]' : '[]' }))
  await page.goto(APP + ALL.dashboard); const done = page.getByText('ยินดีด้วย! ร้านพร้อมขายแล้ว'); await done.waitFor({ timeout: 15000 })
  // half way through the flash, where it is strongest
  const strongest = await done.evaluate(e => { const a = document.getAnimations().find(a => a.animationName === 'cl-celebrate' && a.effect.target.contains(e)); a.pause(); a.currentTime = 750; const c = getComputedStyle(a.effect.target).backgroundColor; return Number(c.match(/[\/,] *([\d.]+)\)$/)?.[1] ?? 1) })
  check('start list finished: a light flash, the words stay readable', strongest < 0.3, `strength ${strongest}`); await x.context.close()
}

// what only shows after a press: every button of the page is pressed (nothing is really saved), also the ones that come
// up by it, and the words are measured after each
async function pressed(name) {
  const x = await open(), { page } = x, seen = new Set(), unread = new Set(), gold = new Set(), stuck = new Set(), start = Date.now(); page.on('dialog', d => void d.dismiss().catch(() => {}))
  page.on('filechooser', () => {}); await go(page, name); const home = where(page)
  const buttons = () => page.evaluate(() => [...document.querySelectorAll('main button:not(:disabled), [role=dialog] button:not(:disabled)')].filter(e => e.checkVisibility()).map((e, i) => { e.dataset.n = i; return [i, (e.getAttribute('aria-label') || e.innerText || e.title).replace(/\d+/g, '#').trim()] }))
  while (seen.size < 45 && Date.now() - start < 60000) {
    const next = (await buttons()).find(([, t]) => !seen.has(t) && !/ออกจากระบบ/.test(t)); if (!next) break
    seen.add(next[1])
    // a window lies over it: a fresh page, and the button is looked for again
    if (!await page.locator(`[data-n="${next[0]}"]`).click({ timeout: 700 }).then(() => true, () => false)) {
      await go(page, name); const again = (await buttons()).find(([, t]) => t === next[1])
      if (!again || !await page.locator(`[data-n="${again[0]}"]`).click({ timeout: 700 }).then(() => true, () => false)) { if (again) stuck.add(next[1]); continue }
    }
    await page.waitForTimeout(350)
    // a button that is still changing colour has neither its old nor its new contrast
    await page.evaluate(() => Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished))).catch(() => {})
    const m = await page.evaluate(measure).catch(() => null)
    if (m) { m.contrast.forEach(t => unread.add(`[${next[1].slice(0, 20)}] ${t}`)); m.gold.forEach(t => gold.add(`[${next[1].slice(0, 20)}] ${t}`)) }
    if (where(page) !== home) await go(page, name)
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-pressed.png` })
  check(`${name}, ${seen.size} buttons pressed: every word can be read (4.5)`, !unread.size, [...unread].slice(0, 8).join(' | '))
  check(`${name}: every button of the page can be pressed`, !stuck.size, [...stuck].join(' | '))
  check(`${name}, buttons pressed: no gold`, !gold.size, [...gold].slice(0, 5).join(' | ')); await x.context.close()
}

const ratio = async (page, name) => { const m = await page.evaluate(measure); return m.contrast.filter(t => t.startsWith(name)).join() }
const shown = l => l.waitFor({ timeout: 4000 }).then(() => true, () => false)

async function stockWords() {
  const x = await open(), { page } = x; await go(page, 'stock')
  const lines = await page.getByText(/34,495,250/).filter({ visible: true }).first().evaluate(e => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map(b => Math.round(b.bottom / 8))).size }).catch(() => 0)
  check('stock, phone: the value and its ₭ on one line', lines === 1, `${lines} lines`)
  await page.getByRole('button', { name: 'ตัดของเสีย', exact: true }).first().click(); const waste = page.getByRole('button', { name: 'บันทึกของเสีย', exact: true }), there = await shown(waste); await page.waitForTimeout(300)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/waste.png` })
  let low = await ratio(page, 'บันทึกของเสีย'); check('stock, "บันทึกของเสีย" can be read (4.5)', there && !low, low || 'no such button')
  // nothing filled in: refused with a sentence, nothing sent
  const before = x.calls.length; await waste.click().catch(() => {}); await page.waitForTimeout(400)
  check('stock, waste with nothing filled in: nothing is sent', there && !x.calls.slice(before).some(c => c.startsWith('POST') && /waste|movement|stock/.test(c)), x.calls.slice(before).join())
  await page.getByRole('button', { name: '+ รับของเข้า', exact: true }).first().click()
  // the old cost is 250 for one gram
  await page.getByLabel(/^จำนวนที่รับ/).fill('1'); await page.getByLabel(/^ราคาที่จ่ายทั้งหมด/).fill('900000'); await page.getByRole('button', { name: /เงินสด|ลิ้นชัก|โอน/ }).filter({ visible: true }).first().click()
  await page.getByRole('button', { name: 'บันทึกรับของ', exact: true }).click(); const sure = await shown(page.getByRole('button', { name: 'ยืนยัน ราคานี้ถูกต้อง' })); await page.waitForTimeout(300)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/price-jump.png` })
  low = await ratio(page, 'ยืนยัน ราคานี้'); check('stock, "ยืนยัน ราคานี้ถูกต้อง" can be read (4.5)', sure && !low, low || 'no such button'); await x.context.close()
}

async function pinAndFocus() {
  const x = await open(), { page } = x; await go(page, 'employees')
  const outline = () => page.evaluate(() => { const s = getComputedStyle(document.activeElement); return `${document.activeElement.tagName} ${s.outlineStyle} ${s.outlineColor}` }), isGold = c => /201, 168, 76/.test(c)
  // the four dots beside "PIN" against the card they lie on
  const dots = await page.getByText('PIN', { exact: true }).filter({ visible: true }).first().evaluate(e => { const dot = e.nextElementSibling.firstElementChild, of = n => getComputedStyle(n).backgroundColor; let card = e; while (/, 0\)$/.test(of(card))) card = card.parentElement; return [of(dot), of(card)] }).catch(() => [])
  check('list of staff: the PIN dots can be seen on the card', dots.length === 2 && dots[0] !== dots[1], dots.join(' on '))
  await page.getByRole('button', { name: /เพิ่มพนักงาน/ }).filter({ visible: true }).first().click(); const box = page.locator('input[maxlength="1"]').first(); await box.waitFor(); await box.fill('1')
  await page.waitForTimeout(300); const ground = await box.evaluate(e => getComputedStyle(e).backgroundColor), ring = await outline()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pin.png` })
  check('new member of staff: a filled PIN box is not gold', !isGold(ground), ground); check('new member of staff: the ring round the field is not gold', !isGold(ring), ring); await x.context.close()
  for (const address of ['/cafe?tab=stock', '/staff', '/account/reset-password']) {
    const y = await open({ size: PC }); await y.page.goto(APP + address); await y.page.waitForTimeout(1800); const rings = []
    for (let i = 0; i < 12; i++) { await y.page.keyboard.press('Tab'); rings.push(await y.page.evaluate(() => { const s = getComputedStyle(document.activeElement); return `${document.activeElement.textContent.trim().slice(0, 12)} ${s.outlineStyle} ${s.outlineColor}` })) }
    check(`${address}, keyboard: no gold ring`, !rings.some(isGold), rings.find(isGold)); await y.context.close()
  }
}

async function imported(fails) {
  const x = await open({ intercept: (u, q) => fails && u.pathname === '/rest/v1/recipes' && q.method() === 'POST' ? { status: 500, body: { message: 'boom' } } : intercept(u, q) }), { page } = x; let asked = 0; page.on('dialog', d => { asked++; void (fails ? d.dismiss() : d.accept()) })
  await go(page, 'import'); await page.locator('[data-cell="0-0"]').fill('Test Latte'); await page.locator('[data-cell="0-1"]').fill('25000')
  await page.getByRole('button', { name: /^นำเข้า \d+ รายการ$/ }).click(); await page.waitForTimeout(1200)
  const sent = x.calls.includes('POST /rest/v1/recipes'), link = place(page, 'สต็อก')
  if (await link.count() !== 1) check(`import ${fails ? 'refused' : 'done'}, then another place`, false, 'no bar with five places')
  else { await link.click(); await page.waitForTimeout(1200); check(fails ? 'import refused by the server, then another place: asked once, the rows stay' : 'import done, then another place: not asked, nothing is unsaved', sent && (fails ? asked === 1 && where(page) === '/cafe/import' : asked === 0 && where(page) === '/cafe?tab=stock'), `asked ${asked}, ${where(page)}`) }
  await x.context.close()
}

// the bar of the hour it is now has a colour of its own; the made-up sales are all at 9 o'clock
async function thisHour() {
  const x = await open(), { page } = x; await page.clock.setFixedTime(new Date(new Date().toISOString().slice(0, 10) + 'T02:30:00Z')); await go(page, 'dashboard')
  const bars = await page.locator('[title^="09h:"], .recharts-bar-rectangle path').evaluateAll(all => all.map(e => { const s = getComputedStyle(e); return e.closest('svg') ? s.fill : s.backgroundColor }))
  const dark = c => Math.max(...c.match(/[\d.]+/g).slice(0, 3).map(Number)) < 48
  check('overview, the bars of this hour are not black', bars.length > 1 && !bars.some(dark), bars.join(' | ')); await x.context.close()
}

// taken away by job 31: the only owner could shut the shop with it. The frame must not bring it back
async function noDeleteAccount() {
  const x = await open(), { page } = x; await go(page, 'security')
  const there = await shown(page.getByRole('button', { name: 'ออกจากระบบทุกอุปกรณ์' }))
  check('"ความปลอดภัย": opens, and no button deletes the account', there && await page.getByRole('button', { name: 'ลบบัญชี' }).count() === 0 && !await page.getByText('เขตอันตราย').count(), `opened ${there}`); await x.context.close()
}

// the list under ⋮ of the last person of a page: every line of it can be pressed, the bar at the bottom is not over it
async function lastMenu(size) {
  const x = await open({ size }), { page } = x, tag = `last ⋮ ${size.width}x${size.height}`; await go(page, 'employees')
  const lines = page.getByRole('button', { name: /แก้ไขข้อมูล|เปลี่ยน PIN|ดูประวัติ|ปิดการใช้งาน|เปิดการใช้งาน/ })
  await page.getByRole('button', { name: '⋮' }).last().click(); await lines.first().waitFor(); await page.waitForTimeout(200)
  // on a low screen the list scrolls inside itself; the page stays where it is
  const covered = await lines.evaluateAll(all => all.filter(e => { const y0 = scrollY; e.scrollIntoView({ block: 'nearest' }); if (scrollY !== y0) return true; const b = e.getBoundingClientRect(); return [b.top + 2, b.bottom - 2].some(y => !e.contains(document.elementFromPoint(b.left + b.width / 2, y))) }).map(e => e.innerText.trim()))
  check(`${tag}: four lines, each can be reached without moving the page`, await lines.count() === 4 && !covered.length, `${await lines.count()} lines, covered: ${covered}`)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/last-menu-${size.width}.png` })
  const before = x.calls.length; page.on('dialog', d => void d.accept().catch(() => {}))
  await lines.last().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(800)
  check(`${tag}: its last line does its work`, x.calls.slice(before).some(c => /^PATCH.*employees/.test(c)), x.calls.slice(before).join()); await x.context.close()
}

// A second tap on the same spot must close the list and do nothing: opening it may not bring one of its lines under the finger.
const TEAM = {
  shop_users: [{ id: 'm1', shop_id: SHOP, role: 'owner', active: true, email: 'x@local.test', user_id: id('b1') }, { id: 'm2', shop_id: SHOP, role: 'cashier', active: true, email: 'other@local.test', user_id: id('b2') }],
  shop_invitations: ['one', 'two', 'three'].map(n => ({ id: `i-${n}`, email: `${n}@local.test`, role: 'cashier', status: 'pending', token: `t-${n}`, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 864e5).toISOString() })),
}
async function tapTwice(name, size) {
  const x = await open({ size, intercept: (u, q) => { const t = u.pathname.replace('/rest/v1/', ''); return name === 'team' && q.method() === 'GET' && TEAM[t] ? { status: 200, body: TEAM[t] } : intercept(u, q) } }), { page } = x
  await go(page, name)
  const dots = page.locator('button', { hasText: /^⋮$/ }); await dots.first().waitFor()
  const n = await dots.count(), touch = size.width < 500, wrong = []; let tried = 0
  for (let i = 0; i < n; i++) for (const y of [60, 0.3, 0.5, 0.7, 1]) {
    // the ⋮ at several heights of the screen, and at the end of the page
    await page.evaluate(([i, y]) => { const b = [...document.querySelectorAll('button')].filter(e => e.innerText.trim() === '⋮')[i].getBoundingClientRect(); window.scrollTo(0, y === 1 ? 1e6 : y === 60 ? 0 : scrollY + b.top - innerHeight * y) }, [i, y])
    await page.waitForTimeout(60)
    const spot = await dots.nth(i).evaluate(e => { const b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2; return y > 0 && y < innerHeight && e.contains(document.elementFromPoint(x, y)) ? { x, top: b.top, bottom: b.bottom } : null })
    if (!spot) continue
    // the middle, and the edges a finger also hits
    for (const at of [(spot.top + spot.bottom) / 2, spot.top + 2, spot.bottom - 2]) {
      // an edge that lies under the bar before the tap is the bar's
      if (!await dots.nth(i).evaluate((e, [x, y]) => e.contains(document.elementFromPoint(x, y)), [spot.x, at])) continue
      const tap = () => touch ? page.touchscreen.tap(spot.x, at) : page.mouse.click(spot.x, at)
      const before = x.calls.length, scroll = await page.evaluate(() => scrollY); tried++
      await tap(); await page.waitForTimeout(120)
      const seen = await page.evaluate(([x, y]) => {
        const dots = document.elementFromPoint(x, y)?.closest('button'), list = dots?.parentElement.querySelector(':scope > div')
        if (dots?.innerText.trim() !== '⋮' || !list) return 'the finger is no longer on the ⋮'
        const b = list.getBoundingClientRect(), free = [b.top + 6, b.bottom - 6].every(v => list.contains(document.elementFromPoint(b.left + b.width / 2, v)))
        return !free ? 'a bar covers the list' : b.height < 60 ? `the list is only ${Math.round(b.height)} high` : ''
      }, [spot.x, at])
      const moved = await page.evaluate(() => scrollY) !== scroll
      await tap(); await page.waitForTimeout(120)
      const writes = x.calls.slice(before).filter(c => /^(PATCH|DELETE|POST) (?!.*rpc)/.test(c)), open = await page.locator('[class*="drop"]').count()
      if (seen || moved || writes.length || open) { wrong.push(`⋮ ${i + 1}/${n} at y=${Math.round(at)}: ${[seen, moved && 'the page moved', open && 'still open', ...writes].filter(Boolean).join(', ')}`); await page.keyboard.press('Escape'); await go(page, name); break }
    }
  }
  check(`${name} ${size.width}x${size.height}: two taps on a ⋮ do nothing (${tried} tries)`, n >= 3 && tried >= 9 && !wrong.length, `${n} ⋮, ${wrong.length} wrong: ${wrong.slice(0, 4).join(' | ')}`); await x.context.close()
}

async function wrongAddress() {
  const x = await open(), { page } = x
  for (const a of ['/cafe?tab=nonsense', '/cafe?tab=', '/cafe?tab=dashboard']) { await page.goto(APP + a); const seen = await page.getByText('ยอดขาย (วันนี้)').waitFor({ timeout: 15000 }).then(() => true, () => false); check(`${a}: opens the overview`, seen && where(page) === '/cafe', where(page)) }
  await x.context.close()
}

const run = f => { const label = f.label ?? f.name; return Object.assign(async () => { try { await f() } catch (e) { check(`${label}: finished`, false, String(e).split('\n')[0].slice(0, 200)) } }, { label }) }
const job = (label, f) => run(Object.assign(f, { label }))
const names = Object.keys(ALL)
const jobs = LIST ? [] : [
  ...names.flatMap(n => [job(`${n} 393`, () => look(n, PHONE)), job(`${n} 1366`, () => look(n, PC)), job(`${n} controls`, () => sameControls(n))]),
  ...ROADS.map(r => job(`"${r[0]}"`, () => roads(r))),
  ...['new', 'classic'].flatMap(s => [job(`☰ ${s}`, () => till(s, true)), job(`☰ ${s}, one person`, () => till(s, false))]),
  run(backAndReload), run(twice), run(typedText), run(offline), run(alone), run(signOut), run(filledColours), run(wrongAddress), run(thisHour), run(noDeleteAccount), ...[PHONE, { width: 830, height: 393 }, PC].map(z => job(`last menu ${z.width}`, () => lastMenu(z))),
  ...['employees', 'team'].flatMap(n => [PHONE, { width: 393, height: 700 }, { width: 360, height: 640 }, { width: 830, height: 393 }, { width: 1366, height: 768 }].map(z => job(`tap twice ${n} ${z.width}x${z.height}`, () => tapTwice(n, z)))),
  run(stockWords), run(pinAndFocus), job('import done', () => imported(false)), job('import refused', () => imported(true)), ...names.map(n => job(`${n} pressed`, () => pressed(n))),
  job('database error', () => answers('the database refuses', () => ({ status: 500, body: { message: 'boom', code: 'XX000' } }))), job('nothing in it', () => answers('nothing in it', t => ({ status: 200, body: NOTHING[t] ?? [] }))),
].filter(j => !ONLY || ONLY.test(j.label)).filter((_, i) => i % PARTS === PART - 1)
if (LIST) {
  const all = {}
  for (const n of names) { const x = await open(); await go(x.page, n); all[n] = await controls(x.page); console.log(n, all[n].length); await x.context.close() }
  writeFileSync(CONTROLS, JSON.stringify(all, null, 1) + '\n')
}
await Promise.all([1, 2, 3, 4].map(async () => { for (let j; (j = jobs.shift());) await j() }))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all pass'); process.exit(bad ? 1 : 0)
