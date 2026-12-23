// Draws a slip as a picture as wide as the printer's dots. Bluetooth printers have no Thai or Lao
// fonts, so the text is drawn here with the fonts of the app and sent as an image.
import type { Block } from '@/lib/print/doc'
import type { Picture } from '@/lib/print/raster'

export type CanvasBlock = Block | { t: 'ruler' }        // the width check of a test print
export type PaperSpec = { dots: number; dotsPerMm: number; marginDots: number }
export type SlipLang = 'en' | 'th' | 'lo'

const SAMPLE = 'A กข ກຂ ₭'

function fontFamily(): string {
  const style = getComputedStyle(document.body)
  const names = ['--font-body', '--font-lao', '--font-thai'].map(v => style.getPropertyValue(v).trim()).filter(Boolean)
  return [...names, 'sans-serif'].join(', ')
}

async function loadFonts(family: string, text: string): Promise<void> {
  const loads = ['400', '700'].map(weight => document.fonts.load(`${weight} 24px ${family}`, text))
  // a font that cannot load is replaced by a system font, so the outcome needs no handling;
  // the time limit keeps a slow network from holding up the receipt
  await Promise.race([Promise.allSettled(loads), new Promise(done => setTimeout(done, 3000))])
}

// words, using the Thai and Lao dictionaries of the browser since those scripts have no spaces
function pieces(text: string, lang: SlipLang, granularity: 'word' | 'grapheme'): string[] {
  return Array.from(new Intl.Segmenter(lang, { granularity }).segment(text), s => s.segment)
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, lang: SlipLang): string[] {
  const lines: string[] = []
  let line = ''
  const add = (piece: string) => {
    if (line && ctx.measureText(line + piece).width > width) { lines.push(line.trimEnd()); line = piece.trimStart() }
    else line += piece
  }
  for (const word of pieces(text, lang, 'word')) {
    // a word wider than the paper breaks between letters, keeping vowels and tone marks with them
    if (ctx.measureText(word).width > width) pieces(word, lang, 'grapheme').forEach(add)
    else add(word)
  }
  if (line.trim()) lines.push(line.trimEnd())
  return lines.length ? lines : ['']
}

const SCALE: Record<string, number> = { big: 1.3, q: 2.6, s: 0.9, sub: 0.9 }

// one pass that either measures (ctx height unused) or paints; returns the height used
function paint(ctx: CanvasRenderingContext2D, blocks: CanvasBlock[], paper: PaperSpec, lang: SlipLang, family: string): number {
  const mm = (n: number) => Math.round(n * paper.dotsPerMm)
  const widthMm = paper.dots / paper.dotsPerMm
  // the same text sizes in millimetres as the HTML receipt (globals.css .rcpt)
  const basePx = (widthMm < 60 ? 11 : 12) + (lang === 'lo' ? 1 : 0)
  const base = basePx * (25.4 / 96) * paper.dotsPerMm
  const left = paper.marginDots, width = paper.dots - paper.marginDots * 2
  let y = mm(1)

  const setFont = (cls = '') => {
    const names = cls.split(' ')
    const size = Math.round(names.reduce((s, n) => s * (SCALE[n] ?? 1), base))
    ctx.font = `${names.includes('b') ? '700' : '400'} ${size}px ${family}`
    return Math.round(size * (names.includes('q') ? 1.1 : 1.4))
  }
  // glyphs sit around the middle of their line, so tall Thai and Lao marks have room above and below
  const line = (text: string, x: number, height: number) => ctx.fillText(text, x, y + height / 2)
  const block = (text: string, cls: string | undefined, align: 'left' | 'center', indent = 0) => {
    const height = setFont(cls)
    ctx.textAlign = align
    for (const part of wrap(ctx, text, width - indent, lang)) {
      line(part, align === 'center' ? left + width / 2 : left + indent, height)
      y += height
    }
  }
  const rule = (thick: number, dashed: boolean) => {
    y += mm(1.5)
    for (let x = left; x < left + width; x += dashed ? mm(2) : width) ctx.fillRect(x, y, Math.min(dashed ? mm(1.2) : width, left + width - x), thick)
    y += thick + mm(1.5)
  }

  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#000'
  for (const b of blocks) {
    switch (b.t) {
      case 'c':    block(b.text, b.cls, 'center'); break
      case 'text': block(b.text, b.cls, 'left', b.cls === 'sub' ? mm(3) : 0); break
      case 'row': {
        const height = setFont(b.cls)
        const gap = mm(2), right = ctx.measureText(b.r).width
        // a value too wide to share the line gets its own, so the label stays readable
        const shared = right <= width * 0.6
        const labels = wrap(ctx, b.l, shared ? width - right - gap : width, lang)
        ctx.textAlign = 'left'
        labels.forEach((part, i) => { if (i) y += height; line(part, left, height) })
        if (!shared) y += height
        ctx.textAlign = 'right'
        line(b.r, left + width, height)
        y += height
        break
      }
      case 'sign':
        y += mm(10)
        ctx.fillRect(left, y, width, Math.max(1, mm(0.25)))
        y += mm(1)
        block(b.label, 's', 'center')
        break
      case 'hr':  rule(b.strong ? Math.max(2, mm(0.5)) : Math.max(1, mm(0.25)), !b.strong); break
      case 'gap': y += mm(b.mm); break
      case 'ruler': {
        // drawn to the very edges of the dot width, outside the margin: a missing edge mark means too wide
        const bar = mm(1), tall = mm(8)
        ctx.fillRect(0, y, bar, tall)
        ctx.fillRect(paper.dots - bar, y, bar, tall)
        ctx.fillRect(0, y + tall / 2, paper.dots, Math.max(1, mm(0.25)))
        for (let x = mm(5), n = 1; x < paper.dots - bar; x += mm(5), n++) ctx.fillRect(x, y + (n % 2 ? mm(2.5) : mm(1)), Math.max(1, mm(0.25)), n % 2 ? mm(3) : mm(6))
        y += tall + mm(1)
        block(`|<  ${paper.dots} dots = ${Math.round(widthMm)} mm  >|`, 'b', 'center')
        break
      }
    }
  }
  return Math.ceil(y)
}

export async function drawSlip(blocks: CanvasBlock[], paper: PaperSpec, lang: SlipLang): Promise<Picture> {
  const family = fontFamily()
  await loadFonts(family, SAMPLE + JSON.stringify(blocks))
  const canvas = document.createElement('canvas')
  canvas.width = paper.dots
  canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('canvas is not available')
  const height = paint(ctx, blocks, paper, lang, family)
  canvas.height = height                                // resizing clears the canvas and its settings
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, paper.dots, height)
  paint(ctx, blocks, paper, lang, family)
  return ctx.getImageData(0, 0, paper.dots, height)
}
