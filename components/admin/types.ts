export type Place = {
  id: string
  slug: string
  title_en: string
  excerpt_en: string | null
  region: string | null
  district: string | null
  status: string
  location_lat: number | null
  location_lng: number | null
  transport_price: string | null
  has_guide: boolean | null
  image_urls: string[] | null
  assessment_status: string | null
  rating_experience: number | null
  rating_accessibility: number | null
  rating_authenticity: number | null
  rating_tranquility: number | null
  rating_traveler_value: number | null
}

// Two generations of columns live side by side; the website reads the second name first.
export type Guide = {
  id: string
  slug: string | null
  name: string
  province: string | null
  districts: string[] | null
  specialties: string[] | null
  facebook: string | null
  photo_url: string | null
  profile_photo_url: string | null
  bio: string | null
  bio_en: string | null
  phone: string | null
  contact_phone: string | null
  contact_whatsapp: string | null
  languages: string[] | null
  languages_spoken: string[] | null
  experience_years: number | null
  years_experience: number | null
  is_verified: boolean | null
  verified: boolean | null
  status: string | null
  active: boolean | null
  featured: boolean | null
  rating_avg: number | null
  review_count: number | null
  guide_destinations: { destination_id: string }[] | null
}

export type Trip = {
  id: string
  slug: string | null
  title_en: string | null
  category: string | null
  region: string | null
  price_per_person_lak: number | null
  status: string | null
  featured: boolean | null
  rating_avg: number | null
  review_count: number | null
  guide_id: string | null
}

export type Message = {
  id: string
  name: string
  phone: string | null
  email: string | null
  country: string | null
  preferred_date: string | null
  group_size: number | null
  message: string
  contact_via: string | null
  status: string | null
  created_at: string
  guide_id: string | null
  experience_id: string | null
  destination_id: string | null
}

export type StaffReport = {
  id: string
  number: number
  kind: string
  can_sell: boolean
  note: string | null
  info: { lastQueue?: number | null; waitingBills?: number | string; online?: boolean; device?: string; lastPrint?: { result?: string; error?: string } | null }
  reported_at: string
  status: string
  answer: string | null
  employees: { name: string } | null
}

export const guideVerified = (g: Guide) => g.verified ?? g.is_verified ?? false
// the public key only gets rows whose status is 'active', whatever the older `active` column says
export const guideVisible = (g: Guide) => g.status === 'active'
