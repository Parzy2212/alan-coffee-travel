import { NETWORK_TIMEOUT_MS } from './network-status'
import { authClient, isNotShopStaff, NOT_SHOP_STAFF_TEXT } from './supabase-auth'
import { serverNotReached } from '@/components/pos/terminal/helpers'

export type VipTier = 'regular' | 'silver' | 'gold' | 'platinum'

export type Customer = {
  id: string
  name: string | null
  phone: string | null
  email: string | null
  birthday: string | null
  notes: string | null
  nationality: string | null
  language_pref: string
  allergies: string[]
  loyalty_points: number
  visit_count: number
  lifetime_spend_lak: number
  last_visit: string | null
  vip_tier: VipTier
  tags: string[] | null
  shop_id: string | null
  created_at: string
  updated_at: string
}

// What the POS gets back from a phone lookup (pos_find_customer, owner decision 2026-11-18)
// is_birthday_today: true/false only, never the date (068). A customer just added at the POS has no flag.
export type PosCustomer = Pick<Customer, 'id' | 'name' | 'vip_tier' | 'loyalty_points'> & { is_birthday_today?: boolean }

export type LoyaltyTransaction = {
  id: string
  shop_id: string
  customer_id: string
  order_id: string | null
  type: 'earn' | 'redeem' | 'adjust' | 'expire'
  points: number
  description: string | null
  created_at: string
}

export type LoyaltySettings = {
  shop_id: string
  enabled: boolean
  points_per_lak: number
  vip_silver_threshold: number
  vip_gold_threshold: number
  vip_platinum_threshold: number
  silver_discount_percent: number
  gold_discount_percent: number
  platinum_discount_percent: number
  birthday_discount_percent: number
}

// ── Queries ────────────────────────────────────────────────────────────────────

function customerError(e: { code?: string; message: string }): Error {
  if (isNotShopStaff(e.message)) return new Error(NOT_SHOP_STAFF_TEXT)
  if (e.code === '42501') return new Error('ต้องล็อกอินเป็นเจ้าของหรือผู้จัดการร้าน ลองออกจากระบบแล้วเข้าใหม่')
  if (e.message.includes('CUSTOMER_EXISTS')) return new Error('เบอร์นี้เป็นลูกค้าอยู่แล้ว ค้นหาด้วยเบอร์แทนการเพิ่มใหม่')
  if (e.message.includes('PHONE_TOO_SHORT')) return new Error('พิมพ์เบอร์โทรให้ครบ')
  if (e.message.includes('LOOKUP_PAUSED')) {
    const s = e.message.match(/wait (\d+)/)?.[1]
    return new Error(`ค้นเบอร์ที่ไม่มีในระบบบ่อยเกินไป รออีก ${s ?? '60'} วินาทีแล้วลองใหม่`)
  }
  if (e.message.includes('POINTS_NOT_ENOUGH')) return new Error('คะแนนไม่เพียงพอ')
  if (e.message.includes('REQUEST_ID_USED')) return new Error('ครั้งก่อนหักแต้มไปแล้ว ปิดหน้าต่างนี้ แล้วดูแต้มล่าสุดก่อนแลกใหม่')
  if (e.message.includes('POINTS_INVALID')) return new Error('คะแนนต้องเป็นทวีคูณของ 100')
  return new Error(e.message)
}

// Back office (/cafe): owner/manager of the shop only.
export async function listCustomers(q: string, limit = 100): Promise<Customer[]> {
  const { data, error } = await authClient.rpc('crm_list_customers', { p_q: q.trim(), p_limit: limit })
  if (error) throw customerError(error)
  return (data ?? []) as Customer[]
}

// POS: full phone number only, one customer or null.
export async function findCustomerByPhone(phone: string): Promise<PosCustomer | null> {
  const { data, error } = await authClient.rpc('pos_find_customer', { p_phone: phone })
  if (error) throw customerError(error)
  return (data ?? null) as PosCustomer | null
}

// POS: the member of a held bill, as they are now (134); null when they are no longer a customer.
export async function findCustomerById(id: string, signal: AbortSignal): Promise<PosCustomer | null> {
  const { data, error } = await authClient.rpc('pos_customer_by_id', { p_id: id }).abortSignal(signal)
  if (error) throw customerError(error)
  return (data ?? null) as PosCustomer | null
}

export async function getCustomerOrders(customerId: string, limit = 10) {
  const { data, error } = await authClient
    .from('orders')
    .select('id, queue_number, status, total_lak, created_at')
    .eq('customer_id', customerId)
    .eq('status', 'paid')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return data ?? []
}

export async function getLoyaltyTransactions(customerId: string, limit = 20): Promise<LoyaltyTransaction[]> {
  const { data, error } = await authClient
    .from('loyalty_transactions')
    .select('*')
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? []) as LoyaltyTransaction[]
}

// Points ever earned, less those of cancelled bills: what the member's level is worked out from (128)
export async function getEarnedPoints(customerId: string): Promise<number> {
  const { data, error, count } = await authClient
    .from('loyalty_transactions')
    .select('points', { count: 'exact' })
    .eq('customer_id', customerId)
    .in('type', ['earn', 'adjust'])
  if (error) throw new Error(error.message)
  if (count !== null && count > data.length) throw new Error(`${count} rows, only ${data.length} came back`)
  return data.reduce((sum, t) => sum + t.points, 0)
}

// null = the shop has saved nothing yet (the app and the database then use DEFAULT_SETTINGS)
export async function getLoyaltySettings(shopId: string): Promise<LoyaltySettings | null> {
  const { data, error } = await authClient
    .from('loyalty_settings')
    .select('*')
    .eq('shop_id', shopId)
    .maybeSingle()
  if (error) throw new Error(`โหลดส่วนลด VIP ไม่ได้ ตรวจอินเทอร์เน็ตแล้วโหลดหน้าใหม่ (${error.message})`)
  return data as LoyaltySettings | null
}

// Only an active owner of the shop may change these; each change is logged in the database (070).
export async function saveLoyaltySettings(shopId: string, s: LoyaltySettings): Promise<LoyaltySettings> {
  // the database refuses any key it does not know (the loaded row also carries created_at)
  const p_settings = {
    enabled: s.enabled, points_per_lak: s.points_per_lak,
    vip_silver_threshold: s.vip_silver_threshold, vip_gold_threshold: s.vip_gold_threshold, vip_platinum_threshold: s.vip_platinum_threshold,
    silver_discount_percent: s.silver_discount_percent, gold_discount_percent: s.gold_discount_percent,
    platinum_discount_percent: s.platinum_discount_percent, birthday_discount_percent: s.birthday_discount_percent,
  }
  const { data, error } = await authClient.rpc('update_loyalty_settings', { p_shop_id: shopId, p_settings })
  if (error) {
    if (error.code === '42501') throw new Error('บันทึกไม่ได้: แก้ส่วนลด VIP ได้เฉพาะบัญชีเจ้าของร้าน')
    if (error.message.includes('INVALID_LOYALTY_SETTINGS')) throw new Error('บันทึกไม่ได้: ใส่ส่วนลดเป็นเลขจำนวนเต็ม 0 ถึง 100 เช่น 5')
    throw new Error(error.message)
  }
  return { shop_id: shopId, ...(data as Omit<LoyaltySettings, 'shop_id'>) }
}

export async function createCustomer(fields: {
  phone: string
  name: string
  email?: string
  birthday?: string
  notes?: string
  tags?: string[]
  nationality?: string
  shop_id?: string
}): Promise<Customer | null> {
  // owner / manager may update an existing phone; a cashier only adds a new one (065)
  const { data, error } = await authClient.rpc('crm_upsert_customer', {
    p_phone:       fields.phone,
    p_name:        fields.name,
    p_email:       fields.email       ?? null,
    p_birthday:    fields.birthday    ?? null,
    p_notes:       fields.notes       ?? null,
    p_tags:        fields.tags        ?? null, // null keeps the tags on file, [] would wipe them
    p_nationality: fields.nationality ?? null,
    p_shop_id:     fields.shop_id     ?? null,
  })
  if (error) throw customerError(error)
  return data as Customer | null
}

export async function updateCustomer(
  id: string,
  fields: Partial<Pick<Customer, 'name' | 'phone' | 'email' | 'birthday' | 'notes'>>,
): Promise<Customer> {
  const { data, error } = await authClient.rpc('crm_update_customer', { p_id: id, p_fields: fields })
  if (error) throw customerError(error)
  return data as Customer
}

// One step in the database: checks the balance, lowers it and records it together. Returns the new balance.
// The same requestId is taken once, however often it is sent (136): no answer does not mean the points were not taken.
export async function redeemPoints(requestId: string, customerId: string, points: number, description: string): Promise<number> {
  const { data, error, status } = await authClient.rpc('crm_redeem_points_once', {
    p_customer: customerId, p_points: points, p_description: description, p_request_id: requestId,
  }).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
  if (error && serverNotReached(status)) throw new Error('เน็ตหลุด ยังไม่รู้ว่าหักแต้มแล้วหรือยัง กดยืนยันอีกครั้งได้ แต้มไม่ถูกหักซ้ำ')
  if (error) throw customerError(error)
  return data as number
}
