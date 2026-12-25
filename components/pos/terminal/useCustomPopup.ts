'use client'

import { useEffect, useState } from 'react'
import type { Recipe, PopupLine } from '@/components/pos/terminal/types'
import { sweetnessFromDefault, pickVariant, VARIANT_LABEL, sweetnessCode } from '@/components/pos/terminal/helpers'

export const SWEETNESS_OPTIONS = [
  { value: 'หวานปกติ', icon: '🍯' },
  { value: 'หวานน้อย', icon: '💧' },
  { value: 'ไม่หวาน',  icon: '🚫' },
]
export const TEMP_OPTIONS = [
  { value: 'ร้อน', icon: '🔥' },
  { value: 'เย็น', icon: '❄️' },
]
// extra shot is a priced option now (072), not a free note
export const NOTE_CHIPS = ['ไม่ใส่น้ำแข็ง', 'ห่อแยก']

// a drink whose own name says iced starts as iced: "hot" on it is a wrong cup for everybody who does not look
const ICED_NAME = /เย็น|ເຢັນ|\biced\b/i
const HOT_NAME  = /ร้อน|ຮ້ອນ|\bhot\b/i

const SHOT_RE = /^extra shot( x\d+)?$/

export type CustomPopupProps = {
  recipe: Recipe
  shotPrice: number | null
  onConfirm: (line: PopupLine) => void
  onClose: () => void
  initialCustomization?: string
  initialQty?: number
  initialVariantId?: string | null
  initialShots?: number
}

// Choices, price and the note text of one drink, shared by both looks. The Thai labels are the stored
// values (cart, queue, receipt); the new look only translates them on screen.
export function useCustomPopup({ recipe, shotPrice, onConfirm, onClose, initialCustomization, initialQty, initialVariantId, initialShots }: CustomPopupProps, askTemp = false) {
  // Old carts may still say อุ่น (option removed 2026-11-11; the shop serves hot or iced only)
  const initParts    = (initialCustomization?.split(' · ') ?? []).map(p => p === 'อุ่น' ? 'ร้อน' : p)
  const defaultSweet = sweetnessFromDefault(recipe.default_sweetness)
  // hot/iced with their own prices once the owner sets them; until then hot/iced is only a note
  const tempVariants = recipe.variants.filter(v => v.kind !== 'default')
  const isNew        = initialCustomization === undefined
  const names        = [recipe.product_name, recipe.product_name_th, recipe.product_name_lo].filter(n => !!n).join(' ')
  const namedIced    = isNew && ICED_NAME.test(names) && !HOT_NAME.test(names)
  const startTemp    = namedIced ? 'เย็น' : 'ร้อน'
  const isKnownPart  = (p: string) => SWEETNESS_OPTIONS.some(s => s.value === p) || TEMP_OPTIONS.some(t => t.value === p) || SHOT_RE.test(p)

  const [sweetness, setSweetness] = useState(() => SWEETNESS_OPTIONS.find(s => initParts.includes(s.value))?.value ?? defaultSweet)
  const [temp,      setTemp]      = useState(() => TEMP_OPTIONS.find(t => initParts.includes(t.value))?.value ?? startTemp)
  const [variantId, setVariantId] = useState<string | null>(() =>
    (initialVariantId && recipe.variants.some(v => v.id === initialVariantId) ? initialVariantId : null)
    ?? pickVariant(recipe, initialCustomization ?? startTemp)?.id ?? null)
  // askTemp: nothing is chosen for the worker. A hot cup chosen beforehand was sold by everybody who did not look
  const [tempChosen, setTempChosen] = useState(!askTemp || !isNew || namedIced || tempVariants.length === 1)
  const [shots,     setShots]     = useState(() => (shotPrice ? initialShots ?? 0 : 0))
  const [note,      setNote]      = useState(() => initParts.filter(p => !isKnownPart(p)).join(' · '))
  const [qty,       setQty]       = useState(initialQty ?? 1)
  const [noteOpen,  setNoteOpen]  = useState(() => initParts.some(p => !isKnownPart(p) && p.length > 0))

  const variant   = recipe.variants.find(v => v.id === variantId) ?? null
  const unitPrice = (variant?.price_lak ?? recipe.price_lak) + shots * (shotPrice ?? 0)

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [onClose])

  function handleConfirm() {
    if (!tempChosen) return
    const parts = [sweetness, tempVariants.length > 0 ? (variant ? VARIANT_LABEL[variant.kind] : '') : temp]
    if (shots > 0) parts.push(shots === 1 ? 'extra shot' : `extra shot x${shots}`)
    if (note.trim()) parts.push(note.trim())
    onConfirm({
      customization: parts.filter(Boolean).join(' · '), qty, variantId: variant?.id ?? null,
      sweetness: sweetnessCode(sweetness), extraShots: shots, unitPrice,
    })
  }

  const total = unitPrice * qty

  return {
    defaultSweet, tempVariants, sweetness, setSweetness, temp, variantId, tempChosen,
    setTemp: (v: string) => { setTemp(v); setTempChosen(true) },
    setVariantId: (id: string) => { setVariantId(id); setTempChosen(true) },
    shots, setShots, note, setNote, qty, setQty, noteOpen, setNoteOpen, variant, unitPrice, total,
    handleConfirm,
  }
}
