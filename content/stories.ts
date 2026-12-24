// The words, pictures and sources of /history and /food. Only facts that have a source go in here.
import type { Lang } from '@/contexts/LanguageContext'

export type Text = Record<Lang, string>
export type Source = { title: string; publisher: string; url: string }
export type Photo = { src: string; alt: Text; credit: string; licence: string; url: string }

export const SOURCES = {
  tourismLaos: { publisher: 'Tourism Laos', title: 'Attapeu Province', url: 'https://www.tourismlaos.org/southern-provinces/attapeu-province/' },
  tourismLaosFood: { publisher: 'Tourism Laos', title: 'Food & Flavours', url: 'https://www.tourismlaos.org/welcome/food-flavours/' },
  saisettha: { publisher: 'Lonely Planet', title: 'Saisettha', url: 'https://www.lonelyplanet.com/points-of-interest/saisettha/1543699' },
  paAm: { publisher: 'Lonely Planet', title: 'Pa-Am', url: 'https://www.lonelyplanet.com/points-of-interest/pa-am/1543698' },
  reuters: { publisher: 'Thomson Reuters Foundation, 2018', title: 'Landmine risk for thousands displaced by floods in Laos', url: 'https://reliefweb.int/report/lao-peoples-democratic-republic/landmine-risk-thousands-displaced-floods-laos' },
  kpl: { publisher: 'Lao News Agency (KPL), 2019', title: 'Xepian-Xe Namnoy Saddle Dam Collapse Is Not Force Majeure, Says A Report', url: 'https://kpl.gov.la/detail.aspx?id=46262' },
  rivers: { publisher: 'International Rivers, 2020', title: 'The Xe Pian-Xe Namnoy Dam Disaster (PDF)', url: 'https://internationalrivers.org/ir-factsheet-2_year_xe_pian_dam_collapse_1_0' },
  rfa: { publisher: 'Radio Free Asia, 2023', title: 'Five years on, compensation yet to arrive for Lao dam collapse survivors', url: 'https://www.rfa.org/english/news/laos/dam-07212023101019.html' },
  uk: { publisher: 'UK government', title: 'Laos: safety and security', url: 'https://www.gov.uk/foreign-travel-advice/laos/safety-and-security' },
  canada: { publisher: 'Government of Canada', title: 'Travel advice for Laos', url: 'https://travel.gc.ca/destinations/laos' },
} satisfies Record<string, Source>

export type SourceId = keyof typeof SOURCES
export type Section = { id: string; title: Text; paragraphs: Text[]; list?: Text[]; sources: [SourceId, ...SourceId[]]; photo?: Photo }
// laoNote: shown to Lao readers until a Lao speaker has read the translation; then delete it
export type Story = { title: Text; intro: Text; laoNote?: string; sections: Section[] }

const LAO_UNCHECKED = 'ຂໍ້ຄວາມພາສາລາວໃນໜ້ານີ້ເປັນຄຳແປ ຍັງບໍ່ທັນມີຄົນລາວກວດ'

export const HISTORY: Story = {
  title: { en: 'History of Attapeu', th: 'ประวัติศาสตร์อัตตะปือ', lo: 'ປະຫວັດສາດອັດຕະປື' },
  intro: { en: 'From the Lane Xang kingdom to the flood of 2018', th: 'ตั้งแต่สมัยล้านช้างจนถึงน้ำท่วมปี 2018', lo: 'ແຕ່ສະໄໝລ້ານຊ້າງຈົນເຖິງນ້ຳຖ້ວມປີ 2018' },
  laoNote: LAO_UNCHECKED,
  sections: [
    {
      id: 'land', title: { en: 'Three rivers and a valley', th: 'แม่น้ำสามสายกับเมืองในหุบ', lo: 'ແມ່ນ້ຳສາມສາຍ ແລະ ເມືອງໃນຮ່ອມພູ' },
      paragraphs: [{
        en: 'Attapeu is in the far south-east of Laos. Vietnam lies to the east and Cambodia to the south. Three main rivers run through it: the Xekong, the Xe Kaman and the Xe Xou. The provincial capital sits in a wide valley with mountains around it.',
        th: 'อัตตะปืออยู่ทางตะวันออกเฉียงใต้สุดของลาว ทิศตะวันออกติดเวียดนาม ทิศใต้ติดกัมพูชา มีแม่น้ำสายหลักสามสาย คือ เซกอง เซกะหมาน และเซซู ตัวเมืองเอกอยู่ในหุบกว้าง มีภูเขาล้อมรอบ',
        lo: 'ອັດຕະປືຢູ່ທາງຕາເວັນອອກສ່ຽງໃຕ້ສຸດຂອງລາວ ທິດຕາເວັນອອກຕິດກັບຫວຽດນາມ ທິດໃຕ້ຕິດກັບກຳປູເຈຍ ມີແມ່ນ້ຳສາຍຫຼັກສາມສາຍ ຄື ເຊກອງ ເຊກະໝານ ແລະ ເຊຊູ ຕົວເມືອງເອກຂອງແຂວງຢູ່ໃນຮ່ອມພູກວ້າງ ມີພູອ້ອມຮອບ',
      }], sources: ['tourismLaos'],
    },
    {
      id: 'stupa', title: { en: 'The king and the stupa', th: 'พระเจ้าไชยเชษฐากับพระธาตุ', lo: 'ພະເຈົ້າໄຊເຊດຖາ ແລະ ພະທາດ' },
      paragraphs: [{
        en: 'The province traces its history to the Lane Xang kingdom of the 16th century. King Saysetthathirath, one of the rulers of Lane Xang, died in this area. The year usually given is 1571. Local people believe that an old stupa in Saysettha district holds his remains.',
        th: 'เรื่องราวของแขวงนี้ย้อนไปได้ถึงสมัยอาณาจักรล้านช้างในคริสต์ศตวรรษที่ 16 พระเจ้าไชยเชษฐาธิราช กษัตริย์ล้านช้าง สิ้นพระชนม์ในแถบนี้ ปีที่มักอ้างถึงคือ ค.ศ. 1571 คนในพื้นที่เชื่อว่าพระธาตุเก่าในเมืองไชยเชษฐาเป็นที่เก็บพระอัฐิของพระองค์',
        lo: 'ເລື່ອງລາວຂອງແຂວງນີ້ຍ້ອນໄປເຖິງສະໄໝອານາຈັກລ້ານຊ້າງໃນສະຕະວັດທີ 16 ພະເຈົ້າໄຊເຊດຖາທິລາດ ກະສັດແຫ່ງລ້ານຊ້າງ ສິ້ນພະຊົນໃນເຂດນີ້ ປີທີ່ມັກອ້າງເຖິງແມ່ນ ຄ.ສ. 1571 ຄົນໃນພື້ນທີ່ເຊື່ອວ່າທາດເກົ່າໃນເມືອງໄຊເຊດຖາເປັນບ່ອນເກັບອັດຖິຂອງພະອົງ',
      }, {
        en: 'Sources give different dates for the stupa, and one guidebook says it has been rebuilt. Tourism Laos points to its handmade bricks, which contain grains of rice, as a sign of its age. It stands at a temple, so dress and behave as you would at any place of worship.',
        th: 'ปีที่สร้างพระธาตุ แต่ละแหล่งบอกไม่ตรงกัน และหนังสือนำเที่ยวเล่มหนึ่งระบุว่าเคยสร้างขึ้นใหม่ การท่องเที่ยวลาวชี้ให้ดูอิฐทำมือที่มีเมล็ดข้าวปนอยู่ ว่าเป็นหลักฐานของความเก่าแก่ พระธาตุอยู่ในวัด ควรแต่งกายและวางตัวให้เหมาะสม',
        lo: 'ປີທີ່ສ້າງພະທາດ ແຕ່ລະແຫຼ່ງບອກບໍ່ກົງກັນ ແລະ ປຶ້ມນຳທ່ຽວຫົວໜຶ່ງບອກວ່າເຄີຍສ້າງຄືນໃໝ່ ການທ່ອງທ່ຽວລາວຊີ້ໃຫ້ເບິ່ງດິນຈີ່ເຮັດດ້ວຍມືທີ່ມີເມັດເຂົ້າປົນຢູ່ ວ່າເປັນຫຼັກຖານຂອງຄວາມເກົ່າແກ່ ພະທາດຢູ່ໃນວັດ ຄວນນຸ່ງຖື ແລະ ວາງຕົວໃຫ້ເໝາະສົມ',
      }], sources: ['tourismLaos', 'saisettha'],
    },
    {
      id: 'war', title: { en: 'The war years', th: 'ช่วงสงคราม', lo: 'ຊ່ວງສົງຄາມ' },
      paragraphs: [{
        en: 'During the war in Vietnam, part of the Ho Chi Minh Trail ran through the east of the province, and the area was heavily bombed. The province later became known as the "Land of Heroism" for its part in the revolution.',
        th: 'ช่วงสงครามเวียดนาม เส้นทางโฮจิมินห์ส่วนหนึ่งตัดผ่านด้านตะวันออกของแขวง พื้นที่แถบนี้จึงถูกทิ้งระเบิดอย่างหนัก ต่อมาแขวงนี้ได้ชื่อในภาษาอังกฤษว่า "Land of Heroism" จากบทบาทในการปฏิวัติ',
        lo: 'ໃນຊ່ວງສົງຄາມຫວຽດນາມ ບາງສ່ວນຂອງເສັ້ນທາງໂຮຈິມິນຜ່ານທາງຕາເວັນອອກຂອງແຂວງ ເຂດນີ້ຈຶ່ງຖືກຖິ້ມລະເບີດຢ່າງໜັກ ຕໍ່ມາແຂວງນີ້ໄດ້ຊື່ໃນພາສາອັງກິດວ່າ "Land of Heroism" ຍ້ອນບົດບາດໃນການປະຕິວັດ',
      }, {
        en: 'Unexploded bombs are still in the ground. In 2018 the United Nations described Attapeu as highly contaminated.',
        th: 'ระเบิดที่ยังไม่ทำงานยังตกค้างอยู่ในดิน เมื่อปี 2018 สหประชาชาติระบุว่าอัตตะปือมีการปนเปื้อนสูง',
        lo: 'ລະເບີດທີ່ບໍ່ທັນແຕກຍັງຕົກຄ້າງຢູ່ໃນດິນ ໃນປີ 2018 ສະຫະປະຊາຊາດລະບຸວ່າອັດຕະປືມີການປົນເປື້ອນສູງ',
      }], sources: ['tourismLaos', 'paAm', 'reuters'],
    },
    {
      id: 'flood', title: { en: 'The flood of 2018', th: 'น้ำท่วมจากเขื่อนแตก ปี 2018', lo: 'ນ້ຳຖ້ວມຍ້ອນເຂື່ອນແຕກ ປີ 2018' },
      paragraphs: [{
        en: 'On 23 July 2018, a dam in the Xe Pian-Xe Namnoy hydropower project failed. Water swept through 19 villages in Attapeu. Seventy-one people died or were never found, and thousands lost their homes.',
        th: 'วันที่ 23 กรกฎาคม 2018 เขื่อนส่วนหนึ่งของโครงการไฟฟ้าพลังน้ำเซเปียน-เซน้ำน้อยพังลง น้ำไหลท่วม 19 หมู่บ้านในอัตตะปือ มีผู้เสียชีวิตและสูญหายรวม 71 คน อีกหลายพันคนไม่มีบ้านอยู่',
        lo: 'ວັນທີ 23 ກໍລະກົດ 2018 ເຂື່ອນສ່ວນໜຶ່ງຂອງໂຄງການໄຟຟ້ານ້ຳຕົກເຊປຽນ-ເຊນ້ຳນ້ອຍພັງລົງ ນ້ຳໄຫຼຖ້ວມ 19 ບ້ານໃນອັດຕະປື ມີຜູ້ເສຍຊີວິດ ແລະ ສູນຫາຍລວມ 71 ຄົນ ອີກຫຼາຍພັນຄົນບໍ່ມີເຮືອນຢູ່',
      }, {
        en: "A panel of independent experts, whose findings were released by the Lao government in 2019, concluded that the failure began in the dam's foundation and could have been prevented. The developers did not accept the report. Five years after the flood, some survivors said they were still waiting for full compensation.",
        th: 'คณะผู้เชี่ยวชาญอิสระ ซึ่งรัฐบาลลาวเปิดเผยผลสอบในปี 2019 สรุปว่าความเสียหายเริ่มจากฐานรากของเขื่อน และเป็นเรื่องที่ป้องกันได้ ฝ่ายผู้พัฒนาโครงการไม่ยอมรับรายงานนี้ ผ่านไปห้าปี ผู้ประสบภัยบางส่วนยังบอกว่าได้เงินชดเชยไม่ครบ',
        lo: 'ຄະນະຊ່ຽວຊານອິດສະຫຼະ ເຊິ່ງລັດຖະບານລາວເປີດເຜີຍຜົນການສືບສວນໃນປີ 2019 ສະຫຼຸບວ່າຄວາມເສຍຫາຍເລີ່ມຈາກຮາກຖານຂອງເຂື່ອນ ແລະ ເປັນເລື່ອງທີ່ປ້ອງກັນໄດ້ ຝ່າຍຜູ້ພັດທະນາໂຄງການບໍ່ຍອມຮັບລາຍງານນີ້ ຜ່ານໄປຫ້າປີ ຜູ້ປະສົບໄພບາງສ່ວນຍັງບອກວ່າໄດ້ເງິນຊົດເຊີຍບໍ່ຄົບ',
      }, {
        en: 'People here lost family, houses and farmland. If you pass through Sanamxay district, remember that these are villages where people live, not sights. Ask before taking photographs, and let people decide whether they want to talk about it.',
        th: 'คนที่นี่เสียทั้งคนในครอบครัว บ้าน และที่นา ถ้าผ่านไปทางเมืองสนามไซ ขอให้นึกไว้ว่าเป็นหมู่บ้านที่มีคนอยู่จริง ไม่ใช่จุดชมวิว ขออนุญาตก่อนถ่ายรูป และให้เขาเป็นคนเลือกเองว่าอยากเล่าหรือไม่',
        lo: 'ຄົນຢູ່ນີ້ເສຍທັງຄົນໃນຄອບຄົວ ເຮືອນ ແລະ ທົ່ງນາ ຖ້າຜ່ານໄປທາງເມືອງສະໜາມໄຊ ຂໍໃຫ້ຄິດໄວ້ວ່າເປັນບ້ານທີ່ມີຄົນຢູ່ແທ້ ບໍ່ແມ່ນບ່ອນຊົມວິວ ຂໍອະນຸຍາດກ່ອນຖ່າຍຮູບ ແລະ ໃຫ້ເຂົາເຈົ້າເລືອກເອງວ່າຢາກເລົ່າຫຼືບໍ່',
      }], sources: ['rivers', 'rfa', 'kpl'],
    },
    {
      id: 'safety', title: { en: 'Before you travel around the province', th: 'ก่อนเดินทางในแขวง', lo: 'ກ່ອນເດີນທາງໃນແຂວງ' },
      paragraphs: [{
        en: "Read your own government's current travel advice for Laos before the trip.",
        th: 'ก่อนเดินทาง อ่านคำแนะนำล่าสุดสำหรับลาวจากรัฐบาลประเทศของคุณ',
        lo: 'ກ່ອນເດີນທາງ ໃຫ້ອ່ານຄຳແນະນຳລ່າສຸດກ່ຽວກັບລາວຈາກລັດຖະບານປະເທດຂອງທ່ານ',
      }],
      list: [{
        en: 'Keep to main roads and routes in rural areas. Do not walk on unmarked trails or across fields.',
        th: 'นอกเมืองให้ใช้ถนนและเส้นทางหลัก อย่าเดินเข้าทางที่ไม่มีเครื่องหมายหรือเดินตัดทุ่ง',
        lo: 'ນອກເມືອງໃຫ້ໃຊ້ຖະໜົນ ແລະ ເສັ້ນທາງຫຼັກ ຢ່າຍ່າງເຂົ້າທາງທີ່ບໍ່ມີເຄື່ອງໝາຍ ຫຼື ຍ່າງຕັດທົ່ງ',
      }, {
        en: 'Do not touch or pick up metal objects. Look out for warning signs, and tell the local authorities about anything suspicious.',
        th: 'อย่าจับหรือเก็บวัตถุโลหะ สังเกตป้ายเตือน เจอของน่าสงสัยให้แจ้งเจ้าหน้าที่ในพื้นที่',
        lo: 'ຢ່າຈັບ ຫຼື ເກັບວັດຖຸໂລຫະ ສັງເກດປ້າຍເຕືອນ ພົບສິ່ງທີ່ໜ້າສົງໄສໃຫ້ແຈ້ງເຈົ້າໜ້າທີ່ໃນພື້ນທີ່',
      }, {
        en: 'Take more care after floods and landslides, which can uncover or move old explosives.',
        th: 'หลังน้ำท่วมหรือดินถล่มต้องระวังเป็นพิเศษ เพราะระเบิดเก่าอาจโผล่ขึ้นมาหรือเคลื่อนที่',
        lo: 'ຫຼັງນ້ຳຖ້ວມ ຫຼື ດິນເຈື່ອນ ຕ້ອງລະວັງເປັນພິເສດ ເພາະລະເບີດເກົ່າອາດໂຜ່ຂຶ້ນມາ ຫຼື ເຄື່ອນທີ່',
      }, {
        en: 'Go with a local guide if you want to see parts of the old trail.',
        th: 'ถ้าอยากดูเส้นทางโฮจิมินห์ ให้ไปกับคนนำทางในพื้นที่',
        lo: 'ຖ້າຢາກເບິ່ງເສັ້ນທາງໂຮຈິມິນ ໃຫ້ໄປກັບຄົນນຳທາງໃນພື້ນທີ່',
      }, {
        en: 'The rainy season normally runs from May to October and can last into November. Rivers can rise within hours, so ask about the road before you leave.',
        th: 'หน้าฝนปกติอยู่ราวเดือนพฤษภาคมถึงตุลาคม และอาจยาวถึงพฤศจิกายน น้ำในแม่น้ำขึ้นได้ภายในไม่กี่ชั่วโมง ถามสภาพถนนก่อนออกเดินทาง',
        lo: 'ລະດູຝົນປົກກະຕິຢູ່ປະມານເດືອນພຶດສະພາຫາຕຸລາ ແລະ ອາດຍາວເຖິງພະຈິກ ນ້ຳໃນແມ່ນ້ຳຂຶ້ນໄດ້ພາຍໃນບໍ່ເທົ່າໃດຊົ່ວໂມງ ໃຫ້ຖາມສະພາບຖະໜົນກ່ອນອອກເດີນທາງ',
      }], sources: ['uk', 'canada', 'reuters', 'tourismLaos'],
    },
  ],
}

// No source names a dish as belonging to Attapeu, so this page is about food eaten across Laos.
export const FOOD: Story = {
  title: { en: 'Lao food', th: 'อาหารลาว', lo: 'ອາຫານລາວ' },
  intro: {
    en: 'Dishes eaten across Laos, and the morning market in Attapeu',
    th: 'อาหารที่กินกันทั่วลาว และตลาดเช้าในอัตตะปือ',
    lo: 'ອາຫານທີ່ກິນກັນທົ່ວລາວ ແລະ ຕະຫຼາດເຊົ້າໃນອັດຕະປື',
  },
  laoNote: LAO_UNCHECKED,
  sections: [
    {
      id: 'rice', title: { en: 'Sticky rice', th: 'ข้าวเหนียว', lo: 'ເຂົ້າໜຽວ' },
      paragraphs: [{
        en: 'Sticky rice (khao niew) is steamed in a bamboo basket and eaten with most meals.',
        th: 'ข้าวเหนียวนึ่งในหวดไม้ไผ่ กินกับอาหารเกือบทุกมื้อ',
        lo: 'ເຂົ້າໜຽວໜຶ້ງໃນຫວດໄມ້ໄຜ່ ກິນກັບອາຫານເກືອບທຸກຄາບ',
      }], sources: ['tourismLaosFood'],
    },
    {
      id: 'dishes', title: { en: 'Dishes to know', th: 'อาหารที่ควรรู้จัก', lo: 'ອາຫານທີ່ຄວນຮູ້ຈັກ' },
      paragraphs: [{
        en: 'These are eaten in many parts of the country and are not particular to Attapeu. Many are seasoned with padaek, a fermented fish sauce, so ask if you do not eat fish.',
        th: 'อาหารเหล่านี้กินกันหลายที่ในลาว ไม่ใช่ของอัตตะปือโดยเฉพาะ หลายอย่างใส่ปลาร้า ใครไม่กินปลาควรถามก่อน',
        lo: 'ອາຫານເຫຼົ່ານີ້ກິນກັນຫຼາຍບ່ອນໃນລາວ ບໍ່ແມ່ນຂອງອັດຕະປືໂດຍສະເພາະ ຫຼາຍຢ່າງໃສ່ປາແດກ ຜູ້ທີ່ບໍ່ກິນປາຄວນຖາມກ່ອນ',
      }],
      list: [
        { en: 'Grilled chicken (ping kai): marinated with herbs and garlic, cooked over charcoal', th: 'ไก่ย่าง (ปิ้งไก่): หมักสมุนไพรและกระเทียม ย่างด้วยถ่าน', lo: 'ປີ້ງໄກ່: ໝັກສະໝຸນໄພ ແລະ ກະທຽມ ປີ້ງດ້ວຍຖ່ານ' },
        { en: 'Papaya salad (tam mak hoong): green papaya with lime, chilli and padaek', th: 'ตำหมากหุ่ง: มะละกอดิบ มะนาว พริก และปลาร้า', lo: 'ຕຳໝາກຫຸ່ງ: ໝາກຫຸ່ງດິບ ໝາກນາວ ໝາກເຜັດ ແລະ ປາແດກ' },
        { en: 'Larb: minced meat or fish with toasted rice powder and fresh herbs', th: 'ลาบ: เนื้อหรือปลาสับ ใส่ข้าวคั่วและผักหอม', lo: 'ລາບ: ຊີ້ນ ຫຼື ປາຟັກ ໃສ່ເຂົ້າຄົ່ວ ແລະ ຜັກຫອມ' },
        { en: 'Bamboo shoot soup (gaeng nor mai): bamboo shoots with yanang leaf juice and padaek', th: 'แกงหน่อไม้: หน่อไม้ในน้ำใบย่านาง ใส่ปลาร้า', lo: 'ແກງໜໍ່ໄມ້: ໜໍ່ໄມ້ໃນນ້ຳໃບຢານາງ ໃສ່ປາແດກ' },
        { en: 'Lao sausage (sai gok): pork with herbs', th: 'ไส้กรอกลาว: หมูใส่สมุนไพร', lo: 'ໄສ້ກອກລາວ: ຊີ້ນໝູໃສ່ສະໝຸນໄພ' },
      ], sources: ['tourismLaosFood'],
    },
    {
      id: 'market', title: { en: 'In Attapeu', th: 'ในอัตตะปือ', lo: 'ໃນອັດຕະປື' },
      paragraphs: [{
        en: "Go to the traditional market early in the morning. People from many of the province's ethnic groups buy and sell there. Potters in Attapeu still make the large jars used for rice wine, called lao hai.",
        th: 'ตลาดพื้นเมืองควรไปแต่เช้า คนหลายชนเผ่าในแขวงมาซื้อขายกันที่นั่น ช่างปั้นในอัตตะปือยังทำไหใบใหญ่สำหรับใส่เหล้าไห',
        lo: 'ຕະຫຼາດພື້ນເມືອງຄວນໄປແຕ່ເຊົ້າ ຄົນຫຼາຍຊົນເຜົ່າໃນແຂວງມາຊື້ຂາຍກັນຢູ່ຫັ້ນ ຊ່າງປັ້ນໃນອັດຕະປືຍັງເຮັດໄຫໃຫຍ່ສຳລັບໃສ່ເຫຼົ້າໄຫ',
      }], sources: ['tourismLaos'],
    },
  ],
}
