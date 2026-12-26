// The answer of site_stats_report (migration 137). The same shape for one area and for all of them together.
export type Totals = {
  visitors: number; returning_visitors: number; visits: number; views: number
  contact_visits: number; contact_actions: number; silent_visits: number; bot_views: number
}
export type Named = { name: string; n: number; contacted: number }
export type Page = { name: string; n: number; visitors: number; seconds: number | null; scroll: number | null; contacted: number }
export type Action = { kind: 'click' | 'form' | 'photo' | 'pin' | 'lang'; label: string; target: string; n: number; visits: number }
export type ListName = 'sources' | 'campaigns' | 'countries' | 'cities' | 'languages' | 'browser_languages' | 'devices' | 'browsers' | 'systems' | 'widths' | 'networks'
export type TargetKey = 'visitors_per_day' | 'contacts_30d'
export type Report = {
  area: string | null; period_days: number; today: string; from: string; collecting_since: string | null; comparable: boolean
  current: Totals; previous: Totals
  days: { day: string; visitors: number; views: number; contacts: number }[]
  lists: Partial<Record<ListName, Named[]>>
  pages: Page[]; entries: { name: string; n: number }[]; actions: Action[]
  funnel: { visits: number; map: number; contact_after_map: number; contact: number }
  problems: { label: '404' | 'js'; target: string; path: string; n: number }[]
  speed: { label: 'LCP' | 'INP' | 'CLS' | 'TTFB'; path: string | null; n: number; p75: number }[]
  next_step: { full_days: number; last30: Totals; targets: Partial<Record<TargetKey, number>> }
  stopped: 'full' | 'limited' | null
  rows: number
  max_rows: number
}
