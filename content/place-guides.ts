// How to get to each place on the map, by its slug. The name, short text and pictures are in the database (table destinations).
// Distances are one way from ALAN Hotel, which is about 3.5 km from the town centre. Only facts that have a source or that the owner has confirmed go in here.
import type { Lang } from '@/contexts/LanguageContext'
import type { Source, Text } from './stories'

export type PlaceGuide = {
  km: number
  minutes?: number // by motorbike, from Google Maps; left out where Google has no usable road
  about?: true // measured on OpenStreetMap, nobody has checked the road: drawn as a dashed line
  pinOnly?: true // Google Maps leads through Vietnam: open the pin, not directions
  road: Text
  before: Text[]
  more?: Text[]
  sources?: Source[]
}

const BE_READY: Text = {
  en: 'Download the map to your phone first and tell someone where you are going.',
  th: 'โหลดแผนที่ไว้ในโทรศัพท์ก่อน และบอกคนอื่นว่าจะไปไหน',
  lo: 'ໂຫຼດແຜນທີ່ໄວ້ໃນໂທລະສັບກ່ອນ ແລະ ບອກຄົນອື່ນວ່າຈະໄປໃສ',
}
const LEAVE_BY_3: Text = { en: 'Leave the waterfall by 3 pm, so that you are back before dark.', th: 'ออกจากน้ำตกก่อนบ่าย 3 โมง จะได้กลับถึงก่อนมืด', lo: 'ອອກຈາກນ້ຳຕົກກ່ອນ 15:00 ເພື່ອກັບຮອດກ່ອນມືດ' }
const FULL_TANK: Text = { en: 'Take a full tank, water, food and cash in kip.', th: 'เติมน้ำมันเต็มถัง เอาน้ำ อาหาร และเงินกีบไปด้วย', lo: 'ຕື່ມນ້ຳມັນເຕັມຖັງ ເອົານ້ຳດື່ມ ອາຫານ ແລະ ເງິນກີບໄປນຳ' }
const USED_PATHS: Text = { en: 'Stay on paths people use and never touch metal objects: old bombs are still in the ground.', th: 'เดินเฉพาะทางที่คนใช้กัน และอย่าจับวัตถุโลหะ เพราะยังมีระเบิดเก่าอยู่ในดิน', lo: 'ໄປຕາມທາງທີ່ມີຄົນໃຊ້ ແລະ ຢ່າຈັບວັດຖຸໂລຫະ ຍັງມີລະເບີດເກົ່າຢູ່ໃນດິນ' }
const TEMPLE: Text = { en: 'Cover your shoulders and knees.', th: 'แต่งกายให้ปิดไหล่และเข่า', lo: 'ນຸ່ງເຄື່ອງປົກບ່າ ແລະ ຫົວເຂົ່າ' }
const TOWN_ROAD: Text = {
  en: 'Follow the main road into the town centre.',
  th: 'ไปตามถนนใหญ่เข้าใจกลางเมือง',
  lo: 'ໄປຕາມທາງໃຫຍ່ເຂົ້າໃຈກາງເມືອງ',
}
const WEST_ROAD: Text = {
  en: 'Route 18 west past Sanamxay, then a smaller road. Ask about it before you go.',
  th: 'ไปทางหมายเลข 18 ผ่านสนามไซ แล้วเข้าทางเล็ก ถามสภาพทางก่อนไป',
  lo: 'ໄປທາງເລກ 18 ຜ່ານສະໜາມໄຊ ແລ້ວເຂົ້າທາງນ້ອຍ ຖາມສະພາບທາງກ່ອນໄປ',
}

const TOURISM_LAOS: Source = { publisher: 'Tourism Laos', title: 'Attapeu Province', url: 'https://www.tourismlaos.org/southern-provinces/attapeu-province/' }
const lonelyPlanet = (title: string, path: string): Source => ({ publisher: 'Lonely Planet', title, url: `https://www.lonelyplanet.com/points-of-interest/${path}` })

export const PLACE_GUIDES: Record<string, PlaceGuide> = {
  'wat-luang': { km: 3.5, minutes: 7, road: TOWN_ROAD, before: [TEMPLE] },
  'city-pillar-shrine': { km: 3.5, minutes: 7, road: TOWN_ROAD, before: [TEMPLE] },
  'wat-that-phaxay': {
    km: 20, minutes: 30,
    road: { en: 'East on the main road to Saysettha.', th: 'ไปทางตะวันออกตามถนนใหญ่ ถึงเมืองไชยเชษฐา', lo: 'ໄປທາງຕາເວັນອອກຕາມທາງໃຫຍ່ ຮອດເມືອງໄຊເຊດຖາ' },
    before: [TEMPLE],
    more: [{
      en: 'Local people believe that the stupa holds the remains of King Saysetthathirath of Lane Xang, who died in this area in the 16th century. Look for the handmade bricks with grains of rice in them. One guidebook says the stupa has been rebuilt.',
      th: 'คนในพื้นที่เชื่อว่าพระธาตุเป็นที่เก็บพระอัฐิของพระเจ้าไชยเชษฐาธิราชแห่งล้านช้าง ซึ่งสิ้นพระชนม์ในแถบนี้เมื่อคริสต์ศตวรรษที่ 16 ลองสังเกตอิฐทำมือที่มีเมล็ดข้าวปนอยู่ หนังสือนำเที่ยวเล่มหนึ่งระบุว่าพระธาตุเคยสร้างขึ้นใหม่',
      lo: 'ຄົນໃນທ້ອງຖິ່ນເຊື່ອວ່າພະທາດເປັນບ່ອນເກັບພະອັດຖິຂອງພະເຈົ້າໄຊເຊດຖາທິລາດແຫ່ງລ້ານຊ້າງ ເຊິ່ງສິ້ນພະຊົນໃນແຖບນີ້ໃນສະຕະວັດທີ 16 ລອງສັງເກດດິນຈີ່ເຮັດດ້ວຍມືທີ່ມີເມັດເຂົ້າປົນຢູ່ ປຶ້ມນຳທ່ຽວຫົວໜຶ່ງບອກວ່າພະທາດເຄີຍສ້າງຄືນໃໝ່',
    }],
    sources: [TOURISM_LAOS, lonelyPlanet('Saisettha', 'saisettha/1543699')],
  },
  'tad-hua-khon': {
    km: 55, minutes: 65,
    road: { en: 'North on Route 11 towards Sekong.', th: 'ขึ้นเหนือตามทางหมายเลข 11 ไปทางเซกอง', lo: 'ຂຶ້ນເໜືອຕາມທາງເລກ 11 ໄປທາງເຊກອງ' },
    before: [BE_READY, LEAVE_BY_3, FULL_TANK, USED_PATHS],
    more: [{
      en: 'The waterfall is about 100 metres wide. Tourism Laos says it is busy on weekends and holidays. The name means "heads": one account links it to killings during the Second World War, another to rocks shaped like heads.',
      th: 'น้ำตกกว้างราว 100 เมตร การท่องเที่ยวลาวระบุว่าวันหยุดคนเยอะ ชื่อ "หัวคน" มีที่มาสองแบบ แบบหนึ่งโยงกับการสังหารสมัยสงครามโลกครั้งที่สอง อีกแบบบอกว่ามาจากหินที่รูปร่างคล้ายหัวคน',
      lo: 'ນ້ຳຕົກກວ້າງປະມານ 100 ແມັດ ການທ່ອງທ່ຽວລາວບອກວ່າວັນພັກຄົນຫຼາຍ ຊື່ "ຫົວຄົນ" ມີທີ່ມາສອງແບບ ແບບໜຶ່ງກ່ຽວກັບການສັງຫານໃນສະໄໝສົງຄາມໂລກຄັ້ງທີສອງ ອີກແບບບອກວ່າມາຈາກຫີນທີ່ຮູບຮ່າງຄືຫົວຄົນ',
    }],
    sources: [TOURISM_LAOS, lonelyPlanet('Tat Hua Khon', 'tat-hua-khon/1403368')],
  },
  'tad-sepa': {
    km: 58, minutes: 90, road: WEST_ROAD,
    before: [BE_READY, LEAVE_BY_3, FULL_TANK, USED_PATHS],
    more: [{
      en: 'The waterfall is curved like a horseshoe. Lonely Planet advises going in the dry months, because the road is very hard in the rains. The way there passes villages hit by the flood of 2018.',
      th: 'น้ำตกโค้งเป็นรูปเกือกม้า Lonely Planet แนะนำให้ไปหน้าแล้ง เพราะหน้าฝนทางยากมาก ระหว่างทางผ่านหมู่บ้านที่ประสบน้ำท่วมปี 2018',
      lo: 'ນ້ຳຕົກໂຄ້ງເປັນຮູບເກືອກມ້າ Lonely Planet ແນະນຳໃຫ້ໄປໃນລະດູແລ້ງ ເພາະລະດູຝົນທາງຍາກຫຼາຍ ລະຫວ່າງທາງຜ່ານບ້ານທີ່ຖືກນ້ຳຖ້ວມປີ 2018',
    }],
    sources: [TOURISM_LAOS, lonelyPlanet('Tat Sae Pha', 'tat-sae-pha/1625542')],
  },
  'sae-pong-lai-waterfall': {
    km: 63, minutes: 100, road: WEST_ROAD, before: [LEAVE_BY_3, FULL_TANK, USED_PATHS],
    sources: [{ publisher: 'Lao News Agency (KPL)', title: 'Xeponglai waterfall', url: 'https://kpl.gov.la/EN/detail.aspx?id=76171' }, lonelyPlanet('Tat Sae Pong Lai', 'tat-sae-pong-lai/1625543')],
  },
  'nong-fa-lake': {
    km: 165, about: true, pinOnly: true,
    road: {
      en: 'A long way through the mountains, and sources disagree on how good the road is. Ask us before you go. Google Maps may lead you through Vietnam, so do not follow its route.',
      th: 'ทางไกลผ่านภูเขา ข้อมูลสภาพถนนแต่ละแหล่งบอกไม่ตรงกัน ถามเราก่อนไป Google Maps อาจพาอ้อมผ่านเวียดนาม อย่าไปตามเส้นทางนั้น',
      lo: 'ທາງໄກຜ່ານພູ ຂໍ້ມູນສະພາບທາງແຕ່ລະແຫຼ່ງບອກບໍ່ກົງກັນ ຖາມພວກເຮົາກ່ອນໄປ Google Maps ອາດພາອ້ອມຜ່ານຫວຽດນາມ ຢ່າໄປຕາມເສັ້ນທາງນັ້ນ',
    },
    before: [{ en: 'Go with a local guide.', th: 'ไปกับคนนำทางในพื้นที่', lo: 'ໄປກັບຄົນນຳທາງໃນທ້ອງຖິ່ນ' }, FULL_TANK, USED_PATHS],
    more: [{
      en: 'The lake lies high in the Dong Amphan protected area, with clear water and pine forest around it. People living nearby regard it as sacred.',
      th: 'ทะเลสาบอยู่บนเขาสูงในเขตอนุรักษ์ดงอำพาน น้ำใส รอบทะเลสาบเป็นป่าสน ชาวบ้านแถบนั้นถือว่าเป็นที่ศักดิ์สิทธิ์',
      lo: 'ໜອງຢູ່ເທິງພູສູງໃນເຂດສະຫງວນດົງອຳພານ ນ້ຳໃສ ອ້ອມໜອງເປັນປ່າແປກ ຊາວບ້ານແຖບນັ້ນຖືວ່າເປັນບ່ອນສັກສິດ',
    }],
    sources: [TOURISM_LAOS, lonelyPlanet('Dong Amphan NPA', 'dong-amphan-npa/1543753')],
  },
}

const UNITS: Record<Lang, { km: string; h: string; min: string; about: string }> = {
  en: { km: 'km', h: 'h', min: 'min', about: 'about ' }, th: { km: 'กม.', h: 'ชม.', min: 'นาที', about: 'ประมาณ ' }, lo: { km: 'ກມ', h: 'ຊມ', min: 'ນາທີ', about: 'ປະມານ ' },
}

export const ROUGH_ROADS = new Set(Object.keys(PLACE_GUIDES).filter(slug => PLACE_GUIDES[slug].about))

/** "55 km · 1 h 5 min", or null for a place we have no distance for */
export function tripLine(slug: string, lang: Lang): string | null {
  const g = PLACE_GUIDES[slug], u = UNITS[lang]
  if (!g) return null
  const distance = `${g.about ? u.about : ''}${g.km} ${u.km}`
  if (!g.minutes) return distance
  const h = Math.floor(g.minutes / 60), min = g.minutes % 60
  return `${distance} · ${[h && `${h} ${u.h}`, min && `${min} ${u.min}`].filter(Boolean).join(' ')}`
}

/** Google Maps: directions where its road is right, otherwise the pin alone */
export const mapsUrl = (slug: string, lat: number, lng: number): string =>
  PLACE_GUIDES[slug] && !PLACE_GUIDES[slug].pinOnly
    ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
    : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
