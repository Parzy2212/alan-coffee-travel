import type { Lang } from '@/contexts/LanguageContext'
import { msg, say, type Msg, type PosWord } from '@/lib/pos-i18n'

// Thai in `message` for the classic screens; `word` lets the new look say it in its own language
export class PrintError extends Error {
  readonly word: Msg
  constructor(key: PosWord, vars?: Record<string, string | number>) {
    const word = msg(key, vars)
    super(say(word, 'th'))
    this.word = word
  }
}

/** A print failure in the language of the screen; errors of the old print paths as they are. */
export function printErrorText(e: unknown, lang: Lang): string {
  if (e instanceof PrintError) return say(e.word, lang)
  return e instanceof Error ? e.message : String(e)
}
