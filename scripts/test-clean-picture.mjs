// What an uploaded photo becomes (lib/clean-picture.ts), in a real browser: node scripts/test-clean-picture.mjs [photo.jpg ...]
// Needs Chrome; no server, no database. Photos given on the command line only have their new size printed.
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import ts from 'typescript'

let failed = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) failed++ }
const js = ts.transpileModule(readFileSync(new URL('../lib/clean-picture.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const browser = await chromium.launch({ channel: 'chrome' }), page = await browser.newPage()
async function clean(bytes, type) {
  const r = await page.evaluate(async ([js, b64, type]) => {
    const { cleanPicture } = await import(`data:text/javascript;base64,${btoa(unescape(encodeURIComponent(js)))}`)
    const { blob, ext } = await cleanPicture(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'x', { type }))
    let s = ''; for (const n of new Uint8Array(await blob.arrayBuffer())) s += String.fromCharCode(n)
    return { ext, type: blob.type, b64: btoa(s) }
  }, [js, bytes.toString('base64'), type])
  const out = Buffer.from(r.b64, 'base64'), m = await sharp(out).metadata()
  return { ...r, out, size: `${m.width}x${m.height}`, hidden: !!(m.exif || m.xmp || m.iptc) || out.includes('SECRETPLACE'), pixel: async (x, y) => [...await sharp(out).ensureAlpha().extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer()] }
}
const picture = (width, height, more = {}) => sharp({ create: { width, height, channels: 3, background: '#c03020', ...more } })
const phone = { IFD0: { ImageDescription: 'SECRETPLACE' }, IFD3: { GPSLatitude: '14/1 48/1 0/1', GPSLatitudeRef: 'N' } }
const jpg = (w, h, orientation = 1) => picture(w, h).withExif(phone).withMetadata({ orientation, exif: phone }).jpeg().toBuffer()

const land = await jpg(4000, 3000), a = await clean(land, 'image/jpeg')
check('the test photo carries a place, as a phone photo does', land.includes('SECRETPLACE'))
check('wide photo: 1600 wide', a.size === '1600x1200' && a.ext === 'jpg', a.size)
check('wide photo: nothing about place or time is left', !a.hidden)
const b = await clean(await jpg(2160, 3840), 'image/jpeg'); check('tall photo: 1600 high', b.size === '900x1600' && !b.hidden, b.size)
const c = await clean(await jpg(4000, 3000, 6), 'image/jpeg'); check('phone held upright (turned by a tag): stays upright', c.size === '1200x1600' && !c.hidden, c.size)
const d = await clean(await jpg(800, 600), 'image/jpeg'); check('small photo: not made bigger, still cleaned', d.size === '800x600' && !d.hidden, d.size)
const e = await clean(await picture(2000, 1000, { channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }).withExif(phone).png().toBuffer(), 'image/png')
check('see-through PNG: still a see-through PNG, 1600 wide', e.size === '1600x800' && e.type === 'image/png' && e.ext === 'png' && (await e.pixel(5, 5))[3] === 0 && !e.hidden, `${e.size} ${e.type}`)
for (const file of process.argv.slice(2)) { const r = await clean(readFileSync(file), 'image/jpeg'); console.log(`photo ${file.split(/[\\/]/).pop()}: ${r.size}, ${Math.round(r.out.length / 1024)} KB`); if (process.env.OUT) await sharp(r.out).toFile(`${process.env.OUT}/${file.split(/[\\/]/).pop()}.${r.ext}`) }
await browser.close(); console.log(failed ? `${failed} FAILED` : 'ALL PASS'); process.exit(failed ? 1 : 0)
