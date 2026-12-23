// A drawn picture as ESC/POS raster commands (GS v 0). Pure: no browser, no transport,
// so another printer language can replace it and an app can reuse it.

export type Picture = { data: Uint8ClampedArray; width: number; height: number }   // RGBA

const ESC = 0x1b, GS = 0x1d
// printers with small buffers choke on one tall picture, so it goes in strips
const STRIP_ROWS = 128
// anti-aliased text edges: darker than this prints
const DARK = 160

export function escPosRaster(picture: Picture, { cut }: { cut: boolean }): Uint8Array {
  const { data, width, height } = picture
  const rowBytes = Math.ceil(width / 8)
  const strips = Math.ceil(height / STRIP_ROWS)
  const out = new Uint8Array(2 + strips * 8 + rowBytes * height + (cut ? 4 : 0))
  let at = 0
  const put = (...bytes: number[]) => { out.set(bytes, at); at += bytes.length }
  put(ESC, 0x40)                                        // reset
  for (let top = 0; top < height; top += STRIP_ROWS) {
    const rows = Math.min(STRIP_ROWS, height - top)
    put(GS, 0x76, 0x30, 0, rowBytes & 0xff, rowBytes >> 8, rows & 0xff, rows >> 8)
    for (let y = top; y < top + rows; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        const alpha = data[i + 3] / 255
        const light = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * alpha + 255 * (1 - alpha)
        if (light < DARK) out[at + (x >> 3)] |= 0x80 >> (x & 7)
      }
      at += rowBytes
    }
  }
  if (cut) put(GS, 0x56, 0x42, 0)                       // feed to the cutter and cut
  return out
}
