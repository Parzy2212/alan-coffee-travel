// Run: node --test scripts/test-qr.mjs   (needs an ffmpeg built with libquirc: an independent QR reader)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { qrMatrix } from '../lib/qr.ts'

function read(matrix) {
  const scale = 6, margin = 4, size = (matrix.length + margin * 2) * scale
  const px = Buffer.alloc(size * size, 255)
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (!dark) return
    for (let dy = 0; dy < scale; dy++) px.fill(0, ((y + margin) * scale + dy) * size + (x + margin) * scale, ((y + margin) * scale + dy) * size + (x + margin + 1) * scale)
  }))
  const out = execFileSync('ffmpeg', ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${size}x${size}`, '-i', '-',
    '-vf', 'quirc,metadata=print:file=-', '-f', 'null', '-'], { input: px }).toString()
  return out.match(/lavfi\.quirc\.0\.payload=(.*)/)?.[1]?.trim()
}

test('a clock-in link reads back exactly', () => {
  for (let i = 0; i < 25; i++) {
    const url = `https://alancoffeetravel.com/staff/verify/${randomBytes(16).toString('hex')}`
    assert.equal(read(qrMatrix(url)), url)
  }
})

test('every length from 1 to 106 bytes (versions 1-6) reads back', () => {
  for (let n = 1; n <= 106; n++) {
    const text = randomBytes(80).toString('hex').slice(0, n)
    assert.equal(read(qrMatrix(text)), text, `length ${n}`)
  }
})

test('longer text is refused, not cut', () => {
  assert.throws(() => qrMatrix('a'.repeat(107)), /too long/)
})
