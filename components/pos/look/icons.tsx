const PATHS = {
  search: 'M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM21 21l-4.3-4.3',
  trash: 'M3 6h18M19 6v14H5V6M8 6V4h8v2M10 11v6M14 11v6',
  edit: 'M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5Z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4 21a8 8 0 0 1 16 0',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  star: 'm12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8Z',
  back: 'M19 12H5M12 19l-7-7 7-7',
  check: 'M4 12.5 9.5 18 20 6.5',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  cup: 'M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5ZM17 9h1.5a2.5 2.5 0 0 1 0 5H17M8 2v3M12 2v3',
  box: 'M12 2.5 21 7v10l-9 4.5L3 17V7ZM3 7l9 4.5L21 7M12 11.5v10',
  sliders: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h9M17 18h3M15 4v4M9 10v4M15 16v4',
  print: 'M6 9V3h12v6M6 18H3v-8h18v8h-3M6 14h12v7H6Z',
} as const

export function Icon({ name, filled }: { name: keyof typeof PATHS; filled?: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth={name === 'more' ? 3 : 1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>
      <path d={PATHS[name]} />
    </svg>
  )
}
