// The colours of the back office are the till's: names for the --site-* values of app/globals.css.
export const MAIN = 'var(--site-river)'
export const OK = 'var(--site-ok)'
export const BAD = 'var(--site-bad)'
export const WARN = 'var(--site-warn)'

export const PAGE = 'var(--site-bg)'
export const CARD = 'var(--site-card)'
export const RAISED = 'var(--site-raised)'
export const LINE = 'var(--site-line)'
// 3:1 against the card, so an empty box can be seen
export const CTL = 'var(--site-ctl)'
export const TEXT = 'var(--site-text)'

/** a colour thinned to a percentage of itself, for grounds and lines */
export function tint(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`
}

/** words on a ground: white on the filled colours, dark on everything else */
export function wordsOn(ground: string): string {
  return [MAIN, OK, BAD, WARN].includes(ground) ? '#fff' : TEXT
}
