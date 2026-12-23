// Proves the POSClient.tsx split was a pure move: every top-level type, constant and function of the
// original file exists exactly once in the new files with the same text (only a leading `export` may differ).
//   node scripts/check-pos-split.mjs [commit with the original, default 729d716] [commit with the split, default: files on disk]
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import ts from 'typescript'

const OLD = process.argv[2] ?? '729d716', NEW = process.argv[3]
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 26 })
const DIR = 'components/pos/terminal'
const paths = ['app/pos/POSClient.tsx', ...(NEW ? git('ls-tree', '--name-only', NEW, `${DIR}/`).trim().split('\n') : readdirSync(DIR).map(f => `${DIR}/${f}`))]
const read = p => NEW ? git('show', `${NEW}:${p}`) : readFileSync(p, 'utf8')

function parts(name, text) {
  const file = ts.createSourceFile(name, text.replace(/\r\n/g, '\n'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  return file.statements.filter(s => !ts.isImportDeclaration(s) && !ts.isExpressionStatement(s)).map(s => [
    ts.isVariableStatement(s) ? s.declarationList.declarations.map(d => d.name.getText()).join() : s.name.text,
    s.getText().replace(/^export (?!default)/, ''),
  ])
}
const before = parts('POSClient.tsx', git('show', `${OLD}:app/pos/POSClient.tsx`))
const after = paths.flatMap(p => parts(p, read(p)))
let bad = 0
for (const [name, text] of before) {
  const found = after.filter(([n]) => n === name)
  if (found.length !== 1 || found[0][1] !== text) { bad++; console.log('DIFFERENT', name, `found ${found.length}`) }
}
for (const [name] of after) if (!before.some(([n]) => n === name)) { bad++; console.log('NEW', name) }
console.log(`${before.length} parts compared, ${bad} different`)
process.exit(bad ? 1 : 0)
