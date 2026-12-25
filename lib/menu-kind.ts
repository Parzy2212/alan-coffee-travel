// recipes.requires_customization: true = the POS asks hot or iced, sweetness and shots; false = one tap puts it on the bill.
// New menu items start as the category says; the owner can choose otherwise in the menu form.
// Not only food: beans and souvenirs are not hot or iced either.
const NOT_A_DRINK = /baker|pastr|food|snack|dessert|sandwich|toast|croissant|cookie|cakes?\b|\bbeans?\b|souvenir|merch|อาหาร|ขนม|ของหวาน|ของว่าง|ทานเล่น|กินเล่น|เค้ก|เบเกอรี|เมล็ด|ของฝาก|ອາຫານ|ໜົມ|ຂອງຫວານ|ເຄັກ|ເບເກີ|ຂອງຝາກ/i
const DRINK_TOO = /drink|beverage|เครื่องดื่ม|ເຄື່ອງດື່ມ/i

export type KindCategory = { id: string; name: string; name_th?: string | null; name_lo?: string | null; parent_id?: string | null }

export function asksDrinkOptions(categoryId: string | null | undefined, categories: KindCategory[]): boolean {
  const own = categories.find(x => x.id === categoryId)
  const parent = own?.parent_id ? categories.find(x => x.id === own.parent_id) : undefined
  // Lao keyboards type ໜ in two ways
  return ![own, parent].flatMap(c => [c?.name, c?.name_th, c?.name_lo]).some(n => n && NOT_A_DRINK.test(n.replaceAll('ຫນ', 'ໜ')) && !DRINK_TOO.test(n))
}

// The category a pasted row means, by its name in any language: the same name first ("Coffee" is not "Coffee beans"), then a part of one
export function matchCategory(categories: KindCategory[], hint: string): string | null {
  const said = hint.trim().toLowerCase()
  if (!said) return null
  const names = (c: KindCategory) => [c.name, c.name_th, c.name_lo].map(n => n?.trim().toLowerCase() ?? '').filter(n => /\p{L}/u.test(n))
  const match = categories.find(c => names(c).includes(said)) ?? categories.find(c => names(c).some(n => n.includes(said) || said.includes(n)))
  return match?.id ?? null
}
