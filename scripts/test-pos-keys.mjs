// Digits typed on a real keyboard must not add menu items while the PIN pad or any window is open
// or on its way (both looks), and a device that never chose a look gets the new one.
//   node scripts/test-pos-keys.mjs [http://localhost:3160]
import { launch, openPos } from './pos-look-stub.mjs'
const APP = process.argv[2] ?? 'http://localhost:3160'
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }
const browser = await launch()
const bill = p => p.evaluate(() => localStorage.getItem('pos_cart'))
const press = async (p, keys) => { for (const k of keys) await p.keyboard.press(k); await p.waitForTimeout(200) }

async function looks(look) {
  const x = await openPos(browser, APP, { look, clockedIn: false }), { page: p, state } = x
  const forgot = p.getByRole('button', { name: /ลืม PIN/ })
  await forgot.waitFor()
  await press(p, ['1', '2', '3', '4'])
  await forgot.waitFor({ state: 'detached' }); await p.getByText(/สวัสดี/).waitFor({ state: 'detached' })
  check(`${look}: PIN 1234 clocks in`, state.rpc.some(r => r.fn === 'pos_shift_start'))
  check(`${look}: PIN 1234 leaves the bill unchanged`, await bill(p) === '[]', await bill(p))
  await press(p, ['3'])
  check(`${look}: digit adds an item when nothing is open`, JSON.parse(await bill(p)).length === 1)
  // windows that used to let digits through: drink options, queue, open/close shift, shortcuts list
  const one = await bill(p)
  const windows = {
    options: () => p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'อเมริกาโน่' }).first().click(),
    queue: () => p.locator('header button', { hasText: 'คิว' }).click(),
    shift: async () => { if (look === 'new') await p.getByRole('button', { name: 'เพิ่มเติม' }).click(); await p.locator('header button', { hasText: 'เปิด/ปิดกะ' }).click() },
    shortcuts: () => p.keyboard.press('F1'),
  }
  for (const [name, open] of Object.entries(windows)) {
    await p.reload(); await p.getByText('ครัวซองต์').first().waitFor()
    await open(); await p.waitForTimeout(300)
    await p.evaluate(() => document.activeElement?.blur())
    await press(p, ['1', '3', '4'])
    check(`${look}: digits ignored behind ${name}`, await bill(p) === one, await bill(p))
  }
  check(`${look}: no page errors`, !x.errors.length, x.errors.join())
  await x.context.close()
}
// money typed in the payment window is the money received, on a real keyboard and on the keys on the screen
async function money(look) {
  const x = await openPos(browser, APP, { look, size: { width: 1366, height: 768 } }), { page: p, state } = x
  await p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'ครัวซองต์' }).first().click(); await p.waitForTimeout(400)
  await p.locator('button', { hasText: look === 'new' ? /^รับเงิน$/ : /^ชำระเงิน/ }).last().click()
  const button = name => p.getByRole('button', { name, exact: true }).last()
  const quick = k => button(look === 'new' ? `${k},000` : `${k}K`)
  await button('00').waitFor(); await p.evaluate(() => document.activeElement?.blur())
  // the bill is 28,000: the change on screen tells what was counted as received
  const change = async (name, want) => check(`${look}: ${name}`, await p.getByText(want).first().waitFor({ timeout: 2500 }).then(() => true, () => false), (await p.locator('body').innerText()).match(/ทอน.{0,30}/s)?.[0])
  await p.keyboard.type('50000'); await change('typing 50000 is 50,000', /22,000/)
  await p.keyboard.press('Backspace'); await p.keyboard.press('Enter'); await p.waitForTimeout(200)
  check(`${look}: Backspace takes the last digit off, 5,000 pays nothing`, !state.orders.length)
  await quick(20).click(); await p.keyboard.type('60000'); await change('digits after a quick amount begin a new one', /32,000/)
  await quick(50).click(); await button('7').click(); await button('00').click(); await button('00').click(); await change('so do the keys on the screen', /42,000/)
  await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press('Space'); await p.waitForTimeout(200)
  await p.keyboard.press('Enter'); await p.waitForTimeout(800)
  const sold = state.rpc.filter(r => r.fn === 'checkout_order')
  check(`${look}: Space is the exact amount, Enter sells once with it`, sold.length === 1 && sold[0].args.p_amount_received === 28000, JSON.stringify(sold.map(r => r.args.p_amount_received)))
  check(`${look}: money: no page errors`, !x.errors.length, x.errors.join())
  await x.context.close()
}
async function defaults() {
  for (const [name, opts, want] of [
    ['mouse PC, no choice', { size: { width: 1366, height: 768 } }, 'new'],
    ['phone, no choice', { size: { width: 390, height: 844 } }, 'new'],
    ['tablet, no choice', { size: { width: 1024, height: 768 }, touch: true }, 'new'],
    ['phone, chose classic', { size: { width: 390, height: 844 }, look: 'classic' }, 'classic'],
    ['mouse PC, chose classic', { size: { width: 1366, height: 768 }, look: 'classic' }, 'classic'],
    ['mouse PC, chose new', { size: { width: 1366, height: 768 }, look: 'new' }, 'new'],
  ]) {
    const x = await openPos(browser, APP, { look: null, ...opts })
    await x.page.waitForTimeout(300)
    const got = await x.page.getByText('Cafe OS').count() ? 'classic' : 'new'
    check(`${name}: ${want} look`, got === want, got)
    await x.context.close()
  }
}
// slow internet: the menu is there before the PIN pad, and someone already types the PIN
async function beforeThePad(look) {
  let arrive; const hold = { shop_users: new Promise(go => { arrive = go }) }
  const x = await openPos(browser, APP, { look, clockedIn: false, hold }), p = x.page
  await p.getByText('ครัวซองต์').first().waitFor(); await press(p, ['1', '2', '3', '4'])
  const open = await p.locator('button', { hasText: /เพิ่มลง/ }).count()
  check(`${look}: digits typed before the PIN pad is there add nothing and open nothing`, await bill(p) === '[]' && !open, `${await bill(p)} ${open} windows`)
  arrive(); await p.getByRole('button', { name: /ลืม PIN/ }).waitFor({ timeout: 12000 }); await x.context.close()
}
// a payment left open over midnight: the PIN of the next morning is typed over it
async function newDay(look) {
  // clocked in yesterday; the POS locks as soon as the server answers
  const x = await openPos(browser, APP, { look, clockedInAt: new Date(Date.now() - 864e5).toISOString(), noShifts: true }), { page: p, state } = x
  await p.locator(look === 'new' ? 'main button' : 'button', { hasText: 'ครัวซองต์' }).first().click(); await p.waitForTimeout(400)
  await p.locator('button', { hasText: look === 'new' ? /^รับเงิน$/ : /^ชำระเงิน/ }).last().click(); await p.waitForTimeout(300)
  state.noShifts = false; await p.getByRole('button', { name: /ลืม PIN/ }).waitFor({ timeout: 75000 })
  state.hold.pos_shift_start = new Promise(() => {}); await press(p, ['1', '2', '3', '4', 'Enter']); await p.waitForTimeout(500)
  check(`${look}: new day over an open payment: the PIN takes no money`, !state.orders.length && JSON.parse(await bill(p)).length === 1, `${state.orders.length} sold`)
  await x.context.close()
}
await Promise.all(['classic', 'new'].map(l => money(l).catch(e => check(`${l}: money finished`, false, String(e).slice(0, 400)))))
await Promise.all(['classic', 'new'].map(l => newDay(l).catch(e => check(`${l}: new day finished`, false, String(e).slice(0, 400)))))
for (const f of [() => beforeThePad('classic'), () => beforeThePad('new'), () => looks('classic'), () => looks('new'), defaults]) await f().catch(e => check('finished', false, String(e.stack).slice(0, 700)))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
