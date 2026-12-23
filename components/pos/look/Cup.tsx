import { useId } from 'react'
import type { Recipe } from '@/components/pos/terminal/types'

// Which cup stands in for a missing photo. Only the item's own names (en, th, lo) and category are read:
//   1. Colours: the first row below with a word found in the names. No word found = not known to be a
//      drink we can draw, so the card shows the first letter instead of a wrong cup.
//   2. Shape: "blended" in the names or category = dome cup; only a hot price, "hot" in the names, or a
//      plain espresso = hot cup; everything else = iced glass.
// Rows go from the most to the least specific word ("matcha latte" must meet matcha before latte).
const MILK = '#f3ead9', COFFEE = '#3b2116'
const DRINKS: { words: RegExp; layers: string[]; blended: string }[] = [
  { words: /matcha|มัทฉะ|ມັດສະ|ມັດຊະ|ມັທຊະ/i, layers: ['#6f9440', '#a9c280', MILK], blended: '#9dba70' },
  { words: /green tea|ชาเขียว|ຊາຂຽວ/i, layers: ['#b9cf92', '#9dba70'], blended: '#9dba70' },
  { words: /black tea|lemon tea|ชาดำ|ชามะนาว|ຊາດຳ|ຊາໝາກນາວ/i, layers: ['#8c2f16', '#6f2310'], blended: '#8c2f16' },
  { words: /milk tea|thai tea|ชานม|ชาไทย|ชาเย็น|ຊານົມ|ຊາໄທ|ຊາເຢັນ/i, layers: ['#d9833f', '#c96f2c'], blended: '#dc9a62' },
  { words: /soda|โซดา|ໂຊດາ/i, layers: ['#cfe8ee', '#e98aa0', '#d8486a'], blended: '#e98aa0' },
  { words: /mocha|ม็อค|มอคค|ມອກ/i, layers: ['#2c1610', '#7b5038', MILK], blended: '#7d5640' },
  { words: /cocoa|chocolate|โกโก้|ช็อกโก|ໂກໂກ້|ຊັອກໂກ/i, layers: ['#4b2a1c', '#6b4130'], blended: '#6b4130' },
  { words: /caramel|คาราเมล|ຄາຣາເມ/i, layers: [COFFEE, '#c08a4a', '#d9a441'], blended: '#c79a5f' },
  { words: /cappuccino|คาปู|ຄາປູ/i, layers: [MILK, '#a5774f', '#7a4e30'], blended: '#a5774f' },
  { words: /latte|ลาเต้|ລາເຕ້/i, layers: [COFFEE, '#b98a5e', MILK], blended: '#b98a5e' },
  { words: /americano|อเมริกาโน|ອາເມຣິກາໂນ/i, layers: ['#4a2818', '#6b3a20'], blended: '#6b3a20' },
  { words: /thai espresso|ไทยเอส/i, layers: ['#5b3320', '#8d5a38'], blended: '#a07a59' },
  { words: /espresso|เอสเปรส|ເອັສເປຣສ/i, layers: [COFFEE], blended: '#a07a59' },
  { words: /coffee|กาแฟ|ກາເຟ/i, layers: [COFFEE, '#8d5a38'], blended: '#a07a59' },
  { words: /\btea\b|^ชา|^ຊາ/i, layers: ['#b5622a', '#99491c'], blended: '#c98a55' },
]
const BLENDED = /blended|frapp|smoothie|ปั่น|ປັ່ນ/i
const HOT = /\bhot\b|ร้อน|ຮ້ອນ/i
const PLAIN_ESPRESSO = /^\s*(espresso|เอสเปรสโซ่?|ເອັສເປຣສໂຊ)\s*$/i

type Shape = 'hot' | 'iced' | 'blended'

export function cupOf(recipe: Recipe, categoryName: string): { shape: Shape; layers: string[] } | null {
  const names = [recipe.product_name, recipe.product_name_th, recipe.product_name_lo].filter((n): n is string => !!n)
  const drink = DRINKS.find(d => names.some(n => d.words.test(n)))
  if (!drink) return null
  if ([...names, categoryName].some(n => BLENDED.test(n))) return { shape: 'blended', layers: [drink.blended] }
  const onlyHot = recipe.variants.length > 0 && recipe.variants.every(v => v.kind === 'hot')
  const hot = onlyHot || names.some(n => HOT.test(n) || PLAIN_ESPRESSO.test(n))
  return { shape: hot ? 'hot' : 'iced', layers: drink.layers }
}

export function Cup({ shape, layers }: { shape: Shape; layers: string[] }) {
  const clip = useId()
  const body = shape === 'hot' ? 'M8 34h38v20a14 14 0 0 1-14 14H22A14 14 0 0 1 8 54Z' : 'M10 18h40l-5 52a4 4 0 0 1-4 4H19a4 4 0 0 1-4-4Z'
  const top = shape === 'hot' ? 38 : shape === 'blended' ? 18 : 24
  const height = (74 - top) / layers.length
  return (
    <svg viewBox="0 0 60 76" width="60" height="76" aria-hidden="true" style={{ flex: 'none' }}>
      <clipPath id={clip}><path d={body} /></clipPath>
      {shape === 'blended' && <path d="M12 18a18 14 0 0 1 36 0Z" fill="#fff8ec" stroke="#9aa6a1" strokeWidth="1.5" />}
      {shape === 'hot'
        ? <path d="M46 39h4a7 7 0 0 1 0 14h-5" fill="none" stroke="#9aa6a1" strokeWidth="3" />
        : <path d="M34 24 39 2" stroke="#0f3b36" strokeWidth="3" strokeLinecap="round" />}
      <g clipPath={`url(#${clip})`}>
        <path d={body} fill="#f4f7f5" />
        {layers.map((color, i) => <rect key={i} y={top + i * height} width="60" height={height + 1} fill={color} />)}
        {shape === 'iced' && (
          <g fill="#fff" opacity=".38">
            <rect x="17" y="26" width="11" height="11" rx="2" transform="rotate(12 22 31)" />
            <rect x="31" y="29" width="11" height="11" rx="2" transform="rotate(-14 36 34)" />
          </g>
        )}
      </g>
      <path d={body} fill="none" stroke="#9aa6a1" strokeWidth="1.5" />
    </svg>
  )
}
