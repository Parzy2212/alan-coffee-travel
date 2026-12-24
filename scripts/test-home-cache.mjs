// The homepage's saved copy (lib/home-cache.ts) when Cloudflare's cache or the database misbehaves: node scripts/test-home-cache.mjs
import { readFileSync } from 'node:fs'
import ts from 'typescript'

// The two imports are replaced by stand-ins; everything else is the real file
const source = readFileSync(new URL('../lib/home-cache.ts', import.meta.url), 'utf8')
const body = source.replace(/^import .*\r?\n/gm, '')
if (source.match(/^import /gm).length !== 2) throw new Error('home-cache.ts has other imports than this test replaces')
const js = ts.transpileModule(`const getOptionalRequestContext = () => globalThis.T.ctx, fetchHomeData = () => globalThis.T.ask();\n${body}`, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { homeData } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

const home = heroImageUrl => ({ placeOnline: true, heroImageUrl, airbnbUrl: null })
const kept = (age, data = home('kept')) => async () => Response.json({ savedAt: Date.now() - age, data })
const nothing = async () => undefined, broken = async () => { throw new Error('cache error') }
const answers = async () => ({ data: home('database'), complete: true })
let failed = 0

async function visit(name, want, { match = nothing, put, ask = answers, cloudflare = true }) {
  const behind = [], saved = [], logged = [], log = console.error
  globalThis.T = { ask, ctx: cloudflare ? { ctx: { waitUntil: p => behind.push(p.then(() => 'ok', () => 'failed')) } } : undefined }
  const cache = { match, put: put ?? (async (key, r) => { saved.push((await r.json()).data.heroImageUrl) }) }
  Object.defineProperty(globalThis, 'caches', { value: cloudflare ? { default: cache } : undefined, configurable: true })
  console.error = (...a) => logged.push(a[0])
  let picture
  try { picture = (await homeData()).heroImageUrl } catch (e) { picture = `PAGE FAILS: ${e.message}` }
  const got = { picture, behind: (await Promise.all(behind)).join(), saved: saved.join(), logged: logged.length }
  console.error = log
  const ok = Object.entries({ behind: '', saved: '', logged: 0, ...want }).every(([k, v]) => got[k] === v)
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(got)); if (!ok) failed++
}

await visit('nothing saved: the database answers, and that is saved', { picture: 'database', saved: 'database' }, {})
await visit('saved under a minute ago: nobody is asked', { picture: 'kept' }, { match: kept(1000) })
await visit('older: shown at once, fetched again behind', { picture: 'kept', behind: 'ok', saved: 'database' }, { match: kept(99_999) })
await visit('reading fails: the database answers, and it is logged', { picture: 'database', saved: 'database', logged: 1 }, { match: broken })
await visit('saved copy is no JSON: the same, and it is replaced', { picture: 'database', saved: 'database', logged: 1 }, { match: async () => new Response('<html>404') })
await visit('saved copy has another shape: the same, and it is replaced', { picture: 'database', saved: 'database', logged: 1 }, { match: async () => Response.json({ savedAt: Date.now() }) })
await visit('saving fails: the visitor sees nothing of it', { picture: 'database', logged: 1 }, { put: broken })
await visit('saving fails behind an older copy', { picture: 'kept', behind: 'ok', logged: 1 }, { match: kept(99_999), put: broken })
await visit('the database fails behind an older copy', { picture: 'kept', behind: 'failed' }, { match: kept(99_999), ask: async () => { throw new Error('db') } })
await visit('an incomplete answer is shown but not saved', { picture: 'database' }, { ask: async () => ({ ...await answers(), complete: false }) })
await visit('not on Cloudflare: always the database', { picture: 'database' }, { cloudflare: false })
console.log(failed ? `${failed} FAILED` : 'ALL PASS'); process.exit(failed ? 1 : 0)
