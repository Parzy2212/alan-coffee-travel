'use client'

import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { supabase } from '@/lib/supabase'
import { authClient, isNotShopStaff } from '@/lib/supabase-auth'
import { MoneyInput } from '@/components/MoneyInput'
import { PinPad } from '@/components/pos/PinPad'
import { CashDrawer } from '@/components/pos/CashDrawer'
import { ActiveEmployeeBadge } from '@/components/pos/ActiveEmployeeBadge'
import { type PrintStatus, type StockWarning, OrderSuccess } from '@/components/pos/OrderSuccess'
import { KeyboardShortcuts } from '@/components/pos/KeyboardShortcuts'
import { CustomerSelector } from '@/components/pos/CustomerSelector'
import { SelectedCustomerChip } from '@/components/pos/SelectedCustomerChip'
import { SyncStatus } from '@/components/SyncStatus'
import { TestModeBanner, TestModePinDialog } from '@/components/pos/TestModeBanner'
import { type LoyaltySettings, type PosCustomer, findCustomerById, getLoyaltySettings } from '@/lib/customers'
import { computeVipDiscount, getVipDiscountPct, TIER_META } from '@/lib/loyalty'
import { DEFAULT_DISCOUNT_ROUND_STEP, parseDiscountRoundStep, roundedDiscount, discountCap } from '@/lib/discount-rounding'
import { replayQueue } from '@/lib/offline-queue'
import { StuckBillsBanner } from '@/components/pos/StuckBillsBanner'
import { useNetworkStatus } from '@/lib/network-status'
import { useTestMode, type TestModeStartResult } from '@/lib/test-mode'
import { getPinnedRecipes, togglePinnedRecipe } from '@/lib/user-preferences'
import { useActiveEmployee } from '@/lib/use-active-employee'
import { useLang, type Lang } from '@/contexts/LanguageContext'
import { LanguageSwitcher } from '@/components/pos/LanguageSwitcher'
import { AppNav } from '@/components/AppNav'
import { formatSecondary } from '@/lib/currency'
import { effectivePrintLang, hasDismissedFallbackWarning, saveForReprint, printReceipt as thermalPrint, isAutoPrintOn, getSavedReceipt, dismissFallbackWarning } from '@/lib/thermal-printer'
import { applyShopSettingsToDevice } from '@/lib/shop-device-settings'
import { NETWORK_TIMEOUT_MS, offlineCheckoutArgs, MENU_CACHE_KEY, refreshCartItem, lineUnitPrice, cartKeyOf, pickVariant, queueError, heldError, serverNotReached, HELD_PRACTICE, sweetnessCode, BLACK, GOLD, RED, fmtLak, DISCOUNT_PRESETS } from '@/components/pos/terminal/helpers'
import type { Recipe, Category, CartItem, SuccessData, PosSettings, DiscountKey, QueueEntry, TodayOrder, HeldBill, HeldOrder, BeforeInstallPromptEvent, MenuVariant, PopupLine, PaymentMethod, QueueAction } from '@/components/pos/terminal/types'
import { CustomPopup } from '@/components/pos/terminal/CustomPopup'
import { ChargePopup } from '@/components/pos/terminal/ChargePopup'
import { SettingsPopup } from '@/components/pos/terminal/SettingsPopup'
import { HoldModal } from '@/components/pos/terminal/HoldModal'
import { HeldOrdersModal } from '@/components/pos/terminal/HeldOrdersModal'
import { OrdersDrawer } from '@/components/pos/terminal/OrdersDrawer'
import { PosClockDisplay } from '@/components/pos/terminal/PosClockDisplay'
import { PrintFallbackToast } from '@/components/pos/terminal/PrintFallbackToast'
import { MenuCard } from '@/components/pos/terminal/MenuCard'
import { EmptyCartState, CartItemCard } from '@/components/pos/terminal/CartItemCard'
import { useRetryWhile } from '@/components/pos/terminal/useRetryWhile'
import { useSettled } from '@/components/pos/terminal/useSettled'
import { stillRefused, type RefusedPrices } from '@/components/pos/terminal/refused-prices'
import { usePosLook, useTouchDevice } from '@/components/pos/look/use-pos-look'
import { ExplainMode, ExplainSwitch, explained } from '@/components/pos/look/ExplainMode'
import { TopBar } from '@/components/pos/look/TopBar'
import { NewAppMenu } from '@/components/pos/look/NewAppMenu'
import { NewPrintFallback, NewTestBanner } from '@/components/pos/look/Strips'
import { MenuPanel } from '@/components/pos/look/MenuPanel'
import { BillPanel } from '@/components/pos/look/BillPanel'
import { NewCustomPopup } from '@/components/pos/look/NewCustomPopup'
import { NewChargePopup } from '@/components/pos/look/NewChargePopup'
import { NewOrderSuccess } from '@/components/pos/look/NewOrderSuccess'
import { NewPinPad } from '@/components/pos/look/NewPinPad'
import { NewHeldOrdersModal, NewHoldModal } from '@/components/pos/look/NewHeldBills'
import { NewOrdersDrawer } from '@/components/pos/look/NewOrdersDrawer'
import { NewTestPin } from '@/components/pos/look/NewTestPin'
import { NewShortcuts } from '@/components/pos/look/NewShortcuts'
import { NewSettingsPopup } from '@/components/pos/look/NewSettingsPopup'
import { PrintError, printErrorText } from '@/lib/print/print-error'
import { ReportProblem } from '@/components/pos/look/ReportProblem'
import { useOneTap } from '@/components/pos/look/use-one-tap'
import { sendWaitingReports } from '@/lib/pos-report'
import { msg, say, saidOf, t, type Msg } from '@/lib/pos-i18n'
import { useBackCloses } from '@/lib/back-key'
import { NewStuckBills } from '@/components/pos/look/NewStuckBills'
import { OvernightDialog } from '@/components/pos/look/OvernightDialog'
import { PracticeEnded } from '@/components/pos/look/PracticeEnded'
import { savePaySetup } from '@/lib/pay-setup'
import { forgetHeld, heldIsGone, heldListCopy, keepHeldList, rememberHeld, unsureHeld } from '@/components/pos/terminal/lost-held'
import { NO_EXTRAS, readExtras, saveBill, type BillExtras } from '@/components/pos/terminal/bill-extras'
import { thisVisit, whileBillMoves } from '@/components/pos/terminal/useOneTab'
import { markBill } from '@/components/pos/terminal/bill-mark'
import { useOvernight } from '@/components/pos/terminal/useOvernight'
import { NewCashDrawer } from '@/components/pos/look/NewCashDrawer'
import { NewCustomerSelector } from '@/components/pos/look/NewCustomerSelector'
import lookCss from '@/app/pos/look.module.css'

// The two looks of the same popups. All state and every action stay in POSClient and the shared hooks.
const CLASSIC = { Option: CustomPopup, Charge: ChargePopup, Success: OrderSuccess, Pin: PinPad, Held: HeldOrdersModal, Hold: HoldModal, Drawer: OrdersDrawer, Customer: CustomerSelector, Shift: CashDrawer, TestPin: TestModePinDialog, Shortcuts: KeyboardShortcuts, Stuck: StuckBillsBanner, Settings: SettingsPopup, Practice: TestModeBanner, PrintLang: PrintFallbackToast }
const NEW: typeof CLASSIC = { Option: NewCustomPopup, Charge: NewChargePopup, Success: NewOrderSuccess, Pin: NewPinPad, Held: NewHeldOrdersModal, Hold: NewHoldModal, Drawer: NewOrdersDrawer, Customer: NewCustomerSelector, Shift: NewCashDrawer, TestPin: NewTestPin, Shortcuts: NewShortcuts, Stuck: NewStuckBills, Settings: NewSettingsPopup, Practice: NewTestBanner, PrintLang: NewPrintFallback }

export default function POSClient() {
  const { employee: activeEmployee, ready: employeeReady, clockIn, clockOut } = useActiveEmployee()
  const [showAppMenu, setShowAppMenu] = useState(false)
  const [heldErr,     setHeldErr]     = useState<Msg | null>(null)
  const [heldLoadErr, setHeldLoadErr] = useState<Msg | null>(null)
  const [holdSaving,  setHoldSaving]  = useState(false)
  const [queueErr,    setQueueErr]    = useState<Msg | null>(null)
  const [queueLoadErr,  setQueueLoadErr]  = useState<Msg | null>(null)
  const [ordersLoadErr, setOrdersLoadErr] = useState<Msg | null>(null)
  const resumingRef = useRef(false)
  // A tablet left signed in overnight never shows the PIN pad again, so yesterday's shift would
  // stay open for days. Ask for the PIN again on a new day; PinPad then closes the old shift.
  useEffect(() => {
    if (!activeEmployee) return
    const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' })
    const check = async () => {
      if (day(new Date(activeEmployee.clockedInAt)) === day(new Date())) return
      // only when the server answers: the PIN pad needs the internet, and a shop that opens
      // without it must still be able to sell
      const { error } = await authClient.from('employee_shifts').select('id').limit(1).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
      if (!error) clockOut()
    }
    void check()
    const timer = setInterval(check, 60000)
    return () => clearInterval(timer)
  }, [activeEmployee, clockOut])

  const canOpenAppMenu = activeEmployee?.role === 'manager' || activeEmployee?.role === 'owner'
  const appMenuBtnRef = useRef<HTMLButtonElement>(null)
  const appMenuCloseRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (!canOpenAppMenu) setShowAppMenu(false) }, [canOpenAppMenu])
  useEffect(() => {
    if (showAppMenu) appMenuCloseRef.current?.focus()
  }, [showAppMenu])
  const closeAppMenu = useCallback(() => { setShowAppMenu(false); appMenuBtnRef.current?.focus() }, [])
  const [shopId,       setShopId]       = useState<string | null>(null)
  const [loyalty,      setLoyalty]      = useState<LoyaltySettings | null>(null)
  const [mounted,      setMounted]      = useState(false)
  const [recipes,      setRecipes]      = useState<Recipe[]>([])
  const [categories,   setCategories]   = useState<Category[]>([])
  const [loading,      setLoading]      = useState(true)
  const [menuNote,     setMenuNote]     = useState<Msg | null>(null)
  const menuSeq = useRef(0)
  // items of a bill the server refused for its prices, until the new menu is here. Without internet such a bill would be
  // kept on this device and refused again after the customer paid.
  // Kept on this device like the bill itself: a reload brings back the same bill at the same refused prices.
  const [refused, setRefused] = useState<RefusedPrices | null>(null)
  const [cart,         setCart]         = useState<CartItem[]>([])
  const [pinnedIds,    setPinnedIds]    = useState<string[]>(() => getPinnedRecipes())
  const [confirmClear,  setConfirmClear]  = useState(false)
  // a line taken off can be put back until the bill changes in any other way (`after` is then no longer the cart)
  // `restore`: brings back the discount, customer and table that went with the last line
  const [takenOff, setTakenOff] = useState<{ line: CartItem; before: CartItem[]; after: CartItem[]; restore?: () => void } | null>(null)
  const [activeL1,     setActiveL1]     = useState<string>('All')
  const [activeL2,     setActiveL2]     = useState<string | null>(null)

  const [successData,  setSuccessData]  = useState<SuccessData | null>(null)
  const [posSettings,  setPosSettings]  = useState<PosSettings>({ shop_name: '', vat_percent: 0, discount_round_step: DEFAULT_DISCOUNT_ROUND_STEP, qr_payment_number: '', shop_line: '', shop_facebook: '', shop_address: '', shop_phone: '', receipt_footer: '' })
  const [pendingRecipe, setPendingRecipe] = useState<Recipe | null>(null)
  const [extraShotPrice, setExtraShotPrice] = useState<number | null>(null)
  const [shotNote, setShotNote] = useState<Msg | null>(null)
  const [categoriesFailed, setCategoriesFailed] = useState(false)
  const [editingCartKey, setEditingCartKey] = useState<string | null>(null)
  const [discountPreset,      setDiscountPreset]      = useState<DiscountKey | ''>('')
  const [discountOtherAmt,    setDiscountOtherAmt]    = useState('')
  const [discountOtherReason, setDiscountOtherReason] = useState('')
  const [searchQuery,    setSearchQuery]    = useState('')
  const [queueEntries,  setQueueEntries] = useState<QueueEntry[]>([])
  const [todayOrders,   setTodayOrders]  = useState<TodayOrder[]>([])
  const [showCharge,     setShowCharge]    = useState(false)
  const [showSettings,   setShowSettings]  = useState(false)
  const [showShiftClose, setShowShiftClose] = useState(false)
  // 'known': raised from what this device knew. 'refused': the server has just refused a bill
  const [showOvernight, setShowOvernight] = useState<false | 'known' | 'refused'>(false)
  const [heldOrders,          setHeldOrders]          = useState<HeldOrder[]>([])
  const [showHoldModal,       setShowHoldModal]        = useState(false)
  const [showDrawer,          setShowDrawer]           = useState(false)
  const [showHeldModal,       setShowHeldModal]        = useState(false)
  const [resumingId,          setResumingId]           = useState<string | null>(null)
  const [showShortcuts,       setShowShortcuts]        = useState(false)
  const [showOrderSuccess,    setShowOrderSuccess]     = useState(false)
  const [printStatus,         setPrintStatus]          = useState<PrintStatus>('off')
  const [printError,          setPrintError]           = useState('')
  const [selectedCustomer,    setSelectedCustomer]     = useState<PosCustomer | null>(null)
  const [table,               setTable]                = useState('')
  const [guestName,           setGuestName]            = useState('')
  // all that belongs to the bill besides its items: kept, emptied and brought back together
  const extras = useMemo<BillExtras>(() => ({
    discount: discountPreset ? { preset: discountPreset, amount: discountOtherAmt, reason: discountOtherReason } : null,
    member: selectedCustomer, table, guestName,
  }), [discountPreset, discountOtherAmt, discountOtherReason, selectedCustomer, table, guestName])
  const putExtras = useCallback((x: BillExtras) => {
    setDiscountPreset(x.discount?.preset ?? '')
    setDiscountOtherAmt(x.discount?.amount ?? '')
    setDiscountOtherReason(x.discount?.reason ?? '')
    setSelectedCustomer(x.member)
    setTable(x.table)
    setGuestName(x.guestName)
  }, [])
  const [showCustomerSelector, setShowCustomerSelector] = useState(false)
  const printFnRef = useRef<(() => Promise<void>) | null>(null)
  const online = useNetworkStatus()
  const { enabled: testMode, until: testUntil, start: openPractice, stop: closePractice, off: startRealSales, ended: practiceEnded, expire: practiceOver } = useTestMode(shopId)
  const [showTestPin, setShowTestPin] = useState(false)
  // for replies that come in after practice mode may have ended
  const practiceNow = useRef(false)
  useEffect(() => { practiceNow.current = testMode }, [testMode])
  const [showReport, setShowReport] = useState(false)
  // putting a line back moves the discount buttons under the finger, as a window that closes does
  const [putBacks, setPutBacks] = useState(0)
  useOneTap(`${showReport} ${showDrawer} ${putBacks}`)
  const { lang } = useLang()
  const said = (m: Msg | null) => m && say(m, lang)
  const [pwaPrompt,         setPwaPrompt]         = useState<BeforeInstallPromptEvent | null>(null)
  const [printFallbackLang, setPrintFallbackLang] = useState<'lo' | 'th' | null>(null)

  useEffect(() => {
    function onPrompt(e: Event) { e.preventDefault(); setPwaPrompt(e as BeforeInstallPromptEvent) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])
  const searchInputRef = useRef<HTMLInputElement>(null)

  // The VIP % the owner saved (the database caps discounts with the same values, 070).
  // A copy is kept on the device for offline sales; without one the defaults are used, and a
  // discount the database then finds too high asks for the manager PIN as usual.
  useEffect(() => {
    if (!shopId) return
    const key = `pos_loyalty:${shopId}`
    let cached: string | null = null
    try { cached = localStorage.getItem(key) } catch { /* storage blocked */ }
    if (cached) {
      try {
        const saved = JSON.parse(cached) as LoyaltySettings
        setLoyalty(l => l ?? saved)
      } catch (e) { console.warn('[POS] saved VIP settings unreadable, using defaults until loaded:', e) }
    }
    getLoyaltySettings(shopId).then(
      data => {
        setLoyalty(data)
        try { if (data) localStorage.setItem(key, JSON.stringify(data)); else localStorage.removeItem(key) } catch { /* storage blocked */ }
      },
      (e: Error) => console.warn('[POS] VIP settings not loaded, using the saved copy or defaults:', e.message),
    )
  }, [shopId])

  // Load shopId via auth client (needed for PIN verification and checkout).
  // Offline, the last known id is used, so a POS reloaded without internet can still take sales. Wi-Fi without
  // internet still counts as online for the browser, so it is also used when the server has not answered in time.
  useEffect(() => {
    const takeSavedShop = () => {
      try { const cached = localStorage.getItem('pos_shop_id'); if (cached) setShopId(s => s ?? cached) } catch { /* storage blocked */ }
    }
    if (!navigator.onLine) takeSavedShop()
    const waiting = setTimeout(takeSavedShop, NETWORK_TIMEOUT_MS)
    authClient.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      authClient.from('shop_users').select('shop_id').eq('user_id', user.id).maybeSingle()
        .then(({ data, error }) => {
          if (!error) clearTimeout(waiting)
          if (!data?.shop_id) return
          setShopId(data.shop_id as string)
          try { localStorage.setItem('pos_shop_id', data.shop_id as string) } catch { /* storage blocked */ }
        })
    })
    return () => clearTimeout(waiting)
  }, [])

  // Load cart from localStorage after mount (avoids SSR hydration mismatch)
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('pos_cart') ?? '[]') as CartItem[]
      setCart(saved)
      // without items they are left over from a bill that is gone, not the next guest's
      if (saved.length > 0) putExtras(readExtras())
      setRefused(JSON.parse(localStorage.getItem('pos_refused_prices') ?? 'null') as RefusedPrices | null)
    } catch { /* ignore */ }
    setHeldOrders(heldListCopy())
    setMounted(true)
    // Shop settings for receipts come from ตั้งค่าร้าน. The last good copy is kept on this device
    // so a POS that starts offline (or sells before the request returns) still prints them.
    try {
      const cached = localStorage.getItem('pos_site_settings_cache')
      if (cached) setPosSettings(s => ({ ...s, ...JSON.parse(cached) }))
    } catch { /* no cache */ }
    supabase.rpc('get_site_settings').then(({ data }) => {
      if (data) {
        const next = {
          shop_name:         (data.shop_name as string)         || '',
          vat_percent:       parseFloat((data.vat_percent as string) || '0') || 0,
          discount_round_step: parseDiscountRoundStep(data.discount_round_step),
          qr_payment_number: (data.qr_payment_number as string) || '',
          shop_line:         (data.shop_line as string)         || '',
          shop_facebook:     (data.shop_facebook as string)     || '',
          shop_address:      (data.shop_address as string)      || '',
          shop_phone:        (data.shop_phone as string)        || '',
          receipt_footer:    (data.receipt_footer as string)    || '',
        }
        setPosSettings(next)
        try { localStorage.setItem('pos_site_settings_cache', JSON.stringify(next)) } catch { /* ignore */ }
        savePaySetup(data)
        applyShopSettingsToDevice(data as Record<string, unknown>)
      }
    })
  }, [putExtras])

  // Persist the bill to localStorage
  useEffect(() => {
    if (!mounted) return
    try { saveBill(cart, extras); void markBill() } catch (e) { console.warn('[POS] the bill is not kept on this device', e) }
  }, [cart, extras, mounted])
  useEffect(() => {
    if (!mounted) return
    try { localStorage.setItem('pos_refused_prices', JSON.stringify(refused)) } catch { /* storage blocked: the bill is not kept either */ }
  }, [refused, mounted])


  // unsent bills live only on this device: ask the browser not to clear them when the disk is nearly full
  useEffect(() => {
    navigator.storage?.persist?.().then(
      kept => { if (!kept) console.warn('[POS] the browser may clear the storage of this device') },
      e => console.warn('[POS] storage.persist failed:', e))
  }, [])

  // Replay offline queue when back online or SW triggers it
  useEffect(() => {
    if (!online || !shopId) return
    let running = false
    const replay = () => {
      if (running) return
      running = true
      replayQueue(async (payload, order) => {
        const { error, status } = await authClient.rpc('checkout_order', offlineCheckoutArgs(payload, order, shopId)).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
        if (!error) return 'ok'
        // A Postgres error code means the database read the bill and refused it: sending again cannot
        // work (some refusals come back as HTTP 500, so the status is no guide). Connection, overload,
        // read-only, lock, deadlock and timeout classes are temporary. No Postgres code (gateway page, captive portal,
        // PostgREST's own PGRST errors) = try later; StuckBillsBanner shows the bill if that drags on.
        // not a refusal of the bill: the device lost its sign-in (e.g. a token refresh failed); it sends by itself once signed in again
        if (isNotShopStaff(error.message)) return { retry: error.message }
        const code = (error as { code?: string }).code ?? ''
        if (code.startsWith('PGRST')) return { retry: error.message }
        const refused = /^[0-9A-Z]{5}$/.test(code) && !/^(08|25|40|53|55|57|58|XX)/.test(code) && status !== 408 && status !== 429
        return refused ? { rejected: error.message } : { retry: '' }
      }).catch(e => console.warn('[POS] offline queue replay failed:', e)).finally(() => { running = false; window.dispatchEvent(new Event('alan:queue-changed')) })
    }
    replay()
    // the browser may never fire an "online" event (see saveOffline), so also retry on a timer
    const timer = setInterval(replay, 15000)
    window.addEventListener('alan:replay-offline-queue', replay)
    return () => { clearInterval(timer); window.removeEventListener('alan:replay-offline-queue', replay) }
  }, [online, shopId])

  // Problem reports that could not be sent when they were written
  useEffect(() => {
    if (!online || !shopId) return
    void sendWaitingReports()
    const timer = setInterval(() => void sendWaitingReports(), 60000)
    return () => clearInterval(timer)
  }, [online, shopId])

  // Fetch categories
  const loadCategories = useCallback(async () => {
    const { data, error } = await supabase.from('categories').select('id, name, name_lo, parent_id, sort_order')
      .eq('is_active', true).order('sort_order').abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
    setCategoriesFailed(!!error)
    if (error) { console.warn('[POS] categories not loaded, trying again:', error.message); return }
    setCategories(data as Category[])
  }, [])
  useEffect(() => { void loadCategories() }, [loadCategories])
  useRetryWhile(categoriesFailed, loadCategories)

  // Menu: server first (so a price change shows on the next load); the copy saved on this
  // device is used only when the server can't be reached, and the screen says so.
  const loadMenu = useCallback(async () => {
    const seq = ++menuSeq.current
    const { getCached, setCache } = await import('@/lib/menu-cache')
    const showSaved = async () => {
      // v2 = menu with variants (072). A device that has only the copy saved before 072 still sells
      // offline from it, at the menu price, as before.
      const saved = (await getCached<Recipe[]>(MENU_CACHE_KEY))
        ?? await getCached<Omit<Recipe, 'variants'>[]>('pos-menu').then(old => old && { ...old, data: old.data.map(r => ({ ...r, variants: [] })) })
      if (!saved || seq !== menuSeq.current || answered) return !!saved
      // a menu already on screen is at least as new, and replacing it would touch the bill for nothing
      setRecipes(shown => shown.length > 0 ? shown : saved.data)
      const at = new Date(saved.cachedAt).toLocaleString('en-GB', { timeZone: 'Asia/Vientiane', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })
      setMenuNote(msg('menuSaved', { at }))
      setLoading(false)
      return true
    }
    // The time limit below does not cover renewing an expired sign-in, which supabase-js tries for up to 30 s
    // before it sends the request: a till opened with no internet must not stay empty that long
    let answered = false
    const waiting = setTimeout(() => { void showSaved() }, NETWORK_TIMEOUT_MS)
    const { data, error } = await authClient
      .from('recipes')
      .select('id, product_name, product_name_th, product_name_lo, category_id, price_lak, image_url, requires_customization, default_sweetness, menu_variants(id, kind, price_lak, sort_order, is_active)')
      .eq('is_active', true)
      .order('product_name')
      .abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
    clearTimeout(waiting)
    if (seq !== menuSeq.current) return
    if (!error) {
      answered = true
      type Row = Omit<Recipe, 'category' | 'variants'> & { menu_variants: (MenuVariant & { is_active: boolean })[] | null }
      const list: Recipe[] = ((data ?? []) as Row[]).map(({ menu_variants, ...r }) => ({
        ...r, category: null,
        variants: (menu_variants ?? []).filter(v => v.is_active)
          .sort((a, b) => a.sort_order - b.sort_order || a.price_lak - b.price_lak)
          .map(({ id, kind, price_lak, sort_order }) => ({ id, kind, price_lak, sort_order })),
      }))
      setRecipes(list)
      setRefused(r => stillRefused(r, { menu: false }))
      setMenuNote(null)
      setLoading(false)
      await setCache(MENU_CACHE_KEY, list)
      return
    }
    if (await showSaved() || seq !== menuSeq.current) return
    setMenuNote(msg('menuNone', { d: queueError(error) }))
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadMenu()
    const channel = authClient.channel('recipes-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recipes' }, () => { void loadMenu() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_variants' }, () => { void loadMenu() })
      .subscribe()

    return () => { authClient.removeChannel(channel) }
  }, [loadMenu])
  useRetryWhile(menuNote !== null, loadMenu)

  // Extra shot price (072): no price set = no extra shot option. The last value is kept on this
  // device so an offline POS still charges for it.
  const loadExtraShotPrice = useCallback(async () => {
    let hadSaved = false
    try {
      const saved = localStorage.getItem('pos_extra_shot_price')
      if (saved !== null) { hadSaved = true; setExtraShotPrice(saved === '' ? null : Number(saved)) }
    } catch { /* storage blocked */ }
    if (!shopId) return
    const { data, error } = await authClient.from('shops').select('extra_shot_price_lak').eq('id', shopId)
      .abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS)).maybeSingle()
    if (error) {
      setShotNote(msg(hadSaved ? 'shotSaved' : 'shotNone', { d: queueError(error) }))
      return
    }
    setShotNote(null)
    setRefused(r => stillRefused(r, { shot: false }))
    const price = data?.extra_shot_price_lak == null ? null : Number(data.extra_shot_price_lak)
    setExtraShotPrice(price)
    try { localStorage.setItem('pos_extra_shot_price', price == null ? '' : String(price)) } catch { /* storage blocked */ }
  }, [shopId])

  useEffect(() => { void loadExtraShotPrice() }, [loadExtraShotPrice])
  useRetryWhile(shotNote !== null, loadExtraShotPrice)

  // Every cart line follows the menu as loaded now (also carts and held bills saved before 072).
  // Not under an open payment: the customer pays the amount already shown, and checkout_order refuses it if the
  // price is no longer right. The bill is put right when that window closes.
  useEffect(() => {
    if (cart.length === 0 || showCharge) return
    const byId = new Map(recipes.map(r => [r.id, r]))
    setCart(prev => {
      const next = prev.map(i => refreshCartItem(i, byId.get(i.recipe.id), extraShotPrice))
      return next.some((x, n) => x !== prev[n]) ? next : prev
    })
  }, [recipes, cart, extraShotPrice, showCharge])

  // L1 / L2 categories — exclude placeholder "." entries
  const l1Categories = useMemo(() => categories.filter(c => c.parent_id === null && c.name !== '.'), [categories])
  const l2Categories = useMemo(() => {
    if (activeL1 === 'All') return []
    return categories.filter(c => c.parent_id === activeL1 && c.name !== '.')
  }, [categories, activeL1])

  function selectL1(id: string) { setActiveL1(id); setActiveL2(null) }

  const filtered = useMemo(() => {
    if (activeL1 === 'All') return recipes
    if (activeL2) return recipes.filter(r => r.category_id === activeL2)
    const getFamilyIds = (parentId: string): string[] =>
      [parentId, ...categories.filter(c => c.parent_id === parentId).flatMap(c => getFamilyIds(c.id))]
    const familyIds = getFamilyIds(activeL1)
    return recipes.filter(r => r.category_id && familyIds.includes(r.category_id))
  }, [recipes, activeL1, activeL2, categories])

  const displayRecipes = useMemo(() => {
    const base = searchQuery.trim()
      ? (() => {
          const q = searchQuery.trim().toLowerCase()
          // the whole menu: an item on sale must not look missing because another category is chosen
          return recipes.filter(r =>
            r.product_name.toLowerCase().includes(q) ||
            (r.product_name_th ?? '').toLowerCase().includes(q) ||
            (r.product_name_lo ?? '').toLowerCase().includes(q)
          )
        })()
      : filtered
    // Pinned items float to the top (stable sort)
    if (pinnedIds.length === 0 || searchQuery.trim()) return base
    return [...base].sort((a, b) => {
      const aPin = pinnedIds.includes(a.id) ? 0 : 1
      const bPin = pinnedIds.includes(b.id) ? 0 : 1
      return aPin - bPin
    })
  }, [filtered, recipes, searchQuery, pinnedIds])

  const subtotal   = cart.reduce((s, i) => s + lineUnitPrice(i) * i.qty, 0)
  const totalItems = cart.reduce((s, i) => s + i.qty, 0)

  const baseDiscountAmt = discountPreset === 'employee' ? Math.round(subtotal * 0.15)
    : discountPreset === 'promo'   ? Math.round(subtotal * 0.10)
    : discountPreset === 'regular' ? Math.round(subtotal * 0.05)
    : discountPreset === 'other'   ? (parseInt(discountOtherAmt, 10) || 0)
    : 0
  // the customer pays the amount already shown: rates that arrive late count from the next time payment is opened
  const rates = useSettled(loyalty, showCharge)
  const discountRoundStep = useSettled(parseDiscountRoundStep(posSettings.discount_round_step), showCharge)
  const vipDiscountAmt = selectedCustomer ? computeVipDiscount(subtotal, selectedCustomer.vip_tier, rates) : 0
  const discountAmt = roundedDiscount(subtotal, baseDiscountAmt + vipDiscountAmt, discountRoundStep)
  const vipPct = selectedCustomer ? getVipDiscountPct(selectedCustomer.vip_tier, rates) : 0
  const discountCapLak = discountCap(subtotal, vipPct)
  const discountLabel = discountPreset === 'employee' ? 'บัตรพนักงาน'
    : discountPreset === 'promo'   ? 'โปรโมชัน'
    : discountPreset === 'regular' ? 'ลูกค้าประจำ'
    : discountPreset === 'other'   ? (discountOtherReason || 'อื่นๆ')
    : vipDiscountAmt > 0 ? `VIP ${TIER_META[selectedCustomer!.vip_tier].label}`
    : ''
  const finalTotal = Math.max(subtotal - discountAmt, 0)

  // Cart actions
  function editCartItem(oldKey: string, line: PopupLine) {
    setCart(prev => {
      const item = prev.find(i => i.cartKey === oldKey)
      if (!item) return prev
      const newKey = cartKeyOf(item.recipe.id, line.variantId, line.customization)
      const fields = { customization: line.customization, variantId: line.variantId, sweetness: line.sweetness, extraShots: line.extraShots, unitPrice: line.unitPrice }
      const existing = prev.find(i => i.cartKey === newKey && i.cartKey !== oldKey)
      if (existing) {
        return prev
          .filter(i => i.cartKey !== oldKey)
          .map(i => i.cartKey === newKey ? { ...i, ...fields, qty: i.qty + line.qty } : i)
      }
      return prev.map(i => i.cartKey === oldKey ? { ...i, ...fields, cartKey: newKey, qty: line.qty } : i)
    })
  }

  const addToCartWithCustomization = useCallback((recipe: Recipe, line: PopupLine) => {
    const cartKey = cartKeyOf(recipe.id, line.variantId, line.customization)
    setCart(prev => {
      const existing = prev.find(i => i.cartKey === cartKey)
      if (existing) return prev.map(i => i.cartKey === cartKey ? { ...i, qty: i.qty + line.qty } : i)
      return [...prev, {
        cartKey, recipe, qty: line.qty, customization: line.customization, variantId: line.variantId,
        sweetness: line.sweetness, extraShots: line.extraShots, unitPrice: line.unitPrice,
      }]
    })
    setPendingRecipe(null)
  }, [])

  // nothing to ask = straight into the cart; hot/iced prices always ask
  const handleMenuAdd = useCallback((recipe: Recipe) => {
    if (recipe.requires_customization === false && recipe.variants.length <= 1) {
      const v = pickVariant(recipe, '')
      addToCartWithCustomization(recipe, {
        customization: '', qty: 1, variantId: v?.id ?? null, sweetness: 'normal', extraShots: 0,
        unitPrice: v?.price_lak ?? recipe.price_lak,
      })
    } else {
      setPendingRecipe(recipe)
    }
  }, [addToCartWithCustomization])

  function incrementCartItem(cartKey: string) {
    setCart(prev => prev.map(i => i.cartKey === cartKey ? { ...i, qty: i.qty + 1 } : i))
  }

  const handleMenuPin = useCallback((id: string) => {
    setPinnedIds(togglePinnedRecipe(id))
  }, [])

  function takeOff(cartKey: string) {
    const line = cart.find(i => i.cartKey === cartKey)
    if (!line) return
    const after = cart.filter(i => i !== line)
    // with the last line the guest may be gone too: discount and customer must not wait for the next one
    if (after.length === 0) emptyBill()
    setCart(after)
    setTakenOff({ line, before: cart, after, restore: after.length > 0 ? undefined : () => putExtras(extras) })
  }

  function putBack() {
    if (!takenOff) return
    setCart(takenOff.before)
    takenOff.restore?.()
    setPutBacks(n => n + 1)
  }

  function decrement(cartKey: string) {
    if (cart.find(i => i.cartKey === cartKey)?.qty === 1) return takeOff(cartKey)
    setCart(prev => prev.map(i => i.cartKey === cartKey ? { ...i, qty: i.qty - 1 } : i))
  }

  // the bill with its discount, customer and table, as after a sale
  function emptyBill() {
    setCart([])
    putExtras(NO_EXTRAS)
    try { localStorage.removeItem('pos_cart') } catch { /* ignore */ }
  }

  // windows left open during practice must not put a practice item on a real bill
  function leavePractice() {
    setPendingRecipe(null)
    setEditingCartKey(null)
    setShowCharge(false)
    startRealSales()
  }

  // Charge success handler (called from ChargePopup)
  function handleChargeSuccess(
    queueNum: number, receipt: string, change: number, method: PaymentMethod,
    customer: string, table: string, discAmt: number, received: number, discReason: string,
    receiptLang: Lang = 'en', splitTransfer = 0, stockWarnings: StockWarning[] = [], waitsHere = false,
  ) {
    const cartSnapshot = [...cart]
    const data: SuccessData = {
      queue: queueNum, receipt, change, method,
      customer, table,
      discountAmt: discAmt,
      discountReason: discReason,
      received, splitTransfer,
      cartSnapshot,
      subtotal,
      finalTotal,
      receiptLang,
      isTest: testMode,
      stockWarnings,
      waitsHere,
    }
    setSuccessData(data)
    emptyBill()
    setShowCharge(false)
    fetchTodayQueue()
    loadTodayOrders()

    // Receipt fields come from ตั้งค่าร้าน (site_settings) only, then defaults.
    const shopName   = posSettings.shop_name || 'ALAN COFFEE & TRAVEL'
    const footerText = posSettings.receipt_footer || 'Thank you for visiting'
    const phone      = posSettings.shop_phone
    const address    = posSettings.shop_address
    const printData = {
      shopName, queue: queueNum, receipt, table, customer,
      cartSnapshot, subtotal, discountAmt: discAmt,
      discountReason: discReason, finalTotal, method,
      received, change, splitTransfer, vatPct: posSettings.vat_percent,
      footerText, phone, address,
      isTest: testMode, lang: receiptLang,
      staffName: activeEmployee?.name,
      soldAt: new Date().toISOString(),
    }

    const { didFallback } = effectivePrintLang(receiptLang)
    if (didFallback && !hasDismissedFallbackWarning()) {
      setPrintFallbackLang(receiptLang as 'lo' | 'th')
    }

    saveForReprint(printData)
    printFnRef.current = () => thermalPrint(printData)
    setShowOrderSuccess(true)
    if (!isAutoPrintOn()) { setPrintStatus('off'); return }
    runPrint()
  }

  // Prints the current receipt and records the result for the success screen
  // and the settings panel's "last print" line.
  async function runPrint() {
    const print = printFnRef.current
    if (!print) return
    setPrintStatus('printing')
    setPrintError('')
    const record = (info: object) => { try { localStorage.setItem('pos_last_print_info', JSON.stringify({ time: new Date().toISOString(), ...info })) } catch { /* ignore */ } }
    try {
      await print()
      record({ result: 'success' })
      setPrintStatus('sent')
    } catch (e) {
      const msg = printErrorText(e, isNew ? lang : 'th')
      console.error('[POS] receipt print failed:', e)
      record({ result: 'error', error: msg })
      setPrintError(msg)
      setPrintStatus('error')
    }
  }

  function dismissOrderSuccess() {
    setShowOrderSuccess(false)
    setSuccessData(null)
    printFnRef.current = null
  }

  async function reprintOrder(order: TodayOrder) {
    const saved = getSavedReceipt(order.queue_number, order.total_lak)
    if (!saved) throw new PrintError('noReceiptHere')
    await thermalPrint(saved)
  }

  // ── Queue ─────────────────────────────────────────────────────────────────
  const fetchTodayQueue = useCallback(async () => {
    const { data, error } = await authClient.rpc('get_today_pos_queue')
    if (error) { setQueueLoadErr(msg('queueNotLoaded', { d: queueError(error) })); return }
    setQueueLoadErr(null)
    // ready bills wait for "ลูกค้ารับแล้ว"; keep them below the ones still to make
    const rows = (data as QueueEntry[]) ?? []
    setQueueEntries([...rows.filter(e => e.queue_status !== 'ready'), ...rows.filter(e => e.queue_status === 'ready')])
  }, [])

  const loadTodayOrders = useCallback(async () => {
    const { data, error } = await authClient.rpc('get_today_orders')
    if (error) { setOrdersLoadErr(msg('todayNotLoaded', { d: queueError(error) })); return }
    setOrdersLoadErr(null)
    setTodayOrders((data as TodayOrder[]) ?? [])
  }, [])

  // held bills need the shop account signed in on this device (076), not the public key
  const loadHeldOrders = useCallback(async () => {
    const unsureBefore = resumingRef.current ? [] : unsureHeld().map(b => b.id)
    const { data, error } = await authClient
      .from('held_orders')
      .select('*') // also past expires_at: a table that has not paid must not drop off the list
      .order('created_at', { ascending: false })
      .abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
    const listed = (rows: HeldOrder[]) => [...unsureHeld().filter(b => !rows.some(r => r.id === b.id)), ...rows]
    if (error) { setHeldLoadErr(msg('heldNotLoaded', { d: heldError(error) })); setHeldOrders(listed); return }
    const rows = (data as HeldOrder[]) ?? []
    // still on the server after the lost reply: that request never arrived, so the server's copy is the bill again
    forgetHeld(unsureBefore.filter(id => rows.some(r => r.id === id)))
    setHeldLoadErr(null)
    keepHeldList(rows)
    setHeldOrders(listed(rows))
  }, [])

  // The same bill keeps its id when holding is tried again, so it cannot be held twice. The same bill means the same
  // items and discount, not the same cart object: a menu refresh replaces that. A practice bill kept as a real one is another bill,
  // and so is whatever comes after an empty bill.
  const holdTry = useRef<{ bill: string; id: string } | null>(null)
  useEffect(() => { if (cart.length === 0) holdTry.current = null }, [cart])
  // refs, not state: a second tap must be dropped at once, not wait its turn and then do it again
  const holdingRef = useRef(false)
  async function holdCart() {
    if (cart.length === 0 || holdingRef.current) return
    holdingRef.current = true
    try { await whileBillMoves(holdNow) } finally { holdingRef.current = false }
  }
  async function holdNow(mayWrite: () => Promise<boolean>) {
    const priced: HeldBill = { discount: extras.discount, customer_id: selectedCustomer?.id ?? null }
    const bill = JSON.stringify([testMode, cart.map(i => [i.cartKey, i.qty]), priced])
    // not when this bill was sent before: that try may have arrived, so "not held" could be wrong
    if (!navigator.onLine && holdTry.current?.bill !== bill) { setHeldErr(msg('holdNoNet')); return }
    setHoldSaving(true)
    setHeldErr(null)
    if (holdTry.current?.bill !== bill) holdTry.current = { bill, id: crypto.randomUUID() }
    const { error, status } = await authClient.from('held_orders').insert({
      id:            holdTry.current.id,
      table_number:  table.trim() || null,
      customer_name: guestName.trim() || null,
      cart_items:    cart,
      bill:          priced,
      total_lak:     finalTotal,
      note:          testMode ? HELD_PRACTICE : null,
    }).abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
    if (!await mayWrite()) return
    setHoldSaving(false)
    // the id is there already: the try before this one was saved, only its answer got lost
    const saved = !error || error.code === '23505'
    if (!saved && serverNotReached(status)) { setHeldErr(msg('holdUnsure')); loadHeldOrders(); return }
    if (!saved) { setHeldErr(msg('holdFailed', { d: heldError(error) })); return }
    // practice ended meanwhile: the bill on screen is the cashier's answer now, only the held copy is practice
    if (testMode && !practiceNow.current) { setShowHoldModal(false); loadHeldOrders(); return }
    emptyBill()
    setShowHoldModal(false)
    loadHeldOrders()
  }

  const toldNoMember = useRef('')
  // Delete first and fill the cart only after, so two tablets can't both resume (and sell) one bill.
  async function resumeHeld(held: HeldOrder): Promise<boolean> {
    if (resumingRef.current) return false
    resumingRef.current = true
    let onTill = false
    try { await whileBillMoves(async mayWrite => { onTill = await resumeNow(held, mayWrite) }) } finally { resumingRef.current = false }
    return onTill
  }
  async function resumeNow(held: HeldOrder, mayWrite: () => Promise<boolean>): Promise<boolean> {
    if (cart.length > 0) { setHeldErr(msg('heldCartFull')); return false }
    // practice and real bills do not change into each other by being held
    const practice = held.note === HELD_PRACTICE
    if (practice !== testMode) { setHeldErr(msg(practice ? 'heldPractice' : 'heldReal')); return false }
    // nothing is sent, so the bill is not marked as one that may have been taken
    if (!navigator.onLine) { setHeldErr(msg('heldNotBack', { d: msg('heldNoNet') })); return false }
    setResumingId(held.id)
    setHeldErr(null)
    const unsure = unsureHeld().some(b => b.id === held.id)
    const stillHere = thisVisit()
    try {
      // before the bill is taken off the list: without the member's level it would come back at another price
      let member: PosCustomer | null = null
      const memberId = held.bill?.customer_id
      if (memberId) {
        try { member = await findCustomerById(memberId, AbortSignal.timeout(NETWORK_TIMEOUT_MS)) }
        catch (e) {
          const why = saidOf(e)
          setHeldErr(msg('heldMemberErr', { d: 'key' in why && why.key === 'errNet' ? msg('heldNoNet') : why })); return false
        }
        // no longer a customer: said first, and the second press takes the bill without the member's discount
        if (!member && toldNoMember.current !== held.id) { toldNoMember.current = held.id; setHeldErr(msg('heldNoMember')); return false }
      }
      if (!await stillHere()) return false
      const back: BillExtras = { discount: held.bill?.discount ?? null, member, table: held.table_number ?? '', guestName: held.customer_name ?? '' }
      rememberHeld(held)
      const { data, error, status } = await authClient.from('held_orders').delete().eq('id', held.id).select('id')
        .abortSignal(AbortSignal.timeout(NETWORK_TIMEOUT_MS))
      if (!await mayWrite()) return false // the kept copy stays
      if (error) {
        if (!unsure && !serverNotReached(status)) forgetHeld([held.id])
        setHeldErr(msg('heldNotBack', { d: serverNotReached(status) ? msg('heldNoNet') : heldError(error) })); return false
      }
      // the POS moved to another tab, which waits for this: the bill goes to it through the device, as every bill does.
      // Not sure who took it: the kept copy stays on the held list there
      if (!await stillHere()) {
        if (!data?.length) { if (!unsure) forgetHeld([held.id]); return false }
        try { saveBill(held.cart_items, back); heldIsGone(held.id) }
        catch (e) { console.error('[POS] the bill that came back stays on the held list', e) }
        return false
      }
      // saved before the kept copy goes, not left to the next drawing of the screen: the POS can move to another tab before that
      if (data?.length || unsure) try { saveBill(held.cart_items, back) } catch (e) { console.warn('[POS] the bill is not kept on this device', e) }
      heldIsGone(held.id)
      setHeldOrders(prev => prev.filter(b => b.id !== held.id))
      loadHeldOrders()
      // RLS refuses a delete by removing 0 rows (a viewer account), not with an error
      if (!data?.length && !unsure) { setHeldErr(msg('heldGone')); return false }
      setCart(held.cart_items)
      // also when the held bill had none: what was picked on the empty till belongs to another guest
      putExtras(back)
      if (practice && !practiceNow.current) practiceOver() // ended while waiting: ask about these items too
      // most likely taken by our own lost request, but another tablet could have: the list stays open to say so
      if (!data?.length) { setHeldErr(msg('heldUnsure')); return false }
      return true
    } finally {
      setResumingId(null)
    }
  }

  function closeShiftWindow() {
    setShowShiftClose(false)
    void refreshOvernight()
  }

  // not while a bill is on its way back: it would land on whatever was rung up in the meantime
  function closeHeld() {
    if (resumingRef.current) return
    setShowHeldModal(false)
    setHeldErr(null)
  }

  async function deleteHeld(id: string) {
    setHeldErr(null)
    const { data, error } = await authClient.from('held_orders').delete().eq('id', id).select('id')
    const unsure = unsureHeld().some(b => b.id === id)
    if (!error) { heldIsGone(id); setHeldOrders(prev => prev.filter(b => b.id !== id)) }
    if (error) setHeldErr(msg('heldNotDeleted', { d: heldError(error) }))
    else if (!data?.length && !unsure) setHeldErr(msg('heldNoDelete'))
    loadHeldOrders()
  }

  useEffect(() => { fetchTodayQueue(); loadTodayOrders(); loadHeldOrders() }, [fetchTodayQueue, loadTodayOrders, loadHeldOrders])
  // another tablet may have held or brought back a bill since
  useEffect(() => { if (showHeldModal) loadHeldOrders() }, [showHeldModal, loadHeldOrders])

  useEffect(() => {
    const ch = authClient
      .channel('pos-queue')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, () => { fetchTodayQueue(); loadTodayOrders() })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders' }, () => { fetchTodayQueue(); loadTodayOrders() })
      .subscribe()
    return () => { authClient.removeChannel(ch) }
  }, [fetchTodayQueue, loadTodayOrders])

  async function updateQueueStatus(orderId: string, status: QueueAction) {
    const { error } = await authClient.rpc('update_queue_status', { p_order_id: orderId, p_status: status })
    setQueueErr(error && msg('queueNotSet', { d: queueError(error) }))
    fetchTodayQueue()
  }

  const { mustClose, unsure, noShift, overnight, letPass, refresh: refreshOvernight } = useOvernight(shopId, online)
  // the warning can outlive the bill it stopped, so every way into the payment window checks the cart
  const openPayment = useCallback(() => { if (cart.length > 0) setShowCharge(true) }, [cart.length])
  // what the POS knew may be out of date: ask as the warning opens
  useEffect(() => { if (showOvernight === 'known') void refreshOvernight() }, [showOvernight, refreshOvernight])
  // practice bills are never held back by the drawer
  const openCharge = useCallback(() => {
    if (mustClose && !testMode) setShowOvernight('known')
    else openPayment()
  }, [mustClose, testMode, openPayment])

  // every window POSClient can open belongs in this list, or digits add items behind it
  const popup = !!pendingRecipe || !!editingCartKey || showCharge || showOrderSuccess || showHeldModal || showHoldModal || showSettings || showCustomerSelector
    || showDrawer || showShiftClose || showShortcuts || showTestPin || showReport || !!showOvernight || practiceEnded
  // shown when no employee is clocked in
  const pinPadOpen = mounted && employeeReady && !activeEmployee && !!shopId

  // not while the bill is being saved: it could be sold in the meantime, and then be both sold and held
  const closeHold = useCallback(() => { if (!holdSaving) { setShowHoldModal(false); setHeldErr(null) } }, [holdSaving])

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (showAppMenu) { if (e.key === 'Escape') setShowAppMenu(false); return }
      if (document.querySelector('[data-stuck-bills-dialog]')) return
      const tag = (e.target as HTMLElement).tagName
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'

      // nobody is clocked in: the digits belong to the PIN pad, and nothing may open behind it
      if (pinPadOpen) {
        if (e.ctrlKey && ['p', 'h', 'l'].includes(e.key)) e.preventDefault()
        return
      }

      if (e.ctrlKey && e.key === 'p') {
        e.preventDefault()
        if (cart.length > 0 && !showCharge && !showOrderSuccess && !showHoldModal)
          openCharge()
        return
      }
      if (e.ctrlKey && e.key === 'h') {
        e.preventDefault()
        if (cart.length > 0 && !showHoldModal && !showCharge && !showOrderSuccess) setShowHoldModal(true)
        return
      }
      if (e.ctrlKey && e.key === 'l') {
        e.preventDefault()
        if (!showCharge && !showOrderSuccess) setShowHeldModal(true)
        return
      }
      if (e.key === 'Escape') {
        if (showShortcuts)        { setShowShortcuts(false);        return }
        if (showCustomerSelector) { setShowCustomerSelector(false); return }
        if (showCharge)           { setShowCharge(false);           return }
        if (showHeldModal)        { closeHeld(); return }
        if (showHoldModal)        { closeHold(); return }
        if (showSettings)         { setShowSettings(false);         return }
        if (showDrawer)           { setShowDrawer(false); setQueueErr(null); return }
        return
      }
      if ((e.key === 'F1') || (e.key === '?' && !isInput)) {
        e.preventDefault()
        setShowShortcuts(v => !v)
        return
      }
      if (e.key === '/' && !isInput) {
        e.preventDefault()
        searchInputRef.current?.focus()
        return
      }

      // Solo-operator shortcuts (no modifier, no input focus, no popup open)
      // with nobody clocked in the digits are a PIN, also before the pad is there (slow internet)
      if (!isInput && !e.ctrlKey && !e.metaKey && !e.altKey && activeEmployee && !popup) {
        // Space → open payment
        if (e.key === ' ' && cart.length > 0) {
          e.preventDefault()
          openCharge()
          return
        }
        // @ → open customer selector
        if (e.key === '@') {
          e.preventDefault()
          setShowCustomerSelector(true)
          return
        }
        // 1-9 → add Nth visible recipe to cart
        if (/^[1-9]$/.test(e.key)) {
          e.preventDefault()
          const idx = Number(e.key) - 1
          const recipe = displayRecipes[idx]
          if (recipe) handleMenuAdd(recipe)
          return
        }
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [cart.length, popup, showCharge, showHeldModal, showHoldModal, showSettings, showDrawer, showShortcuts, showOrderSuccess, showCustomerSelector, openCharge, pinPadOpen, activeEmployee, displayRecipes, showAppMenu, handleMenuAdd, closeHold])

  // the phone's Back key closes the window on top; it leaves the POS only when there is no bill to lose
  useBackCloses(() => pinPadOpen || (!popup && !showAppMenu && cart.length === 0))

  const cartPayload = cart.map(item => ({
    recipe_id:      item.recipe.id,
    variant_id:     item.variantId ?? null,
    qty:            item.qty,
    unit_price_lak: lineUnitPrice(item),
    customization:  item.customization || null,
    sweetness:      item.sweetness ?? sweetnessCode(item.customization),
    extra_shots:    item.extraShots ?? 0,
    name:           item.recipe.product_name,
  }))

  const todayTotal  = todayOrders.filter(o => o.status === 'paid').reduce((s, o) => s + o.total_lak, 0)
  const todayCount  = todayOrders.filter(o => o.status === 'paid').length

  const isNew = usePosLook() === 'new'
  const Look = isNew ? NEW : CLASSIC
  const touch = useTouchDevice()
  const [explainOn, setExplainOn] = useState(false)
  const stopExplaining = useCallback(() => setExplainOn(false), [])
  // the PIN pad can come up by itself (new day, shift ended): it must take keys at once, and the
  // next person must not start in explain mode
  if (explainOn && !activeEmployee) setExplainOn(false)
  const explaining = isNew && explainOn && !!activeEmployee
  // a bill keeps its kind: neither switch may turn the items on screen into the other one
  const stopTestMode = () => {
    if (cart.length === 0) emptyBill() // a practice customer or discount
    void closePractice(cart.length > 0)
  }
  const startTestMode = async (managerPin: string): Promise<TestModeStartResult> => {
    if (cart.length > 0 || resumingRef.current) return { ok: false, error: msg('testNeedsEmpty') }
    const started = await openPractice(managerPin)
    if (started.ok) emptyBill() // a real customer or discount, and the offer to put back a real item
    return started
  }
  const toggleTestMode = () => { if (testMode) stopTestMode(); else setShowTestPin(true) }
  const installApp = async () => {
    if (!pwaPrompt) return
    await pwaPrompt.prompt()
    const { outcome } = await pwaPrompt.userChoice
    if (outcome === 'accepted') setPwaPrompt(null)
  }
  const qtyInBill = new Map<string, number>()
  for (const i of cart) qtyInBill.set(i.recipe.id, (qtyInBill.get(i.recipe.id) ?? 0) + i.qty)

  return (
    <ExplainSwitch.Provider value={{ on: explaining, toggle: () => setExplainOn(v => !v) }}>
    <div className={isNew ? `${lookCss.tokens} ${lookCss.root} ${explaining ? lookCss.explaining : ''}` : undefined} style={isNew ? undefined : {
      display: 'flex', flexDirection: 'column', height: '100dvh',
      backgroundColor: BLACK, color: '#fff',
      fontFamily: 'var(--font-body, Inter, sans-serif)', overflow: 'hidden',
    }}>

      {/* Popups */}
      {pendingRecipe && (
        <Look.Option recipe={pendingRecipe} shotPrice={extraShotPrice}
          onConfirm={line => addToCartWithCustomization(pendingRecipe, line)}
          onClose={() => setPendingRecipe(null)} />
      )}

      {editingCartKey && (() => {
        const editItem = cart.find(i => i.cartKey === editingCartKey)
        if (!editItem) return null
        return (
          <Look.Option recipe={editItem.recipe} shotPrice={extraShotPrice}
            initialCustomization={editItem.customization}
            initialQty={editItem.qty}
            initialVariantId={editItem.variantId}
            initialShots={editItem.extraShots}
            onConfirm={line => { editCartItem(editingCartKey, line); setEditingCartKey(null) }}
            onClose={() => setEditingCartKey(null)} />
        )
      })()}

      {showCharge && !practiceEnded && (
        <Look.Charge subtotal={subtotal} cartPayload={cartPayload}
          discount={String(discountAmt)} discountReason={discountLabel}
          discountCapLak={discountCapLak} vipPct={vipPct}
          activeEmployeeId={activeEmployee?.id ?? null}
          shopId={shopId}
          selectedCustomer={selectedCustomer}
          table={table} setTable={setTable} customer={guestName} setCustomer={setGuestName}
          isTestMode={testMode}
          online={online}
          onTestModeOff={practiceOver}
          onOvernight={() => { void refreshOvernight(); setShowOvernight('refused') }}
          onPriceChanged={() => { setRefused({ items: cart.map(i => i.recipe.id), menu: true, shot: true }); void loadMenu(); void loadExtraShotPrice() }}
          pricesOutdated={cart.some(i => refused?.items.includes(i.recipe.id))}
          defaultLang={lang}
          onSuccess={handleChargeSuccess} onClose={() => setShowCharge(false)} />
      )}

      {/* classic windows inside the new look keep the white text they are drawn for */}
      <div className={lookCss.classicInk}>
      {showSettings && <Look.Settings onClose={() => setShowSettings(false)} shop={{
        shopName: posSettings.shop_name, footerText: posSettings.receipt_footer,
        phone: posSettings.shop_phone, address: posSettings.shop_address,
      }} />}
      {showCustomerSelector && (
        <Look.Customer
          shopId={shopId}
          onSelect={c => {
            setSelectedCustomer(c); setShowCustomerSelector(false)
            if (cart.length === 0) setTakenOff(null) // the next guest: that line was someone else's
          }}
          onClose={() => setShowCustomerSelector(false)}
        />
      )}
      {showShiftClose && <Look.Shift shopId={shopId} onClose={closeShiftWindow}
        held={{ bills: heldOrders, unread: !!heldLoadErr, reload: loadHeldOrders, onShow: () => { closeShiftWindow(); setShowHeldModal(true) } }} />}
      {showShortcuts && <Look.Shortcuts onClose={() => setShowShortcuts(false)} />}
      {showTestPin && <Look.TestPin onStart={startTestMode} onClose={() => setShowTestPin(false)} />}
      </div>
      {practiceEnded && !pinPadOpen && (
        <div className={isNew ? undefined : lookCss.tokens}>
          <PracticeEnded hasBill={cart.length > 0}
            onClearBill={() => { emptyBill(); leavePractice() }} onKeepBill={leavePractice} />
        </div>
      )}
      {showOvernight && shopId && (
        <div className={isNew ? undefined : lookCss.tokens}>
          {/* only the warning goes by itself. Not after a refusal: the payment window behind that one would take
              keys meant for the PIN box as money received */}
          <OvernightDialog shopId={shopId} overnight={overnight} moot={showOvernight === 'known' && !mustClose}
            onCloseShift={() => { setShowOvernight(false); setShowCharge(false); setShowShiftClose(true) }}
            onSkipped={by => { letPass(by); setShowOvernight(false); openPayment() }}
            onClose={() => setShowOvernight(false)} />
        </div>
      )}
      {showReport && (
        <div className={isNew ? undefined : lookCss.tokens}>
          <ReportProblem shopId={shopId} employeeId={activeEmployee?.id ?? null} look={isNew ? 'new' : 'classic'}
            lastQueue={todayOrders[0]?.queue_number ?? null} onClose={() => setShowReport(false)} />
        </div>
      )}
      {showHoldModal && (
        <Look.Hold table={table} setTable={setTable} name={guestName} setName={setGuestName} onConfirm={holdCart} onClose={closeHold} saving={holdSaving} error={said(heldErr)} />
      )}
      {showHeldModal && (
        <Look.Held
          heldOrders={heldOrders}
          onResume={resumeHeld}
          onDelete={deleteHeld}
          onClose={closeHeld}
          onSold={() => { closeHeld(); setShowDrawer(true) }}
          resumingId={resumingId}
          error={said(heldErr)}
          loadError={said(heldLoadErr)}
        />
      )}
      <Look.Drawer
        open={showDrawer}
        onClose={() => { setShowDrawer(false); setQueueErr(null) }}
        queueEntries={queueEntries}
        todayOrders={todayOrders}
        todayTotal={todayTotal}
        todayCount={todayCount}
        shopId={shopId}
        onUpdateQueue={updateQueueStatus}
        queueError={said(queueErr)}
        loadErrors={[queueLoadErr, ordersLoadErr].filter(m => m !== null).map(m => say(m, lang))}
        onVoided={() => { fetchTodayQueue(); loadTodayOrders() }}
        onReprint={reprintOrder}
      />
      {showAppMenu && canOpenAppMenu && (isNew ? <NewAppMenu onClose={closeAppMenu} /> : (
        <div onClick={closeAppMenu} style={{ position: 'fixed', inset: 0, zIndex: 400, backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <div role="dialog" aria-modal="true" aria-label="เมนูหลัก" onClick={e => e.stopPropagation()} style={{
            position: 'absolute', top: 0, bottom: 0, left: 0, width: 260, maxWidth: '85vw',
            backgroundColor: '#111', borderRight: '1px solid rgba(255,255,255,0.08)', overflowY: 'auto', padding: '16px 0 24px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px 12px' }}>
              <span style={{ fontWeight: 700, fontSize: 16, color: '#fff' }}>เมนูหลัก</span>
              <button ref={appMenuCloseRef} onClick={closeAppMenu} aria-label="ปิดเมนู" style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.5)', fontSize: 20, cursor: 'pointer' }}>×</button>
            </div>
            <AppNav />
          </div>
        </div>
      ))}

      {/* ── Order success celebration ── */}
      {showOrderSuccess && successData && (
        <Look.Success
          queue={successData.queue}
          total={successData.finalTotal}
          change={successData.change}
          splitParts={successData.method === 'split' ? { cash: successData.received, transfer: successData.splitTransfer } : undefined}
          onDismiss={dismissOrderSuccess}
          printStatus={printStatus}
          printError={printError}
          onRetryPrint={runPrint}
          stockWarnings={successData.stockWarnings}
          waitsHere={successData.waitsHere}
        />
      )}

      {/* ── PIN PAD OVERLAY */}
      {pinPadOpen && shopId && (
        <Look.Pin shopId={shopId} onClockIn={clockIn} />
      )}

      {/* ── TOP BAR */}
      {isNew ? (
        <TopBar searchInputRef={searchInputRef} searchQuery={searchQuery} setSearchQuery={setSearchQuery}
          queueCount={queueEntries.length} todayCount={todayCount} heldCount={heldOrders.length}
          onQueue={() => setShowDrawer(true)} onHeld={() => setShowHeldModal(true)} onShift={() => setShowShiftClose(true)}
          employee={activeEmployee} onClockOut={clockOut} testMode={testMode} onTestMode={toggleTestMode}
          onSettings={() => setShowSettings(true)} onShortcuts={() => setShowShortcuts(true)} onReport={() => setShowReport(true)}
          onInstall={pwaPrompt ? () => void installApp() : null}
          onAppMenu={canOpenAppMenu ? () => setShowAppMenu(true) : null} moreBtnRef={appMenuBtnRef}
          explaining={explaining} onExplain={() => setExplainOn(v => !v)} />
      ) : (
      <header style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 20px', height: 56,
        backgroundColor: '#111', borderBottom: '1px solid rgba(255,255,255,0.08)', flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {canOpenAppMenu && (
            <button ref={appMenuBtnRef} onClick={() => setShowAppMenu(true)} aria-label="เมนูหลัก" title="เมนูหลัก" aria-haspopup="dialog" aria-expanded={showAppMenu} style={{
              width: 34, height: 34, borderRadius: 8, border: '1px solid rgba(255,255,255,0.12)',
              backgroundColor: 'transparent', color: 'rgba(255,255,255,0.7)', fontSize: 16, cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>☰</button>
          )}
          <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 17, color: '#fff', letterSpacing: '-0.5px' }}>ALAN</span>
          <span style={{ width: 4, height: 4, borderRadius: '50%', backgroundColor: GOLD }} />
          <span style={{ color: 'rgba(255,255,255,0.35)', fontSize: 11, letterSpacing: '2.5px', textTransform: 'uppercase' }}>Cafe OS</span>
          <span style={{ color: 'rgba(255,255,255,0.2)', fontSize: 11 }}>·</span>
          <PosClockDisplay />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <SyncStatus />
          <button onClick={() => setShowHeldModal(true)} style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '0 14px', height: 36, borderRadius: 8,
            border: `1px solid ${heldOrders.length > 0 ? GOLD + '55' : 'rgba(255,255,255,0.1)'}`,
            backgroundColor: heldOrders.length > 0 ? `${GOLD}15` : 'rgba(255,255,255,0.04)',
            color: heldOrders.length > 0 ? GOLD : 'rgba(255,255,255,0.35)',
            fontSize: 13, fontWeight: 700, cursor: 'pointer',
          }}>
            📋 พัก
            {heldOrders.length > 0 && (
              <span style={{ backgroundColor: GOLD, color: BLACK, borderRadius: 999, padding: '1px 7px', fontSize: 11, fontWeight: 800 }}>
                {heldOrders.length}
              </span>
            )}
          </button>
          <button onClick={() => setShowDrawer(true)} style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '0 14px', height: 36, borderRadius: 8,
            border: `1px solid ${queueEntries.length > 0 ? GOLD + '44' : 'rgba(255,255,255,0.1)'}`,
            backgroundColor: 'rgba(255,255,255,0.04)',
            color: queueEntries.length > 0 ? GOLD : 'rgba(255,255,255,0.4)',
            fontSize: 13, fontWeight: 600, cursor: 'pointer',
          }}>
            คิว & ออเดอร์
            {(queueEntries.length > 0 || todayCount > 0) && (
              <span style={{ backgroundColor: `${GOLD}22`, color: GOLD, borderRadius: 999, padding: '1px 7px', fontSize: 11, fontWeight: 800 }}>
                {queueEntries.length > 0 ? queueEntries.length : todayCount}
              </span>
            )}
          </button>
          {activeEmployee && (
            <ActiveEmployeeBadge employee={activeEmployee} onClockOut={clockOut} />
          )}
          <button onClick={() => setShowShiftClose(true)} style={{
            padding: '0 14px', height: 36, borderRadius: 8, border: `1px solid ${GOLD}44`,
            backgroundColor: `${GOLD}10`, color: GOLD, fontSize: 12, fontWeight: 700, cursor: 'pointer',
          }}>เปิด/ปิดกะ</button>
          <button
            onClick={toggleTestMode}
            title={testMode ? 'ปิดโหมดทดสอบ' : 'เปิดโหมดทดสอบ'}
            style={{
              padding: '0 12px', height: 36, borderRadius: 8, fontSize: 11, fontWeight: 700, cursor: 'pointer',
              border: testMode ? '1px solid rgba(245,158,11,0.5)' : '1px solid rgba(255,255,255,0.1)',
              backgroundColor: testMode ? 'rgba(245,158,11,0.15)' : 'rgba(255,255,255,0.04)',
              color: testMode ? '#f59e0b' : 'rgba(255,255,255,0.35)',
            }}
          >🧪 TEST</button>
          <button onClick={() => setShowReport(true)} style={{
            padding: '0 12px', height: 36, borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
            border: '1px solid rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.7)',
          }}>{t('rpTitle', lang)}</button>
          <LanguageSwitcher />
          {pwaPrompt && (
            <button
              onClick={() => void installApp()}
              title="Install as app — pin to taskbar and start faster"
              style={{
                padding: '0 12px', height: 36, borderRadius: 8, fontSize: 11, fontWeight: 700, cursor: 'pointer',
                border: `1px solid ${GOLD}44`,
                backgroundColor: `${GOLD}10`, color: GOLD,
              }}
            >📌 Install App</button>
          )}
          <button onClick={() => setShowSettings(true)} style={{
            width: 36, height: 36, borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)',
            backgroundColor: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.5)',
            fontSize: 15, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>⚙️</button>
        </div>
      </header>
      )}

      {/* ── TEST MODE BANNER */}
      {explaining && <ExplainMode onClose={stopExplaining} onReport={() => setShowReport(true)} />}
      <div {...explained('notice')} style={{ flexShrink: 0 }}>
        {testMode && <Look.Practice until={testUntil} onDisable={stopTestMode} />}
        {unsure && !testMode && <div role="status" className={`${lookCss.tokens} ${lookCss.warn}`}>{t('onOffline', lang)}</div>}
        {noShift && !testMode && (
          <div role="status" className={`${lookCss.tokens} ${lookCss.warn}`}>
            <span className={lookCss.grow}>{t('noShiftStrip', lang)}</span>
            <button className={lookCss.warnBtn} onClick={() => setShowShiftClose(true)}>{t('noShiftOpen', lang)}</button>
          </div>
        )}
        <Look.Stuck shopId={shopId} />
      </div>

      {/* ── PRINT LANGUAGE FALLBACK TOAST */}
      {printFallbackLang && (
        <Look.PrintLang
          lang={printFallbackLang}
          onDismiss={() => setPrintFallbackLang(null)}
          onDismissAlways={() => { dismissFallbackWarning(); setPrintFallbackLang(null) }}
        />
      )}

      {isNew && (
        <main className={lookCss.sell}>
          <MenuPanel
            notes={[
              ...(menuNote ? [{ text: say(menuNote, lang), onRetry: () => void loadMenu() }] : []),
              ...(shotNote ? [{ text: say(shotNote, lang), onRetry: () => void loadExtraShotPrice() }] : []),
            ]}
            categories={categories} l1Categories={l1Categories} l2Categories={l2Categories}
            activeL1={activeL1} activeL2={activeL2} selectL1={selectL1} setActiveL2={setActiveL2}
            loading={loading} searchQuery={searchQuery} recipes={displayRecipes} pinnedIds={pinnedIds}
            qtyInBill={qtyInBill} onAdd={handleMenuAdd} onPin={handleMenuPin} />
          <BillPanel
            cart={cart} totalItems={totalItems} subtotal={subtotal} discountAmt={discountAmt} finalTotal={finalTotal}
            discountRounded={discountAmt !== Math.min(baseDiscountAmt + vipDiscountAmt, subtotal)}
            discountRoundStep={discountRoundStep} discountCapLak={discountCapLak}
            canClear={cart.length > 0 && !showOrderSuccess} confirmClear={confirmClear} setConfirmClear={setConfirmClear}
            onClear={() => { emptyBill(); setConfirmClear(false) }}
            onDecrement={decrement} onIncrement={incrementCartItem} onEdit={setEditingCartKey}
            onDelete={takeOff}
            takenOff={takenOff && takenOff.after === cart ? takenOff.line : null}
            onPutBack={putBack}
            selectedCustomer={selectedCustomer} onPickCustomer={() => setShowCustomerSelector(true)} onRemoveCustomer={() => setSelectedCustomer(null)}
            discountPreset={discountPreset} setDiscountPreset={setDiscountPreset}
            discountOtherAmt={discountOtherAmt} setDiscountOtherAmt={setDiscountOtherAmt}
            discountOtherReason={discountOtherReason} setDiscountOtherReason={setDiscountOtherReason}
            onHold={() => setShowHoldModal(true)} onCharge={openCharge}
            explaining={explaining} onExplain={() => setExplainOn(v => !v)} />
        </main>
      )}

      {!isNew && <>
      {/* ── MAIN SPLIT 60/40 */}
      <div style={{ display: 'grid', gridTemplateColumns: '65% 35%', flex: 1, overflow: 'hidden', minHeight: 0 }}>

        {/* ── LEFT 60%: MENU */}
        <div style={{ display: 'flex', flexDirection: 'column', borderRight: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>

          {menuNote && (
            <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 16px', backgroundColor: 'rgba(245,158,11,0.08)', borderBottom: '1px solid rgba(245,158,11,0.35)', fontSize: 12, color: '#f59e0b', lineHeight: 1.5, flexShrink: 0 }}>
              <span style={{ flex: 1 }}>{said(menuNote)}</span>
              <button onClick={() => { void loadMenu() }} style={{ padding: '4px 12px', borderRadius: 6, border: '1px solid rgba(245,158,11,0.5)', background: 'none', color: '#f59e0b', fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}>
                ลองใหม่
              </button>
            </div>
          )}
          {shotNote && (
            <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 16px', backgroundColor: 'rgba(245,158,11,0.08)', borderBottom: '1px solid rgba(245,158,11,0.35)', fontSize: 12, color: '#f59e0b', lineHeight: 1.5, flexShrink: 0 }}>
              <span style={{ flex: 1 }}>{said(shotNote)}</span>
              <button onClick={loadExtraShotPrice} style={{ padding: '4px 12px', borderRadius: 6, border: '1px solid rgba(245,158,11,0.5)', background: 'none', color: '#f59e0b', fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}>
                ลองใหม่
              </button>
            </div>
          )}
          {/* Search */}
          <div style={{ padding: '10px 16px', backgroundColor: '#111', borderBottom: '1px solid rgba(255,255,255,0.06)', flexShrink: 0, position: 'relative' }}>
            <span style={{ position: 'absolute', left: 28, top: '50%', transform: 'translateY(-50%)', fontSize: 14, color: 'rgba(255,255,255,0.25)', pointerEvents: 'none' }}>🔍</span>
            <input
              ref={searchInputRef}
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={touch ? 'ค้นหาเมนู...' : 'ค้นหาเมนู... (กด /)'}
              aria-label="ค้นหาเมนู"
              style={{
                width: '100%', padding: '9px 36px', borderRadius: 10,
                border: `1px solid ${searchQuery ? GOLD + '44' : 'rgba(255,255,255,0.08)'}`,
                backgroundColor: 'rgba(255,255,255,0.04)', color: '#fff',
                fontSize: 14, outline: 'none', boxSizing: 'border-box' as const,
              }}
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} style={{
                position: 'absolute', right: 24, top: '50%', transform: 'translateY(-50%)',
                background: 'none', border: 'none', color: 'rgba(255,255,255,0.35)',
                fontSize: 18, cursor: 'pointer', lineHeight: 1, padding: 0,
              }}>×</button>
            )}
          </div>

          {/* L1 pills */}
          <div style={{
            display: 'flex', gap: 8, padding: '10px 16px', backgroundColor: '#111',
            borderBottom: l2Categories.length > 0 ? 'none' : '1px solid rgba(255,255,255,0.06)',
            flexShrink: 0, overflowX: 'auto',
          }}>
            <button onClick={() => selectL1('All')} style={{
              padding: '0 18px', height: 40, borderRadius: 999, border: 'none', flexShrink: 0,
              backgroundColor: activeL1 === 'All' ? GOLD : 'rgba(255,255,255,0.07)',
              color: activeL1 === 'All' ? BLACK : 'rgba(255,255,255,0.5)',
              fontWeight: activeL1 === 'All' ? 700 : 500, fontSize: 13, cursor: 'pointer',
            }}>All</button>
            {l1Categories.map(cat => (
              <button key={cat.id} onClick={() => selectL1(cat.id)} style={{
                padding: '0 18px', height: 40, borderRadius: 999, border: 'none', flexShrink: 0,
                backgroundColor: activeL1 === cat.id ? GOLD : 'rgba(255,255,255,0.07)',
                color: activeL1 === cat.id ? BLACK : 'rgba(255,255,255,0.5)',
                fontWeight: activeL1 === cat.id ? 700 : 500, fontSize: 13, cursor: 'pointer',
              }}>{cat.name}</button>
            ))}
          </div>

          {/* L2 pills */}
          {l2Categories.length > 0 && (
            <div style={{
              display: 'flex', gap: 6, padding: '6px 16px 8px', backgroundColor: '#111',
              borderBottom: '1px solid rgba(255,255,255,0.06)', flexShrink: 0, overflowX: 'auto',
            }}>
              {l2Categories.map(cat => (
                <button key={cat.id} onClick={() => setActiveL2(activeL2 === cat.id ? null : cat.id)} style={{
                  padding: '0 14px', height: 36, borderRadius: 999, flexShrink: 0,
                  border: `1px solid ${activeL2 === cat.id ? GOLD : 'rgba(255,255,255,0.12)'}`,
                  backgroundColor: activeL2 === cat.id ? `${GOLD}22` : 'transparent',
                  color: activeL2 === cat.id ? GOLD : 'rgba(255,255,255,0.45)',
                  fontWeight: activeL2 === cat.id ? 700 : 500, fontSize: 12, cursor: 'pointer',
                }}>{cat.name}</button>
              ))}
            </div>
          )}

          {/* Recipe grid */}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 16 }}>
            {loading ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 12 }}>
                {Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 108, borderRadius: 8 }} />)}
              </div>
            ) : displayRecipes.length === 0 ? (
              <div style={{ textAlign: 'center', paddingTop: 80, color: 'rgba(255,255,255,0.25)', fontSize: 14 }}>
                {searchQuery ? `ไม่พบ "${searchQuery}"` : 'No items in this category'}
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 12 }}>
                {displayRecipes.map((recipe, idx) => (
                  <MenuCard
                    key={recipe.id}
                    recipe={recipe}
                    lang={lang}
                    pinned={pinnedIds.includes(recipe.id)}
                    shortcutKey={!touch && idx < 9 ? idx + 1 : null}
                    onAdd={handleMenuAdd}
                    onPin={handleMenuPin}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ── RIGHT: CART + PAYMENT */}
        <div style={{ display: 'flex', flexDirection: 'column', backgroundColor: '#111', overflow: 'hidden', minWidth: 0 }}>

          {/* Cart header */}
          <div style={{ padding: '14px 16px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 12, letterSpacing: '1.5px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)' }}>ออเดอร์</span>
              {mounted && totalItems > 0 && (
                <span style={{
                  backgroundColor: `${GOLD}22`, color: GOLD,
                  borderRadius: 999, padding: '1px 9px', fontSize: 12, fontWeight: 800,
                }}>{totalItems}</span>
              )}
            </div>
            {mounted && cart.length > 0 && !showOrderSuccess && (
              confirmClear ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>ล้างทั้งหมด?</span>
                  <button onClick={() => { emptyBill(); setConfirmClear(false) }}
                    style={{ padding: '2px 8px', borderRadius: 4, border: 'none', backgroundColor: RED, color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>ยืนยัน</button>
                  <button onClick={() => setConfirmClear(false)}
                    style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid rgba(255,255,255,0.12)', backgroundColor: 'transparent', color: 'rgba(255,255,255,0.4)', fontSize: 11, cursor: 'pointer' }}>ยกเลิก</button>
                </div>
              ) : (
                <button onClick={() => setConfirmClear(true)} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.2)', fontSize: 11, cursor: 'pointer' }}>ล้าง</button>
              )
            )}
          </div>

          {/* Customer selector */}
          <div style={{ padding: '0 12px 8px' }}>
            {selectedCustomer ? (
              <SelectedCustomerChip
                customer={selectedCustomer}
                onRemove={() => setSelectedCustomer(null)}
                onClick={() => setShowCustomerSelector(true)}
              />
            ) : (
              <button
                onClick={() => setShowCustomerSelector(true)}
                style={{
                  width: '100%', padding: '8px 12px', borderRadius: 10,
                  border: '1px dashed rgba(255,255,255,0.15)',
                  backgroundColor: 'transparent', color: 'rgba(255,255,255,0.35)',
                  fontSize: 12, cursor: 'pointer', textAlign: 'left',
                  transition: 'all 0.12s',
                }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(201,168,76,0.4)'; e.currentTarget.style.color = '#c9a84c' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.15)'; e.currentTarget.style.color = 'rgba(255,255,255,0.35)' }}
              >
                👤 เลือกลูกค้า
              </button>
            )}
          </div>

          {/* Cart items — card-based design */}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 12px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {!mounted || cart.length === 0 ? (
              <EmptyCartState />
            ) : (
              cart.map(item => (
                <CartItemCard
                  key={item.cartKey}
                  item={item}
                  onDecrement={() => decrement(item.cartKey)}
                  onIncrement={() => incrementCartItem(item.cartKey)}
                  onEdit={() => setEditingCartKey(item.cartKey)}
                  onDelete={() => takeOff(item.cartKey)}
                />
              ))
            )}
          </div>

          {/* Cart footer */}
          <div style={{ padding: '12px 16px', borderTop: '1px solid rgba(255,255,255,0.08)', flexShrink: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', marginBottom: 10 }}>
              <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: 11, letterSpacing: '1px', textTransform: 'uppercase' }}>รวม</span>
              <span style={{ fontSize: subtotal >= 1e7 ? 'min(22px, 4.2vw)' : 22, fontWeight: 800, color: mounted && discountAmt > 0 ? 'rgba(255,255,255,0.3)' : '#fff', fontVariantNumeric: 'tabular-nums', textDecoration: mounted && discountAmt > 0 ? 'line-through' : 'none' }}>
                {mounted ? fmtLak(subtotal) : '0 LAK'}
              </span>
            </div>
            {/* Discount preset pills — hidden when cart is empty */}
            {cart.length > 0 && <div style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 6 }}>ส่วนลด</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {DISCOUNT_PRESETS.map(p => (
                  <button key={p.key} onClick={() => setDiscountPreset(discountPreset === p.key ? '' : p.key as DiscountKey)} style={{
                    padding: '5px 12px', borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                    border: `1px solid ${discountPreset === p.key ? GOLD : 'rgba(255,255,255,0.12)'}`,
                    backgroundColor: discountPreset === p.key ? `${GOLD}22` : 'transparent',
                    color: discountPreset === p.key ? GOLD : 'rgba(255,255,255,0.4)',
                  }}>
                    {p.label}{p.pct > 0 ? ` ${p.pct}%` : ''}
                  </button>
                ))}
              </div>
              {discountPreset === 'other' && (
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <MoneyInput value={discountOtherAmt} onChange={v => setDiscountOtherAmt(v)}
                    style={{ flex: 1, padding: '6px 10px', borderRadius: 8, border: `1px solid ${GOLD}44`, backgroundColor: 'rgba(255,255,255,0.04)', color: '#fff', fontSize: 13, outline: 'none', boxSizing: 'border-box' as const }}
                    placeholder="จำนวนเงิน" />
                  <input value={discountOtherReason} onChange={e => setDiscountOtherReason(e.target.value)}
                    style={{ flex: 2, padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.5)', fontSize: 12, outline: 'none', boxSizing: 'border-box' as const }}
                    placeholder="เหตุผล..." />
                </div>
              )}
            </div>}
            {mounted && discountAmt > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
                <span style={{ fontSize: 11, color: GOLD, letterSpacing: '1px', textTransform: 'uppercase' }}>ยอดสุทธิ</span>
                <span style={{ fontSize: 22, fontWeight: 800, color: GOLD, fontVariantNumeric: 'tabular-nums' }}>{fmtLak(finalTotal)}</span>
              </div>
            )}
            {mounted && discountAmt > 0 && (
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)', textAlign: 'right', marginTop: -6, marginBottom: 10 }}>
                ส่วนลดรวม −{fmtLak(discountAmt)}
                {discountAmt !== Math.min(baseDiscountAmt + vipDiscountAmt, subtotal) && ` · ปัดยอดลงหลัก ${discountRoundStep.toLocaleString('en-US')}`}
                {discountAmt > discountCapLak && <div style={{ color: '#ffb36b', marginTop: 2 }}>เกินเพดาน {fmtLak(discountCapLak)} · ต้องใช้ PIN ผู้จัดการตอนคิดเงิน</div>}
              </div>
            )}
            {mounted && cart.length > 0 && (() => {
              const sec = formatSecondary(finalTotal)
              return sec ? (
                <div style={{ textAlign: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.25)', letterSpacing: '0.5px' }}>{sec}</span>
                </div>
              ) : null
            })()}
            <button
              onClick={() => mounted && cart.length > 0 && setShowHoldModal(true)}
              disabled={!mounted || cart.length === 0}
              style={{
                width: '100%', padding: '12px 0', borderRadius: 10, marginBottom: 8,
                border: `1px solid ${mounted && cart.length > 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)'}`,
                backgroundColor: 'transparent',
                color: mounted && cart.length > 0 ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.15)',
                fontWeight: 600, fontSize: 14, cursor: mounted && cart.length > 0 ? 'pointer' : 'not-allowed',
              }}
            >📋 พักออเดอร์</button>
            <button
              onClick={() => mounted && cart.length > 0 && openCharge()}
              disabled={!mounted || cart.length === 0}
              style={{
                width: '100%', minHeight: 56, borderRadius: 12, border: 'none',
                backgroundColor: mounted && cart.length > 0 ? GOLD : 'rgba(255,255,255,0.06)',
                color: mounted && cart.length > 0 ? BLACK : 'rgba(255,255,255,0.18)',
                fontWeight: 800, fontSize: 16, letterSpacing: '0.5px',
                cursor: mounted && cart.length > 0 ? 'pointer' : 'not-allowed',
                fontFamily: 'var(--font-heading)', transition: 'all 0.2s',
                boxShadow: mounted && cart.length > 0 ? `0 0 24px ${GOLD}40` : 'none',
              }}
            >
              {mounted && cart.length > 0 ? `ชำระเงิน ${fmtLak(finalTotal)}` : 'ยังไม่มีรายการ'}
            </button>
          </div>
        </div>
      </div>

      {/* ── Keyboard shortcuts help button ── */}
      <button
        onClick={() => setShowShortcuts(true)}
        title="Keyboard shortcuts (F1)"
        aria-label="Keyboard shortcuts"
        style={{
          position: 'fixed', bottom: 16, left: 16, zIndex: 100,
          width: 36, height: 36, borderRadius: '50%',
          border: '1px solid rgba(255,255,255,0.1)',
          backgroundColor: 'rgba(255,255,255,0.04)',
          color: 'rgba(255,255,255,0.3)', fontSize: 16, fontWeight: 700,
          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 0.15s', fontFamily: 'monospace',
        }}
        onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(201,168,76,0.12)'; e.currentTarget.style.color = GOLD; e.currentTarget.style.borderColor = `rgba(201,168,76,0.3)` }}
        onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.04)'; e.currentTarget.style.color = 'rgba(255,255,255,0.3)'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)' }}
      >?</button>
      </>}
    </div>
    </ExplainSwitch.Provider>
  )
}
