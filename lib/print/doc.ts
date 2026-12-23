// What is on a printed slip, before deciding how it gets to paper: as HTML for the printer driver
// (renderHtml) or drawn as a picture for a Bluetooth printer (canvas.ts).

export type Block =
  | { t: 'c'; text: string; cls?: string }                // centred
  | { t: 'row'; l: string; r: string; cls?: string }      // label left, value right
  | { t: 'text'; text: string; cls?: string }             // plain line, left
  | { t: 'sign'; label: string }                          // space and a line to sign on
  | { t: 'hr'; strong?: boolean }
  | { t: 'gap'; mm: number }

export const esc = (s: string) => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

function blockHtml(b: Block): string {
  switch (b.t) {
    case 'c':    return `<div class="c ${b.cls ?? ''}">${esc(b.text)}</div>`
    case 'row':  return `<div class="r ${b.cls ?? ''}"><span>${esc(b.l)}</span><span>${esc(b.r)}</span></div>`
    case 'text': return b.cls ? `<div class="${b.cls}">${esc(b.text)}</div>` : `<div>${esc(b.text)}</div>`
    case 'sign': return `<div style="margin-top:10mm;border-top:1px solid #000;padding-top:1mm" class="c s">${esc(b.label)}</div>`
    case 'hr':   return b.strong ? '<hr class="d">' : '<hr>'
    case 'gap':  return `<div style="height:${b.mm}mm"></div>`
  }
}

export function renderHtml(blocks: Block[], paperMm: 58 | 80, lang: 'en' | 'th' | 'lo'): string {
  return `<div class="rcpt w${paperMm}" lang="${lang}">${blocks.map(blockHtml).join('')}</div>`
}
