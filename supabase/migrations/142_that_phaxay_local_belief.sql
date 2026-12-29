-- 142: the short text of Wat That Phaxay gave the stupa to King Saysetthathirath as a fact. It is what local people believe.
-- A text that somebody has changed since 140 is left as it is.
update public.destinations set
  excerpt_en = 'Old temple and stupa in Saysettha. Local people believe the stupa holds the remains of King Saysetthathirath.'
where slug = 'wat-that-phaxay' and excerpt_en = 'Old temple and stupa of King Saysetthathirath, in Saysettha.';
update public.destinations set
  description_th = 'วัดเก่าและพระธาตุในเมืองไชยเชษฐา คนในพื้นที่เชื่อว่าพระธาตุเป็นที่เก็บพระอัฐิของพระเจ้าไชยเชษฐาธิราช'
where slug = 'wat-that-phaxay' and description_th = 'วัดเก่าและพระธาตุของพระเจ้าไชยเชษฐาธิราช ในเมืองไชยเชษฐา';
update public.destinations set
  description_lo = 'ວັດເກົ່າ ແລະ ທາດ ຢູ່ເມືອງໄຊເຊດຖາ ຄົນໃນທ້ອງຖິ່ນເຊື່ອວ່າທາດເປັນບ່ອນເກັບພະອັດຖິຂອງພະເຈົ້າໄຊເຊດຖາທິລາດ'
where slug = 'wat-that-phaxay' and description_lo = 'ວັດເກົ່າ ແລະ ທາດພະເຈົ້າໄຊເຊດຖາທິລາດ ຢູ່ເມືອງໄຊເຊດຖາ';
