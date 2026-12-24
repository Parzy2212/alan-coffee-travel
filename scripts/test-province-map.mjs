// The light province shapes of the travel map: node scripts/test-province-map.mjs
import { readFileSync } from 'node:fs'

const file = n => readFileSync(new URL(`../public/${n}`, import.meta.url), 'utf8')
const light = file('lao-provinces.geojson'), full = JSON.parse(file('lao_admin1.geojson')).features, small = JSON.parse(light).features
const rings = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flat()
const area = g => rings(g).reduce((n, r) => n + Math.abs(r.slice(1).reduce((s, b, i) => s + r[i][0] * b[1] - b[0] * r[i][1], 0)) / 2, 0)
let failed = 0
const check = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); if (!ok) failed++ }

check('every province is there, in both names', JSON.stringify(small.map(f => [f.properties.adm1_name, f.properties.adm1_name1])) === JSON.stringify(full.map(f => [f.properties.adm1_name, f.properties.adm1_name1])))
check('at most 250 KB', light.length <= 250_000, light.length)
check('every shape is closed', small.every(f => rings(f.geometry).every(r => r.length >= 4 && String(r[0]) === String(r.at(-1)))))
const off = full.map((f, i) => Math.abs(area(small[i].geometry) / area(f.geometry) - 1))
check('no province is more than 0.1% larger or smaller', Math.max(...off) < 0.001, off)
// A border between two provinces has the same line on both sides; thinned twice it would show gaps
const lines = new Map()
for (const f of small) for (const r of rings(f.geometry)) r.slice(1).forEach((b, i) => { const k = [String(r[i]), String(b)].sort().join(' '); lines.set(k, (lines.get(k) ?? 0) + 1) })
const shared = [...lines.values()].filter(n => n === 2).length
check('provinces still share their borders', shared > lines.size * 0.35 && ![...lines.values()].some(n => n > 2), `${shared} of ${lines.size}`)
console.log(failed ? `${failed} FAILED` : 'ALL PASS'); process.exit(failed ? 1 : 0)
