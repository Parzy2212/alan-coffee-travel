// The print method of this device and the direct (Bluetooth) printers it has saved.
// Nothing here depends on a printer model: everything is a setting of the saved printer.

import { appBridge } from '@/lib/print/app-bridge'

export type PrintMethod = 'windows' | 'system' | 'bluetooth' | 'app'
export type Transport = 'bluetooth' | 'app'
// only receipts print today; the other roles are room for a kitchen or label printer
export type PrinterRole = 'receipt' | 'kitchen' | 'label'

export type SavedPrinter = {
  id: string                  // Web Bluetooth device id, or the id the app gives
  name: string
  advertised?: string         // the name the device announces over Bluetooth; `name` can be edited
  transport: Transport
  role: PrinterRole
  dots: number                // printable width
  dotsPerMm: 8 | 12           // 203 or 300 dpi
  marginDots: number
  cut: boolean
  chunkBytes: number
  delayMs: number
}

export const PAPER_PRESETS = [{ paper: 58, printableMm: 48 }, { paper: 80, printableMm: 72 }, { paper: 110, printableMm: 104 }] as const
export const MIN_DOTS = 160
export const MAX_DOTS = 1680

export function newPrinter(id: string, name: string, transport: Transport): SavedPrinter {
  // the narrowest preset: too narrow still reads, too wide cuts text off
  return { id, name, advertised: name, transport, role: 'receipt', dots: PAPER_PRESETS[0].printableMm * 8, dotsPerMm: 8, marginDots: 4, cut: false, chunkBytes: 100, delayMs: 20 }
}

const METHOD_KEY = 'pos_print_method'
const LIST_KEY = 'pos_printers'
const DEFAULT_KEY = 'pos_receipt_printer'

function read(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }   // storage blocked: behave as a new device
}

export function getPrintMethod(): PrintMethod {
  if (appBridge()) return 'app'   // inside the app window.print does nothing and says nothing
  const v = read(METHOD_KEY)
  return v === 'system' || v === 'bluetooth' || v === 'app' ? v : 'windows'
}

export const isDirect = (method: PrintMethod): method is Transport => method === 'bluetooth' || method === 'app'

export function setPrintMethod(method: PrintMethod): void {
  localStorage.setItem(METHOD_KEY, method)
}

export function getPrinters(): SavedPrinter[] {
  const raw = read(LIST_KEY)
  if (!raw) return []
  try {
    const list: unknown = JSON.parse(raw)
    return Array.isArray(list) ? list.filter((p): p is SavedPrinter => !!p && typeof p.id === 'string' && typeof p.dots === 'number') : []
  } catch (e) {
    console.warn('[POS] saved printers could not be read:', e)
    return []
  }
}

/** The default receipt printer for this transport, or its first one. */
export function receiptPrinter(transport: Transport, list = getPrinters(), chosen = read(DEFAULT_KEY)): SavedPrinter | null {
  const own = list.filter(p => p.transport === transport && p.role === 'receipt')
  return own.find(p => p.id === chosen) ?? own[0] ?? null
}

export function savePrinter(printer: SavedPrinter): void {
  const list = getPrinters()
  const at = list.findIndex(p => p.id === printer.id && p.transport === printer.transport)
  if (at < 0) list.push(printer); else list[at] = printer
  localStorage.setItem(LIST_KEY, JSON.stringify(list))
}

export function removePrinter(printer: SavedPrinter): void {
  localStorage.setItem(LIST_KEY, JSON.stringify(getPrinters().filter(p => p.id !== printer.id || p.transport !== printer.transport)))
}

export function setDefaultPrinter(id: string): void {
  localStorage.setItem(DEFAULT_KEY, id)
}
