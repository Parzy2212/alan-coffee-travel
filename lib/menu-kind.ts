// recipes.requires_customization: true = the POS asks hot or iced, sweetness and shots; false = one tap puts it on the bill.
// New menu items start as the category says; the owner can choose otherwise in the menu form.
const FOOD = /bakery|food|snack|dessert|\bcakes?\b|อาหาร|ขนม|เบเกอรี่|ອາຫານ|ເຂົ້າໜົມ|ເບເກີຣີ/i

type Category = { id: string; name: string; name_th?: string | null; name_lo?: string | null }

export function asksDrinkOptions(categoryId: string | null | undefined, categories: Category[]): boolean {
  const c = categories.find(x => x.id === categoryId)
  return !c || ![c.name, c.name_th, c.name_lo].some(n => n && FOOD.test(n))
}
