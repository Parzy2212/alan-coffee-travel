// Measured in the page: text against the nearest solid background, and the size of everything that can be tapped
export function audit() {
  const rgb = c => { const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return m.length < 4 ? [...m, 1] : m }
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b) }
  const out = { contrast: [], small: [], thai: [], spill: [], wide: document.documentElement.scrollWidth > innerWidth + 1 }
  const top = el => { const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; const hit = document.elementFromPoint(x, y); return hit && (el.contains(hit) || hit.contains(el)) }
  // in the classic look only the windows shared with the new look are measured
  const root = document.querySelector('[class*="look_root"]') ?? document.querySelector('[class*="look_tokens"]')
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const placeholders = [...root.querySelectorAll('input[placeholder]')].map(el => [el, el.placeholder, getComputedStyle(el, '::placeholder').color])
  const texts = []
  while (walk.nextNode()) if (walk.currentNode.data.trim()) texts.push([walk.currentNode.parentElement, walk.currentNode.data.trim(), null])
  for (const [el, text, ph] of [...texts, ...placeholders]) {
    // the black strips (test mode, stuck bills, clock) are the unchanged classic components
    if (el.closest('style, [class*="look_night"]') || !el.checkVisibility() || !top(el)) continue
    if (/[ก-ฺเ-๛]/.test(text) && text !== 'ไทย') // the baht sign and the name of the language itself are fine
      out.thai.push(text)
    if (el.closest('button:disabled') && getComputedStyle(el.closest('button')).opacity !== '1') continue
    let b = el, bg = [255, 255, 255, 1]
    while (b) { const c = rgb(getComputedStyle(b).backgroundColor); if (c[3] === 1) { bg = c; break } b = b.parentElement }
    const [l1, l2] = [lum(rgb(ph ?? getComputedStyle(el).color)), lum(bg)].sort((a, z) => z - a), ratio = (l1 + .05) / (l2 + .05)
    if (ratio < 4.5) out.contrast.push(`${text.slice(0, 30)} ${ratio.toFixed(2)}`)
  }
  for (const el of root.querySelectorAll('button, a, input, select, textarea')) {
    if (el.closest('[class*="look_night"]') || !el.checkVisibility() || !top(el)) continue
    const r = el.getBoundingClientRect()
    // words that run out over the edge of their button, on top of the next one
    if (el.tagName === 'BUTTON' && el.textContent.trim()) {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const words = document.createRange(); words.selectNodeContents(n); const box = n.parentElement
        // words cut with "..." on purpose end where their box ends
        const w = (getComputedStyle(box).textOverflow === 'ellipsis' ? box : words).getBoundingClientRect()
        if (!w.width) continue
        if (w.left < r.left - 1 || w.right > r.right + 1 || w.top < r.top - 1 || w.bottom > r.bottom + 1) out.spill.push(`${n.data.slice(0, 30)} ${Math.round(w.width)}x${Math.round(w.height)} in ${Math.round(r.width)}x${Math.round(r.height)}`)
      }
    }
    if (r.width < 43.5 || r.height < 43.5) out.small.push(`${el.ariaLabel ?? el.textContent.slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`)
  }
  return out
}
