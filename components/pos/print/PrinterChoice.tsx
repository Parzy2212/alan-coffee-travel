'use client'

import { say, t, type PosWord } from '@/lib/pos-i18n'
import type { Lang } from '@/contexts/LanguageContext'
import { MAX_DOTS, MIN_DOTS, PAPER_PRESETS, isDirect, type PrintMethod, type SavedPrinter } from '@/lib/print/printers'
import { usePrinterChoice } from '@/components/pos/print/usePrinterChoice'
import css from '@/components/pos/print/printer.module.css'

const METHOD_WORD: Record<PrintMethod, PosWord> = { windows: 'mWindows', system: 'mSystem', bluetooth: 'mBluetooth', app: 'mApp' }
const STEPS: Record<PrintMethod, PosWord[]> = {
  windows: ['windowsHint'], system: ['systemHint1', 'systemHint2', 'systemHint3'],
  bluetooth: ['bt1', 'bt2', 'bt3', 'bt4'], app: ['app1', 'app2'],
}

// keeps a typed number inside what a printer can take
const within = (value: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(value)) || min))

export function PrinterChoice({ lang, dark, method, onMethod }: { lang: Lang; dark?: boolean; method: PrintMethod; onMethod: (m: PrintMethod) => void }) {
  const c = usePrinterChoice(method, onMethod)
  const w = (key: PosWord, vars?: Record<string, string | number>) => t(key, lang, vars)
  const offered = (['windows', 'system', 'bluetooth', 'app'] as const)
    .filter(m => c.can.app ? m === 'app' : m === method || (m === 'bluetooth' ? c.can.bluetooth : m !== 'app'))

  return (
    <div className={`${css.box} ${dark ? css.dark : ''}`}>
      <div className={css.label}>{w('printHow')}</div>
      <div className={css.options} role="group" aria-label={w('printHow')}>
        {offered.map(m => <button key={m} type="button" data-method={m} className={m === method ? css.on : css.btn} aria-pressed={m === method} onClick={() => c.choose(m)}>{w(METHOD_WORD[m])}</button>)}
      </div>
      {!c.can.bluetooth && !c.can.app && <div className={css.hint}>{w(c.can.apple ? 'btIos' : 'btUnsupported')}</div>}
      <ol className={css.steps}>{STEPS[method].map(k => <li key={k}>{w(k)}</li>)}</ol>
      {isDirect(method) && (<>
        <div className={css.hint}>{w('rasterOnly')}</div>
        <div className={css.label}>{w('savedPrinters')}</div>
        {!c.list.length && <div className={css.hint}>{w('noSaved')}</div>}
        {c.list.map(p => (
          <Printer key={p.id} p={p} lang={lang} chosen={p.id === c.chosen?.id} connected={c.connected.has(p.id)} busy={c.busy}
            onConnect={() => void c.connect(p)} onUse={() => c.use(p)} onRemove={() => c.remove(p)} onChange={patch => c.change(p, patch)} />
        ))}
        <button type="button" className={css.main} disabled={c.busy} onClick={() => void c.find()}>{w(method === 'app' ? 'showPaired' : 'findPrinter')}</button>
        {c.paired?.length === 0 && <div className={css.hint}>{w('noPaired')}</div>}
        {c.paired?.map(d => <button key={d.id} type="button" className={css.btn} onClick={() => c.add(d)}>{w('addNamed', { name: d.name })}</button>)}
        <div className={css.hint}>{w('savedAtOnce')}</div>
      </>)}
      {c.error && <div role="alert" className={css.alert}>{say(c.error, lang)}</div>}
    </div>
  )
}

// Clamped on leaving the field or Enter, so that "150" can be typed digit by digit.
// A form, not a key handler: the new look's window lets no keydown through.
function NumberField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  const commit = (input: HTMLInputElement) => { const next = within(input.value, min, max); input.value = String(next); if (next !== value) onChange(next) }
  return (
    <form className={css.field} onSubmit={e => { e.preventDefault(); const input = e.currentTarget.querySelector('input'); if (input) commit(input) }}>
      <label className={css.field}>{label}
        <input key={value} type="number" inputMode="numeric" defaultValue={value} onBlur={e => commit(e.currentTarget)} />
      </label>
    </form>
  )
}

function Printer({ p, lang, chosen, connected, busy, onConnect, onUse, onRemove, onChange }: {
  p: SavedPrinter; lang: Lang; chosen: boolean; connected: boolean; busy: boolean
  onConnect: () => void; onUse: () => void; onRemove: () => void; onChange: (patch: Partial<SavedPrinter>) => void
}) {
  const w = (key: PosWord) => t(key, lang)
  const setDots = (dots: number) => onChange({ dots: Math.min(MAX_DOTS, Math.max(MIN_DOTS, dots)) })
  const number = (label: PosWord, key: 'marginDots' | 'chunkBytes' | 'delayMs', min: number, max: number) => (
    <NumberField label={w(label)} value={p[key]} min={min} max={max} onChange={v => onChange({ [key]: v })} />
  )
  return (
    <div className={css.card} data-printer={p.id}>
      <label className={css.field}>{w('printerNameL')}
        <input value={p.name} onChange={e => onChange({ name: e.target.value })} />
      </label>
      <div className={css.options}>
        <button type="button" className={chosen ? css.on : css.btn} aria-pressed={chosen} onClick={onUse}>{w(chosen ? 'isDefault' : 'forReceipts')}</button>
        <button type="button" className={css.btn} disabled={busy} onClick={onConnect}>{w('connectNow')}</button>
        <button type="button" className={css.btn} onClick={onRemove}>{w('remove')}</button>
      </div>
      {connected && <div role="status" className={css.ok}>{w('connectedOk')}</div>}
      <div className={css.label}>{w('paperSize')}</div>
      <div className={css.options}>
        {PAPER_PRESETS.map(x => {
          const dots = x.printableMm * p.dotsPerMm
          return <button key={x.paper} type="button" className={dots === p.dots ? css.on : css.btn} aria-pressed={dots === p.dots} onClick={() => setDots(dots)}>{x.paper} mm</button>
        })}
      </div>
      <div className={css.width}>
        <button type="button" className={css.btn} aria-label={w('narrower')} onClick={() => setDots(p.dots - 8)}>−</button>
        <NumberField label={w('widthDots')} value={p.dots} min={MIN_DOTS} max={MAX_DOTS} onChange={setDots} />
        <button type="button" className={css.btn} aria-label={w('wider')} onClick={() => setDots(p.dots + 8)}>+</button>
      </div>
      <div className={css.hint}>{w('widthHelp')}</div>
      <div className={css.label}>{w('resolution')}</div>
      <div className={css.options}>
        {([8, 12] as const).map(d => (
          // the same paper in a finer head is more dots
          <button key={d} type="button" className={d === p.dotsPerMm ? css.on : css.btn} aria-pressed={d === p.dotsPerMm}
            onClick={() => onChange({ dotsPerMm: d, dots: Math.round(p.dots / p.dotsPerMm * d / 8) * 8 })}>{d === 8 ? '203 dpi' : '300 dpi'}</button>
        ))}
        <button type="button" className={p.cut ? css.on : css.btn} aria-pressed={p.cut} onClick={() => onChange({ cut: !p.cut })}>{w('cutPaper')}</button>
      </div>
      <details>
        <summary>{w('moreSettings')}</summary>
        <div className={css.options}>
          {number('marginDots', 'marginDots', 0, 64)}
          {number('chunkSize', 'chunkBytes', 20, 512)}
          {number('chunkDelay', 'delayMs', 0, 500)}
        </div>
        <div className={css.hint}>{w('chunkHelp')}</div>
      </details>
    </div>
  )
}
