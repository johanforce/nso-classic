export type ItemRarity = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface RarityMeta {
  tier: ItemRarity;
  key: 'none' | 'white' | 'green' | 'blue' | 'purple' | 'red' | 'gold';
  label: string;
  bgHex: string;
  borderHex: string;
  textHex: string;
  glowRgba: string;
  statMult: number;
  rates: {
    normal: number; // % chance when equipment drops from regular mob
    boss1: number;  // % chance when equipment drops from ★ Boss
    boss2: number;  // % chance when equipment drops from ★★ Grand Boss
  };
}

export const RARITY_TABLE: readonly RarityMeta[] = [
  {
    tier: 0,
    key: 'none',
    label: 'Không màu',
    bgHex: '#2b211a',
    borderHex: '#6b5340',
    textHex: '#b8a28c',
    glowRgba: 'rgba(107, 83, 64, 0)',
    statMult: 1.0,
    rates: { normal: 45.0, boss1: 12.0, boss2: 5.0 },
  },
  {
    tier: 1,
    key: 'white',
    label: 'Trắng',
    bgHex: '#2f343c',
    borderHex: '#d4d4d8',
    textHex: '#f4f4f5',
    glowRgba: 'rgba(228, 228, 231, 0.18)',
    statMult: 1.05,
    rates: { normal: 30.0, boss1: 22.0, boss2: 12.0 },
  },
  {
    tier: 2,
    key: 'green',
    label: 'Xanh lá',
    bgHex: '#143022',
    borderHex: '#4ade80',
    textHex: '#86efac',
    glowRgba: 'rgba(74, 222, 128, 0.28)',
    statMult: 1.12,
    rates: { normal: 15.0, boss1: 28.0, boss2: 24.0 },
  },
  {
    tier: 3,
    key: 'blue',
    label: 'Xanh lam',
    bgHex: '#142942',
    borderHex: '#38bdf8',
    textHex: '#7dd3fc',
    glowRgba: 'rgba(56, 189, 248, 0.34)',
    statMult: 1.2,
    rates: { normal: 6.5, boss1: 22.0, boss2: 30.0 },
  },
  {
    tier: 4,
    key: 'purple',
    label: 'Tím',
    bgHex: '#2c1842',
    borderHex: '#c084fc',
    textHex: '#d8b4fe',
    glowRgba: 'rgba(192, 132, 252, 0.38)',
    statMult: 1.32,
    rates: { normal: 2.5, boss1: 12.0, boss2: 19.5 },
  },
  {
    tier: 5,
    key: 'red',
    label: 'Đỏ',
    bgHex: '#3e161b',
    borderHex: '#f87171',
    textHex: '#fca5a5',
    glowRgba: 'rgba(248, 113, 113, 0.45)',
    statMult: 1.48,
    rates: { normal: 0.85, boss1: 3.4, boss2: 7.5 },
  },
  {
    tier: 6,
    key: 'gold',
    label: 'Vàng',
    bgHex: '#3d2d0f',
    borderHex: '#facc15',
    textHex: '#fde047',
    glowRgba: 'rgba(250, 204, 21, 0.55)',
    statMult: 1.68,
    rates: { normal: 0.15, boss1: 0.6, boss2: 2.0 },
  },
] as const;

export function getRarityMeta(rarity?: number | null): RarityMeta {
  const safe = Math.max(0, Math.min(6, Math.floor(Number(rarity) || 0)));
  return RARITY_TABLE[safe] ?? RARITY_TABLE[0];
}

export function rollEquipmentRarity(levelBoss: number): ItemRarity {
  const key = levelBoss >= 2 ? 'boss2' : levelBoss === 1 ? 'boss1' : 'normal';
  const r = Math.random() * 100;
  let acc = 0;
  for (const meta of RARITY_TABLE) {
    acc += meta.rates[key];
    if (r < acc) return meta.tier;
  }
  return 0;
}

export interface UpgradeAuraTier {
  min: number;
  max: number;
  label: string;
  colorHex: string;
  className: string;
  desc: string;
}

export const UPGRADE_AURA_TIERS: readonly UpgradeAuraTier[] = [
  {
    min: 4,
    max: 7,
    label: 'Lam Quang',
    colorHex: '#38bdf8',
    className: 'nso-aura-blue',
    desc: 'Mở dòng chỉ số (+4) & viền sáng xanh lam chạy quanh khung.',
  },
  {
    min: 8,
    max: 11,
    label: 'Tử Quang',
    colorHex: '#c084fc',
    className: 'nso-aura-purple',
    desc: 'Mở dòng chỉ số (+8) & hào quang tím xoay quanh khung.',
  },
  {
    min: 12,
    max: 14,
    label: 'Huyết Quang',
    colorHex: '#f87171',
    className: 'nso-aura-red',
    desc: 'Mở dòng chỉ số (+12) & viền đỏ rực lửa xoay mượt.',
  },
  {
    min: 15,
    max: 16,
    label: 'Kim Quang',
    colorHex: '#facc15',
    className: 'nso-aura-gold',
    desc: 'Mở toàn bộ dòng (+14) & hào quang vàng hoàng kim rực rỡ.',
  },
] as const;

export function getUpgradeAuraClass(upgrade?: number | null): string {
  const up = Math.floor(Number(upgrade) || 0);
  if (up >= 15) return 'nso-aura-gold';
  if (up >= 12) return 'nso-aura-red';
  if (up >= 8) return 'nso-aura-purple';
  if (up >= 4) return 'nso-aura-blue';
  return '';
}

export type BagCategory = 'all' | 'equip' | 'stone' | 'consumable';

export const MAX_BAG_SLOTS = 42;
export const MAX_ITEM_STACK = 99;

export function isEquippableItemType(itemType: number): boolean {
  return (itemType >= 0 && itemType <= 9) || itemType === 10 || itemType === 11 || itemType === 12;
}

export function isStackableItemType(itemType: number): boolean {
  return !isEquippableItemType(itemType) && itemType !== 19;
}

export function getItemBagCategory(itemType: number): Exclude<BagCategory, 'all'> {
  if (isEquippableItemType(itemType)) return 'equip';
  if (itemType === 26) return 'stone';
  return 'consumable';
}
