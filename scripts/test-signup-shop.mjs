// Sign-up wizard on a LOCAL copy with 088: a name that another shop already has must give a new, separate shop.
// Setup as in scripts/local-copy-browser.mjs; the user c8000000-... must exist in auth.users of the copy.
import { launch, openContext } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150', NEW = { id: 'c8000000-0000-0000-0000-000000000001', email: 'new-shop@local.test' }
const browser = await launch(), { page } = await openContext(browser, { signedIn: NEW, users: {} }), log = []
page.on('response', async r => { if (/\/(shops|shop_users)/.test(r.url()) && r.request().method() !== 'OPTIONS') log.push(`${r.request().method()} ${r.url().split('/v1/')[1].slice(0, 60)} ${r.status()}`) })
await page.goto(APP + '/onboarding'); await page.waitForTimeout(6000)
for (let i = 0; i < 12 && page.url().includes('/onboarding'); i++) {
  const name = page.getByPlaceholder('ชื่อร้านของคุณ'); if (await name.count()) await name.fill('Alan Cafe')
  const buttons = page.getByRole('button').filter({ visible: true }), texts = await buttons.allInnerTexts()
  console.log(i, texts.map(t => t.replace(/\s+/g, ' ').slice(0, 25)).join(' | '))
  if (!texts.length) { await page.waitForTimeout(2000); continue }
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/signup-${i}.png` })
  const later = page.getByRole('button', { name: /ยังไม่มี — ตั้งทีหลัง/ }); if (await later.count()) await later.click()
  const next = page.getByRole('button', { name: /ถัดไป|ต่อไป|ข้าม|เริ่ม|เสร็จ|ยืนยัน/ }).filter({ visible: true }).last()
  await (await next.count() ? next : buttons.last()).click({ timeout: 4000 }).catch(e => console.log('  click:', String(e).slice(0, 80))); await page.waitForTimeout(1500)
}
console.log(page.url(), '\n' + log.join('\n')); const ok = log.some(l => /^POST shops.* 409/.test(l)) && log.some(l => /^POST shops.* 201/.test(l)) && log.some(l => /^POST shop_users.* 20/.test(l))
console.log(ok ? 'ALL PASS' : 'FAILED'); await browser.close(); process.exit(ok ? 0 : 1)
