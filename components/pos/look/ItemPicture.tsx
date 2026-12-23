import type { Recipe } from '@/components/pos/terminal/types'
import { Cup, cupOf } from '@/components/pos/look/Cup'
import css from '@/app/pos/look.module.css'

// The item's photo, else its cup (rule in Cup.tsx), else its first letter
// Thai and Lao write some vowels before the first consonant: skip them, เมนู starts with ม
const firstLetter = (name: string) => name.match(/[^\sเแโใไເແໂໃໄ]/)?.[0].toUpperCase() ?? '?'

export function ItemPicture({ recipe, name, categoryName }: { recipe: Recipe; name: string; categoryName: string }) {
  if (recipe.image_url) return <img src={recipe.image_url} alt="" className={css.photo} />
  const cup = cupOf(recipe, categoryName)
  return cup ? <Cup {...cup} /> : <span className={css.letter} aria-hidden="true">{firstLetter(name)}</span>
}
