import type { Lang } from '@/contexts/LanguageContext'
import { msg, saidOf, say, SaidError, type PosWord } from '@/lib/pos-i18n'

export class PrintError extends SaidError {
  constructor(key: PosWord, vars?: Record<string, string | number>) { super(msg(key, vars)) }
}

/** A print failure in the language of the screen; errors of the old print paths as they are. */
export const printErrorText = (e: unknown, lang: Lang): string => say(saidOf(e), lang)
