// Puts the current commit on the live site, only when it changes nothing but the visitor pages:
//   node scripts/push-live.mjs --reviewed "<who reviewed the diff and the result>" [--dry]     (--dry stops before the push)
// Money, sign-in, permissions, database, customer data and the POS are refused: the owner pushes those.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { check } from './check.mjs'
import { refusals } from './visitor-only.mjs'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).trim()
const stop = why => { console.error(`NOT PUSHED: ${why}`); process.exit(1) }
const clean = () => {
  if (git('status', '--porcelain', '--untracked-files=no')) stop('there are changes that are not committed')
  const extra = git('ls-files', '-o', '--exclude-standard', '--', 'app', 'components', 'contexts', 'lib', 'public')
  if (extra) stop(`these files are not in the commit, so the live build would miss them:\n${extra}`)
}

const args = process.argv.slice(2), dry = args.includes('--dry'), [flag, reviewed, ...rest] = args.filter(a => a !== '--dry')
if (flag !== '--reviewed' || !reviewed?.trim() || rest.length) stop('use: --reviewed "<who reviewed the diff and the result>" [--dry]')
clean()

git('fetch', '--quiet', 'origin', 'main')
const head = git('rev-parse', 'HEAD'), live = git('rev-parse', 'origin/main')
if (head === live) stop('the live site already has this commit')
if (git('merge-base', head, live) !== live) stop('origin/main has commits that this branch does not: merge them first')
console.log(git('log', '--oneline', `${live}..${head}`))

const { ok, report } = await check()
if (!ok) stop(`the checks fail\n${report}`)
const refused = refusals(git, live, head)
if (refused.length) stop(`the owner decides these:\n  ${refused.join('\n  ')}\nOwner's command: git push origin ${head.slice(0, 10)}:main`)
clean()
if (git('rev-parse', 'HEAD') !== head) stop('the branch changed while the checks ran')

console.log(`Reviewed: ${reviewed}`)
if (dry) { console.log('DRY RUN: ready to push'); process.exit(0) }
execFileSync('git', ['push', 'origin', `${head}:main`], { stdio: 'inherit' })
console.log('Pushed. The site updates in a few minutes: check the deploy and open the page.')
