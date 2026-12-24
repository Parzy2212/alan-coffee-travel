// What /admin offers for a guide. The English words are what the database stores and the website filters on.
type Words = Record<string, { th: string; lo: string }>

export const LANGUAGES: Words = {
  English: { th: 'อังกฤษ', lo: 'ອັງກິດ' },
  Lao: { th: 'ลาว', lo: 'ລາວ' },
  Thai: { th: 'ไทย', lo: 'ໄທ' },
  French: { th: 'ฝรั่งเศส', lo: 'ຝຣັ່ງ' },
  Chinese: { th: 'จีน', lo: 'ຈີນ' },
  Vietnamese: { th: 'เวียดนาม', lo: 'ຫວຽດນາມ' },
  German: { th: 'เยอรมัน', lo: 'ເຢຍລະມັນ' },
  Russian: { th: 'รัสเซีย', lo: 'ລັດເຊຍ' },
  Japanese: { th: 'ญี่ปุ่น', lo: 'ຍີ່ປຸ່ນ' },
  Korean: { th: 'เกาหลี', lo: 'ເກົາຫຼີ' },
}

export const SPECIALTIES: Words = {
  Trekking: { th: 'เดินป่า', lo: 'ຍ່າງປ່າ' },
  Wildlife: { th: 'สัตว์ป่า', lo: 'ສັດປ່າ' },
  'Culture & History': { th: 'วัฒนธรรมและประวัติศาสตร์', lo: 'ວັດທະນະທຳ ແລະ ປະຫວັດສາດ' },
  Photography: { th: 'ถ่ายรูป', lo: 'ຖ່າຍຮູບ' },
  Fishing: { th: 'ตกปลา', lo: 'ຕຶກປາ' },
  Kayaking: { th: 'พายคายัค', lo: 'ພາຍເຮືອຄາຢັກ' },
  'Village Homestay': { th: 'โฮมสเตย์ในหมู่บ้าน', lo: 'ໂຮມສະເຕໃນບ້ານ' },
  'Bird Watching': { th: 'ดูนก', lo: 'ເບິ່ງນົກ' },
  'Motorbike Tours': { th: 'ขี่มอเตอร์ไซค์เที่ยว', lo: 'ຂີ່ລົດຈັກທ່ຽວ' },
  'Coffee & Food': { th: 'กาแฟและอาหาร', lo: 'ກາເຟ ແລະ ອາຫານ' },
  'Waterfall Tours': { th: 'เที่ยวน้ำตก', lo: 'ທ່ຽວນ້ຳຕົກ' },
  'Forest Trekking': { th: 'เดินเที่ยวในป่า', lo: 'ຍ່າງທ່ຽວໃນປ່າ' },
  'Local Culture': { th: 'วัฒนธรรมท้องถิ่น', lo: 'ວັດທະນະທຳທ້ອງຖິ່ນ' },
}

export const wordIn = (words: Words, word: string, lang: 'en' | 'th' | 'lo'): string => (lang === 'en' ? word : words[word]?.[lang] ?? word)
export const thaiOf = (words: Words): Record<string, string> => Object.fromEntries(Object.entries(words).map(([key, w]) => [key, w.th]))
