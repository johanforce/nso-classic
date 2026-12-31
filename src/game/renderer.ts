import {
  TILE_FLAGS,
  type FloatingFxEvent,
  type GameCatalog,
  type ItemDropState,
  type MapTemplate,
  type MobRuntimeState,
  type PlayerTaskState,
  type PublicPlayerState,
} from '../../shared/types.ts';
import { getActiveQuestDef, getHiddenMotoState, isQuestNpcMatch } from '../../shared/tasks.ts';
import { getRarityMeta, isEquippableItemType } from '../../shared/rarity.ts';
import { VOID_BOSS_BY_MAP_ID } from '../../shared/events.ts';
import {
  getBgLayer,
  getClassColor,
  getDefaultWeaponPartForClass,
  getIconUrl,
  getImage,
  getPartDef,
  getPartImage,
  getSkillArrow,
  getSkillEffect,
  getSkillPaint,
  getSkillSprite,
  getTileSpriteSlice,
  type EffectPaintDef,
} from './assets.ts';
import {
  CHAR_INFO,
  DEFAULT_BODY_PART,
  DEFAULT_HAIR_PARTS,
  DEFAULT_LEG_PART,
  selectCharFrame,
} from './charInfo.ts';

export interface ActiveFx extends FloatingFxEvent {
  startX: number;
  startY: number;
}

export interface SpeechBubble {
  text: string;
  until: number;
}

export interface DropSpawnAnim {
  startX: number;
  startY: number;
  bornAt: number;
}

export interface CollectingDropFx {
  id: string;
  templateId: number;
  quantity: number;
  fromX: number;
  fromY: number;
  startAt: number;
}

export interface MobDeathAnim {
  id: string;
  templateId: number;
  levelBoss: number;
  dir: number;
  knockDir: number;
  startX: number;
  startY: number;
  startAt: number;
}

export interface RenderContextState {
  map: MapTemplate;
  catalog: GameCatalog;
  players: PublicPlayerState[];
  selfId: string;
  mobs: MobRuntimeState[];
  mobDeathAnims?: MobDeathAnim[];
  drops: ItemDropState[];
  dropAnims?: Map<string, DropSpawnAnim>;
  collectingDrops?: CollectingDropFx[];
  selectedMobId: string | null;
  selectedNpcId: number | null;
  playerTask?: PlayerTaskState;
  fxList: ActiveFx[];
  bubbles: Map<string, SpeechBubble>;
  camX: number;
  camY: number;
  time: number;
  zoom: number;
}

// Verified native facing direction of every monster PNG on disk:
//  -1 = sprite art faces LEFT  -> flip when moving RIGHT (dir > 0)
//   0 = front/symmetric/static -> never flip
//  +1 = sprite art faces RIGHT -> flip when moving LEFT  (dir < 0)
const MOB_LEFT_FACING_IDS = new Set([12, 15, 19]);
const MOB_NO_FLIP_IDS = new Set([0, 6, 20]);

function shouldFlipMobSprite(templateId: number, dir: number): boolean {
  if (MOB_NO_FLIP_IDS.has(templateId)) return false;
  if (MOB_LEFT_FACING_IDS.has(templateId)) return dir > 0;
  return dir < 0;
}

// Per-mob frame separation: NSO mob frame arrays pack walk/idle, hurt, and special poses together.
// Keeping hurt frames strictly out of normal walk/patrol cycling prevents untouched mobs from looking hit.
function getMobWalkFrames(templateId: number, frames: string[]): string[] {
  if (frames.length <= 1) return frames;
  if (templateId === 14) return frames.slice(0, 2); // Ong lửa: 2 flying frames
  if (templateId === 15) {
    // Ốc đá: s0 & s2 are walk/idle poses; s1 & s3 are the hurt pose
    return frames.length >= 3 ? [frames[0], frames[2]] : [frames[0]];
  }
  if (templateId === 16) {
    // Piranha: m1000 (open mouth) & m1001 (closed mouth) are horizontal swim; m1002 dives head-down, m1003 leaps upright
    return frames.slice(0, 2);
  }
  if (templateId === 140) {
    // Heo Rừng Chúa: b00, b01, b02 are walk/charge poses; b03 is hurt
    return frames.slice(0, 3);
  }
  if (templateId === 141) {
    // Bọ Chúa Địa Ngục: b20 & b21 are complete body frames (b22 & b23 are detached claw strips)
    return frames.slice(0, 2);
  }
  // Standard NSO layout: idx 0 & 1 are walk/idle, idx 2 is hurt, idx 3 (if any) is attack lunge
  return frames.slice(0, Math.min(2, frames.length));
}

function getMobHurtFrame(templateId: number, frames: string[]): string | null {
  if (frames.length <= 1) return frames[0] ?? null;
  if (templateId === 14) return frames[0];
  if (templateId === 15) return frames[1] ?? frames[0];
  if (templateId === 16) return frames[0];
  if (templateId === 140) return frames[3] ?? frames[0];
  if (templateId === 141) return frames[0];
  return frames[2] ?? frames[0];
}

// Verified crisp attack lunge / strike poses (skipping split/hurt/vertical frames on 11, 15, 18, 140, 141)
const MOB_HAS_STRIKE_FRAME_3 = new Set([7, 8, 9, 17, 19, 20, 21, 22, 219]);
function getMobAttackFrame(templateId: number, frames: string[]): string | null {
  if (templateId === 16) return frames[0] ?? null; // Piranha wide-open bite
  if (MOB_HAS_STRIKE_FRAME_3.has(templateId) && frames[3]) return frames[3];
  return null;
}

interface MobVisualState {
  x: number;
  y: number;
  lastTime: number;
  lastServerHurtAt: number;
  hurtClientAt: number;
}

let mobVisualMapId = -1;
const mobVisuals = new Map<string, MobVisualState>();

// Rich multi-stop sky palettes matching unity/StaticObj.cs + scenic atmosphere per zone
const SKY_STOPS_BY_BG: Record<number, [string, string, string]> = {
  0: ['#3b93dc', '#7ec7f5', '#dcf2ff'], // Làng Tone / Trường Hirosaki (crisp morning sky)
  1: ['#2e0b12', '#8f291c', '#ef8c42'], // Đầm Lầy Huyết Ảnh (blood-crimson dusk)
  3: ['#0b67a8', '#3ba5dc', '#c3e9fc'], // Thung Lũng Kuro / Vách Ichidai (highland frontier azure)
  4: ['#11a8d6', '#67d8e8', '#d7f7e6'], // Haruna (fresh jade-cyan)
  5: ['#0a1220', '#1c2f47', '#49637e'], // Rừng Sương Mù (cool twilight mist)
  6: ['#110e10', '#1e1918', '#2d2420'], // Hang Đá / Cổ Mộ (warm charcoal-umber cavern)
  7: ['#1b426a', '#538db9', '#d6eefc'], // Vùng Tuyết Sơn / Ookaza (alpine winter sky)
};

function tileHash(tx: number, ty: number, salt = 0): number {
  let n = Math.imul(tx, 374761393) + Math.imul(ty, 668265263) + Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function isWalkableCavePath(map: MapTemplate, tx: number, ty: number): boolean {
  if (ty < 0 || ty >= map.tmh - 1) return false;
  const f = map.types[ty * map.tmw + tx] ?? 0;
  if ((f & TILE_FLAGS.T_TOP) === 0 || (f & TILE_FLAGS.T_BRIDGE) !== 0) return false;
  const af = ty > 0 ? map.types[(ty - 1) * map.tmw + tx] ?? 0 : 0;
  // Exclude bedrock/side border blocks that carry T_TOP underneath solid walls
  if ((f & TILE_FLAGS.T_LEFT) !== 0 && (f & TILE_FLAGS.T_RIGHT) !== 0 && (af & TILE_FLAGS.T_SOLIDGROUND) !== 0) {
    return false;
  }
  // Exclude vertically stacked duplicate floor rows (0px gap), solid wall blocks above, and water above
  if (
    (af &
      (TILE_FLAGS.T_TOP |
        TILE_FLAGS.T_BRIDGE |
        TILE_FLAGS.T_LEFT |
        TILE_FLAGS.T_RIGHT |
        TILE_FLAGS.T_WATERFLOW |
        TILE_FLAGS.T_WATERFALL |
        TILE_FLAGS.T_TOPFALL)) !==
    0
  ) {
    return false;
  }
  return true;
}

function isCaveTunnelBackdrop(map: MapTemplate, tx: number, ty: number): boolean {
  if (ty < 0 || ty >= map.tmh - 1) return false;
  const f = map.types[ty * map.tmw + tx] ?? 0;
  if ((f & TILE_FLAGS.T_SOLIDGROUND) === 0) return false;
  if (
    (f &
      (TILE_FLAGS.T_LEFT |
        TILE_FLAGS.T_RIGHT |
        TILE_FLAGS.T_TOP |
        TILE_FLAGS.T_BRIDGE |
        TILE_FLAGS.T_WATERFLOW |
        TILE_FLAGS.T_WATERFALL |
        TILE_FLAGS.T_TOPFALL)) !==
    0
  ) {
    return false;
  }
  // Scan downward 1..4 rows: if a lower-tier walkable cave path exists before hitting a blocking wall or bottom bedrock, this cell is open tunnel air
  for (let dy = 1; dy <= 4; dy++) {
    const ny = ty + dy;
    if (ny >= map.tmh - 1) break;
    if (isWalkableCavePath(map, tx, ny)) return true;
    const bf = map.types[ny * map.tmw + tx] ?? 0;
    if ((bf & (TILE_FLAGS.T_LEFT | TILE_FLAGS.T_RIGHT)) !== 0 && (bf & TILE_FLAGS.T_TOP) === 0) {
      break;
    }
  }
  return false;
}

// Authentic layered parallax drawing based on unity/GameCanvas.cs paintBGGameScr
function drawParallaxBackground(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  bgID: number,
  camX: number,
  zoom: number,
  time: number,
  zoneTheme?: 'cave' | 'snow' | 'ice_cave',
): void {
  const sky =
    zoneTheme === 'ice_cave'
      ? ['#051221', '#0c2740', '#163f62']
      : SKY_STOPS_BY_BG[bgID] ?? SKY_STOPS_BY_BG[0];
  const grad = ctx.createLinearGradient(0, 0, 0, viewH);
  grad.addColorStop(0, sky[0]);
  grad.addColorStop(0.56, sky[1]);
  grad.addColorStop(1, sky[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, viewW, viewH);

  // Authentic NSO background PNGs are x4 retina; convert to world-zoomed pixel size cleanly
  const bgScale = zoom / 4;

  // Seamless layered Cavern & Ice Cavern parallax clearly recessed behind foreground walls & walkable stone paths
  if (bgID === 6) {
    const isIceCave = zoneTheme === 'ice_cave';
    ctx.save();

    // 1) Far cavern rock ridges & subterranean ceiling vaults (soft, misty, low-contrast so foreground walls pop)
    const farScroll = camX * zoom * 0.06;
    ctx.fillStyle = isIceCave ? '#071c30' : '#1b161b';
    ctx.beginPath();
    ctx.moveTo(-20, 0);
    for (let sx = -20; sx <= viewW + 40; sx += 28) {
      const wx = sx + farScroll;
      const topH = viewH * 0.20 + Math.sin(wx * 0.009) * 18 + Math.cos(wx * 0.023) * 10;
      ctx.lineTo(sx, topH);
    }
    ctx.lineTo(viewW + 40, 0);
    ctx.closePath();
    ctx.fill();

    // Soft subterranean ambient strata bands across far chasm
    ctx.strokeStyle = isIceCave ? 'rgba(125, 211, 252, 0.06)' : 'rgba(214, 192, 168, 0.05)';
    ctx.lineWidth = 2;
    for (let s = 0; s < 4; s++) {
      const syBase = viewH * (0.28 + s * 0.15);
      ctx.beginPath();
      for (let sx = -20; sx <= viewW + 40; sx += 36) {
        const wx = sx + farScroll * 1.1;
        const y = syBase + Math.sin(wx * 0.006 + s * 1.9) * 8;
        if (sx === -20) ctx.moveTo(sx, y);
        else ctx.lineTo(sx, y);
      }
      ctx.stroke();
    }

    // 2) Wide misty mid-depth cavern arches
    const archPeriod = 360;
    const archScroll = camX * zoom * 0.13;
    const firstArch = Math.floor(archScroll / archPeriod) - 1;
    const archCount = Math.ceil(viewW / archPeriod) + 3;
    ctx.fillStyle = isIceCave ? 'rgba(10, 36, 62, 0.36)' : 'rgba(32, 26, 30, 0.36)';
    for (let a = 0; a < archCount; a++) {
      const idx = firstArch + a;
      const ax = idx * archPeriod - archScroll;
      const span = archPeriod * 0.74;
      ctx.beginPath();
      ctx.moveTo(ax - 12, 0);
      ctx.lineTo(ax + span + 12, 0);
      ctx.lineTo(ax + span + 12, viewH * 0.34);
      ctx.quadraticCurveTo(ax + span * 0.5, viewH * 0.06, ax - 12, viewH * 0.34);
      ctx.closePath();
      ctx.fill();
    }

    // 3) Soft distant background pillars (low opacity so never mistaken for solid foreground walls)
    const pillarPeriod = 260;
    const midScroll = camX * zoom * 0.18;
    const firstPillar = Math.floor(midScroll / pillarPeriod) - 1;
    const pillarCount = Math.ceil(viewW / pillarPeriod) + 3;
    for (let p = 0; p < pillarCount; p++) {
      const idx = firstPillar + p;
      const px = idx * pillarPeriod + ((Math.abs(idx * 43) % 48) - 24) - midScroll;
      const pw = 30 + (Math.abs(idx * 19) % 22);

      ctx.fillStyle = isIceCave ? 'rgba(12, 42, 72, 0.34)' : 'rgba(36, 29, 32, 0.34)';
      ctx.beginPath();
      ctx.moveTo(px - pw * 0.72, 0);
      ctx.lineTo(px + pw * 0.72, 0);
      ctx.quadraticCurveTo(px + pw * 0.36, viewH * 0.5, px + pw * 0.78, viewH);
      ctx.lineTo(px - pw * 0.78, viewH);
      ctx.quadraticCurveTo(px - pw * 0.36, viewH * 0.5, px - pw * 0.72, 0);
      ctx.closePath();
      ctx.fill();

      // Distant torch/crystal ambient pool
      if (Math.abs(idx) % 2 === 0) {
        const gy = viewH * (0.42 + (Math.abs(idx * 7) % 3) * 0.10);
        const pulse = 0.86 + 0.14 * Math.sin(time * 0.0024 + idx * 1.7);
        const glowR = 72 * pulse;
        const gg = ctx.createRadialGradient(px, gy, 2, px, gy, glowR);
        if (isIceCave) {
          gg.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
          gg.addColorStop(0.5, 'rgba(14, 165, 233, 0.08)');
          gg.addColorStop(1, 'rgba(6, 24, 44, 0)');
        } else {
          gg.addColorStop(0, 'rgba(245, 158, 11, 0.18)');
          gg.addColorStop(0.5, 'rgba(180, 83, 9, 0.07)');
          gg.addColorStop(1, 'rgba(20, 14, 12, 0)');
        }
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.arc(px, gy, glowR, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4) Soft luminous cavern depth mist so open walkable air clearly separates from dark foreground walls
    const cavOverlay = ctx.createLinearGradient(0, 0, 0, viewH);
    if (isIceCave) {
      cavOverlay.addColorStop(0, 'rgba(6, 22, 42, 0.42)');
      cavOverlay.addColorStop(0.5, 'rgba(22, 68, 108, 0.20)');
      cavOverlay.addColorStop(1, 'rgba(7, 24, 44, 0.48)');
    } else {
      cavOverlay.addColorStop(0, 'rgba(18, 14, 20, 0.42)');
      cavOverlay.addColorStop(0.5, 'rgba(48, 38, 44, 0.20)');
      cavOverlay.addColorStop(1, 'rgba(16, 12, 14, 0.48)');
    }
    ctx.fillStyle = cavOverlay;
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.restore();
    return;
  }

  // Celestial sun / moon disc & soft atmospheric corona for outdoor maps
  const isNightMist = bgID === 5;
  const isSunset = bgID === 1;
  const isSnow = bgID === 7 || zoneTheme === 'snow';
  const celX = viewW * (isSunset ? 0.72 : 0.78) - ((camX * zoom * 0.015) % (viewW * 0.25));
  const celY = viewH * (isSunset ? 0.28 : 0.19);
  const celR = Math.max(16, Math.min(34, viewH * 0.055));

  ctx.save();
  const coronaR = celR * (isSunset ? 5.2 : 4.2);
  const corona = ctx.createRadialGradient(celX, celY, celR * 0.4, celX, celY, coronaR);
  if (isNightMist) {
    corona.addColorStop(0, 'rgba(226, 232, 240, 0.42)');
    corona.addColorStop(0.35, 'rgba(148, 163, 184, 0.16)');
    corona.addColorStop(1, 'rgba(148, 163, 184, 0)');
  } else if (isSunset) {
    corona.addColorStop(0, 'rgba(255, 237, 179, 0.62)');
    corona.addColorStop(0.35, 'rgba(251, 146, 60, 0.28)');
    corona.addColorStop(1, 'rgba(249, 115, 22, 0)');
  } else if (isSnow) {
    corona.addColorStop(0, 'rgba(240, 249, 255, 0.56)');
    corona.addColorStop(0.4, 'rgba(186, 230, 253, 0.2)');
    corona.addColorStop(1, 'rgba(186, 230, 253, 0)');
  } else {
    corona.addColorStop(0, 'rgba(255, 251, 224, 0.56)');
    corona.addColorStop(0.38, 'rgba(254, 240, 138, 0.18)');
    corona.addColorStop(1, 'rgba(254, 240, 138, 0)');
  }
  ctx.fillStyle = corona;
  ctx.beginPath();
  ctx.arc(celX, celY, coronaR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isNightMist ? '#e2e8f0' : isSunset ? '#fef3c7' : isSnow ? '#f0f9ff' : '#fffdf0';
  ctx.beginPath();
  ctx.arc(celX, celY, celR * (isNightMist ? 0.72 : 0.78), 0, Math.PI * 2);
  ctx.fill();

  // Gentle drifting stylized cloud bands in the upper sky
  const cloudCount = 5;
  const cloudTint = isNightMist
    ? 'rgba(186, 204, 224, 0.14)'
    : isSunset
      ? 'rgba(255, 214, 165, 0.28)'
      : isSnow
        ? 'rgba(240, 249, 255, 0.26)'
        : 'rgba(255, 255, 255, 0.34)';
  ctx.fillStyle = cloudTint;
  const wrapW = viewW + 260;
  for (let i = 0; i < cloudCount; i++) {
    const cw = 90 + (i % 3) * 44;
    const ch = 16 + (i % 2) * 8;
    const speed = 0.008 + (i % 3) * 0.004;
    const rawCx = (i * (wrapW / cloudCount) + time * speed - camX * zoom * 0.03) % wrapW;
    const cx = (rawCx + wrapW) % wrapW - 130;
    const cy = viewH * (0.1 + (i % 3) * 0.085);
    ctx.beginPath();
    ctx.ellipse(cx, cy, cw * 0.5, ch * 0.55, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - cw * 0.24, cy + 3, cw * 0.3, ch * 0.42, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + cw * 0.26, cy + 2, cw * 0.32, ch * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Dedicated Alpine Snow Parallax for bgID === 7 / snow theme (replaces muddy opaque bg06/bg16 bars)
  if (isSnow) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 1) Far majestic snow mountain peaks (bg35.png) scaled cleanly with alternating mirror to avoid hard seam cuts
    const mountainImg = getBgLayer(7, 3);
    if (mountainImg) {
      const mScale = Math.max(bgScale * 2.15, (viewH * 0.52) / Math.max(1, mountainImg.naturalHeight));
      const dw = Math.max(120, Math.round(mountainImg.naturalWidth * mScale));
      const dh = Math.max(80, Math.round(mountainImg.naturalHeight * mScale));
      const y = Math.floor(viewH * 0.80 - dh);
      const scroll = Math.floor(camX * zoom * 0.0625);
      const firstTile = Math.floor(scroll / dw) - 1;
      const count = Math.ceil(viewW / dw) + 3;
      for (let t = 0; t < count; t++) {
        const idx = firstTile + t;
        const drawX = Math.floor(idx * dw - scroll);
        ctx.save();
        if (((idx % 2) + 2) % 2 === 1) {
          ctx.translate(drawX + dw, y);
          ctx.scale(-1, 1);
          ctx.drawImage(mountainImg, 0, 0, dw + 1, dh + 1);
        } else {
          ctx.drawImage(mountainImg, drawX, y, dw + 1, dh + 1);
        }
        ctx.restore();
      }
      // Soft icy horizon blend at the base of the mountain range
      const mHaze = ctx.createLinearGradient(0, y + dh * 0.45, 0, viewH * 0.84);
      mHaze.addColorStop(0, 'rgba(214, 238, 252, 0)');
      mHaze.addColorStop(1, 'rgba(214, 238, 252, 0.58)');
      ctx.fillStyle = mHaze;
      ctx.fillRect(0, y + dh * 0.45, viewW, viewH * 0.84 - (y + dh * 0.45));
    }

    // 2) Mid-distance rolling snowy ridges & frosted evergreen pine trees
    const ridgeY = viewH * 0.68;
    const ridgeScroll = camX * zoom * 0.14;
    ctx.fillStyle = '#7ea3c4';
    ctx.beginPath();
    ctx.moveTo(-20, viewH);
    for (let sx = -20; sx <= viewW + 40; sx += 24) {
      const wx = sx + ridgeScroll;
      const hOff = Math.sin(wx * 0.0085) * 18 + Math.cos(wx * 0.021) * 9;
      ctx.lineTo(sx, ridgeY + hOff);
    }
    ctx.lineTo(viewW + 40, viewH);
    ctx.closePath();
    ctx.fill();

    // Snow crust highlight along mid ridge + scattered alpine pines
    ctx.strokeStyle = 'rgba(236, 247, 255, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let sx = -20; sx <= viewW + 40; sx += 24) {
      const wx = sx + ridgeScroll;
      const hOff = Math.sin(wx * 0.0085) * 18 + Math.cos(wx * 0.021) * 9;
      if (sx === -20) ctx.moveTo(sx, ridgeY + hOff + 1);
      else ctx.lineTo(sx, ridgeY + hOff + 1);
    }
    ctx.stroke();

    const pinePeriod = 76;
    const firstPine = Math.floor(ridgeScroll / pinePeriod) - 1;
    const pineCount = Math.ceil(viewW / pinePeriod) + 3;
    for (let p = 0; p < pineCount; p++) {
      const idx = firstPine + p;
      const jitter = ((Math.abs(idx * 37) % 28) - 14);
      const px = idx * pinePeriod + jitter - ridgeScroll;
      const wx = idx * pinePeriod + jitter;
      const basePy = ridgeY + Math.sin(wx * 0.0085) * 18 + Math.cos(wx * 0.021) * 9 + 4;
      const ph = 20 + (Math.abs(idx * 17) % 14);
      const pw = ph * 0.52;
      // Frosted pine body
      ctx.fillStyle = '#4e718f';
      ctx.beginPath();
      ctx.moveTo(px, basePy - ph);
      ctx.lineTo(px + pw * 0.5, basePy);
      ctx.lineTo(px - pw * 0.5, basePy);
      ctx.closePath();
      ctx.fill();
      // Crisp snow cap on upper pine branches
      ctx.fillStyle = '#e5f3ff';
      ctx.beginPath();
      ctx.moveTo(px, basePy - ph);
      ctx.lineTo(px + pw * 0.32, basePy - ph * 0.42);
      ctx.lineTo(px, basePy - ph * 0.52);
      ctx.lineTo(px - pw * 0.32, basePy - ph * 0.42);
      ctx.closePath();
      ctx.fill();
    }

    // 3) Near snow-draped woodland hills (bg26.png, transparent sky) + clean snowy valley floor
    const hillImg = getBgLayer(7, 2);
    const hillAnchor = Math.floor(viewH * 0.90);
    if (hillImg) {
      const hScale = Math.max(bgScale * 1.4, (viewH * 0.24) / Math.max(1, hillImg.naturalHeight));
      const dw = Math.max(96, Math.round(hillImg.naturalWidth * hScale));
      const dh = Math.max(28, Math.round(hillImg.naturalHeight * hScale));
      const scroll = ((Math.floor(camX * zoom * 0.26) % dw) + dw) % dw;
      const y = hillAnchor - dh;
      for (let x = -scroll; x < viewW + dw; x += dw) {
        ctx.drawImage(hillImg, Math.floor(x), y, dw + 1, dh + 1);
      }
    }

    const valleyGrad = ctx.createLinearGradient(0, hillAnchor - 4, 0, viewH);
    valleyGrad.addColorStop(0, '#7895ad');
    valleyGrad.addColorStop(0.28, '#aac7de');
    valleyGrad.addColorStop(1, '#dceefb');
    ctx.fillStyle = valleyGrad;
    ctx.fillRect(0, hillAnchor - 4, viewW, viewH - hillAnchor + 4);

    // 4) Soft foreground frosted pine silhouettes + snowdrifts along lower edge
    const fgY = viewH * 0.91;
    const fgScroll = camX * zoom * 0.42;
    ctx.fillStyle = 'rgba(224, 241, 254, 0.72)';
    ctx.beginPath();
    ctx.moveTo(-20, viewH);
    for (let sx = -20; sx <= viewW + 40; sx += 28) {
      const wx = sx + fgScroll;
      ctx.lineTo(sx, fgY + Math.sin(wx * 0.014) * 7 + Math.cos(wx * 0.032) * 4);
    }
    ctx.lineTo(viewW + 40, viewH);
    ctx.closePath();
    ctx.fill();

    // Subtle crisp icy horizon mist
    const snowMist = ctx.createLinearGradient(0, viewH * 0.45, 0, viewH);
    snowMist.addColorStop(0, 'rgba(224, 242, 254, 0)');
    snowMist.addColorStop(1, 'rgba(240, 249, 255, 0.26)');
    ctx.fillStyle = snowMist;
    ctx.fillRect(0, viewH * 0.45, viewW, viewH * 0.55);

    ctx.restore();
    return;
  }

  // Dedicated Misty Twilight Forest Parallax for bgID === 5 (Rừng Sương Mù - replaces broken bg17/bg07/bg35)
  if (bgID === 5) {
    ctx.save();

    // 1) Far misty mountain crest veiled in twilight fog
    const farScroll = camX * zoom * 0.06;
    ctx.fillStyle = '#243a52';
    ctx.beginPath();
    ctx.moveTo(-20, viewH);
    for (let sx = -20; sx <= viewW + 40; sx += 24) {
      const wx = sx + farScroll;
      const y = viewH * 0.52 + Math.sin(wx * 0.0065) * 26 + Math.cos(wx * 0.017) * 12;
      ctx.lineTo(sx, y);
    }
    ctx.lineTo(viewW + 40, viewH);
    ctx.closePath();
    ctx.fill();

    // 2) Mid-far dense misty cedar & pine ridge
    const midScroll = camX * zoom * 0.14;
    const midBaseY = viewH * 0.66;
    ctx.fillStyle = '#1b2e42';
    ctx.beginPath();
    ctx.moveTo(-20, viewH);
    for (let sx = -20; sx <= viewW + 40; sx += 20) {
      const wx = sx + midScroll;
      ctx.lineTo(sx, midBaseY + Math.sin(wx * 0.01 + 1.2) * 12);
    }
    ctx.lineTo(viewW + 40, viewH);
    ctx.closePath();
    ctx.fill();

    const cedarPeriod = 46;
    const firstCedar = Math.floor(midScroll / cedarPeriod) - 1;
    const cedarCount = Math.ceil(viewW / cedarPeriod) + 3;
    ctx.fillStyle = '#17283a';
    for (let c = 0; c < cedarCount; c++) {
      const idx = firstCedar + c;
      const px = idx * cedarPeriod + ((Math.abs(idx * 29) % 18) - 9) - midScroll;
      const wx = idx * cedarPeriod + ((Math.abs(idx * 29) % 18) - 9);
      const by = midBaseY + Math.sin(wx * 0.01 + 1.2) * 12 + 4;
      const h = 34 + (Math.abs(idx * 23) % 24);
      const w = h * 0.42;
      ctx.beginPath();
      ctx.moveTo(px, by - h);
      ctx.lineTo(px + w * 0.5, by);
      ctx.lineTo(px - w * 0.5, by);
      ctx.closePath();
      ctx.fill();
    }

    // Soft silver-blue valley fog sheet between mid and near forest layers
    const midFog = ctx.createLinearGradient(0, viewH * 0.48, 0, viewH * 0.88);
    midFog.addColorStop(0, 'rgba(128, 158, 188, 0)');
    midFog.addColorStop(0.6, 'rgba(148, 178, 206, 0.28)');
    midFog.addColorStop(1, 'rgba(166, 194, 218, 0.42)');
    ctx.fillStyle = midFog;
    ctx.fillRect(0, viewH * 0.48, viewW, viewH * 0.40);

    // 3) Near ancient gnarled woodland silhouettes & mossy forest floor
    const nearScroll = camX * zoom * 0.28;
    const trunkPeriod = 148;
    const firstTrunk = Math.floor(nearScroll / trunkPeriod) - 1;
    const trunkCount = Math.ceil(viewW / trunkPeriod) + 3;
    for (let t = 0; t < trunkCount; t++) {
      const idx = firstTrunk + t;
      const tx = idx * trunkPeriod + ((Math.abs(idx * 37) % 44) - 22) - nearScroll;
      const tw = 14 + (Math.abs(idx * 13) % 10);
      const canopyY = viewH * (0.24 + (Math.abs(idx * 11) % 3) * 0.06);

      // Ancient tree trunk with gnarled flare
      ctx.fillStyle = 'rgba(15, 25, 36, 0.72)';
      ctx.beginPath();
      ctx.moveTo(tx - tw * 0.4, canopyY);
      ctx.lineTo(tx + tw * 0.4, canopyY);
      ctx.lineTo(tx + tw * 0.75, viewH);
      ctx.lineTo(tx - tw * 0.75, viewH);
      ctx.closePath();
      ctx.fill();

      // Layered misty canopy silhouettes at top
      ctx.fillStyle = 'rgba(18, 32, 46, 0.68)';
      ctx.beginPath();
      ctx.ellipse(tx, canopyY, tw * 3.1, 20, 0, 0, Math.PI * 2);
      ctx.ellipse(tx - tw * 1.8, canopyY + 9, tw * 2.1, 14, 0, 0, Math.PI * 2);
      ctx.ellipse(tx + tw * 1.9, canopyY + 10, tw * 2.2, 15, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const floorGrad = ctx.createLinearGradient(0, viewH * 0.78, 0, viewH);
    floorGrad.addColorStop(0, '#273a4c');
    floorGrad.addColorStop(0.5, '#1b2b3a');
    floorGrad.addColorStop(1, '#121d28');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, viewH * 0.78, viewW, viewH * 0.22);

    // 4) Drifting ground mist ribbons
    for (let m = 0; m < 3; m++) {
      const mSpeed = 0.012 + m * 0.006;
      const mPeriod = viewW + 320;
      const mx = ((m * 240 + time * mSpeed - camX * zoom * (0.22 + m * 0.08)) % mPeriod + mPeriod) % mPeriod - 160;
      const my = viewH * (0.74 + m * 0.075);
      const mg = ctx.createRadialGradient(mx + 140, my, 10, mx + 140, my, 160);
      mg.addColorStop(0, 'rgba(186, 212, 236, 0.22)');
      mg.addColorStop(1, 'rgba(186, 212, 236, 0)');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.ellipse(mx + 140, my, 175, 22 + m * 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    return;
  }

  // Dedicated Frontier Canyon & Highlands Parallax for bgID === 3 (Thung Lũng Kuro / Vách Ichidai)
  if (bgID === 3) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 1) Far majestic violet-blue mountain range
    const farScroll = camX * zoom * 0.0625;
    ctx.fillStyle = '#4e7ca3';
    ctx.beginPath();
    ctx.moveTo(-20, viewH);
    for (let sx = -20; sx <= viewW + 40; sx += 22) {
      const wx = sx + farScroll;
      const y = viewH * 0.50 + Math.sin(wx * 0.006) * 28 + Math.cos(wx * 0.015) * 14;
      ctx.lineTo(sx, y);
    }
    ctx.lineTo(viewW + 40, viewH);
    ctx.closePath();
    ctx.fill();

    // Soft atmospheric sky haze between far peaks and canyon cliffs
    const farHaze = ctx.createLinearGradient(0, viewH * 0.48, 0, viewH * 0.80);
    farHaze.addColorStop(0, 'rgba(195, 233, 252, 0)');
    farHaze.addColorStop(1, 'rgba(195, 233, 252, 0.44)');
    ctx.fillStyle = farHaze;
    ctx.fillRect(0, viewH * 0.48, viewW, viewH * 0.32);

    // 2) Mid-distance terraced rocky frontier canyon walls & mossy ledges
    const midScroll = camX * zoom * 0.14;
    ctx.fillStyle = '#53677a';
    ctx.beginPath();
    ctx.moveTo(-20, viewH);
    for (let sx = -20; sx <= viewW + 40; sx += 24) {
      const wx = sx + midScroll;
      const mesa = Math.sin(wx * 0.008) * 20 + Math.sin(wx * 0.022) * 8;
      ctx.lineTo(sx, viewH * 0.65 + mesa);
    }
    ctx.lineTo(viewW + 40, viewH);
    ctx.closePath();
    ctx.fill();

    // Mossy green highland cap along canyon ridge
    ctx.strokeStyle = '#6c8c58';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let sx = -20; sx <= viewW + 40; sx += 24) {
      const wx = sx + midScroll;
      const mesa = Math.sin(wx * 0.008) * 20 + Math.sin(wx * 0.022) * 8;
      if (sx === -20) ctx.moveTo(sx, viewH * 0.65 + mesa + 1);
      else ctx.lineTo(sx, viewH * 0.65 + mesa + 1);
    }
    ctx.stroke();

    // 3) Near grassy valley hills (only the clean bush silhouette top strip of bg22, no zoomed gravel floor!)
    const nearScroll = camX * zoom * 0.28;
    const hillY = viewH * 0.80;
    ctx.fillStyle = '#4e6b46';
    ctx.beginPath();
    ctx.moveTo(-20, viewH);
    for (let sx = -20; sx <= viewW + 40; sx += 18) {
      const wx = sx + nearScroll;
      const wave = Math.sin(wx * 0.013) * 10 + Math.cos(wx * 0.029) * 5;
      ctx.lineTo(sx, hillY + wave);
    }
    ctx.lineTo(viewW + 40, viewH);
    ctx.closePath();
    ctx.fill();

    const valleyGrad = ctx.createLinearGradient(0, hillY, 0, viewH);
    valleyGrad.addColorStop(0, '#5a7850');
    valleyGrad.addColorStop(0.35, '#435840');
    valleyGrad.addColorStop(1, '#2d3a2e');
    ctx.fillStyle = valleyGrad;
    ctx.fillRect(0, hillY + 12, viewW, viewH - hillY - 12);

    ctx.restore();
    return;
  }

  // Dedicated Blood-Dusk Crimson Marsh Parallax for bgID === 1 (Đầm Lầy Huyết Ảnh - replaces broken bg31/bg11/bg01)
  if (bgID === 1) {
    ctx.save();

    // 1) Distant craggy volcanic silhouette backlit by crimson-amber sunset
    const farScroll = camX * zoom * 0.06;
    ctx.fillStyle = '#42171b';
    ctx.beginPath();
    ctx.moveTo(-20, viewH);
    for (let sx = -20; sx <= viewW + 40; sx += 24) {
      const wx = sx + farScroll;
      const y = viewH * 0.57 + Math.sin(wx * 0.0075) * 20 + Math.cos(wx * 0.019) * 10;
      ctx.lineTo(sx, y);
    }
    ctx.lineTo(viewW + 40, viewH);
    ctx.closePath();
    ctx.fill();

    // Warm sunset horizon glow over the marsh
    const duskGlow = ctx.createLinearGradient(0, viewH * 0.48, 0, viewH * 0.85);
    duskGlow.addColorStop(0, 'rgba(249, 115, 22, 0)');
    duskGlow.addColorStop(1, 'rgba(234, 88, 12, 0.24)');
    ctx.fillStyle = duskGlow;
    ctx.fillRect(0, viewH * 0.48, viewW, viewH * 0.37);

    // 2) Mid-distance dead marsh cypresses & gnarled swamp trees
    const midScroll = camX * zoom * 0.16;
    const marshFloorY = viewH * 0.78;
    ctx.fillStyle = '#2d1216';
    ctx.fillRect(0, marshFloorY, viewW, viewH - marshFloorY);

    const treePeriod = 112;
    const firstTree = Math.floor(midScroll / treePeriod) - 1;
    const treeCount = Math.ceil(viewW / treePeriod) + 3;
    for (let t = 0; t < treeCount; t++) {
      const idx = firstTree + t;
      const tx = idx * treePeriod + ((Math.abs(idx * 31) % 34) - 17) - midScroll;
      const th = 54 + (Math.abs(idx * 17) % 34);
      const tw = 7 + (Math.abs(idx * 11) % 6);

      ctx.fillStyle = '#281014';
      ctx.beginPath();
      ctx.moveTo(tx - tw, marshFloorY + 4);
      ctx.lineTo(tx - tw * 0.35, marshFloorY - th);
      ctx.lineTo(tx + tw * 0.35, marshFloorY - th);
      ctx.lineTo(tx + tw, marshFloorY + 4);
      ctx.closePath();
      ctx.fill();

      // Twisted crooked swamp branches
      ctx.strokeStyle = '#281014';
      ctx.lineWidth = Math.max(2, tw * 0.32);
      ctx.beginPath();
      ctx.moveTo(tx, marshFloorY - th * 0.68);
      ctx.lineTo(tx - 16, marshFloorY - th * 0.92);
      ctx.moveTo(tx, marshFloorY - th * 0.55);
      ctx.lineTo(tx + 18, marshFloorY - th * 0.80);
      ctx.stroke();

      // Soft marsh canopy clump
      ctx.fillStyle = 'rgba(42, 17, 21, 0.88)';
      ctx.beginPath();
      ctx.ellipse(tx, marshFloorY - th, 24 + (idx % 3) * 5, 11, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3) Still crimson-amber swamp water reflection at bottom edge + reed clusters
    const waterGrad = ctx.createLinearGradient(0, marshFloorY, 0, viewH);
    waterGrad.addColorStop(0, '#361418');
    waterGrad.addColorStop(0.55, '#541d1c');
    waterGrad.addColorStop(1, '#260d11');
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, marshFloorY + 6, viewW, viewH - marshFloorY - 6);

    const reedScroll = camX * zoom * 0.34;
    const reedPeriod = 64;
    const firstReed = Math.floor(reedScroll / reedPeriod) - 1;
    const reedCount = Math.ceil(viewW / reedPeriod) + 3;
    ctx.strokeStyle = '#1d0a0d';
    ctx.lineWidth = 1.6;
    for (let r = 0; r < reedCount; r++) {
      const idx = firstReed + r;
      const rx = idx * reedPeriod - reedScroll;
      const ry = viewH * 0.92;
      for (let b = -2; b <= 2; b++) {
        ctx.beginPath();
        ctx.moveTo(rx + b * 3, viewH);
        ctx.quadraticCurveTo(rx + b * 4, ry, rx + b * 6 + Math.sin(time * 0.002 + idx + b) * 2, ry - 12 - Math.abs(b) * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
    return;
  }

  // Draw order far -> near with exact bit-shift parallax speeds from GameCanvas.cs (>>4, >>3, >>2, >>1)
  // High-quality bilinear smoothing removes shimmering/jaggies on heavily downsampled x4 background art!
  const specs = [
    { layer: 3, speed: 0.0625, anchorY: 0.78 },
    { layer: 2, speed: 0.125, anchorY: 0.85 },
    { layer: 1, speed: 0.25, anchorY: 0.92 },
    { layer: 0, speed: 0.5, anchorY: 1.0 },
  ];

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const img = getBgLayer(bgID, spec.layer);
    if (!img) continue;
    const dw = Math.max(24, Math.round(img.naturalWidth * bgScale));
    const dh = Math.max(24, Math.ceil(img.naturalHeight * bgScale));
    const scroll = ((Math.floor(camX * zoom * spec.speed) % dw) + dw) % dw;
    const y = Math.floor(viewH * spec.anchorY - dh);
    for (let x = -scroll; x < viewW + dw; x += dw) {
      ctx.drawImage(img, Math.floor(x), y, dw + 1, dh + 1);
    }

    // Soft atmospheric horizon mist between far and mid layers to enhance depth perception
    if (i === 1) {
      const hazeY = Math.max(0, Math.floor(viewH * 0.42));
      const haze = ctx.createLinearGradient(0, hazeY, 0, viewH);
      if (isNightMist) {
        haze.addColorStop(0, 'rgba(100, 125, 152, 0)');
        haze.addColorStop(1, 'rgba(148, 175, 200, 0.20)');
      } else if (isSunset) {
        haze.addColorStop(0, 'rgba(253, 186, 116, 0)');
        haze.addColorStop(1, 'rgba(254, 215, 170, 0.18)');
      } else {
        haze.addColorStop(0, 'rgba(219, 243, 255, 0)');
        haze.addColorStop(1, 'rgba(224, 247, 255, 0.18)');
      }
      ctx.fillStyle = haze;
      ctx.fillRect(0, hazeY, viewW, viewH - hazeY);
    }
  }
  ctx.restore();
}

export function renderGameWorld(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  state: RenderContextState,
): void {
  const { map, catalog, camX, camY, time, zoom } = state;
  const nowEpoch = Date.now();

  // Read device pixel ratio from the current canvas transform so tile edges snap to physical hardware pixels.
  // Eliminates vertical/horizontal sub-pixel seam stripes on iPhone Retina & fractional zoom levels.
  const baseTransform = ctx.getTransform();
  const dpr = Math.max(1, baseTransform.a || 1);
  const devScale = zoom * dpr;
  const devCamX = Math.round(camX * devScale);
  const devCamY = Math.round(camY * devScale);
  const snapCamX = devCamX / devScale;
  const snapCamY = devCamY / devScale;

  // 1. Sky + authentic parallax backgrounds (or cave rock backdrop)
  drawParallaxBackground(ctx, viewW, viewH, map.bgID, snapCamX, zoom, time, map.zoneTheme);

  const visW = viewW / zoom;
  const visH = viewH / zoom;
  const ts = map.tileSize; // 24

  // 2. Authentic tilemap drawn in exact integer physical device pixels from compact 2D padded atlases
  const startTx = Math.max(0, Math.floor(snapCamX / ts) - 1);
  const endTx = Math.min(map.tmw - 1, Math.ceil((snapCamX + visW) / ts) + 1);
  const startTy = Math.max(0, Math.floor(snapCamY / ts) - 1);
  const endTy = Math.min(map.tmh - 1, Math.ceil((snapCamY + visH) / ts) + 1);
  const waterImg = getImage('/assets/tiles/water.png');
  const wtfImg = getImage('/assets/tiles/wtf.png');
  const twtfImg = getImage('/assets/tiles/twtf.png');
  // Smooth continuous cross-fade between adjacent frames of twtf.png / wtf.png (eliminates hard jumps & seams!)
  const fallPhase = (time / 150) % 4;
  const fallFrameA = Math.floor(fallPhase);
  const fallFrameB = (fallFrameA + 1) % 4;
  const fallBlend = fallPhase - fallFrameA;
  const fallSyA = fallFrameA * 96;
  const fallSyB = fallFrameB * 96;
  const flowSx = 4;
  const flowSy = 11;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // Tile slices are 96x96 with a 2px extruded border per side, so high-quality downsampling is razor-sharp with zero bleed!
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  for (let ty = startTy; ty <= endTy; ty++) {
    const dy0 = Math.floor(ty * ts * devScale - devCamY);
    const dy1 = Math.floor((ty + 1) * ts * devScale - devCamY);
    const dh = dy1 - dy0;
    if (dh <= 0) continue;

    for (let tx = startTx; tx <= endTx; tx++) {
      const idx = ty * map.tmw + tx;
      const tileCode = map.tiles[idx];
      if (!tileCode || tileCode <= 0) continue;
      const tFlag = map.types[idx] ?? 0;

      const dx0 = Math.floor(tx * ts * devScale - devCamX);
      const dx1 = Math.floor((tx + 1) * ts * devScale - devCamX);
      const dw = dx1 - dx0;
      if (dw <= 0) continue;

      const isWaterfall = (tFlag & TILE_FLAGS.T_WATERFALL) !== 0;
      const isTopFall = (tFlag & TILE_FLAGS.T_TOPFALL) !== 0;
      const isWaterFlow = (tFlag & TILE_FLAGS.T_WATERFLOW) !== 0;

      if (isWaterfall) {
        // Seamless vertical deep-water gradient backdrop (zero tile seams between rows!)
        const bgGrad = ctx.createLinearGradient(dx0, 0, dx1, 0);
        bgGrad.addColorStop(0, '#0f5ea8');
        bgGrad.addColorStop(0.22, '#1c8ce0');
        bgGrad.addColorStop(0.5, '#3ec4f7');
        bgGrad.addColorStop(0.78, '#1c8ce0');
        bgGrad.addColorStop(1, '#0f5ea8');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(dx0, dy0, dw, dh);

        // Soft cross-faded authentic NSO waterfall texture
        if (wtfImg) {
          ctx.globalAlpha = 0.42 * (1 - fallBlend);
          ctx.drawImage(wtfImg, 0, fallSyA, 96, 96, dx0, dy0, dw, dh);
          ctx.globalAlpha = 0.42 * fallBlend;
          ctx.drawImage(wtfImg, 0, fallSyB, 96, 96, dx0, dy0, dw, dh);
          ctx.globalAlpha = 1;
        }

        // Continuous world-space silky water ribbons pouring smoothly down across ALL tiles
        ctx.save();
        ctx.beginPath();
        ctx.rect(dx0, dy0, dw, dh);
        ctx.clip();
        const worldTopY = ty * ts;
        const streamCount = 4;
        for (let s = 0; s < streamCount; s++) {
          const speed = 78 + (s % 2) * 34; // px/sec in world space
          const period = 44 + s * 10;
          const phase = ((worldTopY - (time * speed) / 1000 + s * 19 + tx * 11) % period + period) % period;
          const sxPos = dx0 + Math.floor(((s + 0.35 + ((tx * 7) % 3) * 0.08) / streamCount) * dw);
          const sw = Math.max(2, Math.floor(dw * (s % 2 === 0 ? 0.14 : 0.08)));
          const sh = Math.floor(dh * (0.75 + (s % 2) * 0.45));
          const syBase = dy0 - Math.round((phase / ts) * dh);
          ctx.fillStyle = s % 2 === 0 ? 'rgba(220, 248, 255, 0.38)' : 'rgba(255, 255, 255, 0.48)';
          ctx.fillRect(sxPos, syBase, sw, sh);
          ctx.fillRect(sxPos, syBase + Math.round((period / ts) * dh), sw, sh);
        }

        // Soft animated mist/splash foam at the very bottom row of a waterfall column
        const belowFlag = ty + 1 < map.tmh ? map.types[(ty + 1) * map.tmw + tx] ?? 0 : 0;
        if ((belowFlag & TILE_FLAGS.T_WATERFALL) === 0) {
          const mistPulse = 0.36 + 0.18 * Math.sin(time * 0.008 + tx * 1.7);
          const mistGrad = ctx.createLinearGradient(0, dy0 + dh * 0.45, 0, dy1);
          mistGrad.addColorStop(0, 'rgba(224, 248, 255, 0)');
          mistGrad.addColorStop(1, `rgba(235, 252, 255, ${mistPulse.toFixed(2)})`);
          ctx.fillStyle = mistGrad;
          ctx.fillRect(dx0, dy0 + Math.floor(dh * 0.45), dw, Math.ceil(dh * 0.55));
        }
        ctx.restore();
        continue;
      }

      const isCaveMap = map.zoneTheme === 'cave' || map.zoneTheme === 'ice_cave';
      const isIceCave = map.zoneTheme === 'ice_cave';

      if (isTopFall && twtfImg) {
        // Animated crest / lip of waterfall with smooth cross-fade
        if (isCaveMap) {
          ctx.fillStyle = isIceCave ? '#2f5e84' : '#585049';
          ctx.fillRect(dx0, dy0, dw, dh);
          ctx.fillStyle = isIceCave ? '#bae6fd' : '#a89f94';
          ctx.fillRect(dx0, dy0, dw, Math.max(2, Math.round(dh * 0.2)));
        } else {
          const slice = getTileSpriteSlice(map.tileID, tileCode, map.zoneTheme);
          if (slice) {
            ctx.drawImage(slice.img, slice.sx, slice.sy, 96, 96, dx0, dy0, dw, dh);
          }
        }
        ctx.globalAlpha = 1 - fallBlend;
        ctx.drawImage(twtfImg, 0, fallSyA, 96, 96, dx0, dy0, dw, dh);
        ctx.globalAlpha = fallBlend;
        ctx.drawImage(twtfImg, 0, fallSyB, 96, 96, dx0, dy0, dw, dh);
        ctx.globalAlpha = 1;
        const glintAlpha = 0.25 + 0.18 * Math.sin(time * 0.009 + tx * 1.3);
        ctx.fillStyle = `rgba(230, 250, 255, ${glintAlpha.toFixed(2)})`;
        ctx.fillRect(dx0, dy0 + Math.floor(dh * 0.14), dw, Math.max(2, Math.floor(dh * 0.14)));
        continue;
      }

      // Dedicated procedural stone cavern pathways, floating rock ledges, solid walls, recessed tunnels & stone bridges for Cave / Ice Cave maps
      if (isCaveMap) {
        const isBridge = (tFlag & TILE_FLAGS.T_BRIDGE) !== 0;
        const isWallCollision = (tFlag & (TILE_FLAGS.T_LEFT | TILE_FLAGS.T_RIGHT)) !== 0;
        const isSolidGround = (tFlag & TILE_FLAGS.T_SOLIDGROUND) !== 0 || isWallCollision;
        const isTopSurfaceFlag = (tFlag & TILE_FLAGS.T_TOP) !== 0;
        const isTerrain = isSolidGround || isTopSurfaceFlag || isBridge;

        // Completely skip outdoor cloned deco tiles (bamboo, trees, bushes, flowers, background props)
        if (!isTerrain && !isWaterFlow) {
          continue;
        }

        const isTerrainMask = (f: number) =>
          (f & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND | TILE_FLAGS.T_BRIDGE | TILE_FLAGS.T_LEFT | TILE_FLAGS.T_RIGHT)) !== 0;
        const isSolidMask = (f: number) =>
          (f & (TILE_FLAGS.T_SOLIDGROUND | TILE_FLAGS.T_LEFT | TILE_FLAGS.T_RIGHT)) !== 0;
        const isWaterMask = (f: number) =>
          (f & (TILE_FLAGS.T_WATERFLOW | TILE_FLAGS.T_WATERFALL | TILE_FLAGS.T_TOPFALL)) !== 0;

        const aboveFlag = ty > 0 ? map.types[(ty - 1) * map.tmw + tx] ?? 0 : 0;
        const belowFlag = ty + 1 < map.tmh ? map.types[(ty + 1) * map.tmw + tx] ?? 0 : 0;
        const leftFlag = tx > 0 ? map.types[ty * map.tmw + (tx - 1)] ?? 0 : 0;
        const rightFlag = tx + 1 < map.tmw ? map.types[ty * map.tmw + (tx + 1)] ?? 0 : 0;

        const walkTop = isWalkableCavePath(map, tx, ty);
        const isTunnelBg = !isWaterFlow && !walkTop && isCaveTunnelBackdrop(map, tx, ty);
        const leftIsTunnel = tx > 0 && isCaveTunnelBackdrop(map, tx - 1, ty);
        const rightIsTunnel = tx + 1 < map.tmw && isCaveTunnelBackdrop(map, tx + 1, ty);
        const belowIsTunnel = ty + 1 < map.tmh && isCaveTunnelBackdrop(map, tx, ty + 1);
        const aboveIsTunnel = ty > 0 && isCaveTunnelBackdrop(map, tx, ty - 1);

        const aboveAir = isTerrain && (!isTerrainMask(aboveFlag) || aboveIsTunnel) && !isWaterMask(aboveFlag);
        const belowAir = isTerrain && (!isSolidMask(belowFlag) || belowIsTunnel) && !isWaterMask(belowFlag);
        const leftAir = isTerrain && (!isTerrainMask(leftFlag) || leftIsTunnel);
        const rightAir = isTerrain && (!isTerrainMask(rightFlag) || rightIsTunnel);
        const h1 = tileHash(tx, ty, 1);
        const h2 = tileHash(tx, ty, 2);

        const drawRecessedTunnelCell = () => {
          // Deep recessed cavern grotto behind walkable lower-tier corridors (no brick masonry, no foreground edge!)
          ctx.fillStyle = isIceCave ? '#071b2e' : '#130f12';
          ctx.fillRect(dx0, dy0, dw, dh);
          // Subtle horizontal natural cavern strata band (far softer & darker than foreground walls)
          if (ty % 2 === 0) {
            ctx.fillStyle = isIceCave ? 'rgba(12, 42, 70, 0.28)' : 'rgba(28, 22, 24, 0.34)';
            ctx.fillRect(dx0, dy0 + Math.round(dh * 0.25), dw, Math.round(dh * 0.45));
          }
          // Soft ambient ceiling shadow directly below an upper ledge/roof
          if ((aboveFlag & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND)) !== 0 && !aboveIsTunnel) {
            const ceilGrad = ctx.createLinearGradient(0, dy0, 0, dy0 + dh * 0.65);
            ceilGrad.addColorStop(0, isIceCave ? 'rgba(3, 10, 20, 0.72)' : 'rgba(6, 4, 5, 0.74)');
            ceilGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = ceilGrad;
            ctx.fillRect(dx0, dy0, dw, Math.round(dh * 0.65));
          }
          // Subtle lateral depth vignette where tunnel corridor meets solid side cliff walls
          if (isSolidMask(leftFlag) && !leftIsTunnel) {
            ctx.fillStyle = isIceCave ? 'rgba(3, 10, 20, 0.48)' : 'rgba(6, 4, 5, 0.52)';
            ctx.fillRect(dx0, dy0, Math.max(3, Math.round(dw * 0.26)), dh);
          }
          if (isSolidMask(rightFlag) && !rightIsTunnel) {
            ctx.fillStyle = isIceCave ? 'rgba(3, 10, 20, 0.48)' : 'rgba(6, 4, 5, 0.52)';
            ctx.fillRect(dx1 - Math.max(3, Math.round(dw * 0.26)), dy0, Math.max(3, Math.round(dw * 0.26)), dh);
          }
          // Faint subterranean depth speckles for natural grotto texture
          if (h1 > 0.62) {
            ctx.fillStyle = isIceCave ? 'rgba(56, 189, 248, 0.06)' : 'rgba(196, 174, 152, 0.05)';
            ctx.beginPath();
            ctx.ellipse(dx0 + dw * (0.25 + h2 * 0.5), dy0 + dh * (0.3 + h1 * 0.4), dw * 0.16, dh * 0.06, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        };

        if (isTunnelBg) {
          drawRecessedTunnelCell();
          continue;
        }

        if (isBridge) {
          const leftIsBridge = (leftFlag & TILE_FLAGS.T_BRIDGE) !== 0;
          const rightIsBridge = (rightFlag & TILE_FLAGS.T_BRIDGE) !== 0;
          const slabH = Math.max(6, Math.round(dh * 0.36));
          const sag = Math.round(dh * 0.04 * (Math.sin(tx * 0.8) * 0.5 + 0.5));
          const topY = dy0 + sag;

          // Subtle cavern stone arch shadow underneath bridge deck
          ctx.fillStyle = isIceCave ? 'rgba(4, 18, 34, 0.62)' : 'rgba(12, 9, 9, 0.68)';
          ctx.fillRect(dx0, topY + slabH - 1, dw, Math.max(3, Math.round(dh * 0.20)));

          // Hewn stone bridge deck beam
          ctx.fillStyle = isIceCave ? '#336185' : '#574e47';
          ctx.fillRect(dx0, topY, dw, slabH);

          // Individual beveled stone planks across the bridge
          const plankGap = Math.max(1, Math.round(dw * 0.05));
          const plankW = Math.max(3, Math.floor((dw - plankGap * 2) / 2));
          for (let pk = 0; pk < 2; pk++) {
            const px = dx0 + pk * (plankW + plankGap);
            ctx.fillStyle = isIceCave
              ? pk === 0 ? '#79b8df' : '#6eaad1'
              : pk === 0 ? '#baa994' : '#ab9b87';
            ctx.beginPath();
            ctx.roundRect(px, topY, plankW, Math.max(3, Math.round(slabH * 0.74)), 1.5);
            ctx.fill();
            ctx.fillStyle = isIceCave ? 'rgba(235, 249, 255, 0.85)' : 'rgba(246, 236, 220, 0.85)';
            ctx.fillRect(px + 1, topY, Math.max(1, plankW - 2), Math.max(1, Math.round(dh * 0.07)));
          }

          // Hanging iron/rope railing along bridge
          const railPostH = Math.max(6, Math.round(dh * 0.34));
          ctx.strokeStyle = isIceCave ? 'rgba(186, 230, 253, 0.58)' : 'rgba(176, 158, 136, 0.72)';
          ctx.lineWidth = Math.max(1, Math.round(dh * 0.05));
          ctx.beginPath();
          ctx.moveTo(dx0, topY - railPostH * 0.72);
          ctx.quadraticCurveTo(dx0 + dw * 0.5, topY - railPostH * 0.52, dx1, topY - railPostH * 0.72);
          ctx.stroke();

          // Stone pillar posts at bridge ends and periodic spans
          if (!leftIsBridge || tx % 3 === 0) {
            const postX = !leftIsBridge ? dx0 : dx0 + Math.round(dw * 0.44);
            const postW = Math.max(2, Math.round(dw * 0.14));
            ctx.fillStyle = isIceCave ? '#4e84ad' : '#6f655c';
            ctx.fillRect(postX, topY - railPostH, postW, railPostH + slabH);
            ctx.fillStyle = isIceCave ? '#bae6fd' : '#d6c8b6';
            ctx.fillRect(postX, topY - railPostH, postW, Math.max(2, Math.round(dh * 0.08)));
          }
          if (!rightIsBridge) {
            const postW = Math.max(2, Math.round(dw * 0.14));
            ctx.fillStyle = isIceCave ? '#4e84ad' : '#6f655c';
            ctx.fillRect(dx1 - postW, topY - railPostH, postW, railPostH + slabH);
            ctx.fillStyle = isIceCave ? '#bae6fd' : '#d6c8b6';
            ctx.fillRect(dx1 - postW, topY - railPostH, postW, Math.max(2, Math.round(dh * 0.08)));
          }
          continue;
        }

        if ((isTopSurfaceFlag && !isSolidGround) || (isSolidGround && walkTop && belowIsTunnel)) {
          // Overhanging rock shelf or one-way cavern ledge above open tunnel air / sky:
          // Render recessed tunnel backdrop underneath when spanning a lower cavern corridor!
          if (belowIsTunnel) {
            drawRecessedTunnelCell();
          }

          const slabH = Math.max(6, Math.round(dh * (belowIsTunnel ? 0.40 : 0.38)));
          const leftRound = leftAir ? Math.round(Math.min(dw, dh) * 0.32) : 0;
          const rightRound = rightAir ? Math.round(Math.min(dw, dh) * 0.32) : 0;

          // Tapered dark rock arch underside beneath the shelf slab
          const underDepth = Math.round(dh * (0.26 + h1 * 0.16));
          ctx.fillStyle = isIceCave ? '#133252' : '#2d2421';
          ctx.beginPath();
          ctx.moveTo(dx0 + (leftAir ? Math.round(dw * 0.08) : 0), dy0 + slabH - 1);
          ctx.lineTo(dx1 - (rightAir ? Math.round(dw * 0.08) : 0), dy0 + slabH - 1);
          ctx.lineTo(dx0 + dw * (0.68 + h2 * 0.12), dy0 + slabH + underDepth * 0.85);
          ctx.lineTo(dx0 + dw * (0.36 + h1 * 0.18), dy0 + slabH + underDepth);
          ctx.lineTo(dx0 + (leftAir ? Math.round(dw * 0.14) : 0), dy0 + slabH + underDepth * 0.55);
          ctx.closePath();
          ctx.fill();

          // Dark shadow rim separating bright walkable platform from dark rock underside
          ctx.fillStyle = isIceCave ? 'rgba(4, 15, 28, 0.78)' : 'rgba(12, 9, 9, 0.78)';
          ctx.fillRect(dx0 + (leftAir ? Math.round(dw * 0.08) : 0), dy0 + slabH, dw - (leftAir ? Math.round(dw * 0.08) : 0) - (rightAir ? Math.round(dw * 0.08) : 0), Math.max(2, Math.round(dh * 0.10)));

          // Main bright carved limestone / crystal ledge body
          ctx.fillStyle = isIceCave ? '#66add8' : '#a89885';
          ctx.beginPath();
          ctx.roundRect(dx0, dy0, dw, slabH, [leftRound, rightRound, Math.round(dw * 0.08), Math.round(dw * 0.08)]);
          ctx.fill();

          // Luminous walkable stone path strip along top
          ctx.fillStyle = isIceCave ? '#e4f7ff' : '#ede2d2';
          ctx.beginPath();
          ctx.roundRect(
            dx0 + (leftAir ? Math.round(dw * 0.04) : 0),
            dy0,
            dw - (leftAir ? Math.round(dw * 0.04) : 0) - (rightAir ? Math.round(dw * 0.04) : 0),
            Math.max(2, Math.round(slabH * 0.52)),
            [leftRound, rightRound, 0, 0],
          );
          ctx.fill();

          // Subtle interlocking flagstone seam
          if (tx % 2 === 0 && !leftAir) {
            ctx.fillStyle = isIceCave ? 'rgba(16, 48, 78, 0.50)' : 'rgba(34, 27, 24, 0.52)';
            ctx.fillRect(dx0, dy0 + 1, Math.max(1, Math.round(dw * 0.06)), slabH - 2);
          }

          // Tapered hanging icicle or rock stalactite chip beneath floating/tunnel ledges
          if (belowAir && h1 > 0.36) {
            const ix = dx0 + Math.round(dw * (0.28 + h2 * 0.44));
            const iw = Math.max(2, Math.round(dw * 0.14));
            const ih = Math.max(4, Math.round(dh * (isIceCave ? 0.32 : 0.20)));
            ctx.fillStyle = isIceCave ? 'rgba(125, 211, 252, 0.85)' : '#3d332f';
            ctx.beginPath();
            ctx.moveTo(ix - iw * 0.5, dy0 + slabH + Math.round(underDepth * 0.55));
            ctx.lineTo(ix + iw * 0.5, dy0 + slabH + Math.round(underDepth * 0.55));
            ctx.lineTo(ix, dy0 + slabH + Math.round(underDepth * 0.55) + ih);
            ctx.closePath();
            ctx.fill();
          }
          continue;
        }

        if (isSolidGround) {
          const leftSolid = isSolidMask(leftFlag) && !leftIsTunnel;
          const rightSolid = isSolidMask(rightFlag) && !rightIsTunnel;
          const isVerticalBarrier = isWallCollision || (!walkTop && (!leftSolid || !rightSolid));
          const tlR = (aboveAir || walkTop) && !leftSolid ? Math.round(Math.min(dw, dh) * 0.30) : 0;
          const trR = (aboveAir || walkTop) && !rightSolid ? Math.round(Math.min(dw, dh) * 0.30) : 0;
          const brR = belowAir && !rightSolid ? Math.round(Math.min(dw, dh) * 0.26) : 0;
          const blR = belowAir && !leftSolid ? Math.round(Math.min(dw, dh) * 0.26) : 0;
          const hasClip = tlR > 0 || trR > 0 || brR > 0 || blR > 0;

          if (hasClip) {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(dx0, dy0, dw, dh, [tlR, trR, brR, blR]);
            ctx.clip();
          }

          // Heavy foreground rock wall fill — distinctly darker & crisper than open cavern tunnels and bright walkways
          const rockPalette = isIceCave
            ? isVerticalBarrier
              ? ['#0e253b', '#122e4a', '#0b1e31', '#153453']
              : ['#13304c', '#183a5b', '#102840', '#1c4266']
            : isVerticalBarrier
              ? ['#201918', '#261e1c', '#1a1413', '#2b221f']
              : ['#2a221f', '#322925', '#241c1a', '#382e29'];
          ctx.fillStyle = rockPalette[Math.floor(h1 * rockPalette.length) % rockPalette.length];
          ctx.fillRect(dx0, dy0, dw, dh);

          // Procedural interlocking heavy cavern masonry blocks so solid rock reads as impassable mass
          const rowSplit = Math.round(dh * (0.48 + (h2 - 0.5) * 0.08));
          const row1Offset = (ty % 2 === 0 ? 0.52 : 0.36) * dw + (h1 - 0.5) * dw * 0.14;
          const row2Offset = (ty % 2 === 0 ? 0.28 : 0.64) * dw + (h2 - 0.5) * dw * 0.14;
          const mortarColor = isIceCave ? 'rgba(3, 12, 24, 0.84)' : 'rgba(10, 7, 7, 0.86)';
          const highlightColor = isIceCave ? 'rgba(125, 211, 252, 0.20)' : 'rgba(204, 184, 162, 0.14)';
          const facetColor = isIceCave ? 'rgba(42, 114, 172, 0.26)' : 'rgba(98, 82, 70, 0.26)';

          // Upper rock block facet
          ctx.fillStyle = facetColor;
          ctx.beginPath();
          ctx.roundRect(dx0 + 2, dy0 + 2, Math.max(2, Math.round(row1Offset) - 3), Math.max(2, rowSplit - 3), 2);
          ctx.fill();
          ctx.fillStyle = highlightColor;
          ctx.fillRect(dx0 + 2, dy0 + 2, Math.max(2, Math.round(row1Offset) - 4), Math.max(1, Math.round(dh * 0.07)));

          // Lower right rock block facet
          if (h2 > 0.28) {
            ctx.fillStyle = facetColor;
            ctx.beginPath();
            ctx.roundRect(
              dx0 + Math.round(row2Offset) + 1,
              dy0 + rowSplit + 2,
              Math.max(2, dw - Math.round(row2Offset) - 3),
              Math.max(2, dh - rowSplit - 4),
              2,
            );
            ctx.fill();
          }

          // Deep recessed stone mortar seams
          ctx.fillStyle = mortarColor;
          ctx.fillRect(dx0, dy0 + rowSplit, dw, Math.max(1, Math.round(dh * 0.08)));
          ctx.fillRect(dx0 + Math.round(row1Offset), dy0, Math.max(1, Math.round(dw * 0.08)), rowSplit);
          ctx.fillRect(dx0 + Math.round(row2Offset), dy0 + rowSplit, Math.max(1, Math.round(dw * 0.08)), dh - rowSplit);

          // Diagonal chiseled rock-wall striations on blocking cliff walls (unmistakably NOT open air)
          if (isVerticalBarrier && !walkTop) {
            ctx.strokeStyle = isIceCave ? 'rgba(147, 214, 248, 0.14)' : 'rgba(182, 160, 140, 0.11)';
            ctx.lineWidth = Math.max(1, Math.round(dw * 0.06));
            ctx.beginPath();
            ctx.moveTo(dx0 + dw * 0.18, dy0 + dh * 0.22);
            ctx.lineTo(dx0 + dw * 0.48, dy0 + dh * 0.56);
            ctx.moveTo(dx0 + dw * 0.54, dy0 + dh * 0.42);
            ctx.lineTo(dx0 + dw * 0.84, dy0 + dh * 0.78);
            ctx.stroke();
          }

          // Occasional subtle mineral vein / moss / quartz crystal glint inside stone
          if (h1 > 0.74) {
            ctx.fillStyle = isIceCave ? 'rgba(125, 211, 252, 0.28)' : 'rgba(122, 138, 96, 0.26)';
            ctx.beginPath();
            ctx.ellipse(dx0 + dw * (0.25 + h2 * 0.5), dy0 + dh * (0.3 + h1 * 0.4), dw * 0.14, dh * 0.07, h2 * 0.8, 0, Math.PI * 2);
            ctx.fill();
          }

          // Bold outer wall silhouette + chiseled cliff-edge rim lighting where solid wall meets open cave air or tunnel gallery
          const outerStrokeW = Math.max(1.5, Math.round(dw * 0.07));
          const rimW = Math.max(2, Math.round(dw * 0.13));
          if (!leftSolid && !isWaterMask(leftFlag)) {
            ctx.fillStyle = isIceCave ? '#030d18' : '#080606';
            ctx.fillRect(dx0, dy0, outerStrokeW, dh);
            ctx.fillStyle = isIceCave ? 'rgba(125, 211, 252, 0.58)' : 'rgba(186, 164, 140, 0.52)';
            ctx.fillRect(dx0 + outerStrokeW, dy0, rimW, dh);
          }
          if (!rightSolid && !isWaterMask(rightFlag)) {
            ctx.fillStyle = isIceCave ? '#030d18' : '#080606';
            ctx.fillRect(dx1 - outerStrokeW, dy0, outerStrokeW, dh);
            ctx.fillStyle = isIceCave ? 'rgba(56, 189, 248, 0.42)' : 'rgba(138, 120, 102, 0.42)';
            ctx.fillRect(dx1 - outerStrokeW - rimW, dy0, rimW, dh);
          }
          if (belowAir) {
            ctx.fillStyle = isIceCave ? '#030d18' : '#080606';
            ctx.fillRect(dx0, dy1 - outerStrokeW, dw, outerStrokeW);
            ctx.fillStyle = isIceCave ? 'rgba(56, 189, 248, 0.28)' : 'rgba(120, 104, 88, 0.26)';
            ctx.fillRect(dx0, dy1 - outerStrokeW - Math.max(1, Math.round(dh * 0.08)), dw, Math.max(1, Math.round(dh * 0.08)));
          }

          // Bright carved walkable flagstone road slab across EVERY walkable cave floor (open air AND lower tunnel tiers!)
          if (walkTop) {
            const slabH = Math.max(7, Math.round(dh * 0.42));
            const leftPad = !leftSolid ? Math.round(dw * 0.06) : 0;
            const rightPad = !rightSolid ? Math.round(dw * 0.06) : 0;

            // Deep drop shadow lip separating the bright stone walkway from the darker rock wall beneath
            ctx.fillStyle = isIceCave ? 'rgba(3, 14, 28, 0.86)' : 'rgba(10, 8, 7, 0.86)';
            ctx.fillRect(dx0, dy0 + slabH, dw, Math.max(3, Math.round(dh * 0.12)));

            // Continuous beveled stone flagstone slab
            ctx.fillStyle = isIceCave ? '#5ba5d1' : '#9c8b78';
            ctx.beginPath();
            ctx.roundRect(dx0, dy0, dw, slabH, [tlR, trR, 0, 0]);
            ctx.fill();

            // Bright upper walkway surface (makes every walkable cave road pop clearly against dark rock walls)
            ctx.fillStyle = isIceCave ? '#b8e7fc' : '#d8cab8';
            ctx.beginPath();
            ctx.roundRect(
              dx0 + leftPad,
              dy0,
              Math.max(2, dw - leftPad - rightPad),
              Math.max(3, Math.round(slabH * 0.60)),
              [tlR, trR, 0, 0],
            );
            ctx.fill();

            // Crisp bright rim along top edge of path
            ctx.fillStyle = isIceCave ? '#f2fbff' : '#f4ece0';
            ctx.fillRect(
              dx0 + (tlR > 0 ? Math.round(tlR * 0.55) : 0),
              dy0,
              Math.max(2, dw - (tlR > 0 ? Math.round(tlR * 0.55) : 0) - (trR > 0 ? Math.round(trR * 0.55) : 0)),
              Math.max(2, Math.round(dh * 0.09)),
            );

            // Chiseled flagstone joint notch every tile/alternating tile for crisp walkable-road rhythm
            const jointX = dx0 + Math.round(dw * (tx % 2 === 0 ? 0.54 : 0.22));
            if (jointX > dx0 + 3 && jointX < dx1 - 3) {
              ctx.fillStyle = isIceCave ? 'rgba(16, 48, 78, 0.56)' : 'rgba(34, 27, 24, 0.58)';
              ctx.fillRect(jointX, dy0 + 1, Math.max(1, Math.round(dw * 0.05)), slabH - 1);
              ctx.fillStyle = isIceCave ? 'rgba(242, 251, 255, 0.48)' : 'rgba(246, 236, 222, 0.42)';
              ctx.fillRect(jointX + Math.max(1, Math.round(dw * 0.05)), dy0 + 1, 1, Math.max(1, slabH - 2));
            }
          }

          if (hasClip) {
            ctx.restore();
          }

          // Tapered hanging rock chips / icicles beneath exposed overhangs
          if (belowAir && h2 > 0.42) {
            const ix = dx0 + Math.round(dw * (0.26 + h1 * 0.48));
            const iw = Math.max(2, Math.round(dw * 0.14));
            const ih = Math.max(4, Math.round(dh * (isIceCave ? 0.34 : 0.22)));
            ctx.fillStyle = isIceCave ? 'rgba(125, 211, 252, 0.86)' : '#382e2a';
            ctx.beginPath();
            ctx.moveTo(ix - iw * 0.5, dy1 - 1);
            ctx.lineTo(ix + iw * 0.5, dy1 - 1);
            ctx.lineTo(ix, dy1 - 1 + ih);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Subterranean spring water (calm emerald-teal in stone caves, glacial blue in ice caves)
        if (isWaterFlow) {
          const isSubmerged = isWaterMask(aboveFlag);
          const waterGrad = ctx.createLinearGradient(0, dy0, 0, dy1);
          if (isIceCave) {
            waterGrad.addColorStop(0, isSubmerged ? 'rgba(10, 46, 74, 0.78)' : 'rgba(28, 118, 168, 0.80)');
            waterGrad.addColorStop(1, 'rgba(7, 30, 52, 0.88)');
          } else {
            waterGrad.addColorStop(0, isSubmerged ? 'rgba(14, 48, 52, 0.76)' : 'rgba(26, 92, 98, 0.76)');
            waterGrad.addColorStop(1, 'rgba(11, 32, 36, 0.88)');
          }
          ctx.fillStyle = waterGrad;
          ctx.fillRect(dx0, dy0, dw, dh);
          if (!isSubmerged) {
            const foamAlpha = 0.26 + 0.18 * Math.sin(time * 0.0045 + tx * 0.95);
            ctx.fillStyle = isIceCave
              ? `rgba(224, 248, 255, ${(foamAlpha + 0.18).toFixed(2)})`
              : `rgba(196, 232, 224, ${foamAlpha.toFixed(2)})`;
            ctx.fillRect(dx0, dy0, dw, Math.max(2, Math.round(dh * 0.10)));
          } else {
            const shimmerX = dx0 + Math.floor((time * 0.032 + ty * 41) % Math.max(1, dw));
            ctx.fillStyle = isIceCave ? 'rgba(186, 230, 253, 0.16)' : 'rgba(153, 220, 210, 0.12)';
            ctx.fillRect(shimmerX, dy0 + Math.floor(dh * 0.42), Math.min(Math.max(3, Math.floor(dw * 0.34)), dx1 - shimmerX), Math.max(1, Math.floor(dh * 0.10)));
          }
        }
        continue;
      }

      const fallbackSolidColor =
        map.zoneTheme === 'snow' ? '#43566b' : '#4e3b2a';

      const isThemedTerrain = map.zoneTheme === 'snow';
      const isTerrainTile = (tFlag & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND)) !== 0;
      const aboveFlag = ty > 0 ? map.types[(ty - 1) * map.tmw + tx] ?? 0 : 0;
      const belowFlag = ty + 1 < map.tmh ? map.types[(ty + 1) * map.tmw + tx] ?? 0 : 0;
      const leftFlag = tx > 0 ? map.types[ty * map.tmw + (tx - 1)] ?? 0 : 0;
      const rightFlag = tx + 1 < map.tmw ? map.types[ty * map.tmw + (tx + 1)] ?? 0 : 0;
      const aboveAir =
        isTerrainTile &&
        (aboveFlag & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND | TILE_FLAGS.T_WATERFLOW | TILE_FLAGS.T_WATERFALL)) === 0;
      const belowAir =
        isTerrainTile &&
        (belowFlag & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND | TILE_FLAGS.T_WATERFLOW | TILE_FLAGS.T_WATERFALL)) === 0;
      const leftAir =
        isTerrainTile &&
        (leftFlag & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND)) === 0;
      const rightAir =
        isTerrainTile &&
        (rightFlag & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND)) === 0;

      const tlR = isThemedTerrain && aboveAir && leftAir ? Math.round(Math.min(dw, dh) * 0.36) : 0;
      const trR = isThemedTerrain && aboveAir && rightAir ? Math.round(Math.min(dw, dh) * 0.36) : 0;
      const brR = isThemedTerrain && belowAir && rightAir ? Math.round(Math.min(dw, dh) * 0.24) : 0;
      const blR = isThemedTerrain && belowAir && leftAir ? Math.round(Math.min(dw, dh) * 0.24) : 0;
      const hasRoundedClip = tlR > 0 || trR > 0 || brR > 0 || blR > 0;

      if (hasRoundedClip) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(dx0, dy0, dw, dh, [tlR, trR, brR, blR]);
        ctx.clip();
      }

      const slice = getTileSpriteSlice(map.tileID, tileCode, map.zoneTheme);
      if (slice) {
        ctx.drawImage(slice.img, slice.sx, slice.sy, 96, 96, dx0, dy0, dw, dh);
      } else if (isWaterFlow && (tFlag & TILE_FLAGS.T_SOLIDGROUND) !== 0) {
        const bgSlice = getTileSpriteSlice(map.tileID, 22, map.zoneTheme);
        if (bgSlice) {
          ctx.drawImage(bgSlice.img, bgSlice.sx, bgSlice.sy, 96, 96, dx0, dy0, dw, dh);
        } else {
          ctx.fillStyle = fallbackSolidColor;
          ctx.fillRect(dx0, dy0, dw, dh);
        }
      } else if ((tFlag & TILE_FLAGS.T_SOLIDGROUND) !== 0) {
        ctx.fillStyle = fallbackSolidColor;
        ctx.fillRect(dx0, dy0, dw, dh);
      }

      if (hasRoundedClip) {
        ctx.restore();
      }

      if (isWaterFlow && waterImg) {
        const isSubmerged =
          (aboveFlag & (TILE_FLAGS.T_WATERFLOW | TILE_FLAGS.T_WATERFALL | TILE_FLAGS.T_TOPFALL)) !== 0;
        ctx.globalAlpha = 0.88;
        if (isSubmerged) {
          ctx.drawImage(waterImg, 206, 119, 96, 96, dx0, dy0, dw, dh);
          const shimmerX = dx0 + Math.floor(((time * 0.045 + ty * 37) % Math.max(1, dw)));
          const shimmerW = Math.max(3, Math.floor(dw * 0.38));
          ctx.fillStyle = 'rgba(210, 246, 255, 0.24)';
          ctx.fillRect(shimmerX, dy0 + Math.floor(dh * 0.38), Math.min(shimmerW, dx1 - shimmerX), Math.max(2, Math.floor(dh * 0.14)));
        } else {
          const waveShift = Math.floor((time * 0.036) % 96);
          const partW = 96 - waveShift;
          const destW1 = Math.round((partW / 96) * dw);
          ctx.drawImage(waterImg, flowSx + waveShift, flowSy, partW, 96, dx0, dy0, destW1, dh);
          if (waveShift > 0) {
            ctx.drawImage(waterImg, flowSx, flowSy, waveShift, 96, dx0 + destW1, dy0, dw - destW1, dh);
          }
          // Crisp animated surface glint line along water top edge
          const foamAlpha = 0.34 + 0.22 * Math.sin(time * 0.0055 + tx * 0.9);
          ctx.fillStyle = `rgba(224, 249, 255, ${foamAlpha.toFixed(2)})`;
          ctx.fillRect(dx0, dy0 + Math.max(1, Math.floor(dh * 0.06)), dw, Math.max(1, Math.floor(dh * 0.08)));
        }
        if (map.zoneTheme === 'snow') {
          // Icy glaze & crystalline reflection on frozen winter water
          ctx.fillStyle = 'rgba(224, 247, 255, 0.22)';
          ctx.fillRect(dx0, dy0, dw, dh);
          if (!isSubmerged) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
            ctx.fillRect(dx0, dy0, dw, Math.max(2, Math.round(dh * 0.12)));
          }
        }
        ctx.globalAlpha = 1;
      }

      // Sculpted organic rounded snowdrifts & tapered icicles for Snow maps
      if (map.zoneTheme === 'snow') {
        if (aboveAir) {
          // Continuous height profile across adjacent tiles so snowdrifts flow seamlessly with zero seam steps
          const capL = Math.max(3, Math.round(dh * (0.22 + 0.06 * Math.sin(tx * 1.45 + ty * 0.7))));
          const capR = Math.max(3, Math.round(dh * (0.22 + 0.06 * Math.sin((tx + 1) * 1.45 + ty * 0.7))));
          const capMid = Math.max(3, Math.round(dh * (0.23 + 0.06 * Math.sin((tx + 0.5) * 1.45 + ty * 0.7))));
          const topLift = Math.max(1, Math.round(dh * 0.07));
          const leftWrap = leftAir ? Math.round(dw * 0.22) : 0;
          const rightWrap = rightAir ? Math.round(dw * 0.22) : 0;
          const shadowPad = Math.max(2, Math.round(dh * 0.08));

          // Soft icy-blue under-shadow rim hugging the continuous curve
          ctx.fillStyle = 'rgba(147, 197, 253, 0.72)';
          ctx.beginPath();
          if (leftAir) {
            ctx.moveTo(dx0, dy0 + capL + shadowPad + Math.round(dh * 0.08));
            ctx.quadraticCurveTo(dx0, dy0 - topLift, dx0 + leftWrap, dy0 - topLift);
          } else {
            ctx.moveTo(dx0, dy0 + capL + shadowPad);
            ctx.lineTo(dx0, dy0 - topLift * 0.6);
          }
          ctx.quadraticCurveTo(dx0 + dw * 0.5, dy0 - topLift, rightAir ? dx1 - rightWrap : dx1, dy0 - (rightAir ? topLift : topLift * 0.6));
          if (rightAir) {
            ctx.quadraticCurveTo(dx1, dy0 - topLift, dx1, dy0 + capR + shadowPad + Math.round(dh * 0.08));
          } else {
            ctx.lineTo(dx1, dy0 + capR + shadowPad);
          }
          ctx.quadraticCurveTo(dx0 + dw * 0.5, dy0 + capMid + shadowPad + 1, dx0, dy0 + capL + shadowPad + (leftAir ? Math.round(dh * 0.08) : 0));
          ctx.closePath();
          ctx.fill();

          // Fluffy continuous snow blanket wrapping smoothly around outer cliff edges
          ctx.fillStyle = '#f5fbff';
          ctx.beginPath();
          if (leftAir) {
            ctx.moveTo(dx0, dy0 + capL + Math.round(dh * 0.05));
            ctx.quadraticCurveTo(dx0, dy0 - topLift, dx0 + leftWrap, dy0 - topLift);
          } else {
            ctx.moveTo(dx0, dy0 + capL);
            ctx.lineTo(dx0, dy0 - topLift * 0.6);
          }
          ctx.quadraticCurveTo(dx0 + dw * 0.5, dy0 - topLift, rightAir ? dx1 - rightWrap : dx1, dy0 - (rightAir ? topLift : topLift * 0.6));
          if (rightAir) {
            ctx.quadraticCurveTo(dx1, dy0 - topLift, dx1, dy0 + capR + Math.round(dh * 0.05));
          } else {
            ctx.lineTo(dx1, dy0 + capR);
          }
          ctx.quadraticCurveTo(dx0 + dw * 0.5, dy0 + capMid, dx0, dy0 + capL + (leftAir ? Math.round(dh * 0.05) : 0));
          ctx.closePath();
          ctx.fill();

          // Sunlit snow crest rim highlight
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.lineWidth = Math.max(1, Math.round(dh * 0.06));
          ctx.beginPath();
          ctx.moveTo(dx0 + (leftAir ? leftWrap * 0.65 : 0), dy0 - topLift * 0.4);
          ctx.quadraticCurveTo(dx0 + dw * 0.5, dy0 - topLift * 0.85, dx1 - (rightAir ? rightWrap * 0.65 : 0), dy0 - topLift * 0.4);
          ctx.stroke();

          // Subtle twinkling frost crystal glint on occasional snow tiles
          if (((tx * 13 + ty * 7) % 7) === 0) {
            const sparkle = 0.45 + 0.45 * Math.sin(time * 0.005 + tx * 1.9);
            ctx.fillStyle = `rgba(255, 255, 255, ${sparkle.toFixed(2)})`;
            const sx = dx0 + Math.round(dw * 0.45);
            const sy = dy0 + Math.round(capMid * 0.35);
            ctx.fillRect(sx - 1, sy, 3, 1);
            ctx.fillRect(sx, sy - 1, 1, 3);
          }
        }

        // Soft frosted bevel along vertical cliff walls so side drops look rounded & crisp
        if (!aboveAir && (tFlag & TILE_FLAGS.T_SOLIDGROUND) !== 0) {
          const sideW = Math.max(2, Math.round(dw * 0.10));
          if (leftAir) {
            ctx.fillStyle = 'rgba(224, 242, 254, 0.38)';
            ctx.fillRect(dx0, dy0, sideW, dh);
          }
          if (rightAir) {
            ctx.fillStyle = 'rgba(147, 197, 253, 0.32)';
            ctx.fillRect(dx1 - sideW, dy0, sideW, dh);
          }
        }

        // Tapered pointed icicles hanging ONLY under exposed floating ledges (never on solid dirt interiors)
        if (belowAir && ((tx * 11 + ty * 5) % 2 === 0)) {
          const icicleY = (tFlag & TILE_FLAGS.T_TOP) !== 0 && (tFlag & TILE_FLAGS.T_SOLIDGROUND) === 0
            ? dy0 + Math.round(dh * 0.45)
            : dy1 - 1;
          const icicleCount = ((tx + ty) % 3 === 0) ? 2 : 1;
          for (let ic = 0; ic < icicleCount; ic++) {
            const ix = dx0 + Math.round(dw * (ic === 0 ? 0.28 : 0.72));
            const iw = Math.max(2, Math.round(dw * 0.14));
            const ih = Math.max(4, Math.round(dh * (ic === 0 ? 0.34 : 0.24)));
            ctx.fillStyle = 'rgba(186, 230, 253, 0.86)';
            ctx.beginPath();
            ctx.moveTo(ix - iw * 0.5, icicleY);
            ctx.lineTo(ix + iw * 0.5, icicleY);
            ctx.lineTo(ix, icicleY + ih);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
            ctx.beginPath();
            ctx.moveTo(ix - iw * 0.35, icicleY);
            ctx.lineTo(ix, icicleY);
            ctx.lineTo(ix, icicleY + ih * 0.85);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    }
  }

  // Sculpted natural cavern ceiling arch & multi-scale stalactites along top edge of Cave & Ice Cave maps
  if (map.zoneTheme === 'cave' || map.zoneTheme === 'ice_cave') {
    const isIceCave = map.zoneTheme === 'ice_cave';
    const rockRimBase = Math.max(10, Math.round(ts * devScale * 0.55));
    ctx.fillStyle = isIceCave ? '#0b2239' : '#181414';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let tx = startTx; tx <= endTx + 1; tx++) {
      const x = Math.floor(tx * ts * devScale - devCamX);
      const drop = rockRimBase + Math.round(Math.sin(tx * 1.15) * rockRimBase * 0.28 + Math.cos(tx * 2.4) * rockRimBase * 0.18);
      ctx.lineTo(x, drop);
    }
    ctx.lineTo(Math.floor((endTx + 1) * ts * devScale - devCamX), 0);
    ctx.closePath();
    ctx.fill();

    // Irregular tapered stalactites hanging seamlessly from the sculpted rock roof
    for (let tx = startTx; tx <= endTx; tx++) {
      const h = tileHash(tx, 999, 7);
      if (h < 0.28) continue;
      const dx0 = Math.floor(tx * ts * devScale - devCamX);
      const dw = Math.max(1, Math.floor((tx + 1) * ts * devScale - devCamX) - dx0);
      const baseH = Math.max(10, Math.round(ts * devScale * (0.45 + h * 0.85)));
      const cx = dx0 + dw * (0.35 + tileHash(tx, 999, 8) * 0.30);
      const hw = Math.max(3, dw * (0.26 + tileHash(tx, 999, 9) * 0.24));
      ctx.fillStyle = isIceCave ? '#103152' : '#261f1d';
      ctx.beginPath();
      ctx.moveTo(cx - hw, 0);
      ctx.lineTo(cx + hw, 0);
      ctx.lineTo(cx, baseH);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = isIceCave ? 'rgba(125, 211, 252, 0.36)' : 'rgba(182, 166, 148, 0.18)';
      ctx.beginPath();
      ctx.moveTo(cx - hw * 0.55, 0);
      ctx.lineTo(cx, 0);
      ctx.lineTo(cx, baseH * 0.88);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.scale(zoom, zoom);
  ctx.translate(-snapCamX, -snapCamY);

  // 2b. Procedural cavern torches/braziers, crystal clusters & rock cairns anchored onto walkable cave stone paths
  if (map.zoneTheme === 'cave' || map.zoneTheme === 'ice_cave') {
    const isIceCave = map.zoneTheme === 'ice_cave';
    for (let ty = startTy; ty <= endTy; ty++) {
      for (let tx = startTx; tx <= endTx; tx++) {
        const idx = ty * map.tmw + tx;
        const flag = map.types[idx] ?? 0;
        const isSolid = (flag & TILE_FLAGS.T_SOLIDGROUND) !== 0;
        const isBridge = (flag & TILE_FLAGS.T_BRIDGE) !== 0;
        if (!isSolid || isBridge) continue;
        const above = ty > 0 ? map.types[(ty - 1) * map.tmw + tx] ?? 0 : 0;
        if ((above & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND | TILE_FLAGS.T_WATERFLOW | TILE_FLAGS.T_WATERFALL | TILE_FLAGS.T_BRIDGE)) !== 0) {
          continue;
        }
        const leftSolid = tx > 0 && (map.types[ty * map.tmw + tx - 1] & TILE_FLAGS.T_SOLIDGROUND) !== 0;
        const rightSolid = tx + 1 < map.tmw && (map.types[ty * map.tmw + tx + 1] & TILE_FLAGS.T_SOLIDGROUND) !== 0;
        if (!leftSolid || !rightSolid) continue;

        const wx = tx * ts + ts * 0.5;
        const wy = ty * ts;
        const rHash = tileHash(tx, ty, 33);

        // Glowing cave torch brazier (or ice crystal cluster in ice caves) every ~8–11 tiles
        if (tx % 9 === 3 && rHash > 0.25) {
          if (isIceCave) {
            const pulse = 0.85 + 0.15 * Math.sin(time * 0.003 + tx * 1.1);
            const g = ctx.createRadialGradient(wx, wy - 10, 2, wx, wy - 10, 34 * pulse);
            g.addColorStop(0, 'rgba(125, 211, 252, 0.34)');
            g.addColorStop(1, 'rgba(14, 165, 233, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(wx, wy - 10, 34 * pulse, 0, Math.PI * 2);
            ctx.fill();

            // Three faceted glowing ice crystals
            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.moveTo(wx - 6, wy);
            ctx.lineTo(wx - 9, wy - 9);
            ctx.lineTo(wx - 2, wy - 12);
            ctx.lineTo(wx, wy);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = '#bae6fd';
            ctx.beginPath();
            ctx.moveTo(wx - 3, wy);
            ctx.lineTo(wx, wy - 17);
            ctx.lineTo(wx + 4, wy - 11);
            ctx.lineTo(wx + 3, wy);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = '#7dd3fc';
            ctx.beginPath();
            ctx.moveTo(wx + 2, wy);
            ctx.lineTo(wx + 7, wy - 10);
            ctx.lineTo(wx + 9, wy - 2);
            ctx.lineTo(wx + 6, wy);
            ctx.closePath();
            ctx.fill();
          } else {
            const flicker = 0.88 + 0.12 * Math.sin(time * 0.011 + tx * 2.3) + 0.06 * Math.cos(time * 0.019 + tx);
            const g = ctx.createRadialGradient(wx, wy - 16, 2, wx, wy - 16, 46 * flicker);
            g.addColorStop(0, 'rgba(251, 191, 36, 0.38)');
            g.addColorStop(0.5, 'rgba(234, 88, 12, 0.14)');
            g.addColorStop(1, 'rgba(20, 12, 10, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(wx, wy - 16, 46 * flicker, 0, Math.PI * 2);
            ctx.fill();

            // Stone pedestal brazier + warm flickering flame
            ctx.fillStyle = '#4e4640';
            ctx.fillRect(wx - 4, wy - 5, 8, 5);
            ctx.fillStyle = '#6f655c';
            ctx.fillRect(wx - 2.5, wy - 13, 5, 8);
            ctx.fillStyle = '#3b332e';
            ctx.beginPath();
            ctx.moveTo(wx - 6, wy - 15);
            ctx.lineTo(wx + 6, wy - 15);
            ctx.lineTo(wx + 4, wy - 11);
            ctx.lineTo(wx - 4, wy - 11);
            ctx.closePath();
            ctx.fill();

            const fH = 6.5 * flicker;
            ctx.fillStyle = '#f97316';
            ctx.beginPath();
            ctx.moveTo(wx - 4, wy - 15);
            ctx.quadraticCurveTo(wx, wy - 15 - fH * 1.4, wx + 4, wy - 15);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.moveTo(wx - 2, wy - 15);
            ctx.quadraticCurveTo(wx, wy - 15 - fH, wx + 2, wy - 15);
            ctx.closePath();
            ctx.fill();
          }
        } else if (rHash > 0.87) {
          // Small rocky stalagmite / weathered boulder resting on the stone walkway edge
          const bw = 6 + tileHash(tx, ty, 35) * 6;
          const bh = 5 + tileHash(tx, ty, 36) * 8;
          ctx.fillStyle = isIceCave ? '#2f5878' : '#4a413b';
          ctx.beginPath();
          ctx.moveTo(wx - bw, wy);
          ctx.lineTo(wx - bw * 0.35, wy - bh);
          ctx.lineTo(wx + bw * 0.4, wy - bh * 0.72);
          ctx.lineTo(wx + bw, wy);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = isIceCave ? '#bae6fd' : '#9c9082';
          ctx.beginPath();
          ctx.moveTo(wx - bw * 0.7, wy);
          ctx.lineTo(wx - bw * 0.35, wy - bh);
          ctx.lineTo(wx, wy);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }

  // 3. Waypoints (glowing portal arrows with destination names)
  const wptImg = getImage('/assets/ui/wpt0.png');
  for (const wp of map.waypoints) {
    const wx = (wp.minX + wp.maxX) / 2;
    const wy = (wp.minY + wp.maxY) / 2;
    const bob = Math.sin(time * 0.005) * 3;
    const destMeta = catalog.mapsMeta.find((m) => m.id === wp.targetMapId);
    const voidDef = VOID_BOSS_BY_MAP_ID.get(wp.targetMapId);

    if (voidDef) {
      const isMonthly = voidDef.cycleType === 'monthly';
      const pulse = 1 + Math.sin(time * 0.008) * 0.14;
      const vg = ctx.createRadialGradient(wx, wy, 3, wx, wy, 34 * pulse);
      vg.addColorStop(0, isMonthly ? 'rgba(232, 121, 249, 0.92)' : 'rgba(251, 146, 60, 0.92)');
      vg.addColorStop(0.45, isMonthly ? 'rgba(126, 34, 206, 0.6)' : 'rgba(194, 65, 12, 0.55)');
      vg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = vg;
      ctx.beginPath();
      ctx.arc(wx, wy, 34 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(time * 0.0025);
      ctx.strokeStyle = isMonthly ? '#f0abfc' : '#fdba74';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.ellipse(0, 0, 18, 25, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = isMonthly ? '#2e1065' : '#431407';
      ctx.beginPath();
      ctx.ellipse(0, 0, 11, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      drawTag(
        ctx,
        wx,
        wy - 30 + bob,
        `✦ Khe Nứt: ${voidDef.name} (${isMonthly ? 'Tháng' : 'Tuần'})`,
        isMonthly ? '#f5d0fe' : '#fed7aa',
        isMonthly ? 'rgba(46, 16, 101, 0.92)' : 'rgba(67, 20, 7, 0.92)',
        7.8,
      );
      continue;
    }

    const rg = ctx.createRadialGradient(wx, wy, 2, wx, wy, 24);
    rg.addColorStop(0, 'rgba(255, 224, 120, 0.72)');
    rg.addColorStop(1, 'rgba(255, 180, 50, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(wx, wy, 24, 0, Math.PI * 2);
    ctx.fill();

    if (wptImg) {
      ctx.drawImage(wptImg, wx - 11, wy - 11 + bob, 22, 22);
    }

    if (destMeta) {
      drawTag(ctx, wx, wy - 18 + bob, `⇄ ${destMeta.name}`, '#fff3b0', 'rgba(26,17,11,0.8)', 7.5);
    }
  }

  // 4. Authentic NPCs rendered via official nj_part + CharInfo (matching unity/Npc.cs!)
  for (const npcSpawn of map.npcs) {
    const tpl = catalog.npcs[String(npcSpawn.id)];
    if (!tpl) continue;
    const nx = npcSpawn.x;
    const ny = npcSpawn.y;
    const isSel = state.selectedNpcId === npcSpawn.id;

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(nx, ny, 12, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (isSel) {
      ctx.strokeStyle = '#f4b942';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(nx, ny, 15, 5.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    const cf = Math.floor((time + npcSpawn.id * 290) / 550) % 2;
    drawPartAssembly(ctx, nx, ny, 1, cf, tpl.headId, tpl.bodyId, tpl.legId);

    // Active quest indicator: ! (chưa nhận), ? xanh (xong mục tiêu, chờ trả), ? bạc (đang làm), or Nhiệm vụ ẩn ready over Kenshinto
    if (state.playerTask) {
      const activeQuest = getActiveQuestDef(state.playerTask.taskId);
      const hmState = getHiddenMotoState(state.playerTask.completedIds);
      const mainMatch = isQuestNpcMatch(activeQuest, npcSpawn.id);
      const hiddenReadyMatch = !mainMatch && npcSpawn.id === 6 && hmState.stage === 'ready';
      if (mainMatch || hiddenReadyMatch) {
        const qBob = Math.sin(time * 0.007) * 2.5;
        const step = state.playerTask.step;
        const mark = hiddenReadyMatch ? '?' : step === 0 ? '!' : '?';
        const color = hiddenReadyMatch ? '#e879f9' : step === 0 ? '#facc15' : step === 2 ? '#4ade80' : '#cbd5e1';
        ctx.font = 'bold 13px "Be Vietnam Pro", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = color;
        ctx.strokeStyle = '#1a110b';
        ctx.lineWidth = 3;
        ctx.strokeText(mark, nx, ny - 55 + qBob);
        ctx.fillText(mark, nx, ny - 55 + qBob);
      }
    }

    drawTag(ctx, nx, ny - 46, tpl.name, '#fde68a', 'rgba(20, 13, 9, 0.76)', 7.5);
  }

  // 5. Dropped Items / Yên (with parabolic pop/bounce animation & collect flight fade)
  for (const drop of state.drops) {
    const it = catalog.items[String(drop.templateId)];
    const anim = state.dropAnims?.get(drop.id);
    let dx = drop.x;
    let dy = drop.y - 10 + Math.sin(time * 0.006 + drop.x) * 2.2;
    let scale = 1;
    let shadowScale = 1;

    if (anim) {
      const age = time - anim.bornAt;
      const dur = 480;
      if (age >= 0 && age < dur) {
        const p = age / dur;
        // Ease-out horizontal slide from mob body to final ground point
        dx = anim.startX + (drop.x - anim.startX) * (1 - Math.pow(1 - p, 2));
        // Two-hop parabolic bounce arc landing cleanly on drop.y
        let bounceHeight = 0;
        if (p < 0.68) {
          const bp = p / 0.68;
          const arc = Math.sin(bp * Math.PI);
          bounceHeight = arc * 28;
        } else {
          const bp = (p - 0.68) / 0.32;
          bounceHeight = Math.sin(bp * Math.PI) * 9;
        }
        const baseGroundY = anim.startY + (drop.y - anim.startY) * Math.min(1, p / 0.68);
        dy = baseGroundY - 10 - bounceHeight;
        scale = 0.8 + Math.min(0.25, p * 0.45);
        shadowScale = Math.max(0.4, 1 - bounceHeight / 42);
      }
    }

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(dx, drop.y - 1, 7 * shadowScale, 2.4 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    const isEquipDrop = it && isEquippableItemType(it.type);
    const rarityMeta = isEquipDrop ? getRarityMeta(drop.rarity) : null;
    const hasRarityGlow = Boolean(rarityMeta && rarityMeta.tier >= 2);

    // Tall vertical light beam for rare Đỏ/Vàng drops!
    if (rarityMeta && rarityMeta.tier >= 5) {
      const beamH = rarityMeta.tier === 6 ? 74 : 56;
      const pulse = 0.55 + 0.35 * Math.sin(time * 0.008 + drop.x);
      const beam = ctx.createLinearGradient(dx, drop.y, dx, drop.y - beamH);
      beam.addColorStop(0, rarityMeta.glowRgba);
      beam.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.fillStyle = beam;
      ctx.fillRect(dx - 5, drop.y - beamH, 10, beamH);
      ctx.restore();
    }

    const rg = ctx.createRadialGradient(dx, dy, 1, dx, dy, hasRarityGlow ? 19 : 14);
    rg.addColorStop(
      0,
      drop.templateId === 12
        ? 'rgba(250, 204, 21, 0.65)'
        : hasRarityGlow && rarityMeta
          ? rarityMeta.glowRgba
          : 'rgba(125, 211, 252, 0.55)',
    );
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(dx, dy, hasRarityGlow ? 19 : 14, 0, Math.PI * 2);
    ctx.fill();

    const iconImg = getImage(`/assets/icons/${it?.iconId ?? 493}.png`);
    const sz = 16 * scale;
    if (iconImg) {
      ctx.drawImage(iconImg, dx - sz / 2, dy - sz / 2, sz, sz);
    } else {
      ctx.fillStyle = drop.templateId === 12 ? '#facc15' : rarityMeta ? rarityMeta.borderHex : '#38bdf8';
      ctx.beginPath();
      ctx.arc(dx, dy, 5 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    const label =
      drop.templateId === 12
        ? `${drop.quantity} Yên`
        : rarityMeta && rarityMeta.tier >= 1
          ? `[${rarityMeta.label}] ${it?.name ?? 'Vật phẩm'}`
          : (it?.name ?? 'Vật phẩm');
    const tagColor = drop.templateId === 12 ? '#fef08a' : rarityMeta ? rarityMeta.textHex : '#e0f2fe';
    drawTag(ctx, dx, dy - 14, label, tagColor, 'rgba(15, 10, 8, 0.74)', 7);
  }

  // Collecting (picked-up) drops fly briefly toward the player while shrinking and fading out
  if (state.collectingDrops && state.collectingDrops.length > 0) {
    const selfPlayer = state.players.find((p) => p.id === state.selfId);
    for (const c of state.collectingDrops) {
      const age = time - c.startAt;
      const dur = 240;
      if (age < 0 || age >= dur) continue;
      const p = age / dur;
      const ease = 1 - Math.pow(1 - p, 2);
      const targetX = selfPlayer ? selfPlayer.x : c.fromX;
      const targetY = selfPlayer ? selfPlayer.y - 24 : c.fromY - 24;
      const cx = c.fromX + (targetX - c.fromX) * ease;
      const cy = c.fromY - 10 + (targetY - (c.fromY - 10)) * ease - Math.sin(p * Math.PI) * 14;
      const sz = 16 * (1 - p * 0.65);
      const it = catalog.items[String(c.templateId)];
      const iconImg = getImage(`/assets/icons/${it?.iconId ?? 493}.png`);

      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p);
      if (iconImg) {
        ctx.drawImage(iconImg, cx - sz / 2, cy - sz / 2, sz, sz);
      } else {
        ctx.fillStyle = c.templateId === 12 ? '#facc15' : '#38bdf8';
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1.5, 5 * (1 - p * 0.65)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // 6. Animated Monsters (verified per-mob native facing, smooth glide & monotonic hurt flash)
  if (mobVisualMapId !== map.id) {
    mobVisualMapId = map.id;
    mobVisuals.clear();
  }
  const activeMobIds = new Set<string>();
  for (const mob of state.mobs) {
    if (!mob.alive) continue;
    const tpl = catalog.mobs[String(mob.templateId)];
    if (!tpl) continue;
    activeMobIds.add(mob.id);

    let vis = mobVisuals.get(mob.id);
    if (!vis) {
      vis = {
        x: mob.x,
        y: mob.y,
        lastTime: time,
        lastServerHurtAt: mob.hurtAt || 0,
        hurtClientAt: -99999,
      };
      mobVisuals.set(mob.id, vis);
    } else {
      const dtSec = Math.max(0.001, Math.min(0.1, (time - vis.lastTime) / 1000));
      vis.lastTime = time;
      const dist = Math.hypot(mob.x - vis.x, mob.y - vis.y);
      if (dist > 96) {
        vis.x = mob.x;
        vis.y = mob.y;
      } else {
        const lerp = 1 - Math.exp(-12 * dtSec);
        vis.x += (mob.x - vis.x) * lerp;
        vis.y += (mob.y - vis.y) * lerp;
      }
      // Convert server epoch hurtAt change to local monotonic performance.now()
      // (prevents Date.now() vs performance.now() mismatch leaving mobs permanently shaking!)
      if (mob.hurtAt && mob.hurtAt !== vis.lastServerHurtAt) {
        vis.lastServerHurtAt = mob.hurtAt;
        vis.hurtClientAt = time;
      }
    }

    const mx = vis.x;
    const my = vis.y;
    const isBoss = mob.levelBoss > 0;
    const isGrandBoss = mob.levelBoss >= 2;
    const isSelected = state.selectedMobId === mob.id;
    const isHurt = time - vis.hurtClientAt < 220;
    const isMoving = Math.abs(mob.x - mx) > 0.6 || (mob.templateId !== 0 && !isSelected && tpl.speed > 0);
    const frameInterval = isMoving ? 170 : 260;

    ctx.fillStyle = isBoss ? 'rgba(0,0,0,0.38)' : 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(mx, my, isGrandBoss ? 30 : isBoss ? 22 : 12, isGrandBoss ? 8 : isBoss ? 6 : 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Elemental Boss Aura, Orbiting Ring & Particles
    if (isBoss) {
      const pulse = 0.85 + Math.sin(time * 0.006) * 0.15;
      const bossColor =
        mob.templateId === 140
          ? { core: 'rgba(168,85,247,0.48)', rim: 'rgba(56,189,248,0.85)', spark: '#c084fc' } // Heo Rừng Chúa
          : mob.templateId === 141
            ? { core: 'rgba(249,115,22,0.5)', rim: 'rgba(250,204,21,0.9)', spark: '#fb923c' } // Bọ Chúa Địa Ngục
            : mob.templateId === 166
              ? { core: 'rgba(217,119,6,0.42)', rim: 'rgba(74,222,128,0.8)', spark: '#fcd34d' } // Bọ Cạp Vương
              : mob.templateId === 167
                ? { core: 'rgba(14,165,233,0.45)', rim: 'rgba(103,232,249,0.88)', spark: '#38bdf8' } // Ốc Sên Chúa
                : mob.templateId === 17
                  ? { core: 'rgba(56,189,248,0.48)', rim: 'rgba(186,230,253,0.9)', spark: '#7dd3fc' } // Ninja Hắc Ám
                  : mob.templateId === 219
                    ? { core: 'rgba(129,140,248,0.5)', rim: 'rgba(165,243,252,0.92)', spark: '#a5b4fc' } // Ma Dù Chúa
                    : mob.templateId === 7
                      ? { core: 'rgba(147,51,234,0.42)', rim: 'rgba(245,158,11,0.85)', spark: '#e879f9' } // Quỷ Nhãn Vương
                      : { core: 'rgba(220,38,38,0.5)', rim: 'rgba(251,191,36,0.92)', spark: '#f87171' }; // Xà Vương Tím

      const radius = (isGrandBoss ? 50 : 38) * pulse;
      const aura = ctx.createRadialGradient(mx, my - 26, 6, mx, my - 26, radius);
      aura.addColorStop(0, bossColor.core);
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(mx, my - 26, radius, 0, Math.PI * 2);
      ctx.fill();

      // Pulsing elemental ground sigil
      ctx.save();
      ctx.strokeStyle = bossColor.rim;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = isGrandBoss ? 2 : 1.5;
      ctx.beginPath();
      ctx.ellipse(mx, my, (isGrandBoss ? 38 : 28) * pulse, (isGrandBoss ? 10 : 7.5) * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Orbiting elemental motes / lightning arcs
      const orbCount = isGrandBoss ? 6 : 4;
      for (let oi = 0; oi < orbCount; oi++) {
        const ang = time * 0.0028 + (oi * Math.PI * 2) / orbCount;
        const ox = mx + Math.cos(ang) * (isGrandBoss ? 36 : 26);
        const oy = my - 28 + Math.sin(ang) * (isGrandBoss ? 20 : 14);
        ctx.fillStyle = bossColor.spark;
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.arc(ox, oy, isGrandBoss ? 2.6 : 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      if (mob.templateId === 140) {
        // Crackling lightning bolts around Heo Rừng Chúa
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 1.4;
        ctx.globalAlpha = 0.5 + 0.45 * Math.sin(time * 0.025);
        for (let b = 0; b < 2; b++) {
          const baseAng = time * 0.004 + b * Math.PI;
          const sx = mx + Math.cos(baseAng) * 18;
          const sy = my - 34 + Math.sin(baseAng) * 12;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + Math.sin(time * 0.04 + b) * 14, sy - 10);
          ctx.lineTo(sx + Math.cos(time * 0.05 + b) * 20, sy - 24);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    const walkFrames = getMobWalkFrames(mob.templateId, tpl.frames);
    const hurtFramePath = isHurt ? getMobHurtFrame(mob.templateId, tpl.frames) : null;
    const activeMobAtk = findLatestMobAttackFx(state.fxList, mob.id, time);
    const atkAge = activeMobAtk ? time - activeMobAtk.timestamp : 9999;
    const atkDur = 320;
    const isAttacking = Boolean(activeMobAtk && atkAge >= 0 && atkAge < atkDur);
    const atkP = isAttacking ? atkAge / atkDur : 0;
    const atkFramePath = isAttacking && atkP >= 0.18 && atkP <= 0.65
      ? getMobAttackFrame(mob.templateId, tpl.frames)
      : null;
    const frameIdx = Math.floor(time / frameInterval) % Math.max(1, walkFrames.length);
    const framePath = hurtFramePath ?? atkFramePath ?? walkFrames[frameIdx];
    const frameImg = framePath ? getImage(framePath) : null;
    const scaleBoost = isGrandBoss ? 1.55 : isBoss ? 1.38 : 1;
    let drawH = 30 * scaleBoost;

    // Lunge displacement: wind back briefly, burst forward toward target, settle smoothly
    let lungeX = 0;
    let lungeY = 0;
    let atkScaleX = 1;
    let atkScaleY = 1;
    if (isAttacking) {
      const atkDir = (activeMobAtk!.dir ?? mob.dir) >= 0 ? 1 : -1;
      const reach = isGrandBoss ? 22 : isBoss ? 17 : 12;
      if (atkP < 0.22) {
        const w = atkP / 0.22;
        lungeX = -atkDir * reach * 0.28 * Math.sin(w * Math.PI * 0.5);
        atkScaleX = 1 - 0.08 * w;
        atkScaleY = 1 + 0.07 * w;
      } else if (atkP < 0.54) {
        const s = (atkP - 0.22) / 0.32;
        const ease = 1 - Math.pow(1 - s, 2.2);
        lungeX = atkDir * reach * (-0.28 + 1.28 * ease);
        lungeY = -Math.sin(s * Math.PI) * (tpl.flying ? 3 : isBoss ? 8 : 5);
        atkScaleX = 1 + 0.1 * Math.sin(s * Math.PI);
        atkScaleY = 1 - 0.06 * Math.sin(s * Math.PI);
      } else {
        const r = (atkP - 0.54) / 0.46;
        lungeX = atkDir * reach * (1 - r);
        atkScaleX = 1 + 0.04 * (1 - r);
        atkScaleY = 1 - 0.03 * (1 - r);
      }
    }

    ctx.save();
    const shakeX = isHurt ? Math.sin(time * 0.09) * 2.5 : 0;
    ctx.translate(mx + shakeX + lungeX, my + lungeY);
    ctx.scale(
      (shouldFlipMobSprite(mob.templateId, mob.dir) ? -1 : 1) * atkScaleX,
      atkScaleY,
    );

    if (frameImg) {
      // Monster frames are x4 PNGs; bosses render noticeably larger & more imposing
      const natW = frameImg.naturalWidth;
      const natH = frameImg.naturalHeight;
      const maxBaseH = isBoss ? 72 : 58;
      drawH = Math.min(maxBaseH, Math.max(20, natH / (isBoss ? 2.6 : 3.4))) * (isBoss ? 1.15 : 1);
      const dw = Math.round(drawH * (natW / Math.max(1, natH)));
      const dhInt = Math.round(drawH);
      if (isHurt) {
        ctx.globalAlpha = 0.78;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(frameImg, -Math.round(dw / 2), -dhInt, dw, dhInt);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = isHurt ? '#ffffff' : '#b91c1c';
      ctx.fillRect(-10, -24, 20, 24);
    }
    ctx.restore();

    // Status overlays (Frozen / Stunned / Burned) synced to server epoch timestamps
    const isFrozen = Boolean(mob.frozenUntil && mob.frozenUntil > nowEpoch);
    const isStunned = Boolean(mob.stunnedUntil && mob.stunnedUntil > nowEpoch);
    const isBurning = Boolean(mob.burnUntil && mob.burnUntil > nowEpoch);

    if (isFrozen) {
      ctx.save();
      ctx.translate(mx, my);
      ctx.fillStyle = 'rgba(125, 211, 252, 0.34)';
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.lineTo(-14, -drawH * 0.55);
      ctx.lineTo(-4, -drawH * 0.95);
      ctx.lineTo(7, -drawH * 0.88);
      ctx.lineTo(14, -drawH * 0.45);
      ctx.lineTo(11, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    if (isBurning) {
      ctx.save();
      for (let fi = 0; fi < 4; fi++) {
        const fp = ((time * 0.003 + fi * 0.25) % 1 + 1) % 1;
        const fx = mx + Math.sin(time * 0.01 + fi * 1.9) * 9;
        const fy = my - 6 - fp * (drawH * 0.85);
        ctx.globalAlpha = (1 - fp) * 0.9;
        ctx.fillStyle = fi % 2 === 0 ? '#fb923c' : '#fde047';
        ctx.beginPath();
        ctx.arc(fx, fy, 2.5 * (1 - fp * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (isStunned) {
      ctx.save();
      for (let si = 0; si < 3; si++) {
        const ang = time * 0.008 + (si * Math.PI * 2) / 3;
        const sx = mx + Math.cos(ang) * 11;
        const sy = my - drawH - 3 + Math.sin(ang) * 3.5;
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (isSelected) {
      const ab = Math.sin(time * 0.01) * 3;
      const focusImg = getImage('/assets/ui/arrow.png');
      if (focusImg) {
        ctx.drawImage(focusImg, mx - 6, my - drawH - 30 + ab, 12, 14);
      }
    }

    const barW = isGrandBoss ? 68 : isBoss ? 52 : 28;
    const barY = my - drawH - 9;
    const barH = isBoss ? 4.2 : 2.8;
    const pct = Math.max(0, Math.min(1, mob.hp / Math.max(1, mob.maxHp)));
    ctx.fillStyle = 'rgba(10, 8, 6, 0.84)';
    ctx.beginPath();
    ctx.roundRect(mx - barW / 2 - 0.8, barY - 0.8, barW + 1.6, barH + 1.6, 1.5);
    ctx.fill();
    ctx.fillStyle = isGrandBoss ? '#ef4444' : isBoss ? '#f59e0b' : '#ef4444';
    if (pct > 0) {
      ctx.fillRect(mx - barW / 2, barY, barW * pct, barH);
    }

    const starPrefix = isGrandBoss ? '★★ ' : isBoss ? '★ ' : '';
    drawTag(
      ctx,
      mx,
      barY - 4.5,
      `${starPrefix}${tpl.name} Lv.${mob.level}`,
      isGrandBoss ? '#fde047' : isBoss ? '#fbbf24' : '#f8fafc',
      isBoss ? 'rgba(42, 12, 12, 0.84)' : 'rgba(15, 10, 8, 0.68)',
      isGrandBoss ? 6.6 : isBoss ? 6.0 : 5.3,
    );
  }

  // Prune stale mob visual states
  for (const id of mobVisuals.keys()) {
    if (!activeMobIds.has(id)) mobVisuals.delete(id);
  }

  // 6b. Monster Death / Finishing Animations (smooth knockback, tumble, fade & smoke puffs!)
  if (state.mobDeathAnims && state.mobDeathAnims.length > 0) {
    for (const d of state.mobDeathAnims) {
      const age = time - d.startAt;
      const isBossDeath = d.levelBoss > 0;
      const dur = isBossDeath ? 1250 : 480;
      if (age < 0 || age >= dur) continue;
      const p = age / dur;
      const easeOut = 1 - Math.pow(1 - p, 2.4);
      const tpl = catalog.mobs[String(d.templateId)];
      if (!tpl) continue;

      const scaleBoost = isBossDeath ? 1.45 : 1;
      const dx = isBossDeath ? d.startX : d.startX + d.knockDir * 24 * easeOut;
      const arcY = isBossDeath ? p * 12 : Math.sin(p * Math.PI) * 14;
      const dy = d.startY - arcY;
      const fade = isBossDeath ? Math.max(0, 1 - Math.pow(p, 1.8)) : Math.max(0, 1 - Math.pow(p, 1.35));

      // Ground shadow shrinks and fades with mob
      ctx.save();
      ctx.globalAlpha = fade * 0.28;
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.ellipse(dx, d.startY, (isBossDeath ? 22 : 11) * (1 - p * 0.45), 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Finishing shockwave burst at death origin (regular mobs only; bosses use rich boss_defeat VFX)
      if (!isBossDeath && p < 0.55) {
        const bp = p / 0.55;
        ctx.save();
        ctx.globalAlpha = (1 - bp) * 0.75;
        ctx.strokeStyle = '#fda4af';
        ctx.lineWidth = 2.4 * (1 - bp * 0.5);
        ctx.beginPath();
        ctx.ellipse(dx, dy - 14, 8 + bp * 20, 6 + bp * 14, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Boss body dissolves vertically in a radiant flash instead of tumbling awkwardly
      const deathFramePath = getMobHurtFrame(d.templateId, tpl.frames) ?? tpl.frames[0];
      const frameImg = deathFramePath ? getImage(deathFramePath) : null;
      ctx.save();
      ctx.translate(Math.round(dx), Math.round(dy));
      if (!isBossDeath) {
        ctx.rotate(d.knockDir * easeOut * 0.9);
        ctx.scale(1, Math.max(0.55, 1 - p * 0.42));
      } else {
        const jitterX = p < 0.45 ? Math.sin(age * 0.08) * (1 - p) * 2.5 : 0;
        ctx.translate(jitterX, 0);
        ctx.scale(1 + p * 0.14, 1 + p * 0.08);
      }
      if (shouldFlipMobSprite(d.templateId, d.dir)) ctx.scale(-1, 1);
      ctx.globalAlpha = fade;
      if (frameImg) {
        const drawH = Math.min(58, Math.max(20, frameImg.naturalHeight / 3.4)) * scaleBoost;
        const dw = drawH * (frameImg.naturalWidth / Math.max(1, frameImg.naturalHeight));
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(frameImg, -dw / 2, -drawH, dw, drawH);
      }
      ctx.restore();

      // Rising white-gold puff particles for regular mobs
      if (!isBossDeath && p > 0.12) {
        const sp = (p - 0.12) / 0.88;
        ctx.save();
        ctx.globalAlpha = (1 - sp) * 0.65;
        ctx.fillStyle = '#fff5e0';
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2 + 0.4;
          const px = dx + Math.cos(ang) * (4 + sp * 14);
          const py = dy - 12 - sp * 16 + Math.sin(ang) * (3 + sp * 7);
          ctx.beginPath();
          ctx.arc(px, py, Math.max(1, (5 - i * 0.5) * (1 - sp * 0.5)), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  // 7. Players rendered with EXACT official nj_part + CharInfo[30][4][3] + nj_skill poses!
  updateMotoTrailClock(map.id, time);
  const orderedPlayers = [...state.players].sort((a, b) =>
    a.id === state.selfId ? 1 : b.id === state.selfId ? -1 : 0,
  );
  // Step & render world-space blazing fire trails behind all mounted bikes first
  drawMotoWorldTrails(ctx, orderedPlayers, state.selfId, time, nowEpoch);
  for (const pl of orderedPlayers) {
    const activeSkillFx = findLatestPlayerSkillFx(state.fxList, pl.id, time);
    drawAuthenticPlayer(ctx, pl, pl.id === state.selfId, time, nowEpoch, catalog, activeSkillFx);
    const bubble = state.bubbles.get(pl.id);
    if (bubble && time < bubble.until) {
      drawSpeechBubble(ctx, pl.x, pl.y - 62, bubble.text);
    }
  }
  drawMotoFrontEmbers(ctx, time);

  // 8. Authentic Skill & Attack VFX (nj_skill + nj_effect + nj_arrow)
  for (const fx of state.fxList) {
    const age = time - fx.timestamp;
    if (fx.kind === 'skill') {
      drawSkillFx(ctx, fx, age, state.players);
    } else if (fx.kind === 'mob_attack') {
      drawMobAttackFx(ctx, fx, age);
    } else if (fx.kind === 'boss_defeat') {
      const p = Math.min(1, age / 2400);
      const isCrimson = fx.text === 'red' || (fx.classId ?? 1) >= 2;
      const cx = fx.startX;
      const cy = fx.startY;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // 1. Initial blinding core flash + soft radial bloom
      if (p < 0.35) {
        const fp = p / 0.35;
        const flashA = Math.sin(fp * Math.PI);
        const coreGrad = ctx.createRadialGradient(cx, cy - 26, 2, cx, cy - 26, 75 + fp * 55);
        coreGrad.addColorStop(0, `rgba(255,255,245,${0.85 * flashA})`);
        coreGrad.addColorStop(0.35, isCrimson ? `rgba(248,113,113,${0.55 * flashA})` : `rgba(250,204,21,${0.55 * flashA})`);
        coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(cx, cy - 26, 75 + fp * 55, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Vertical heavenly pillar of light fading gracefully into the sky
      const pillarAlpha = p < 0.15 ? p / 0.15 : Math.max(0, 1 - (p - 0.15) / 0.85);
      const pillarW = (isCrimson ? 34 : 26) * (1 - p * 0.35);
      const pillarGrad = ctx.createLinearGradient(cx - pillarW, cy, cx + pillarW, cy);
      pillarGrad.addColorStop(0, 'rgba(0,0,0,0)');
      pillarGrad.addColorStop(0.28, isCrimson ? 'rgba(239,68,68,0.28)' : 'rgba(250,204,21,0.28)');
      pillarGrad.addColorStop(0.5, isCrimson ? 'rgba(254,240,138,0.55)' : 'rgba(254,249,195,0.52)');
      pillarGrad.addColorStop(0.72, isCrimson ? 'rgba(239,68,68,0.28)' : 'rgba(250,204,21,0.28)');
      pillarGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = pillarAlpha * 0.82;
      ctx.fillStyle = pillarGrad;
      ctx.fillRect(cx - pillarW, cy - 240, pillarW * 2, 244);

      // 3. Three staggered expanding ground shockwave ellipses
      for (let rIdx = 0; rIdx < 3; rIdx++) {
        const delay = rIdx * 0.1;
        const rp = (p - delay) / (1 - delay);
        if (rp <= 0 || rp >= 1) continue;
        const ease = 1 - Math.pow(1 - rp, 2.2);
        ctx.globalAlpha = (1 - rp) * (rIdx === 0 ? 0.85 : 0.55);
        ctx.strokeStyle =
          rIdx === 0 ? '#fef9c3' : isCrimson ? '#ef4444' : '#facc15';
        ctx.lineWidth = (3.2 - rIdx * 0.7) * (1 - rp * 0.6);
        ctx.beginPath();
        ctx.ellipse(cx, cy, 12 + ease * (115 + rIdx * 24), 4 + ease * (32 + rIdx * 7), 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 4. Radial tapered energy speed-streaks bursting outward
      if (p < 0.75) {
        const sp = p / 0.75;
        const easeS = 1 - Math.pow(1 - sp, 2.6);
        const streakCount = 14;
        for (let i = 0; i < streakCount; i++) {
          const ang = (i * Math.PI * 2) / streakCount + (i % 2) * 0.12;
          const dist = 10 + easeS * (55 + (i % 3) * 20);
          const tail = 14 + (1 - sp) * 16;
          const x1 = cx + Math.cos(ang) * Math.max(4, dist - tail);
          const y1 = cy - 24 + Math.sin(ang) * Math.max(2, (dist - tail) * 0.55);
          const x2 = cx + Math.cos(ang) * dist;
          const y2 = cy - 24 + Math.sin(ang) * dist * 0.55;
          ctx.globalAlpha = (1 - sp) * 0.85;
          ctx.strokeStyle = i % 2 === 0 ? '#fef08a' : isCrimson ? '#f87171' : '#fbbf24';
          ctx.lineWidth = 2.1 * (1 - sp * 0.6);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
      }

      // 5. Rising luminous star-motes drifting into the sky
      for (let i = 0; i < 16; i++) {
        const mp = Math.min(1, Math.max(0, (p - (i % 4) * 0.05) / 0.9));
        if (mp <= 0) continue;
        const sx = cx + Math.sin(i * 2.17 + mp * 3.1) * (18 + (i % 5) * 9);
        const sy = cy - 8 - mp * (95 + (i % 4) * 22);
        const sz = (1 - mp) * (i % 3 === 0 ? 4.2 : 2.6);
        ctx.globalAlpha = (1 - mp) * 0.9;
        ctx.fillStyle = i % 3 === 0 ? '#ffffff' : isCrimson ? '#fca5a5' : '#fde047';
        ctx.beginPath();
        ctx.moveTo(sx, sy - sz);
        ctx.lineTo(sx + sz * 0.35, sy - sz * 0.35);
        ctx.lineTo(sx + sz, sy);
        ctx.lineTo(sx + sz * 0.35, sy + sz * 0.35);
        ctx.lineTo(sx, sy + sz);
        ctx.lineTo(sx - sz * 0.35, sy + sz * 0.35);
        ctx.lineTo(sx - sz, sy);
        ctx.lineTo(sx - sz * 0.35, sy - sz * 0.35);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 6. Clean victory callout floating gracefully
      ctx.save();
      const textAlpha = p < 0.12 ? p / 0.12 : p > 0.78 ? Math.max(0, (1 - p) / 0.22) : 1;
      ctx.globalAlpha = textAlpha;
      const titleY = cy - 68 - Math.sin(Math.min(1, p * 1.4) * Math.PI * 0.5) * 26;
      ctx.font = '800 13px "Baloo 2", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(18, 8, 6, 0.92)';
      const title = isCrimson ? '⚔ ĐẠI BOSS BỊ HẠ! ⚔' : '✦ BOSS BỊ HẠ! ✦';
      ctx.strokeText(title, cx, titleY);
      ctx.fillStyle = isCrimson ? '#fca5a5' : '#fde047';
      ctx.fillText(title, cx, titleY);
      ctx.restore();
    } else if (fx.kind === 'levelup') {
      const p = Math.min(1, age / 1400);
      const isBossBuffText = fx.text?.includes('Tóc') || fx.text?.includes('Quang');
      const accent = fx.text?.includes('Đỏ') ? '#f87171' : '#fde047';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (1 - p) * 0.72;
      const beamGrad = ctx.createLinearGradient(fx.startX - 18, fx.startY, fx.startX + 18, fx.startY);
      beamGrad.addColorStop(0, 'rgba(0,0,0,0)');
      beamGrad.addColorStop(0.5, isBossBuffText && fx.text?.includes('Đỏ') ? 'rgba(248,113,113,0.45)' : 'rgba(253,224,71,0.42)');
      beamGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = beamGrad;
      ctx.fillRect(fx.startX - 18, fx.startY - 76, 36, 108);
      // Two crisp rising ground ellipses
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.8 * (1 - p * 0.5);
      ctx.beginPath();
      ctx.ellipse(fx.startX, fx.startY + 26 - p * 18, 14 + p * 22, 5 + p * 6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = p > 0.75 ? (1 - p) / 0.25 : 1;
      ctx.font = '800 11.5px "Baloo 2", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = accent;
      ctx.strokeStyle = 'rgba(18, 12, 8, 0.9)';
      ctx.lineWidth = 3.2;
      ctx.strokeText(fx.text || 'Lên cấp!', fx.startX, fx.startY - 10 - p * 26);
      ctx.fillText(fx.text || 'Lên cấp!', fx.startX, fx.startY - 10 - p * 26);
      ctx.restore();
    } else {
      const dur = fx.kind === 'crit' ? 950 : 800;
      const p = Math.min(1, age / dur);
      const fy = fx.startY - p * 30;
      ctx.save();
      ctx.globalAlpha = 1 - Math.pow(p, 1.8);
      ctx.font = `${fx.kind === 'crit' ? '800 12px' : '700 9.5px'} "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      const color =
        fx.kind === 'crit'
          ? '#fde047'
          : fx.kind === 'heal'
            ? '#4ade80'
            : fx.kind === 'exp'
              ? '#60a5fa'
              : fx.kind === 'yen'
                ? '#facc15'
                : fx.kind === 'loot'
                  ? '#7dd3fc'
                  : '#ff5c5c';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 3;
      ctx.strokeText(fx.text || '', fx.startX, fy);
      ctx.fillStyle = color;
      ctx.fillText(fx.text || '', fx.startX, fy);
      ctx.restore();
    }
  }

  // 9. Ambient atmospheric particles inside Boss Arenas and Cave / Snow zones
  if (map.isBossArena && map.eventTheme) {
    const themeColor =
      map.eventTheme === 'thunder'
        ? '#c084fc'
        : map.eventTheme === 'fire'
          ? '#fb923c'
          : map.eventTheme === 'mountain'
            ? '#86efac'
            : map.eventTheme === 'water'
              ? '#7dd3fc'
              : '#fca5a5';
    ctx.save();
    for (let i = 0; i < 22; i++) {
      const seed = i * 197.3;
      const px = ((seed * 13.7 + time * (map.eventTheme === 'warlord' ? 0.016 : 0.01)) % (map.tmw * map.tileSize));
      const basePy =
        map.eventTheme === 'fire' || map.eventTheme === 'mountain'
          ? map.tmh * map.tileSize - ((seed * 7.1 + time * 0.025) % (map.tmh * map.tileSize))
          : (seed * 9.3 + time * 0.018) % (map.tmh * map.tileSize);
      const r = 1.4 + (i % 3) * 0.65;
      ctx.globalAlpha = 0.25 + 0.35 * Math.abs(Math.sin(time * 0.002 + i));
      ctx.fillStyle = themeColor;
      ctx.beginPath();
      ctx.arc(px, basePy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (map.zoneTheme === 'snow' || map.zoneTheme === 'ice_cave' || map.zoneTheme === 'cave' || map.bgID === 5 || map.bgID === 1) {
    const worldW = map.tmw * map.tileSize;
    const worldH = map.tmh * map.tileSize;
    const count =
      map.zoneTheme === 'snow'
        ? 68
        : map.zoneTheme === 'ice_cave'
          ? 28
          : map.bgID === 5 || map.bgID === 1
            ? 24
            : 18;
    ctx.save();
    for (let i = 0; i < count; i++) {
      const seed = i * 131.7 + 19;
      if (map.zoneTheme === 'cave') {
        const px = ((seed * 17.3 + Math.sin(time * 0.001 + i) * 14) % worldW + worldW) % worldW;
        const py = ((seed * 11.9 - time * 0.009) % worldH + worldH) % worldH;
        const s = 1.6 + (i % 3) * 0.6;
        ctx.globalAlpha = 0.18 + 0.25 * Math.abs(Math.sin(time * 0.0025 + i));
        ctx.fillStyle = i % 3 === 0 ? '#fde68a' : '#94a3b8';
        ctx.fillRect(px, py, s, s);
      } else if (map.zoneTheme !== 'snow' && map.zoneTheme !== 'ice_cave') {
        // Frontier Misty Forest (bgID 5) glowing wisps & Blood Marsh (bgID 1) rising embers
        const px = ((seed * 15.9 + Math.sin(time * 0.0014 + i) * 18) % worldW + worldW) % worldW;
        const py = ((seed * 11.3 - time * (map.bgID === 1 ? 0.014 : 0.008)) % worldH + worldH) % worldH;
        const r = 1.1 + (i % 2) * 0.6;
        ctx.globalAlpha = 0.22 + 0.42 * Math.abs(Math.sin(time * 0.003 + i * 1.4));
        ctx.fillStyle = map.bgID === 1 ? (i % 2 === 0 ? '#fb923c' : '#fca5a5') : (i % 2 === 0 ? '#a7f3d0' : '#bae6fd');
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const isSnowMap = map.zoneTheme === 'snow';
        const depthTier = i % 3; // 0 = far tiny flake, 1 = mid flake, 2 = near soft glowing flake
        const windDrift = isSnowMap ? 0.012 + depthTier * 0.008 : 0.006;
        const fallSpeed = isSnowMap
          ? 0.018 + depthTier * 0.011 + (i % 4) * 0.003
          : 0.018 + (i % 3) * 0.005;
        const px = ((seed * 19.7 + time * windDrift + Math.sin(time * 0.0016 + i) * (8 + depthTier * 4)) % worldW + worldW) % worldW;
        const py = ((seed * 13.1 + time * fallSpeed) % worldH + worldH) % worldH;
        const r = isSnowMap ? 0.9 + depthTier * 0.65 : 1.0 + (i % 2) * 0.5;
        ctx.globalAlpha = isSnowMap
          ? (0.35 + depthTier * 0.18) * (0.7 + 0.3 * Math.sin(time * 0.0024 + i))
          : 0.35 + 0.35 * Math.abs(Math.sin(time * 0.003 + i));
        ctx.fillStyle = map.zoneTheme === 'ice_cave' ? '#bae6fd' : depthTier === 0 ? '#e0f2fe' : '#ffffff';
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  ctx.restore();

  // 10. Subtle screen-space atmospheric vignette to frame every map with crisp depth
  ctx.save();
  const vigAlpha = map.isBossArena
    ? 0.32
    : map.zoneTheme === 'cave' || map.zoneTheme === 'ice_cave'
      ? 0.36
      : map.bgID === 5
        ? 0.24
        : 0.14;
  const maxR = Math.hypot(viewW, viewH) * 0.56;
  const vig = ctx.createRadialGradient(
    viewW * 0.5,
    viewH * 0.48,
    Math.min(viewW, viewH) * 0.34,
    viewW * 0.5,
    viewH * 0.5,
    maxR,
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(
    1,
    map.zoneTheme === 'ice_cave'
      ? `rgba(4, 18, 34, ${vigAlpha})`
      : `rgba(8, 6, 4, ${vigAlpha})`,
  );
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, viewW, viewH);
  ctx.restore();
}

const SKILL_FRAME_MS = 68;
// Square shuriken sprites that spin smoothly; directional arrows/kunai/waves orient along flight angle
const SHURIKEN_ARROW_IDS = new Set([6, 8, 9, 12]);

function findLatestPlayerSkillFx(
  fxList: ActiveFx[],
  playerId: string,
  time: number,
): ActiveFx | null {
  let latest: ActiveFx | null = null;
  for (let i = fxList.length - 1; i >= 0; i--) {
    const fx = fxList[i];
    if (fx.kind === 'skill' && fx.playerId === playerId && time - fx.timestamp >= 0) {
      latest = fx;
      break;
    }
  }
  return latest;
}

function findLatestMobAttackFx(
  fxList: ActiveFx[],
  mobId: string,
  time: number,
): ActiveFx | null {
  for (let i = fxList.length - 1; i >= 0; i--) {
    const fx = fxList[i];
    if (fx.kind === 'mob_attack' && fx.playerId === mobId && time - fx.timestamp >= 0) {
      return fx;
    }
  }
  return null;
}

function drawMobAttackFx(ctx: CanvasRenderingContext2D, fx: ActiveFx, age: number): void {
  const dur = 420;
  if (age < 0 || age > dur) return;
  const p = Math.min(1, age / dur);
  const templateId = fx.skillId ?? 0;
  const levelBoss = fx.classId ?? 0;
  const isBoss = levelBoss > 0;
  const isGrandBoss = levelBoss >= 2;
  const dir = (fx.dir ?? 1) >= 0 ? 1 : -1;
  const sx = fx.startX;
  const sy = fx.startY - (isBoss ? 26 : 16);
  const tx = fx.targetX ?? sx + dir * 28;
  const ty = (fx.targetY ?? fx.startY) - 20;
  const isHit = fx.text !== 'miss' && fx.text !== 'decoy';
  const ang = Math.atan2(ty - sy, tx - sx);

  // Pick crisp creature-appropriate palette
  const palette =
    templateId === 140
      ? { main: '#c084fc', edge: '#38bdf8', core: '#f3e8ff' } // Heo Rừng Chúa (lightning)
      : templateId === 141
        ? { main: '#fb923c', edge: '#facc15', core: '#fff7ed' } // Bọ Chúa Địa Ngục (magma)
        : templateId === 166
          ? { main: '#ef4444', edge: '#f59e0b', core: '#fef2f2' } // Bọ Cạp Vương (venom crimson)
          : templateId === 167
            ? { main: '#38bdf8', edge: '#67e8f9', core: '#f0f9ff' } // Ốc Sên Chúa (tidal)
            : templateId === 218
              ? { main: '#a855f7', edge: '#4ade80', core: '#faf5ff' } // Xà Vương Tím (toxic viper)
              : templateId === 219
                ? { main: '#7dd3fc', edge: '#e0f2fe', core: '#ffffff' } // Ma Dù Chúa (frost)
                : templateId === 17
                  ? isBoss
                    ? { main: '#38bdf8', edge: '#bae6fd', core: '#f0f9ff' }
                    : { main: '#f87171', edge: '#fca5a5', core: '#ffffff' }
                  : templateId === 21
                    ? { main: '#e2e8f0', edge: '#cbd5e1', core: '#ffffff' }
                    : templateId === 14
                      ? { main: '#fb923c', edge: '#fde047', core: '#fff7ed' }
                      : templateId === 10
                        ? { main: '#facc15', edge: '#fef08a', core: '#ffffff' }
                        : templateId === 16 || templateId === 20
                          ? { main: '#f87171', edge: '#fb923c', core: '#fff1f2' }
                          : templateId === 54
                            ? { main: '#ef4444', edge: '#facc15', core: '#fff7ed' }
                            : templateId === 8 || templateId === 19
                              ? { main: '#38bdf8', edge: '#bae6fd', core: '#f0f9ff' }
                              : templateId === 7 || templateId === 6
                                ? { main: '#c084fc', edge: '#f472b6', core: '#faf5ff' }
                                : { main: '#fbbf24', edge: '#fde68a', core: '#ffffff' };

  const isBlade = templateId === 17 || templateId === 21 || templateId === 219;
  const isClaw = templateId === 16 || templateId === 20 || templateId === 54 || templateId === 15 || templateId === 11 || templateId === 18 || templateId === 6 || templateId === 166 || templateId === 218;
  const isDart = templateId === 8 || templateId === 10 || templateId === 13 || templateId === 14 || templateId === 19;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Directional strike arc / claw / projectile
  if (isDart) {
    const flyP = Math.min(1, p / 0.55);
    const px = sx + (tx - sx) * flyP;
    const py = sy + (ty - sy) * flyP;
    const alpha = p < 0.62 ? 1 : Math.max(0, 1 - (p - 0.62) / 0.38);
    ctx.globalAlpha = alpha;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    const len = isBoss ? 22 : 13;
    const trail = ctx.createLinearGradient(-len * 1.4, 0, len * 0.6, 0);
    trail.addColorStop(0, 'rgba(255,255,255,0)');
    trail.addColorStop(0.6, palette.edge);
    trail.addColorStop(1, palette.core);
    ctx.strokeStyle = trail;
    ctx.lineWidth = isBoss ? 5 : 3.2;
    ctx.beginPath();
    ctx.moveTo(-len * 1.4, 0);
    ctx.lineTo(len * 0.5, 0);
    ctx.stroke();
    // Sharp tip
    ctx.fillStyle = palette.core;
    ctx.beginPath();
    ctx.moveTo(len * 0.7, 0);
    ctx.lineTo(len * 0.1, -3);
    ctx.lineTo(len * 0.1, 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (isBlade) {
    const slashP = Math.min(1, p / 0.58);
    const alpha = Math.sin(Math.min(1, p / 0.78) * Math.PI);
    ctx.globalAlpha = Math.max(0, alpha);
    const r = (isGrandBoss ? 36 : isBoss ? 28 : 19) * (0.78 + slashP * 0.32);
    const cx = tx - dir * 4;
    const cy = ty;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(dir, 1);
    const startA = -1.25 + slashP * 0.25;
    const endA = 0.85 + slashP * 0.35;
    ctx.strokeStyle = palette.main;
    ctx.lineWidth = (isBoss ? 7.5 : 5) * (1 - slashP * 0.45);
    ctx.beginPath();
    ctx.arc(-6, 2, r, startA, endA);
    ctx.stroke();
    ctx.strokeStyle = palette.core;
    ctx.lineWidth = (isBoss ? 3.2 : 2.1) * (1 - slashP * 0.5);
    ctx.beginPath();
    ctx.arc(-5, 2, r - 1, startA + 0.12, endA - 0.12);
    ctx.stroke();
    ctx.restore();
  } else if (isClaw) {
    const clawP = Math.min(1, p / 0.65);
    const alpha = p < 0.2 ? p / 0.2 : Math.max(0, 1 - (p - 0.2) / 0.6);
    ctx.globalAlpha = alpha;
    const span = isBoss ? 26 : 16;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(dir, 1);
    for (let i = -1; i <= 1; i++) {
      const offY = i * (isBoss ? 7 : 5);
      const x1 = -span * 0.55;
      const y1 = offY - span * 0.48;
      const x2 = x1 + span * 1.15 * clawP;
      const y2 = y1 + span * 0.96 * clawP;
      ctx.strokeStyle = i === 0 ? palette.core : palette.main;
      ctx.lineWidth = (i === 0 ? 3.1 : 2.2) * (isBoss ? 1.35 : 1) * (1 - clawP * 0.35);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();
  } else {
    // Bite / lunge / shockwave smear arc
    const lungeP = Math.min(1, p / 0.6);
    const alpha = p < 0.2 ? p / 0.2 : Math.max(0, 1 - (p - 0.2) / 0.55);
    ctx.globalAlpha = alpha;
    const midX = sx + (tx - sx) * (0.35 + lungeP * 0.65);
    const midY = sy + (ty - sy) * (0.35 + lungeP * 0.65);
    ctx.save();
    ctx.translate(midX, midY);
    ctx.rotate(ang);
    ctx.strokeStyle = palette.main;
    ctx.lineWidth = (isBoss ? 5.5 : 3.2) * (1 - lungeP * 0.35);
    ctx.beginPath();
    ctx.arc(-4, 0, isBoss ? 18 : 11, -0.95, 0.95);
    ctx.stroke();
    ctx.strokeStyle = palette.core;
    ctx.lineWidth = (isBoss ? 2.4 : 1.5) * (1 - lungeP * 0.4);
    ctx.beginPath();
    ctx.arc(-2, 0, isBoss ? 15 : 9, -0.7, 0.7);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Boss special elemental ground shockwave / lightning bolt
  if (isBoss && p > 0.14 && p < 0.92) {
    const bp = (p - 0.14) / 0.78;
    const bAlpha = Math.max(0, 1 - bp);
    ctx.save();
    ctx.globalAlpha = bAlpha * 0.85;
    ctx.strokeStyle = palette.edge;
    ctx.lineWidth = isGrandBoss ? 2.6 : 1.8;
    ctx.beginPath();
    ctx.ellipse(tx, (fx.targetY ?? ty + 20) - 2, (16 + bp * (isGrandBoss ? 36 : 26)), (4.5 + bp * 9), 0, 0, Math.PI * 2);
    ctx.stroke();

    if (templateId === 140) {
      // Lightning strike from above onto target
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2.4 * bAlpha + 0.6;
      ctx.beginPath();
      ctx.moveTo(tx + 8, ty - 68);
      ctx.lineTo(tx - 6, ty - 42);
      ctx.lineTo(tx + 7, ty - 22);
      ctx.lineTo(tx, ty + 6);
      ctx.stroke();
    } else if (templateId === 141 || templateId === 166 || templateId === 167 || templateId === 218 || templateId === 219) {
      // Elemental shards/droplets bursting outward
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.4;
        const dist = 6 + bp * 26;
        ctx.fillStyle = i % 2 === 0 ? palette.main : palette.edge;
        ctx.beginPath();
        ctx.arc(tx + Math.cos(a) * dist, ty + Math.sin(a) * dist * 0.65 - bp * 6, (2.8 - bp * 1.4), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 3. Impact spark burst directly on the target player
  if (p >= 0.24 && p <= 0.88) {
    const ip = (p - 0.24) / 0.64;
    const iAlpha = Math.max(0, 1 - ip);
    ctx.save();
    ctx.globalAlpha = iAlpha;
    if (isHit) {
      // Soft hit flash ring
      ctx.strokeStyle = palette.main;
      ctx.lineWidth = (isBoss ? 3.2 : 2.1) * (1 - ip * 0.6);
      ctx.beginPath();
      ctx.arc(tx, ty, (isBoss ? 8 : 5) + ip * (isBoss ? 22 : 14), 0, Math.PI * 2);
      ctx.stroke();

      // Radiating impact sparks
      const sparks = isBoss ? 7 : 5;
      for (let si = 0; si < sparks; si++) {
        const sa = ang + ((si - (sparks - 1) / 2) * 0.52);
        const r1 = 3 + ip * 7;
        const r2 = r1 + (isBoss ? 11 : 7) * (1 - ip * 0.4);
        ctx.strokeStyle = si % 2 === 0 ? palette.core : palette.edge;
        ctx.lineWidth = isBoss ? 2.1 : 1.5;
        ctx.beginPath();
        ctx.moveTo(tx + Math.cos(sa) * r1, ty + Math.sin(sa) * r1);
        ctx.lineTo(tx + Math.cos(sa) * r2, ty + Math.sin(sa) * r2);
        ctx.stroke();
      }
    } else {
      // Subtle dodge/decoy puff ring
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.7)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(tx, ty, 5 + ip * 11, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();
}

function getUpgradeAuraColor(upgrade: number): string | null {
  if (upgrade >= 12) return 'rgba(249, 115, 22, 0.75)';
  if (upgrade >= 8) return 'rgba(250, 204, 21, 0.65)';
  if (upgrade >= 4) return 'rgba(56, 189, 248, 0.55)';
  return null;
}

const tintedHeadCache = new Map<string, HTMLCanvasElement | null>();

function getTintedHeadImage(
  img: HTMLImageElement,
  iconId: number,
  aura: 'gold' | 'red',
): HTMLImageElement | HTMLCanvasElement {
  const key = `${iconId}_${aura}`;
  if (tintedHeadCache.has(key)) {
    return tintedHeadCache.get(key) ?? img;
  }
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (w <= 0 || h <= 0) return img;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d');
    if (!c) return img;
    c.drawImage(img, 0, 0);
    const id = c.getImageData(0, 0, w, h);
    const d = id.data;
    const origAlpha = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      origAlpha[i] = d[i * 4 + 3];
    }
    const isTransparent = (px: number, py: number) =>
      px < 0 || px >= w || py < 0 || py >= h || origAlpha[py * w + px] < 100;

    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const idx = (py * w + px) * 4;
        const a = d[idx + 3];
        if (a < 100) continue;
        const r = d[idx];
        const g = d[idx + 1];
        const b = d[idx + 2];

        // Preserve warm peach face skin tones
        if (r > 165 && g > 105 && b > 55 && r - b > 32 && r >= g && g >= b) {
          continue;
        }
        // Preserve bright white eye highlights / sclera
        if (r > 218 && g > 218 && b > 218) {
          continue;
        }
        // Preserve crisp 1px outer silhouette outline (dark pixel touching transparency)
        const isDark = r < 48 && g < 48 && b < 48;
        if (
          isDark &&
          (isTransparent(px - 1, py) ||
            isTransparent(px + 1, py) ||
            isTransparent(px, py - 1) ||
            isTransparent(px, py + 1))
        ) {
          continue;
        }
        // Recolor hair / crown pixels while preserving shading depth
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        if (aura === 'gold') {
          d[idx] = Math.min(255, Math.round(188 + lum * 67));
          d[idx + 1] = Math.min(255, Math.round(138 + lum * 110));
          d[idx + 2] = Math.round(12 + lum * 52);
        } else {
          d[idx] = Math.min(255, Math.round(182 + lum * 73));
          d[idx + 1] = Math.round(16 + lum * 52);
          d[idx + 2] = Math.round(16 + lum * 36);
        }
      }
    }
    c.putImageData(id, 0, 0);
    if (tintedHeadCache.size >= 64) {
      const firstKey = tintedHeadCache.keys().next().value;
      if (firstKey !== undefined) tintedHeadCache.delete(firstKey);
    }
    tintedHeadCache.set(key, canvas);
    return canvas;
  } catch {
    tintedHeadCache.set(key, null);
    return img;
  }
}

const maskOverlayCache = new Map<number, HTMLCanvasElement | null>();

function getCutoutMaskImage(img: HTMLImageElement, iconId: number): HTMLImageElement | HTMLCanvasElement {
  if (maskOverlayCache.has(iconId)) {
    return maskOverlayCache.get(iconId) ?? img;
  }
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) return img;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d');
    if (!c) {
      maskOverlayCache.set(iconId, null);
      return img;
    }
    c.drawImage(img, 0, 0);
    const id = c.getImageData(0, 0, w, h);
    const d = id.data;
    // Punch out bright white eye slits in mask icons (1208/1209) so the player's own eyes show through
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 20) continue;
      if (d[i] > 195 && d[i + 1] > 195 && d[i + 2] > 195) {
        d[i + 3] = 0;
      }
    }
    c.putImageData(id, 0, 0);
    if (maskOverlayCache.size >= 64) {
      const firstKey = maskOverlayCache.keys().next().value;
      if (firstKey !== undefined) maskOverlayCache.delete(firstKey);
    }
    maskOverlayCache.set(iconId, canvas);
    return canvas;
  } catch {
    maskOverlayCache.set(iconId, null);
    return img;
  }
}

function drawBossSlayerAura(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  time: number,
  aura: 'gold' | 'red',
  layer: 'back' | 'front',
): void {
  const isRed = aura === 'red';
  const t = time * 0.001;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  if (layer === 'back') {
    const pulse = 0.5 + 0.5 * Math.sin(t * (isRed ? 5.2 : 3.6));

    // 1. Sleek rotating segmented ground seal arcs (replaces clunky solid ovals)
    const arcCount = isRed ? 3 : 2;
    for (let r = 0; r < arcCount; r++) {
      const rx = (isRed ? 22 : 17) - r * 3.5 + pulse * 1.8;
      const ry = rx * 0.3;
      const rot = t * (r % 2 === 0 ? 1.8 : -1.4) * (isRed ? 1.25 : 0.9) + r * 2.1;
      ctx.lineCap = 'round';
      ctx.lineWidth = r === 0 ? (isRed ? 2.0 : 1.5) : 1.3;
      ctx.strokeStyle = r === 0 ? (isRed ? '#ef4444' : '#facc15') : isRed ? '#fb923c' : '#fef08a';
      ctx.globalAlpha = (r === 0 ? 0.65 : 0.5) + pulse * 0.18;
      for (let seg = 0; seg < 2; seg++) {
        const a0 = rot + seg * Math.PI;
        ctx.beginPath();
        ctx.ellipse(x, y + 0.5, rx, ry, 0, a0, a0 + Math.PI * 0.62);
        ctx.stroke();
      }
    }

    if (isRed) {
      // Subtle rhythmic pulse ring expanding outward on ground for Lv.99
      const wave = (t * 0.9) % 1;
      ctx.globalAlpha = (1 - wave) * 0.42;
      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(x, y + 0.5, 16 + wave * 24, 5 + wave * 7.2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 2. Soft luminous atmospheric silhouette halo (no jagged triangles)
    const auraR = (isRed ? 34 : 26) + pulse * 3;
    const haloGrad = ctx.createRadialGradient(x, y - 20, 4, x, y - 20, auraR);
    if (isRed) {
      haloGrad.addColorStop(0, 'rgba(254, 215, 170, 0.36)');
      haloGrad.addColorStop(0.42, 'rgba(239, 68, 68, 0.28)');
      haloGrad.addColorStop(0.75, 'rgba(185, 28, 28, 0.10)');
      haloGrad.addColorStop(1, 'rgba(185, 28, 28, 0)');
    } else {
      haloGrad.addColorStop(0, 'rgba(254, 249, 195, 0.32)');
      haloGrad.addColorStop(0.48, 'rgba(250, 204, 21, 0.18)');
      haloGrad.addColorStop(1, 'rgba(234, 179, 8, 0)');
    }
    ctx.globalAlpha = 0.85 + pulse * 0.15;
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.ellipse(x, y - 20, auraR * 0.72, auraR, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3. Flowing upward chakra / ki ribbons behind character (smooth S-curves)
    const ribbonCount = isRed ? 6 : 4;
    ctx.lineCap = 'round';
    for (let i = 0; i < ribbonCount; i++) {
      const rp = ((t * (isRed ? 1.15 : 0.85) + i / ribbonCount) % 1 + 1) % 1;
      const side = i % 2 === 0 ? -1 : 1;
      const baseSpread = (isRed ? 13 : 10) + (i % 3) * 2.5;
      const bx = x + side * baseSpread * (1 - rp * 0.35);
      const by = y - 2 - rp * (isRed ? 34 : 26);
      const hLen = isRed ? 16 : 12;
      const sway = Math.sin(t * 6 + i * 1.9) * 4.5;
      const ribGrad = ctx.createLinearGradient(bx, by, bx + sway * 0.6, by - hLen);
      ribGrad.addColorStop(0, 'rgba(0,0,0,0)');
      ribGrad.addColorStop(0.45, isRed ? 'rgba(248, 113, 113, 0.78)' : 'rgba(253, 224, 71, 0.65)');
      ribGrad.addColorStop(1, 'rgba(255, 255, 240, 0)');
      ctx.globalAlpha = Math.sin(rp * Math.PI) * (isRed ? 0.9 : 0.72);
      ctx.strokeStyle = ribGrad;
      ctx.lineWidth = isRed ? 2.1 : 1.6;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + sway, by - hLen * 0.55, bx + sway * 0.4, by - hLen);
      ctx.stroke();
    }
  } else {
    // Front delicate helical sparkles & 4-point star gleams
    const sparkCount = isRed ? 9 : 5;
    for (let i = 0; i < sparkCount; i++) {
      const speed = isRed ? 1.25 + (i % 3) * 0.25 : 0.85 + (i % 2) * 0.2;
      const p = ((t * speed + i * 0.41) % 1 + 1) % 1;
      const angle = p * Math.PI * 2.4 + i * 1.5;
      const radiusX = (isRed ? 16 : 12) * (1 - p * 0.3);
      // Only draw sparkles passing in front or rising softly around the silhouette
      const sx = x + Math.cos(angle) * radiusX;
      const sy = y - 4 - p * (isRed ? 44 : 34);
      const fade = Math.sin(p * Math.PI);
      const sz = (isRed ? 2.9 : 2.1) * fade;
      ctx.globalAlpha = fade * (isRed ? 0.92 : 0.75);
      ctx.fillStyle = isRed
        ? i % 3 === 0 ? '#fef9c3' : i % 2 === 0 ? '#fca5a5' : '#fb923c'
        : i % 2 === 0 ? '#ffffff' : '#fde047';

      if (i % 2 === 0) {
        // Crisp 4-point anime star gleam
        ctx.beginPath();
        ctx.moveTo(sx, sy - sz);
        ctx.lineTo(sx + sz * 0.3, sy - sz * 0.3);
        ctx.lineTo(sx + sz, sy);
        ctx.lineTo(sx + sz * 0.3, sy + sz * 0.3);
        ctx.lineTo(sx, sy + sz);
        ctx.lineTo(sx - sz * 0.3, sy + sz * 0.3);
        ctx.lineTo(sx - sz, sy);
        ctx.lineTo(sx - sz * 0.3, sy - sz * 0.3);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(0.5, sz * 0.55), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

// Exact port of unity/Char.cs SmallImage.drawSmallImage for weapon (behind) + head + leg + body
function drawPartAssembly(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: number,
  cf: number,
  headPartId: number,
  bodyPartId: number,
  legPartId: number,
  weaponPartId = 0,
  weaponUpgrade = 0,
  time = 0,
  bossAura: 'gold' | 'red' | null = null,
  maskIconId = 0,
  hideLegs = false,
): boolean {
  const headPart = getPartDef(headPartId);
  const bodyPart = getPartDef(bodyPartId);
  const legPart = hideLegs ? null : getPartDef(legPartId);
  if (!headPart || !bodyPart || (!hideLegs && !legPart)) return false;

  const frame = CHAR_INFO[Math.max(0, Math.min(CHAR_INFO.length - 1, cf))];
  const weaponPart = weaponPartId > 0 ? getPartDef(weaponPartId) : null;

  // 1. Official back-holstered weapon (slot 3) drawn BEHIND the character (unity/Char.cs line 5895/6246)
  if (weaponPart && frame[3]) {
    const ci = frame[3];
    const pIdx = ci[0];
    const pi = pIdx > 0 ? weaponPart.pi[pIdx] : null;
    if (pi && pi.id > 0) {
      const img = getPartImage(pi.id);
      if (img) {
        const w = Math.max(1, Math.round(img.naturalWidth / 2));
        const h = Math.max(1, Math.round(img.naturalHeight / 2));
        const auraColor = getUpgradeAuraColor(weaponUpgrade);
        const pulse = auraColor ? 0.5 + 0.3 * Math.sin(time * 0.008) : 0;

        ctx.save();
        ctx.imageSmoothingEnabled = false;
        if (auraColor) {
          // Lightweight additive glow ring avoids heavy shadowBlur artifacts on mobile Safari
          ctx.globalAlpha = pulse * 0.45;
          ctx.fillStyle = auraColor;
          ctx.beginPath();
          ctx.arc(Math.round(dir >= 0 ? x + ci[1] : x - ci[1]), Math.round(y - ci[2] - 8), weaponUpgrade >= 12 ? 11 : 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        if (dir >= 0) {
          const dx = x + ci[1] + pi.dx;
          const dy = y - ci[2] + pi.dy;
          ctx.drawImage(img, Math.round(dx), Math.round(dy), w, h);
        } else {
          const anchorX = x - ci[1] - pi.dx;
          const anchorY = y - ci[2] + pi.dy;
          ctx.translate(Math.round(anchorX), Math.round(anchorY));
          ctx.scale(-1, 1);
          ctx.drawImage(img, 0, 0, w, h);
        }
        ctx.restore();
      }
    }
  }

  // 2. Exact official draw order from unity/Char.cs & unity/Npc.cs: head (0), leg (1), body (2)
  // Skip leg layer (slot 1) when mounted so standing legs never poke through the bike.
  const layers: Array<{ slot: number; part: typeof headPart }> = [
    { slot: 0, part: headPart },
    ...(!hideLegs && legPart ? [{ slot: 1, part: legPart }] : []),
    { slot: 2, part: bodyPart },
  ];

  let drewAny = false;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (const { slot, part } of layers) {
    const ci = frame[slot];
    const pIdx = ci[0];
    let pi = part.pi[pIdx];
    if (!pi || pi.id <= 0) {
      pi = part.pi[1] ?? part.pi.find((item) => item && item.id > 0) ?? part.pi[0];
    }
    if (!pi || pi.id <= 0) continue;
    const rawImg = getPartImage(pi.id);
    if (!rawImg) continue;
    const img: HTMLImageElement | HTMLCanvasElement =
      slot === 0 && bossAura ? getTintedHeadImage(rawImg, pi.id, bossAura) : rawImg;

    // public/assets/parts/*.png are x2 sprites -> divide by 2 to match x1 CharInfo offsets!
    const w = Math.max(1, Math.round(rawImg.naturalWidth / 2));
    const h = Math.max(1, Math.round(rawImg.naturalHeight / 2));

    const rawMaskImg = slot === 0 && maskIconId > 0 ? getImage(getIconUrl(maskIconId)) : null;
    const maskImg = rawMaskImg ? getCutoutMaskImage(rawMaskImg, maskIconId) : null;
    const maskW = 12;
    const maskH = 8;
    const maskLocalX = Math.round(w - 13.6);
    const maskLocalY = Math.round(h - 10.8);

    if (dir >= 0) {
      const dx = Math.round(x + ci[1] + pi.dx);
      const dy = Math.round(y - ci[2] + pi.dy);
      ctx.drawImage(img, dx, dy, w, h);
      if (maskImg) {
        ctx.drawImage(maskImg, dx + maskLocalX, dy + maskLocalY, maskW, maskH);
      }
    } else {
      // Exact mirror of unity/Char.cs transform=2, anchor=24 (TOP|RIGHT)
      const anchorX = Math.round(x - ci[1] - pi.dx);
      const anchorY = Math.round(y - ci[2] + pi.dy);
      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0, w, h);
      if (maskImg) {
        ctx.drawImage(maskImg, maskLocalX, maskLocalY, maskW, maskH);
      }
      ctx.restore();
    }
    drewAny = true;
  }
  ctx.restore();

  return drewAny;
}

interface MotoTrailNode {
  x: number;
  y: number;
  born: number;
  life: number;
  width: number;
  power: number;
  dir: number;
}

interface MotoFireParticle {
  kind: 'flame' | 'spark' | 'ring' | 'smoke';
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  size: number;
  front: boolean;
  alpha: number;
  hue: 'fire' | 'nitro' | 'ember';
  groundY: number;
}

interface MotoGroundFlame {
  x: number;
  y: number;
  born: number;
  life: number;
  width: number;
  dir: number;
  alpha: number;
}

interface MotoPlayerTrack {
  nodes: MotoTrailNode[];
  lastEmitAt: number;
  lastGroundAt: number;
  lastBackfireAt: number;
  prevSpeed: number;
  prevX: number;
  prevY: number;
  dir: number;
  alpha: number;
}

const motoTracks = new Map<string, MotoPlayerTrack>();
let motoParticles: MotoFireParticle[] = [];
let motoGroundFlames: MotoGroundFlame[] = [];
let motoLastMapId = -1;
let motoLastTime = 0;
let motoDtMs = 16;

function updateMotoTrailClock(mapId: number, time: number): void {
  if (mapId !== motoLastMapId || time < motoLastTime - 200 || time - motoLastTime > 1200) {
    motoTracks.clear();
    motoParticles = [];
    motoGroundFlames = [];
    motoLastMapId = mapId;
    motoDtMs = 16;
  } else {
    motoDtMs = Math.max(1, Math.min(50, time - motoLastTime));
  }
  motoLastTime = time;
}

function getMotoKinematics(
  vx: number,
  vy: number,
  state: PublicPlayerState['state'],
  time: number,
): { moving: boolean; speedNorm: number; tilt: number; rumble: number } {
  const absVx = Math.abs(vx);
  const moving = state === 'run' || absVx > 22;
  const speedNorm = Math.min(1, absVx / 245);
  const tilt =
    vy < -50
      ? -0.155
      : vy > 95
        ? 0.045
        : moving
          ? -0.042 - speedNorm * 0.032
          : 0;
  const rumble = Math.sin(time * (moving ? 0.068 : 0.028)) * (moving ? 0.55 + speedNorm * 0.35 : 0.22);
  return { moving, speedNorm, tilt, rumble };
}

function getMotoExhaustTipWorld(
  x: number,
  y: number,
  dir: number,
  tilt: number,
  rumble: number,
): { ex: number; ey: number; angle: number } {
  // Local nozzle tip of the upswept Kawasaki carbon muffler
  const lx = -19.8;
  const ly = -12.6;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const rx = lx * cos - ly * sin;
  const ry = lx * sin + ly * cos;
  const sign = dir >= 0 ? 1 : -1;
  return {
    ex: x + rx * sign,
    ey: y + rumble + ry,
    // Flame blasts slightly downward-back following the angled exhaust canister
    angle: sign >= 0 ? Math.PI - 0.16 + tilt : 0.16 - tilt,
  };
}

function spawnMotoParticle(p: MotoFireParticle): void {
  if (motoParticles.length >= 260) {
    motoParticles.shift();
  }
  motoParticles.push(p);
}

function updateAndEmitMotoTrails(
  players: PublicPlayerState[],
  selfId: string,
  time: number,
  nowEpoch: number,
): void {
  const aliveIds = new Set<string>();
  const dt = motoDtMs / 1000;

  for (const pl of players) {
    const isDead = pl.hp <= 0 || pl.state === 'dead';
    const isMounted = !isDead && pl.mountTemplateId != null;
    if (!isMounted) continue;

    aliveIds.add(pl.id);
    const isStealthed = Boolean(pl.stealthUntil && pl.stealthUntil > nowEpoch);
    const alpha = isStealthed ? (pl.id === selfId ? 0.5 : 0.2) : 1;
    const { moving, speedNorm, tilt, rumble } = getMotoKinematics(pl.vx, pl.vy, pl.state, time);
    const dir = pl.dir >= 0 ? 1 : -1;
    const { ex, ey } = getMotoExhaustTipWorld(pl.x, pl.y, dir, tilt, rumble);

    let track = motoTracks.get(pl.id);
    if (!track) {
      track = {
        nodes: [],
        lastEmitAt: 0,
        lastGroundAt: 0,
        lastBackfireAt: 0,
        prevSpeed: Math.abs(pl.vx),
        prevX: pl.x,
        prevY: pl.y,
        dir,
        alpha,
      };
      motoTracks.set(pl.id, track);
    }

    // Clear ribbon on teleport / respawn jump
    if (Math.hypot(pl.x - track.prevX, pl.y - track.prevY) > 140) {
      track.nodes = [];
    }

    track.alpha = alpha;
    track.dir = dir;

    const absVx = Math.abs(pl.vx);
    const accelJump = absVx - track.prevSpeed > 55 || (pl.vy < -110 && time - track.lastBackfireAt > 420);
    const onGroundLike = Math.abs(pl.vy) < 40 && pl.state !== 'jump' && pl.state !== 'fall';

    // Record world-space ribbon nodes continuously when riding or pulsing subtly when idle
    const emitGap = moving ? 14 : 46;
    if (time - track.lastEmitAt >= emitGap) {
      track.lastEmitAt = time;
      const jitterY = moving ? (Math.random() - 0.5) * 1.4 : (Math.random() - 0.5) * 0.6;
      track.nodes.push({
        x: ex,
        y: ey + jitterY,
        born: time,
        life: moving ? 380 + speedNorm * 140 : 170,
        width: moving ? 4.4 + speedNorm * 3.8 : 2.3,
        power: moving ? 0.65 + speedNorm * 0.35 : 0.32,
        dir,
      });
      if (track.nodes.length > 34) {
        track.nodes.shift();
      }

      // Billowing flame puffs peeling off exhaust tip
      if (moving) {
        const puffCount = speedNorm > 0.55 ? 2 : 1;
        for (let i = 0; i < puffCount; i++) {
          spawnMotoParticle({
            kind: 'flame',
            x: ex - dir * (2 + Math.random() * 6),
            y: ey + (Math.random() - 0.5) * 2.5,
            vx: -dir * (38 + Math.random() * 58 + speedNorm * 35),
            vy: -14 - Math.random() * 24,
            born: time,
            life: 240 + Math.random() * 210,
            size: 4.0 + Math.random() * 3.8 + speedNorm * 2.5,
            front: false,
            alpha,
            hue: i === 1 && speedNorm > 0.72 && Math.random() < 0.24 ? 'nitro' : 'fire',
            groundY: pl.y,
          });
        }

        // Faint dark smoke curl rising above flames for realistic fiery contrast
        if (Math.random() < 0.38) {
          spawnMotoParticle({
            kind: 'smoke',
            x: ex - dir * (6 + Math.random() * 8),
            y: ey - 2,
            vx: -dir * (20 + Math.random() * 25),
            vy: -22 - Math.random() * 18,
            born: time,
            life: 400 + Math.random() * 260,
            size: 4.5 + Math.random() * 4.5,
            front: false,
            alpha: alpha * 0.48,
            hue: 'fire',
            groundY: pl.y,
          });
        }

        // Whipping molten sparks/embers from exhaust & rear tire
        if (Math.random() < 0.78) {
          spawnMotoParticle({
            kind: 'spark',
            x: ex - dir * 2,
            y: ey + (Math.random() - 0.5) * 3,
            vx: -dir * (85 + Math.random() * 105 + speedNorm * 40),
            vy: -38 + Math.random() * 58,
            born: time,
            life: 260 + Math.random() * 260,
            size: 1.5 + Math.random() * 1.4,
            front: Math.random() < 0.35,
            alpha,
            hue: Math.random() < 0.16 ? 'nitro' : 'ember',
            groundY: pl.y,
          });
        }
      } else if (Math.random() < 0.42) {
        // Menacing idle heat ember rising from the exhaust
        spawnMotoParticle({
          kind: 'spark',
          x: ex - dir * 2,
          y: ey + (Math.random() - 0.5) * 1.6,
          vx: -dir * (16 + Math.random() * 22),
          vy: -22 - Math.random() * 20,
          born: time,
          life: 260 + Math.random() * 180,
          size: 1.1 + Math.random() * 0.9,
          front: false,
          alpha: alpha * 0.85,
          hue: 'ember',
          groundY: pl.y,
        });
      }
    }

    // Backfire shockwave ring & spark burst on hard acceleration / launch / periodic redline pop
    if (
      (accelJump || (moving && speedNorm > 0.78 && time - track.lastBackfireAt > 620 + Math.random() * 350)) &&
      time - track.lastBackfireAt > 260
    ) {
      track.lastBackfireAt = time;
      spawnMotoParticle({
        kind: 'ring',
        x: ex - dir * 3,
        y: ey,
        vx: -dir * 26,
        vy: -2,
        born: time,
        life: 260,
        size: 3.5,
        front: true,
        alpha,
        hue: Math.random() < 0.32 ? 'nitro' : 'fire',
        groundY: pl.y,
      });
      for (let k = 0; k < 5; k++) {
        spawnMotoParticle({
          kind: 'spark',
          x: ex - dir * 2,
          y: ey,
          vx: -dir * (95 + Math.random() * 120),
          vy: -55 + Math.random() * 90,
          born: time,
          life: 260 + Math.random() * 200,
          size: 1.6 + Math.random() * 1.5,
          front: k % 2 === 0,
          alpha,
          hue: k === 0 ? 'nitro' : 'ember',
          groundY: pl.y,
        });
      }
    }

    // Blazing ground tire scorch trail when speeding on the ground!
    if (moving && onGroundLike && time - track.lastGroundAt >= 26) {
      track.lastGroundAt = time;
      motoGroundFlames.push({
        x: pl.x - dir * 15,
        y: pl.y,
        born: time,
        life: 320 + speedNorm * 220,
        width: 11 + speedNorm * 9,
        dir,
        alpha,
      });
      if (motoGroundFlames.length > 75) {
        motoGroundFlames.shift();
      }
      // Hot friction spark kicking off the rear tire contact patch
      if (Math.random() < 0.65) {
        spawnMotoParticle({
          kind: 'spark',
          x: pl.x - dir * 16,
          y: pl.y - 1,
          vx: -dir * (65 + Math.random() * 85),
          vy: -25 - Math.random() * 48,
          born: time,
          life: 220 + Math.random() * 180,
          size: 1.3 + Math.random() * 1.2,
          front: true,
          alpha,
          hue: 'ember',
          groundY: pl.y,
        });
      }
    }

    // Trim expired ribbon nodes
    while (track.nodes.length > 0 && time - track.nodes[0].born > track.nodes[0].life) {
      track.nodes.shift();
    }

    track.prevSpeed = absVx;
    track.prevX = pl.x;
    track.prevY = pl.y;
  }

  // Prune tracks that faded out completely
  for (const [id, track] of motoTracks.entries()) {
    while (track.nodes.length > 0 && time - track.nodes[0].born > track.nodes[0].life) {
      track.nodes.shift();
    }
    if (!aliveIds.has(id) && track.nodes.length === 0) {
      motoTracks.delete(id);
    }
  }

  // Update world-space particles
  for (let i = motoParticles.length - 1; i >= 0; i--) {
    const pt = motoParticles[i];
    if (time - pt.born >= pt.life) {
      motoParticles.splice(i, 1);
      continue;
    }
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    if (pt.kind === 'spark') {
      pt.vy += 170 * dt;
      pt.vx *= Math.pow(0.28, dt);
      if (pt.y > pt.groundY && pt.vy > 0) {
        pt.y = pt.groundY;
        pt.vy = -pt.vy * 0.42;
      }
    } else if (pt.kind === 'flame') {
      pt.vx *= Math.pow(0.18, dt);
      pt.vy -= 26 * dt;
    } else if (pt.kind === 'smoke') {
      pt.vx *= Math.pow(0.25, dt);
      pt.vy -= 14 * dt;
    }
  }

  // Prune expired ground fire strips
  for (let i = motoGroundFlames.length - 1; i >= 0; i--) {
    if (time - motoGroundFlames[i].born >= motoGroundFlames[i].life) {
      motoGroundFlames.splice(i, 1);
    }
  }
}

function drawMotoRibbonPass(
  ctx: CanvasRenderingContext2D,
  nodes: MotoTrailNode[],
  time: number,
  alpha: number,
): void {
  if (nodes.length < 2) return;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1];
    const b = nodes[i];
    if (Math.hypot(b.x - a.x, b.y - a.y) > 95) continue;

    const ageA = Math.max(0, Math.min(1, (time - a.born) / a.life));
    const ageB = Math.max(0, Math.min(1, (time - b.born) / b.life));
    const keep = 1 - (ageA + ageB) * 0.5;
    if (keep <= 0.02) continue;

    // Organic flame wave undulation along the ribbon tail
    const waveA = Math.sin(time * 0.032 + i * 0.85) * (1.8 * ageA);
    const waveB = Math.sin(time * 0.032 + (i + 1) * 0.85) * (1.8 * ageB);
    const riseA = -ageA * 4.5;
    const riseB = -ageB * 4.5;

    const x1 = a.x;
    const y1 = a.y + waveA + riseA;
    const x2 = b.x;
    const y2 = b.y + waveB + riseB;
    const w = Math.max(0.8, ((a.width + b.width) * 0.5) * (0.28 + keep * 0.92));

    // Outer crimson-red roaring inferno ribbon
    ctx.strokeStyle = `rgba(220, 38, 38, ${0.58 * keep * alpha})`;
    ctx.lineWidth = w * 1.95;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Mid blazing orange flame layer
    ctx.strokeStyle = `rgba(249, 115, 22, ${0.72 * keep * alpha})`;
    ctx.lineWidth = w * 1.25;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Inner incandescent yellow-gold stream
    ctx.strokeStyle = `rgba(253, 224, 71, ${0.86 * keep * keep * alpha})`;
    ctx.lineWidth = w * 0.62;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // White-hot Kawasaki core right out of the pipe
    if (keep > 0.55) {
      ctx.strokeStyle = `rgba(255, 255, 240, ${0.9 * (keep - 0.55) * 2.1 * alpha})`;
      ctx.lineWidth = Math.max(0.9, w * 0.28);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawMotoParticle(ctx: CanvasRenderingContext2D, pt: MotoFireParticle, time: number): void {
  const p = Math.max(0, Math.min(1, (time - pt.born) / pt.life));
  const fade = 1 - p;

  if (pt.kind === 'smoke') {
    const r = pt.size * (0.7 + p * 1.15);
    ctx.save();
    ctx.fillStyle = `rgba(15, 23, 42, ${fade * pt.alpha * 0.42})`;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  if (pt.kind === 'flame') {
    const r = pt.size * (0.72 + p * 0.85) * (1 - p * 0.35);
    const g = ctx.createRadialGradient(pt.x, pt.y, 0.2, pt.x, pt.y, Math.max(1, r));
    if (pt.hue === 'nitro') {
      g.addColorStop(0, `rgba(236, 253, 245, ${fade * 0.9 * pt.alpha})`);
      g.addColorStop(0.35, `rgba(74, 222, 128, ${fade * 0.78 * pt.alpha})`);
      g.addColorStop(0.75, `rgba(14, 165, 233, ${fade * 0.45 * pt.alpha})`);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else {
      g.addColorStop(0, `rgba(255, 251, 225, ${fade * 0.88 * pt.alpha})`);
      g.addColorStop(0.32, `rgba(251, 191, 36, ${fade * 0.76 * pt.alpha})`);
      g.addColorStop(0.68, `rgba(249, 115, 22, ${fade * 0.52 * pt.alpha})`);
      g.addColorStop(1, 'rgba(220, 38, 38, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(1, r), 0, Math.PI * 2);
    ctx.fill();
  } else if (pt.kind === 'spark') {
    const tailX = pt.x - pt.vx * 0.042;
    const tailY = pt.y - pt.vy * 0.042;
    ctx.strokeStyle =
      pt.hue === 'nitro'
        ? `rgba(134, 239, 172, ${fade * pt.alpha})`
        : `rgba(254, 215, 170, ${fade * pt.alpha})`;
    ctx.lineWidth = Math.max(0.8, pt.size * fade);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    ctx.fillStyle = `rgba(255, 255, 240, ${fade * pt.alpha})`;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(0.6, pt.size * 0.48), 0, Math.PI * 2);
    ctx.fill();
  } else if (pt.kind === 'ring') {
    const rx = (pt.size + p * 8.5) * 0.52;
    const ry = pt.size + p * 10.5;
    ctx.strokeStyle =
      pt.hue === 'nitro'
        ? `rgba(74, 222, 128, ${fade * 0.85 * pt.alpha})`
        : `rgba(253, 224, 71, ${fade * 0.88 * pt.alpha})`;
    ctx.lineWidth = Math.max(0.8, 2.4 * fade);
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawMotoWorldTrails(
  ctx: CanvasRenderingContext2D,
  players: PublicPlayerState[],
  selfId: string,
  time: number,
  nowEpoch: number,
): void {
  updateAndEmitMotoTrails(players, selfId, time, nowEpoch);

  // 1. Scorching ground fire patches behind the rear wheel
  if (motoGroundFlames.length > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const gf of motoGroundFlames) {
      const p = Math.max(0, Math.min(1, (time - gf.born) / gf.life));
      const keep = 1 - p;
      const flicker = 0.8 + 0.3 * Math.sin(time * 0.055 + gf.x * 0.3);
      const hw = gf.width * 0.5 * (0.65 + keep * 0.55);

      const g = ctx.createRadialGradient(gf.x, gf.y - 1, 0.5, gf.x, gf.y - 1, Math.max(2, hw));
      g.addColorStop(0, `rgba(254, 240, 138, ${0.65 * keep * gf.alpha})`);
      g.addColorStop(0.45, `rgba(249, 115, 22, ${0.52 * keep * gf.alpha})`);
      g.addColorStop(1, 'rgba(220, 38, 38, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(gf.x, gf.y - 0.5, hw, 2.6 + keep * 1.8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Sharp dancing ground flame licks
      const fh = (3.4 + 4.8 * keep) * flicker;
      ctx.fillStyle = `rgba(249, 115, 22, ${0.72 * keep * gf.alpha})`;
      ctx.beginPath();
      ctx.moveTo(gf.x - hw * 0.45, gf.y);
      ctx.lineTo(gf.x - gf.dir * 2.4, gf.y - fh);
      ctx.lineTo(gf.x + hw * 0.25, gf.y);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = `rgba(254, 249, 195, ${0.7 * keep * keep * gf.alpha})`;
      ctx.beginPath();
      ctx.moveTo(gf.x - hw * 0.22, gf.y);
      ctx.lineTo(gf.x - gf.dir * 1.2, gf.y - fh * 0.58);
      ctx.lineTo(gf.x + hw * 0.12, gf.y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 2. Smoke layer behind ribbons for punchy silhouette contrast
  for (const pt of motoParticles) {
    if (pt.kind === 'smoke') drawMotoParticle(ctx, pt, time);
  }

  // 3. Long sweeping world-space blazing exhaust flame ribbons
  for (const track of motoTracks.values()) {
    drawMotoRibbonPass(ctx, track.nodes, time, track.alpha);
  }

  // 4. Back-layer flame puffs & sparks
  for (const pt of motoParticles) {
    if (!pt.front && pt.kind !== 'smoke') drawMotoParticle(ctx, pt, time);
  }
}

function drawMotoFrontEmbers(ctx: CanvasRenderingContext2D, time: number): void {
  for (const pt of motoParticles) {
    if (pt.front) drawMotoParticle(ctx, pt, time);
  }
}

function drawMotoWheel(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  spin: number,
  speedNorm: number,
  isRear: boolean,
): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Subtle blazing orange heat glow behind rear wheel when ripping at high speed
  if (isRear && speedNorm > 0.25) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const heatGrad = ctx.createRadialGradient(-2, 1, radius * 0.4, -2, 1, radius + 4.5 * speedNorm);
    heatGrad.addColorStop(0, `rgba(249, 115, 22, ${0.38 * speedNorm})`);
    heatGrad.addColorStop(1, 'rgba(220, 38, 38, 0)');
    ctx.fillStyle = heatGrad;
    ctx.beginPath();
    ctx.arc(-2, 1, radius + 4.5 * speedNorm, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Rotating tire + forged Y-spokes + Kawasaki lime rim stripe
  ctx.save();
  ctx.rotate(spin);

  // Outer fat racing slick tire
  ctx.fillStyle = '#090d12';
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  // Tire sidewall highlight & micro tread notches
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.6, 0, Math.PI * 2);
  ctx.stroke();

  // Deep matte rim barrel
  const rimR = radius - 2.15;
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(0, 0, rimR, 0, Math.PI * 2);
  ctx.fill();

  // Signature Kawasaki Ninja Lime Green rim stripe (glows brighter at speed!)
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, rimR + 0.1, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = speedNorm > 0.3 ? '#86efac' : '#4ade80';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.arc(0, 0, rimR + 0.15, 0, Math.PI * 2);
  ctx.stroke();

  // Forged 5-spoke split Y-pattern
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.05;
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a - 0.18) * 1.6, Math.sin(a - 0.18) * 1.6);
    ctx.lineTo(Math.cos(a) * (rimR - 0.4), Math.sin(a) * (rimR - 0.4));
    ctx.moveTo(Math.cos(a + 0.18) * 1.6, Math.sin(a + 0.18) * 1.6);
    ctx.lineTo(Math.cos(a) * (rimR - 0.4), Math.sin(a) * (rimR - 0.4));
    ctx.stroke();
  }

  // Drilled floating steel brake rotor
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.arc(0, 0, 2.7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.6;
  ctx.setLineDash([1.1, 1.3]);
  ctx.beginPath();
  ctx.arc(0, 0, 2.7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Center axle cap with Kawasaki lime bolt ring
  ctx.fillStyle = '#39ff14';
  ctx.beginPath();
  ctx.arc(0, 0, 1.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(0, 0, 0.55, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Fixed high-speed lime neon rim motion arc (does not spin)
  if (speedNorm > 0.35) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(74, 222, 128, ${0.42 * speedNorm})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(0, 0, rimR + 0.15, Math.PI * 0.65, Math.PI * 1.45);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function drawMotoMount(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: number,
  vx: number,
  vy: number,
  state: PublicPlayerState['state'],
  time: number,
  isStealthed: boolean,
  isSelf: boolean,
): void {
  const { moving, speedNorm, tilt, rumble } = getMotoKinematics(vx, vy, state, time);
  const wheelSpin = x * 0.135 * (dir >= 0 ? 1 : -1) + (moving ? time * (0.018 + speedNorm * 0.01) : 0);

  ctx.save();
  if (isStealthed) {
    ctx.globalAlpha = isSelf ? 0.52 : 0.22;
  }

  // Aggressive speed wind streaks (cyan/lime + fiery ember slash)
  if (moving) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let s = 0; s < 4; s++) {
      const offset = (time * (0.22 + speedNorm * 0.09) + s * 13) % 34;
      const sx = x - dir * (22 + offset);
      const sy = y - 6 - s * 5.2 + Math.sin(time * 0.015 + s) * 1.2;
      const len = 12 + (s % 2) * 8 + speedNorm * 8;
      ctx.strokeStyle =
        s === 1
          ? `rgba(251, 146, 60, ${0.65 * (0.4 + speedNorm * 0.6)})`
          : s === 2
            ? `rgba(74, 222, 128, ${0.48 * (0.4 + speedNorm * 0.6)})`
            : `rgba(226, 232, 240, ${0.38 * (0.4 + speedNorm * 0.6)})`;
      ctx.lineWidth = s === 1 ? 1.5 : 1.05;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - dir * len, sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Dynamic underbody Kawasaki emerald + fiery exhaust ground bounce light
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const underGlow = ctx.createRadialGradient(x + dir * 2, y - 2, 1, x + dir * 2, y - 2, 22);
  underGlow.addColorStop(0, `rgba(57, 255, 20, ${moving ? 0.26 + speedNorm * 0.14 : 0.14})`);
  underGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = underGlow;
  ctx.beginPath();
  ctx.ellipse(x + dir * 2, y - 0.5, 22, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const tailGlowX = x - dir * 23;
  const firePulse = 0.8 + 0.2 * Math.sin(time * 0.075);
  const fireGround = ctx.createRadialGradient(tailGlowX, y - 1, 1, tailGlowX, y - 1, 18 * firePulse);
  fireGround.addColorStop(0, `rgba(251, 146, 60, ${(moving ? 0.34 : 0.16) * firePulse})`);
  fireGround.addColorStop(1, 'rgba(220, 38, 38, 0)');
  ctx.fillStyle = fireGround;
  ctx.beginPath();
  ctx.ellipse(tailGlowX, y - 0.5, 19, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Transform into bike local frame (facing +x, grounded at y = 0)
  ctx.translate(Math.round(x), Math.round(y + rumble));
  ctx.scale(dir >= 0 ? 1 : -1, 1);
  ctx.rotate(tilt);

  // 1. Rear & Front wide superbike wheels
  drawMotoWheel(ctx, -14.8, -7.8, 7.8, wheelSpin, speedNorm, true);
  drawMotoWheel(ctx, 15.6, -7.6, 7.6, wheelSpin, speedNorm, false);

  // 2. Multi-layer roaring Kawasaki exhaust afterburner jet
  const flameLen = moving
    ? 17 + speedNorm * 16 + Math.sin(time * 0.095) * 4.5
    : 5.5 + Math.sin(time * 0.045) * 1.8;
  const flameWave = Math.sin(time * 0.11) * 1.6;
  ctx.save();
  ctx.translate(-19.5, -12.6);
  ctx.rotate(0.16);
  ctx.globalCompositeOperation = 'lighter';

  // Radial nozzle bloom
  const nozzleBloom = ctx.createRadialGradient(0, 0, 0.5, 0, 0, moving ? 10 : 5);
  nozzleBloom.addColorStop(0, 'rgba(255, 251, 220, 0.9)');
  nozzleBloom.addColorStop(0.45, 'rgba(249, 115, 22, 0.55)');
  nozzleBloom.addColorStop(1, 'rgba(220, 38, 38, 0)');
  ctx.fillStyle = nozzleBloom;
  ctx.beginPath();
  ctx.arc(0, 0, moving ? 10 : 5, 0, Math.PI * 2);
  ctx.fill();

  // Outer crimson flame plume
  ctx.fillStyle = 'rgba(220, 38, 38, 0.85)';
  ctx.beginPath();
  ctx.moveTo(0, -3.2);
  ctx.lineTo(-flameLen * 0.55, -2.6 + flameWave * 0.5);
  ctx.lineTo(-flameLen * 1.12, flameWave);
  ctx.lineTo(-flameLen * 0.58, 2.5 + flameWave * 0.4);
  ctx.lineTo(0, 2.8);
  ctx.closePath();
  ctx.fill();

  // Mid blazing orange jet
  const midGrad = ctx.createLinearGradient(0, 0, -flameLen * 0.92, 0);
  midGrad.addColorStop(0, '#fef08a');
  midGrad.addColorStop(0.42, '#f97316');
  midGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
  ctx.fillStyle = midGrad;
  ctx.beginPath();
  ctx.moveTo(0, -2.4);
  ctx.lineTo(-flameLen * 0.92, flameWave * 0.65);
  ctx.lineTo(0, 2.2);
  ctx.closePath();
  ctx.fill();

  // Inner bright incandescent white-gold supersonic Mach core
  ctx.fillStyle = speedNorm > 0.72 && Math.sin(time * 0.08) > 0.3 ? '#86efac' : '#fffbeb';
  ctx.beginPath();
  ctx.moveTo(0, -1.5);
  ctx.lineTo(-flameLen * 0.46, flameWave * 0.25);
  ctx.lineTo(0, 1.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 3. Dark forged single-sided rear swingarm & gold mono-shock spring
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-14.8, -7.8);
  ctx.lineTo(-4.8, -9.8);
  ctx.stroke();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-13.8, -8.3);
  ctx.lineTo(-6.2, -9.8);
  ctx.stroke();
  // Rear coil shock
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-6.5, -10.2);
  ctx.lineTo(-9.2, -14.5);
  ctx.stroke();

  // 4. Supercharged Inline-4 engine core & belly pan
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(-5.8, -14.5);
  ctx.lineTo(6.8, -14.5);
  ctx.lineTo(8.5, -6.2);
  ctx.lineTo(-2.5, -5.8);
  ctx.lineTo(-6.5, -9.8);
  ctx.closePath();
  ctx.fill();

  // Metallic cylinder fins & brushed titanium housing
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.roundRect(-3.6, -13.1, 9.2, 5.2, 1.5);
  ctx.fill();
  ctx.fillStyle = '#64748b';
  ctx.fillRect(-2.6, -12.3, 7.2, 1.1);
  ctx.fillRect(-2.6, -10.5, 6.2, 1.0);
  // Copper/gold supercharger impeller accent
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(1.2, -9.6, 1.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.arc(1.0, -9.8, 0.55, 0, Math.PI * 2);
  ctx.fill();

  // 5. Heat-blued titanium exhaust header curving into angled carbon Akrapovič muffler
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(6.6, -7.2);
  ctx.lineTo(1.2, -6.0);
  ctx.lineTo(-5.6, -6.2);
  ctx.stroke();
  // Orange-hot collector tint + titanium blue/purple midpipe
  ctx.strokeStyle = moving ? '#fb923c' : '#a855f7';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(-5.6, -6.2);
  ctx.lineTo(-10.8, -8.2);
  ctx.stroke();
  ctx.strokeStyle = '#c084fc';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(-10.8, -8.2);
  ctx.lineTo(-13.4, -10.1);
  ctx.stroke();

  // Angled carbon-fiber muffler canister
  ctx.save();
  ctx.translate(-16.4, -11.3);
  ctx.rotate(0.24);
  ctx.fillStyle = '#111827';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.roundRect(-4.0, -2.0, 9.2, 4.1, 1.0);
  ctx.fill();
  ctx.stroke();
  // Titanium clamp band & sleek highlight
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(2.2, -2.0, 1.2, 4.1);
  ctx.fillStyle = '#334155';
  ctx.fillRect(-3.0, -1.2, 4.8, 0.9);
  // Glowing molten-hot exhaust exit bore
  ctx.fillStyle = moving ? '#fef08a' : '#f97316';
  ctx.beginPath();
  ctx.ellipse(-3.8, 0.05, 0.9, 1.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 6. Inverted Gold Öhlins Front Fork
  ctx.strokeStyle = '#ca8a04';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(15.4, -7.6);
  ctx.lineTo(10.0, -19.8);
  ctx.stroke();
  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(14.5, -8.4);
  ctx.lineTo(10.1, -18.4);
  ctx.stroke();
  // Fork lower axle shoe
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(14.0, -8.8, 2.8, 2.6);

  // 7. Iconic Kawasaki Ninja H2R Neon Lime Green Trellis Frame!
  ctx.strokeStyle = '#16a34a';
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-4.8, -13.6);
  ctx.lineTo(2.4, -17.0);
  ctx.lineTo(8.8, -15.4);
  ctx.moveTo(-4.6, -13.2);
  ctx.lineTo(3.4, -12.8);
  ctx.lineTo(8.8, -15.4);
  ctx.moveTo(-0.8, -15.5);
  ctx.lineTo(3.4, -12.8);
  ctx.moveTo(2.4, -17.0);
  ctx.lineTo(5.6, -13.9);
  ctx.stroke();

  ctx.strokeStyle = '#4ade80';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(-4.8, -13.6);
  ctx.lineTo(2.4, -17.0);
  ctx.lineTo(8.8, -15.4);
  ctx.moveTo(-0.8, -15.5);
  ctx.lineTo(3.4, -12.8);
  ctx.stroke();

  // 8. Razor-Sharp Upswept Wasp Tail & Glowing Crimson LED Slits
  ctx.fillStyle = '#0b1118';
  ctx.beginPath();
  ctx.moveTo(-21.6, -18.9);
  ctx.lineTo(-11.0, -16.2);
  ctx.lineTo(-7.2, -13.4);
  ctx.lineTo(-15.5, -14.8);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#22c55e';
  ctx.beginPath();
  ctx.moveTo(-21.8, -19.6);
  ctx.lineTo(-10.2, -16.6);
  ctx.lineTo(-11.2, -15.2);
  ctx.lineTo(-20.4, -17.9);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#86efac';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(-21.5, -19.5);
  ctx.lineTo(-10.8, -16.7);
  ctx.stroke();

  // Dual crimson LED tail light + rear brake glow
  ctx.fillStyle = '#ff1e42';
  ctx.beginPath();
  ctx.moveTo(-22.2, -19.1);
  ctx.lineTo(-19.5, -18.5);
  ctx.lineTo(-19.8, -17.4);
  ctx.lineTo(-22.0, -18.1);
  ctx.closePath();
  ctx.fill();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const tailLedGlow = ctx.createRadialGradient(-21.4, -18.3, 0.4, -21.4, -18.3, 5.8);
  tailLedGlow.addColorStop(0, 'rgba(255, 45, 85, 0.72)');
  tailLedGlow.addColorStop(1, 'rgba(255, 0, 40, 0)');
  ctx.fillStyle = tailLedGlow;
  ctx.beginPath();
  ctx.arc(-21.4, -18.3, 5.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 9. Sculpted Obsidian Carbon Fuel Tank, Front Fairing & Belly Pan
  // Lower carbon fairing body
  ctx.fillStyle = '#090e14';
  ctx.beginPath();
  ctx.moveTo(-3.2, -15.2);
  ctx.lineTo(3.2, -20.8);
  ctx.lineTo(12.2, -19.9);
  ctx.lineTo(20.6, -15.8);
  ctx.lineTo(17.8, -13.0);
  ctx.lineTo(9.8, -6.2);
  ctx.lineTo(4.0, -6.2);
  ctx.lineTo(4.5, -13.5);
  ctx.closePath();
  ctx.fill();

  // Glossy Kawasaki Racing Green upper cowl & razor slash livery
  const limeGrad = ctx.createLinearGradient(2, -21, 20, -12);
  limeGrad.addColorStop(0, '#16a34a');
  limeGrad.addColorStop(0.55, '#22c55e');
  limeGrad.addColorStop(1, '#39ff14');
  ctx.fillStyle = limeGrad;
  ctx.beginPath();
  ctx.moveTo(0.8, -19.0);
  ctx.lineTo(3.6, -20.8);
  ctx.lineTo(12.2, -19.9);
  ctx.lineTo(20.6, -15.8);
  ctx.lineTo(16.0, -14.2);
  ctx.lineTo(7.4, -16.6);
  ctx.closePath();
  ctx.fill();

  // Secondary lower fairing Kawasaki lime claw
  ctx.fillStyle = '#16a34a';
  ctx.beginPath();
  ctx.moveTo(5.8, -15.8);
  ctx.lineTo(14.5, -12.6);
  ctx.lineTo(10.0, -6.8);
  ctx.lineTo(5.2, -9.8);
  ctx.closePath();
  ctx.fill();

  // Aggressive side gill vents (dark carbon slots)
  ctx.strokeStyle = '#05080c';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(8.8, -13.5);
  ctx.lineTo(11.6, -12.2);
  ctx.moveTo(7.8, -11.8);
  ctx.lineTo(10.5, -10.5);
  ctx.stroke();

  // Crisp metallic neon green highlight pin-stripes
  ctx.strokeStyle = '#86efac';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(3.0, -20.4);
  ctx.lineTo(11.8, -19.6);
  ctx.lineTo(19.6, -15.8);
  ctx.stroke();

  ctx.strokeStyle = '#39ff14';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(4.4, -7.2);
  ctx.lineTo(9.8, -6.8);
  ctx.lineTo(14.0, -12.2);
  ctx.stroke();

  // White tiny racing accent slash on tank flank
  ctx.strokeStyle = 'rgba(240, 253, 244, 0.8)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(4.2, -18.2);
  ctx.lineTo(9.2, -18.6);
  ctx.stroke();

  // 10. Sculpted Black Leather Racing Saddle
  ctx.fillStyle = '#0a0f16';
  ctx.beginPath();
  ctx.moveTo(-11.4, -15.6);
  ctx.lineTo(0.8, -16.8);
  ctx.lineTo(0.2, -13.8);
  ctx.lineTo(-9.8, -13.6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(-10.2, -15.3);
  ctx.lineTo(-0.4, -16.4);
  ctx.stroke();

  // 11. Smoked Double-Bubble Racing Windscreen
  ctx.fillStyle = 'rgba(12, 74, 110, 0.86)';
  ctx.beginPath();
  ctx.moveTo(10.0, -19.7);
  ctx.lineTo(14.8, -24.2);
  ctx.lineTo(16.6, -19.0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(10.5, -19.8);
  ctx.lineTo(14.7, -23.9);
  ctx.stroke();

  // 12. Sleek smoked track-spec headlight housing (lights off)
  ctx.fillStyle = '#0b1220';
  ctx.beginPath();
  ctx.moveTo(16.8, -17.2);
  ctx.lineTo(20.6, -15.9);
  ctx.lineTo(17.6, -14.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(16.7, -17.3);
  ctx.lineTo(20.5, -15.9);
  ctx.stroke();

  ctx.restore();
}

function drawMotoForeground(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: number,
  vx: number,
  vy: number,
  state: PublicPlayerState['state'],
  time: number,
  isStealthed: boolean,
  isSelf: boolean,
): void {
  const { tilt, rumble } = getMotoKinematics(vx, vy, state, time);

  ctx.save();
  if (isStealthed) {
    ctx.globalAlpha = isSelf ? 0.52 : 0.22;
  }
  ctx.translate(Math.round(x), Math.round(y + rumble));
  ctx.scale(dir >= 0 ? 1 : -1, 1);
  ctx.rotate(tilt);

  // Foreground clip-on handlebar grip + neon lime bar-end slider
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(10.0, -19.8);
  ctx.lineTo(6.8, -21.6);
  ctx.stroke();
  ctx.fillStyle = '#39ff14';
  ctx.beginPath();
  ctx.arc(6.3, -21.8, 1.35, 0, Math.PI * 2);
  ctx.fill();

  // Signature Kawasaki H2R Carbon + Lime aerodynamic downforce winglet!
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(13.8, -16.6);
  ctx.lineTo(19.6, -18.0);
  ctx.lineTo(19.1, -16.5);
  ctx.lineTo(14.0, -15.6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#39ff14';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(14.0, -16.6);
  ctx.lineTo(19.4, -17.9);
  ctx.stroke();

  // Sharp front carbon + lime mudguard hugging the front tire
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(15.6, -7.6, 8.6, -Math.PI * 0.86, -Math.PI * 0.26);
  ctx.stroke();
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.arc(15.6, -7.6, 9.2, -Math.PI * 0.82, -Math.PI * 0.32);
  ctx.stroke();

  // Red Brembo radial brake caliper on front fork
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.roundRect(11.3, -10.1, 2.4, 3.1, 0.6);
  ctx.fill();
  ctx.fillStyle = '#fca5a5';
  ctx.fillRect(11.7, -9.5, 0.9, 0.8);

  // Subtle rear red Brembo caliper on swingarm
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(-13.4, -10.4, 1.9, 2.0);

  ctx.restore();
}

function drawAuthenticPlayer(
  ctx: CanvasRenderingContext2D,
  pl: PublicPlayerState,
  isSelf: boolean,
  time: number,
  nowEpoch: number,
  catalog: GameCatalog,
  activeSkillFx: ActiveFx | null,
): void {
  const x = pl.x;
  const y = pl.y;
  const isDead = pl.hp <= 0 || pl.state === 'dead';
  const color = getClassColor(pl.classId);

  // Ground shadow (pulsing red shadow under feet when Đồ sát PK mode is active)
  if (pl.pkMode && !isDead) {
    const pkPulse = 0.5 + 0.22 * Math.sin(time * 0.008);
    const outerRx = 18 + 3 * Math.sin(time * 0.008);
    const outerRy = 6 + 1.2 * Math.sin(time * 0.008);

    const grad = ctx.createRadialGradient(x, y, 2, x, y, outerRx);
    grad.addColorStop(0, `rgba(220, 38, 38, ${Math.min(0.88, pkPulse + 0.18)})`);
    grad.addColorStop(0.65, `rgba(185, 28, 28, ${pkPulse * 0.72})`);
    grad.addColorStop(1, 'rgba(127, 29, 29, 0)');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x, y, outerRx, outerRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp crimson ring under feet for instant readability
    ctx.strokeStyle = `rgba(252, 165, 165, ${0.45 + 0.35 * Math.sin(time * 0.008)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(x, y, 13.5, 4.2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(x, y, 12, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const isStealthed = Boolean(!isDead && pl.stealthUntil && pl.stealthUntil > nowEpoch);
  const hasShield = Boolean(!isDead && pl.shieldUntil && pl.shieldUntil > nowEpoch);
  const hasClone = Boolean(!isDead && pl.cloneUntil && pl.cloneUntil > nowEpoch);
  const isMounted = Boolean(!isDead && pl.mountTemplateId != null);
  const charY = isMounted ? y - 10 : y;

  // Buff aura (uses real server epoch time so expired buffs stop glowing cleanly)
  if (pl.buffActiveUntil > nowEpoch && !isDead) {
    const pulse = 0.22 + 0.08 * Math.sin(time * 0.009);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = pulse * 1.45;
    ctx.beginPath();
    ctx.ellipse(x, charY - 18, 17, 21, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Active defense/counter shield ring
  if (hasShield) {
    const shieldPulse = 0.55 + 0.25 * Math.sin(time * 0.01);
    ctx.save();
    ctx.strokeStyle = pl.classId === 5 ? '#7dd3fc' : pl.classId === 3 ? '#c084fc' : '#86efac';
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = shieldPulse;
    ctx.beginPath();
    ctx.ellipse(x, charY - 18, 16, 20, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  const genderKey = pl.gender === 0 ? 0 : 1;
  const hairs = DEFAULT_HAIR_PARTS[genderKey];
  const defaultHead = hairs[Math.abs(pl.hair) % hairs.length];
  const defaultBody = DEFAULT_BODY_PART[genderKey];
  const defaultLeg = DEFAULT_LEG_PART[genderKey];

  const hatItem = pl.hatTemplateId !== null ? catalog.items[String(pl.hatTemplateId)] : null;
  const maskItem = pl.maskTemplateId != null ? catalog.items[String(pl.maskTemplateId)] : null;
  const petItem = pl.petTemplateId != null ? catalog.items[String(pl.petTemplateId)] : null;
  const armorItem = pl.armorTemplateId !== null ? catalog.items[String(pl.armorTemplateId)] : null;
  const wpnTpl = pl.weaponTemplateId !== null ? catalog.items[String(pl.weaponTemplateId)] : null;

  const headPartId = hatItem && hatItem.part > 0 ? hatItem.part : defaultHead;
  const bodyPartId = armorItem && armorItem.part > 0 ? armorItem.part : defaultBody;
  const legPartId = defaultLeg;
  const weaponPartId = !wpnTpl
    ? 0
    : wpnTpl.part > 0 && wpnTpl.part !== 15
      ? wpnTpl.part
      : getDefaultWeaponPartForClass(pl.classId);

  // Select authentic frame from active nj_skill sequence when attacking!
  let cf = -1;
  let castLockMs = 280;
  if (!isDead && activeSkillFx) {
    const sp = getSkillPaint(activeSkillFx.skillId ?? pl.lastSkillId ?? 0);
    if (sp) {
      const steps = activeSkillFx.inAir && sp.fly.length > 0 ? sp.fly : sp.stand;
      castLockMs = Math.min(480, Math.max(280, steps.length * SKILL_FRAME_MS));
      const stepIdx = Math.floor((time - activeSkillFx.timestamp) / SKILL_FRAME_MS);
      if (stepIdx >= 0 && stepIdx < steps.length) {
        const status = steps[stepIdx].status;
        if (status >= 0 && status < CHAR_INFO.length) {
          cf = status;
        }
      }
    }
  }
  if (cf < 0) {
    if (isMounted) {
      // Keep ninja seated cleanly on the Moto instead of walking legs
      cf = pl.state === 'jump' || pl.state === 'fall' ? 1 : 0;
    } else {
      // Guard against epoch-vs-monotonic mismatch on remote lastAttackAt
      const safeLastAtk = isSelf && pl.lastAttackAt <= time + 1000 ? pl.lastAttackAt : -99999;
      cf = selectCharFrame(pl.state === 'attack' && !activeSkillFx ? 'stand' : pl.state, time, safeLastAtk, pl.name.charCodeAt(0));
    }
  }

  // Lock character facing to attack/finishing direction during the swing even when player is moving
  const renderDir =
    !isDead && activeSkillFx && activeSkillFx.dir && time - activeSkillFx.timestamp < castLockMs
      ? activeSkillFx.dir
      : pl.dir;

  const activeBossAura = !isDead && (pl.bossAura === 'gold' || pl.bossAura === 'red') ? pl.bossAura : null;
  if (activeBossAura) {
    drawBossSlayerAura(ctx, x, charY, time, activeBossAura, 'back');
  }

  // Kage Bunshin shadow clone rendered behind the ninja
  const maskIconId = maskItem ? maskItem.iconId : 0;
  if (hasClone) {
    const cloneOffset = -renderDir * 17 + Math.sin(time * 0.008) * 2;
    ctx.save();
    ctx.globalAlpha = isStealthed ? 0.25 : 0.48;
    drawPartAssembly(ctx, Math.round(x + cloneOffset), charY, renderDir, cf, headPartId, bodyPartId, legPartId, weaponPartId, 0, time, null, maskIconId);
    ctx.restore();
  }

  // Hovering pet companion (e.g. Dơi đen) behind upper shoulder
  if (petItem && !isDead) {
    const petImg = getImage(getIconUrl(petItem.iconId));
    if (petImg) {
      const bob = Math.sin(time * 0.0065 + x * 0.04) * 3.5;
      const px = x - renderDir * 17;
      const py = charY - 30 + bob;
      const aspect = petImg.naturalHeight / Math.max(1, petImg.naturalWidth);
      const pw = Math.min(18, Math.max(13, Math.round(petImg.naturalWidth / 2)));
      const ph = Math.round(pw * aspect);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(Math.round(px), Math.round(py));
      const rg = ctx.createRadialGradient(0, 0, 1, 0, 0, 11);
      rg.addColorStop(0, 'rgba(168, 85, 247, 0.35)');
      rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      if (renderDir < 0) ctx.scale(-1, 1);
      ctx.drawImage(petImg, -Math.round(pw / 2), -Math.round(ph / 2), pw, ph);
      ctx.restore();
    }
  }

  if (isMounted) {
    drawMotoMount(ctx, x, y, renderDir, pl.vx, pl.vy, pl.state, time, isStealthed, isSelf);
  }

  ctx.save();
  if (isDead) {
    ctx.translate(x, y);
    ctx.rotate((pl.dir * Math.PI) / 2);
    ctx.globalAlpha = 0.65;
    drawPartAssembly(ctx, 0, 0, pl.dir, 21, headPartId, bodyPartId, legPartId, weaponPartId, pl.weaponUpgrade, time, null, maskIconId);
  } else {
    if (isStealthed) {
      ctx.globalAlpha = isSelf ? 0.52 : 0.22;
    }
    const { moving: motoMoving, speedNorm: motoSpeedNorm } = getMotoKinematics(pl.vx, pl.vy, pl.state, time);
    const riderX = isMounted ? Math.round(x - renderDir * (motoMoving ? 4.2 + motoSpeedNorm * 0.8 : 4)) : x;
    const riderRumble = isMounted ? Math.sin(time * (motoMoving ? 0.068 : 0.028)) * (motoMoving ? 0.52 : 0.22) : 0;
    drawPartAssembly(
      ctx,
      riderX,
      charY + riderRumble,
      renderDir,
      cf,
      headPartId,
      bodyPartId,
      legPartId,
      weaponPartId,
      pl.weaponUpgrade,
      time,
      activeBossAura,
      maskIconId,
      isMounted,
    );
  }
  ctx.restore();

  if (isMounted) {
    drawMotoForeground(ctx, x, y, renderDir, pl.vx, pl.vy, pl.state, time, isStealthed, isSelf);
  }

  if (activeBossAura) {
    drawBossSlayerAura(ctx, x, charY, time, activeBossAura, 'front');
  }

  // Name tag & remote HP bar
  const pkPoints = pl.pkPoints ?? 0;
  const isHostileLook = Boolean(pl.pkMode || pkPoints > 0);
  const nameColor = isHostileLook
    ? '#fca5a5'
    : activeBossAura === 'red'
      ? '#fca5a5'
      : activeBossAura === 'gold'
        ? '#fde047'
        : isSelf
          ? '#fef08a'
          : '#e0f2fe';
  const nameBg = pl.pkMode
    ? 'rgba(127, 29, 29, 0.9)'
    : activeBossAura === 'red'
      ? 'rgba(72, 10, 14, 0.85)'
      : activeBossAura === 'gold'
        ? 'rgba(56, 38, 6, 0.85)'
        : 'rgba(18, 12, 8, 0.76)';
  const tagY = isMounted ? y - 59 : y - 49;
  drawTag(ctx, x, tagY, pl.name, nameColor, nameBg, 5.8);
  if (!isSelf) {
    const pct = Math.max(0, Math.min(1, pl.hp / Math.max(1, pl.maxHp)));
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x - 11, tagY + 4, 22, 2.4);
    ctx.fillStyle = pl.pkMode ? '#ef4444' : '#22c55e';
    ctx.fillRect(x - 11, tagY + 4, 22 * pct, 2.4);
  }
}

function drawEffectFrame(
  ctx: CanvasRenderingContext2D,
  eff: EffectPaintDef,
  frameIdx: number,
  anchorX: number,
  anchorY: number,
  dir: number,
  subProgress = 0,
): boolean {
  if (frameIdx < 0 || frameIdx >= eff.frames.length) return false;

  // Locate the last valid non-zero frame in this effect sequence; skip trailing spacer zeroes cleanly
  let lastValidIdx = -1;
  let nonZeroCount = 0;
  for (let i = 0; i < eff.frames.length; i++) {
    if (eff.frames[i]?.idImg > 0) {
      lastValidIdx = i;
      nonZeroCount += 1;
    }
  }
  if (lastValidIdx < 0 || frameIdx > lastValidIdx) return false;

  // Interleaved { idImg: 0 } frames inside NSO effects mean HOLD the previous visible frame (never flash blank or dim!)
  let f = eff.frames[frameIdx];
  if (!f || f.idImg <= 0) {
    for (let k = frameIdx - 1; k >= 0; k--) {
      if (eff.frames[k]?.idImg > 0) {
        f = eff.frames[k];
        break;
      }
    }
    if (!f || f.idImg <= 0) return false;
  }

  const sprite = getSkillSprite(f.idImg);
  if (!sprite) return false;

  // Keep short 1-2 frame basic slashes at full 100% crisp opacity; only subtly taper long effects on the very last frame
  const fadeAlpha =
    nonZeroCount > 2 && frameIdx === lastValidIdx
      ? Math.max(0.75, 1 - subProgress * 0.25)
      : 1;

  // Integer sprite dimensions + disabled smoothing eliminate sub-pixel blur on pixel-art attack & skill sprites
  const w = Math.max(1, Math.round(sprite.img.naturalWidth / sprite.scale));
  const h = Math.max(1, Math.round(sprite.img.naturalHeight / sprite.scale));
  const fx = Math.round(anchorX + (dir >= 0 ? f.dx : -f.dx));
  const fy = Math.round(anchorY + f.dy);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(fx, fy);
  if (dir < 0) ctx.scale(-1, 1);
  ctx.globalAlpha = fadeAlpha;
  ctx.drawImage(sprite.img, -Math.round(w / 2), -Math.round(h / 2), w, h);
  ctx.restore();
  return true;
}

function drawCastSlashArc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: number,
  color: string,
  progress: number,
  classId: number,
): void {
  if (progress < 0 || progress >= 1) return;
  const easeOut = 1 - Math.pow(1 - progress, 2.2);
  const alpha = 1 - Math.pow(progress, 1.8);
  const radius = classId === 5 ? 23 + easeOut * 14 : classId === 6 ? 19 + easeOut * 16 : 16 + easeOut * 12;
  const startAng = -1.2 + easeOut * 0.3;
  const endAng = 0.9 + easeOut * 0.2;

  ctx.save();
  ctx.translate(Math.round(x + dir * (10 + easeOut * 7)), Math.round(y - 19));
  if (dir < 0) ctx.scale(-1, 1);

  ctx.globalAlpha = alpha * 0.92;
  ctx.strokeStyle = color;
  ctx.lineWidth = (classId === 5 ? 4.2 : 3.2) * (1 - progress * 0.45);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, radius, startAng, endAng);
  ctx.stroke();

  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#fffbeb';
  ctx.lineWidth = 1.6 * (1 - progress * 0.4);
  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.5, startAng + 0.12, endAng - 0.1);
  ctx.stroke();

  ctx.restore();
}

function drawSkillFx(
  ctx: CanvasRenderingContext2D,
  fx: ActiveFx,
  age: number,
  players: PublicPlayerState[],
): void {
  if (age < 0) return;
  const dir = fx.dir ?? 1;
  const classId = fx.classId ?? 0;
  const color = fx.text || getClassColor(classId);
  const owner = fx.playerId ? players.find((p) => p.id === fx.playerId) : undefined;
  // Follow the casting player smoothly for character-attached slash/charge effects
  const originX = owner ? owner.x : fx.startX;
  const originY = owner ? owner.y : fx.startY;

  const sp = getSkillPaint(fx.skillId ?? 0);
  if (!sp) {
    drawCastSlashArc(ctx, originX, originY, dir, color, Math.min(1, age / 280), classId);
    return;
  }

  const steps = fx.inAir && sp.fly.length > 0 ? sp.fly : sp.stand;
  const hasProjectile = steps.some((s) => s.arrowId > 0);
  const hasStepSprites = steps.some((s) => s.effS0Id > 0 || s.effS1Id > 0 || s.effS2Id > 0 || s.arrowId > 0);

  // Expanding aura rings for self-buff / support skills (no targetX) + optional effId aura sprite
  if (fx.targetX === undefined && age < 680) {
    const bp = age / 680;
    ctx.save();
    ctx.globalAlpha = (1 - bp) * 0.85;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2 * (1 - bp * 0.35);
    ctx.beginPath();
    ctx.ellipse(Math.round(originX), Math.round(originY - 16), 11 + bp * 32, 8 + bp * 20, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = (1 - bp) * 0.65;
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(Math.round(originX), Math.round(originY - 2), 8 + bp * 26, 3 + bp * 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    if (sp.effId > 0 && sp.effId !== 70) {
      const buffEff = getSkillEffect(sp.effId);
      if (buffEff) {
        const bfIdx = Math.floor(age / SKILL_FRAME_MS);
        const bfSub = (age % SKILL_FRAME_MS) / SKILL_FRAME_MS;
        drawEffectFrame(ctx, buffEff, bfIdx, originX, originY - 18, dir, bfSub);
      }
    }
  }

  // 1. Render authentic nj_effect slash / cast / wind / elemental layers (effS0, effS1, effS2)
  let drewCastSprite = false;
  for (let sIdx = 0; sIdx < steps.length; sIdx++) {
    const step = steps[sIdx];
    const triggerTime = sIdx * SKILL_FRAME_MS;
    if (age < triggerTime) break;
    const elapsed = age - triggerTime;
    const effFrameIdx = Math.floor(elapsed / SKILL_FRAME_MS);
    const subP = (elapsed % SKILL_FRAME_MS) / SKILL_FRAME_MS;

    if (step.effS0Id > 0) {
      const eff = getSkillEffect(step.effS0Id);
      if (eff && drawEffectFrame(ctx, eff, effFrameIdx, originX + dir * step.e0dx, originY + step.e0dy, dir, subP)) {
        drewCastSprite = true;
      }
    }
    if (step.effS1Id > 0) {
      const eff = getSkillEffect(step.effS1Id);
      if (eff && drawEffectFrame(ctx, eff, effFrameIdx, originX + dir * step.e1dx, originY + step.e1dy, dir, subP)) {
        drewCastSprite = true;
      }
    }
    if (step.effS2Id > 0) {
      const eff = getSkillEffect(step.effS2Id);
      if (eff && drawEffectFrame(ctx, eff, effFrameIdx, originX + dir * step.e2dx, originY + step.e2dy, dir, subP)) {
        drewCastSprite = true;
      }
    }

    // 2. Render authentic nj_arrow projectile launched at this step!
    if (step.arrowId > 0 && fx.targetX !== undefined && fx.targetY !== undefined) {
      const arrDef = getSkillArrow(step.arrowId);
      if (arrDef) {
        const startX = fx.startX + dir * step.adx;
        const startY = fx.startY + step.ady;
        const dist = Math.hypot(fx.targetX - startX, fx.targetY - startY);
        const flightMs = Math.max(170, Math.min(310, 120 + dist * 0.72));
        const projAge = age - triggerTime;
        if (projAge >= 0 && projAge <= flightMs) {
          const p = projAge / flightMs;
          const easeP = 1 - Math.pow(1 - p, 1.35);
          const px = startX + (fx.targetX - startX) * easeP;
          const py = startY + (fx.targetY - startY) * easeP;
          const angle = Math.atan2(fx.targetY - startY, fx.targetX - startX);
          const isShuriken = SHURIKEN_ARROW_IDS.has(step.arrowId);

          // Crisp motion streak trail
          ctx.save();
          const tailLen = isShuriken ? 22 : 28;
          const tx = px - Math.cos(angle) * tailLen * Math.min(1, p * 3);
          const ty = py - Math.sin(angle) * tailLen * Math.min(1, p * 3);
          const grad = ctx.createLinearGradient(tx, ty, px, py);
          grad.addColorStop(0, 'rgba(255,255,255,0)');
          grad.addColorStop(1, color);
          ctx.strokeStyle = grad;
          ctx.lineWidth = isShuriken ? 2.6 : 2.0;
          ctx.lineCap = 'round';
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.restore();

          // Always use imgId[0] (base horizontal sprite) because imgId[1..2] are pre-rotated 30°/60° frames
          const frameImgId = arrDef.imgId[0];
          const sprite = getSkillSprite(frameImgId);
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.translate(Math.round(px), Math.round(py));
          if (sprite) {
            const w = Math.max(1, Math.round(sprite.img.naturalWidth / sprite.scale));
            const h = Math.max(1, Math.round(sprite.img.naturalHeight / sprite.scale));
            if (isShuriken) {
              ctx.rotate(projAge * 0.035 * dir);
            } else {
              ctx.rotate(angle);
              if (Math.abs(angle) > Math.PI / 2) {
                ctx.scale(1, -1);
              }
            }
            ctx.drawImage(sprite.img, -Math.round(w / 2), -Math.round(h / 2), w, h);
          } else {
            // Immediate elemental projectile fallback while PNG downloads
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(0, 0, isShuriken ? 5 : 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fff8dc';
            ctx.beginPath();
            ctx.arc(0, 0, 2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
          drewCastSprite = true;
        }
      }
    }
  }

  // Only draw vector slash arc when this skill step has NO real NSO sprite or projectile rendered yet
  // (prevents smudgy arcs from painting over crisp pixel-art basic attack & skill sprites!)
  if (fx.targetX !== undefined && age < 260 && !drewCastSprite && !hasStepSprites) {
    drawCastSlashArc(ctx, originX, originY, dir, color, age / 260, classId);
  }

  // 3. Render authentic hit impact effect (nj_skill.effId) on every struck mob!
  if (fx.hitTargets && fx.hitTargets.length > 0) {
    const hitEff = sp.effId > 0 ? getSkillEffect(sp.effId) : null;
    let impactDelay = Math.min(2, Math.max(0, steps.length - 1)) * SKILL_FRAME_MS;
    if (hasProjectile && fx.targetX !== undefined && fx.targetY !== undefined) {
      const launchIdx = steps.findIndex((s) => s.arrowId > 0);
      const launchTime = Math.max(0, launchIdx) * SKILL_FRAME_MS;
      const dist = Math.hypot(fx.targetX - fx.startX, fx.targetY - (fx.startY - 16));
      impactDelay = launchTime + Math.max(155, Math.min(280, 105 + dist * 0.65));
    }
    const hitAge = age - impactDelay;
    if (hitAge >= 0) {
      const ringP = hitAge / 240;
      const hitFrame = Math.floor(hitAge / 68);
      const hitSubP = (hitAge % 68) / 68;

      for (const tgt of fx.hitTargets) {
        const drewHitSprite =
          hitEff && hitFrame < hitEff.frames.length
            ? drawEffectFrame(ctx, hitEff, hitFrame, tgt.x, tgt.y - 12, dir, hitSubP)
            : false;

        // Subtle crisp impact spark only if hit effect sprite hasn't rendered
        if (!drewHitSprite && ringP >= 0 && ringP < 1) {
          ctx.save();
          ctx.translate(Math.round(tgt.x), Math.round(tgt.y - 16));
          ctx.globalAlpha = (1 - ringP) * 0.85;
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.0 * (1 - ringP * 0.5);
          ctx.beginPath();
          ctx.arc(0, 0, 5 + ringP * 14, 0, Math.PI * 2);
          ctx.stroke();

          const sLen = 5 + (1 - ringP) * 8;
          ctx.strokeStyle = '#fff3b0';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(-sLen, -sLen * 0.4);
          ctx.lineTo(sLen, sLen * 0.4);
          ctx.moveTo(sLen * 0.4, -sLen);
          ctx.lineTo(-sLen * 0.4, sLen);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }
}

function drawTag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  color: string,
  bg: string,
  fontSize = 7.5,
): void {
  ctx.save();
  ctx.font = `700 ${fontSize}px "Be Vietnam Pro", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const compact = fontSize <= 6.5;
  const padX = compact ? 4.4 : 7;
  const padY = compact ? 2.6 : 4;
  const radius = compact ? 2.2 : 3;
  const w = ctx.measureText(text).width + padX;
  const h = fontSize + padY;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, radius);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, x, y + (compact ? 0.3 : 0.5));
  ctx.restore();
}

function drawSpeechBubble(ctx: CanvasRenderingContext2D, x: number, y: number, text: string): void {
  ctx.save();
  const clipped = text.length > 34 ? `${text.slice(0, 32)}…` : text;
  ctx.font = '600 8px "Be Vietnam Pro", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = Math.max(38, ctx.measureText(clipped).width + 10);
  const h = 15;
  ctx.fillStyle = 'rgba(255, 250, 235, 0.96)';
  ctx.strokeStyle = '#5c3d2a';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1f1510';
  ctx.fillText(clipped, x, y + 0.5);
  ctx.restore();
}

export function renderMiniMap(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  map: MapTemplate,
  players: PublicPlayerState[],
  selfId: string,
  mobs: MobRuntimeState[],
): void {
  ctx.clearRect(0, 0, w, h);
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (map.zoneTheme === 'ice_cave') {
    bgGrad.addColorStop(0, '#071626');
    bgGrad.addColorStop(1, '#102b44');
  } else if (map.zoneTheme === 'cave') {
    bgGrad.addColorStop(0, '#161213');
    bgGrad.addColorStop(1, '#261e1d');
  } else if (map.zoneTheme === 'snow') {
    bgGrad.addColorStop(0, '#1f364d');
    bgGrad.addColorStop(1, '#334e68');
  } else {
    bgGrad.addColorStop(0, '#13202e');
    bgGrad.addColorStop(1, '#1f3242');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const sx = w / Math.max(1, map.tmw);
  const sy = h / Math.max(1, map.tmh);

  const isCaveMini = map.zoneTheme === 'cave' || map.zoneTheme === 'ice_cave';
  for (let ty = 0; ty < map.tmh; ty++) {
    for (let tx = 0; tx < map.tmw; tx++) {
      const flag = map.types[ty * map.tmw + tx] ?? 0;
      const aboveFlag = ty > 0 ? map.types[(ty - 1) * map.tmw + tx] ?? 0 : 0;
      const isWalkTop = isCaveMini
        ? (flag & TILE_FLAGS.T_BRIDGE) !== 0 || isWalkableCavePath(map, tx, ty)
        : (flag & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_BRIDGE)) !== 0 &&
          (aboveFlag & (TILE_FLAGS.T_SOLIDGROUND | TILE_FLAGS.T_LEFT | TILE_FLAGS.T_RIGHT)) === 0;
      const isTunnelVoid = isCaveMini && !isWalkTop && isCaveTunnelBackdrop(map, tx, ty);
      if ((flag & (TILE_FLAGS.T_WATERFLOW | TILE_FLAGS.T_WATERFALL | TILE_FLAGS.T_TOPFALL)) !== 0) {
        ctx.fillStyle = map.zoneTheme === 'cave' ? 'rgba(45, 138, 145, 0.72)' : 'rgba(56, 189, 248, 0.72)';
        ctx.fillRect(tx * sx, ty * sy, Math.ceil(sx), Math.ceil(sy));
      } else if (isTunnelVoid) {
        // Recessed open tunnel interior on minimap
        ctx.fillStyle = map.zoneTheme === 'ice_cave' ? 'rgba(7, 27, 46, 0.55)' : 'rgba(19, 15, 18, 0.55)';
        ctx.fillRect(tx * sx, ty * sy, Math.ceil(sx), Math.ceil(sy));
      } else if ((flag & (TILE_FLAGS.T_SOLIDGROUND | TILE_FLAGS.T_LEFT | TILE_FLAGS.T_RIGHT)) !== 0) {
        const belowIsTunnel = isCaveMini && ty + 1 < map.tmh && isCaveTunnelBackdrop(map, tx, ty + 1);
        if (!(isWalkTop && belowIsTunnel)) {
          ctx.fillStyle =
            map.zoneTheme === 'ice_cave'
              ? '#163b5c'
              : map.zoneTheme === 'snow'
                ? '#4a5d6e'
                : map.zoneTheme === 'cave'
                  ? '#382c28'
                  : '#5e4733';
          ctx.fillRect(tx * sx, ty * sy, Math.ceil(sx), Math.ceil(sy));
        }
        if (isWalkTop && isCaveMini) {
          ctx.fillStyle = map.zoneTheme === 'ice_cave' ? '#bae6fd' : '#e4d5c3';
          ctx.fillRect(tx * sx, ty * sy, Math.ceil(sx), Math.max(1.4, Math.ceil(sy * 0.5)));
        }
      } else if ((flag & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_BRIDGE)) !== 0) {
        ctx.fillStyle =
          map.zoneTheme === 'snow'
            ? '#dbeafe'
            : map.zoneTheme === 'ice_cave'
              ? '#7dd3fc'
              : map.zoneTheme === 'cave'
                ? '#e4d5c3'
                : '#6fb35b';
        ctx.fillRect(tx * sx, ty * sy, Math.ceil(sx), Math.max(1.5, Math.ceil(sy)));
      }
    }
  }

  for (const wp of map.waypoints) {
    const wx = ((wp.minX + wp.maxX) / 2 / map.tileSize) * sx;
    const wy = ((wp.minY + wp.maxY) / 2 / map.tileSize) * sy;
    const isVoid = VOID_BOSS_BY_MAP_ID.has(wp.targetMapId);
    ctx.fillStyle = isVoid ? '#e879f9' : '#fde047';
    ctx.strokeStyle = isVoid ? '#3b0764' : '#422006';
    ctx.lineWidth = 0.8;
    const sz = isVoid ? 6 : 5;
    ctx.fillRect(wx - sz / 2, wy - sz / 2, sz, sz);
    ctx.strokeRect(wx - sz / 2, wy - sz / 2, sz, sz);
  }

  ctx.fillStyle = '#38bdf8';
  for (const npc of map.npcs) {
    const nx = (npc.x / map.tileSize) * sx;
    const ny = (npc.y / map.tileSize) * sy;
    ctx.fillRect(nx - 2, ny - 2, 4, 4);
  }

  for (const m of mobs) {
    if (!m.alive) continue;
    const mx = (m.x / map.tileSize) * sx;
    const my = (m.y / map.tileSize) * sy;
    const isBoss = m.levelBoss > 0;
    ctx.fillStyle = isBoss ? '#fbbf24' : '#f87171';
    const r = isBoss ? 2.4 : 1.5;
    ctx.fillRect(mx - r, my - r, r * 2, r * 2);
  }

  for (const p of players) {
    const px = (p.x / map.tileSize) * sx;
    const py = (p.y / map.tileSize) * sy;
    if (p.id === selfId) {
      ctx.fillStyle = 'rgba(74, 222, 128, 0.35)';
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(px, py, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
