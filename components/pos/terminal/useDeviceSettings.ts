'use client'

// The settings of this device, shared by both looks. Shop name, address, phone, receipt footer,
// VAT and payment details come from shop settings (site_settings), one source for every device.
import { useState } from 'react'
import { isAutoPrintOn, getPrinterName, getPrinterIp, testPrint, AUTO_PRINT_KEY, setPrinterName, setPrinterIp, getReceiptDesign } from '@/lib/thermal-printer'
import { type ReceiptLang, buildReceiptHtml } from '@/lib/receipt-print'
import { getPrintMethod, isDirect } from '@/lib/print/printers'
import { PrintError } from '@/lib/print/print-error'
import { msg, type Msg } from '@/lib/pos-i18n'
import { usePosLook, savePosLook } from '@/components/pos/look/use-pos-look'

export type SettingsProps = {
  onClose: () => void
  shop: { shopName: string; footerText: string; phone: string; address: string }
}

const RETIRED_DEVICE_KEYS = [
  'receipt_shop_name', 'receipt_footer_text', 'receipt_phone', 'receipt_address',
  'receipt_show_qr', 'receipt_show_vat', 'pos_currency',
  'pos_https_banner_dismissed', 'pos_always_use_http', 'pos_usb_printer', 'receipt_staff_name',
]

type LastPrint = { time: string; result: 'success' | 'error'; error?: string }

function readLastPrint(): LastPrint | null {
  try {
    const raw = localStorage.getItem('pos_last_print_info')
    return raw ? JSON.parse(raw) as LastPrint : null
  } catch (e) {
    console.warn('[POS] last print note unreadable:', e)
    return null
  }
}

export function useDeviceSettings({ onClose, shop }: SettingsProps) {
  const { shopName, footerText, phone, address } = shop
  const [paperWidth, setPaperWidth] = useState<'58' | '80'>(() => {
    try { return (localStorage.getItem('pos_paper_width') ?? '80') === '80' ? '80' : '58' } catch { return '80' }
  })
  const [autoPrint, setAutoPrint] = useState(isAutoPrintOn)
  const savedLook = usePosLook()
  const [look, setLook] = useState(savedLook)
  const [method, setMethod] = useState(getPrintMethod)
  // The retired print-server / network-printer method; saving switches this device to the printer driver
  const [legacyPrinter] = useState(() => !!(getPrinterName() || getPrinterIp()))
  const [busy, setBusy] = useState(false)
  const [testMsg, setTestMsg] = useState<{ word: Msg; ok: boolean } | null>(null)
  const [lastPrint] = useState(readLastPrint)

  async function test() {
    if (legacyPrinter && !isDirect(method)) { setTestMsg({ word: msg('legacyFirst'), ok: false }); return }
    setBusy(true)
    setTestMsg(null)
    try {
      await testPrint(shopName || 'ALAN COFFEE & TRAVEL', footerText || 'Thank you for visiting')
      setTestMsg({ word: msg('testSent'), ok: true })
    } catch (e) {
      console.error('[POS] Test print failed:', e)
      setTestMsg({ word: e instanceof PrintError ? e.word : msg('testFailed', { e: e instanceof Error ? e.message : String(e) }), ok: false })
    }
    setBusy(false)
  }

  function save() {
    try {
      localStorage.setItem('pos_paper_width', paperWidth)
      localStorage.setItem(AUTO_PRINT_KEY, String(autoPrint))
      // only a real choice is remembered: saving the printer must not pin the look this device happens to show
      if (look !== savedLook) savePosLook(look)
      setPrinterName('')
      setPrinterIp('')
      RETIRED_DEVICE_KEYS.forEach(k => localStorage.removeItem(k))
    } catch (e) {
      console.warn('[POS] device settings not saved:', e)
    }
    onClose()
  }

  /** A made-up receipt in the shop's layout, on this device's paper width. */
  function sampleHtml(lang: ReceiptLang): string {
    return buildReceiptHtml({
      shopName: shopName || 'ALAN COFFEE & TRAVEL',
      queue: 42, receipt: '042',
      table: 'A1', customer: 'ลูกค้าทดสอบ', staffName: 'Owner',
      cartSnapshot: [
        { qty: 2, recipe: { product_name: 'Lao Coffee', price_lak: 25000 }, customization: 'หวานน้อย · เย็น' },
        { qty: 1, recipe: { product_name: 'Matcha Latte', price_lak: 35000 }, customization: '' },
      ],
      subtotal: 85000, discountAmt: 0, discountReason: '', finalTotal: 85000,
      method: 'cash', received: 100000, change: 15000, vatPct: 0,
      footerText: footerText || 'Thank you for visiting', phone, address,
    }, lang, getReceiptDesign(), paperWidth === '58' ? 58 : 80)
  }

  return {
    paperWidth, setPaperWidth, autoPrint, setAutoPrint, look, setLook, method, setMethod,
    legacyPrinter, busy, testMsg, lastPrint, test, save, sampleHtml,
  }
}
