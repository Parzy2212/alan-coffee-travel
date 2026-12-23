import { authClient, dbErrorText } from '@/lib/supabase-auth'

// Every sales figure on screen comes from sales_summary() (migration 086): paid bills only, no test
// bills, Lao calendar days, after discount. Do not add up `orders` in the browser.

export type SalesFigures = {
  bills: number
  items: number
  gross: number
  discount: number
  net: number
  /** null = no sold item has a stored cost; show "no data", never 0 */
  cost: number | null
  profit: number | null
  /** the part of net that profit was worked out on */
  net_with_cost: number
  items_without_cost: number
}

export type MenuSales = Pick<SalesFigures, 'net' | 'cost' | 'profit' | 'net_with_cost' | 'items_without_cost'> & {
  /** null = the row for deleted menu items */
  recipe_id: string | null
  product_name: string
  qty: number
}

export type SalesSummary = SalesFigures & { days: (SalesFigures & { day: string })[]; menus: MenuSales[] }

/** the Lao date `daysAgo` days back, as YYYY-MM-DD */
export function laoDate(daysAgo = 0): string {
  return new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' })
}

/** throws when the figures cannot be read, so a failure can never look like a day without sales */
export async function fetchSalesSummary(from: string, to: string): Promise<SalesSummary> {
  const { data, error } = await authClient.rpc('sales_summary', { p_from: from, p_to: to })
  if (error) throw new Error(dbErrorText(error))
  return data as SalesSummary
}

export function marginPct(s: Pick<SalesFigures, 'profit' | 'net_with_cost'>): number | null {
  return s.profit === null || s.net_with_cost <= 0 ? null : (s.profit / s.net_with_cost) * 100
}
