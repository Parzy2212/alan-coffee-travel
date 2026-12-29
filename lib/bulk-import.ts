import { authClient, dbErrorText } from './supabase-auth'
import { asksDrinkOptions, matchCategory, type KindCategory } from './menu-kind'

export type ImportRow = {
  product_name: string
  product_name_lo: string
  price_lak: string
  category: string
  _error?: string
}

export type InventoryRow = {
  name: string
  name_lo: string
  unit: string
  current_qty: string
  cost_per_unit: string
  _error?: string
}

// Cells copied from Excel come with tabs between them, a CSV file with commas and quotes round a cell that has a comma
function splitLine(line: string): string[] {
  if (line.includes('\t')) return line.split('\t').map(c => c.trim().replace(/^"|"$/g, ''))
  return (line.match(/(\s*"(?:[^"]|"")*"\s*|[^,]*)(,|$)/g) ?? []).slice(0, line.endsWith(',') ? undefined : -1)
    .map(c => c.replace(/,$/, '').trim().replace(/^"|"$/g, '').replace(/""/g, '"'))
}

// The whole text must be a number: parseInt("25,000") is 25, and that would become the price
// "1.500" can be 1.5 or 1,500, so an amount written like that is asked for again
function readNumber(text: string): number {
  const t = text.replace(/₭|กีบ|ກີບ|kip|lak/gi, '').trim()
  if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) return NaN
  return /^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(t) ? Number(t.replace(/,/g, '')) : NaN
}

// Kip has no small change, so in a price a dot before three digits can only mean thousands
function readPrice(text: string): number {
  const t = text.replace(/₭|กีบ|ກີບ|kip|lak/gi, '').trim()
  return /^\d{1,3}(\.\d{3})+$/.test(t) ? Number(t.replace(/\./g, '')) : readNumber(t)
}

export function parseCSVtoMenuRows(csv: string): ImportRow[] {
  const lines = csv.split(/\r?\n/).filter(l => l.trim())
  const rows: ImportRow[] = []
  for (const line of lines) {
    const cols = splitLine(line)
    // "Latte,25,000,..." without quotes: the comma inside the price cut it in two
    while (/^\d{1,3}(,\d{3})*$/.test(cols[1] ?? '') && /^\d{3}$/.test(cols[2] ?? '')) cols.splice(1, 2, `${cols[1]},${cols[2]}`)
    const price = readPrice(cols[1] ?? '')
    rows.push({
      product_name:    cols[0] ?? '',
      price_lak:       isNaN(price) ? cols[1] ?? '' : String(price),
      product_name_lo: cols[2] ?? '',
      category:        cols[3] ?? '',
    })
  }
  return rows
}

export function parseCSVtoInventoryRows(csv: string): InventoryRow[] {
  const lines = csv.split(/\r?\n/).filter(l => l.trim())
  const rows: InventoryRow[] = []
  for (const line of lines) {
    const cols = splitLine(line)
    // one comma too many: which number it belongs to cannot be known, so the row asks for the amount again
    const unclear = cols.length > 5
    rows.push({
      name:          cols[0] ?? '',
      name_lo:       cols[1] ?? '',
      unit:          cols[2] ?? 'g',
      current_qty:   unclear ? '' : cols[3] ?? '0',
      cost_per_unit: unclear ? '' : cols[4] ?? '0',
    })
  }
  return rows
}

export function validateMenuRows(rows: ImportRow[]): ImportRow[] {
  return rows.map(row => {
    const errors: string[] = []
    if (!row.product_name.trim())  errors.push('ต้องมีชื่อ')
    const price = readPrice(row.price_lak)
    if (!Number.isInteger(price))  errors.push('ราคาต้องเป็นตัวเลขเต็ม เช่น 25000')
    else if (price === 0)          errors.push('ราคาต้องมากกว่า 0')
    return { ...row, _error: errors.length ? errors.join(', ') : undefined }
  })
}

export function validateInventoryRows(rows: InventoryRow[]): InventoryRow[] {
  return rows.map(row => {
    const errors: string[] = []
    if (!row.name.trim()) errors.push('ต้องมีชื่อ')
    if (isNaN(readNumber(row.current_qty))) errors.push('จำนวนต้องเป็นตัวเลข เช่น 1500 หรือ 1.5')
    if (isNaN(readNumber(row.cost_per_unit || '0'))) errors.push('ราคา/หน่วยต้องเป็นตัวเลข เช่น 1500 หรือ 1.5')
    return { ...row, _error: errors.length ? errors.join(', ') : undefined }
  })
}

// ── Resolve shop_id for current user ─────────────────────────────────────────
async function getShopId(): Promise<string> {
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) throw new Error('ไม่พบผู้ใช้ — กรุณาล็อกอินใหม่')

  const { data: su, error } = await authClient
    .from('shop_users')
    .select('shop_id')
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) throw new Error(`ดึง shop_id ไม่ได้: ${dbErrorText(error)}`)
  if (!su?.shop_id) throw new Error('ไม่พบร้านค้าที่เชื่อมกับบัญชีนี้')
  return su.shop_id
}

// ── Category lookup cache ──────────────────────────────────────────────────────
let _catCache: KindCategory[] | null = null
async function getCategories() {
  if (_catCache) return _catCache
  const { data, error } = await authClient.from('categories').select('id, name, name_th, name_lo, parent_id').eq('is_active', true)
  // without the categories every row would come in with none, and food as a drink
  if (error) throw new Error(`โหลดหมวดหมู่ไม่ได้: ${dbErrorText(error)}`)
  _catCache = data as KindCategory[]
  return _catCache
}

export async function bulkInsertMenuItems(rows: ImportRow[]): Promise<{ created: number; errors: string[]; failed: ImportRow[] }> {
  const valid = rows.filter(r => !r._error && r.product_name.trim())
  if (valid.length === 0) return { created: 0, errors: ['ไม่มีรายการที่ถูกต้อง'], failed: rows }

  const [shopId, cats] = await Promise.all([getShopId(), getCategories()])
  const errs: string[] = []
  const failed: typeof valid = []
  let created = 0

  for (const row of valid) {
    const categoryId = matchCategory(cats, row.category)
    const { error } = await authClient.from('recipes').insert({
      product_name:    row.product_name.trim(),
      product_name_lo: row.product_name_lo.trim() || null,
      price_lak:       readPrice(row.price_lak),
      category_id:     categoryId,
      requires_customization: asksDrinkOptions(categoryId, cats),
      is_active:       true,
      shop_id:         shopId,
    })
    if (error) { errs.push(`${row.product_name}: ${dbErrorText(error)}`); failed.push(row) }
    else created++
  }

  return { created, errors: errs, failed }
}

export async function bulkInsertInventory(rows: InventoryRow[]): Promise<{ created: number; errors: string[]; failed: InventoryRow[] }> {
  const valid = rows.filter(r => !r._error && r.name.trim())
  if (valid.length === 0) return { created: 0, errors: ['ไม่มีรายการที่ถูกต้อง'], failed: rows }

  const shopId = await getShopId()
  const errs: string[] = []
  const failed: typeof valid = []
  let created = 0

  for (const row of valid) {
    const { error } = await authClient.from('inventory').insert({
      name:          row.name.trim(),
      name_lo:       row.name_lo.trim() || null,
      unit:          row.unit.trim() || 'g',
      current_qty:   readNumber(row.current_qty),
      cost_per_unit: readNumber(row.cost_per_unit || '0'),
      is_active:     true,
      shop_id:       shopId,
    })
    if (error) { errs.push(`${row.name}: ${dbErrorText(error)}`); failed.push(row) }
    else created++
  }

  return { created, errors: errs, failed }
}
