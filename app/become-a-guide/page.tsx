import type { Metadata } from 'next'
import BecomeAGuideClient from './BecomeAGuideClient'

export const metadata: Metadata = {
  title: 'Become a guide — ສະໝັກເປັນໄກດ໌ | สมัครเป็นไกด์',
  description: 'Apply to be a guide with Alan Coffee & Travel in Attapeu, southern Laos. Tours are not open yet.',
  alternates: {
    canonical: 'https://alancoffeetravel.com/become-a-guide',
  },
}

export default function BecomeAGuidePage() {
  return <BecomeAGuideClient />
}
