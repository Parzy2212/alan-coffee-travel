// Which changes between two commits are more than words, looks and pictures of the visitor pages. Used by push-live.mjs.
// It reads text, not meaning, so it refuses when unsure.

// only edits to files that exist: a new or removed one changes routes or what the POS keeps for offline use
const EDIT = [
  /^app\/(about|destinations|experiences|guides|map|contact|become-a-guide)\/.+\.(tsx?|css)$/, /^app\/(page|not-found)\.tsx$/,
  /^components\/(HomeClient|Footer|Navbar|DestinationMap)\.tsx$/, /^components\/site\/.+\.module\.css$/, /^lib\/translations\.ts$/,
]
const ADD_OR_EDIT = [/^public\/site\/.+\.(png|jpe?g|webp|avif)$/, /^docs\/.+\.md$/]
// a page that reads or sends other data, signs in, runs on the server, loads new code or names a price is no longer only a page
const MORE_THAN_A_PAGE = new RegExp([
  /\.(from|rpc|insert|update|upsert|delete|remove|upload)\(/, /\.(auth|storage)\b/, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket/, /\/api\/|\/rest\/v1/,
  /authClient|process\.env|SUPABASE/, /use server|eval\(|new Function/, /dangerouslySetInnerHTML|<script|next\/script|<iframe/, /export const (runtime|dynamic|revalidate)/,
  /\bimport\b|\brequire\(|\bfrom ['"]/, /\b(LAK|THB|USD|CNY)\b|[₭฿¥]|\$\d|กีบ|บาท|ກີບ/,
].map(r => r.source).join('|'))

export function refusals(git, live, head) {
  const refused = new Set()
  // every commit becomes public, so each one is looked at, not only the final difference
  for (const c of git('rev-list', `${live}..${head}`).split('\n').filter(Boolean)) {
    if (git('rev-list', '--parents', '-n', '1', c).split(' ').length > 2) refused.add(`${c.slice(0, 7)} is a merge`)
    const names = git('diff-tree', '--no-commit-id', '--no-renames', '--name-status', '-z', '-r', c).split('\0').filter(Boolean)
    for (let i = 0; i < names.length; i += 2) {
      const how = names[i], file = names[i + 1]
      if (how !== 'D' && ADD_OR_EDIT.some(r => r.test(file))) continue
      if (how !== 'M' || !EDIT.some(r => r.test(file))) { refused.add(file); continue }
      const changed = git('diff-tree', '-p', '--text', '--no-commit-id', c, '--', file).split('\n').filter(l => /^[+-]/.test(l) && !/^(\+\+\+|---) [ab]\//.test(l))
      if (changed.some(l => MORE_THAN_A_PAGE.test(l))) refused.add(`${file} (data, code from elsewhere, a price, or how the page is served)`)
    }
  }
  return [...refused]
}
