// Draws every icon and small logo (browser tab, Google, both apps, menu bars) from the shop's logo (components/logo-paths.ts).
//   node scripts/make-icons.mjs [picture to look at]
// After a change, raise ?v= in app/layout.tsx, components/PosSection.tsx, components/Navbar.tsx, public/manifest.json and public/travel.webmanifest
import { writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { mark } from '../components/logo-paths.ts'
// share: width of the logo in the square. Android cuts app icons to the middle circle (80%)
const draw = (size, share, back) => {
  const side = 948 / share, from = 500 - side / 2
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="${from} ${from} ${side} ${side}">
    <rect x="${from}" y="${from}" width="${side}" height="${side}" fill="${back}"/>${mark('#d9b166', '#0b0b0b')}</svg>`)).resize(size, size).png({ compressionLevel: 9 }).toBuffer()
}
const app = size => draw(size, .8, '#0b0b0b')
for (const n of [72, 96, 128, 144, 152, 192, 384, 512]) writeFileSync(`public/icons/icon-${n}x${n}.png`, await app(n))
for (const n of [180, 192, 512]) writeFileSync(`public/icons/travel-${n}.png`, await app(n))
await sharp(await draw(216, 1, 'none')).toFile('components/pos/cat.png')
await sharp(await draw(132, 1, 'none')).webp({ lossless: true }).toFile('public/site/cat.webp')

const sizes = [16, 32, 48, 96], pics = await Promise.all(sizes.map(n => draw(n, 1, 'none')))
const head = Buffer.alloc(6 + 16 * pics.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(pics.length, 4)
let at = head.length
pics.forEach((p, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = sizes[i]; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(p.length, o + 8); head.writeUInt32LE(at, o + 12); at += p.length })
writeFileSync('public/favicon.ico', Buffer.concat([head, ...pics]))
if (process.argv[2]) {
  const twice = await Promise.all(pics.map((p, i) => sharp(p).resize(sizes[i] * 2, null, { kernel: 'nearest' }).toBuffer()))
  const row = (list, top) => list.map((input, i) => ({ input, left: 530 + [0, 40, 110, 220][i], top }))
  await sharp({ create: { width: 1000, height: 520, channels: 3, background: '#fff' } }).composite([{ input: { create: { width: 480, height: 200, channels: 3, background: '#202124' } }, left: 520, top: 310 }, { input: await app(512), left: 0, top: 0 }, { input: await app(72), left: 530, top: 0 }, ...row(twice, 90), ...row(twice, 312)]).png().toFile(process.argv[2])
}
