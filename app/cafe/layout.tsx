import './cafe.css'

export { metadata } from '@/components/PosSection'

export default function CafeLayout({ children }: { children: React.ReactNode }) {
  return <div className="cafe-scope">{children}</div>
}
