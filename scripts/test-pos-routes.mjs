// The visitor site and the POS do not mix: every folder of app/ is one or the other, and only the POS ones carry the
// POS app, name and noindex: node scripts/test-pos-routes.mjs
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const js = ts.transpileModule(readFileSync(`${ROOT}lib/pos-routes.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { POS_ROUTES } = await import(`data:text/javascript,${encodeURIComponent(js)}`)
// admin edits the visitor site; api is data, not pages
const VISITOR = ['about', 'admin', 'api', 'become-a-guide', 'contact', 'destinations', 'experiences', 'food', 'guides', 'history', 'map']
let bad = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) bad++ }

const folders = readdirSync(`${ROOT}app`, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)
const unlisted = folders.filter(f => !POS_ROUTES.includes(f) && !VISITOR.includes(f))
check('every folder of app/ is the POS or the visitor site', !unlisted.length, unlisted.join(' '))

// the layout of a POS route takes its metadata from PosSection, directly or through ShopSection
const usesPos = file => existsSync(ROOT + file) && /export \{[^}]*metadata[^}]*\} from '@\/components\/(PosSection|ShopSection)'/.test(readFileSync(ROOT + file, 'utf8'))
check('ShopSection takes the POS metadata', usesPos('components/ShopSection.tsx'))
const without = POS_ROUTES.filter(r => !usesPos(`app/${r}/layout.tsx`))
check('every POS route has the POS app, name and noindex', !without.length, without.join(' '))
const wrong = VISITOR.filter(r => usesPos(`app/${r}/layout.tsx`))
check('no visitor route has them', !wrong.length, wrong.join(' '))
process.exit(bad ? 1 : 0)
