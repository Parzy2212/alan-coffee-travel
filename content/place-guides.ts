// How to get to each place on the map, by its slug. The name, short text and pictures are in the database (table destinations).
// Distances are one way from ALAN Hotel, which is about 3.5 km from the town centre. Only facts that have a source or that the owner has confirmed go in here.
import type { Lang } from '@/contexts/LanguageContext'
import type { Source, Text } from './stories'

export type PlaceGuide = {
  km: number
  minutes?: number // by motorbike, from Google Maps; left out where Google has no usable road
  about?: true // measured on OpenStreetMap, nobody has checked the road: drawn as a dashed line
  pinOnly?: true // Google Maps leads through Vietnam: open the pin, not directions
  unsure?: Text // part of the way we have not confirmed, said in the map's pop-up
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
// where the last part is walked, how long that takes is not known
const BACK_BY_3: Text = { en: 'Be back at your vehicle by 3 pm, so that you are home before dark.', th: 'กลับมาถึงรถก่อนบ่าย 3 โมง จะได้กลับถึงก่อนมืด', lo: 'ກັບມາຮອດລົດກ່ອນ 15:00 ເພື່ອກັບຮອດກ່ອນມືດ' }
const FULL_TANK: Text = { en: 'Take a full tank, water, food and cash in kip.', th: 'เติมน้ำมันเต็มถัง เอาน้ำ อาหาร และเงินกีบไปด้วย', lo: 'ຕື່ມນ້ຳມັນເຕັມຖັງ ເອົານ້ຳດື່ມ ອາຫານ ແລະ ເງິນກີບໄປນຳ' }
const USED_PATHS: Text = { en: 'Walk only on paths people use and never touch metal objects: old bombs are still in the ground.', th: 'เดินเฉพาะทางที่คนใช้กัน และอย่าจับวัตถุโลหะ เพราะยังมีระเบิดเก่าอยู่ในดิน', lo: 'ຍ່າງສະເພາະທາງທີ່ມີຄົນໃຊ້ ແລະ ຢ່າຈັບວັດຖຸໂລຫະ ເພາະຍັງມີລະເບີດເກົ່າຢູ່ໃນດິນ' }
const FAST_WATER: Text = {
  en: 'Between May and October the water can rise dramatically within hours. Stay out of it when it rains or has rained, also further up the river.',
  th: 'ช่วงเดือนพฤษภาคมถึงตุลาคม น้ำอาจขึ้นสูงภายในไม่กี่ชั่วโมง อย่าลงน้ำเมื่อฝนตกหรือเพิ่งตก รวมถึงฝนที่ต้นน้ำ',
  lo: 'ແຕ່ເດືອນພຶດສະພາ ຫາ ເດືອນຕຸລາ ນ້ຳອາດຂຶ້ນສູງພາຍໃນບໍ່ເທົ່າໃດຊົ່ວໂມງ ຢ່າລົງນ້ຳເມື່ອຝົນຕົກ ຫຼື ຫາກໍ່ຕົກ ລວມທັງຝົນຢູ່ຕົ້ນນ້ຳ',
}
const TEMPLE: Text = { en: 'Cover your shoulders and knees.', th: 'แต่งกายให้ปิดไหล่และเข่า', lo: 'ນຸ່ງເຄື່ອງປົກບ່າ ແລະ ຫົວເຂົ່າ' }
const TOWN_ROAD: Text = {
  en: 'Follow the main road into the town centre.',
  th: 'ไปตามถนนใหญ่เข้าไปใจกลางเมือง',
  lo: 'ໄປຕາມທາງໃຫຍ່ເຂົ້າໃຈກາງເມືອງ',
}
const WEST_ROAD: Text = {
  en: 'Route 18A west past Sanamxay, then a smaller road. Ask about it before you go.',
  th: 'ไปทางตะวันตกตามทางหมายเลข 18A ผ่านสนามไซ แล้วเข้าทางเล็ก ถามสภาพทางก่อนไป',
  lo: 'ໄປທາງຕາເວັນຕົກຕາມທາງເລກ 18A ຜ່ານສະໜາມໄຊ ແລ້ວເຂົ້າທາງນ້ອຍ ຖາມສະພາບທາງກ່ອນໄປ',
}

const TRAVEL_ADVICE: Source = { publisher: 'GOV.UK', title: 'Laos: safety and security', url: 'https://www.gov.uk/foreign-travel-advice/laos/safety-and-security' }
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
      lo: 'ຄົນໃນທ້ອງຖິ່ນເຊື່ອວ່າພະທາດເປັນບ່ອນເກັບພະອັດຖິຂອງພະເຈົ້າໄຊເຊດຖາທິລາດແຫ່ງລ້ານຊ້າງ ເຊິ່ງສິ້ນພະຊົນໃນແຖບນີ້ໃນສະຕະວັດທີ 16 (ຄ.ສ.) ລອງສັງເກດດິນຈີ່ເຮັດດ້ວຍມືທີ່ມີເມັດເຂົ້າປົນຢູ່ ປຶ້ມນຳທ່ຽວຫົວໜຶ່ງບອກວ່າພະທາດເຄີຍສ້າງຄືນໃໝ່',
    }],
    sources: [TOURISM_LAOS, lonelyPlanet('Saisettha', 'saisettha/1543699')],
  },
  'tad-hua-khon': {
    km: 55, minutes: 65,
    road: { en: 'North on Route 11 towards Sekong.', th: 'ขึ้นเหนือตามทางหมายเลข 11 ไปทางเซกอง', lo: 'ຂຶ້ນເໜືອຕາມທາງເລກ 11 ໄປທາງເຊກອງ' },
    before: [FAST_WATER, BE_READY, LEAVE_BY_3, FULL_TANK, USED_PATHS],
    more: [{
      en: 'The waterfall is about 100 metres wide. Tourism Laos says it is busy on weekends and holidays. The name means "heads": one account links it to killings during the Second World War, another to rocks shaped like heads.',
      th: 'น้ำตกกว้างราว 100 เมตร การท่องเที่ยวลาวระบุว่าวันหยุดคนเยอะ ชื่อ "หัวคน" มีที่มาสองแบบ แบบหนึ่งโยงกับการสังหารสมัยสงครามโลกครั้งที่สอง อีกแบบบอกว่ามาจากหินที่รูปร่างคล้ายหัวคน',
      lo: 'ນ້ຳຕົກກວ້າງປະມານ 100 ແມັດ ການທ່ອງທ່ຽວລາວບອກວ່າວັນພັກຄົນຫຼາຍ ຊື່ "ຫົວຄົນ" ມີທີ່ມາສອງແບບ ແບບໜຶ່ງກ່ຽວກັບການສັງຫານໃນສະໄໝສົງຄາມໂລກຄັ້ງທີສອງ ອີກແບບບອກວ່າມາຈາກຫີນທີ່ຮູບຮ່າງຄືຫົວຄົນ',
    }],
    sources: [TOURISM_LAOS, TRAVEL_ADVICE, lonelyPlanet('Tat Hua Khon', 'tat-hua-khon/1403368')],
  },
  'tad-sepa': {
    km: 58, minutes: 90, road: WEST_ROAD,
    unsure: { en: 'last part on foot or by boat', th: 'ช่วงสุดท้ายเดินเท้าหรือไปทางเรือ', lo: 'ຊ່ວງສຸດທ້າຍຍ່າງ ຫຼື ໄປທາງເຮືອ' },
    before: [
      {
        en: 'Do not set off by road in the rainy season (May to October): it may be impassable.',
        th: 'อย่าไปทางถนนในหน้าฝน (พฤษภาคมถึงตุลาคม) เพราะอาจผ่านไม่ได้',
        lo: 'ຢ່າໄປທາງບົກໃນລະດູຝົນ (ພຶດສະພາ ຫາ ຕຸລາ) ເພາະອາດຜ່ານບໍ່ໄດ້',
      },
      {
        en: 'Tourism Laos says the waterfall is reached on foot, or by boat in the rainy season. We have not confirmed how far a motorbike can go.',
        th: 'การท่องเที่ยวลาวระบุว่าต้องเดินเท้าเข้าไป หรือไปทางเรือในหน้าฝน เรายังไม่ได้ยืนยันว่ามอเตอร์ไซค์ไปได้ถึงไหน',
        lo: 'ການທ່ອງທ່ຽວລາວບອກວ່າຕ້ອງຍ່າງເຂົ້າໄປ ຫຼື ໄປທາງເຮືອໃນລະດູຝົນ ພວກເຮົາຍັງບໍ່ໄດ້ຢືນຢັນວ່າລົດຈັກໄປໄດ້ຮອດໃສ',
      },
      {
        en: 'Go with a local guide. Tourism Laos names the village Ban Mai for this; ask us first, we have not confirmed it.',
        th: 'ไปกับคนนำทางในพื้นที่ การท่องเที่ยวลาวระบุว่าหาได้ที่หมู่บ้าน Ban Mai ถามเราก่อน เพราะเรายังไม่ได้ยืนยัน',
        lo: 'ໄປກັບຄົນນຳທາງໃນທ້ອງຖິ່ນ ການທ່ອງທ່ຽວລາວບອກວ່າຫາໄດ້ຢູ່ບ້ານ Ban Mai ຖາມພວກເຮົາກ່ອນ ເພາະຍັງບໍ່ໄດ້ຢືນຢັນ',
      },
      FAST_WATER, BE_READY, BACK_BY_3, FULL_TANK, USED_PATHS,
    ],
    more: [{
      en: 'The waterfall is curved like a horseshoe. Lonely Planet advises going in the dry months. The way there passes villages hit by the flood of 2018.',
      th: 'น้ำตกโค้งเป็นรูปเกือกม้า Lonely Planet แนะนำให้ไปหน้าแล้ง ระหว่างทางผ่านหมู่บ้านที่ประสบน้ำท่วมปี 2018',
      lo: 'ນ້ຳຕົກໂຄ້ງເປັນຮູບເກືອກມ້າ Lonely Planet ແນະນຳໃຫ້ໄປໃນລະດູແລ້ງ ລະຫວ່າງທາງຜ່ານບ້ານທີ່ຖືກນ້ຳຖ້ວມປີ 2018',
    }],
    sources: [TOURISM_LAOS, TRAVEL_ADVICE, lonelyPlanet('Tat Sae Pha', 'tat-sae-pha/1625542')],
  },
  'sae-pong-lai-waterfall': {
    km: 63, minutes: 100, road: WEST_ROAD,
    unsure: { en: 'last part not confirmed', th: 'ช่วงสุดท้ายยังไม่ยืนยัน', lo: 'ຊ່ວງສຸດທ້າຍຍັງບໍ່ໄດ້ຢືນຢັນ' },
    before: [
      {
        en: 'Do not go in the rainy season (May to October) without asking us about the road first. Sources disagree on whether it is open all year.',
        th: 'หน้าฝน (พฤษภาคมถึงตุลาคม) อย่าไปโดยไม่ถามสภาพถนนกับเราก่อน แต่ละแหล่งบอกไม่ตรงกันว่าไปได้ทั้งปีหรือไม่',
        lo: 'ໃນລະດູຝົນ (ພຶດສະພາ ຫາ ຕຸລາ) ຢ່າໄປໂດຍບໍ່ຖາມສະພາບທາງນຳພວກເຮົາກ່ອນ ແຕ່ລະແຫຼ່ງບອກບໍ່ກົງກັນວ່າໄປໄດ້ຕະຫຼອດປີຫຼືບໍ່',
      },
      {
        en: 'Go with a local guide. Tourism Laos says this waterfall is reached with one, on foot or by boat.',
        th: 'ไปกับคนนำทางในพื้นที่ การท่องเที่ยวลาวระบุว่าน้ำตกนี้ต้องเดินเท้าหรือไปทางเรือกับคนนำทาง',
        lo: 'ໄປກັບຄົນນຳທາງໃນທ້ອງຖິ່ນ ການທ່ອງທ່ຽວລາວບອກວ່ານ້ຳຕົກນີ້ຕ້ອງຍ່າງ ຫຼື ໄປທາງເຮືອກັບຄົນນຳທາງ',
      },
      {
        en: 'The road is rough. Lonely Planet says to go only by motorbike or 4WD.',
        th: 'ทางไม่ดี Lonely Planet ให้ไปเฉพาะมอเตอร์ไซค์หรือรถขับเคลื่อนสี่ล้อ',
        lo: 'ທາງບໍ່ດີ Lonely Planet ໃຫ້ໄປສະເພາະລົດຈັກ ຫຼື ລົດຂັບເຄື່ອນສີ່ລໍ້',
      },
      {
        en: 'We have not confirmed the way for the last part, about 1.5 km in a straight line. Be ready to walk through the forest.',
        th: 'ช่วงสุดท้ายราว 1.5 กม. (วัดเป็นเส้นตรง) เรายังไม่ได้ยืนยันเส้นทาง เตรียมตัวเดินป่า',
        lo: 'ຊ່ວງສຸດທ້າຍປະມານ 1.5 ກມ (ວັດເປັນເສັ້ນຊື່) ພວກເຮົາຍັງບໍ່ໄດ້ຢືນຢັນເສັ້ນທາງ ກຽມຕົວຍ່າງປ່າ',
      },
      FAST_WATER, BE_READY, BACK_BY_3, FULL_TANK, USED_PATHS,
    ],
    sources: [TOURISM_LAOS, TRAVEL_ADVICE, { publisher: 'Lao News Agency (KPL)', title: 'Xeponglai waterfall', url: 'https://kpl.gov.la/EN/detail.aspx?id=76171' }, lonelyPlanet('Tat Sae Pong Lai', 'tat-sae-pong-lai/1625543')],
  },
  'nong-fa-lake': {
    km: 165, about: true, pinOnly: true,
    road: {
      en: 'A long way through the mountains, part of it a dirt road. Ask us before you go. Google Maps may lead you through Vietnam, so do not follow its route.',
      th: 'ทางไกลผ่านภูเขา บางช่วงเป็นทางดิน ถามเราก่อนไป Google Maps อาจพาอ้อมผ่านเวียดนาม อย่าไปตามเส้นทางนั้น',
      lo: 'ທາງໄກຜ່ານພູ ບາງຊ່ວງເປັນທາງດິນ ຖາມພວກເຮົາກ່ອນໄປ Google Maps ອາດພາອ້ອມຜ່ານຫວຽດນາມ ຢ່າໄປຕາມເສັ້ນທາງນັ້ນ',
    },
    before: [
      {
        en: 'Go only in the dry season. The road may be impassable in the rains (May to October).',
        th: 'ไปเฉพาะหน้าแล้ง หน้าฝน (พฤษภาคมถึงตุลาคม) ถนนอาจผ่านไม่ได้',
        lo: 'ໄປສະເພາະລະດູແລ້ງ ລະດູຝົນ (ພຶດສະພາ ຫາ ຕຸລາ) ທາງອາດຜ່ານບໍ່ໄດ້',
      },
      { en: 'Go with a local guide.', th: 'ไปกับคนนำทางในพื้นที่', lo: 'ໄປກັບຄົນນຳທາງໃນທ້ອງຖິ່ນ' },
      {
        en: 'It is about 330 km there and back. Settle where you will spend the night before you leave.',
        th: 'ไปกลับราว 330 กม. ตกลงเรื่องที่ค้างคืนให้เรียบร้อยก่อนออกเดินทาง',
        lo: 'ໄປກັບປະມານ 330 ກມ ຕົກລົງເລື່ອງບ່ອນພັກຄ້າງຄືນໃຫ້ຮຽບຮ້ອຍກ່ອນອອກເດີນທາງ',
      },
      {
        en: 'Ask your guide or the tourism office in Attapeu whether you need a permit. We have not confirmed this.',
        th: 'ถามคนนำทางหรือสำนักงานท่องเที่ยวอัตตะปือว่าต้องมีใบอนุญาตไหม เรื่องนี้เรายังไม่ได้ยืนยัน',
        lo: 'ຖາມຄົນນຳທາງ ຫຼື ຫ້ອງການທ່ອງທ່ຽວອັດຕະປື ວ່າຕ້ອງມີໃບອະນຸຍາດບໍ່ ເລື່ອງນີ້ພວກເຮົາຍັງບໍ່ໄດ້ຢືນຢັນ',
      },
      BE_READY, FULL_TANK, USED_PATHS,
    ],
    more: [{
      en: 'The lake lies high in the Dong Amphan protected area, with clear water and pine forest around it. People living nearby regard it as sacred.',
      th: 'ทะเลสาบอยู่บนเขาสูงในเขตอนุรักษ์ดงอำพาน น้ำใส รอบทะเลสาบเป็นป่าสน ชาวบ้านแถบนั้นถือว่าเป็นที่ศักดิ์สิทธิ์',
      lo: 'ໜອງຢູ່ເທິງພູສູງໃນເຂດສະຫງວນດົງອຳພານ ນ້ຳໃສ ອ້ອມໜອງເປັນປ່າໄມ້ແປກ ຊາວບ້ານແຖບນັ້ນຖືວ່າເປັນບ່ອນສັກສິດ',
    }],
    sources: [
      TOURISM_LAOS, TRAVEL_ADVICE, { publisher: 'Ecotourism Laos', title: 'Attapeu treks', url: 'https://www.ecotourismlaos.com/activities/attapeu_trk' },
      lonelyPlanet('Dong Amphan NPA', 'dong-amphan-npa/1543753'),
    ],
  },
}

const UNITS: Record<Lang, { km: string; h: string; min: string; about: string }> = {
  en: { km: 'km', h: 'h', min: 'min', about: 'about ' }, th: { km: 'กม.', h: 'ชม.', min: 'นาที', about: 'ประมาณ ' }, lo: { km: 'ກມ', h: 'ຊົ່ວໂມງ', min: 'ນາທີ', about: 'ປະມານ ' },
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
