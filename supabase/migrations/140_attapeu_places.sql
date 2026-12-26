-- 140: six more places on the public map.
-- A place that already exists with the same slug is left as it is.
insert into public.destinations (slug, status, title_en, title_th, title_lo, region, district, location_lat, location_lng, excerpt_en, description_th, description_lo) values
  ('wat-luang', 'active', 'Wat Luang', 'วัดหลวง', 'ວັດຫຼວງ', 'Attapeu', 'samakhi-xai', 14.8075, 106.8332, 'Buddhist temple in the town centre.', 'วัดกลางตัวเมือง', 'ວັດຢູ່ໃຈກາງເມືອງ'),
  ('city-pillar-shrine', 'active', 'City Pillar Shrine', 'ศาลหลักเมือง', 'ຫໍຫຼັກເມືອງ', 'Attapeu', 'samakhi-xai', 14.8065233, 106.8362781, 'Shrine in town, close to Wat Luang and the Sekong river bridge.', 'ศาลในตัวเมือง ใกล้วัดหลวงและสะพานข้ามแม่น้ำเซกอง', 'ຫໍໃນຕົວເມືອງ ໃກ້ວັດຫຼວງ ແລະ ຂົວຂ້າມແມ່ນ້ຳເຊກອງ'),
  ('wat-that-phaxay', 'active', 'Wat That Phaxay', 'วัดธาตุพระไชย', 'ວັດທາດພະໄຊ', 'Attapeu', 'xayxetha', 14.8122771, 106.9427857, 'Old temple and stupa of King Saysetthathirath, in Saysettha.', 'วัดเก่าและพระธาตุของพระเจ้าไชยเชษฐาธิราช ในเมืองไชยเชษฐา', 'ວັດເກົ່າ ແລະ ທາດພະເຈົ້າໄຊເຊດຖາທິລາດ ຢູ່ເມືອງໄຊເຊດຖາ'),
  ('tad-hua-khon', 'active', 'Tad Hua Khon Waterfall', 'น้ำตกหัวคน', 'ນ້ຳຕົກຕາດຫົວຄົນ', 'Attapeu', 'samakhi-xai', 15.2312525, 106.74633, 'Wide, low waterfall close to Route 11.', 'น้ำตกกว้างแต่ไม่สูง ใกล้ทางหมายเลข 11', 'ນ້ຳຕົກກວ້າງແຕ່ບໍ່ສູງ ໃກ້ທາງເລກ 11'),
  ('tad-sepa', 'active', 'Tad Sepa Waterfall', 'น้ำตกเซพะ', 'ນ້ຳຕົກຕາດເຊພະ', 'Attapeu', 'sanamxay', 14.7760651, 106.4424217, 'Broad waterfall on the Xe Pian river, on the same road as Sae Pong Lai.', 'น้ำตกหน้ากว้างบนแม่น้ำเซเปียน อยู่สายเดียวกับเซปองลาย', 'ນ້ຳຕົກໜ້າກວ້າງເທິງແມ່ນ້ຳເຊປຽນ ຢູ່ທາງດຽວກັນກັບແຊປ່ອງໄລ'),
  ('nong-fa-lake', 'active', 'Nong Fa Lake', 'หนองฟ้า', 'ໜອງຟ້າ', 'Attapeu', 'sanxay', 15.1075, 107.424444, 'Volcanic crater lake high in the mountains.', 'ทะเลสาบปากปล่องภูเขาไฟบนเขาสูง', 'ໜອງເທິງພູສູງ ໃນປາກປ່ອງພູເຂົາໄຟ')
on conflict (slug) do nothing;
