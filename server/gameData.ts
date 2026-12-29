import fs from 'node:fs';
import path from 'node:path';
import {
  TILE_FLAGS,
  type GameCatalog,
  type ItemInstance,
  type ItemOption,
  type ItemTemplate,
  type MapTemplate,
  type MobTemplate,
  type NClass,
  type NpcTemplate,
  type PrivatePlayerData,
  type SkillTemplate,
  type StoreEntry,
  type TaskTemplate,
} from '../shared/types.ts';
import { getRarityMeta } from '../shared/rarity.ts';
import { applyWorldExpansion } from './worldExpansion.ts';

interface RawGameData {
  maps: Record<string, MapTemplate>;
  npcs: Record<string, NpcTemplate>;
  mobs: Record<string, MobTemplate>;
  classes: Record<string, NClass>;
  skills: Record<string, SkillTemplate>;
  items: Record<string, ItemTemplate>;
  itemOptions: Record<string, { id: number; name: string; type: number }>;
  stores: Record<string, StoreEntry[]>;
  expTable: number[];
  tasks: TaskTemplate[];
  upgrades: GameCatalog['upgrades'];
}

const dataPath = path.resolve(process.cwd(), 'server', 'data', 'gameData.json');
const raw: RawGameData = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));
applyWorldExpansion(raw);

export const CLASS_SWITCH_SCROLL_ID = 261;
export const CLASS_SWITCH_SCROLL_PRICE = 100000;

if (!raw.items[String(CLASS_SWITCH_SCROLL_ID)]) {
  raw.items[String(CLASS_SWITCH_SCROLL_ID)] = {
    id: CLASS_SWITCH_SCROLL_ID,
    type: 27,
    gender: 2,
    name: 'Cuộn Chuyển Đổi Môn Phái',
    description: 'Dùng khi gặp Cô Toyotomi, Thầy Ookamesama hoặc Thầy Kazeto để đổi sang hệ/môn phái khác (tự động hoàn điểm kỹ năng và tháo vũ khí cũ).',
    level: 10,
    iconId: 492,
    part: -1,
    isUpToUp: true,
  };
}
if (raw.stores['2'] && !raw.stores['2'].some((e) => e.templateId === CLASS_SWITCH_SCROLL_ID)) {
  raw.stores['2'].push({
    templateId: CLASS_SWITCH_SCROLL_ID,
    sys: 0,
    coin: CLASS_SWITCH_SCROLL_PRICE,
    yen: CLASS_SWITCH_SCROLL_PRICE,
    gold: 0,
    options: [],
  });
}

export const gameData = raw;

export function getMap(mapId: number): MapTemplate | undefined {
  return raw.maps[String(mapId)];
}

export function getNpcTemplate(npcId: number): NpcTemplate | undefined {
  return raw.npcs[String(npcId)];
}

export function getMobTemplate(templateId: number): MobTemplate | undefined {
  return raw.mobs[String(templateId)];
}

export function getItemTemplate(templateId: number): ItemTemplate | undefined {
  return raw.items[String(templateId)];
}

export function getSkillTemplate(templateId: number): SkillTemplate | undefined {
  return raw.skills[String(templateId)];
}

export function getClassTemplate(classId: number): NClass | undefined {
  return raw.classes[String(classId)];
}

export function getStore(storeType: number): StoreEntry[] {
  return raw.stores[String(storeType)] ?? [];
}

export function getExpForLevel(level: number): number {
  const safeLv = Math.max(1, Math.floor(level));
  // Smooth, balanced progression curve with NO level cap (players can level infinitely)
  return Math.round(150 * Math.pow(safeLv, 1.55) + safeLv * 120);
}

export function getTaskTemplate(taskId: number): TaskTemplate | undefined {
  return raw.tasks.find((t) => t.id === taskId);
}

export function getTileType(map: MapTemplate, tx: number, ty: number): number {
  if (tx < 0 || tx >= map.tmw || ty < 0) return 0;
  if (ty >= map.tmh) return TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND;
  return map.types[ty * map.tmw + tx] ?? 0;
}

export function isPureSolidWall(flags: number): boolean {
  return (flags & (TILE_FLAGS.T_LEFT | TILE_FLAGS.T_RIGHT)) !== 0;
}

export function isWallBlockingMove(flags: number, moveDir: number): boolean {
  if (moveDir > 0) return (flags & TILE_FLAGS.T_LEFT) !== 0;
  if (moveDir < 0) return (flags & TILE_FLAGS.T_RIGHT) !== 0;
  return false;
}

export function isWalkableSurface(flags: number): boolean {
  return (flags & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_BRIDGE)) !== 0;
}

export function findGroundY(map: MapTemplate, px: number, startPy: number): number {
  const tx = Math.max(0, Math.min(map.tmw - 1, Math.floor(px / map.tileSize)));
  const startTy = Math.max(0, Math.min(map.tmh - 1, Math.floor(startPy / map.tileSize)));

  // 1. Search downward for an open walkable T_TOP / T_BRIDGE surface (tile above is not a solid wall)
  for (let ty = startTy; ty < map.tmh; ty++) {
    const t = getTileType(map, tx, ty);
    const above = ty > 0 ? getTileType(map, tx, ty - 1) : 0;
    if (isWalkableSurface(t) && !isPureSolidWall(above)) {
      return ty * map.tileSize;
    }
  }
  // 2. Fallback downward: any T_TOP/T_BRIDGE surface
  for (let ty = startTy; ty < map.tmh; ty++) {
    const t = getTileType(map, tx, ty);
    if (isWalkableSurface(t)) {
      return ty * map.tileSize;
    }
  }
  // 3. Search upward for an open walkable surface (if startPy was already below ground)
  for (let ty = startTy; ty >= 0; ty--) {
    const t = getTileType(map, tx, ty);
    const above = ty > 0 ? getTileType(map, tx, ty - 1) : 0;
    if (isWalkableSurface(t) && !isPureSolidWall(above)) {
      return ty * map.tileSize;
    }
  }
  return Math.max(map.tileSize * 2, (map.tmh - 2) * map.tileSize);
}

export function getGameCatalog(): GameCatalog {
  const mapsMeta = Object.values(raw.maps)
    .sort((a, b) => a.id - b.id)
    .map((m) => {
      const levels = m.mobs.filter((mb) => mb.templateId !== 0).map((mb) => mb.level);
      return {
        id: m.id,
        name: m.name,
        description: m.description,
        tileID: m.tileID,
        bgID: m.bgID,
        tmw: m.tmw,
        tmh: m.tmh,
        waypoints: m.waypoints.map((w) => ({ targetMapId: w.targetMapId })),
        mobCount: m.mobs.length,
        npcCount: m.npcs.length,
        minMobLevel: levels.length ? Math.min(...levels) : 1,
        maxMobLevel: levels.length ? Math.max(...levels) : 1,
        isBossArena: m.isBossArena,
        bossTemplateId: m.bossTemplateId,
        bossLevel: m.bossLevel,
        bossTier: m.bossTier,
        locked: m.locked,
        requiredQuestId: m.requiredQuestId,
        eventTheme: m.eventTheme,
        zoneTheme: m.zoneTheme,
      };
    });

  return {
    mapsMeta,
    npcs: raw.npcs,
    mobs: raw.mobs,
    classes: raw.classes,
    skills: raw.skills,
    items: raw.items,
    itemOptions: raw.itemOptions,
    stores: raw.stores,
    expTable: raw.expTable,
    tasks: raw.tasks,
    upgrades: raw.upgrades,
  };
}

export function getClassStarterWeapon(classId: number): number {
  switch (classId) {
    case 1: return 94;  // Bạch Hạc Kiếm
    case 2: return 114; // Phàm Ý Tiêu
    case 3: return 99;  // Hắc Nanh Dao (Kunai)
    case 4: return 109; // Minh Nguyệt Cung
    case 5: return 104; // Trãm Mã Đao
    case 6: return 119; // Phong Ý Quạt
    default: return 194; // Kiếm Gỗ
  }
}

/**
 * Returns the required classId (1..6) for a weapon templateId, or 0 if usable by all classes (Kiếm Gỗ).
 */
export function getWeaponRequiredClass(templateId: number): number {
  if (templateId === 194) return 0; // Kiếm Gỗ (tân thủ)
  if (templateId >= 94 && templateId <= 98) return 1;   // Kiếm
  if (templateId >= 114 && templateId <= 118) return 2; // Phi Tiêu
  if (templateId >= 99 && templateId <= 103) return 3;  // Kunai / Dao
  if (templateId >= 109 && templateId <= 113) return 4; // Cung
  if (templateId >= 104 && templateId <= 108) return 5; // Đao
  if (templateId >= 119 && templateId <= 123) return 6; // Quạt
  return 0;
}

export function getClassPrimaryColor(classId: number): string {
  switch (classId) {
    case 1: return '#ef4444'; // Kiếm - Hỏa
    case 2: return '#38bdf8'; // Phi Tiêu - Băng
    case 3: return '#a78bfa'; // Kunai - Lôi/Băng
    case 4: return '#22c55e'; // Cung - Băng/Mộc
    case 5: return '#f97316'; // Đao - Hỏa
    case 6: return '#eab308'; // Quạt - Phong
    default: return '#e2e8f0';
  }
}

export function createItemInstance(
  templateId: number,
  quantity = 1,
  upgrade = 0,
  options: ItemOption[] = [],
  sys = 0,
  isLock = false,
  rarity = 0,
): ItemInstance {
  return {
    uid: `it_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    templateId,
    quantity,
    upgrade,
    isLock,
    sys,
    rarity,
    options: options.map((o) => ({ id: o.id, param: o.param })),
  };
}

export function getOptionUnlockUpgrade(optionId: number): number {
  if (optionId === 27 || optionId === 30) return 4;
  if (optionId === 28 || optionId === 31 || optionId === 37) return 8;
  if (optionId === 29 || optionId === 32 || optionId === 38) return 12;
  if (optionId === 33 || optionId === 34 || optionId === 35 || optionId === 36 || optionId === 39) return 14;
  return 0;
}

const directStoreEquipMap = new Map<number, { options: ItemOption[]; sys: number }>();
const storeEquipByType = new Map<number, Array<{ level: number; options: ItemOption[]; sys: number }>>();
for (const entries of Object.values(raw.stores)) {
  for (const e of entries) {
    if (!e.options || e.options.length === 0) continue;
    const tpl = raw.items[String(e.templateId)];
    if (!tpl || tpl.type > 11) continue;
    const cloned = { options: e.options.map((o) => ({ id: o.id, param: o.param })), sys: e.sys ?? 0 };
    if (!directStoreEquipMap.has(e.templateId)) {
      directStoreEquipMap.set(e.templateId, cloned);
    }
    const list = storeEquipByType.get(tpl.type) ?? [];
    list.push({ level: tpl.level, options: cloned.options, sys: cloned.sys });
    storeEquipByType.set(tpl.type, list);
  }
}

export function getAuthenticOptionsForTemplate(templateId: number): { options: ItemOption[]; sys: number } {
  if (templateId === 246) {
    // Dơi đen: Hỗ trợ tấn công quái
    return { options: [{ id: 0, param: 40 }, { id: 1, param: 40 }], sys: 0 };
  }
  const direct = directStoreEquipMap.get(templateId);
  if (direct) {
    return { options: direct.options.map((o) => ({ id: o.id, param: o.param })), sys: direct.sys };
  }
  const tpl = getItemTemplate(templateId);
  if (!tpl || tpl.type > 11) return { options: [], sys: 0 };
  const candidates = storeEquipByType.get(tpl.type);
  if (!candidates || candidates.length === 0) return { options: [], sys: 0 };
  let best = candidates[0];
  let bestDiff = Math.abs(best.level - tpl.level);
  for (const c of candidates) {
    const diff = Math.abs(c.level - tpl.level);
    if (diff < bestDiff) {
      best = c;
      bestDiff = diff;
    }
  }
  return { options: best.options.map((o) => ({ id: o.id, param: o.param })), sys: best.sys };
}

export function backfillMissingItemOptions(p: PrivatePlayerData): boolean {
  let changed = false;
  const check = (inst: ItemInstance | null | undefined) => {
    if (!inst) return;
    const tpl = getItemTemplate(inst.templateId);
    if (!tpl || tpl.type > 11) return;
    if (!Array.isArray(inst.options) || inst.options.length === 0) {
      const auth = getAuthenticOptionsForTemplate(inst.templateId);
      if (auth.options.length > 0) {
        inst.options = auth.options;
        if (!inst.sys) inst.sys = auth.sys;
        changed = true;
      }
    }
  };
  for (const inst of Object.values(p.equipment)) check(inst);
  for (const inst of p.bag) check(inst);
  return changed;
}

// Recompute authentic derived stats inspired by server1 Java Char.java
export function recomputePlayerStats(p: PrivatePlayerData): void {
  const isPowerClass = p.classId === 1 || p.classId === 3 || p.classId === 5;
  let equipAtk = 0;
  let equipAtkPct = 0;
  let equipDef = 0;
  let equipHp = 0;
  let equipHpPct = 0;
  let equipMp = 0;
  let equipMpPct = 0;
  let equipCrit = 0;
  let equipCritDmgPct = 0;
  let equipSpeedPct = 0;
  let equipEvasion = 0;
  let equipAccuracy = 0;
  let equipReflect = 0;
  let equipResistFire = 0;
  let equipResistIce = 0;
  let equipResistWind = 0;
  let equipResistAll = 0;
  let equipHpRegen5s = 0;
  let equipMpRegen5s = 0;

  for (const inst of Object.values(p.equipment)) {
    if (!inst) continue;
    const tpl = getItemTemplate(inst.templateId);
    if (!tpl) continue;
    const upMult = 1 + inst.upgrade * 0.14;
    const rarityMult = tpl.type <= 11 ? getRarityMeta(inst.rarity).statMult : 1;
    const hasRealOpts = Array.isArray(inst.options) && inst.options.length > 0;

    // Fallback base stats only when an item has zero real option lines
    if (!hasRealOpts) {
      if (tpl.type === 1) {
        equipAtk += Math.round((20 + tpl.level * 5) * upMult * rarityMult);
      } else if (tpl.type === 0 || tpl.type === 2 || tpl.type === 4 || tpl.type === 6 || tpl.type === 8) {
        equipDef += Math.round((6 + tpl.level * 1.4) * upMult * rarityMult);
        equipHp += Math.round((25 + tpl.level * 6) * upMult * rarityMult);
      } else if (tpl.type === 3 || tpl.type === 5 || tpl.type === 7 || tpl.type === 9) {
        equipHp += Math.round((20 + tpl.level * 4) * upMult * rarityMult);
        equipMp += Math.round((15 + tpl.level * 3) * upMult * rarityMult);
        equipCrit += 2;
      }
    }

    for (const opt of inst.options) {
      const reqUp = getOptionUnlockUpgrade(opt.id);
      if (inst.upgrade < reqUp) continue;
      // Base stats scale with both upgrade & rarity; milestone (+4/+8/+12/+14) lines scale gently with rarity
      const scaled =
        reqUp === 0
          ? Math.round(opt.param * upMult * rarityMult)
          : Math.round(opt.param * rarityMult);
      switch (opt.id) {
        case 0: // Tấn công ngoại
        case 21: // Hỏa công ngoại
        case 23: // Băng sát ngoại
        case 25: // Phong lôi ngoại
        case 38: // (+12) Tấn công cơ bản vũ khí
          if (isPowerClass || p.classId === 0 || opt.id === 38) equipAtk += scaled;
          else equipAtk += Math.round(scaled * 0.45);
          break;
        case 1: // Tấn công nội
        case 22: // Hỏa công nội
        case 24: // Băng sát nội
        case 26: // Phong lôi nội
          if (!isPowerClass || p.classId === 0) equipAtk += scaled;
          else equipAtk += Math.round(scaled * 0.45);
          break;
        case 8: // Vật công ngoại %
          if (isPowerClass || p.classId === 0) equipAtkPct += opt.param;
          break;
        case 9: // Vật công nội %
          if (!isPowerClass || p.classId === 0) equipAtkPct += opt.param;
          break;
        case 2: // Kháng hỏa
        case 11:
        case 33:
          equipResistFire += scaled;
          break;
        case 3: // Kháng băng
        case 12:
        case 34:
          equipResistIce += scaled;
          break;
        case 4: // Kháng phong
        case 13:
        case 35:
          equipResistWind += scaled;
          break;
        case 20: // Kháng tất cả
        case 36:
          equipResistAll += scaled;
          break;
        case 5: // Né đòn
        case 17:
          equipEvasion += scaled;
          break;
        case 6: // HP tối đa
        case 32:
          equipHp += scaled;
          break;
        case 31: // (+8) Tỉ lệ HP tối đa %
          equipHpPct += opt.param;
          break;
        case 7: // MP tối đa
        case 19:
        case 29:
          equipMp += scaled;
          break;
        case 28: // (+8) Tỉ lệ MP tối đa %
          equipMpPct += opt.param;
          break;
        case 10: // Chính xác
        case 18:
          equipAccuracy += scaled;
          break;
        case 14: // Chí mạng
        case 37:
          equipCrit += Math.max(1, Math.round(scaled * 0.25));
          break;
        case 15: // Phản đòn cận chiến
          equipReflect += scaled;
          break;
        case 16: // Tốc độ di chuyển %
          equipSpeedPct += opt.param;
          break;
        case 27: // (+4) Hồi MP / 5s
          equipMpRegen5s += scaled;
          break;
        case 30: // (+4) Hồi HP / 5s
          equipHpRegen5s += scaled;
          break;
        case 39: // (+14) Tấn công khi đánh chí mạng %
          equipCritDmgPct += opt.param;
          break;
        case 47: // Giảm trừ sát thương (def)
          equipDef += scaled;
          break;
        default:
          break;
      }
    }
  }

  // Passive skill bonuses
  for (const sk of p.skills) {
    if (sk.point <= 0) continue;
    const tpl = getSkillTemplate(sk.templateId);
    if (tpl && tpl.type === 0) {
      equipAtk += sk.point * 12;
      equipHp += sk.point * 35;
      equipCrit += Math.floor(sk.point * 0.8);
    }
  }

  const buffBonus = p.buffActiveUntil > Date.now() ? 1.2 : 1;

  p.maxHp = Math.max(100, Math.round((150 + p.vit * 20 + p.level * 25 + equipHp) * (1 + equipHpPct / 100) * buffBonus));
  p.maxMp = Math.max(80, Math.round((100 + p.int * 15 + p.level * 15 + equipMp) * (1 + equipMpPct / 100) * buffBonus));
  const baseStatAtk = isPowerClass ? p.str * 3.5 + p.dex * 0.8 : p.int * 3.2 + p.dex * 1.1;
  p.atk = Math.max(12, Math.round((18 + baseStatAtk + p.level * 4 + equipAtk) * (1 + equipAtkPct / 100) * buffBonus));
  p.def = Math.max(2, Math.round(5 + p.vit * 1.1 + p.level * 1.3 + equipDef));
  p.crit = Math.min(60, Math.round(5 + p.dex * 0.25 + equipCrit));
  p.speed = Math.min(
    280,
    Math.round((165 + p.dex * 0.45) * (1 + equipSpeedPct / 100) + (p.buffActiveUntil > Date.now() ? 22 : 0)),
  );
  p.evasion = Math.max(0, Math.round(p.dex * 0.6 + equipEvasion));
  p.accuracy = Math.max(0, Math.round(p.dex * 0.8 + p.level * 2 + equipAccuracy));
  p.reflect = Math.max(0, equipReflect);
  p.critDmgBonus = Math.max(0, equipCritDmgPct);
  p.resistFire = Math.max(0, equipResistFire);
  p.resistIce = Math.max(0, equipResistIce);
  p.resistWind = Math.max(0, equipResistWind);
  p.resistAll = Math.max(0, equipResistAll);
  p.hpRegen5s = Math.max(0, equipHpRegen5s);
  p.mpRegen5s = Math.max(0, equipMpRegen5s);
  p.expToNext = getExpForLevel(p.level);

  p.hp = Math.min(p.hp, p.maxHp);
  p.mp = Math.min(p.mp, p.maxMp);

  const wpn = p.equipment['1'];
  p.weaponTemplateId = wpn ? wpn.templateId : null;
  p.weaponUpgrade = wpn ? wpn.upgrade : 0;
  p.hatTemplateId = p.equipment['0'] ? p.equipment['0']!.templateId : null;
  p.armorTemplateId = p.equipment['2'] ? p.equipment['2']!.templateId : null;
  p.maskTemplateId = p.equipment['11'] ? p.equipment['11']!.templateId : null;
  p.petTemplateId = p.equipment['10'] ? p.equipment['10']!.templateId : null;
}
