// Explain-mode texts: three languages, short, nothing that belongs to one shop, every text is used and every id has a text.
// That every control on the screen has one is checked in the browser by test-pos-explain.mjs.
//   node scripts/test-help-text.mjs   (Node 22.18+ reads the .ts file directly)
import { readdirSync, readFileSync } from 'node:fs'
import { HELP, HELP_UI } from '../lib/help-text.ts'
const problems = []
const LANGS = ['th', 'lo', 'en'], PARTS = ['name', 'what', 'when', 'undo']
const SCRIPT = { th: /[ก-ฮ]/, lo: /[ກ-ຮ]/, en: /[a-z]/i }, OTHER = { th: /[ກ-ຮ]/, lo: /[ก-ฮ]/, en: /[ກ-ຮก-ฮ]/ }
for (const [id, langs] of Object.entries(HELP)) for (const l of LANGS) for (const part of PARTS) {
  const text = langs[l]?.[part]?.trim()
  if (!text) { problems.push(`${id}.${l}.${part}: missing`); continue }
  if (!SCRIPT[l].test(text) || OTHER[l].test(text)) problems.push(`${id}.${l}.${part}: wrong language`)
  if (text.length > 125) problems.push(`${id}.${l}.${part}: ${text.length} characters, 125 at most`)
  // a price, a percentage, a currency or the name of a shop does not belong in a text every shop uses
  if (/\d|%|alan|อลัน|ອາລັນ|₭|กีบ|ກີບ|\bLAK\b/i.test(text)) problems.push(`${id}.${l}.${part}: number or shop-specific word`)
}
for (const l of LANGS) for (const k of Object.keys(HELP_UI.th)) if (!HELP_UI[l]?.[k]?.trim()) problems.push(`HELP_UI.${l}.${k}: missing`)
const files = ['app/pos/POSClient.tsx', ...readdirSync('components/pos/look').map(f => `components/pos/look/${f}`)]
const used = new Set(files.flatMap(f => [...readFileSync(f, 'utf8').matchAll(/explained\('(\w+)'\)/g)].map(m => m[1])))
for (const id of used) if (!HELP[id]) problems.push(`control ${id}: no text`)
for (const id of Object.keys(HELP)) if (!used.has(id)) problems.push(`text ${id}: no control uses it`)
// a text that says "press X" helps nobody when the button is called something else, so the names must be the same words
const words = readFileSync('lib/pos-i18n.ts', 'utf8'), ORDER = ['en', 'th', 'lo']
const label = key => words.match(new RegExp(`^  ${key}:\\s+\\['([^']+)', '([^']+)', '([^']+)'\\]`, 'm'))?.slice(1)
const BUTTONS = { queue: 'queueShort', heldBills: 'heldBills', shift: 'shift', holdBill: 'holdBill' }
for (const [id, key] of Object.entries(BUTTONS)) ORDER.forEach((l, i) => {
  if (label(key)?.[i] !== HELP[id][l].name) problems.push(`${id}.${l}: the text says "${HELP[id][l].name}", the button says "${label(key)?.[i]}"`)
})
for (const [key, button] of [['printSent', 'queueShort'], ['printOff', 'queueShort'], ['rpPrint2', 'queueShort'], ['rpPay1', 'queueShort'], ['holdUnsure', 'heldBills']]) ORDER.forEach((l, i) => {
  if (!label(key)?.[i]?.includes(`"${label(button)[i]}"`)) problems.push(`${key}.${l}: does not name the button "${label(button)[i]}"`)
})
console.log(problems.length ? problems.join('\n') : `ALL PASS: ${Object.keys(HELP).length} controls x 3 languages`)
process.exit(problems.length ? 1 : 0)
