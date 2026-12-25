import type { Lang } from '@/contexts/LanguageContext'

// Every explanation shown by "explain this page", in one place. The manual uses these same texts.
// Rules (checked by scripts/test-help-text.mjs): all three languages, short, no shop name, no price, no
// rule of one shop, because other shops use the same screens.
type Help = { name: string; what: string; when: string; undo: string }
const help = (name: string, what: string, when: string, undo: string): Help => ({ name, what, when, undo })

export const HELP = {
  search: {
    th: help('ค้นหาเมนู', 'หาเมนูจากชื่อ', 'เมนูเยอะ หาด้วยตาไม่ทัน', 'ได้ กดกากบาทเพื่อล้างคำค้น'),
    lo: help('ຄົ້ນຫາເມນູ', 'ຫາເມນູຈາກຊື່', 'ເມນູຫຼາຍ ຫາດ້ວຍຕາບໍ່ທັນ', 'ໄດ້ ກົດກາກະບາດເພື່ອລຶບຄຳຄົ້ນ'),
    en: help('Search menu', 'Finds an item by its name', 'The menu is long and you cannot spot the item', 'Yes. Press the cross to clear the search'),
  },
  queue: {
    th: help('คิว / ใบเสร็จ', 'ดูแก้วที่ต้องทำ และบิลที่ขายวันนี้ พิมพ์ใบเสร็จซ้ำหรือยกเลิกบิลได้ในนี้', 'ทำเครื่องดื่มเสร็จ หรือลูกค้าขอใบเสร็จอีกครั้ง', 'เปิดดูไม่เปลี่ยนอะไร'),
    lo: help('ຄິວ / ໃບບິນ', 'ເບິ່ງຈອກທີ່ຕ້ອງເຮັດ ແລະ ບິນທີ່ຂາຍມື້ນີ້ ພິມໃບບິນຊ້ຳ ຫຼື ຍົກເລີກບິນໄດ້ຢູ່ໃນນີ້', 'ເຮັດເຄື່ອງດື່ມແລ້ວ ຫຼື ລູກຄ້າຂໍໃບບິນອີກຄັ້ງ', 'ເປີດເບິ່ງບໍ່ປ່ຽນຫຍັງ'),
    en: help('Queue / receipts', 'Shows drinks to make and the bills of today. Print a receipt again or cancel a bill here', 'A drink is ready, or a customer wants the receipt again', 'Opening it changes nothing'),
  },
  heldBills: {
    th: help('เรียกบิลที่พักไว้', 'เปิดรายการบิลที่พักไว้ เพื่อเรียกกลับมาขายต่อ', 'ลูกค้าที่พักบิลไว้กลับมาจ่าย', 'ได้ เรียกคืนแล้วพักใหม่ได้ แต่บิลที่ลบแล้วเอาคืนไม่ได้'),
    lo: help('ເອີ້ນບິນທີ່ພັກໄວ້', 'ເປີດລາຍການບິນທີ່ພັກໄວ້ ເພື່ອເອີ້ນກັບມາຂາຍຕໍ່', 'ລູກຄ້າທີ່ພັກບິນໄວ້ກັບມາຈ່າຍ', 'ໄດ້ ເອີ້ນຄືນແລ້ວພັກໃໝ່ໄດ້ ແຕ່ບິນທີ່ລຶບແລ້ວເອົາຄືນບໍ່ໄດ້'),
    en: help('Bring back a bill', 'Lists the bills you put aside, to bring one back', 'A customer whose bill you held is ready to pay', 'Yes, a bill you bring back can be held again. A deleted one cannot be restored'),
  },
  staff: {
    th: help('พนักงานที่เข้างานอยู่', 'บอกว่าใครกำลังขาย และใช้ลงเวลาเลิกงาน', 'เลิกงาน หรือเปลี่ยนคนขาย', 'ได้ ใส่ PIN เพื่อเข้างานใหม่ แต่เวลาออกถูกบันทึกแล้ว'),
    lo: help('ພະນັກງານທີ່ເຂົ້າວຽກຢູ່', 'ບອກວ່າໃຜກຳລັງຂາຍ ແລະ ໃຊ້ລົງເວລາເລີກວຽກ', 'ເລີກວຽກ ຫຼື ປ່ຽນຄົນຂາຍ', 'ໄດ້ ໃສ່ PIN ເພື່ອເຂົ້າວຽກໃໝ່ ແຕ່ເວລາອອກຖືກບັນທຶກແລ້ວ'),
    en: help('Who is at work', 'Shows who is selling, and is used to finish work', 'You finish work or someone else takes over', 'Yes, enter the PIN to start again, but the leaving time is already saved'),
  },
  shift: {
    th: help('นับเงิน เปิด/ปิดกะ', 'นับเงินในลิ้นชักตอนเริ่มและตอนจบกะ', 'ก่อนขายบิลแรก และหลังขายบิลสุดท้าย', 'ไม่ได้ เมื่อยืนยันปิดกะแล้ว ให้นับเงินให้ครบก่อนยืนยัน'),
    lo: help('ນັບເງິນ ເປີດ/ປິດກະ', 'ນັບເງິນໃນລິ້ນຊັກຕອນເລີ່ມ ແລະ ຕອນຈົບກະ', 'ກ່ອນຂາຍບິນທຳອິດ ແລະ ຫຼັງຂາຍບິນສຸດທ້າຍ', 'ບໍ່ໄດ້ ເມື່ອຢືນຢັນປິດກະແລ້ວ ໃຫ້ນັບເງິນໃຫ້ຄົບກ່ອນຢືນຢັນ'),
    en: help('Count cash, open/close shift', 'Counts the cash in the drawer at the start and the end of a shift', 'Before the first bill and after the last one', 'No, not after you confirm closing. Count all the cash first'),
  },
  more: {
    th: help('ฝึกขาย / แจ้งปัญหา', 'เปลี่ยนภาษา โหมดทดสอบ ตั้งค่าเครื่องนี้ และดูปุ่มลัด บนโทรศัพท์มี ลงเวลาออก เรียกบิลที่พักไว้ และนับเงิน เปิด/ปิดกะ ด้วย', 'ต้องการสิ่งที่ไม่ได้ใช้ทุกบิล', 'เปิดดูไม่เปลี่ยนอะไร'),
    lo: help('ຝຶກຂາຍ / ແຈ້ງບັນຫາ', 'ປ່ຽນພາສາ ໂໝດທົດສອບ ຕັ້ງຄ່າເຄື່ອງນີ້ ແລະ ເບິ່ງປຸ່ມລັດ ໃນໂທລະສັບມີ ລົງເວລາອອກ ເອີ້ນບິນທີ່ພັກໄວ້ ແລະ ນັບເງິນ ເປີດ/ປິດກະ ນຳ', 'ຕ້ອງການສິ່ງທີ່ບໍ່ໄດ້ໃຊ້ທຸກບິນ', 'ເປີດເບິ່ງບໍ່ປ່ຽນຫຍັງ'),
    en: help('Practise / report', 'Language, test mode, settings, shortcuts. On a phone also: clock out, bring back a bill, count cash, open/close shift', 'You need something that is not part of every bill', 'Opening it changes nothing'),
  },
  notice: {
    th: help('แถบแจ้งเตือน', 'บอกว่ามีเรื่องต้องรู้ก่อนขายต่อ เช่น โหลดเมนูไม่ได้ มีบิลค้างส่ง หรืออยู่ในโหมดทดสอบ', 'อ่านก่อน แล้วกดปุ่มในแถบเพื่อจัดการ', 'แถบจะหายเองเมื่อเรื่องนั้นจบ'),
    lo: help('ແຖບແຈ້ງເຕືອນ', 'ບອກວ່າມີເລື່ອງຕ້ອງຮູ້ກ່ອນຂາຍຕໍ່ ເຊັ່ນ ໂຫຼດເມນູບໍ່ໄດ້ ມີບິນຄ້າງສົ່ງ ຫຼື ຢູ່ໃນໂໝດທົດສອບ', 'ອ່ານກ່ອນ ແລ້ວກົດປຸ່ມໃນແຖບເພື່ອຈັດການ', 'ແຖບຈະຫາຍເອງເມື່ອເລື່ອງນັ້ນຈົບ'),
    en: help('Notice', 'Something to know before you go on, such as a menu that did not load, a bill not sent yet, or test mode', 'Read it, then use the button in the strip', 'The strip goes away by itself when the matter is settled'),
  },
  category: {
    th: help('หมวดเมนู', 'แสดงเฉพาะเมนูในหมวดนี้', 'รู้ว่าลูกค้าสั่งเมนูประเภทไหน', 'ได้ กด "ทั้งหมด" เพื่อดูทุกเมนู'),
    lo: help('ໝວດເມນູ', 'ສະແດງສະເພາະເມນູໃນໝວດນີ້', 'ຮູ້ວ່າລູກຄ້າສັ່ງເມນູປະເພດໃດ', 'ໄດ້ ກົດ "ທັງໝົດ" ເພື່ອເບິ່ງທຸກເມນູ'),
    en: help('Menu group', 'Shows only the items of this group', 'You know what kind of item the customer wants', 'Yes. Press "All" to see every item'),
  },
  item: {
    th: help('เมนู', 'เพิ่มรายการนี้ลงบิล บางเมนูจะถามตัวเลือกก่อน ตัวเลขบนการ์ดคือจำนวนในบิล', 'ลูกค้าสั่งรายการนี้', 'ได้ ลดจำนวนหรือลบในบิล'),
    lo: help('ເມນູ', 'ເພີ່ມລາຍການນີ້ໃສ່ບິນ ບາງເມນູຈະຖາມຕົວເລືອກກ່ອນ ຕົວເລກເທິງກາດແມ່ນຈຳນວນໃນບິນ', 'ລູກຄ້າສັ່ງລາຍການນີ້', 'ໄດ້ ຫຼຸດຈຳນວນ ຫຼື ລຶບໃນບິນ'),
    en: help('Menu item', 'Adds this item to the bill. Some items ask for options first. The number on the card is how many are on the bill', 'The customer orders it', 'Yes, lower the amount or remove it on the bill'),
  },
  pin: {
    th: help('ปักหมุด', 'ย้ายเมนูนี้ไปไว้บนสุดของเครื่องนี้', 'เมนูที่ขายบ่อย', 'ได้ กดดาวอีกครั้ง'),
    lo: help('ປັກໝຸດ', 'ຍ້າຍເມນູນີ້ໄປໄວ້ເທິງສຸດຂອງເຄື່ອງນີ້', 'ເມນູທີ່ຂາຍເລື້ອຍ', 'ໄດ້ ກົດດາວອີກຄັ້ງ'),
    en: help('Pin', 'Moves this item to the top on this device', 'For items you sell often', 'Yes, press the star again'),
  },
  clearBill: {
    th: help('ล้างบิล', 'ลบทุกรายการ ส่วนลด และลูกค้าของบิลนี้ ระบบถามยืนยันก่อน', 'ลูกค้ายกเลิกทั้งหมดก่อนจ่ายเงิน', 'ไม่ได้ ต้องใส่รายการใหม่'),
    lo: help('ລ້າງບິນ', 'ລຶບທຸກລາຍການ ສ່ວນຫຼຸດ ແລະ ລູກຄ້າຂອງບິນນີ້ ລະບົບຖາມຢືນຢັນກ່ອນ', 'ລູກຄ້າຍົກເລີກທັງໝົດກ່ອນຈ່າຍເງິນ', 'ບໍ່ໄດ້ ຕ້ອງໃສ່ລາຍການໃໝ່'),
    en: help('Clear bill', 'Removes every item, the discount and the customer of this bill. It asks you to confirm first', 'The customer cancels everything before paying', 'No, you have to add the items again'),
  },
  lineQty: {
    th: help('เพิ่มหรือลดจำนวน', 'เปลี่ยนจำนวนของรายการนี้ ลดจนหมดเท่ากับลบออก', 'ลูกค้าสั่งเพิ่มหรือลด', 'ได้ กดอีกปุ่มเพื่อเปลี่ยนกลับ'),
    lo: help('ເພີ່ມ ຫຼື ຫຼຸດຈຳນວນ', 'ປ່ຽນຈຳນວນຂອງລາຍການນີ້ ຫຼຸດຈົນໝົດເທົ່າກັບລຶບອອກ', 'ລູກຄ້າສັ່ງເພີ່ມ ຫຼື ຫຼຸດ', 'ໄດ້ ກົດອີກປຸ່ມເພື່ອປ່ຽນກັບ'),
    en: help('Change the amount', 'Changes how many of this item. Going below one removes it', 'The customer wants more or fewer', 'Yes, press the other button'),
  },
  lineEdit: {
    th: help('แก้ไขรายการ', 'เปลี่ยนตัวเลือกของรายการนี้ เช่น ความหวานหรือหมายเหตุ', 'ใส่ตัวเลือกผิด หรือลูกค้าเปลี่ยนใจ', 'ได้ แก้ใหม่ได้จนกว่าจะรับเงิน'),
    lo: help('ແກ້ໄຂລາຍການ', 'ປ່ຽນຕົວເລືອກຂອງລາຍການນີ້ ເຊັ່ນ ຄວາມຫວານ ຫຼື ໝາຍເຫດ', 'ໃສ່ຕົວເລືອກຜິດ ຫຼື ລູກຄ້າປ່ຽນໃຈ', 'ໄດ້ ແກ້ໃໝ່ໄດ້ຈົນກວ່າຈະຮັບເງິນ'),
    en: help('Edit item', 'Changes the options of this item, such as sweetness or the note', 'A wrong option was chosen or the customer changed their mind', 'Yes, until the bill is paid'),
  },
  lineRemove: {
    th: help('ลบรายการ', 'เอารายการนี้ออกจากบิลทันที', 'ลูกค้าไม่เอารายการนี้แล้ว', 'ได้ กด "เอากลับมา" ก่อนแก้บิลต่อ'),
    lo: help('ລຶບລາຍການ', 'ເອົາລາຍການນີ້ອອກຈາກບິນທັນທີ', 'ລູກຄ້າບໍ່ເອົາລາຍການນີ້ແລ້ວ', 'ໄດ້ ກົດ "ເອົາກັບຄືນ" ກ່ອນແກ້ບິນຕໍ່'),
    en: help('Remove item', 'Takes this item off the bill at once', 'The customer no longer wants it', 'Yes. Press "Put back" before you change the bill again'),
  },
  linePutBack: {
    th: help('เอากลับมา', 'ใส่รายการที่เพิ่งลบกลับเข้าบิล ตัวเลือกและจำนวนเหมือนเดิม', 'กดลบผิดรายการ', 'ได้ กดถังขยะที่รายการนั้นอีกครั้ง'),
    lo: help('ເອົາກັບຄືນ', 'ໃສ່ລາຍການທີ່ຫາກໍລຶບກັບເຂົ້າບິນ ຕົວເລືອກ ແລະ ຈຳນວນຄືເກົ່າ', 'ກົດລຶບຜິດລາຍການ', 'ໄດ້ ກົດຖັງຂີ້ເຫຍື້ອທີ່ລາຍການນັ້ນອີກຄັ້ງ'),
    en: help('Put back', 'Returns the item you just removed, with the same options and amount', 'The wrong item was removed', 'Yes, press the bin on that item again'),
  },
  customer: {
    th: help('ลูกค้า', 'ผูกบิลนี้กับสมาชิก เพื่อสะสมแต้มและใช้สิทธิ์ของเขา', 'ลูกค้าบอกเบอร์โทร ก่อนรับเงิน', 'ได้ กดกากบาทข้างชื่อก่อนรับเงิน'),
    lo: help('ລູກຄ້າ', 'ຜູກບິນນີ້ກັບສະມາຊິກ ເພື່ອສະສົມແຕ້ມ ແລະ ໃຊ້ສິດຂອງລາວ', 'ລູກຄ້າບອກເບີໂທ ກ່ອນຮັບເງິນ', 'ໄດ້ ກົດກາກະບາດຂ້າງຊື່ກ່ອນຮັບເງິນ'),
    en: help('Customer', 'Links this bill to a member so they collect points and get their benefits', 'The customer gives a phone number, before paying', 'Yes, press the cross next to the name before you take payment'),
  },
  discount: {
    th: help('ส่วนลด', 'ลดราคาทั้งบิล ถ้าลดเกินเพดานของร้าน จะขอ PIN ผู้จัดการตอนรับเงิน', 'ลูกค้ามีสิทธิ์ลด', 'ได้ กดส่วนลดเดิมอีกครั้งก่อนรับเงิน'),
    lo: help('ສ່ວນຫຼຸດ', 'ຫຼຸດລາຄາທັງບິນ ຖ້າຫຼຸດເກີນເພດານຂອງຮ້ານ ຈະຂໍ PIN ຜູ້ຈັດການຕອນຮັບເງິນ', 'ລູກຄ້າມີສິດຫຼຸດ', 'ໄດ້ ກົດສ່ວນຫຼຸດເກົ່າອີກຄັ້ງກ່ອນຮັບເງິນ'),
    en: help('Discount', 'Lowers the whole bill. Above the limit of the shop, a manager PIN is asked at payment', 'The customer is entitled to a discount', 'Yes, press the same discount again before you take payment'),
  },
  holdBill: {
    th: help('พักบิลนี้ไว้', 'เก็บบิลนี้ไว้ก่อน แล้วรับลูกค้าคนถัดไป', 'ลูกค้ายังเลือกไม่เสร็จ หรือไปหยิบเงิน', 'ได้ กด "เรียกบิลที่พักไว้" เพื่อเปิดต่อ'),
    lo: help('ພັກບິນນີ້ໄວ້', 'ເກັບບິນນີ້ໄວ້ກ່ອນ ແລ້ວຮັບລູກຄ້າຄົນຕໍ່ໄປ', 'ລູກຄ້າຍັງເລືອກບໍ່ແລ້ວ ຫຼື ໄປເອົາເງິນ', 'ໄດ້ ກົດ "ເອີ້ນບິນທີ່ພັກໄວ້" ເພື່ອເປີດຕໍ່'),
    en: help('Hold this bill', 'Puts this bill aside so you can serve the next customer', 'The customer is still choosing or went to get money', 'Yes. Press "Bring back a bill" to go on with it'),
  },
  takeMoney: {
    th: help('รับเงิน', 'เปิดหน้ารับเงิน เลือกเงินสด QR โอน หรือจ่ายสองแบบ บิลบันทึกเมื่อกดยืนยันในหน้านั้น', 'ลูกค้าสั่งครบและพร้อมจ่าย', 'ได้ ก่อนยืนยันกดปิดได้ หลังยืนยันต้องยกเลิกบิลด้วย PIN ผู้จัดการ'),
    lo: help('ຮັບເງິນ', 'ເປີດໜ້າຮັບເງິນ ເລືອກເງິນສົດ QR ໂອນ ຫຼື ຈ່າຍສອງແບບ ບິນບັນທຶກເມື່ອກົດຢືນຢັນໃນໜ້ານັ້ນ', 'ລູກຄ້າສັ່ງຄົບ ແລະ ພ້ອມຈ່າຍ', 'ໄດ້ ກ່ອນຢືນຢັນກົດປິດໄດ້ ຫຼັງຢືນຢັນຕ້ອງຍົກເລີກບິນດ້ວຍ PIN ຜູ້ຈັດການ'),
    en: help('Take payment', 'Opens the payment window: cash, QR, transfer or pay in two ways. The bill is saved when you confirm there', 'The order is complete and the customer is ready to pay', 'Yes, close the window before you confirm. After that a manager PIN is needed to cancel the bill'),
  },
  viewBill: {
    th: help('ดูบิล', 'เปิดบิลเต็มจอ เพื่อแก้รายการ ใส่ส่วนลด หรือพักบิล', 'ใช้บนโทรศัพท์ ก่อนรับเงิน', 'เปิดดูไม่เปลี่ยนอะไร'),
    lo: help('ເບິ່ງບິນ', 'ເປີດບິນເຕັມຈໍ ເພື່ອແກ້ລາຍການ ໃສ່ສ່ວນຫຼຸດ ຫຼື ພັກບິນ', 'ໃຊ້ໃນໂທລະສັບ ກ່ອນຮັບເງິນ', 'ເປີດເບິ່ງບໍ່ປ່ຽນຫຍັງ'),
    en: help('View bill', 'Opens the whole bill to edit items, add a discount or hold it', 'On a phone, before you take payment', 'Opening it changes nothing'),
  },
  paySummary: {
    th: help('ยอดเงิน', 'แสดงยอดที่ต้องรับ เงินที่รับมา และเงินทอน', 'ดูก่อนกดยืนยัน', 'เป็นแค่ตัวเลขให้ดู'),
    lo: help('ຍອດເງິນ', 'ສະແດງຍອດທີ່ຕ້ອງຮັບ ເງິນທີ່ຮັບມາ ແລະ ເງິນທອນ', 'ເບິ່ງກ່ອນກົດຢືນຢັນ', 'ເປັນພຽງຕົວເລກໃຫ້ເບິ່ງ'),
    en: help('Amounts', 'Shows what to take, what came in and what to give back', 'Check it before you confirm', 'It only shows numbers'),
  },
  payMethod: {
    th: help('วิธีจ่าย', 'เลือกว่าลูกค้าจ่ายด้วยอะไร', 'ถามลูกค้าก่อนรับเงิน', 'ได้ เปลี่ยนได้จนกว่าจะยืนยัน'),
    lo: help('ວິທີຈ່າຍ', 'ເລືອກວ່າລູກຄ້າຈ່າຍດ້ວຍຫຍັງ', 'ຖາມລູກຄ້າກ່ອນຮັບເງິນ', 'ໄດ້ ປ່ຽນໄດ້ຈົນກວ່າຈະຢືນຢັນ'),
    en: help('Payment method', 'Chooses how the customer pays', 'Ask before taking the money', 'Yes, until you confirm'),
  },
  quickCash: {
    th: help('ปุ่มเงินด่วน', 'ใส่ยอดเงินที่รับมาในครั้งเดียว ปุ่มพอดีคือรับเท่ายอด', 'ลูกค้าให้ธนบัตรเต็มใบหรือจ่ายพอดี', 'ได้ กดปุ่มอื่นหรือกดลบ'),
    lo: help('ປຸ່ມເງິນດ່ວນ', 'ໃສ່ຍອດເງິນທີ່ຮັບມາໃນເທື່ອດຽວ ປຸ່ມພໍດີຄືຮັບເທົ່າຍອດ', 'ລູກຄ້າໃຫ້ໃບເງິນເຕັມ ຫຼື ຈ່າຍພໍດີ', 'ໄດ້ ກົດປຸ່ມອື່ນ ຫຼື ກົດລຶບ'),
    en: help('Quick cash', 'Enters the money received in one tap. Exact means the same as the total', 'The customer hands over a whole note or the exact money', 'Yes, press another button or delete'),
  },
  cashKeys: {
    th: help('แป้นตัวเลข', 'พิมพ์จำนวนเงินที่รับมา', 'ยอดที่รับไม่ตรงกับปุ่มด่วน', 'ได้ กดลบ'),
    lo: help('ແປ້ນຕົວເລກ', 'ພິມຈຳນວນເງິນທີ່ຮັບມາ', 'ຍອດທີ່ຮັບບໍ່ກົງກັບປຸ່ມດ່ວນ', 'ໄດ້ ກົດລຶບ'),
    en: help('Number pad', 'Types the money received', 'The amount is not one of the quick buttons', 'Yes, press delete'),
  },
  payQr: {
    th: help('QR ของร้าน', 'ให้ลูกค้าสแกนเพื่อโอนเงิน', 'ลูกค้าเลือกจ่ายด้วย QR', 'ดูอย่างเดียว ยังไม่บันทึกจนกว่าจะยืนยัน'),
    lo: help('QR ຂອງຮ້ານ', 'ໃຫ້ລູກຄ້າສະແກນເພື່ອໂອນເງິນ', 'ລູກຄ້າເລືອກຈ່າຍດ້ວຍ QR', 'ເບິ່ງຢ່າງດຽວ ຍັງບໍ່ບັນທຶກຈົນກວ່າຈະຢືນຢັນ'),
    en: help('Shop QR', 'The customer scans it to send the money', 'The customer pays by QR', 'Looking changes nothing until you confirm'),
  },
  payBank: {
    th: help('บัญชีรับโอน', 'เลือกบัญชีที่ลูกค้าโอนเข้า', 'ลูกค้าจ่ายแบบโอน', 'ได้ กดบัญชีอื่น'),
    lo: help('ບັນຊີຮັບໂອນ', 'ເລືອກບັນຊີທີ່ລູກຄ້າໂອນເຂົ້າ', 'ລູກຄ້າຈ່າຍແບບໂອນ', 'ໄດ້ ກົດບັນຊີອື່ນ'),
    en: help('Receiving account', 'Chooses the account the customer sends to', 'The customer pays by transfer', 'Yes, press another account'),
  },
  paySplit: {
    th: help('จ่ายสองแบบ', 'ใส่ส่วนที่เป็นเงินสดและส่วนที่โอน', 'ลูกค้าจ่ายสองแบบรวมกัน', 'ได้ แก้ตัวเลขได้จนกว่าจะยืนยัน'),
    lo: help('ຈ່າຍສອງແບບ', 'ໃສ່ສ່ວນທີ່ເປັນເງິນສົດ ແລະ ສ່ວນທີ່ໂອນ', 'ລູກຄ້າຈ່າຍສອງແບບລວມກັນ', 'ໄດ້ ແກ້ຕົວເລກໄດ້ຈົນກວ່າຈະຢືນຢັນ'),
    en: help('Pay in two ways', 'Enters the cash part and the transfer part', 'The customer pays both ways', 'Yes, change the numbers until you confirm'),
  },
  slipRef: {
    th: help('เลขอ้างอิงสลิป', 'จดเลขจากสลิปโอนไว้กับบิล ไม่ใส่ก็ได้', 'อยากตรวจสอบกับแอปธนาคารภายหลัง', 'ได้ แก้ได้จนกว่าจะยืนยัน'),
    lo: help('ເລກອ້າງອີງສະລິບ', 'ຈົດເລກຈາກສະລິບໂອນໄວ້ກັບບິນ ບໍ່ໃສ່ກໍໄດ້', 'ຢາກກວດກັບແອັບທະນາຄານພາຍຫຼັງ', 'ໄດ້ ແກ້ໄດ້ຈົນກວ່າຈະຢືນຢັນ'),
    en: help('Slip reference', 'Keeps the number from the transfer slip with the bill. Optional', 'You want to check it in the bank app later', 'Yes, until you confirm'),
  },
  payExtra: {
    th: help('ข้อมูลเพิ่ม', 'ใส่ชื่อ เบอร์โทร โต๊ะ หรือหมายเหตุของบิลนี้', 'ต้องเรียกชื่อหรือเสิร์ฟที่โต๊ะ', 'ได้ แก้ได้จนกว่าจะยืนยัน'),
    lo: help('ຂໍ້ມູນເພີ່ມ', 'ໃສ່ຊື່ ເບີໂທ ໂຕະ ຫຼື ໝາຍເຫດຂອງບິນນີ້', 'ຕ້ອງເອີ້ນຊື່ ຫຼື ເສີບທີ່ໂຕະ', 'ໄດ້ ແກ້ໄດ້ຈົນກວ່າຈະຢືນຢັນ'),
    en: help('More details', 'Adds a name, phone, table or note to this bill', 'You need to call a name or serve a table', 'Yes, until you confirm'),
  },
  receiptLang: {
    th: help('ภาษาใบเสร็จ', 'เลือกภาษาที่พิมพ์บนใบเสร็จของบิลนี้', 'ลูกค้าอ่านอีกภาษาหนึ่ง', 'ได้ ก่อนยืนยัน'),
    lo: help('ພາສາໃບບິນ', 'ເລືອກພາສາທີ່ພິມໃນໃບບິນຂອງບິນນີ້', 'ລູກຄ້າອ່ານອີກພາສາໜຶ່ງ', 'ໄດ້ ກ່ອນຢືນຢັນ'),
    en: help('Receipt language', 'Chooses the language printed on this receipt', 'The customer reads another language', 'Yes, before you confirm'),
  },
  managerPin: {
    th: help('PIN ผู้จัดการ', 'อนุมัติส่วนลดที่เกินเพดานของร้าน', 'ส่วนลดมากกว่าที่แคชเชียร์ให้ได้', 'ได้ ปิดหน้านี้แล้วแก้ส่วนลด'),
    lo: help('PIN ຜູ້ຈັດການ', 'ອະນຸມັດສ່ວນຫຼຸດທີ່ເກີນເພດານຂອງຮ້ານ', 'ສ່ວນຫຼຸດຫຼາຍກວ່າທີ່ແຄຊເຊຍໃຫ້ໄດ້', 'ໄດ້ ປິດໜ້ານີ້ແລ້ວແກ້ສ່ວນຫຼຸດ'),
    en: help('Manager PIN', 'Approves a discount above the limit of the shop', 'The discount is more than a cashier may give', 'Yes, close this window and change the discount'),
  },
  payConfirm: {
    th: help('ยืนยันรับเงิน', 'บันทึกบิล ตัดยอด และพิมพ์ใบเสร็จถ้าเปิดไว้', 'รับเงินจากลูกค้าแล้วจริง', 'ไม่ได้ ต้องยกเลิกบิลด้วย PIN ผู้จัดการ'),
    lo: help('ຢືນຢັນຮັບເງິນ', 'ບັນທຶກບິນ ແລະ ພິມໃບບິນຖ້າເປີດໄວ້', 'ຮັບເງິນຈາກລູກຄ້າແລ້ວແທ້', 'ບໍ່ໄດ້ ຕ້ອງຍົກເລີກບິນດ້ວຍ PIN ຜູ້ຈັດການ'),
    en: help('Confirm payment', 'Saves the bill and prints the receipt if printing is on', 'You really have the money', 'No, the bill must be cancelled with a manager PIN'),
  },
  payClose: {
    th: help('ปิดหน้ารับเงิน', 'กลับไปหน้าขาย บิลยังอยู่ครบ', 'ลูกค้าจะสั่งเพิ่มหรือแก้บิล', 'ได้ กดรับเงินใหม่'),
    lo: help('ປິດໜ້າຮັບເງິນ', 'ກັບໄປໜ້າຂາຍ ບິນຍັງຢູ່ຄົບ', 'ລູກຄ້າຈະສັ່ງເພີ່ມ ຫຼື ແກ້ບິນ', 'ໄດ້ ກົດຮັບເງິນໃໝ່'),
    en: help('Close payment', 'Goes back to selling with the bill kept', 'The customer wants to add or change something', 'Yes, press take payment again'),
  },
} satisfies Record<string, Record<Lang, Help>>

export type HelpId = keyof typeof HELP

// Words of explain mode itself
export const HELP_UI = {
  th: { button: 'อธิบายหน้านี้', onShort: 'แตะปุ่มไหนก็ได้เพื่ออ่าน', on: 'โหมดอธิบาย: แตะปุ่มไหนก็ได้เพื่ออ่านว่ามันทำอะไร จะไม่มีอะไรถูกบันทึก', close: 'ปิด', what: 'ทำอะไร', when: 'ใช้เมื่อไร', undo: 'แก้คืนได้ไหม' },
  lo: { button: 'ອະທິບາຍໜ້ານີ້', onShort: 'ແຕະປຸ່ມໃດກໍໄດ້ເພື່ອອ່ານ', on: 'ໂໝດອະທິບາຍ: ແຕະປຸ່ມໃດກໍໄດ້ເພື່ອອ່ານວ່າມັນເຮັດຫຍັງ ຈະບໍ່ມີຫຍັງຖືກບັນທຶກ', close: 'ປິດ', what: 'ເຮັດຫຍັງ', when: 'ໃຊ້ເມື່ອໃດ', undo: 'ແກ້ຄືນໄດ້ບໍ' },
  en: { button: 'Explain this page', onShort: 'Tap any button to read', on: 'Explain mode: tap any button to read what it does. Nothing is saved', close: 'Close', what: 'What it does', when: 'When to use it', undo: 'Can it be undone' },
} satisfies Record<Lang, Record<string, string>>
