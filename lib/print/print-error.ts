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
