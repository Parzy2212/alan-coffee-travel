// Items 5 + 38 through the web API of a LOCAL copy (PostgREST), where a refused answer undoes the counting.
// SQL tests cannot see that. Asks for "exactly one row" the way .single() does.
//   COPY_API=http://localhost:3214 COPY_JWT_SECRET=... node scripts/test-pin-guess-http.mjs
import { createHmac } from 'node:crypto'
const API = process.env.COPY_API, SECRET = process.env.COPY_JWT_SECRET
if (!/^http:\/\/localhost:\d+$/.test(API ?? '') || !SECRET) throw new Error('local copy only: set COPY_API and COPY_JWT_SECRET')
const b = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const head = `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ role: 'authenticated', sub: 'ce000000-0000-0000-0000-00000000000c', email: 'ceo-cashier@local.test', exp: Math.floor(Date.now() / 1000) + 600 })}`
const jwt = `${head}.${createHmac('sha256', SECRET).update(head).digest('base64url')}`
const call = async (fn, body) => { const r = await fetch(`${API}/rpc/${fn}`, { method: 'POST', headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json', accept: 'application/vnd.pgrst.object+json' }, body: JSON.stringify(body) }); return `${r.status} ${await r.text()}` }
const shop = '9afdd9eb-728d-4e36-8077-492c92dbef30'
let n = 0, last = ''
for (; n < 40; n++) { last = await call('verify_employee_pin', { p_shop_id: shop, p_pin: 'xxxx' }); if (last.includes('PIN_LOCKED')) break }
const ok = last.includes('PIN_LOCKED') && n <= 20
console.log(ok ? 'PASS' : 'FAIL', `wrong PINs before the wait: ${n}`, last.slice(0, 160)); process.exit(ok ? 0 : 1)
