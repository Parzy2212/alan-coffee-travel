// Made-up shop for the POS look tests: every address the POS asks is answered here, nothing reaches a database.
// Prices are test numbers, not the shop's. Uses the browser harness in local-copy-browser.mjs with its intercept option.
process.env.COPY_JWT_SECRET ??= 'stub-only'
process.env.COPY_API = 'http://localhost:9' // nothing listens there: an address missing below fails the test instead of finding a copy
const { launch, openContext } = await import('./local-copy-browser.mjs')
export { launch }

export const SHOP = 'aaaaaaaa-0000-4000-8000-000000000001'
const USER = { id: 'aaaaaaaa-0000-4000-8000-00000000000a', email: 'cashier@local.test' }
const id = (kind, n) => `${kind}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const variants = (n, hot, iced) => [
  ...(hot ? [{ id: id('b', n * 10 + 1), kind: 'hot', price_lak: hot, sort_order: 1, is_active: true }] : []),
  ...(iced ? [{ id: id('b', n * 10 + 2), kind: 'iced', price_lak: iced, sort_order: 2, is_active: true }] : []),
]
const item = (n, en, th, lo, cat, price, more = {}) => ({ id: id('c', n), product_name: en, product_name_th: th, product_name_lo: lo, category_id: id('d', cat), price_lak: price, image_url: null, requires_customization: true, default_sweetness: 'normal', menu_variants: [], ...more })
export const RECIPES = [
  item(1, 'Americano', 'อเมริกาโน่', 'ອາເມຣິກາໂນ', 1, 30000, { menu_variants: variants(1, 30000, 35000) }),
  item(2, 'Black Tea', 'ชาดำเย็น', 'ຊາດຳເຢັນ', 2, 25000),
  item(3, 'Butter Croissant', 'ครัวซองต์', 'ຄົວຊອງ', 5, 28000, { requires_customization: false }),
  item(4, 'Cappuccino', 'คาปูชิโน่', 'ຄາປູຊິໂນ', 1, 35000),
  item(5, 'Cocoa', 'โกโก้', 'ໂກໂກ້', 2, 32000, { default_sweetness: 'less' }),
  item(6, 'Espresso', 'เอสเปรสโซ่', null, 1, 25000, { menu_variants: variants(6, 25000) }),
  item(7, 'Italian Soda', 'อิตาเลียนโซดา', 'ອິຕາລຽນໂຊດາ', 3, 27000),
  item(8, 'Latte', 'ลาเต้', 'ລາເຕ້', 1, 35000, { image_url: '/icons/icon-192x192.png' }),
  item(9, 'Matcha Latte Blended', 'มัทฉะปั่น', 'ມັດສະປັ່ນ', 4, 38000),
  item(10, 'Mocha Blended', 'ม็อคค่าปั่น', null, 4, 38000),
  item(11, 'New Item Without Price', 'เมนูใหม่ยังไม่มีราคา', 'ເມນູໃໝ່', 5, 0, { requires_customization: false }),
  item(12, 'Thai Milk Tea', 'ชานมเย็น', 'ຊານົມເຢັນ', 2, 28000),
]
const CATEGORIES = [[1, 'Coffee', 'ກາເຟ'], [2, 'Tea & Cocoa', 'ຊາ & ໂກໂກ້'], [3, 'Soda', 'ໂຊດາ'], [4, 'Blended', 'ປັ່ນ'], [5, 'Bakery', 'ເບເກີຣີ'], [6, 'Hot coffee', 'ກາເຟຮ້ອນ', 1]]
  .map(([n, name, name_lo, parent]) => ({ id: id('d', n), name, name_lo, parent_id: parent ? id('d', parent) : null, sort_order: n }))
const CUSTOMER = { id: id('e', 1), name: 'Test Customer', phone: '02055550001', vip_tier: 'gold', loyalty_points: 1250, is_birthday_today: true }

// Pages of one suite load one after another: many together starve each other on a busy computer. Afterwards they run side by side
let turn = Promise.resolve()
const oneAtATime = load => { const mine = turn.then(load); turn = mine.then(() => {}, () => {}); return mine }

const BANKS = [{ id: 'b1', name: 'Test Bank', account_number: '000-111-222', account_name: 'Test Shop', color: '#cc0000' }, { id: 'b2', name: 'Second Bank', account_number: '000-333-444', account_name: '', color: '#0044cc' }]
// opts: look 'classic' | 'new', lang, size, clockedIn, role, qrNumber ('' = none), banks ([] = none), checkout(args) => error to refuse with, storage, clockedInAt, noShifts (employee_shifts does not answer)
export async function openPos(browser, app, opts = {}) {
  const { look = 'classic', lang = 'th', size, clockedIn = true, role = 'owner', qrNumber = '02000000', banks = BANKS, storage = {}, touch } = opts
  const state = { held: [], orders: [], queue: [], rpc: [], writes: [], unknown: [], n: 0, refuse: null, down: false, noShifts: !!opts.noShifts, overnight: opts.overnight ?? null, session: opts.session ?? null, result: null,
    // per rpc or table name: a promise the answer waits for (hold), or for an rpc true to never answer (hang)
    hold: opts.hold ?? {}, hang: {} }
  const settings = { shop_name: 'Test Shop', vat_percent: '0', discount_round_step: '1000', qr_payment_number: qrNumber, qr_payment_name: qrNumber && 'Test Shop', payment_banks: JSON.stringify(banks) }
  const now = () => new Date().toISOString()
  const RPC = {
    get_site_settings: () => settings,
    get_today_pos_queue: () => state.queue,
    get_today_orders: () => state.orders,
    pos_test_mode_state: () => ({ on: !!storage.pos_test_mode }),
    pos_test_mode_start: a => a.p_manager_pin === '1234' ? { ok: true, until: new Date(Date.now() + 18e5).toISOString() } : { ok: false },
    pos_test_mode_stop: () => null,
    pos_discount_approve: a => ({ ok: a.p_manager_pin === '1234' }),
    pos_shift_start: a => a.p_pin === '1234' ? { success: true, employee: { id: id('f', 1), name: 'พนักงานขาย', role, photo_url: null }, shift_id: id('f', 9), clocked_in: now(), closed_open_shifts: 0 } : { success: false, error: 'PIN_WRONG', locked_seconds: 0 },
    pos_shift_end: () => ({ success: true }),
    pos_report_submit: () => 41,
    get_all_staff: () => [],
    cash_session_state: () => ({ open: false, session: state.session, overnight: state.overnight, movements: [], sales: { bills: 1, by_method: { cash: { bills: 1 } } }, result: state.result }),
    cash_session_count: a => { state.session = { ...state.session, status: 'counted', counted_at: now(), counted_by: 'A' }; state.result = { counted: a.p_counted, expected: a.p_counted, difference: 0, cash_sales: 0, paid_out: 0, paid_in: 0, recounts: 0 }; return { ok: true } },
    cash_session_close: () => { const r = state.result; state.session = state.result = null; return { ok: true, ...r, no_checker: true, checked_by: null, movements: [], sales: { by_method: {} } } },
    cash_overnight_skip: a => { if (a.p_manager_pin !== '1234') return { ok: false, error: 'invalid_pin' }; state.overnight = { ...state.overnight, skipped_by: 'Manager' }; return { ok: true, by: 'Manager' } },
    upsert_customer: () => ({ id: CUSTOMER.id }),
    pos_find_customer: () => CUSTOMER,
    pos_customer_by_id: a => a.p_id === CUSTOMER.id ? CUSTOMER : null,
    // the phone number is known already: tags = COALESCE(p_tags, tags), as migration 065 does
    crm_upsert_customer: a => ({ ...CUSTOMER, name: a.p_name, tags: a.p_tags ?? ['VIP'] }),
    crm_list_customers: () => [CUSTOMER],
    update_queue_status: a => { state.queue = state.queue.filter(q => q.order_id !== a.p_order_id || a.p_status !== 'collected').map(q => q.order_id === a.p_order_id ? { ...q, queue_status: a.p_status } : q); return null },
    void_order_with_approval: a => { if (a.p_manager_pin !== '1234') return { ok: false }; state.orders = state.orders.map(o => o.id === a.p_order_id ? { ...o, status: 'void', void_reason: a.p_reason } : o); return { ok: true } },
    checkout_order: a => {
      const n = a.p_queue_number ?? ++state.n, oid = id('9', state.orders.length + 1)
      const lines = a.p_cart.map(l => ({ name: RECIPES.find(r => r.id === l.recipe_id).product_name, qty: l.qty, note: l.customization }))
      state.orders = [{ id: oid, queue_number: n, status: a.p_is_test ? 'test' : 'paid', total_lak: a.p_expected_total, payment_method: a.p_payment_method, customer_name: a.p_customer_name, table_number: a.p_table_number, receipt_number: String(n), discount_amount: a.p_discount_lak, void_reason: null, staff_note: a.p_staff_note, created_at_vt: now(), items: lines }, ...state.orders]
      state.queue = [...state.queue, { order_id: oid, queue_number: n, queue_status: 'waiting', staff_note: a.p_staff_note, summary: lines.map(l => `${l.qty}× ${l.name}`).join(', ') }]
      const paid = a.p_payment_method === 'cash' ? a.p_amount_received : a.p_payment_method === 'split' ? a.p_split_cash + a.p_split_transfer : a.p_expected_total
      return { queue_number: n, change_lak: paid - a.p_expected_total, discount_lak: a.p_discount_lak, stock_warnings: [] }
    },
  }
  const intercept = async (u, q) => {
    if (!u.pathname.startsWith('/rest/v1/')) return null
    const name = u.pathname.slice('/rest/v1/'.length), method = q.method()
    if (state.down) return { status: 503, body: { message: 'down' } }
    if (name.startsWith('rpc/')) {
      const fn = name.slice(4), args = q.postDataJSON() ?? {}
      state.rpc.push({ fn, args })
      if (state.hang[fn]) return 'hang'
      await state.hold[fn]
      if (!RPC[fn]) { state.unknown.push(fn); return { status: 404, body: { code: 'PGRST202', message: `no stub for ${fn}` } } }
      if (state.refuse?.[fn]) return { status: 400, body: { code: 'P0001', message: state.refuse[fn] } }
      return { status: 200, body: RPC[fn](args) }
    }
    if (name === 'held_orders') {
      if (method === 'POST' && state.held.some(h => h.id === q.postDataJSON().id)) return { status: 409, body: { code: '23505', message: 'duplicate key value violates unique constraint "held_orders_pkey"' } }
      if (method === 'POST') { const row = { id: id('8', state.writes.length + 1), created_at: now(), expires_at: new Date(Date.now() + 144e5).toISOString(), note: null, ...q.postDataJSON() }; state.writes.push({ insert: row }); state.held.unshift(row); return { status: 201, body: [row] } }
      if (method === 'DELETE') { const gone = u.searchParams.get('id').slice(3), rows = state.held.filter(h => h.id === gone); state.writes.push({ delete: gone }); state.held = state.held.filter(h => h.id !== gone); return { status: 200, body: rows } }
      const after = u.searchParams.get('expires_at')?.replace(/^gt\./, '')
      return { status: 200, body: state.held.filter(h => !after || h.expires_at > after) }
    }
    if (name === 'employee_shifts' && state.noShifts) return { status: 503, body: { message: 'no answer' } }
    await state.hold[name]
    if (method !== 'GET') { state.writes.push({ [method]: name }); return { status: 201, body: [] } }
    const rows = { recipes: RECIPES, categories: CATEGORIES, shop_users: [{ shop_id: SHOP, role, user_id: USER.id }], shops: [{ id: SHOP, extra_shot_price_lak: 8000 }], loyalty_settings: [], employee_shifts: [] }[name]
    if (!rows) { state.unknown.push(name); return { status: 404, body: { message: `no stub for ${name}` } } }
    return { status: 200, body: (q.headers().accept ?? '').includes('pgrst.object') ? rows[0] ?? null : rows }
  }
  const employee = { id: id('f', 1), name: 'พนักงานขาย', role, shiftId: id('f', 9), clockedInAt: opts.clockedInAt ?? now(), shopId: SHOP }
  const x = await openContext(browser, { size, touch, serviceWorkers: opts.serviceWorkers, signedIn: USER, intercept, storage: { ...(look ? { pos_look: look } : {}), alan_lang: lang, pos_auto_print: 'false', ...(clockedIn ? { alan_active_employee: JSON.stringify(employee) } : {}), ...storage } })
  if (opts.init) await x.context.addInitScript(opts.init)
  x.page.setDefaultTimeout(8000)
  x.page.setDefaultNavigationTimeout(30000) // a busy computer loads slowly; that is not what these tests measure
  await oneAtATime(async () => {
    await x.page.goto(`${app}/pos`)
    if (clockedIn) await x.page.getByText(lang === 'th' ? 'ครัวซองต์' : lang === 'lo' ? 'ຄົວຊອງ' : 'Butter Croissant').first().waitFor({ timeout: 20000 })
  })
  return { ...x, state, settings }
}

// Reloads the POS with a clock the test can move, up to an hour forward. Late in the evening that hour would pass midnight
// in Laos, where the POS asks for the PIN again (a new day) and covers what the test looks at: then the shop's day starts 2 hours earlier.
export async function reloadWithClock(p) {
  const day = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' })
  const now = Date.now(), back = day(now) === day(now + 36e5) ? 0 : 72e5
  await p.evaluate(ms => {
    const until = localStorage.getItem('pos_test_mode')
    if (until) localStorage.setItem('pos_test_mode', new Date(Date.parse(until) - ms).toISOString())
  }, back)
  await p.clock.install({ time: now - back })
  await p.reload(); await p.getByText('ครัวซองต์').first().waitFor({ timeout: 20000 })
}
