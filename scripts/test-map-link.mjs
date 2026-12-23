// Run: node --test scripts/test-map-link.mjs   (no network: the "server" that opens links is a fake)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readMapLink, followMapLink, toPoint } from '../lib/map-link.ts'
import { insideProvinces } from '../lib/laos-border.ts'
import { PROVINCE_DISTRICTS, PROVINCE_TH, PROVINCES, provinceOf } from '../lib/lao-districts.ts'

const P = { lat: 15.1836, lng: 106.1286 }
const point = (exact = true, p = P) => ({ kind: 'point', exact, ...p })
const SHORT = 'https://maps.app.goo.gl/Abc123'

test('links that carry a pin', () => {
  for (const t of [
    '15.1836, 106.1286', ' 15.1836,106.1286 ', '(15.1836, 106.1286)', '15.1836 106.1286',
    'https://www.google.com/maps/place/Tad+Fane/@15.18,106.12,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d15.1836!4d106.1286!16s',
    'https://www.google.com/maps?q=15.1836,106.1286&z=17', 'https://maps.google.com/?q=15.1836,106.1286', 'https://maps.google.com/maps?q=loc:15.1836,106.1286',
    'https://www.google.com/maps/search/?api=1&query=15.1836%2C106.1286', 'https://www.google.com/maps/search/15.1836,+106.1286?entry=tts',
    'https://www.google.com/maps/place/15.1836,106.1286/@15.1,106.1,17z', 'http://www.google.com/maps?q=15.1836,106.1286',
    'www.google.com/maps?q=15.1836,106.1286', 'Tad Fane\nhttps://www.google.co.th/maps?q=15.1836,106.1286',
  ]) assert.deepEqual(readMapLink(t), point(), t)
})

test('the pin wins over the middle of the screen; the middle alone is marked as not exact', () => {
  assert.deepEqual(readMapLink('https://www.google.com/maps/@15.1836,106.1286,14z'), point(false))
  assert.deepEqual(readMapLink('https://www.google.com/maps/place/X/@10.5,100.5,14z'), point(false, { lat: 10.5, lng: 100.5 }))
})

test('no coordinates: says so, never guesses', () => {
  for (const t of ['https://www.google.com/maps/place/Tad+Fane', 'https://www.google.com/maps?q=Tad+Fane', 'https://www.google.com/maps/search/?api=1&query=Tad',
    'https://www.google.com/maps?q=95.0,106.1', 'https://www.google.com/maps/dir/15.1,106.1/15.2,106.2/@15.1,106.1,12z', 'https://www.google.com/maps/place/%E0%A4%A'])
    assert.equal(readMapLink(t).kind, 'no-point', t)
})

test('fake and foreign addresses are refused', () => {
  for (const t of ['', 'Tad Fane', 'https://example.com/maps?q=15.1,106.1', 'https://www.google.com.evil.com/maps?q=15.1,106.1', 'https://evil.com/www.google.com/maps/@15.1,106.1',
    'https://www.google.com@evil.com/maps?q=15.1,106.1', 'https://maps.app.goo.gl.evil.com/Abc', 'https://evilgoogle.com/maps?q=15.1,106.1', 'https://goo.gl/abc123',
    'https://www.google.com:8443/maps?q=15.1,106.1', 'https://www.google.com/search?q=15.1,106.1', 'https://www.google.com/url?q=https://evil.com', 'javascript:alert(1)',
    'https://127.0.0.1/maps?q=15.1,106.1', 'https://sites.google.com/maps/x', '15.1836', '95, 106', '15.1836, 200'])
    assert.equal(readMapLink(t).kind, 'not-maps', t)
})

test('numbers', () => {
  assert.deepEqual(toPoint('15.18360001', '106.1286'), P)
  for (const [a, b] of [['', '1'], ['1e1', '1'], ['15,1', '106'], ['.', '1'], ['91', '0'], ['0', '181'], ['0x10', '1']]) assert.equal(toPoint(a, b), null, `${a} ${b}`)
})

// what each address answers: a string = redirect there, a number = that status, 'hang' = no answer
function web(pages) {
  const opened = []
  const open = async (url, { redirect, signal }) => {
    assert.equal(redirect, 'manual')
    opened.push(url)
    const a = pages[url]
    if (a === 'hang') return new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)))
    return typeof a === 'string' ? new Response(null, { status: 302, headers: { location: a } }) : new Response('x', { status: a ?? 404 })
  }
  return { opened, go: (url, ms = 1000) => followMapLink(url, open, AbortSignal.timeout(ms)) }
}

test('short link: opened, read, and the final page is not opened', async () => {
  const w = web({ [SHORT]: 'https://www.google.com/maps/place/X/@15.1,106.1,17z/data=!8m2!3d15.1836!4d106.1286' })
  assert.deepEqual(await w.go(SHORT), point())
  assert.deepEqual(w.opened, [SHORT])
})

test('short link that leaves Google Maps is stopped before the other site is opened', async () => {
  for (const to of ['https://evil.com/maps?q=15.1,106.1', 'http://169.254.169.254/latest', 'http://localhost:3000/', 'https://www.google.com@evil.com/maps', 'https://www.google.com.evil.com/maps', 'file:///etc/passwd']) {
    const w = web({ [SHORT]: to })
    assert.deepEqual(await w.go(SHORT), { kind: 'not-maps' }, to)
    assert.deepEqual(w.opened, [SHORT], to)
  }
  // the second hop is checked as strictly as the first
  const two = web({ [SHORT]: 'https://www.google.com/maps/place/X', 'https://www.google.com/maps/place/X': 'https://evil.com/' })
  assert.deepEqual(await two.go(SHORT), { kind: 'not-maps' })
  assert.equal(two.opened.length, 2)
})

test('cookie page: only the address inside is used, and it is checked too', async () => {
  const c = to => `https://consent.google.com/m?continue=${encodeURIComponent(to)}&gl=DE`
  const good = web({ [SHORT]: c('https://www.google.com/maps?q=15.1836,106.1286') })
  assert.deepEqual(await good.go(SHORT), point())
  const bad = web({ [SHORT]: c('https://evil.com/') })
  assert.deepEqual(await bad.go(SHORT), { kind: 'not-maps' })
  assert.deepEqual(bad.opened, [SHORT])
})

test('short link without coordinates, dead link, loop, slow or broken Google', async () => {
  const NAME = 'https://www.google.com/maps/place/Tad+Fane'
  assert.deepEqual(await web({ [SHORT]: NAME, [NAME]: 200 }).go(SHORT), { kind: 'no-point', url: NAME })
  assert.deepEqual(await web({ [SHORT]: 'https://www.google.com/sorry/index' }).go(SHORT), { kind: 'no-point', url: SHORT })
  assert.deepEqual(await web({}).go(SHORT), { kind: 'dead' })
  const loop = web({ [SHORT]: SHORT })
  assert.deepEqual(await loop.go(SHORT), { kind: 'dead' })
  assert.equal(loop.opened.length, 5)
  await assert.rejects(web({ [SHORT]: 'hang' }).go(SHORT, 50))
  await assert.rejects(web({ [SHORT]: 503 }).go(SHORT))
  const notMaps = web({})
  assert.deepEqual(await notMaps.go('https://evil.com/'), { kind: 'dead' })
  assert.equal(notMaps.opened.length, 0)
})

test('two links or points in one text: no guess', () => {
  const a = 'https://www.google.com/maps/place/A/@1,1,5z/data=!8m2!3d14.81!4d106.83', b = 'https://www.google.com/maps/place/B/@1,1,5z/data=!8m2!3d15.5!4d106.5', c = 'https://maps.app.goo.gl/abc'
  for (const t of [a + b, `${a} ${b}`, c + c, `${c}\n${a}`, a + '?entry=ttu 15.5, 106.5', 'maps.app.goo.gl/x maps.app.goo.gl/y', a + 'https://share.google/abc', a + 'https://maps.apple.com/?ll=15.5,106.5']) assert.equal(readMapLink(t).kind, 'many', t)
  for (const t of [a, `Cafe 3.5 stars\n${a}`, `${a}\nNice place`]) assert.equal(readMapLink(t).kind, 'point', t)
  assert.equal(readMapLink(`Cafe\n${c}`).kind, 'short')
})

test('inside Laos or not', () => {
  const map = JSON.parse(readFileSync('public/lao_admin1.geojson', 'utf8'))
  for (const [name, lat, lng, inLaos] of [['Tad Fane', 15.1836, 106.1286, true], ['Attapeu', 14.81, 106.83, true], ['Vientiane', 17.97, 102.61, true], ['Phongsaly', 21.68, 102.1, true],
    ['Ubon', 15.2448, 104.8473, false], ['Nong Khai', 17.86, 102.74, false], ['Hanoi', 21.03, 105.85, false]])
    assert.equal(insideProvinces(lat, lng, map), inLaos, name)
})

test('district list: every province and district has a Thai name, slugs are unique inside a province', () => {
  assert.equal(PROVINCES.length, 18)
  for (const p of PROVINCES) {
    const list = PROVINCE_DISTRICTS[p]
    assert.ok(PROVINCE_TH[p])
    assert.equal(new Set(list.map(d => d.slug)).size, list.length, p)
    for (const d of list) assert.ok(d.th, d.slug)
  }
  assert.equal(provinceOf('paksxong'), 'Champasack')
  assert.equal(provinceOf('nowhere'), '')
})
