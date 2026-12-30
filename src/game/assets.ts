// Asset image cache for authentic NSO tiles, backgrounds, nj_part sprites, mobs, NPCs, and icons

import { HAIR_PORTRAIT_IDS } from './charInfo.ts';

export interface PartFrame {
  id: number;
  dx: number;
  dy: number;
}

export interface PartDef {
  type: number; // 0=head, 1=body, 2=leg
  pi: PartFrame[];
}

const imgCache = new Map<string, HTMLImageElement>();
const failedCache = new Set<string>();
let partsRegistry: Record<string, PartDef> | null = null;
let partsLoading = false;

export function getImage(url: string): HTMLImageElement | null {
  if (!url || failedCache.has(url)) return null;
  const cached = imgCache.get(url);
  if (cached) {
    return cached.complete && cached.naturalWidth > 0 ? cached : null;
  }
  const img = new Image();
  img.decoding = 'async';
  img.onerror = () => {
    failedCache.add(url);
  };
  img.src = url;
  imgCache.set(url, img);
  return null;
}

export function loadPartsRegistry(): void {
  if (partsRegistry || partsLoading) return;
  partsLoading = true;
  fetch('/assets/parts/parts.json')
    .then((r) => r.json())
    .then((data: Record<string, PartDef>) => {
      partsRegistry = data;
    })
    .catch(() => {
      partsLoading = false;
    });
}

export function getPartDef(partId: number): PartDef | null {
  if (!partsRegistry) {
    loadPartsRegistry();
    return null;
  }
  return partsRegistry[String(partId)] ?? null;
}

export function getPartImage(iconId: number): HTMLImageElement | null {
  if (!iconId || iconId <= 0) return null;
  return getImage(`/assets/parts/${iconId}.png`);
}

// Compact 2D padded tile atlases (8 columns, 96x96 tile + 2px extruded border per side => 100x100 cell).
// Keeps every atlas <= 800x900px so iOS Safari never downsamples or introduces stripe artifacts (>4096px sheets).
// - tileId === 1: tile1_2_atlas.png holds tiles 1..60, tile1_atlas.png holds tiles 61..120
// - tileId === 2: tile2_atlas.png holds tiles 1..70, tile2_2_atlas.png holds tiles 71..141
const TILE_ATLAS_COLS = 8;
const TILE_ATLAS_CELL = 100;
const TILE_ATLAS_PAD = 2;
const themedAtlasCache = new Map<string, HTMLCanvasElement>();

function getThemedTileAtlas(
  cacheKey: string,
  img: HTMLImageElement,
  theme: 'snow' | 'ice_cave' | 'cave',
): HTMLImageElement | HTMLCanvasElement {
  const fullKey = `${cacheKey}:${theme}`;
  const cached = themedAtlasCache.get(fullKey);
  if (cached) return cached;
  if (typeof document === 'undefined') return img;

  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const cctx = canvas.getContext('2d');
  if (!cctx) return img;

  cctx.drawImage(img, 0, 0);
  const imgData = cctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const isIceCave = theme === 'ice_cave';
  const isStoneCave = theme === 'cave';

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 10) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    const isGreenFoliage =
      (g > r + 6 && g > b + 6) ||
      (g >= r - 2 && g > b + 14 && r < 178 && b < 130);
    const isWarmSoil = r > b + 28 && g > b + 12 && r >= g - 4 && lum > 90;
    const isYellowFlower = r > 188 && g > 165 && b < 95;
    const isNeutralStone = Math.abs(r - g) < 16 && Math.abs(g - b) < 16;

    if (isGreenFoliage) {
      if (isStoneCave) {
        // Cave stone paths: carved pale limestone / slate edges with clear readability against dark cave bg
        if (lum > 125) {
          const t = Math.min(1, (lum - 125) / 105);
          data[i] = Math.round(168 + t * 56);
          data[i + 1] = Math.round(178 + t * 54);
          data[i + 2] = Math.round(192 + t * 52);
        } else if (lum > 76) {
          const t = (lum - 76) / 49;
          data[i] = Math.round(108 + t * 58);
          data[i + 1] = Math.round(118 + t * 58);
          data[i + 2] = Math.round(132 + t * 58);
        } else {
          const t = lum / 76;
          data[i] = Math.round(54 + t * 52);
          data[i + 1] = Math.round(64 + t * 52);
          data[i + 2] = Math.round(76 + t * 54);
        }
      } else if (isIceCave) {
        if (lum > 125) {
          const t = Math.min(1, (lum - 125) / 110);
          data[i] = Math.round(135 + t * 85);
          data[i + 1] = Math.round(212 + t * 38);
          data[i + 2] = Math.round(245 + t * 10);
        } else if (lum > 76) {
          const t = (lum - 76) / 49;
          data[i] = Math.round(52 + t * 80);
          data[i + 1] = Math.round(138 + t * 72);
          data[i + 2] = Math.round(196 + t * 48);
        } else {
          const t = lum / 76;
          data[i] = Math.round(18 + t * 34);
          data[i + 1] = Math.round(62 + t * 72);
          data[i + 2] = Math.round(108 + t * 84);
        }
      } else {
        // Snow map: bright green -> crisp white snow; mid green -> ice-blue snow shadow; dark green -> frosted pine slate
        if (lum > 120) {
          const t = Math.min(1, (lum - 120) / 110);
          data[i] = Math.round(220 + t * 34);
          data[i + 1] = Math.round(238 + t * 17);
          data[i + 2] = 255;
        } else if (lum > 74) {
          const t = (lum - 74) / 46;
          data[i] = Math.round(146 + t * 72);
          data[i + 1] = Math.round(188 + t * 50);
          data[i + 2] = Math.round(226 + t * 29);
        } else {
          const t = lum / 74;
          data[i] = Math.round(52 + t * 76);
          data[i + 1] = Math.round(86 + t * 88);
          data[i + 2] = Math.round(122 + t * 94);
        }
      }
    } else if (isYellowFlower) {
      if (isStoneCave) {
        data[i] = 228;
        data[i + 1] = 198;
        data[i + 2] = 122;
      } else {
        data[i] = isIceCave ? 186 : 232;
        data[i + 1] = isIceCave ? 232 : 246;
        data[i + 2] = 255;
      }
    } else if (isWarmSoil) {
      // Transform warm ochre/yellow earth into cool-lit stone / slate rock while keeping texture contrast
      if (isStoneCave) {
        data[i] = Math.min(255, Math.round(lum * 0.54 + 42));
        data[i + 1] = Math.min(255, Math.round(lum * 0.56 + 45));
        data[i + 2] = Math.min(255, Math.round(lum * 0.62 + 52));
      } else if (isIceCave) {
        data[i] = Math.min(255, Math.round(lum * 0.42 + 16));
        data[i + 1] = Math.min(255, Math.round(lum * 0.62 + 34));
        data[i + 2] = Math.min(255, Math.round(lum * 0.85 + 58));
      } else {
        data[i] = Math.min(255, Math.round(lum * 0.56 + 30));
        data[i + 1] = Math.min(255, Math.round(lum * 0.66 + 40));
        data[i + 2] = Math.min(255, Math.round(lum * 0.78 + 54));
      }
    } else if (isNeutralStone) {
      if (isStoneCave) {
        data[i] = Math.min(255, Math.round(r * 0.98 + 8));
        data[i + 1] = Math.min(255, Math.round(g * 1.0 + 10));
        data[i + 2] = Math.min(255, Math.round(b * 1.04 + 14));
      } else {
        data[i] = Math.max(0, Math.round(r * 0.94));
        data[i + 1] = Math.min(255, Math.round(g * 0.99 + 4));
        data[i + 2] = Math.min(255, Math.round(b * 1.05 + 14));
      }
    }
  }

  cctx.putImageData(imgData, 0, 0);
  themedAtlasCache.set(fullKey, canvas);
  return canvas;
}

export function getTileSpriteSlice(
  tileId: number,
  tileCode: number,
  zoneTheme?: 'cave' | 'snow' | 'ice_cave',
): { img: HTMLImageElement | HTMLCanvasElement; sx: number; sy: number } | null {
  if (tileCode <= 0) return null;
  const idx = tileCode - 1;
  const safeId = tileId === 2 ? 2 : 1;
  const firstSheetCount = safeId === 2 ? 70 : 60;
  const firstSheetUrl = safeId === 2 ? '/assets/tiles/tile2_atlas.png' : '/assets/tiles/tile1_2_atlas.png';
  const secondSheetUrl = safeId === 2 ? '/assets/tiles/tile2_2_atlas.png' : '/assets/tiles/tile1_atlas.png';

  const isFirst = idx < firstSheetCount;
  const localIdx = isFirst ? idx : idx - firstSheetCount;
  if (localIdx < 0) return null;

  const sheetUrl = isFirst ? firstSheetUrl : secondSheetUrl;
  const img = getImage(sheetUrl);
  if (!img) return null;

  const col = localIdx % TILE_ATLAS_COLS;
  const row = Math.floor(localIdx / TILE_ATLAS_COLS);
  const sx = col * TILE_ATLAS_CELL + TILE_ATLAS_PAD;
  const sy = row * TILE_ATLAS_CELL + TILE_ATLAS_PAD;
  if (sx + 96 > img.naturalWidth || sy + 96 > img.naturalHeight) return null;

  const finalImg =
    zoneTheme === 'snow' || zoneTheme === 'ice_cave' || zoneTheme === 'cave'
      ? getThemedTileAtlas(sheetUrl, img, zoneTheme)
      : img;
  return { img: finalImg, sx, sy };
}

// Exact layer suffix table from unity/StaticObj.cs (TYPEBG)
const TYPE_BG_LAYERS: Record<number, readonly [number, number, number, number]> = {
  0: [0, 0, 0, 0],
  1: [1, 1, 1, 1],
  3: [2, 2, 2, 2],
  4: [3, 3, 3, 3],
  5: [7, 7, 6, 5],
  6: [4, -1, -1, 4],
  7: [6, 6, 6, 5],
};

export function getBgLayer(bgId: number, layerIndex: number): HTMLImageElement | null {
  const row = TYPE_BG_LAYERS[bgId] ?? TYPE_BG_LAYERS[0];
  const suffix = row[layerIndex] ?? -1;
  if (suffix < 0) return null;
  return getImage(`/assets/bg/bg${layerIndex}${suffix}.png`);
}

export function getIconUrl(iconId: number | undefined): string {
  return iconId !== undefined ? `/assets/icons/${iconId}.png` : '/assets/icons/493.png';
}

export function getHeadPortraitUrl(hair: number, gender: number): string {
  const list = HAIR_PORTRAIT_IDS[gender === 0 ? 0 : 1];
  const iconId = list[Math.abs(hair) % list.length];
  return `/assets/parts/${iconId}.png`;
}

const NPC_HEAD_PORTRAIT: Record<number, number> = {
  0: 834,  // Kanata
  1: 855,  // Furoya
  2: 825,  // Ameji
  3: 852,  // Kiriko
  4: 828,  // Tabemono
  5: 858,  // Kamakura
  6: 846,  // Kenshinto
  7: 840,  // Umayaki
  8: 840,  // Umayaki
  9: 1115, // Cô Toyotomi
  10: 1113, // Thầy Ookamesama
  11: 1114, // Thầy Kazeto
  12: 849, // Tajima
  15: 1057, // Fujiwara
  19: 1125, // Kirin
  24: 665, // Okanechan
  25: 831, // Rikudou
  26: 1197, // Goosho
  28: 1263, // Shinwa
  29: 1288, // Chị Hằng
  30: 1285, // Rakkii
};

export function getNpcPortraitUrl(npcId: number): string {
  const imgId = NPC_HEAD_PORTRAIT[npcId] ?? 849;
  return `/assets/parts/${imgId}.png`;
}

export function getClassName(classId: number): string {
  switch (classId) {
    case 1: return 'Ninja Kiếm';
    case 2: return 'Ninja Phi Tiêu';
    case 3: return 'Ninja Kunai';
    case 4: return 'Ninja Cung';
    case 5: return 'Ninja Đao';
    case 6: return 'Ninja Quạt';
    default: return 'Chưa vào lớp';
  }
}

export function getClassColor(classId: number): string {
  switch (classId) {
    case 1: return '#ef4444';
    case 2: return '#38bdf8';
    case 3: return '#a78bfa';
    case 4: return '#22c55e';
    case 5: return '#f97316';
    case 6: return '#eab308';
    default: return '#e2e8f0';
  }
}

export function getEquipSlotLabel(type: number): string {
  switch (type) {
    case 0: return 'Nón';
    case 1: return 'Vũ khí';
    case 2: return 'Áo';
    case 3: return 'Liên';
    case 4: return 'Găng';
    case 5: return 'Nhẫn';
    case 6: return 'Quần';
    case 7: return 'Ngọc bội';
    case 8: return 'Giày';
    case 9: return 'Phù';
    case 10: return 'Thú nuôi';
    case 11: return 'Mặt nạ';
    case 12: return 'Xe Moto';
    default: return 'Trang bị';
  }
}

export interface SkillFrameStep {
  status: number;
  effS0Id: number;
  e0dx: number;
  e0dy: number;
  effS1Id: number;
  e1dx: number;
  e1dy: number;
  effS2Id: number;
  e2dx: number;
  e2dy: number;
  arrowId: number;
  adx: number;
  ady: number;
}

export interface SkillPaintDef {
  id: number;
  effId: number;
  numEff: number;
  stand: SkillFrameStep[];
  fly: SkillFrameStep[];
}

export interface EffectFrameDef {
  idImg: number;
  dx: number;
  dy: number;
}

export interface EffectPaintDef {
  idEf: number;
  frames: EffectFrameDef[];
}

export interface ArrowPaintDef {
  id: number;
  imgId: [number, number, number];
}

interface SkillsRegistry {
  arrows: Record<string, ArrowPaintDef>;
  effects: Record<string, EffectPaintDef>;
  skills: Record<string, SkillPaintDef>;
  spriteScale: Record<string, number>;
}

let skillsRegistry: SkillsRegistry | null = null;
let skillsLoading = false;
const pendingPreloadSkillIds = new Set<number>([0]);
const preloadedSkillIds = new Set<number>();

function flushSkillPreloadQueue(): void {
  if (!skillsRegistry) return;
  for (const skillId of pendingPreloadSkillIds) {
    if (preloadedSkillIds.has(skillId)) continue;
    preloadedSkillIds.add(skillId);
    const sp = skillsRegistry.skills[String(skillId)];
    if (!sp) continue;

    const effIds = new Set<number>();
    if (sp.effId > 0) effIds.add(sp.effId);
    for (const step of [...sp.stand, ...sp.fly]) {
      if (step.effS0Id > 0) effIds.add(step.effS0Id);
      if (step.effS1Id > 0) effIds.add(step.effS1Id);
      if (step.effS2Id > 0) effIds.add(step.effS2Id);
      if (step.arrowId > 0) {
        const arr = skillsRegistry.arrows[String(step.arrowId)];
        if (arr && arr.imgId[0] > 0) {
          getImage(`/assets/skills/${arr.imgId[0]}.png`);
        }
      }
    }
    for (const eid of effIds) {
      const eff = skillsRegistry.effects[String(eid)];
      if (!eff) continue;
      for (const f of eff.frames) {
        if (f && f.idImg > 0) {
          getImage(`/assets/skills/${f.idImg}.png`);
        }
      }
    }
  }
  pendingPreloadSkillIds.clear();
}

let allSkillsQueued = false;

function preloadAllSkillAssetsBatched(data: SkillsRegistry): void {
  if (allSkillsQueued) return;
  allSkillsQueued = true;

  const urls = new Set<string>();
  for (const arr of Object.values(data.arrows)) {
    if (arr?.imgId?.[0] > 0) urls.add(`/assets/skills/${arr.imgId[0]}.png`);
  }
  for (const eff of Object.values(data.effects)) {
    if (!eff?.frames) continue;
    for (const f of eff.frames) {
      if (f && f.idImg > 0) urls.add(`/assets/skills/${f.idImg}.png`);
    }
  }

  const list = Array.from(urls);
  let cursor = 0;
  const pump = () => {
    const end = Math.min(list.length, cursor + 48);
    for (let i = cursor; i < end; i++) {
      getImage(list[i]);
    }
    cursor = end;
    if (cursor < list.length) {
      window.setTimeout(pump, 35);
    }
  };
  window.setTimeout(pump, 50);
}

export function preloadSkillAssets(skillIds: number[]): void {
  for (const id of skillIds) {
    if (Number.isFinite(id) && id >= 0 && !preloadedSkillIds.has(id)) {
      pendingPreloadSkillIds.add(id);
    }
  }
  if (!skillsRegistry) {
    loadSkillsRegistry();
    return;
  }
  flushSkillPreloadQueue();
}

export function loadSkillsRegistry(): void {
  if (skillsRegistry || skillsLoading) return;
  skillsLoading = true;
  fetch('/assets/skills/skills.json')
    .then((r) => r.json())
    .then((data: SkillsRegistry) => {
      skillsRegistry = data;
      flushSkillPreloadQueue();
      preloadAllSkillAssetsBatched(data);
    })
    .catch(() => {
      skillsLoading = false;
    });
}

export function getSkillPaint(skillId: number): SkillPaintDef | null {
  if (!skillsRegistry) {
    loadSkillsRegistry();
    return null;
  }
  return skillsRegistry.skills[String(skillId)] ?? skillsRegistry.skills['0'] ?? null;
}

export function getSkillEffect(effId: number): EffectPaintDef | null {
  if (!effId || effId <= 0 || !skillsRegistry) return null;
  return skillsRegistry.effects[String(effId)] ?? null;
}

export function getSkillArrow(arrowId: number): ArrowPaintDef | null {
  if (!arrowId || arrowId <= 0 || !skillsRegistry) return null;
  return skillsRegistry.arrows[String(arrowId)] ?? null;
}

export function getSkillSprite(imgId: number): { img: HTMLImageElement; scale: number } | null {
  if (!imgId || imgId <= 0) return null;
  const img = getImage(`/assets/skills/${imgId}.png`);
  if (!img) return null;
  const scale = skillsRegistry?.spriteScale?.[String(imgId)] ?? 2;
  return { img, scale };
}

export function getDefaultWeaponPartForClass(classId: number): number {
  switch (classId) {
    case 1: return 12; // Kiếm
    case 3: return 41; // Kunai
    case 4: return 14; // Cung
    case 5: return 13; // Đao
    case 6: return 16; // Quạt
    default: return 0; // Phi Tiêu has no back weapon in official NSO
  }
}

export function preloadCoreAssets(): void {
  loadPartsRegistry();
  loadSkillsRegistry();
  const urls = [
    '/assets/tiles/tile1_atlas.png',
    '/assets/tiles/tile1_2_atlas.png',
    '/assets/tiles/tile2_atlas.png',
    '/assets/tiles/tile2_2_atlas.png',
    '/assets/tiles/water.png',
    '/assets/tiles/wtf.png',
    '/assets/tiles/twtf.png',
    '/assets/ui/wpt0.png',
    '/assets/ui/arrow.png',
    '/assets/bg/bg00.png',
    '/assets/bg/bg10.png',
    '/assets/bg/bg20.png',
    '/assets/bg/bg30.png',
    '/assets/parts/32.png',
    '/assets/parts/146.png',
    // Preload all 5 authentic school weapon sprites
    '/assets/parts/262.png',
    '/assets/parts/263.png',
    '/assets/parts/283.png',
    '/assets/parts/347.png',
    '/assets/parts/925.png',
  ];
  urls.forEach(getImage);
}
