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
import { getActiveQuestDef, isQuestNpcMatch } from '../../shared/tasks.ts';
import { getRarityMeta, isEquippableItemType } from '../../shared/rarity.ts';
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
  if (templateId === 14) return frames.slice(0, 2); // Bướm lửa: 2 flying frames
  if (templateId === 15) {
    // Ốc đá: s0 & s2 are the creature; s1 & s3 are waterfall strips
    return frames.length >= 3 ? [frames[0], frames[2]] : [frames[0]];
  }
  if (templateId === 16) {
    // Piranha: m1002 (idx 2) is calm horizontal swim (1 & 3 are vertical jump poses, 0 is bite/hurt)
    return frames[2] ? [frames[2]] : [frames[0]];
  }
  if (templateId === 140) {
    // Tử Lôi Diệu Thiên Long: b00, b01, b02 are soaring dragon poses; b03 is hurt/coil
    return frames.slice(0, 3);
  }
  if (templateId === 141) {
    // Hỏa Kỳ Lân: idx 0, 1, 2 are walk/run; idx 3 is hurt
    return frames.slice(0, 3);
  }
  // Standard NSO layout: idx 0 & 1 are walk/idle, idx 2 is hurt, idx 3 (if any) is attack lunge
  return frames.slice(0, Math.min(2, frames.length));
}

function getMobHurtFrame(templateId: number, frames: string[]): string | null {
  if (frames.length <= 1) return frames[0] ?? null;
  if (templateId === 14) return frames[0];
  if (templateId === 15) return frames[0];
  if (templateId === 16) return frames[0];
  if (templateId === 140 || templateId === 141) return frames[3] ?? frames[0];
  return frames[2] ?? frames[0];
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

// Exact sky tints matching unity/StaticObj.cs (SKYCOLOR) + thematic cavern/sunset palettes
const SKY_BY_BG: Record<number, [string, string]> = {
  0: ['#5ab2ef', '#bde3fa'], // Làng Tone / Trường Hirosaki
  1: ['#c2410c', '#fed7aa'], // Hoàng hôn Hang Đá / Đầm Lầy
  3: ['#28c7f7', '#a8dcfa'], // Vách Ichidai
  4: ['#31c7f7', '#d0f2de'], // Haruna
  5: ['#1e293b', '#475569'], // Rừng Sương Mù
  6: ['#090b10', '#161b26'], // Hang Động Ngầm / Hang Băng
  7: ['#537895', '#b8d3e8'], // Vùng Tuyết Sơn / Ookaza
};

let cavePatternCtx: CanvasRenderingContext2D | null = null;
const cavePatternCache = new Map<string, CanvasPattern | null>();

function getCachedCavePattern(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  key: string,
): CanvasPattern | null {
  if (cavePatternCtx !== ctx) {
    cavePatternCtx = ctx;
    cavePatternCache.clear();
  }
  if (cavePatternCache.has(key)) {
    return cavePatternCache.get(key) ?? null;
  }
  const pat = ctx.createPattern(img, 'repeat');
  cavePatternCache.set(key, pat);
  return pat;
}

// Authentic layered parallax drawing based on unity/GameCanvas.cs paintBGGameScr
function drawParallaxBackground(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  bgID: number,
  camX: number,
  zoom: number,
  zoneTheme?: 'cave' | 'snow' | 'ice_cave',
): void {
  const sky =
    zoneTheme === 'ice_cave'
      ? ['#07131f', '#0f273c']
      : SKY_BY_BG[bgID] ?? SKY_BY_BG[0];
  const grad = ctx.createLinearGradient(0, 0, 0, viewH);
  grad.addColorStop(0, sky[0]);
  grad.addColorStop(1, sky[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, viewW, viewH);

  // Authentic NSO background PNGs are x4 retina; convert to world-zoomed pixel size cleanly
  const bgScale = zoom / 4;

  // Cave & Ice Cave maps tile the official stone wall textures (bg34, bg04) with cached patterns for crisp 60fps rendering
  if (bgID === 6) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const caveSpecs = [
      { layer: 3, speed: 0.14, alpha: 0.55 },
      { layer: 0, speed: 0.3, alpha: 0.42 },
    ];
    for (const spec of caveSpecs) {
      const img = getBgLayer(6, spec.layer);
      if (!img) continue;
      const pattern = getCachedCavePattern(ctx, img, `${bgID}_${spec.layer}`);
      if (!pattern) continue;
      const patScale = Math.max(0.5, bgScale * 1.35);
      const tileW = Math.max(48, img.naturalWidth * patScale);
      const scrollX = ((camX * zoom * spec.speed) % tileW + tileW) % tileW;
      ctx.save();
      ctx.globalAlpha = spec.alpha;
      ctx.translate(-scrollX, 0);
      ctx.scale(patScale, patScale);
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, (viewW + scrollX + tileW) / patScale, viewH / patScale);
      ctx.restore();
    }
    // Soft blue cavern tint for ice caves, deep warm shadow vignette for stone caves
    const cavOverlay = ctx.createLinearGradient(0, 0, 0, viewH);
    if (zoneTheme === 'ice_cave') {
      cavOverlay.addColorStop(0, 'rgba(6, 24, 44, 0.58)');
      cavOverlay.addColorStop(0.5, 'rgba(12, 42, 68, 0.35)');
      cavOverlay.addColorStop(1, 'rgba(5, 16, 30, 0.65)');
    } else {
      cavOverlay.addColorStop(0, 'rgba(8, 8, 12, 0.62)');
      cavOverlay.addColorStop(0.5, 'rgba(14, 14, 20, 0.32)');
      cavOverlay.addColorStop(1, 'rgba(8, 8, 12, 0.66)');
    }
    ctx.fillStyle = cavOverlay;
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.restore();
    return;
  }

  // Draw order far -> near with exact bit-shift parallax speeds from GameCanvas.cs (>>4, >>3, >>2, >>1)
  const specs = [
    { layer: 3, speed: 0.0625, anchorY: 0.78 },
    { layer: 2, speed: 0.125, anchorY: 0.85 },
    { layer: 1, speed: 0.25, anchorY: 0.92 },
    { layer: 0, speed: 0.5, anchorY: 1.0 },
  ];

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (const spec of specs) {
    const img = getBgLayer(bgID, spec.layer);
    if (!img) continue;
    const dw = Math.max(24, Math.round(img.naturalWidth * bgScale));
    const dh = Math.max(24, Math.ceil(img.naturalHeight * bgScale));
    const scroll = ((Math.floor(camX * zoom * spec.speed) % dw) + dw) % dw;
    const y = Math.floor(viewH * spec.anchorY - dh);
    for (let x = -scroll; x < viewW + dw; x += dw) {
      ctx.drawImage(img, Math.floor(x), y, dw + 2, dh + 1);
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
  drawParallaxBackground(ctx, viewW, viewH, map.bgID, snapCamX, zoom, map.zoneTheme);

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
  ctx.imageSmoothingEnabled = false;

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

      if (isTopFall && twtfImg) {
        // Animated crest / lip of waterfall with smooth cross-fade
        const slice = getTileSpriteSlice(map.tileID, tileCode);
        if (slice) {
          ctx.drawImage(slice.img, slice.sx, slice.sy, 96, 96, dx0, dy0, dw, dh);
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

      const slice = getTileSpriteSlice(map.tileID, tileCode);
      if (slice) {
        ctx.drawImage(slice.img, slice.sx, slice.sy, 96, 96, dx0, dy0, dw, dh);
      } else if (isWaterFlow && (tFlag & TILE_FLAGS.T_SOLIDGROUND) !== 0) {
        const bgSlice = getTileSpriteSlice(map.tileID, 22);
        if (bgSlice) {
          ctx.drawImage(bgSlice.img, bgSlice.sx, bgSlice.sy, 96, 96, dx0, dy0, dw, dh);
        } else {
          ctx.fillStyle = '#4e3b2a';
          ctx.fillRect(dx0, dy0, dw, dh);
        }
      } else if ((tFlag & TILE_FLAGS.T_SOLIDGROUND) !== 0) {
        ctx.fillStyle = '#4e3b2a';
        ctx.fillRect(dx0, dy0, dw, dh);
      }

      if (isWaterFlow && waterImg) {
        const aboveFlag = ty > 0 ? map.types[(ty - 1) * map.tmw + tx] ?? 0 : 0;
        const isSubmerged =
          (aboveFlag & (TILE_FLAGS.T_WATERFLOW | TILE_FLAGS.T_WATERFALL | TILE_FLAGS.T_TOPFALL)) !== 0;
        ctx.globalAlpha = 0.84;
        if (isSubmerged) {
          ctx.drawImage(waterImg, 206, 119, 96, 96, dx0, dy0, dw, dh);
          const shimmerX = dx0 + Math.floor(((time * 0.045 + ty * 37) % Math.max(1, dw)));
          const shimmerW = Math.max(3, Math.floor(dw * 0.38));
          ctx.fillStyle = 'rgba(210, 246, 255, 0.22)';
          ctx.fillRect(shimmerX, dy0 + Math.floor(dh * 0.38), Math.min(shimmerW, dx1 - shimmerX), Math.max(2, Math.floor(dh * 0.14)));
        } else {
          const waveShift = Math.floor((time * 0.036) % 96);
          const partW = 96 - waveShift;
          const destW1 = Math.round((partW / 96) * dw);
          ctx.drawImage(waterImg, flowSx + waveShift, flowSy, partW, 96, dx0, dy0, destW1, dh);
          if (waveShift > 0) {
            ctx.drawImage(waterImg, flowSx, flowSy, waveShift, 96, dx0 + destW1, dy0, dw - destW1, dh);
          }
        }
        ctx.globalAlpha = 1;
      }

      // Snow & Ice-Cavern surface crust overlay on top edges of platforms and solid ground
      if (map.zoneTheme === 'snow' || map.zoneTheme === 'ice_cave') {
        const aboveFlag = ty > 0 ? map.types[(ty - 1) * map.tmw + tx] ?? 0 : 0;
        const isGroundSurface =
          (tFlag & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND)) !== 0 &&
          (aboveFlag & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND | TILE_FLAGS.T_WATERFLOW | TILE_FLAGS.T_WATERFALL)) === 0;
        if (isGroundSurface) {
          const capH = Math.max(3, Math.round(dh * 0.24));
          ctx.fillStyle = map.zoneTheme === 'ice_cave' ? 'rgba(186, 230, 253, 0.88)' : 'rgba(244, 250, 255, 0.94)';
          ctx.fillRect(dx0, dy0, dw, capH);
          ctx.fillStyle = map.zoneTheme === 'ice_cave' ? 'rgba(56, 189, 248, 0.55)' : 'rgba(186, 230, 253, 0.72)';
          ctx.fillRect(dx0, dy0 + capH, dw, Math.max(1, Math.round(dh * 0.09)));
          // Crisp pixel snow drips / icicles
          const dripW = Math.max(2, Math.floor(dw * 0.22));
          const dripX1 = dx0 + Math.floor(dw * ((tx * 3) % 5) * 0.16);
          const dripX2 = dx0 + Math.floor(dw * 0.68);
          ctx.fillRect(dripX1, dy0 + capH, dripW, Math.max(2, Math.round(dh * 0.16)));
          ctx.fillRect(dripX2, dy0 + capH, dripW, Math.max(2, Math.round(dh * 0.13)));
        } else if (map.zoneTheme === 'ice_cave' && (tFlag & TILE_FLAGS.T_SOLIDGROUND) !== 0) {
          ctx.fillStyle = 'rgba(14, 165, 233, 0.14)';
          ctx.fillRect(dx0, dy0, dw, dh);
        }
      }
    }
  }

  // Cavern ceiling stalactites along top edge of Cave & Ice Cave maps
  if (map.zoneTheme === 'cave' || map.zoneTheme === 'ice_cave') {
    const stalHBase = Math.max(12, Math.round(ts * devScale * 0.9));
    for (let tx = startTx; tx <= endTx; tx++) {
      const dx0 = Math.floor(tx * ts * devScale - devCamX);
      const dw = Math.max(1, Math.floor((tx + 1) * ts * devScale - devCamX) - dx0);
      const spikeH = stalHBase + ((tx * 17) % 3) * Math.max(4, Math.round(stalHBase * 0.32));
      ctx.fillStyle = map.zoneTheme === 'ice_cave' ? 'rgba(12, 34, 58, 0.85)' : 'rgba(15, 16, 22, 0.88)';
      ctx.beginPath();
      ctx.moveTo(dx0, 0);
      ctx.lineTo(dx0 + dw, 0);
      ctx.lineTo(dx0 + dw * 0.52, spikeH);
      ctx.closePath();
      ctx.fill();
      if (map.zoneTheme === 'ice_cave' && tx % 2 === 0) {
        ctx.fillStyle = 'rgba(125, 211, 252, 0.35)';
        ctx.beginPath();
        ctx.moveTo(dx0 + dw * 0.25, 0);
        ctx.lineTo(dx0 + dw * 0.52, 0);
        ctx.lineTo(dx0 + dw * 0.52, spikeH * 0.85);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  ctx.restore();

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.scale(zoom, zoom);
  ctx.translate(-snapCamX, -snapCamY);

  // 3. Waypoints (glowing portal arrows with destination names)
  const wptImg = getImage('/assets/ui/wpt0.png');
  for (const wp of map.waypoints) {
    const wx = (wp.minX + wp.maxX) / 2;
    const wy = (wp.minY + wp.maxY) / 2;
    const bob = Math.sin(time * 0.005) * 3;
    const destMeta = catalog.mapsMeta.find((m) => m.id === wp.targetMapId);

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

    // Active quest indicator: ! (chưa nhận), ? xanh (xong mục tiêu, chờ trả), ? bạc (đang làm)
    if (state.playerTask) {
      const activeQuest = getActiveQuestDef(state.playerTask.taskId);
      if (isQuestNpcMatch(activeQuest, npcSpawn.id)) {
        const qBob = Math.sin(time * 0.007) * 2.5;
        const step = state.playerTask.step;
        const mark = step === 0 ? '!' : '?';
        const color = step === 0 ? '#facc15' : step === 2 ? '#4ade80' : '#cbd5e1';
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
          ? { core: 'rgba(168,85,247,0.48)', rim: 'rgba(56,189,248,0.85)', spark: '#c084fc' } // Tử Lôi Diệu Thiên Long
          : mob.templateId === 141
            ? { core: 'rgba(249,115,22,0.5)', rim: 'rgba(250,204,21,0.9)', spark: '#fb923c' } // Hỏa Kỳ Lân
            : mob.templateId === 166
              ? { core: 'rgba(217,119,6,0.42)', rim: 'rgba(74,222,128,0.8)', spark: '#fcd34d' } // Sơn Tinh
              : mob.templateId === 167
                ? { core: 'rgba(14,165,233,0.45)', rim: 'rgba(103,232,249,0.88)', spark: '#38bdf8' } // Thủy Tinh
                : mob.templateId === 17
                  ? { core: 'rgba(56,189,248,0.48)', rim: 'rgba(186,230,253,0.9)', spark: '#7dd3fc' } // Kiếm Quỷ Băng Giá
                  : mob.templateId === 219
                    ? { core: 'rgba(129,140,248,0.5)', rim: 'rgba(165,243,252,0.92)', spark: '#a5b4fc' } // Băng Ma Quỷ Vương
                    : mob.templateId === 7
                      ? { core: 'rgba(147,51,234,0.42)', rim: 'rgba(245,158,11,0.85)', spark: '#e879f9' } // Quỷ Nhãn Vương
                      : { core: 'rgba(220,38,38,0.5)', rim: 'rgba(251,191,36,0.92)', spark: '#f87171' }; // Tướng giặc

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
        // Crackling lightning bolts around Tử Lôi Diệu Thiên Long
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
    const frameIdx = Math.floor(time / frameInterval) % Math.max(1, walkFrames.length);
    const framePath = hurtFramePath ?? walkFrames[frameIdx];
    const frameImg = framePath ? getImage(framePath) : null;
    const scaleBoost = isGrandBoss ? 1.55 : isBoss ? 1.38 : 1;
    let drawH = 30 * scaleBoost;

    ctx.save();
    const shakeX = isHurt ? Math.sin(time * 0.09) * 2.5 : 0;
    ctx.translate(mx + shakeX, my);
    if (shouldFlipMobSprite(mob.templateId, mob.dir)) ctx.scale(-1, 1);

    if (frameImg) {
      // Monster frames are x4 PNGs; bosses render noticeably larger & more imposing
      const natW = frameImg.naturalWidth;
      const natH = frameImg.naturalHeight;
      const maxBaseH = isBoss ? 72 : 58;
      drawH = Math.min(maxBaseH, Math.max(20, natH / (isBoss ? 2.6 : 3.4))) * (isBoss ? 1.15 : 1);
      const dw = drawH * (natW / Math.max(1, natH));
      if (isHurt) {
        ctx.globalAlpha = 0.78;
      }
      ctx.drawImage(frameImg, -dw / 2, -drawH, dw, drawH);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = isHurt ? '#ffffff' : '#b91c1c';
      ctx.fillRect(-10, -24, 20, 24);
    }
    ctx.restore();

    if (isSelected) {
      const ab = Math.sin(time * 0.01) * 3;
      const focusImg = getImage('/assets/ui/arrow.png');
      if (focusImg) {
        ctx.drawImage(focusImg, mx - 6, my - drawH - 30 + ab, 12, 14);
      }
    }

    const barW = isGrandBoss ? 72 : isBoss ? 56 : 30;
    const barY = my - drawH - 10;
    const pct = Math.max(0, Math.min(1, mob.hp / Math.max(1, mob.maxHp)));
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillRect(mx - barW / 2 - 1, barY - 1, barW + 2, isBoss ? 6.5 : 5);
    ctx.fillStyle = isGrandBoss ? '#ef4444' : isBoss ? '#f59e0b' : '#ef4444';
    ctx.fillRect(mx - barW / 2, barY, barW * pct, isBoss ? 4.5 : 3);

    const starPrefix = isGrandBoss ? '★★ ' : isBoss ? '★ ' : '';
    drawTag(
      ctx,
      mx,
      barY - 6,
      `${starPrefix}${tpl.name} Lv.${mob.level}`,
      isGrandBoss ? '#fde047' : isBoss ? '#fbbf24' : '#ffffff',
      isBoss ? 'rgba(42, 12, 12, 0.86)' : 'rgba(18, 12, 8, 0.74)',
      isBoss ? 8 : 7,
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
  const orderedPlayers = [...state.players].sort((a, b) =>
    a.id === state.selfId ? 1 : b.id === state.selfId ? -1 : 0,
  );
  for (const pl of orderedPlayers) {
    const activeSkillFx = findLatestPlayerSkillFx(state.fxList, pl.id, time);
    drawAuthenticPlayer(ctx, pl, pl.id === state.selfId, time, catalog, activeSkillFx);
    const bubble = state.bubbles.get(pl.id);
    if (bubble && time < bubble.until) {
      drawSpeechBubble(ctx, pl.x, pl.y - 62, bubble.text);
    }
  }

  // 8. Authentic Skill & Attack VFX (nj_skill + nj_effect + nj_arrow)
  for (const fx of state.fxList) {
    const age = time - fx.timestamp;
    if (fx.kind === 'skill') {
      drawSkillFx(ctx, fx, age, state.players);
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

  if (map.zoneTheme === 'snow' || map.zoneTheme === 'ice_cave' || map.zoneTheme === 'cave') {
    const worldW = map.tmw * map.tileSize;
    const worldH = map.tmh * map.tileSize;
    const count = map.zoneTheme === 'snow' ? 36 : map.zoneTheme === 'ice_cave' ? 24 : 18;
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
      } else {
        const windDrift = map.zoneTheme === 'snow' ? 0.018 : 0.006;
        const fallSpeed = map.zoneTheme === 'snow' ? 0.028 + (i % 4) * 0.006 : 0.018 + (i % 3) * 0.005;
        const px = ((seed * 19.7 + time * windDrift + Math.sin(time * 0.0018 + i) * 12) % worldW + worldW) % worldW;
        const py = ((seed * 13.1 + time * fallSpeed) % worldH + worldH) % worldH;
        const s = map.zoneTheme === 'snow' ? 2.0 + (i % 3) * 0.9 : 1.8 + (i % 2) * 0.8;
        ctx.globalAlpha = map.zoneTheme === 'snow' ? 0.45 + 0.35 * Math.abs(Math.sin(time * 0.002 + i)) : 0.35 + 0.35 * Math.abs(Math.sin(time * 0.003 + i));
        ctx.fillStyle = map.zoneTheme === 'ice_cave' ? '#bae6fd' : '#ffffff';
        ctx.fillRect(px, py, s, s);
      }
    }
    ctx.restore();
  }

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
): boolean {
  const headPart = getPartDef(headPartId);
  const bodyPart = getPartDef(bodyPartId);
  const legPart = getPartDef(legPartId);
  if (!headPart || !bodyPart || !legPart) return false;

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
        const w = img.naturalWidth / 2;
        const h = img.naturalHeight / 2;
        const auraColor = getUpgradeAuraColor(weaponUpgrade);
        const pulse = auraColor ? 0.5 + 0.3 * Math.sin(time * 0.008) : 0;

        ctx.save();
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
  const layers: Array<{ slot: number; part: typeof headPart }> = [
    { slot: 0, part: headPart },
    { slot: 1, part: legPart },
    { slot: 2, part: bodyPart },
  ];

  let drewAny = false;
  for (const { slot, part } of layers) {
    const ci = frame[slot];
    const pIdx = ci[0];
    const pi = part.pi[pIdx] ?? part.pi[1] ?? part.pi[0];
    if (!pi || pi.id <= 0) continue;
    const rawImg = getPartImage(pi.id);
    if (!rawImg) continue;
    const img: HTMLImageElement | HTMLCanvasElement =
      slot === 0 && bossAura ? getTintedHeadImage(rawImg, pi.id, bossAura) : rawImg;

    // public/assets/parts/*.png are x2 sprites -> divide by 2 to match x1 CharInfo offsets!
    const w = rawImg.naturalWidth / 2;
    const h = rawImg.naturalHeight / 2;

    const rawMaskImg = slot === 0 && maskIconId > 0 ? getImage(getIconUrl(maskIconId)) : null;
    const maskImg = rawMaskImg ? getCutoutMaskImage(rawMaskImg, maskIconId) : null;
    const maskW = 12;
    const maskH = 8;
    const maskLocalX = w - 13.6;
    const maskLocalY = h - 10.8;

    if (dir >= 0) {
      const dx = x + ci[1] + pi.dx;
      const dy = y - ci[2] + pi.dy;
      ctx.drawImage(img, Math.round(dx), Math.round(dy), w, h);
      if (maskImg) {
        ctx.drawImage(maskImg, dx + maskLocalX, dy + maskLocalY, maskW, maskH);
      }
    } else {
      // Exact mirror of unity/Char.cs transform=2, anchor=24 (TOP|RIGHT)
      const anchorX = x - ci[1] - pi.dx;
      const anchorY = y - ci[2] + pi.dy;
      ctx.save();
      ctx.translate(Math.round(anchorX), Math.round(anchorY));
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0, w, h);
      if (maskImg) {
        ctx.drawImage(maskImg, maskLocalX, maskLocalY, maskW, maskH);
      }
      ctx.restore();
    }
    drewAny = true;
  }

  return drewAny;
}

function drawAuthenticPlayer(
  ctx: CanvasRenderingContext2D,
  pl: PublicPlayerState,
  isSelf: boolean,
  time: number,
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

  // Buff aura
  if (pl.buffActiveUntil > time && !isDead) {
    const pulse = 0.24 + 0.1 * Math.sin(time * 0.01);
    ctx.fillStyle = color;
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    ctx.ellipse(x, y - 18, 18, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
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
  if (!isDead && activeSkillFx) {
    const sp = getSkillPaint(activeSkillFx.skillId ?? pl.lastSkillId ?? 0);
    if (sp) {
      const steps = activeSkillFx.inAir && sp.fly.length > 0 ? sp.fly : sp.stand;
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
    // Guard against epoch-vs-monotonic mismatch on remote lastAttackAt
    const safeLastAtk = isSelf && pl.lastAttackAt <= time + 1000 ? pl.lastAttackAt : -99999;
    cf = selectCharFrame(pl.state === 'attack' && !activeSkillFx ? 'stand' : pl.state, time, safeLastAtk, pl.name.charCodeAt(0));
  }

  // Lock character facing to attack/finishing direction during the swing even when player is moving
  const renderDir =
    !isDead && activeSkillFx && activeSkillFx.dir && time - activeSkillFx.timestamp < 260
      ? activeSkillFx.dir
      : pl.dir;

  const activeBossAura = !isDead && (pl.bossAura === 'gold' || pl.bossAura === 'red') ? pl.bossAura : null;
  if (activeBossAura) {
    drawBossSlayerAura(ctx, x, y, time, activeBossAura, 'back');
  }

  // Hovering pet companion (e.g. Dơi đen) behind upper shoulder
  if (petItem && !isDead) {
    const petImg = getImage(getIconUrl(petItem.iconId));
    if (petImg) {
      const bob = Math.sin(time * 0.0065 + x * 0.04) * 3.5;
      const px = x - renderDir * 17;
      const py = y - 30 + bob;
      const aspect = petImg.naturalHeight / Math.max(1, petImg.naturalWidth);
      const pw = Math.min(18, Math.max(13, petImg.naturalWidth / 2));
      const ph = pw * aspect;
      ctx.save();
      ctx.translate(Math.round(px), Math.round(py));
      const rg = ctx.createRadialGradient(0, 0, 1, 0, 0, 11);
      rg.addColorStop(0, 'rgba(168, 85, 247, 0.35)');
      rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      if (renderDir < 0) ctx.scale(-1, 1);
      ctx.drawImage(petImg, -pw / 2, -ph / 2, pw, ph);
      ctx.restore();
    }
  }

  const maskIconId = maskItem ? maskItem.iconId : 0;
  ctx.save();
  if (isDead) {
    ctx.translate(x, y);
    ctx.rotate((pl.dir * Math.PI) / 2);
    ctx.globalAlpha = 0.65;
    drawPartAssembly(ctx, 0, 0, pl.dir, 21, headPartId, bodyPartId, legPartId, weaponPartId, pl.weaponUpgrade, time, null, maskIconId);
  } else {
    drawPartAssembly(ctx, x, y, renderDir, cf, headPartId, bodyPartId, legPartId, weaponPartId, pl.weaponUpgrade, time, activeBossAura, maskIconId);
  }
  ctx.restore();

  if (activeBossAura) {
    drawBossSlayerAura(ctx, x, y, time, activeBossAura, 'front');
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
  const wpnBadge = pl.weaponUpgrade > 0 ? ` +${pl.weaponUpgrade}` : '';
  const pkTag = pkPoints > 0 ? ` [HC ${pkPoints}]` : '';
  drawTag(ctx, x, y - 50, `${pl.name} [${pl.level}]${wpnBadge}${pkTag}`, nameColor, nameBg, 7.5);
  if (!isSelf) {
    const pct = Math.max(0, Math.min(1, pl.hp / Math.max(1, pl.maxHp)));
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x - 13, y - 46, 26, 3);
    ctx.fillStyle = pl.pkMode ? '#ef4444' : '#22c55e';
    ctx.fillRect(x - 13, y - 46, 26 * pct, 3);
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
  tintColor?: string,
): boolean {
  if (frameIdx < 0 || frameIdx >= eff.frames.length) return false;

  // Avoid blinking blanks when nj_effect contains { idImg: 0 } spacer frames
  let f = eff.frames[frameIdx];
  let fadeAlpha = 1;
  if (!f || f.idImg <= 0) {
    if (frameIdx > 0 && eff.frames[frameIdx - 1]?.idImg > 0) {
      f = eff.frames[frameIdx - 1];
      fadeAlpha = Math.max(0.15, 0.65 * (1 - subProgress));
    } else {
      return false;
    }
  }
  const sprite = getSkillSprite(f.idImg);
  if (!sprite) return false;

  // Gentle fade-out on the last frame so animations dissipate smoothly
  if (frameIdx === eff.frames.length - 1) {
    fadeAlpha *= Math.max(0.25, 1 - subProgress * 0.65);
  }

  const scaleEase = 1 + (frameIdx === 0 ? (subProgress - 0.5) * 0.14 : subProgress * 0.06);
  const w = (sprite.img.naturalWidth / sprite.scale) * scaleEase;
  const h = (sprite.img.naturalHeight / sprite.scale) * scaleEase;
  const fx = anchorX + (dir >= 0 ? f.dx : -f.dx);
  const fy = anchorY + f.dy;

  ctx.save();
  ctx.translate(Math.round(fx), Math.round(fy));
  if (dir < 0) ctx.scale(-1, 1);

  if (tintColor) {
    // Subtle elemental halo without shadowBlur (much crisper & faster on iPhone Safari)
    const r = Math.max(10, Math.min(28, Math.max(w, h) * 0.42));
    ctx.globalAlpha = 0.22 * fadeAlpha;
    const rg = ctx.createRadialGradient(0, 0, 1, 0, 0, r);
    rg.addColorStop(0, tintColor);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = fadeAlpha;
  ctx.drawImage(sprite.img, -w / 2, -h / 2, w, h);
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
  const easeOut = 1 - Math.pow(1 - progress, 2.6);
  const alpha = (1 - Math.pow(progress, 1.5)) * 0.85;
  const radius = classId === 5 ? 24 + easeOut * 16 : classId === 6 ? 20 + easeOut * 18 : 17 + easeOut * 14;
  const startAng = -1.25 + easeOut * 0.35;
  const endAng = 0.95 + easeOut * 0.25;

  ctx.save();
  ctx.translate(Math.round(x + dir * (10 + easeOut * 8)), Math.round(y - 19));
  if (dir < 0) ctx.scale(-1, 1);

  // Outer elemental ribbon
  ctx.globalAlpha = alpha * 0.55;
  ctx.strokeStyle = color;
  ctx.lineWidth = (classId === 5 ? 9 : 6.5) * (1 - progress * 0.55);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, radius, startAng, endAng);
  ctx.stroke();

  // Crisp inner highlight core
  ctx.globalAlpha = alpha * 0.85;
  ctx.strokeStyle = '#fff8dc';
  ctx.lineWidth = 2.2 * (1 - progress * 0.6);
  ctx.beginPath();
  ctx.arc(0, 0, radius - 1, startAng + 0.15, endAng - 0.1);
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

  // Subtle expanding aura ring for self-buff skills (no targetX)
  if (fx.targetX === undefined && age < 620) {
    const bp = age / 620;
    ctx.save();
    ctx.globalAlpha = (1 - bp) * 0.72;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.8 * (1 - bp * 0.4);
    ctx.beginPath();
    ctx.ellipse(originX, originY - 16, 12 + bp * 34, 9 + bp * 22, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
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
      if (eff && drawEffectFrame(ctx, eff, effFrameIdx, originX + dir * step.e0dx, originY + step.e0dy, dir, subP, color)) {
        drewCastSprite = true;
      }
    }
    if (step.effS1Id > 0) {
      const eff = getSkillEffect(step.effS1Id);
      if (eff && drawEffectFrame(ctx, eff, effFrameIdx, originX + dir * step.e1dx, originY + step.e1dy, dir, subP, color)) {
        drewCastSprite = true;
      }
    }
    if (step.effS2Id > 0) {
      const eff = getSkillEffect(step.effS2Id);
      if (eff && drawEffectFrame(ctx, eff, effFrameIdx, originX + dir * step.e2dx, originY + step.e2dy, dir, subP, color)) {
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
          const tailLen = isShuriken ? 26 : 34;
          const tx = px - Math.cos(angle) * tailLen * Math.min(1, p * 3);
          const ty = py - Math.sin(angle) * tailLen * Math.min(1, p * 3);
          const grad = ctx.createLinearGradient(tx, ty, px, py);
          grad.addColorStop(0, 'rgba(255,255,255,0)');
          grad.addColorStop(1, color);
          ctx.strokeStyle = grad;
          ctx.lineWidth = isShuriken ? 4 : 2.8;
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
          ctx.translate(Math.round(px), Math.round(py));
          if (sprite) {
            const w = sprite.img.naturalWidth / sprite.scale;
            const h = sprite.img.naturalHeight / sprite.scale;
            // Crisp elemental backing glow without shadowBlur
            ctx.globalAlpha = 0.32;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(0, 0, Math.max(6, Math.max(w, h) * 0.45), 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            if (isShuriken) {
              ctx.rotate(projAge * 0.035 * dir);
            } else {
              ctx.rotate(angle);
              if (Math.abs(angle) > Math.PI / 2) {
                ctx.scale(1, -1);
              }
            }
            ctx.drawImage(sprite.img, -w / 2, -h / 2, w, h);
          } else {
            // Immediate elemental projectile fallback while PNG downloads
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(0, 0, isShuriken ? 6 : 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fff8dc';
            ctx.beginPath();
            ctx.arc(0, 0, 2.4, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
          drewCastSprite = true;
        }
      }
    }
  }

  // Always render a crisp dynamic slash arc on non-buff attacks when no cast sprite is active yet
  // (guarantees players never see "only the character's arm swinging"!)
  if (fx.targetX !== undefined && age < 260 && (!drewCastSprite || !hasProjectile)) {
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
        // Colored shockwave ring & crisp spark cross (replaces washed-out white circle flash)
        if (ringP >= 0 && ringP < 1) {
          ctx.save();
          ctx.translate(Math.round(tgt.x), Math.round(tgt.y - 16));
          ctx.globalAlpha = (1 - ringP) * 0.85;
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.8 * (1 - ringP * 0.6);
          ctx.beginPath();
          ctx.arc(0, 0, 6 + ringP * 18, 0, Math.PI * 2);
          ctx.stroke();

          // Diagonal spark flare
          const sLen = 6 + (1 - ringP) * 10;
          ctx.strokeStyle = '#fff3b0';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(-sLen, -sLen * 0.4);
          ctx.lineTo(sLen, sLen * 0.4);
          ctx.moveTo(sLen * 0.4, -sLen);
          ctx.lineTo(-sLen * 0.4, sLen);
          ctx.stroke();
          ctx.restore();
        }
        if (hitEff && hitFrame < hitEff.frames.length) {
          drawEffectFrame(ctx, hitEff, hitFrame, tgt.x, tgt.y - 12, dir, hitSubP, color);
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
  const w = ctx.measureText(text).width + 7;
  const h = fontSize + 4;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 3);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, x, y + 0.5);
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
  ctx.fillStyle = '#141c24';
  ctx.fillRect(0, 0, w, h);

  const sx = w / Math.max(1, map.tmw);
  const sy = h / Math.max(1, map.tmh);

  for (let ty = 0; ty < map.tmh; ty++) {
    for (let tx = 0; tx < map.tmw; tx++) {
      const flag = map.types[ty * map.tmw + tx] ?? 0;
      if ((flag & TILE_FLAGS.T_SOLIDGROUND) !== 0) {
        ctx.fillStyle = '#5c4632';
        ctx.fillRect(tx * sx, ty * sy, Math.ceil(sx), Math.ceil(sy));
      } else if ((flag & TILE_FLAGS.T_TOP) !== 0) {
        ctx.fillStyle = '#68a357';
        ctx.fillRect(tx * sx, ty * sy, Math.ceil(sx), Math.max(1.5, Math.ceil(sy)));
      }
    }
  }

  ctx.fillStyle = '#fde047';
  for (const wp of map.waypoints) {
    const wx = ((wp.minX + wp.maxX) / 2 / map.tileSize) * sx;
    const wy = ((wp.minY + wp.maxY) / 2 / map.tileSize) * sy;
    ctx.fillRect(wx - 2.5, wy - 2.5, 5, 5);
  }

  ctx.fillStyle = '#38bdf8';
  for (const npc of map.npcs) {
    const nx = (npc.x / map.tileSize) * sx;
    const ny = (npc.y / map.tileSize) * sy;
    ctx.fillRect(nx - 2, ny - 2, 4, 4);
  }

  ctx.fillStyle = '#f87171';
  for (const m of mobs) {
    if (!m.alive) continue;
    const mx = (m.x / map.tileSize) * sx;
    const my = (m.y / map.tileSize) * sy;
    ctx.fillRect(mx - 1.5, my - 1.5, 3, 3);
  }

  for (const p of players) {
    const px = (p.x / map.tileSize) * sx;
    const py = (p.y / map.tileSize) * sy;
    ctx.fillStyle = p.id === selfId ? '#4ade80' : '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, p.id === selfId ? 3 : 2, 0, Math.PI * 2);
    ctx.fill();
  }
}
