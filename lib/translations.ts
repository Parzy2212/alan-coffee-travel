import type { Lang } from '@/contexts/LanguageContext'

type S = { en: string; lo: string; th: string }

const strings = {
  // ── Homepage, menu bar and footer (2026-12) ──────────────────────────
  nav_whatsapp: { en: 'WhatsApp us', lo: 'ທັກ WhatsApp', th: 'ทัก WhatsApp' },
  nav_menu: { en: 'Menu', lo: 'ເມນູ', th: 'เมนู' },
  nav_close: { en: 'Close menu', lo: 'ປິດເມນູ', th: 'ปิดเมนู' },
  wa_hello: { en: 'Hello, I have a question about Attapeu.', lo: 'ສະບາຍດີ ຢາກສອບຖາມເລື່ອງອັດຕະປື', th: 'สวัสดี อยากสอบถามเรื่องอัตตะปือ' },
  wa_room: { en: 'Hello, do you have a room free? Dates: … Number of guests: …', lo: 'ສະບາຍດີ ມີຫ້ອງຫວ່າງບໍ? ວັນທີ: … ຈຳນວນຄົນ: …', th: 'สวัสดี มีห้องว่างไหม วันที่: … จำนวนคน: …' },
  home_see_places: { en: 'See places to visit', lo: 'ເບິ່ງບ່ອນທ່ຽວ', th: 'ดูที่เที่ยว' },
  home_place_title: { en: 'Sae Pong Lai Waterfall', lo: 'ນ້ຳຕົກແຊປ່ອງໄລ', th: 'น้ำตกเซปองลาย' },
  home_place_text: { en: 'A waterfall in several steps over volcanic rock, falling into a wide pool. On a clear day you can see a rainbow in the spray.', lo: 'ນ້ຳຕົກຫຼາຍຊັ້ນເທິງຫີນພູເຂົາໄຟ ໄຫຼລົງອ່າງນ້ຳກວ້າງ ມື້ທີ່ຟ້າແຈ້ງຈະເຫັນຮຸ້ງກິນນ້ຳໃນລະອອງນ້ຳ', th: 'น้ำตกหลายชั้นบนหินภูเขาไฟ ไหลลงแอ่งน้ำกว้าง วันที่ฟ้าเปิดจะเห็นรุ้งในละอองน้ำ' },
  home_place_where: { en: 'Attapeu province', lo: 'ແຂວງອັດຕະປື', th: 'แขวงอัตตะปือ' },
  home_place_walk: { en: 'Park where the road ends, then walk through the forest', lo: 'ຈອດລົດສຸດທາງ ແລ້ວຍ່າງປ່າຕໍ່', th: 'จอดรถสุดถนน แล้วเดินป่าต่อ' },
  home_place_signal: { en: 'No phone signal. Download the map before you leave.', lo: 'ບໍ່ມີສັນຍານໂທລະສັບ ໂຫຼດແຜນທີ່ໄວ້ກ່ອນອອກເດີນທາງ', th: 'ไม่มีสัญญาณโทรศัพท์ โหลดแผนที่ก่อนออกเดินทาง' },
  home_place_how: { en: 'How to get there', lo: 'ເບິ່ງວິທີໄປ', th: 'ดูวิธีไป' },
  home_who_title: { en: 'Ask someone who has been there', lo: 'ຖາມຄົນທີ່ເຄີຍໄປມາແລ້ວ', th: 'ถามคนที่ไปมาแล้วจริง' },
  home_who_text: { en: 'Alan answers the messages in person, speaks Thai and Lao, and is learning English. Write in any language.', lo: 'Alan ຕອບຂໍ້ຄວາມເອງ ເວົ້າໄທ ແລະ ລາວໄດ້ ພາສາອັງກິດກຳລັງຮຽນ ພິມມາໄດ້ທຸກພາສາ', th: 'Alan ตอบข้อความเอง พูดไทยและลาวได้ ภาษาอังกฤษกำลังเรียน พิมพ์มาได้ทุกภาษา' },
  nav_history: { en: 'History', lo: 'ປະຫວັດສາດ', th: 'ประวัติศาสตร์' },
  home_title: { en: 'Get to know Attapeu\nbefore you go', lo: 'ຮູ້ຈັກອັດຕະປື\nກ່ອນອອກເດີນທາງ', th: 'รู้จักอัตตะปือ\nก่อนออกเดินทาง' },
  home_sub: { en: 'Places to visit and stories from a province in southern Laos', lo: 'ບ່ອນທ່ຽວ ແລະ ເລື່ອງເລົ່າຂອງແຂວງທາງໃຕ້ຂອງລາວ', th: 'ที่เที่ยวและเรื่องเล่าของแขวงทางใต้ของลาว' },
  home_open_map: { en: 'Open the map', lo: 'ເປີດແຜນທີ່', th: 'เปิดแผนที่' },
  home_ask_whatsapp: { en: 'Ask on WhatsApp', lo: 'ຖາມທາງ WhatsApp', th: 'ถามทาง WhatsApp' },
  home_history_title: { en: 'Rivers\nand an old stupa', lo: 'ເມືອງຂອງແມ່ນ້ຳ\nແລະ ທາດເກົ່າ', th: 'เมืองของแม่น้ำ\nและพระธาตุเก่า' },
  home_history_sub: { en: 'Good to know before you see them yourself', lo: 'ເລື່ອງທີ່ຄວນຮູ້ກ່ອນໄປເຫັນຂອງຈິງ', th: 'เรื่องที่ควรรู้ก่อนไปเห็นของจริง' },
  home_stupa_title: { en: 'That Saysettha stupa', lo: 'ພະທາດໄຊເຊດຖາ', th: 'พระธาตุไชยเชษฐา' },
  home_stupa_text: { en: 'An old stupa in Saysettha district. Local people believe it holds the remains of King Saysetthathirath of the Lane Xang kingdom.', lo: 'ທາດເກົ່າໃນເມືອງໄຊເຊດຖາ ຄົນໃນພື້ນທີ່ເຊື່ອວ່າເປັນບ່ອນເກັບອັດຖິຂອງພະເຈົ້າໄຊເຊດຖາທິລາດ ກະສັດແຫ່ງອານາຈັກລ້ານຊ້າງ', th: 'พระธาตุเก่าในเมืองไชยเชษฐา คนในพื้นที่เชื่อว่าเป็นที่เก็บพระอัฐิของพระเจ้าไชยเชษฐาธิราช กษัตริย์แห่งอาณาจักรล้านช้าง' },
  home_trail_title: { en: 'Ho Chi Minh Trail', lo: 'ເສັ້ນທາງໂຮຈິມິນ', th: 'เส้นทางโฮจิมินห์' },
  home_trail_text: { en: 'Part of this wartime supply route ran through the province, and parts of it can still be visited from Attapeu.', lo: 'ບາງສ່ວນຂອງເສັ້ນທາງຂົນສົ່ງໃນສະໄໝສົງຄາມຜ່ານແຂວງນີ້ ແລະ ຍັງໄປເບິ່ງໄດ້ຈາກອັດຕະປື', th: 'บางส่วนของเส้นทางลำเลียงในสมัยสงครามผ่านแขวงนี้ และยังตามไปดูได้จากอัตตะปือ' },
  home_rivers_title: { en: 'Three rivers', lo: 'ແມ່ນ້ຳສາມສາຍ', th: 'แม่น้ำสามสาย' },
  home_rivers_text: { en: 'The Xekong, Xe Kaman and Xe Xou all run through the province.', lo: 'ເຊກອງ ເຊກະໝານ ແລະ ເຊຊູ ແມ່ນແມ່ນ້ຳໃນແຂວງນີ້', th: 'เซกอง เซกะหมาน และเซซู คือแม่น้ำในแขวงนี้' },
  home_source: { en: 'Source: Tourism Laos', lo: 'ທີ່ມາ: ການທ່ອງທ່ຽວລາວ', th: 'ที่มา: การท่องเที่ยวลาว' },
  home_river_alt: { en: 'A river in the forest', lo: 'ແມ່ນ້ຳກາງປ່າ', th: 'แม่น้ำกลางป่า' },
  home_tours_text: { en: 'Tours are not open yet. We will announce it on this page.', lo: 'ທົວຍັງບໍ່ທັນເປີດຮັບ ເມື່ອເປີດຈະແຈ້ງຢູ່ໜ້ານີ້', th: 'ทัวร์ยังไม่เปิดรับ เมื่อเปิดจะประกาศที่หน้านี้' },
  home_stay_title: { en: 'A place to stay in Attapeu', lo: 'ຫາບ່ອນພັກໃນອັດຕະປື', th: 'หาที่พักในอัตตะปือ' },
  home_stay_text: { en: 'Alan has rooms you can book on Airbnb', lo: 'Alan ມີຫ້ອງພັກໃຫ້ຈອງຜ່ານ Airbnb', th: 'Alan มีห้องพักให้จองผ่าน Airbnb' },
  home_stay_button: { en: 'See the rooms on Airbnb', lo: 'ເບິ່ງຫ້ອງໃນ Airbnb', th: 'ดูห้องบน Airbnb' },
  footer_name: { en: 'Alan Coffee & Travel, Attapeu, Laos', lo: 'Alan Coffee & Travel ອັດຕະປື ລາວ', th: 'Alan Coffee & Travel อัตตะปือ ลาว' },
  footer_join: { en: 'Become a guide', lo: 'ສະໝັກເປັນໄກດ໌', th: 'สมัครเป็นไกด์' },
  footer_staff: { en: 'For staff', lo: 'ສຳລັບພະນັກງານ', th: 'สำหรับพนักงาน' },

  // ── About and contact ──
  about_intro: { en: 'Alan Coffee & Travel is in Attapeu, in the south of Laos. This site is about Attapeu: places to visit, and how to reach us.', lo: 'Alan Coffee & Travel ຢູ່ອັດຕະປື ພາກໃຕ້ຂອງລາວ ເວັບນີ້ເລົ່າເລື່ອງອັດຕະປື ບ່ອນທ່ຽວ ແລະ ຊ່ອງທາງຕິດຕໍ່ເຮົາ', th: 'Alan Coffee & Travel อยู่ที่อัตตะปือ ทางใต้ของลาว เว็บนี้เล่าเรื่องอัตตะปือ ที่เที่ยว และช่องทางติดต่อเรา' },
  about_places: { en: 'Places', lo: 'ບ່ອນທ່ຽວ', th: 'ที่เที่ยว' },
  about_places_text: { en: 'Start with Sae Pong Lai Waterfall, with pictures and a pin on the map.', lo: 'ເລີ່ມຈາກນ້ຳຕົກແຊປ່ອງໄລ ມີຮູບ ແລະ ໝຸດໃນແຜນທີ່', th: 'เริ่มจากน้ำตกเซปองลาย มีรูปและหมุดบนแผนที่' },
  about_places_link: { en: 'See the places', lo: 'ເບິ່ງບ່ອນທ່ຽວ', th: 'ดูที่เที่ยว' },
  about_guide: { en: 'Guide', lo: 'ໄກດ໌', th: 'ไกด์' },
  about_guide_text: { en: 'Our guide speaks Thai and Lao, and is learning English. Tours are not open yet.', lo: 'ໄກດ໌ຂອງເຮົາເວົ້າໄທ ແລະ ລາວ ກຳລັງຮຽນອັງກິດ ທົວຍັງບໍ່ທັນເປີດ', th: 'ไกด์ของเราพูดไทยและลาว กำลังเรียนอังกฤษ ทัวร์ยังไม่เปิด' },
  about_rooms_text: { en: 'We also have rooms in Attapeu.', lo: 'ເຮົາມີຫ້ອງພັກຢູ່ອັດຕະປືນຳ', th: 'เรามีห้องพักในอัตตะปือด้วย' },
  about_rooms_link: { en: 'Ask about a room', lo: 'ຖາມເລື່ອງຫ້ອງພັກ', th: 'ถามเรื่องห้องพัก' },
  about_cafe: { en: 'Café', lo: 'ຮ້ານກາເຟ', th: 'ร้านกาแฟ' },
  about_cafe_text: { en: 'The café is not open yet. We will say so here when it opens.', lo: 'ຮ້ານກາເຟຍັງບໍ່ທັນເປີດ ເມື່ອເປີດຈະແຈ້ງຢູ່ນີ້', th: 'ร้านกาแฟยังไม่เปิด เมื่อเปิดจะแจ้งที่นี่' },
  contact_title: { en: 'Contact us', lo: 'ຕິດຕໍ່ເຮົາ', th: 'ติดต่อเรา' },
  contact_intro: { en: 'Ask about Attapeu, the places or a room. You can write in Thai, Lao or English.', lo: 'ຖາມເລື່ອງອັດຕະປື ບ່ອນທ່ຽວ ຫຼື ຫ້ອງພັກໄດ້ ຂຽນເປັນໄທ ລາວ ຫຼື ອັງກິດກໍໄດ້', th: 'ถามเรื่องอัตตะปือ ที่เที่ยว หรือห้องพักได้ เขียนเป็นไทย ลาว หรืออังกฤษก็ได้' },
  contact_whatsapp: { en: 'Write on WhatsApp', lo: 'ຂຽນຫາທາງ WhatsApp', th: 'ส่งข้อความทาง WhatsApp' },
  contact_call: { en: 'Call', lo: 'ໂທ', th: 'โทร' },
  contact_where: { en: 'Where we are', lo: 'ທີ່ຕັ້ງ', th: 'ที่ตั้ง' },
  contact_where_text: { en: 'Attapeu, Laos. Ask us for the way on WhatsApp.', lo: 'ອັດຕະປື ລາວ ຖາມທາງໄດ້ທາງ WhatsApp', th: 'อัตตะปือ ลาว ถามทางได้ทาง WhatsApp' },

  // ── Requests from visitors ──
  gp_contact: { en: 'Ask about this guide', lo: 'ຖາມເລື່ອງໄກດ໌ຄົນນີ້', th: 'ถามเรื่องไกด์คนนี้' },
  inq_name: { en: 'Your name', lo: 'ຊື່', th: 'ชื่อ' },
  inq_phone: { en: 'WhatsApp or phone', lo: 'WhatsApp ຫຼື ເບີໂທ', th: 'WhatsApp หรือเบอร์โทร' },
  inq_email: { en: 'Email', lo: 'ອີເມວ', th: 'อีเมล' },
  inq_contact_hint: { en: 'Give a phone number or an email so we can answer.', lo: 'ໃສ່ເບີໂທ ຫຼື ອີເມວ ຢ່າງໃດຢ່າງໜຶ່ງ ເພື່ອໃຫ້ເຮົາຕອບໄດ້', th: 'ใส่เบอร์โทรหรืออีเมลอย่างใดอย่างหนึ่ง เพื่อให้เราตอบกลับได้' },
  inq_optional: { en: 'optional', lo: 'ບໍ່ໃສ່ກໍໄດ້', th: 'ไม่ใส่ก็ได้' },
  inq_country: { en: 'Country', lo: 'ປະເທດ', th: 'ประเทศ' },
  inq_date: { en: 'Date', lo: 'ວັນທີ', th: 'วันที่' },
  inq_group: { en: 'People', lo: 'ຈຳນວນຄົນ', th: 'จำนวนคน' },
  inq_province: { en: 'Province', lo: 'ແຂວງ', th: 'แขวง' },
  inq_specialties: { en: 'Places or trips you know well', lo: 'ບ່ອນ ຫຼື ເສັ້ນທາງທີ່ຊຳນານ', th: 'ที่หรือเส้นทางที่ชำนาญ' },
  inq_message: { en: 'Message', lo: 'ຂໍ້ຄວາມ', th: 'ข้อความ' },
  inq_submit: { en: 'Send', lo: 'ສົ່ງ', th: 'ส่ง' },
  inq_sending: { en: 'Sending', lo: 'ກຳລັງສົ່ງ', th: 'กำลังส่ง' },
  inq_close: { en: 'Close', lo: 'ປິດ', th: 'ปิด' },
  inq_note: { en: 'Tours are not open yet. You can ask us anything; this is not a booking.', lo: 'ທົວຍັງບໍ່ທັນເປີດ ຖາມໄດ້ທຸກເລື່ອງ ອັນນີ້ບໍ່ແມ່ນການຈອງ', th: 'ทัวร์ยังไม่เปิด ถามได้ทุกเรื่อง ข้อความนี้ไม่ใช่การจอง' },
  inq_saved: { en: 'We have your message', lo: 'ໄດ້ຮັບຂໍ້ຄວາມແລ້ວ', th: 'ได้รับข้อความแล้ว' },
  inq_number: { en: 'Your number:', lo: 'ເລກທີຂອງທ່ານ:', th: 'เลขที่ของคุณ:' },
  inq_saved_text: { en: 'We will answer to the phone number or email you gave.', lo: 'ເຮົາຈະຕອບກັບທາງເບີໂທ ຫຼື ອີເມວ ທີ່ໃຫ້ໄວ້', th: 'เราจะตอบกลับทางเบอร์โทรหรืออีเมลที่ให้ไว้' },
  inq_not_saved: { en: 'Not sent yet. Your text is still here.', lo: 'ຍັງບໍ່ໄດ້ສົ່ງ ຂໍ້ຄວາມຍັງຢູ່ຄົບ', th: 'ยังไม่ได้ส่ง ข้อความที่พิมพ์ยังอยู่ครบ' },
  inq_problem_contact: { en: 'Add a phone number or an email.', lo: 'ກະລຸນາໃສ່ເບີໂທ ຫຼື ອີເມວ', th: 'กรุณาใส่เบอร์โทรหรืออีเมล' },
  inq_problem_too_many: { en: 'Many messages came from this connection. Try again in an hour, or send it on WhatsApp.', lo: 'ມີຫຼາຍຂໍ້ຄວາມຈາກອິນເຕີເນັດນີ້ ລອງໃໝ່ໃນ 1 ຊົ່ວໂມງ ຫຼື ສົ່ງທາງ WhatsApp', th: 'มีข้อความจากอินเทอร์เน็ตนี้หลายครั้งแล้ว ลองใหม่ในอีก 1 ชั่วโมง หรือส่งทาง WhatsApp' },
  inq_unsure: { en: 'We could not confirm that it was sent. Your text is still here.', lo: 'ຍັງບໍ່ແນ່ໃຈວ່າສົ່ງແລ້ວ ຂໍ້ຄວາມຍັງຢູ່ຄົບ', th: 'ยังยืนยันไม่ได้ว่าส่งแล้ว ข้อความที่พิมพ์ยังอยู่ครบ' },
  inq_problem_empty: { en: 'Fill in your name and the message.', lo: 'ກະລຸນາໃສ່ຊື່ ແລະ ຂໍ້ຄວາມ', th: 'กรุณาใส่ชื่อและข้อความ' },
  inq_problem_invalid: { en: 'Something in the form is not right. Check the phone number, email, date and number of people, or send it on WhatsApp.', lo: 'ມີຂໍ້ມູນບໍ່ຖືກ ກວດເບີໂທ ອີເມວ ວັນທີ ແລະ ຈຳນວນຄົນ ຫຼື ສົ່ງທາງ WhatsApp', th: 'มีข้อมูลบางช่องไม่ถูกต้อง ตรวจเบอร์โทร อีเมล วันที่ และจำนวนคน หรือส่งทาง WhatsApp' },
  inq_problem_failed: { en: 'Check your internet and press send again; it will not be sent twice. Or send it on WhatsApp.', lo: 'ກວດອິນເຕີເນັດແລ້ວກົດສົ່ງອີກ ຈະບໍ່ຊ້ຳ ຫຼື ສົ່ງທາງ WhatsApp', th: 'ตรวจอินเทอร์เน็ตแล้วกดส่งอีกครั้ง ข้อความจะไม่ซ้ำ หรือส่งทาง WhatsApp' },
  inq_by_whatsapp: { en: 'Send this on WhatsApp', lo: 'ສົ່ງຂໍ້ຄວາມນີ້ທາງ WhatsApp', th: 'ส่งข้อความนี้ทาง WhatsApp' },
  bag_h1: { en: 'Become a guide', lo: 'ສະໝັກເປັນໄກດ໌', th: 'สมัครเป็นไกด์' },
  bag_sub: { en: 'Tours are not open yet. Leave your details and we will contact you.', lo: 'ທົວຍັງບໍ່ທັນເປີດ ຝາກຂໍ້ມູນໄວ້ ແລ້ວເຮົາຈະຕິດຕໍ່ກັບ', th: 'ทัวร์ยังไม่เปิด ฝากข้อมูลไว้ แล้วเราจะติดต่อกลับ' },
  bag_private: { en: 'Your phone number and email are not shown on the website.', lo: 'ເບີໂທ ແລະ ອີເມວ ຂອງທ່ານບໍ່ສະແດງຢູ່ເວັບ', th: 'เบอร์โทรและอีเมลของคุณไม่แสดงบนเว็บ' },
  bag_apply: { en: 'Apply', lo: 'ສະໝັກ', th: 'สมัคร' },

  // ── Places ──
  place_sub: { en: 'Places around Attapeu. Ask on WhatsApp before you go if you want to know about the road.', lo: 'ບ່ອນທ່ຽວອ້ອມອັດຕະປື ຢາກຮູ້ເລື່ອງທາງ ຖາມທາງ WhatsApp ກ່ອນໄປໄດ້', th: 'ที่เที่ยวรอบอัตตะปือ อยากรู้เรื่องทาง ถามทาง WhatsApp ก่อนไปได้' },
  place_loading: { en: 'Loading places', lo: 'ກຳລັງໂຫຼດ', th: 'กำลังโหลด' },
  place_empty: { en: 'No places yet.', lo: 'ຍັງບໍ່ມີບ່ອນທ່ຽວ', th: 'ยังไม่มีที่เที่ยว' },
  place_details: { en: 'See details', lo: 'ເບິ່ງລາຍລະອຽດ', th: 'ดูรายละเอียด' },
  place_on_map: { en: 'Show on the map', lo: 'ເບິ່ງໃນແຜນທີ່', th: 'ดูบนแผนที่' },
  place_all: { en: 'All places', lo: 'ທຸກບ່ອນທ່ຽວ', th: 'ที่เที่ยวทั้งหมด' },
  place_ask: { en: 'Ask about this place', lo: 'ຖາມເລື່ອງບ່ອນນີ້', th: 'ถามเรื่องที่นี่' },
  place_ask_more: { en: 'Ask us about this place on WhatsApp.', lo: 'ຖາມເລື່ອງບ່ອນນີ້ທາງ WhatsApp ໄດ້', th: 'ถามเรื่องที่นี่ทาง WhatsApp ได้' },
  wa_place: { en: 'Hello, I would like to ask about', lo: 'ສະບາຍດີ ຢາກສອບຖາມເລື່ອງ', th: 'สวัสดี อยากสอบถามเรื่อง' },

  // ── Navbar ──────────────────────────────────────────────────────────
  nav_destinations:  { en: 'Places to visit',  lo: 'ບ່ອນທ່ຽວ',     th: 'ที่เที่ยว'     },
  nav_guides:        { en: 'Guides',           lo: 'ໄກດ໌',      th: 'ไกด์'        },
  nav_map:           { en: 'Map',              lo: 'ແຜນທີ່',       th: 'แผนที่'      },
  nav_about:         { en: 'About us',         lo: 'ກ່ຽວກັບເຮົາ',   th: 'เกี่ยวกับเรา'   },
  nav_contact:       { en: 'Contact',          lo: 'ຕິດຕໍ່',       th: 'ติดต่อ'      },

  // ── Hero ─────────────────────────────────────────────────────────────
  // Eyebrow is a trilingual brand mark — intentionally kept the same across all versions

  // ── Stats ────────────────────────────────────────────────────────────

  // ── Featured destinations ────────────────────────────────────────────
  // Shared: real fetch failure (network/timeout/db down), distinct from a
  // genuinely empty result set -- see place_empty / dest_no_results
  // for the "no data yet" message, which this must never be confused with.
  fetch_error_msg: {
    en: "Couldn't load this right now. Please try again.",
    lo: 'ໂຫລດຂໍ້ມູນບໍ່ໄດ້ຕອນນີ້. ກະລຸນາລອງໃໝ່.',
    th: 'ไม่สามารถโหลดข้อมูลได้ตอนนี้ ลองรีเฟรชหน้าอีกครั้ง',
  },
  not_assessed: {
    en: 'Not yet rated',
    lo: 'ຍັງບໍ່ທັນໃຫ້ຄະແນນ',
    th: 'ยังไม่ได้ให้คะแนน',
  },

  // ── Alan Travel Standard ─────────────────────────────────────────────

  // ── Steps ─────────────────────────────────────────────────────────────

  // ── Guides ───────────────────────────────────────────────────────────

  // ── Map teaser ───────────────────────────────────────────────────────

  // ── Map page ─────────────────────────────────────────────────────────
  map_details:       { en: 'Details',                lo: 'ລາຍລະອຽດ',               th: 'รายละเอียด'              },

  // ── Destination detail page ───────────────────────────────────────────
  detail_label_transport: { en: 'Transport',                 lo: 'ການເດີນທາງ',              th: 'การเดินทาง'              },
  detail_view_maps:      { en: 'Open in Google Maps',    lo: 'ເປີດໃນ Google Maps',  th: 'เปิดใน Google Maps'    },
  detail_book: { en: 'Ask about this place', lo: 'ຖາມເລື່ອງບ່ອນນີ້', th: 'ถามเรื่องที่นี่' },


  // ── Destinations page ─────────────────────────────────────────────────
  dest_search_ph:           { en: 'Search places',  lo: 'ຄົ້ນຫາບ່ອນທ່ຽວ...',  th: 'ค้นหาจุดหมาย...'      },
  dest_all_provinces:       { en: 'All Provinces',           lo: 'ທຸກແຂວງ',             th: 'ทุกจังหวัด'            },
  dest_no_results:          { en: 'No destinations found',   lo: 'ບໍ່ພົບບ່ອນທ່ຽວ',     th: 'ไม่พบจุดหมาย'          },
  dest_no_results_sub:      { en: 'Try adjusting your filters or search term.', lo: 'ລອງປ່ຽນການກັ່ນຕອງ ຫຼື ຄຳຄົ້ນຫາ.', th: 'ลองปรับตัวกรองหรือคำค้นหา' },
  try_again:                { en: 'Try Again',               lo: 'ລອງໃໝ່',              th: 'ลองอีกครั้ง'           },

  // ── Guides page ───────────────────────────────────────────────────────
  guides_eyebrow: { en: 'Local Expertise', lo: 'ຄວາມຊ່ຽວຊານທ້ອງຖິ່ນ', th: 'ความเชี่ยวชาญท้องถิ่น' },
  guides_h1:      { en: 'Find Your Guide', lo: 'ຫາໄກດ໌ຂອງທ່ານ',    th: 'หาไกด์ของคุณ'         },
  guides_sub: {
    en: 'Trusted local guides who know Laos deeply — its paths, its people, and the places that never appear on maps.',
    lo: 'ໄກດ໌ທ້ອງຖິ່ນທີ່ໄວ້ໃຈໄດ້ — ຮູ້ຈັກລາວລຶ້ກ, ຮູ້ທາງ, ຮູ້ຄົນ, ແລະ ຮູ້ບ່ອນທ່ຽວທີ່ຍັງບໍ່ທັນຂຶ້ນແຜນທີ່.',
    th: 'ไกด์ท้องถิ่นที่ไว้วางใจได้ — รู้จักลาวลึกซึ้ง รู้เส้นทาง รู้จักผู้คน และรู้สถานที่ที่ไม่เคยปรากฏบนแผนที่',
  },
  guides_all_provinces:  { en: 'All Provinces',  lo: 'ທຸກແຂວງ',   th: 'ทุกจังหวัด' },
  guides_all_languages:  { en: 'All Languages',  lo: 'ທຸກພາສາ',   th: 'ทุกภาษา'    },
  guides_singular:       { en: 'guide',          lo: 'ຄົນ',        th: 'คน'          },
  guides_plural:         { en: 'guides',         lo: 'ຄົນ',        th: 'คน'          },
  guides_no_results:     { en: 'No guides found',   lo: 'ບໍ່ພົບໄກດ໌', th: 'ไม่พบไกด์'    },
  guides_no_results_sub: { en: 'Try adjusting your filters.', lo: 'ລອງປ່ຽນການກັ່ນຕອງ.', th: 'ลองปรับตัวกรอง' },
  guides_yrs_exp:     { en: 'yrs exp',              lo: 'ປີ',                  th: 'ปี'                  },
  guides_verified:    { en: 'VERIFIED',              lo: 'ຜ່ານການຢັ້ງຢືນ',    th: 'ผ่านการรับรอง'       },
  guides_contact_via: { en: 'Contact via Alan Café', lo: 'ຕິດຕໍ່ຜ່ານ Alan Café', th: 'ติดต่อผ่าน Alan Café' },
  guides_cta_h2: {
    en: 'Not sure which guide is right for you?',
    lo: 'ບໍ່ຮູ້ວ່າຈະເລືອກໄກດ໌ຄົນໃດ?',
    th: 'ไม่แน่ใจว่าไกด์คนไหนเหมาะกับคุณ?',
  },
  guides_cta_p: {
    en: 'Come to Alan Café in Attapeu. We know every guide personally and can match you to the right person for your journey.',
    lo: 'ມາທີ່ Alan Café ໃນອັດຕະປື. ເຮົາຮູ້ຈັກທຸກຄົນໂດຍສ່ວນຕົວ ແລະ ຈະຊ່ວຍຈັບຄູ່ທ່ານກັບຄົນທີ່ເໝາະສົມທີ່ສຸດ.',
    th: 'มาที่ Alan Café ในอัตตะปือ เรารู้จักไกด์ทุกคนเป็นการส่วนตัว และจะช่วยจับคู่คุณกับคนที่เหมาะสมที่สุดสำหรับการเดินทางของคุณ',
  },
  guides_cta_btn: { en: 'Get in Touch', lo: 'ຕິດຕໍ່ຫາ', th: 'ติดต่อเรา' },

  // ── AlanGuide Marketplace ─────────────────────────────────────────────
  nav_become_guide: { en: 'List Your Tours', lo: 'ລົງທະບຽນໄກດ໌', th: 'ลงทะเบียนไกด์' },

  // Guides browse
  guides_search:      { en: 'Search guides…',   lo: 'ຄົ້ນຫາ…',     th: 'ค้นหาไกด์…'    },
  guides_all_ratings: { en: 'All Ratings',       lo: 'ທຸກຄະແນນ',   th: 'ทุกเรตติ้ง'   },
  guides_sort_rating: { en: 'Top Rated',         lo: 'ຄະແນນສູງສຸດ', th: 'เรตติ้งสูงสุด' },
  guides_sort_exp:    { en: 'Most Experienced',  lo: 'ປະສົບການສູງ',  th: 'ประสบการณ์สูง' },
  guides_sort_feat:   { en: 'Featured',          lo: 'ແນະນຳ',       th: 'แนะนำ'         },
  guides_view_profile: { en: 'View Profile',     lo: 'ເບິ່ງໂປຣໄຟລ໌', th: 'ดูโปรไฟล์'   },
  guides_review:      { en: 'review',            lo: 'รีวิว',        th: 'รีวิว'          },
  guides_reviews:     { en: 'reviews',           lo: 'รีวิว',        th: 'รีวิว'          },
  guides_rating:      { en: 'Rating',            lo: 'ຄະແນນ',       th: 'เรตติ้ง'       },

  // Guide profile
  gp_about:         { en: 'About',              lo: 'ກ່ຽວກັບ',     th: 'เกี่ยวกับ'    },
  gp_experiences:   { en: 'Experiences',        lo: 'ທ່ຽວ',        th: 'ทัวร์'        },
  gp_reviews:       { en: 'Reviews',            lo: 'ລີວີວ',       th: 'รีวิว'        },
  gp_photos:        { en: 'Photos',             lo: 'ຮູບ',         th: 'รูปภาพ'       },
  gp_specialties:   { en: 'Specialties',        lo: 'ຄວາມຊ່ຽວຊານ', th: 'ความเชี่ยวชาญ' },
  gp_languages:     { en: 'Languages',          lo: 'ພາສາ',        th: 'ภาษา'         },
  gp_license:       { en: 'License Verified',   lo: 'ໃບອະນຸຍາດ',  th: 'ใบอนุญาต'    },
  gp_years_exp:     { en: 'Years Experience',   lo: 'ປີປະສົບການ',  th: 'ปีประสบการณ์' },
  gp_write_review:  { en: 'Write a Review',     lo: 'ຂຽນລີວີວ',   th: 'เขียนรีวิว'   },
  gp_no_exp:        { en: 'No experiences listed yet.', lo: 'ຍັງບໍ່ມີທ່ຽວ', th: 'ยังไม่มีทัวร์' },
  gp_no_reviews:    { en: 'No reviews yet — be the first!', lo: 'ຍັງບໍ່ມີລີວີວ', th: 'ยังไม่มีรีวิว' },

  // Experiences browse
  exp_eyebrow: { en: 'Tours', lo: 'ທົວ', th: 'ทัวร์' },
  exp_h1: { en: 'Tours are not open yet', lo: 'ທົວຍັງບໍ່ທັນເປີດ', th: 'ทัวร์ยังไม่เปิดรับ' },
  exp_sub: { en: 'We will announce it here when they open. Until then, ask us about places to visit.', lo: 'ເມື່ອເປີດຈະແຈ້ງຢູ່ໜ້ານີ້ ລະຫວ່າງນີ້ຖາມເລື່ອງບ່ອນທ່ຽວໄດ້', th: 'เมื่อเปิดจะประกาศที่หน้านี้ ระหว่างนี้ถามเรื่องที่เที่ยวได้' },
  exp_all_cats:    { en: 'All Categories', lo: 'ທຸກປະເພດ',   th: 'ทุกหมวด'        },
  exp_all_regions: { en: 'All Regions',    lo: 'ທຸກພາກ',     th: 'ทุกภาค'         },
  exp_all_diff:    { en: 'All Levels',     lo: 'ທຸກລະດັບ',   th: 'ทุกระดับ'       },
  exp_sort_feat:   { en: 'Featured',       lo: 'ແນະນຳ',      th: 'แนะนำ'          },
  exp_sort_pop:    { en: 'Most Popular',   lo: 'ນິຍົມ',      th: 'ยอดนิยม'        },
  exp_sort_rating: { en: 'Top Rated',      lo: 'ຄະແນນສູງ',  th: 'เรตติ้งสูง'     },
  exp_hrs:         { en: 'hrs',            lo: 'ຊົ່ວໂມງ',    th: 'ชม.'            },
  exp_days:        { en: 'days',           lo: 'ວັນ',        th: 'วัน'             },
  exp_singular:    { en: 'experience',     lo: 'ທ່ຽວ',       th: 'ทัวร์'          },
  exp_plural:      { en: 'experiences',    lo: 'ທ່ຽວ',       th: 'ทัวร์'          },
  exp_no_results:  { en: 'No experiences found', lo: 'ບໍ່ພົບ', th: 'ไม่พบทัวร์'    },

  // Experience detail
  exp_highlights:    { en: 'Highlights',       lo: 'ຈຸດເດັ່ນ',    th: 'จุดเด่น'      },
  exp_includes:      { en: "What's Included",  lo: 'ລວມ',         th: 'รวมอยู่ด้วย'  },
  exp_excludes:      { en: 'Not Included',     lo: 'ບໍ່ລວມ',      th: 'ไม่รวม'       },
  exp_bring:         { en: 'What to Bring',    lo: 'ສິ່ງທີ່ຕ້ອງຢ່',th: 'สิ่งที่ต้องนำ' },
  exp_meeting:       { en: 'Meeting Point',    lo: 'ຈຸດພົບ',      th: 'จุดนัดพบ'     },
  exp_about_guide:   { en: 'About Your Guide', lo: 'ກ່ຽວກັບໄກດ໌', th: 'เกี่ยวกับไกด์' },
  exp_similar:       { en: 'Similar Experiences', lo: 'ທ່ຽວທີ່ຄ້າຍ', th: 'ทัวร์ที่คล้ายกัน' },
  exp_book: { en: 'Ask about this trip', lo: 'ຖາມເລື່ອງທຣິບນີ້', th: 'ถามเรื่องทริปนี้' },
  exp_group:         { en: 'Group',            lo: 'ກຸ່ມ',        th: 'กลุ่ม'        },
  exp_min_max:       { en: 'people',           lo: 'ຄົນ',         th: 'คน'           },
  exp_difficulty:    { en: 'Difficulty',       lo: 'ລະດັບ',       th: 'ระดับ'        },
  exp_lang:          { en: 'Available In',     lo: 'ພາສາ',        th: 'ภาษา'         },


  // Guide Dashboard
  gdash_overview:    { en: 'Overview',        lo: 'ພາບລວມ',      th: 'ภาพรวม'       },
  gdash_profile:     { en: 'My Profile',      lo: 'ໂປຣໄຟລ໌',    th: 'โปรไฟล์'      },
  gdash_tours:       { en: 'My Experiences',  lo: 'ທ່ຽວຂອງຂ້ອຍ', th: 'ทัวร์ของฉัน'  },
  gdash_inquiries:   { en: 'Inquiries',       lo: 'ຄຳຖາມ',       th: 'สอบถาม'       },
  gdash_reviews:     { en: 'Reviews',         lo: 'ລີວີວ',       th: 'รีวิว'        },
  gdash_logout:      { en: 'Sign Out',        lo: 'ອອກ',         th: 'ออกจากระบบ'   },
  gdash_views:       { en: 'Profile Views',   lo: 'ການເບິ່ງ',     th: 'ยอดวิว'       },
  gdash_inq_count:   { en: 'Inquiries',       lo: 'ຄຳຖາມ',       th: 'สอบถาม'       },
  gdash_add_tour:    { en: '+ Add Experience', lo: '+ ເພີ່ມທ່ຽວ', th: '+ เพิ่มทัวร์' },
  gdash_save:        { en: 'Save Changes',    lo: 'ບັນທຶກ',      th: 'บันทึก'       },
  gdash_saving:      { en: 'Saving…',         lo: 'ບັນທຶກ…',     th: 'กำลังบันทึก…' },
  gdash_saved:       { en: 'Saved ✓',         lo: 'ບັນທຶກແລ້ວ ✓', th: 'บันทึกแล้ว ✓' },
  gdash_login_email: { en: 'Your registered email', lo: 'ອີເມວ', th: 'อีเมลที่ลงทะเบียน' },
  gdash_login_phone: { en: 'Your phone number', lo: 'ເບີໂທ', th: 'หมายเลขโทรศัพท์' },
  gdash_login_btn:   { en: 'Sign In', lo: 'ເຂົ້າສູ່ລະບົບ', th: 'เข้าสู่ระบบ' },
  gdash_login_err:   { en: 'Email or phone not found. Contact AlanGuide support.', lo: 'ບໍ່ພົບ. ຕິດຕໍ່ AlanGuide.', th: 'ไม่พบข้อมูล กรุณาติดต่อ AlanGuide' },

  // ── Homepage — AlanGuide sections ───────────────────────────────────

  // ── Footer ───────────────────────────────────────────────────────────
} satisfies Record<string, S>

export function tr(key: keyof typeof strings, lang: Lang): string {
  return strings[key][lang]
}
