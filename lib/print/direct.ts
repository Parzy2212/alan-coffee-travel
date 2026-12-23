// One slip to the saved printer of this device: draw it, encode it, send it.
import { drawSlip, type CanvasBlock, type SlipLang } from '@/lib/print/canvas'
import { escPosRaster } from '@/lib/print/raster'
import { sendBluetooth } from '@/lib/print/bluetooth'
import { sendApp } from '@/lib/print/app-bridge'
import { PrintError } from '@/lib/print/print-error'
import { receiptPrinter, type SavedPrinter, type Transport } from '@/lib/print/printers'

let printing = false

export async function printToPrinter(printer: SavedPrinter, blocks: CanvasBlock[], lang: SlipLang): Promise<void> {
  if (printing) throw new PrintError('printBusy')
  printing = true
  try {
    const bytes = escPosRaster(await drawSlip(blocks, printer, lang), { cut: printer.cut })
    await (printer.transport === 'app' ? sendApp : sendBluetooth)(printer, bytes)
  } finally {
    printing = false
  }
}

export async function printDirect(transport: Transport, blocks: CanvasBlock[], lang: SlipLang): Promise<void> {
  const printer = receiptPrinter(transport)
  if (!printer) throw new PrintError('noPrinter')
  await printToPrinter(printer, blocks, lang)
}

/** Edge marks to judge the width, and Thai and Lao lines long enough to wrap. */
export function testSlip(printer: SavedPrinter, shopName: string): CanvasBlock[] {
  return [
    { t: 'ruler' },
    ...(shopName ? [{ t: 'c' as const, text: shopName, cls: 'b big' }] : []),
    { t: 'c', text: printer.name },
    { t: 'hr' },
    { t: 'text', text: 'ทดสอบพิมพ์ภาษาไทย ที่นี่ น้ำแข็ง ผู้จัดการ ขอบคุณที่มาอุดหนุน แล้วพบกันใหม่' },
    { t: 'text', text: 'ທົດສອບພິມພາສາລາວ ນ້ຳກ້ອນ ຜູ້ຈັດການ ຂອບໃຈທີ່ມາອຸດໜູນ ແລ້ວພົບກັນໃໝ່' },
    { t: 'row', l: 'ลาเต้เย็น / ລາເຕ້ເຢັນ x2', r: '70,000 ₭', cls: '' },
    { t: 'row', l: 'ABCDEFGHIJ 0123456789', r: '1,234,000 ₭', cls: 'b' },
    { t: 'gap', mm: 12 },
  ]
}
