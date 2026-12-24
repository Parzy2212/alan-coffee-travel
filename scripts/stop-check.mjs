// Stop hook: Claude may not end its turn while the quick checks fail. Runs only when code changed since the last pass.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { check } from './check.mjs'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 })
const CODE = ['app', 'components', 'contexts', 'lib', 'scripts', 'package.json', 'tsconfig.json', '*.ts', '*.mjs']
const TRIES = 3

const hash = createHash('sha256').update(git('rev-parse', 'HEAD')).update(git('diff', 'HEAD', '--', ...CODE))
for (const f of git('ls-files', '-o', '-z', '--exclude-standard', '--', ...CODE).split('\0').filter(Boolean)) hash.update(f).update(readFileSync(f))
const now = hash.digest('hex')

const file = git('rev-parse', '--git-path', 'alan-stop-check.json').trim()
const last = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
if (last.passed === now) process.exit(0)

const { ok, report } = await check()
if (ok) { writeFileSync(file, JSON.stringify({ passed: now })); process.exit(0) }

const tries = (last.tries ?? 0) + 1
if (tries > TRIES) {
  // never trap the session: let it stop, but make the owner see that the checks fail
  writeFileSync(file, '{}')
  console.log(JSON.stringify({ systemMessage: `ด่านตรวจยังไม่ผ่านหลังลองแก้ ${TRIES} ครั้ง งานนี้ยังไม่เสร็จ\n${report.slice(0, 1500)}` }))
  process.exit(0)
}
writeFileSync(file, JSON.stringify({ tries }))
console.error(`The quick checks fail (try ${tries} of ${TRIES}). Fix the cause, or tell the owner plainly that the work is not finished.\n${report}`)
process.exit(2)
