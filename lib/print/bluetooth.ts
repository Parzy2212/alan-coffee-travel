// Web Bluetooth (Android and desktop Chrome, BLE printers only). Classic Bluetooth printers
// are not reachable from a web page; they need the app or the device's print service.
import { PrintError } from '@/lib/print/print-error'
import type { SavedPrinter } from '@/lib/print/printers'

// the parts of the Web Bluetooth API used here (TypeScript ships no types for it)
type Characteristic = {
  properties: { write: boolean; writeWithoutResponse: boolean }
  writeValueWithResponse(value: BufferSource): Promise<void>
  writeValueWithoutResponse(value: BufferSource): Promise<void>
}
type Service = { uuid: string; getCharacteristics(): Promise<Characteristic[]> }
type Server = { connected: boolean; getPrimaryServices(): Promise<Service[]> }
type Device = { id: string; name?: string; gatt?: { connected: boolean; connect(): Promise<Server>; disconnect(): void } }
type Bluetooth = {
  requestDevice(options: { acceptAllDevices?: boolean; filters?: { name: string }[]; optionalServices: string[] }): Promise<Device>
  getDevices?: () => Promise<Device[]>
}

// services that receipt printers commonly offer for writing; a page may only open services it lists here
// in the order they are tried: fee7 is mostly used for other things, so it comes last
const SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000fee7-0000-1000-8000-00805f9b34fb',
]

const api = () => typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth
export const hasWebBluetooth = () => !!api()

// devices picked since the page opened; Chrome forgets them on reload unless getDevices() exists
const picked = new Map<string, Device>()
const channels = new Map<string, Characteristic>()

function limit<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new PrintError('btTimeout')), ms)
    work.then(v => { clearTimeout(timer); done(v) }, e => { clearTimeout(timer); fail(e) })
  })
}

async function choose(name?: string): Promise<Device> {
  const bluetooth = api()
  if (!bluetooth) throw new PrintError('btNone')
  try {
    const device = await bluetooth.requestDevice(name ? { filters: [{ name }], optionalServices: SERVICES } : { acceptAllDevices: true, optionalServices: SERVICES })
    picked.set(device.id, device)
    return device
  } catch (e) {
    const kind = e instanceof Error ? e.name : ''
    if (kind === 'NotFoundError') throw new PrintError('btNotChosen')
    console.error('[POS] Bluetooth chooser failed:', e)
    throw new PrintError('btBlocked')
  }
}

/** Opens the browser's list of nearby BLE devices. Needs a tap. */
export async function pickBluetoothPrinter(): Promise<{ id: string; name: string }> {
  const device = await choose()
  return { id: device.id, name: device.name || device.id }
}

async function findDevice(printer: SavedPrinter): Promise<Device> {
  const known = picked.get(printer.id) ?? (await api()?.getDevices?.())?.find(d => d.id === printer.id)
  if (known) return known
  // the chooser only opens from a tap; after a reload the reprint button provides one
  if (!navigator.userActivation?.isActive) throw new PrintError('btTapAgain')
  const advertised = printer.advertised ?? printer.name
  const device = await choose(advertised === printer.id ? undefined : advertised)
  // filed under the saved id: the browser may give the same printer a new one
  picked.set(printer.id, device)
  return device
}

export async function connectBluetooth(printer: SavedPrinter): Promise<Characteristic> {
  const device = await findDevice(printer)
  const gatt = device.gatt
  if (!gatt) throw new PrintError('btNoService')
  const open = channels.get(printer.id)
  if (open && gatt.connected) return open
  channels.delete(printer.id)
  try {
    const server = await limit(gatt.connect(), 10000)
    const services = await limit(server.getPrimaryServices(), 10000)
    for (const service of services.sort((a, b) => SERVICES.indexOf(a.uuid) - SERVICES.indexOf(b.uuid))) {
      const target = (await limit(service.getCharacteristics(), 10000)).find(c => c.properties.write || c.properties.writeWithoutResponse)
      if (target) { channels.set(printer.id, target); return target }
    }
  } catch (e) {
    gatt.disconnect()                                   // a pending attempt would hold the printer
    if (e instanceof PrintError) throw e
    console.error('[POS] Bluetooth connect failed:', e)
    throw new PrintError('btConnect', { name: printer.name })
  }
  gatt.disconnect()
  throw new PrintError('btNoService')
}

export function bluetoothConnected(printer: SavedPrinter): boolean {
  return !!picked.get(printer.id)?.gatt?.connected && channels.has(printer.id)
}

/** Sends the job once, in small pieces, each written before the next. A job that breaks off is not
 *  sent again on its own: part of it is already on paper. */
export async function sendBluetooth(printer: SavedPrinter, bytes: Uint8Array): Promise<void> {
  const target = await connectBluetooth(printer)
  try {
    for (let at = 0; at < bytes.length; at += printer.chunkBytes) {
      const chunk = bytes.slice(at, at + printer.chunkBytes)
      await limit(target.properties.write ? target.writeValueWithResponse(chunk) : target.writeValueWithoutResponse(chunk), 10000)
      // the printer's own flow control setting: small buffers lose data when fed without a pause
      if (printer.delayMs) await new Promise(done => setTimeout(done, printer.delayMs))
    }
  } catch (e) {
    channels.delete(printer.id)
    picked.get(printer.id)?.gatt?.disconnect()
    console.error('[POS] Bluetooth send failed:', e)
    throw new PrintError('btBroke', { name: printer.name })
  }
}
