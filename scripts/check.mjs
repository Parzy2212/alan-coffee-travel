// Quick checks that need no server or database, all at once (about 30 s): node scripts/check.mjs
// The browser suites (scripts/test-*.mjs with a port) are not in here: run the ones for what you changed.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const JOBS = {
  types: ['node_modules/typescript/bin/tsc', '--noEmit'],
  lint: ['node_modules/eslint/bin/eslint.js', '.'],
  ...Object.fromEntries(['camera-error', 'help-text', 'home-cache', 'menu-kind', 'next-level', 'qr', 'province-map', 'receipt-html', 'shift-hours', 'small-photo', 'pos-routes', 'visitor-only'].map(n => [n, [`scripts/test-${n}.mjs`]])),
}

const run = ([name, args]) => new Promise(done => {
  const p = spawn(process.execPath, args, { cwd: ROOT }); let out = ''
  p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { out += d })
  p.on('error', e => done({ name, ok: false, out: String(e) }))
  p.on('close', code => done({ name, ok: code === 0, out }))
})

export async function check() {
  const failed = (await Promise.all(Object.entries(JOBS).map(run))).filter(r => !r.ok)
  return { ok: !failed.length, report: failed.map(r => `FAIL ${r.name}\n${r.out.trim().split('\n').slice(-25).join('\n')}`).join('\n\n') }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { ok, report } = await check()
  console.log(ok ? `PASS ${Object.keys(JOBS).join(', ')}` : report)
  process.exit(ok ? 0 : 1)
}
