// Puts the current commit on the live site, only when it changes nothing but the visitor pages:
//   node scripts/push-live.mjs --reviewed "<who reviewed the diff and the result>"   (--dry: stop before the push)
// Money, sign-in, permissions, database, customer data and the POS are refused: the owner pushes those.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { check } from './check.mjs'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).trim()
const stop = why => { console.error(`NOT PUSHED: ${why}`); process.exit(1) }

const VISITOR = [
  /^app\/(about|destinations|experiences|guides|map)\//, /^app\/(page|not-found)\.tsx$/, /^app\/(globals|fonts)\.css$/,
  /^components\/(HomeClient|Footer|Navbar|DestinationMap|JsonLd)\.tsx$/,
  /^public\/.+\.(png|jpe?g|webp|avif|svg|woff2|geojson)$/, /^docs\/.+\.md$/, /^[^/]+\.md$/,
]
// a visitor page that starts writing, calling the server or changing how it is served is no longer only a page
const NOT_ONLY_A_PAGE = /\.(rpc|insert|update|upsert|delete)\(|\/api\/|authClient|SUPABASE_|dangerouslySetInnerHTML|export const (runtime|dynamic|revalidate)/

const args = process.argv.slice(2), reviewed = args[args.indexOf('--reviewed') + 1]
if (!args.includes('--reviewed') || !reviewed || reviewed.startsWith('--')) stop('say who reviewed the diff and the result: --reviewed "..."')
if (git('status', '--porcelain', '--untracked-files=no')) stop('there are changes that are not committed')

git('fetch', '--quiet', 'origin', 'main')
const head = git('rev-parse', 'HEAD'), live = git('rev-parse', 'origin/main')
if (head === live) stop('the live site already has this commit')
if (git('merge-base', head, live) !== live) stop('origin/main has commits that this branch does not: merge them first')

// every commit becomes public, so each one is looked at, not only the final difference
const commits = git('rev-list', `${live}..${head}`).split('\n'), refused = new Set()
for (const c of commits) {
  if (git('rev-list', '--parents', '-n', '1', c).split(' ').length > 2) refused.add(`${c.slice(0, 7)} is a merge`)
  for (const line of git('diff-tree', '--no-commit-id', '--no-renames', '--name-status', '-r', c).split('\n').filter(Boolean)) {
    const [how, file] = line.split('\t')
    if (!VISITOR.some(r => r.test(file))) refused.add(file)
    else if (how !== 'M' && /^app\/.+\.tsx?$/.test(file)) refused.add(`${file} (adds or removes a file under app/: test on the Cloudflare build first)`)
    else if (/\.tsx?$/.test(file) && git('diff-tree', '-p', '--no-commit-id', c, '--', file).split('\n').some(l => /^[+-](?![+-]{2})/.test(l) && NOT_ONLY_A_PAGE.test(l))) refused.add(`${file} (touches data or how the page is served)`)
  }
}
console.log(git('log', '--oneline', `${live}..${head}`))
if (refused.size) stop(`the owner decides these:\n  ${[...refused].join('\n  ')}\nOwner's command: git push origin ${head.slice(0, 10)}:main`)

const { ok, report } = await check()
if (!ok) stop(`the checks fail\n${report}`)
console.log(`Reviewed: ${reviewed}`)
if (args.includes('--dry')) { console.log('DRY RUN: ready to push'); process.exit(0) }
execFileSync('git', ['push', 'origin', `${head}:main`], { stdio: 'inherit' })
console.log('Pushed. The site updates in a few minutes: check the deploy and open the page.')
