// QR code for a short link, drawn on this device: the clock-in code must not be sent to an outside QR service.
// Only what that needs of ISO/IEC 18004: byte mode, error correction M, versions 1-6 (up to 106 bytes).

// per version: error-correction bytes per block, number of blocks, all bytes
const VERSIONS = [[10, 1, 26], [16, 1, 44], [26, 1, 70], [18, 2, 100], [24, 2, 134], [16, 4, 172]]

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

function gfMul(a: number, b: number): number {
  let r = 0
  for (let i = 7; i >= 0; i--) {
    r = (r << 1) ^ ((r >> 7) * 0x11d)
    if ((b >> i) & 1) r ^= a
  }
  return r
}

function reedSolomon(data: number[], degree: number): number[] {
  const divisor: number[] = Array(degree).fill(0)
  divisor[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) divisor[j] = gfMul(divisor[j], root) ^ (divisor[j + 1] ?? 0)
    root = gfMul(root, 2)
  }
  const rest: number[] = Array(degree).fill(0)
  for (const b of data) {
    const factor = b ^ rest.shift()!
    rest.push(0)
    divisor.forEach((d, i) => { rest[i] ^= gfMul(d, factor) })
  }
  return rest
}

function codewords(bytes: Uint8Array, version: number): number[] {
  const [eccLen, blocks, total] = VERSIONS[version - 1]
  const capacity = total - eccLen * blocks
  const bits: number[] = []
  const push = (value: number, length: number) => { for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1) }
  push(4, 4)
  push(bytes.length, 8)
  bytes.forEach(b => push(b, 8))
  push(0, Math.min(4, capacity * 8 - bits.length))
  while (bits.length % 8) bits.push(0)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2))
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad)

  // versions 1-6 at level M split into equal blocks
  const size = capacity / blocks
  const parts = Array.from({ length: blocks }, (_, b) => data.slice(b * size, (b + 1) * size))
  const ecc = parts.map(p => reedSolomon(p, eccLen))
  const out: number[] = []
  for (let i = 0; i < size; i++) parts.forEach(p => out.push(p[i]))
  for (let i = 0; i < eccLen; i++) ecc.forEach(e => out.push(e[i]))
  return out
}

// lower = easier to scan (the four rules of the standard)
function penalty(m: boolean[][]): number {
  const n = m.length
  let score = 0, dark = 0
  for (const line of [...m, ...m.map((_, x) => m.map(row => row[x]))]) {
    const s = line.map(c => (c ? '1' : '0')).join('')
    for (const run of s.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2
    for (let i = 0; i + 11 <= n; i++) {
      const part = s.slice(i, i + 11)
      if (part === '10111010000' || part === '00001011101') score += 40
    }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y][x]) dark++
    if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) score += 3
  }
  return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10
}

const versionFor = (bytes: Uint8Array) => VERSIONS.findIndex(([ecc, blocks, total]) => bytes.length + 2 <= total - ecc * blocks) + 1

/** False when the text is too long to draw. Ask first for text that somebody typed: qrMatrix throws. */
export const qrFits = (text: string) => versionFor(new TextEncoder().encode(text)) > 0

/** Rows of modules, true = dark, without the white margin (leave 4 modules around it). */
export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text)
  const version = versionFor(bytes)
  if (version === 0) throw new Error(`qrMatrix: ${bytes.length} bytes is too long (max 106)`)
  const n = 17 + 4 * version
  const m: boolean[][] = Array.from({ length: n }, () => Array(n).fill(false))
  const fixed: boolean[][] = Array.from({ length: n }, () => Array(n).fill(false))
  const set = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= n || y >= n) return
    m[y][x] = dark
    fixed[y][x] = true
  }
  const square = (cx: number, cy: number, radius: number, light: number[]) => {
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      set(cx + dx, cy + dy, !light.includes(Math.max(Math.abs(dx), Math.abs(dy))))
    }
  }
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0) }
  for (const [x, y] of [[3, 3], [n - 4, 3], [3, n - 4]]) square(x, y, 4, [2, 4])
  if (version > 1) square(n - 7, n - 7, 2, [1])

  const drawFormat = (mask: number) => {
    // level M = 00, then the mask number, then 10 check bits
    let rest = mask
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >> 9) * 0x537)
    const format = ((mask << 10) | rest) ^ 0x5412
    for (let i = 0; i < 15; i++) {
      const dark = ((format >> i) & 1) === 1
      if (i < 8) set(n - 1 - i, 8, dark)
      else set(8, n - 15 + i, dark)
      if (i < 6) set(8, i, dark)
      else if (i < 8) set(8, i + 1, dark)
      else if (i === 8) set(7, 8, dark)
      else set(14 - i, 8, dark)
    }
    set(8, n - 8, true)
  }
  drawFormat(0)

  const data = codewords(bytes, version)
  let bit = 0
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let v = 0; v < n; v++) {
      const y = ((right + 1) & 2) === 0 ? n - 1 - v : v
      for (const x of [right, right - 1]) {
        if (fixed[y][x]) continue
        m[y][x] = bit < data.length * 8 && ((data[bit >> 3] >> (7 - (bit & 7))) & 1) === 1
        bit++
      }
    }
  }

  const flip = (mask: number) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[mask](x, y)) m[y][x] = !m[y][x]
  }
  const scores = MASKS.map((_, mask) => { drawFormat(mask); flip(mask); const s = penalty(m); flip(mask); return s })
  const best = scores.indexOf(Math.min(...scores))
  drawFormat(best)
  flip(best)
  return m
}
