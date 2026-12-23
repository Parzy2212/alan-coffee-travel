import type { Metadata } from 'next'
import ContactClient from './ContactClient'

export const metadata: Metadata = {
  title: 'Contact — ຕິດຕໍ່ | ติดต่อ',
  description: 'Reach Alan Coffee & Travel in Attapeu, southern Laos, on WhatsApp, by phone or on Facebook.',
  alternates: {
    canonical: 'https://alancoffeetravel.com/contact',
  },
}

export default function ContactPage() {
  return <ContactClient />
}
