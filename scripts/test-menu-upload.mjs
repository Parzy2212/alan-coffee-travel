// Typing in the menu form while its picture is still uploading must survive, and the form cannot be saved without that picture.
// LOCAL copy only, see scripts/local-copy-browser.mjs.   node scripts/test-menu-upload.mjs [http://localhost:3161]
import { launch, openContext } from './local-copy-browser.mjs'
const APP = process.argv[2] ?? 'http://localhost:3150'
const OWNER = { id: 'ce000000-0000-0000-0000-00000000000a', email: 'ceo-owner@local.test' }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
let bad = 0, answer
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) bad++ }
const uploadAnswered = new Promise(done => { answer = done })
let uploadAsked; const asked = new Promise(done => { uploadAsked = done })
const browser = await launch()
const x = await openContext(browser, { signedIn: OWNER, size: { width: 1366, height: 900 }, intercept: async u => {
  if (!u.pathname.startsWith('/storage/v1/object/menu-images/')) return
  uploadAsked(); await uploadAnswered
  return { status: 200, body: { Key: u.pathname.slice('/storage/v1/object/'.length), Id: 'x' } }
} }), { page: p } = x
await p.goto(APP + '/cafe?tab=menu')
await p.getByRole('button', { name: /เพิ่มเมนู/ }).first().click()
const name = p.getByPlaceholder(process.env.NAME_HINT ?? /ลาเต้/).first(), save = p.getByRole('button', { name: '✓ บันทึก' })
await name.fill('ก่อนอัปโหลด')
await p.locator('input[type=file]').first().setInputFiles({ name: 'cup.png', mimeType: 'image/png', buffer: PNG })
await asked
await name.fill('พิมพ์ระหว่างอัปโหลด')
check('save waits for the picture', await save.isDisabled())
answer()
await p.locator('img[src*="/menu-images/recipes/"]').first().waitFor({ state: 'attached' })
check('text typed during the upload is kept', await name.inputValue() === 'พิมพ์ระหว่างอัปโหลด', await name.inputValue())
check('save works again', await save.isEnabled())
check('no page errors', !x.errors.length, x.errors.join().slice(0, 300))
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0)
