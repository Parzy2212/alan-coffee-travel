// The printing bridge of the Android app around this page (not part of this repository). The app
// puts `window.PosPrinterApp` there; in a browser it is absent and the choice is not offered.
// Every call answers with JSON text, as an Android @JavascriptInterface does; a Promise works too.
import { PrintError } from '@/lib/print/print-error'
import type { SavedPrinter } from '@/lib/print/printers'

export type AppBridge = {
  list(): string | Promise<string>                                   // { ok, printers: [{ id, name }] }  paired printers
  connect(id: string): string | Promise<string>                      // { ok }
  send(id: string, base64: string, optionsJson: string): string | Promise<string>   // { ok }, options: { chunkBytes, delayMs }
  status(id: string): string | Promise<string>                       // { ok, connected }
}

type Answer = { ok?: boolean; error?: string; printers?: { id: string; name: string }[]; connected?: boolean }

export function appBridge(): AppBridge | null {
  if (typeof window === 'undefined') return null
  return (window as Window & { PosPrinterApp?: AppBridge }).PosPrinterApp ?? null
}

async function ask(call: (bridge: AppBridge) => string | Promise<string>): Promise<Answer> {
  const bridge = appBridge()
  if (!bridge) throw new PrintError('appNone')
  let answer: Answer
  try { answer = JSON.parse(await call(bridge)) as Answer } catch (e) {
    console.error('[POS] app printer bridge failed:', e)
    throw new PrintError('appFailed', { why: e instanceof Error ? e.message : String(e) })
  }
  if (!answer.ok) throw new PrintError('appFailed', { why: answer.error ?? '-' })
  return answer
}

export async function appPrinters(): Promise<{ id: string; name: string }[]> {
  return (await ask(b => b.list())).printers ?? []
}

export async function connectApp(printer: SavedPrinter): Promise<void> {
  await ask(b => b.connect(printer.id))
}

export async function appConnected(printer: SavedPrinter): Promise<boolean> {
  return !!(await ask(b => b.status(printer.id))).connected
}

export async function sendApp(printer: SavedPrinter, bytes: Uint8Array): Promise<void> {
  let binary = ''
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  await connectApp(printer)
  await ask(b => b.send(printer.id, btoa(binary), JSON.stringify({ chunkBytes: printer.chunkBytes, delayMs: printer.delayMs })))
}
