// No "Install" box comes up over any page and Chrome's own bar is stopped. The login page has a small corner button instead, which
// opens the choice of device (InstallApp); the POS has the same window in its menu (test-pos-look-screens).
//   node scripts/test-no-install-banner.mjs [http://localhost:3150]
import { mkdirSync } from 'node:fs'
import { launch } from './local-copy-browser.mjs'
import { audit } from './pos-look-audit.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', SHOTS = process.argv[3]
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const browser = await launch()
for (const width of [1366, 390]) for (const path of ['/', '/login', '/destinations', '/admin/login']) {
  const y = await browser.newContext({ viewport: { width, height: 800 }, serviceWorkers: 'block' }), p = await y.newPage()
  // only the site's own pages are read; nothing is written and no visit is counted
  await p.route('**/*', r => r.request().url().startsWith(APP) && r.request().method() === 'GET' ? r.continue() : r.abort())
  await p.goto(APP + path)
  // sent until the page has started and answers it, so a page still loading does not pass
  const stopped = await p.waitForFunction(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true })
    e.prompt = async () => {}; e.userChoice = Promise.resolve({ outcome: 'dismissed' })
    return !window.dispatchEvent(e)
  }, null, { timeout: 20000 }).then(() => true, () => false)
  await p.waitForTimeout(500)
  check(`${path} ${width}: Chrome's own bar is stopped`, stopped)
  const text = await p.locator('body').innerText()
  check(`${path} ${width}: the page is there and nothing asks to install`, text.trim().length > 20 && !/install|home screen|ติดตั้ง|ຕິດຕັ້ງ/i.test(path === '/login' ? text.replace('ติดตั้งแอป', '') : text), text.match(/.{0,30}(install|home screen).{0,30}/i)?.[0])
  await y.close()
}

const UA = {
  pc: undefined,
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
}
async function login({ device = 'pc', lang = 'th', asApp = false, start = '/login' } = {}) {
  const phone = device !== 'pc'
  const y = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 }, userAgent: UA[device], hasTouch: phone, serviceWorkers: 'block' }), p = await y.newPage()
  await p.route('**/*', r => r.request().url().startsWith(APP) && r.request().method() === 'GET' ? r.continue() : r.abort())
  await p.addInitScript(([l, app]) => {
    localStorage.setItem('alan_lang', l)
    if (!app) return
    const real = window.matchMedia.bind(window)
    window.matchMedia = q => /standalone/.test(q) ? { ...real('all'), matches: true } : real(q)
  }, [lang, asApp])
  await p.goto(APP + start)
  return { y, p, corner: p.getByRole('button', { name: { th: 'ติดตั้งแอป', lo: 'ຕິດຕັ້ງແອັບ', en: 'Install app' }[lang], exact: true }), dialog: p.getByRole('dialog') }
}
const offer = (p, outcome) => p.waitForFunction(o => {
  const e = new Event('beforeinstallprompt', { cancelable: true })
  e.prompt = async () => { window.__asked = (window.__asked ?? 0) + 1 }; e.userChoice = Promise.resolve({ outcome: o })
  return !window.dispatchEvent(e)
}, outcome)
const chosen = d => d.locator('button[aria-pressed=true]').innerText()

for (const [device, name] of [['pc', 'คอมพิวเตอร์'], ['android', 'Android'], ['iphone', 'iPhone / iPad']]) {
  const { y, p, corner, dialog } = await login({ device })
  await corner.waitFor()
  const r = await corner.boundingBox(), w = p.viewportSize().width
  check(`${device}: the button sits in the top right corner, 44px high`, r.y < 40 && r.x + r.width > w - 40 && r.x > w / 2 && r.height >= 44, JSON.stringify(r))
  check(`${device}: it covers no field or word`, await p.evaluate(({ x, y, width, height }) => ![...document.querySelectorAll('input, h1, h2, p, form button')].some(e => { const q = e.getBoundingClientRect(); return q.width && q.x < x + width && q.right > x && q.y < y + height && q.bottom > y }), r))
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${device}-login.png` })
  await corner.click()
  check(`${device}: this device is chosen already`, await chosen(dialog) === name, await chosen(dialog))
  for (const other of ['Android', 'iPhone / iPad', 'คอมพิวเตอร์']) {
    await dialog.getByRole('button', { name: other, exact: true }).click()
    const phoneElsewhere = other !== name && other !== 'คอมพิวเตอร์'
    check(`${device} > ${other}: three steps, a code to scan only for another phone`, await dialog.locator('ol li').count() === 3 && await dialog.getByRole('img').count() === (phoneElsewhere ? 1 : 0))
    const a = await p.evaluate(audit)
    check(`${device} > ${other}: readable, 44px, nothing cut or sideways`, !a.contrast.length && !a.small.length && !a.spill.length && !a.wide, JSON.stringify(a))
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/${device}-${other.slice(0, 7).trim()}.png` })
  }
  await p.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' })
  check(`${device}: Esc closes the window`, true)
  if (device === 'iphone') { await y.close(); continue }
  // the browser is willing: one press, no steps
  await offer(p, 'dismissed'); await corner.click()
  const now = dialog.getByRole('button', { name: 'ติดตั้งในเครื่องนี้' })
  await now.waitFor(); check(`${device}: nothing is asked before the press`, await p.evaluate(() => window.__asked === undefined))
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${device}-one-press.png` })
  await now.click(); await dialog.locator('ol').waitFor(); check(`${device}: refused, so the steps are shown`, await p.evaluate(() => window.__asked === 1))
  await offer(p, 'accepted'); await now.click(); await dialog.getByText('ติดตั้งแล้ว').waitFor(); check(`${device}: accepted, so it says where the app is`, true)
  await y.close()
}
for (const lang of ['lo', 'en']) {
  const { y, p, corner, dialog } = await login({ lang, device: 'android' })
  await corner.click(); const text = await dialog.innerText()
  check(`${lang}: no Thai in the window`, !/[ก-ฺเ-๛]/.test(text), text); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${lang}.png` }); await y.close()
}
{
  const { y, p, corner } = await login({ asApp: true })
  await p.locator('input').first().waitFor(); await p.waitForLoadState('networkidle')
  check('inside the installed app there is no button', !await corner.count()); await y.close()
}
{
  // the visitor site is another app: its offer must not install that one from the POS
  const { y, p, dialog } = await login({ start: '/destinations' })
  await offer(p, 'accepted')
  await p.evaluate(() => { window.__same = 1; window.next.router.push('/login') })
  await p.getByRole('button', { name: 'ติดตั้งแอป', exact: true }).click()
  check('an offer from a visitor page is not used', await p.evaluate(() => window.__same === 1) && await dialog.locator('ol li').count() === 3); await y.close()
}
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
