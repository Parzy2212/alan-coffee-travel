// The words, pictures and sources of /history and /food. Only facts that have a source go in here.
import type { Lang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'

export type Text = Record<Lang, string>
export type Source = { title: string; publisher: string; url: string }
export type Photo = { src: string; alt: Text; credit: string; licence: string; url: string }

export const SOURCES = {
  tourismLaos: { title: 'Attapeu Province', publisher: 'Tourism Laos', url: 'https://www.tourismlaos.org/southern-provinces/attapeu-province/' },
} satisfies Record<string, Source>

export type SourceId = keyof typeof SOURCES
export type Section = { id: string; title: Text; paragraphs: [Text, ...Text[]]; sources: [SourceId, ...SourceId[]]; photo?: Photo }
export type Story = { title: Text; intro: Text; sections: Section[] }

type Key = Parameters<typeof tr>[0]
// already on the homepage
const shared = (key: Key): Text => ({ en: tr(key, 'en'), th: tr(key, 'th'), lo: tr(key, 'lo') })

export const HISTORY: Story = {
  title: { en: 'History of Attapeu', th: 'ประวัติศาสตร์อัตตะปือ', lo: 'ປະຫວັດສາດອັດຕະປື' },
  intro: shared('home_history_sub'),
  sections: [
    { id: 'stupa', title: shared('home_stupa_title'), paragraphs: [shared('home_stupa_text')], sources: ['tourismLaos'] },
    { id: 'trail', title: shared('home_trail_title'), paragraphs: [shared('home_trail_text')], sources: ['tourismLaos'] },
    { id: 'rivers', title: shared('home_rivers_title'), paragraphs: [shared('home_rivers_text')], sources: ['tourismLaos'] },
  ],
}

// No sections yet, so /food answers "not found"
export const FOOD: Story = {
  title: { en: 'Food in Attapeu', th: 'อาหารในอัตตะปือ', lo: 'ອາຫານໃນອັດຕະປື' },
  intro: { en: 'What people here eat', th: 'คนที่นี่กินอะไรกัน', lo: 'ຄົນຢູ່ນີ້ກິນຫຍັງ' },
  sections: [],
}
