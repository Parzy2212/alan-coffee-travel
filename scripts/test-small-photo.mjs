// Small copies of the place photos: node scripts/test-small-photo.mjs
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { smallPhoto } from '../lib/small-photo.ts'

const dir = fileURLToPath(new URL('../public/site/places/', import.meta.url)), at = n => `https://x.supabase.co/storage/v1/object/public/destination-images/sae-pong-lai-waterfall/${n}`
let failed = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) failed++ }
const files = readdirSync(dir), read = files.map(f => readFileSync(dir + f))
for (const [i, f] of files.entries()) {
  check(`${f}: the page uses it`, smallPhoto(at(f.replace('.webp', '.jpg'))) === `/site/places/${f}`)
  check(`${f}: at most 250 KB, and no place or time from the phone`, read[i].length <= 250000 && !/EXIF|XMP /.test(read[i].toString('latin1', 0, 64) + read[i].toString('latin1', read[i].length - 4000)), read[i].length)
}
check('all photos of the page together are under 1 MB', read.reduce((n, b) => n + b.length, 0) < 1e6)
for (const url of [at('1999999999999-0.jpg'), 'https://x.supabase.co/storage/v1/object/public/destination-images/other/1787231459817-raw_1.jpg']) check('another photo is shown as it is', smallPhoto(url) === url)
console.log(failed ? `${failed} FAILED` : 'ALL PASS'); process.exit(failed ? 1 : 0)
