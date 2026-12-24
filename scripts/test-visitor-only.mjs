// What may go live without the owner, tried on a small pretend repository: node scripts/test-visitor-only.mjs
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { refusals } from './visitor-only.mjs'

const dir = mkdtempSync(join(tmpdir(), 'visitor-only-')), at = f => join(dir, f)
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' }).trim()
const put = (f, text) => { mkdirSync(dirname(at(f)), { recursive: true }); writeFileSync(at(f), text) }
const commit = () => { git('add', '-A'); git('commit', '-qm', 'x'); return git('rev-parse', 'HEAD') }
const PAGE = 'app/about/AboutClient.tsx'
let failed = 0
function is(name, allowed, change) {
  const before = git('rev-parse', 'HEAD'); change(); const r = refusals(git, before, commit())
  const ok = allowed === !r.length; if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${allowed ? 'allowed' : 'refused'}: ${name}${ok ? '' : ` ${JSON.stringify(r)}`}`)
}
const add = (f, line) => () => appendFileSync(at(f), `${line}\n`)

git('init', '-q')
for (const f of [PAGE, 'app/globals.css', 'app/page.tsx', 'app/pos/POSClient.tsx', 'components/site/site.module.css', 'components/site/InquiryForm.tsx', 'components/JsonLd.tsx', 'lib/translations.ts', 'lib/money.ts', 'public/site/cat.webp', 'public/icons/i.png', 'middleware.ts', 'CLAUDE.md']) put(f, 'x\n')
commit()

is('words on a page', true, add(PAGE, '<p>-- new words</p>'))
is('visitor styles', true, add('components/site/site.module.css', '.a{color:red}'))
is('translations', true, add('lib/translations.ts', '// words'))
is('new picture', true, () => put('public/site/new.webp', 'x'))
is('document with a Thai name', true, () => put('docs/คู่มือ.md', 'x'))
for (const line of ["supabase.from('staff')", 'x.auth.signIn()', "fetch('/x')", "'use server'", 'process.env.A', "import x from '@/lib/offline-queue'", "} from './x'", '50,000 กีบ', '<script>', "export const runtime = 'edge'"]) is(`page line ${line}`, false, add(PAGE, line))
is('a removed data line', false, () => put(PAGE, 'x\n'))
is('a data line hidden behind a NUL byte', false, add(PAGE, "\0 supabase.rpc('x')"))
for (const f of ['app/pos/POSClient.tsx', 'app/globals.css', 'components/site/InquiryForm.tsx', 'components/JsonLd.tsx', 'lib/money.ts', 'middleware.ts', 'CLAUDE.md']) is(`edit ${f}`, false, add(f, 'y'))
for (const f of ['app/about/route.js', 'app/about/new/page.tsx', 'app/about/icon.png', 'public/site/a.svg', 'public/icons/new.png', 'supabase/migrations/1.sql', 'scripts/push-live.mjs']) is(`new ${f}`, false, () => put(f, 'x'))
is('removed picture', false, () => rmSync(at('public/site/cat.webp')))
{
  const before = git('rev-parse', 'HEAD'); appendFileSync(at('lib/money.ts'), 'z\n'); commit(); git('revert', '--no-edit', 'HEAD')
  const ok = refusals(git, before, git('rev-parse', 'HEAD')).includes('lib/money.ts'); if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} refused: money changed and then put back`)
}
rmSync(dir, { recursive: true, force: true })
console.log(failed ? `${failed} FAILED` : 'ALL PASS'); process.exit(failed ? 1 : 0)
