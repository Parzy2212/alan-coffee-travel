// The owner does not want an "Install" box over any page. Chrome's own bar is stopped too, and the POS keeps its menu entry (test-pos-look-screens).
//   node scripts/test-no-install-banner.mjs [http://localhost:3150]
import { launch } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150'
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
  check(`${path} ${width}: the page is there and nothing asks to install`, text.trim().length > 20 && !/install|home screen/i.test(text), text.match(/.{0,30}(install|home screen).{0,30}/i)?.[0])
  await y.close()
}
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
