export type BossCycleType = 'weekly' | 'monthly';

export type BossRaidStatus = 'sealed' | 'upcoming' | 'active' | 'defeated' | 'expired';

export interface RewardItemSpec {
  templateId: number;
  qty: number;
  label: string;
  rarity?: number;
}

export interface VoidBossDef {
  bossMapId: number;
  bossTemplateId: number;
  name: string;
  level: number;
  bossTier: 1 | 2;
  cycleType: BossCycleType;
  hostMapId: number;
  hostMapName: string;
  element: string;
  natureLabel: string;
  maxHp: number;
  auraColor: string;
  lore: string;
  /** Signature item templateIds tied to the boss's elemental/thematic nature */
  signatureDrops: RewardItemSpec[];
  topDamageReward: {
    yen: number;
    luong: number;
    exp: number;
    items: RewardItemSpec[];
  };
  finisherReward: {
    yen: number;
    luong: number;
    exp: number;
    items: RewardItemSpec[];
  };
  participantReward: {
    yen: number;
    exp: number;
    items: RewardItemSpec[];
  };
  /** Optional boss aura unlocked on kill */
  unlockAura?: 'gold' | 'red';
}

export const VOID_BOSS_DEFS: VoidBossDef[] = [
  // ==================== WEEKLY RAID BOSSES (Thứ 7 & Chủ Nhật) ====================
  {
    bossMapId: 106,
    bossTemplateId: 7,
    name: 'Quỷ Nhãn Vương',
    level: 45,
    bossTier: 1,
    cycleType: 'weekly',
    hostMapId: 36,
    hostMapName: 'Cổ Mộ Bạch Long',
    element: 'Hắc Ám · Mộ Cổ',
    natureLabel: 'Bóng Tối',
    maxHp: 4_500_000,
    auraColor: '#c084fc',
    lore: 'Thứ bảy và Chủ nhật khi Phong Ấn Quỷ suy yếu, mắt quỷ Cổ Mộ mở ra từ khe nứt hư không.',
    signatureDrops: [
      { templateId: 6, qty: 2, label: 'Đá cấp 7' },
      { templateId: 242, qty: 2, label: 'Bảo hiểm sơ cấp' },
      { templateId: 28, qty: 1, label: 'Nhân sâm ngàn năm' },
    ],
    topDamageReward: {
      yen: 450_000,
      luong: 40,
      exp: 350_000,
      items: [
        { templateId: 6, qty: 2, label: 'Đá cấp 7' },
        { templateId: 242, qty: 2, label: 'Bảo hiểm sơ cấp' },
        { templateId: 247, qty: 1, label: 'Thỏi bạc' },
      ],
    },
    finisherReward: {
      yen: 750_000,
      luong: 80,
      exp: 600_000,
      items: [
        { templateId: 7, qty: 2, label: 'Đá cấp 8' },
        { templateId: 242, qty: 3, label: 'Bảo hiểm sơ cấp' },
        { templateId: 28, qty: 2, label: 'Nhân sâm ngàn năm' },
      ],
    },
    participantReward: {
      yen: 120_000,
      exp: 120_000,
      items: [{ templateId: 5, qty: 2, label: 'Đá cấp 6' }],
    },
  },
  {
    bossMapId: 103,
    bossTemplateId: 166,
    name: 'Bọ Cạp Vương',
    level: 50,
    bossTier: 1,
    cycleType: 'weekly',
    hostMapId: 33,
    hostMapName: 'Thung Lũng Kuro',
    element: 'Thổ · Giáp Đá',
    natureLabel: 'Nham Thạch',
    maxHp: 6_500_000,
    auraColor: '#f59e0b',
    lore: 'Bọ cạp giáp đá khổng lồ trồi lên từ khe nứt Hư Không nơi Thung Lũng Kuro mỗi cuối tuần.',
    signatureDrops: [
      { templateId: 6, qty: 2, label: 'Đá cấp 7' },
      { templateId: 260, qty: 1, label: 'Chìa khóa LĐGT' },
      { templateId: 247, qty: 2, label: 'Thỏi bạc' },
    ],
    topDamageReward: {
      yen: 600_000,
      luong: 55,
      exp: 450_000,
      items: [
        { templateId: 6, qty: 3, label: 'Đá cấp 7' },
        { templateId: 247, qty: 2, label: 'Thỏi bạc' },
        { templateId: 260, qty: 1, label: 'Chìa khóa LĐGT' },
      ],
    },
    finisherReward: {
      yen: 1_000_000,
      luong: 110,
      exp: 780_000,
      items: [
        { templateId: 7, qty: 2, label: 'Đá cấp 8' },
        { templateId: 242, qty: 3, label: 'Bảo hiểm sơ cấp' },
        { templateId: 260, qty: 1, label: 'Chìa khóa LĐGT' },
      ],
    },
    participantReward: {
      yen: 150_000,
      exp: 160_000,
      items: [{ templateId: 5, qty: 3, label: 'Đá cấp 6' }],
    },
    unlockAura: 'gold',
  },
  {
    bossMapId: 104,
    bossTemplateId: 167,
    name: 'Ốc Sên Chúa',
    level: 55,
    bossTier: 1,
    cycleType: 'weekly',
    hostMapId: 39,
    hostMapName: 'Động Thủy Thạch',
    element: 'Thủy · Linh Tuyền',
    natureLabel: 'Thủy Nguyên',
    maxHp: 9_000_000,
    auraColor: '#38bdf8',
    lore: 'Sức mạnh thủy triều hư không đánh thức Ốc Sên Chúa trong Động Thủy Thạch vào mỗi Thứ 7 – Chủ nhật.',
    signatureDrops: [
      { templateId: 7, qty: 2, label: 'Đá cấp 8' },
      { templateId: 248, qty: 2, label: 'Nấm linh chi' },
      { templateId: 565, qty: 10, label: 'Bình HP Cao Cấp' },
    ],
    topDamageReward: {
      yen: 750_000,
      luong: 65,
      exp: 560_000,
      items: [
        { templateId: 7, qty: 2, label: 'Đá cấp 8' },
        { templateId: 248, qty: 2, label: 'Nấm linh chi' },
        { templateId: 565, qty: 10, label: 'Bình HP Cao Cấp' },
      ],
    },
    finisherReward: {
      yen: 1_250_000,
      luong: 130,
      exp: 950_000,
      items: [
        { templateId: 8, qty: 1, label: 'Đá cấp 9' },
        { templateId: 248, qty: 3, label: 'Nấm linh chi' },
        { templateId: 566, qty: 15, label: 'Bình MP Cao Cấp' },
      ],
    },
    participantReward: {
      yen: 180_000,
      exp: 200_000,
      items: [
        { templateId: 6, qty: 2, label: 'Đá cấp 7' },
        { templateId: 565, qty: 5, label: 'Bình HP Cao Cấp' },
      ],
    },
    unlockAura: 'gold',
  },
  {
    bossMapId: 107,
    bossTemplateId: 17,
    name: 'Ninja Hắc Ám',
    level: 65,
    bossTier: 2,
    cycleType: 'weekly',
    hostMapId: 42,
    hostMapName: 'Rừng Bạch Dương Tuyết',
    element: 'Ám Sát · Băng Hàn',
    natureLabel: 'Băng Ảnh',
    maxHp: 14_000_000,
    auraColor: '#7dd3fc',
    lore: 'Sát thủ hư không ẩn trong hang băng cạnh Rừng Bạch Dương Tuyết, chỉ lộ diện cuối tuần.',
    signatureDrops: [
      { templateId: 8, qty: 2, label: 'Đá cấp 9' },
      { templateId: 261, qty: 1, label: 'Cuộn Chuyển Phái' },
      { templateId: 248, qty: 2, label: 'Nấm linh chi' },
    ],
    topDamageReward: {
      yen: 1_000_000,
      luong: 90,
      exp: 760_000,
      items: [
        { templateId: 7, qty: 3, label: 'Đá cấp 8' },
        { templateId: 248, qty: 2, label: 'Nấm linh chi' },
        { templateId: 38, qty: 2, label: 'Phúc nang nhẫn giả' },
      ],
    },
    finisherReward: {
      yen: 1_650_000,
      luong: 170,
      exp: 1_250_000,
      items: [
        { templateId: 8, qty: 2, label: 'Đá cấp 9' },
        { templateId: 261, qty: 1, label: 'Cuộn Chuyển Phái' },
        { templateId: 247, qty: 3, label: 'Thỏi bạc' },
      ],
    },
    participantReward: {
      yen: 240_000,
      exp: 260_000,
      items: [{ templateId: 6, qty: 3, label: 'Đá cấp 7' }],
    },
    unlockAura: 'gold',
  },

  // ==================== MONTHLY RAID BOSSES (Trăng Khuyết — Ngày 1–3 đầu tháng) ====================
  {
    bossMapId: 101,
    bossTemplateId: 140,
    name: 'Heo Rừng Chúa',
    level: 75,
    bossTier: 2,
    cycleType: 'monthly',
    hostMapId: 38,
    hostMapName: 'Hang Khói Mù',
    element: 'Phong · Lôi Điện',
    natureLabel: 'Cuồng Lôi',
    maxHp: 25_000_000,
    auraColor: '#a855f7',
    lore: 'Khi Trăng Khuyết đầu tháng ló dạng, lôi khí bùng nổ tại Hang Khói Mù gọi Heo Rừng Chúa từ hư không.',
    signatureDrops: [
      { templateId: 9, qty: 2, label: 'Đá cấp 10' },
      { templateId: 258, qty: 1, label: 'Mặt nạ Sasuke' },
      { templateId: 252, qty: 1, label: 'Sách kỹ năng sơ cấp' },
    ],
    topDamageReward: {
      yen: 2_000_000,
      luong: 200,
      exp: 1_400_000,
      items: [
        { templateId: 8, qty: 3, label: 'Đá cấp 9' },
        { templateId: 252, qty: 1, label: 'Sách kỹ năng sơ cấp' },
        { templateId: 242, qty: 4, label: 'Bảo hiểm sơ cấp' },
      ],
    },
    finisherReward: {
      yen: 3_200_000,
      luong: 360,
      exp: 2_200_000,
      items: [
        { templateId: 9, qty: 2, label: 'Đá cấp 10' },
        { templateId: 258, qty: 1, label: 'Mặt nạ Sasuke' },
        { templateId: 253, qty: 1, label: 'Sách tiềm năng sơ cấp' },
      ],
    },
    participantReward: {
      yen: 420_000,
      exp: 420_000,
      items: [{ templateId: 7, qty: 3, label: 'Đá cấp 8' }],
    },
    unlockAura: 'gold',
  },
  {
    bossMapId: 102,
    bossTemplateId: 141,
    name: 'Bọ Chúa Địa Ngục',
    level: 85,
    bossTier: 2,
    cycleType: 'monthly',
    hostMapId: 40,
    hostMapName: 'Hầm Ngục Tối Cổ',
    element: 'Hỏa · Dung Nham',
    natureLabel: 'Hỏa Ngục',
    maxHp: 38_000_000,
    auraColor: '#f97316',
    lore: 'Địa chấn trăng khuyết xé toạc Hầm Ngục Tối Cổ, phóng thích Bọ Chúa Địa Ngục mang ngọn lửa hủy diệt.',
    signatureDrops: [
      { templateId: 9, qty: 2, label: 'Đá cấp 10' },
      { templateId: 259, qty: 1, label: 'Mặt nạ Muramasa' },
      { templateId: 253, qty: 2, label: 'Sách tiềm năng sơ cấp' },
    ],
    topDamageReward: {
      yen: 2_800_000,
      luong: 280,
      exp: 1_900_000,
      items: [
        { templateId: 9, qty: 2, label: 'Đá cấp 10' },
        { templateId: 253, qty: 1, label: 'Sách tiềm năng sơ cấp' },
        { templateId: 247, qty: 4, label: 'Thỏi bạc' },
      ],
    },
    finisherReward: {
      yen: 4_500_000,
      luong: 480,
      exp: 3_000_000,
      items: [
        { templateId: 10, qty: 1, label: 'Đá cấp 11' },
        { templateId: 259, qty: 1, label: 'Mặt nạ Muramasa' },
        { templateId: 252, qty: 2, label: 'Sách kỹ năng sơ cấp' },
      ],
    },
    participantReward: {
      yen: 600_000,
      exp: 600_000,
      items: [{ templateId: 8, qty: 2, label: 'Đá cấp 9' }],
    },
    unlockAura: 'gold',
  },
  {
    bossMapId: 108,
    bossTemplateId: 219,
    name: 'Ma Dù Chúa',
    level: 92,
    bossTier: 2,
    cycleType: 'monthly',
    hostMapId: 46,
    hostMapName: 'Tuyệt Đỉnh Băng Phong',
    element: 'Băng Đỉnh · Hàn Phong',
    natureLabel: 'Vĩnh Đông',
    maxHp: 52_000_000,
    auraColor: '#60a5fa',
    lore: 'Bão tuyết đầu tháng tụ hội trên Tuyệt Đỉnh Băng Phong, kéo theo linh hồn Ma Dù Chúa từ khe nứt hư không.',
    signatureDrops: [
      { templateId: 10, qty: 2, label: 'Đá cấp 11' },
      { templateId: 247, qty: 6, label: 'Thỏi bạc' },
      { templateId: 248, qty: 4, label: 'Nấm linh chi' },
    ],
    topDamageReward: {
      yen: 3_600_000,
      luong: 360,
      exp: 2_500_000,
      items: [
        { templateId: 9, qty: 3, label: 'Đá cấp 10' },
        { templateId: 247, qty: 5, label: 'Thỏi bạc' },
        { templateId: 248, qty: 3, label: 'Nấm linh chi' },
      ],
    },
    finisherReward: {
      yen: 5_800_000,
      luong: 600,
      exp: 3_800_000,
      items: [
        { templateId: 10, qty: 2, label: 'Đá cấp 11' },
        { templateId: 252, qty: 2, label: 'Sách kỹ năng sơ cấp' },
        { templateId: 253, qty: 2, label: 'Sách tiềm năng sơ cấp' },
      ],
    },
    participantReward: {
      yen: 800_000,
      exp: 780_000,
      items: [{ templateId: 8, qty: 3, label: 'Đá cấp 9' }],
    },
    unlockAura: 'gold',
  },
  {
    bossMapId: 105,
    bossTemplateId: 218,
    name: 'Xà Vương Tím',
    level: 100,
    bossTier: 2,
    cycleType: 'monthly',
    hostMapId: 46,
    hostMapName: 'Tuyệt Đỉnh Băng Phong',
    element: 'Độc · Hư Không Tối Thượng',
    natureLabel: 'Huyết Độc',
    maxHp: 80_000_000,
    auraColor: '#ef4444',
    lore: 'Chúa tể tối thượng từ sâu thẳm Hư Không — chỉ trỗi dậy khi Trăng Khuyết đầu tháng đạt cực điểm!',
    signatureDrops: [
      { templateId: 11, qty: 1, label: 'Đá cấp 12' },
      { templateId: 258, qty: 1, label: 'Mặt nạ Sasuke' },
      { templateId: 259, qty: 1, label: 'Mặt nạ Muramasa' },
    ],
    topDamageReward: {
      yen: 5_000_000,
      luong: 500,
      exp: 3_600_000,
      items: [
        { templateId: 10, qty: 2, label: 'Đá cấp 11' },
        { templateId: 247, qty: 8, label: 'Thỏi bạc' },
        { templateId: 252, qty: 2, label: 'Sách kỹ năng sơ cấp' },
      ],
    },
    finisherReward: {
      yen: 8_500_000,
      luong: 900,
      exp: 5_500_000,
      items: [
        { templateId: 11, qty: 2, label: 'Đá cấp 12' },
        { templateId: 258, qty: 1, label: 'Mặt nạ Sasuke' },
        { templateId: 259, qty: 1, label: 'Mặt nạ Muramasa' },
      ],
    },
    participantReward: {
      yen: 1_200_000,
      exp: 1_100_000,
      items: [
        { templateId: 9, qty: 2, label: 'Đá cấp 10' },
        { templateId: 247, qty: 3, label: 'Thỏi bạc' },
      ],
    },
    unlockAura: 'red',
  },
];

export const VOID_BOSS_BY_MAP_ID = new Map<number, VoidBossDef>(
  VOID_BOSS_DEFS.map((b) => [b.bossMapId, b]),
);

// ==================== DAILY QUESTS ====================
export interface DailyQuestDef {
  id: 'daily_kills' | 'daily_cave' | 'daily_upgrade' | 'daily_yen';
  title: string;
  description: string;
  target: number;
  yen: number;
  luong: number;
  exp: number;
  items: RewardItemSpec[];
}

export const DAILY_QUEST_DEFS: DailyQuestDef[] = [
  {
    id: 'daily_kills',
    title: 'Tuần tra biên cương',
    description: 'Tiêu diệt 40 quái vật bất kỳ trên lục địa Ninja.',
    target: 40,
    yen: 45_000,
    luong: 10,
    exp: 60_000,
    items: [
      { templateId: 3, qty: 3, label: 'Đá cấp 4' },
      { templateId: 15, qty: 10, label: 'Bình HP vừa' },
    ],
  },
  {
    id: 'daily_cave',
    title: 'Thanh lọc hang sâu',
    description: 'Hạ gục 20 quái vật tại các Hang động, Hang băng hoặc Núi tuyết.',
    target: 20,
    yen: 65_000,
    luong: 15,
    exp: 95_000,
    items: [
      { templateId: 4, qty: 2, label: 'Đá cấp 5' },
      { templateId: 20, qty: 10, label: 'Bình MP vừa' },
    ],
  },
  {
    id: 'daily_upgrade',
    title: 'Rèn luyện binh khí',
    description: 'Thực hiện 1 lần cường hóa trang bị tại Kenshinto.',
    target: 1,
    yen: 35_000,
    luong: 10,
    exp: 45_000,
    items: [
      { templateId: 3, qty: 2, label: 'Đá cấp 4' },
      { templateId: 242, qty: 1, label: 'Bảo hiểm sơ cấp' },
    ],
  },
  {
    id: 'daily_yen',
    title: 'Tích lũy chiến lợi phẩm',
    description: 'Thu thập đủ 15.000 Yên từ đánh quái và nhặt vật phẩm.',
    target: 15_000,
    yen: 50_000,
    luong: 12,
    exp: 75_000,
    items: [
      { templateId: 38, qty: 1, label: 'Phúc nang nhẫn giả' },
      { templateId: 4, qty: 1, label: 'Đá cấp 5' },
    ],
  },
];

// ==================== WEEKLY & MONTHLY BOSS QUESTS ====================
export const WEEKLY_BOSS_QUEST_DEF = {
  id: 'weekly_boss',
  title: 'Nhiệm vụ Tuần: Phá Ấn Cuối Tuần',
  description: 'Gây ít nhất 50.000 sát thương lên Boss Hư Không cuối tuần (T7–CN) hoặc tham gia kết liễu.',
  targetDamage: 50_000,
  yen: 350_000,
  luong: 60,
  exp: 400_000,
  items: [
    { templateId: 6, qty: 2, label: 'Đá cấp 7' },
    { templateId: 242, qty: 2, label: 'Bảo hiểm sơ cấp' },
  ] as RewardItemSpec[],
};

export const MONTHLY_BOSS_QUEST_DEF = {
  id: 'monthly_boss',
  title: 'Nhiệm vụ Tháng: Phong Ấn Trăng Khuyết',
  description: 'Gây ít nhất 200.000 sát thương lên Đại Boss Trăng Khuyết (Ngày 1–3 đầu tháng) hoặc tham gia kết liễu.',
  targetDamage: 200_000,
  yen: 1_500_000,
  luong: 250,
  exp: 1_600_000,
  items: [
    { templateId: 8, qty: 2, label: 'Đá cấp 9' },
    { templateId: 247, qty: 3, label: 'Thỏi bạc' },
    { templateId: 252, qty: 1, label: 'Sách kỹ năng sơ cấp' },
  ] as RewardItemSpec[],
};

// ==================== 7-DAY LOGIN REWARDS ====================
export interface LoginRewardDay {
  day: number;
  title: string;
  yen: number;
  luong: number;
  exp: number;
  items: RewardItemSpec[];
}

export const LOGIN_7_DAYS: LoginRewardDay[] = [
  {
    day: 1,
    title: 'Ngày 1',
    yen: 15_000,
    luong: 15,
    exp: 10_000,
    items: [
      { templateId: 14, qty: 15, label: 'Bình HP tiểu' },
      { templateId: 19, qty: 15, label: 'Bình MP tiểu' },
    ],
  },
  {
    day: 2,
    title: 'Ngày 2',
    yen: 30_000,
    luong: 20,
    exp: 25_000,
    items: [
      { templateId: 2, qty: 5, label: 'Đá cấp 3' },
      { templateId: 24, qty: 5, label: 'Tempura' },
    ],
  },
  {
    day: 3,
    title: 'Ngày 3',
    yen: 50_000,
    luong: 30,
    exp: 45_000,
    items: [
      { templateId: 3, qty: 4, label: 'Đá cấp 4' },
      { templateId: 38, qty: 1, label: 'Phúc nang nhẫn giả' },
    ],
  },
  {
    day: 4,
    title: 'Ngày 4',
    yen: 80_000,
    luong: 40,
    exp: 80_000,
    items: [
      { templateId: 4, qty: 3, label: 'Đá cấp 5' },
      { templateId: 242, qty: 1, label: 'Bảo hiểm sơ cấp' },
    ],
  },
  {
    day: 5,
    title: 'Ngày 5',
    yen: 120_000,
    luong: 55,
    exp: 130_000,
    items: [
      { templateId: 5, qty: 3, label: 'Đá cấp 6' },
      { templateId: 28, qty: 1, label: 'Nhân sâm ngàn năm' },
    ],
  },
  {
    day: 6,
    title: 'Ngày 6',
    yen: 200_000,
    luong: 80,
    exp: 200_000,
    items: [
      { templateId: 6, qty: 2, label: 'Đá cấp 7' },
      { templateId: 247, qty: 1, label: 'Thỏi bạc' },
    ],
  },
  {
    day: 7,
    title: 'Ngày 7 ★',
    yen: 400_000,
    luong: 150,
    exp: 350_000,
    items: [
      { templateId: 7, qty: 2, label: 'Đá cấp 8' },
      { templateId: 248, qty: 2, label: 'Nấm linh chi' },
      { templateId: 242, qty: 2, label: 'Bảo hiểm sơ cấp' },
    ],
  },
];

// ==================== VIETNAM TIME (UTC+7) SCHEDULE HELPERS ====================
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface VNTimeParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  dayOfWeek: number; // 0=Sun..6=Sat
  hour: number;
  minute: number;
  second: number;
}

export function getVNParts(nowMs: number = Date.now()): VNTimeParts {
  const d = new Date(nowMs + VN_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    dayOfWeek: d.getUTCDay(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function getVNDateKey(nowMs: number = Date.now()): string {
  const p = getVNParts(nowMs);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

export function getVNMonthKey(nowMs: number = Date.now()): string {
  const p = getVNParts(nowMs);
  return `${p.year}-${pad2(p.month)}`;
}

export function getVNWeekKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs + VN_OFFSET_MS);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = (target.getUTCDay() + 6) % 7; // Mon=0..Sun=6
  target.setUTCDate(target.getUTCDate() - dayNum + 3);
  const firstThu = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const weekNo = 1 + Math.round(((target.getTime() - firstThu.getTime()) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return `${target.getUTCFullYear()}-W${pad2(weekNo)}`;
}

export interface CycleWindowInfo {
  cycleKey: string;
  isOpen: boolean;
  windowStartMs: number;
  windowEndMs: number;
  nextOpenMs: number;
}

/**
 * Returns the exact UTC epoch timestamps of the active/next Vietnam-time event window.
 * - Weekly Bosses: Saturday 00:00 -> Sunday 23:59:59 VN time
 * - Monthly Bosses: Day 1 00:00 -> Day 3 23:59:59 VN time (Trăng Khuyết đầu tháng)
 */
export function getCycleWindow(cycleType: BossCycleType, nowMs: number = Date.now()): CycleWindowInfo {
  const p = getVNParts(nowMs);
  if (cycleType === 'weekly') {
    const isWeekend = p.dayOfWeek === 6 || p.dayOfWeek === 0;
    const daysSinceSat = p.dayOfWeek === 6 ? 0 : p.dayOfWeek === 0 ? 1 : -1;
    if (isWeekend) {
      const startVnUtc = Date.UTC(p.year, p.month - 1, p.day - daysSinceSat, 0, 0, 0) - VN_OFFSET_MS;
      const endVnUtc = startVnUtc + 2 * 24 * 3600 * 1000;
      const satDate = new Date(startVnUtc + VN_OFFSET_MS);
      const nextSatStart = startVnUtc + 7 * 24 * 3600 * 1000;
      return {
        cycleKey: `weekly_${getVNWeekKey(Date.UTC(satDate.getUTCFullYear(), satDate.getUTCMonth(), satDate.getUTCDate()) - VN_OFFSET_MS)}`,
        isOpen: true,
        windowStartMs: startVnUtc,
        windowEndMs: endVnUtc,
        nextOpenMs: nextSatStart,
      };
    }
    const daysUntilSat = 6 - p.dayOfWeek;
    const nextStart = Date.UTC(p.year, p.month - 1, p.day + daysUntilSat, 0, 0, 0) - VN_OFFSET_MS;
    const nextEnd = nextStart + 2 * 24 * 3600 * 1000;
    return {
      cycleKey: `weekly_${getVNWeekKey(nextStart)}`,
      isOpen: false,
      windowStartMs: nextStart,
      windowEndMs: nextEnd,
      nextOpenMs: nextStart,
    };
  }

  // Monthly: days 1..3 (Trăng Khuyết đầu tháng)
  const isMonthStart = p.day >= 1 && p.day <= 3;
  if (isMonthStart) {
    const startVnUtc = Date.UTC(p.year, p.month - 1, 1, 0, 0, 0) - VN_OFFSET_MS;
    const endVnUtc = Date.UTC(p.year, p.month - 1, 4, 0, 0, 0) - VN_OFFSET_MS;
    const nextStart = Date.UTC(p.year, p.month, 1, 0, 0, 0) - VN_OFFSET_MS;
    return {
      cycleKey: `monthly_${p.year}-${pad2(p.month)}`,
      isOpen: true,
      windowStartMs: startVnUtc,
      windowEndMs: endVnUtc,
      nextOpenMs: nextStart,
    };
  }
  const nextStart = Date.UTC(p.year, p.month, 1, 0, 0, 0) - VN_OFFSET_MS;
  const nextEnd = Date.UTC(p.year, p.month, 4, 0, 0, 0) - VN_OFFSET_MS;
  const nextP = getVNParts(nextStart);
  return {
    cycleKey: `monthly_${nextP.year}-${pad2(nextP.month)}`,
    isOpen: false,
    windowStartMs: nextStart,
    windowEndMs: nextEnd,
    nextOpenMs: nextStart,
  };
}

export function formatCountdown(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (days > 0) return `${days}n ${hours}g ${pad2(mins)}p`;
  if (hours > 0) return `${hours}g ${pad2(mins)}p ${pad2(secs)}s`;
  return `${pad2(mins)}p ${pad2(secs)}s`;
}

// ==================== LARGE INTERACTIVE WORLD MAP LAYOUT ====================
export type WorldRegionId = 'starter' | 'schools' | 'valley' | 'frontier' | 'snow' | 'void_weekly' | 'void_monthly';

export interface WorldMapRegionBox {
  id: WorldRegionId;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  stroke: string;
  labelColor: string;
}

export interface WorldMapNode {
  mapId: number;
  x: number;
  y: number;
  region: WorldRegionId;
  shortLabel?: string;
}

export const WORLD_MAP_WIDTH = 1280;
export const WORLD_MAP_HEIGHT = 720;

export const WORLD_MAP_REGIONS: WorldMapRegionBox[] = [
  {
    id: 'starter',
    label: 'Miền Tân Thủ',
    x: 245,
    y: 626,
    w: 220,
    h: 36,
    fill: 'transparent',
    stroke: 'transparent',
    labelColor: '#dcfce7',
  },
  {
    id: 'schools',
    label: 'Tam Đại Trường Học',
    x: 295,
    y: 90,
    w: 260,
    h: 36,
    fill: 'transparent',
    stroke: 'transparent',
    labelColor: '#fce7f3',
  },
  {
    id: 'valley',
    label: 'Thung Lũng Kitajima',
    x: 615,
    y: 505,
    w: 240,
    h: 36,
    fill: 'transparent',
    stroke: 'transparent',
    labelColor: '#fef08a',
  },
  {
    id: 'frontier',
    label: 'Biên Ải & Cổ Mộ',
    x: 970,
    y: 120,
    w: 260,
    h: 36,
    fill: 'transparent',
    stroke: 'transparent',
    labelColor: '#e7e5e4',
  },
  {
    id: 'snow',
    label: 'Tuyết Sơn & Hầm Băng',
    x: 985,
    y: 668,
    w: 260,
    h: 36,
    fill: 'transparent',
    stroke: 'transparent',
    labelColor: '#bae6fd',
  },
  {
    id: 'void_monthly',
    label: 'Khe Nứt Trăng Khuyết · Boss Tháng',
    x: 915,
    y: 48,
    w: 320,
    h: 32,
    fill: 'transparent',
    stroke: 'transparent',
    labelColor: '#e9d5ff',
  },
  {
    id: 'void_weekly',
    label: 'Quần Đảo Phong Ấn · Boss Tuần',
    x: 642,
    y: 694,
    w: 280,
    h: 28,
    fill: 'transparent',
    stroke: 'transparent',
    labelColor: '#fed7aa',
  },
];

export const WORLD_MAP_NODES: WorldMapNode[] = [
  // Miền Tân Thủ & Làng Tone (SW emerald meadows)
  { mapId: 22, x: 265, y: 492, region: 'starter', shortLabel: 'Làng Tone' },
  { mapId: 23, x: 202, y: 556, region: 'starter', shortLabel: 'Vách Ichidai' },
  { mapId: 25, x: 356, y: 572, region: 'starter', shortLabel: 'Đồi Kokoro' },
  { mapId: 21, x: 286, y: 416, region: 'starter', shortLabel: 'Đồi Fumimen' },
  { mapId: 26, x: 410, y: 476, region: 'starter', shortLabel: 'Đồng Fuki' },

  // Tam Đại Trường Học (NW sakura & pine highlands)
  { mapId: 1, x: 205, y: 240, region: 'schools', shortLabel: 'Hirosaki' },
  { mapId: 2, x: 306, y: 128, region: 'schools', shortLabel: 'Khu luyện tập' },
  { mapId: 3, x: 264, y: 312, region: 'schools', shortLabel: 'Đồng Hachi' },
  { mapId: 4, x: 356, y: 256, region: 'schools', shortLabel: 'Rừng Sakura' },
  { mapId: 72, x: 398, y: 158, region: 'schools', shortLabel: 'Ookaza' },
  { mapId: 27, x: 468, y: 200, region: 'schools', shortLabel: 'Haruna' },

  // Thung Lũng, Rừng & Sông Kitajima (Center waterfall & turquoise river)
  { mapId: 6, x: 640, y: 222, region: 'valley', shortLabel: 'Thác Kitajima' },
  { mapId: 20, x: 640, y: 282, region: 'valley', shortLabel: 'Chân thác' },
  { mapId: 5, x: 534, y: 274, region: 'valley', shortLabel: 'Rừng trúc Utra' },
  { mapId: 7, x: 542, y: 362, region: 'valley', shortLabel: 'Rừng Mishima' },
  { mapId: 8, x: 646, y: 360, region: 'valley', shortLabel: 'Sông Watamaro' },
  { mapId: 9, x: 730, y: 342, region: 'valley', shortLabel: 'Nghĩa địa Izuko' },
  { mapId: 10, x: 648, y: 428, region: 'valley', shortLabel: 'Làng Kojin' },

  // Biên Ải & Cổ Mộ (East-center dark slate highlands)
  { mapId: 31, x: 822, y: 244, region: 'frontier', shortLabel: 'Hang Obake' },
  { mapId: 32, x: 922, y: 196, region: 'frontier', shortLabel: 'Rừng Sương Mù' },
  { mapId: 33, x: 1022, y: 170, region: 'frontier', shortLabel: 'Thung lũng Kuro' },
  { mapId: 34, x: 1104, y: 224, region: 'frontier', shortLabel: 'Đèo Tuyết Sơn' },
  { mapId: 35, x: 1146, y: 294, region: 'frontier', shortLabel: 'Đầm Huyết Ảnh' },
  { mapId: 36, x: 988, y: 266, region: 'frontier', shortLabel: 'Cổ Mộ Bạch Long' },
  { mapId: 37, x: 896, y: 296, region: 'frontier', shortLabel: 'Hang Khởi Nguyên' },
  { mapId: 38, x: 816, y: 338, region: 'frontier', shortLabel: 'Hang Khói Mù' },
  { mapId: 39, x: 936, y: 374, region: 'frontier', shortLabel: 'Động Thủy Thạch' },
  { mapId: 40, x: 1062, y: 340, region: 'frontier', shortLabel: 'Hầm Ngục Tối' },

  // Tuyết Sơn & Hầm Băng (SE snow-capped peaks & blue glaciers)
  { mapId: 41, x: 898, y: 462, region: 'snow', shortLabel: 'Vách Băng Đăng' },
  { mapId: 42, x: 960, y: 528, region: 'snow', shortLabel: 'Rừng Bạch Dương' },
  { mapId: 43, x: 1040, y: 454, region: 'snow', shortLabel: 'Hang Băng Giá' },
  { mapId: 44, x: 1140, y: 492, region: 'snow', shortLabel: 'Đỉnh Okama' },
  { mapId: 45, x: 1064, y: 566, region: 'snow', shortLabel: 'Động Băng Tuyền' },
  { mapId: 46, x: 936, y: 608, region: 'snow', shortLabel: 'Tuyệt Đỉnh Băng' },

  // Quần Đảo Phong Ấn · Boss Tuần (Bottom-center volcanic magma islets)
  { mapId: 106, x: 564, y: 602, region: 'void_weekly', shortLabel: 'Quỷ Nhãn Vương' },
  { mapId: 103, x: 656, y: 568, region: 'void_weekly', shortLabel: 'Bọ Cạp Vương' },
  { mapId: 104, x: 618, y: 646, region: 'void_weekly', shortLabel: 'Ốc Sên Chúa' },
  { mapId: 107, x: 706, y: 622, region: 'void_weekly', shortLabel: 'Ninja Hắc Ám' },

  // Khe Nứt Trăng Khuyết · Boss Tháng (Top floating obsidian islands & crescent sky)
  { mapId: 101, x: 576, y: 94, region: 'void_monthly', shortLabel: 'Heo Rừng Chúa' },
  { mapId: 102, x: 716, y: 122, region: 'void_monthly', shortLabel: 'Bọ Chúa Địa Ngục' },
  { mapId: 108, x: 808, y: 80, region: 'void_monthly', shortLabel: 'Ma Dù Chúa' },
  { mapId: 105, x: 678, y: 46, region: 'void_monthly', shortLabel: 'Xà Vương Tím' },
];
