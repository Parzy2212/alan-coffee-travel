'use client'

import { useState } from 'react'
import { getPrinters, newPrinter, receiptPrinter, removePrinter, savePrinter, setDefaultPrinter, setPrintMethod, isDirect, type PrintMethod, type SavedPrinter } from '@/lib/print/printers'
import { bluetoothConnected, connectBluetooth, hasWebBluetooth, pickBluetoothPrinter } from '@/lib/print/bluetooth'
import { appBridge, appConnected, appPrinters, connectApp } from '@/lib/print/app-bridge'
import { PrintError } from '@/lib/print/print-error'
import type { Msg } from '@/lib/pos-i18n'

const isAppleTouch = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

export function usePrinterChoice(method: PrintMethod, onMethod: (m: PrintMethod) => void) {
  // what this device can do; the window only opens in the browser
  const [can] = useState(() => ({ bluetooth: hasWebBluetooth(), app: !!appBridge(), apple: isAppleTouch() }))
  const [printers, setPrinters] = useState(getPrinters)
  const [paired, setPaired] = useState<{ id: string; name: string }[] | null>(null)
  const [error, setError] = useState<Msg | null>(null)
  const [connected, setConnected] = useState(() => new Set(getPrinters().filter(p => p.transport === 'bluetooth' && bluetoothConnected(p)).map(p => p.id)))
  const [busy, setBusy] = useState(false)

  const list = isDirect(method) ? printers.filter(p => p.transport === method) : []
  const chosen = isDirect(method) ? receiptPrinter(method, printers) : null

  const reload = () => setPrinters(getPrinters())

  async function run(work: () => Promise<void>) {
    setBusy(true); setError(null)
    try { await work() } catch (e) {
      console.error('[POS] printer setup:', e)
      setError(e instanceof PrintError ? e.word : { raw: e instanceof Error ? e.message : String(e) })
    }
    setBusy(false)
  }

  function choose(m: PrintMethod) {
    setPrintMethod(m); onMethod(m); setError(null); setPaired(null)
  }

  function add(found: { id: string; name: string }) {
    if (!isDirect(method)) return
    // a printer added again keeps what was tuned for it
    if (!printers.some(p => p.id === found.id && p.transport === method)) savePrinter(newPrinter(found.id, found.name, method))
    setDefaultPrinter(found.id)
    setPaired(null)
    reload()
  }

  const find = () => run(async () => {
    if (method === 'app') setPaired(await appPrinters())
    else add(await pickBluetoothPrinter())
  })

  const connect = (p: SavedPrinter) => run(async () => {
    if (p.transport === 'app') await connectApp(p); else await connectBluetooth(p)
    const ok = p.transport === 'app' ? await appConnected(p) : bluetoothConnected(p)
    setConnected(c => { const next = new Set(c); if (ok) next.add(p.id); else next.delete(p.id); return next })
  })

  function change(p: SavedPrinter, patch: Partial<SavedPrinter>) { savePrinter({ ...p, ...patch }); reload() }
  function use(p: SavedPrinter) { setDefaultPrinter(p.id); reload() }
  function remove(p: SavedPrinter) { removePrinter(p); reload() }

  return { can, list, chosen, paired, error, connected, busy, choose, find, add, connect, change, use, remove }
}
