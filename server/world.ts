import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { WebSocket } from 'ws';
import {
  TILE_FLAGS,
  extractSkillOption,
  getSkillCooldownMs,
  getSkillLevelData,
  getSkillManaCost,
  type ActiveEffect,
  type ChatMessage,
  type FloatingFxEvent,
  type ItemDropState,
  type ItemInstance,
  type MapTemplate,
  type MobRuntimeState,
  type NpcDialogPayload,
  type PlayerActionState,
  type PrivatePlayerData,
  type PublicPlayerState,
  type ServerWsMessage,
  type TradePartyState,
} from '../shared/types.ts';
import {
  HIDDEN_MOTO_ACTIVE_FLAG,
  HIDDEN_MOTO_DONE_FLAG,
  HIDDEN_MOTO_QUEST,
  HIDDEN_MOTO_RUMOR_FLAG,
  HIDDEN_MOTO_TARGET,
  HIDDEN_MOTO_UNLOCK_LEVEL,
  doesMobMatchQuest,
  getActiveQuestDef,
  getHiddenMotoState,
  getQuestNpcMapName,
  getQuestNpcName,
  isQuestNpcMatch,
  setHiddenMotoProgressInIds,
  type QuestDef,
  type QuestType,
} from '../shared/tasks.ts';
import {
  MAX_BAG_SLOTS,
  MAX_ITEM_STACK,
  getRarityMeta,
  isEquippableItemType,
  isStackableItemType,
  rollEquipmentRarity,
} from '../shared/rarity.ts';
import {
  CLASS_SWITCH_SCROLL_ID,
  CLASS_SWITCH_SCROLL_PRICE,
  MOTO_ITEM_ID,
  backfillMissingItemOptions,
  consolidateStackableBag,
  createItemInstance,
  findGroundY,
  gameData,
  getAuthenticOptionsForTemplate,
  getClassPrimaryColor,
  getClassStarterWeapon,
  getClassTemplate,
  getItemTemplate,
  getMap,
  getMobTemplate,
  getNpcTemplate,
  getSkillTemplate,
  getStore,
  getTileType,
  getWeaponRequiredClass,
  isPureSolidWall,
  isWalkableSurface,
  isWallBlockingMove,
  recomputePlayerStats,
} from './gameData.ts';
import {
  areFriends,
  getPrivateChatHistory,
  getSocialState,
  getTopPlayers,
  persistPlayerSnapshot,
  removeFriendship,
  respondFriendRequest,
  savePrivateMessage,
  sendFriendRequest,
} from './accounts.ts';
import {
  VOID_BOSS_BY_MAP_ID,
  formatCountdown,
  type RewardItemSpec,
} from '../shared/events.ts';
import {
  buildEventsStatePayload,
  claimBossQuestData,
  claimDailyQuestData,
  claimLoginRewardData,
  clearCachedPlayerEvents,
  finalizeVoidBossDefeat,
  flushAllDirtyBossCycles,
  getBossStatusSnapshot,
  getVoidBossRuntimeIfLoaded,
  grantOfflineCurrencyReward,
  initVoidBossCycles,
  recordVoidBossDamage,
  tickBossSchedule,
  trackDailyProgress,
} from './events.ts';

const ZONES_PER_MAP = 1;
const TICK_MS = 100; // 10Hz server authority loop (fast, crisp, low CPU)
const SAFE_MAP_IDS = new Set([1, 10, 22, 27, 72]); // Schools & Villages
const MAX_PK_POINTS = 10;
const MOBS_PER_PK_DECAY = 5;
const DUEL_STAKE_YEN = 5000;

interface ClientConn {
  ws: WebSocket;
  player: PrivatePlayerData;
  cooldowns: Map<number, number>;
  lastMoveSentAt: number;
  lastHpRegenAt: number;
  lastEffectTickAt: number;
  lastWaypointAt: number;
  lastChatAt: number;
  deadUntil: number;
  lastNpcId?: number;
}

// Persisted timed consumable effects (30-min / 3-day food buffs survive refreshes & restarts)
const EFFECTS_FILE = path.resolve(process.cwd(), 'server', 'data', 'playerEffects.json');
let persistedEffects: Record<string, ActiveEffect[]> = {};
let effectsSaveTimer: NodeJS.Timeout | null = null;
try {
  if (fs.existsSync(EFFECTS_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(EFFECTS_FILE, 'utf-8'));
    if (parsed && typeof parsed === 'object') {
      persistedEffects = parsed as Record<string, ActiveEffect[]>;
    }
  }
} catch {
  persistedEffects = {};
}

function scheduleSavePersistedEffects(): void {
  if (effectsSaveTimer) return;
  effectsSaveTimer = setTimeout(() => {
    effectsSaveTimer = null;
    try {
      const now = Date.now();
      const cleaned: Record<string, ActiveEffect[]> = {};
      for (const [pid, list] of Object.entries(persistedEffects)) {
        const alive = (list || []).filter(
          (e) => e.expiresAt > now && (e.kind === 'food' || e.kind === 'exp_buff' || e.kind === 'boss_aura' || e.expiresAt - now > 5000),
        );
        if (alive.length > 0) cleaned[pid] = alive;
      }
      persistedEffects = cleaned;
      fs.writeFileSync(EFFECTS_FILE, JSON.stringify(cleaned));
    } catch (err) {
      console.error('Failed saving playerEffects.json:', err);
    }
  }, 800);
}

function getActiveEffects(p: PrivatePlayerData): ActiveEffect[] {
  if (!Array.isArray(p.activeEffects)) p.activeEffects = [];
  return p.activeEffects;
}

function upsertActiveEffect(p: PrivatePlayerData, effect: ActiveEffect): void {
  const list = getActiveEffects(p).filter((e) => e.id !== effect.id && e.expiresAt > Date.now());
  list.push(effect);
  p.activeEffects = list;
  if (effect.kind === 'food' || effect.kind === 'exp_buff' || effect.kind === 'boss_aura') {
    persistedEffects[p.id] = list.filter((e) => e.kind === 'food' || e.kind === 'exp_buff' || e.kind === 'boss_aura');
    scheduleSavePersistedEffects();
  }
}

function loadPersistedEffectsForPlayer(p: PrivatePlayerData): void {
  const now = Date.now();
  const saved = (persistedEffects[p.id] ?? []).filter((e) => e.expiresAt > now);
  p.activeEffects = saved;
  const auraEff = saved.find((e) => e.kind === 'boss_aura');
  if (auraEff) {
    p.bossAura = auraEff.id === 'boss_aura_red' ? 'red' : 'gold';
  }
  if (saved.length > 0) {
    persistedEffects[p.id] = saved;
  } else {
    delete persistedEffects[p.id];
  }
}

interface ConsumableSpec {
  kind: 'hp_instant' | 'mp_instant' | 'food';
  hpPerTick: number;
  mpPerTick: number;
  instantHp?: number;
  instantMp?: number;
  durationMs: number;
}

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

// Authentic values matching classic NSO: HP & MP potions heal instantly; Food grants timed regen + countdown!
const CONSUMABLE_SPECS: Record<number, ConsumableSpec> = {
  // HP Potions (full total heal in 1 crisp burst: 6 ticks x per-tick amount)
  13: { kind: 'hp_instant', hpPerTick: 0, mpPerTick: 0, instantHp: 150, durationMs: 0 },
  14: { kind: 'hp_instant', hpPerTick: 0, mpPerTick: 0, instantHp: 540, durationMs: 0 },
  15: { kind: 'hp_instant', hpPerTick: 0, mpPerTick: 0, instantHp: 1380, durationMs: 0 },
  16: { kind: 'hp_instant', hpPerTick: 0, mpPerTick: 0, instantHp: 2400, durationMs: 0 },
  17: { kind: 'hp_instant', hpPerTick: 0, mpPerTick: 0, instantHp: 3900, durationMs: 0 },
  565: { kind: 'hp_instant', hpPerTick: 0, mpPerTick: 0, instantHp: 9000, durationMs: 0 },
  // MP Potions (instant restore)
  18: { kind: 'mp_instant', hpPerTick: 0, mpPerTick: 0, instantMp: 150, durationMs: 0 },
  19: { kind: 'mp_instant', hpPerTick: 0, mpPerTick: 0, instantMp: 500, durationMs: 0 },
  20: { kind: 'mp_instant', hpPerTick: 0, mpPerTick: 0, instantMp: 1000, durationMs: 0 },
  21: { kind: 'mp_instant', hpPerTick: 0, mpPerTick: 0, instantMp: 2000, durationMs: 0 },
  22: { kind: 'mp_instant', hpPerTick: 0, mpPerTick: 0, instantMp: 3500, durationMs: 0 },
  566: { kind: 'mp_instant', hpPerTick: 0, mpPerTick: 0, instantMp: 5000, durationMs: 0 },
  // Food (every 0.5s HP & MP regen for 30 minutes or 3 days)
  23: { kind: 'food', hpPerTick: 3, mpPerTick: 3, instantHp: 3, instantMp: 3, durationMs: 30 * MINUTE },
  24: { kind: 'food', hpPerTick: 20, mpPerTick: 20, instantHp: 20, instantMp: 20, durationMs: 30 * MINUTE },
  25: { kind: 'food', hpPerTick: 30, mpPerTick: 30, instantHp: 30, instantMp: 30, durationMs: 30 * MINUTE },
  26: { kind: 'food', hpPerTick: 40, mpPerTick: 40, instantHp: 40, instantMp: 40, durationMs: 30 * MINUTE },
  27: { kind: 'food', hpPerTick: 50, mpPerTick: 50, instantHp: 50, instantMp: 50, durationMs: 30 * MINUTE },
  29: { kind: 'food', hpPerTick: 60, mpPerTick: 60, instantHp: 60, instantMp: 60, durationMs: 30 * MINUTE },
  30: { kind: 'food', hpPerTick: 60, mpPerTick: 60, instantHp: 60, instantMp: 60, durationMs: 3 * DAY },
  249: { kind: 'food', hpPerTick: 40, mpPerTick: 40, instantHp: 40, instantMp: 40, durationMs: 3 * DAY },
  250: { kind: 'food', hpPerTick: 50, mpPerTick: 50, instantHp: 50, instantMp: 50, durationMs: 3 * DAY },
};

function formatDurationVi(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec >= 86400) return `${Math.round(sec / 86400)} ngày`;
  if (sec >= 60) return `${Math.round(sec / 60)} phút`;
  return `${sec} giây`;
}

function getSafeWaypointSpawn(destMap: MapTemplate, goX: number, goY: number): { x: number; y: number } {
  const maxX = destMap.tmw * destMap.tileSize - 36;
  const maxY = destMap.tmh * destMap.tileSize - 24;
  let sx = Math.max(24, Math.min(maxX, goX));
  let sy = Math.max(24, Math.min(maxY, goY));

  // Push spawn clearly outside any return waypoint so players NEVER bounce back to the previous map
  for (const rwp of destMap.waypoints) {
    const padX = 28;
    const padY = 34;
    const inside =
      sx >= rwp.minX - padX &&
      sx <= rwp.maxX + padX &&
      sy >= rwp.minY - padY &&
      sy <= rwp.maxY + padY;
    if (!inside) continue;

    const mapMidX = (destMap.tmw * destMap.tileSize) / 2;
    const wpMidX = (rwp.minX + rwp.maxX) / 2;
    if (rwp.maxX - rwp.minX <= 48) {
      // Vertical side portal (left or right edge) -> place clearly inside safe buffer (padX=18)
      if (wpMidX < mapMidX) {
        sx = Math.min(maxX, rwp.maxX + 48);
      } else {
        sx = Math.max(24, rwp.minX - 48);
      }
    } else {
      // Horizontal top/bottom portal -> clear vertical buffer (padY=26)
      if (rwp.minY <= 48) {
        sy = Math.min(maxY, rwp.maxY + 62);
      } else {
        sy = Math.max(24, rwp.minY - 62);
      }
      sx = Math.min(maxX, Math.max(24, wpMidX < mapMidX ? rwp.maxX + 48 : rwp.minX - 48));
    }
  }
  return { x: sx, y: sy };
}

interface ZoneState {
  mapId: number;
  zoneId: number;
  map: MapTemplate;
  players: Map<string, ClientConn>;
  mobs: Map<string, MobRuntimeState>;
  mobRespawnAt: Map<string, number>;
  drops: Map<string, ItemDropState>;
}

const zones = new Map<string, ZoneState>();
const allClients = new Map<string, ClientConn>();

function zoneKey(mapId: number, zoneId: number): string {
  return `${mapId}:${zoneId}`;
}

function toPublicPlayer(p: PrivatePlayerData): PublicPlayerState {
  const now = Date.now();
  const effects = getActiveEffects(p);
  const stealthEff = effects.find((e) => e.kind === 'buff' && e.buffKey === 'stealth' && e.expiresAt > now);
  const shieldEff = effects.find(
    (e) =>
      e.kind === 'buff' &&
      (e.buffKey === 'decoy' || e.buffKey === 'mana_guard' || e.buffKey === 'ice_shield' || e.buffKey === 'resist_aura') &&
      e.expiresAt > now,
  );
  const cloneEff = effects.find((e) => e.kind === 'buff' && e.buffKey === 'clone' && e.expiresAt > now);
  return {
    id: p.id,
    name: p.name,
    gender: p.gender,
    hair: p.hair,
    classId: p.classId,
    level: p.level,
    x: p.x,
    y: p.y,
    vx: p.vx,
    vy: p.vy,
    dir: p.dir,
    state: p.state,
    hp: p.hp,
    maxHp: p.maxHp,
    mp: p.mp,
    maxMp: p.maxMp,
    weaponTemplateId: p.weaponTemplateId,
    weaponUpgrade: p.weaponUpgrade,
    hatTemplateId: p.hatTemplateId,
    armorTemplateId: p.armorTemplateId,
    maskTemplateId: p.maskTemplateId ?? null,
    petTemplateId: p.petTemplateId ?? null,
    mountTemplateId: p.mountTemplateId ?? null,
    buffActiveUntil: p.buffActiveUntil,
    bossAura: p.bossAura ?? null,
    pkMode: Boolean(p.pkMode),
    pkPoints: p.pkPoints ?? 0,
    stealthUntil: stealthEff ? stealthEff.expiresAt : 0,
    shieldUntil: shieldEff ? shieldEff.expiresAt : 0,
    cloneUntil: cloneEff ? cloneEff.expiresAt : 0,
    lastSkillId: p.lastSkillId,
    lastAttackAt: p.lastAttackAt,
  };
}

interface InternalTradeOffer {
  playerId: string;
  yen: number;
  items: Array<{ uid: string; quantity: number }>;
  locked: boolean;
  confirmed: boolean;
}

interface InternalTradeSession {
  tradeId: string;
  a: InternalTradeOffer;
  b: InternalTradeOffer;
  mapId: number;
}

interface InternalInvite {
  inviteId: string;
  fromId: string;
  toId: string;
  createdAt: number;
}

interface InternalDuelSession {
  duelId: string;
  aId: string;
  bId: string;
  mapId: number;
  stakeYen: number;
  startedAt: number;
}

const tradeInvites = new Map<string, InternalInvite>(); // key = inviteId
const activeTrades = new Map<string, InternalTradeSession>(); // key = tradeId
const playerTradeMap = new Map<string, string>(); // key = playerId -> tradeId

const duelInvites = new Map<string, InternalInvite>(); // key = inviteId
const activeDuels = new Map<string, InternalDuelSession>(); // key = duelId
const playerDuelMap = new Map<string, string>(); // key = playerId -> duelId

function getLivePlayersSnapshotMap(): Map<string, PrivatePlayerData> {
  const out = new Map<string, PrivatePlayerData>();
  for (const [id, conn] of allClients.entries()) {
    out.set(id, conn.player);
  }
  return out;
}

async function pushSocialState(playerId: string): Promise<void> {
  const conn = allClients.get(playerId);
  if (!conn) return;
  const social = await getSocialState(playerId, getLivePlayersSnapshotMap());
  send(conn.ws, { type: 'social:state', social });
}

function buildTradePartyView(conn: ClientConn, offer: InternalTradeOffer): TradePartyState {
  const items: ItemInstance[] = [];
  for (const entry of offer.items) {
    const inst = conn.player.bag.find((i) => i.uid === entry.uid);
    if (!inst) continue;
    const safeQty = Math.max(1, Math.min(inst.quantity, Math.floor(entry.quantity)));
    items.push({ ...inst, quantity: safeQty });
  }
  return {
    playerId: conn.player.id,
    name: conn.player.name,
    yen: Math.max(0, Math.min(conn.player.yen, Math.floor(offer.yen))),
    items,
    locked: offer.locked,
    confirmed: offer.confirmed,
  };
}

function syncTradeSession(trade: InternalTradeSession): void {
  const connA = allClients.get(trade.a.playerId);
  const connB = allClients.get(trade.b.playerId);
  if (!connA || !connB) {
    closeTradeForPlayer(trade.a.playerId, 'Một bên đã rời khỏi máy chủ.');
    return;
  }
  const viewA = buildTradePartyView(connA, trade.a);
  const viewB = buildTradePartyView(connB, trade.b);
  send(connA.ws, { type: 'trade:state', trade: { tradeId: trade.tradeId, self: viewA, partner: viewB } });
  send(connB.ws, { type: 'trade:state', trade: { tradeId: trade.tradeId, self: viewB, partner: viewA } });
}

function closeTradeForPlayer(playerId: string, reason: string): void {
  const tradeId = playerTradeMap.get(playerId);
  if (!tradeId) return;
  const trade = activeTrades.get(tradeId);
  activeTrades.delete(tradeId);
  if (!trade) {
    playerTradeMap.delete(playerId);
    return;
  }
  playerTradeMap.delete(trade.a.playerId);
  playerTradeMap.delete(trade.b.playerId);
  const connA = allClients.get(trade.a.playerId);
  const connB = allClients.get(trade.b.playerId);
  if (connA) send(connA.ws, { type: 'trade:closed', reason });
  if (connB) send(connB.ws, { type: 'trade:closed', reason });
}

function getDuelOpponentId(playerId: string): string | null {
  const duelId = playerDuelMap.get(playerId);
  if (!duelId) return null;
  const duel = activeDuels.get(duelId);
  if (!duel) return null;
  return duel.aId === playerId ? duel.bId : duel.bId === playerId ? duel.aId : null;
}

function endDuel(duelId: string, winnerId: string, loserId: string, reason?: string, respawnLoser = true): void {
  const duel = activeDuels.get(duelId);
  if (!duel) return;
  activeDuels.delete(duelId);
  playerDuelMap.delete(duel.aId);
  playerDuelMap.delete(duel.bId);

  const winConn = allClients.get(winnerId);
  const loseConn = allClients.get(loserId);
  const stake = duel.stakeYen;

  let transferred = stake;
  if (loseConn) {
    transferred = Math.min(stake, Math.max(0, loseConn.player.yen));
    loseConn.player.yen = Math.max(0, loseConn.player.yen - transferred);
    if (respawnLoser) {
      loseConn.player.hp = loseConn.player.maxHp;
      loseConn.player.mp = loseConn.player.maxMp;
      loseConn.player.state = 'stand';
      joinZone(loseConn, loseConn.player.savedMapId || 22, 0);
    } else {
      loseConn.player.hp = Math.max(1, Math.round(loseConn.player.maxHp * 0.5));
      loseConn.player.mp = Math.max(1, Math.round(loseConn.player.maxMp * 0.5));
      loseConn.player.state = 'stand';
      send(loseConn.ws, { type: 'player:self', player: loseConn.player });
      const loseZone = zones.get(zoneKey(loseConn.player.mapId, loseConn.player.zoneId));
      if (loseZone) broadcastZone(loseZone, { type: 'player:publicUpdate', player: toPublicPlayer(loseConn.player) });
    }
    send(loseConn.ws, {
      type: 'duel:ended',
      won: false,
      opponentName: winConn?.player.name ?? 'Đối thủ',
      yenDelta: -transferred,
    });
    send(loseConn.ws, {
      type: 'toast',
      tone: 'warn',
      text: reason
        ? `${reason}${respawnLoser ? ' Đã đưa về điểm hồi sinh.' : ''}`
        : `Bạn thua tỷ thí trước ${winConn?.player.name ?? 'đối thủ'} (-${transferred.toLocaleString('vi-VN')} Yên)${respawnLoser ? ' và đã về điểm hồi sinh.' : '.'}`,
    });
    void persistPlayerSnapshot(loseConn.player, true);
  }

  if (winConn) {
    winConn.player.yen += transferred;
    send(winConn.ws, { type: 'player:self', player: winConn.player });
    send(winConn.ws, {
      type: 'duel:ended',
      won: true,
      opponentName: loseConn?.player.name ?? 'Đối thủ',
      yenDelta: transferred,
    });
    send(winConn.ws, {
      type: 'toast',
      tone: 'success',
      text: `Chúc mừng! Bạn thắng tỷ thí trước ${loseConn?.player.name ?? 'đối thủ'} (+${transferred.toLocaleString('vi-VN')} Yên).`,
    });
    const winZone = zones.get(zoneKey(winConn.player.mapId, winConn.player.zoneId));
    if (winZone) {
      broadcastZone(winZone, { type: 'player:publicUpdate', player: toPublicPlayer(winConn.player) });
      broadcastZone(winZone, {
        type: 'chat',
        msg: {
          id: `duel_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          channel: 'system',
          senderId: 'system',
          senderName: 'Tỷ thí',
          text: `⚔️ ${winConn.player.name} đã thắng tỷ thí trước ${loseConn?.player.name ?? 'đối thủ'} (+${transferred.toLocaleString('vi-VN')} Yên)!`,
          timestamp: Date.now(),
        },
      });
    }
    void persistPlayerSnapshot(winConn.player, true);
  }
}

function finalizeTradeSwap(trade: InternalTradeSession): void {
  const connA = allClients.get(trade.a.playerId);
  const connB = allClients.get(trade.b.playerId);
  if (!connA || !connB) {
    closeTradeForPlayer(trade.a.playerId, 'Một bên đã mất kết nối.');
    return;
  }
  const pA = connA.player;
  const pB = connB.player;
  if (pA.mapId !== pB.mapId || pA.hp <= 0 || pB.hp <= 0) {
    closeTradeForPlayer(pA.id, 'Hai người phải cùng bản đồ và còn sống để giao dịch.');
    return;
  }

  const yenA = Math.max(0, Math.floor(trade.a.yen));
  const yenB = Math.max(0, Math.floor(trade.b.yen));
  if (yenA > pA.yen || yenB > pB.yen) {
    closeTradeForPlayer(pA.id, 'Một bên không đủ Yên để hoàn tất giao dịch.');
    return;
  }

  // Validate all offered items still exist with sufficient quantity
  const resolvedA: Array<{ inst: ItemInstance; qty: number }> = [];
  for (const off of trade.a.items) {
    const inst = pA.bag.find((i) => i.uid === off.uid);
    const qty = Math.max(1, Math.floor(off.quantity));
    if (!inst || inst.quantity < qty) {
      closeTradeForPlayer(pA.id, 'Vật phẩm giao dịch đã thay đổi, giao dịch bị hủy.');
      return;
    }
    resolvedA.push({ inst, qty });
  }
  const resolvedB: Array<{ inst: ItemInstance; qty: number }> = [];
  for (const off of trade.b.items) {
    const inst = pB.bag.find((i) => i.uid === off.uid);
    const qty = Math.max(1, Math.floor(off.quantity));
    if (!inst || inst.quantity < qty) {
      closeTradeForPlayer(pA.id, 'Vật phẩm giao dịch đã thay đổi, giao dịch bị hủy.');
      return;
    }
    resolvedB.push({ inst, qty });
  }

  const takeItems = (bag: ItemInstance[], list: Array<{ inst: ItemInstance; qty: number }>): ItemInstance[] => {
    const moved: ItemInstance[] = [];
    for (const r of list) {
      const idx = bag.findIndex((i) => i.uid === r.inst.uid);
      if (idx === -1) continue;
      const cur = bag[idx];
      if (r.qty >= cur.quantity) {
        bag.splice(idx, 1);
        moved.push({
          ...cur,
          uid: `it_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        });
      } else {
        cur.quantity -= r.qty;
        moved.push({
          ...cur,
          uid: `it_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
          quantity: r.qty,
        });
      }
    }
    return moved;
  };

  // Dry-run trade swap to verify post-merge slot limits (<= MAX_BAG_SLOTS with 99-cap stacking) BEFORE mutating real bags
  const simBagA = pA.bag.map((it) => ({ ...it, options: it.options.map((o) => ({ ...o })) }));
  const simBagB = pB.bag.map((it) => ({ ...it, options: it.options.map((o) => ({ ...o })) }));
  const simToB = takeItems(simBagA, resolvedA);
  const simToA = takeItems(simBagB, resolvedB);
  const nextBagA = consolidateStackableBag([...simBagA, ...simToA]);
  const nextBagB = consolidateStackableBag([...simBagB, ...simToB]);

  if (nextBagA.length > MAX_BAG_SLOTS) {
    closeTradeForPlayer(pA.id, `${pA.name} không đủ ô trống hành trang!`);
    return;
  }
  if (nextBagB.length > MAX_BAG_SLOTS) {
    closeTradeForPlayer(pA.id, `${pB.name} không đủ ô trống hành trang!`);
    return;
  }

  // Execute atomic swap using the verified consolidated bags
  pA.bag = nextBagA;
  pB.bag = nextBagB;

  pA.yen = pA.yen - yenA + yenB;
  pB.yen = pB.yen - yenB + yenA;

  activeTrades.delete(trade.tradeId);
  playerTradeMap.delete(pA.id);
  playerTradeMap.delete(pB.id);

  send(connA.ws, { type: 'player:self', player: pA });
  send(connB.ws, { type: 'player:self', player: pB });
  send(connA.ws, { type: 'trade:closed', reason: 'Giao dịch thành công!' });
  send(connB.ws, { type: 'trade:closed', reason: 'Giao dịch thành công!' });
  send(connA.ws, { type: 'toast', tone: 'success', text: `Giao dịch với ${pB.name} thành công!` });
  send(connB.ws, { type: 'toast', tone: 'success', text: `Giao dịch với ${pA.name} thành công!` });
  void persistPlayerSnapshot(pA, true);
  void persistPlayerSnapshot(pB, true);
}

function send(ws: WebSocket, msg: ServerWsMessage): void {
  if (ws.readyState === 1 /* OPEN */) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastZone(zone: ZoneState, msg: ServerWsMessage, excludePlayerId?: string): void {
  const payload = JSON.stringify(msg);
  for (const conn of zone.players.values()) {
    if (excludePlayerId && conn.player.id === excludePlayerId) continue;
    if (conn.ws.readyState === 1) {
      conn.ws.send(payload);
    }
  }
}

function broadcastWorld(msg: ServerWsMessage): void {
  const payload = JSON.stringify(msg);
  for (const conn of allClients.values()) {
    if (conn.ws.readyState === 1) {
      conn.ws.send(payload);
    }
  }
}

const bossEvictTimers = new Map<number, ReturnType<typeof setTimeout>>();

async function pushEventsState(playerId: string): Promise<void> {
  const conn = allClients.get(playerId);
  if (!conn || conn.ws.readyState !== 1) return;
  try {
    const events = await buildEventsStatePayload(playerId);
    send(conn.ws, { type: 'events:state', events });
  } catch (err) {
    console.error('[world] pushEventsState failed:', err);
  }
}

function broadcastEventsStateAll(): void {
  for (const playerId of allClients.keys()) {
    void pushEventsState(playerId);
  }
}

function getBossLockMessage(targetMapId: number, fallbackName: string): string {
  const snap = getBossStatusSnapshot(targetMapId);
  if (!snap.def) return `${fallbackName} hiện đang bị phong ấn!`;
  if (snap.status === 'defeated') {
    return `${snap.def.name} đã bị hạ gục trong chu kỳ này! Khe nứt đã phong ấn — mở lại sau ${formatCountdown(snap.nextOpenMs - Date.now())}.`;
  }
  if (snap.status === 'expired') {
    return `Thời gian sự kiện đã hết! ${fallbackName} đã phong ấn lại — mở lại sau ${formatCountdown(snap.nextOpenMs - Date.now())}.`;
  }
  const cycleText = snap.def.cycleType === 'monthly' ? 'Trăng Khuyết đầu tháng (Ngày 1–3)' : 'Cuối tuần (T7–CN)';
  return `🔒 ${fallbackName} đang phong ấn! Mở theo chu kỳ ${cycleText} — còn ${formatCountdown(snap.nextOpenMs - Date.now())}.`;
}

function evictPlayersFromBossArena(bossMapId: number, reason: string): void {
  const existingTimer = bossEvictTimers.get(bossMapId);
  if (existingTimer) {
    clearTimeout(existingTimer);
    bossEvictTimers.delete(bossMapId);
  }
  const zone = zones.get(zoneKey(bossMapId, 0));
  if (!zone || zone.players.size === 0) return;
  const toneMap = getMap(22);
  for (const conn of Array.from(zone.players.values())) {
    joinZone(conn, 22, 0, toneMap?.spawnX ?? 168, toneMap?.spawnY ?? 288);
    send(conn.ws, { type: 'toast', tone: 'warn', text: reason });
  }
}

function syncVoidBossInZone(bossMapId: number): void {
  const def = VOID_BOSS_BY_MAP_ID.get(bossMapId);
  const zone = zones.get(zoneKey(bossMapId, 0));
  if (!def || !zone) return;
  const snap = getBossStatusSnapshot(bossMapId);
  const rt = snap.runtime;
  for (const mob of zone.mobs.values()) {
    if (mob.levelBoss <= 0) continue;
    mob.maxHp = rt?.maxHp ?? def.maxHp;
    if (snap.status === 'active') {
      mob.hp = rt ? Math.max(1, rt.currentHp) : def.maxHp;
      mob.alive = true;
      mob.x = mob.homeX;
      mob.y = mob.homeY;
      mob.targetPlayerId = null;
      zone.mobRespawnAt.delete(mob.id);
    } else if (snap.status === 'defeated') {
      mob.hp = 0;
      mob.alive = false;
      zone.mobRespawnAt.delete(mob.id);
    }
    broadcastZone(zone, { type: 'mob:update', mob });
  }
}

function grantRewardBundleToPlayer(
  conn: ClientConn,
  zone: ZoneState | undefined,
  bundle: { yen?: number; luong?: number; exp?: number; items?: RewardItemSpec[] },
  label: string,
): void {
  const p = conn.player;
  const yen = bundle.yen ?? 0;
  const luong = bundle.luong ?? 0;
  const exp = bundle.exp ?? 0;
  if (yen > 0) p.yen += yen;
  if (luong > 0) p.luong += luong;
  const itemSummary: string[] = [];
  for (const spec of bundle.items ?? []) {
    const added = addItemToBag(p, spec.templateId, spec.qty, { rarity: spec.rarity ?? 0 });
    itemSummary.push(added ? `${spec.qty}x ${spec.label}` : `${spec.qty}x ${spec.label} (túi đầy)`);
  }
  if (exp > 0 && zone) {
    gainExp(conn, zone, exp);
  } else if (exp > 0) {
    p.exp += exp;
  }
  send(conn.ws, {
    type: 'toast',
    tone: 'success',
    text: `🎁 [${label}] +${yen.toLocaleString('vi-VN')} Yên${luong > 0 ? ` · +${luong} Lượng` : ''}${exp > 0 ? ` · +${exp.toLocaleString('vi-VN')} EXP` : ''}${itemSummary.length > 0 ? ` · ${itemSummary.join(', ')}` : ''}`,
  });
  send(conn.ws, { type: 'player:self', player: p });
  persistPlayerSnapshot(p);
}

function unlockBossAuraForPlayer(
  conn: ClientConn,
  zone: ZoneState,
  earnedAura: 'gold' | 'red',
  bossName: string,
  bossLevel: number,
  now: number,
): void {
  const tp = conn.player;
  if (tp.bossAura === 'red' && earnedAura === 'gold') return;
  const ONE_YEAR_MS = 365 * 24 * 3600 * 1000;
  tp.activeEffects = getActiveEffects(tp).filter((e) => e.kind !== 'boss_aura');
  tp.bossAura = earnedAura;
  upsertActiveEffect(tp, {
    id: earnedAura === 'red' ? 'boss_aura_red' : 'boss_aura_gold',
    kind: 'boss_aura',
    name: earnedAura === 'red' ? 'Huyết Quang Boss 100' : 'Hoàng Kim Boss 50+',
    iconId: 0,
    hpPerTick: 0,
    mpPerTick: 0,
    startedAt: now,
    expiresAt: now + ONE_YEAR_MS,
    durationMs: ONE_YEAR_MS,
  });
  emitFx(zone, {
    kind: 'levelup',
    x: tp.x,
    y: tp.y - 38,
    text: earnedAura === 'red' ? 'Tóc Đỏ · Huyết Quang!' : 'Tóc Vàng · Kim Quang!',
  });
  send(conn.ws, {
    type: 'toast',
    tone: 'success',
    text:
      earnedAura === 'red'
        ? `Hạ gục ${bossName} (Lv.${bossLevel})! Huyết Quang rực rỡ đã khai mở!`
        : `Hạ gục ${bossName} (Lv.${bossLevel})! Hoàng Kim Quang đã khai mở!`,
  });
  send(conn.ws, { type: 'player:self', player: tp });
  broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(tp) });
}

function handleVoidBossHit(
  zone: ZoneState,
  mob: MobRuntimeState,
  playerId: string,
  playerName: string,
  dmg: number,
): void {
  const def = VOID_BOSS_BY_MAP_ID.get(zone.mapId);
  if (!def || mob.levelBoss <= 0 || dmg <= 0) return;
  void recordVoidBossDamage(zone.mapId, playerId, playerName, dmg, mob.hp).then((res) => {
    if (!res || res.crossedMilestone === null) return;
    const pct = res.crossedMilestone;
    const topName = res.cycle.topDamagerName ?? playerName;
    const topDmg = res.cycle.topDamage.toLocaleString('vi-VN');
    broadcastWorld({
      type: 'boss:banner',
      title: `${def.name} chỉ còn ${pct}% HP!`,
      subtitle: `Top #1 ST: ${topName} (${topDmg}) · Tại ${def.hostMapName}`,
      tone: 'hp',
      bossMapId: def.bossMapId,
    });
    broadcastWorld({
      type: 'chat',
      msg: {
        id: `bosshp_${Date.now()}_${pct}`,
        channel: 'system',
        senderId: 'system',
        senderName: 'Boss Hư Không',
        text: `⚡ ${def.name} tại ${zone.map.name} chỉ còn ${pct}% máu! Top #1 sát thương: ${topName} (${topDmg}). Toàn server dồn lực kết liễu!`,
        timestamp: Date.now(),
      },
    });
    broadcastEventsStateAll();
  });
}

function handleVoidBossDefeated(
  zone: ZoneState,
  mob: MobRuntimeState,
  finisherConn: ClientConn | undefined,
  now: number,
): void {
  const def = VOID_BOSS_BY_MAP_ID.get(zone.mapId);
  if (!def) return;
  const finisherId = finisherConn?.player.id ?? '';
  const finisherName = finisherConn?.player.name ?? 'Ẩn danh';
  const earnedAura = def.unlockAura ?? (mob.level >= 99 || mob.templateId === 218 ? 'red' : mob.level >= 50 ? 'gold' : undefined);

  emitFx(zone, {
    kind: 'boss_defeat',
    x: mob.x,
    y: mob.y,
    classId: mob.levelBoss,
    text: earnedAura === 'red' ? 'red' : 'gold',
  });

  void finalizeVoidBossDefeat(zone.mapId, finisherId, finisherName).then((cycle) => {
    if (!cycle) return;
    const topId = cycle.topDamagerId;
    const topName = cycle.topDamagerName ?? '—';
    const topDmg = cycle.topDamage;

    // 1. Finisher reward (strictly larger than Top #1 Damage reward!)
    if (finisherConn) {
      const fZone = zones.get(zoneKey(finisherConn.player.mapId, finisherConn.player.zoneId));
      grantRewardBundleToPlayer(finisherConn, fZone, def.finisherReward, `Kết liễu ${def.name}`);
      if (earnedAura) unlockBossAuraForPlayer(finisherConn, fZone ?? zone, earnedAura, def.name, def.level, now);
    } else if (finisherId) {
      void grantOfflineCurrencyReward(finisherId, def.finisherReward.yen, def.finisherReward.luong, def.finisherReward.exp);
    }

    // 2. Top #1 Damage reward (stacks if same player as finisher!)
    if (topId) {
      const topConn = allClients.get(topId);
      if (topConn) {
        const tZone = zones.get(zoneKey(topConn.player.mapId, topConn.player.zoneId));
        grantRewardBundleToPlayer(topConn, tZone, def.topDamageReward, `Top #1 ST ${def.name}`);
        if (earnedAura) unlockBossAuraForPlayer(topConn, tZone ?? zone, earnedAura, def.name, def.level, now);
      } else {
        void grantOfflineCurrencyReward(topId, def.topDamageReward.yen, def.topDamageReward.luong, def.topDamageReward.exp);
      }
    }

    // 3. Participant reward (damage >= 0.5% maxHp, excluding already-rewarded top/finisher)
    const minShare = Math.max(10_000, Math.round(def.maxHp * 0.005));
    for (const [pid, info] of cycle.damageMap.entries()) {
      if (pid === finisherId || pid === topId) continue;
      if (info.damage < minShare) continue;
      const pConn = allClients.get(pid);
      if (pConn) {
        const pZone = zones.get(zoneKey(pConn.player.mapId, pConn.player.zoneId));
        grantRewardBundleToPlayer(pConn, pZone, def.participantReward, `Tham gia ${def.name}`);
      } else {
        void grantOfflineCurrencyReward(pid, def.participantReward.yen, 0, def.participantReward.exp);
      }
    }

    const finLoot = def.finisherReward.items.map((i) => `${i.qty}x ${i.label}`).join(', ');
    broadcastWorld({
      type: 'boss:banner',
      title: `🏆 ${def.name} Đã Bị Tiêu Diệt!`,
      subtitle: `Kết liễu: ${finisherName} · Top #1 ST: ${topName} (${topDmg.toLocaleString('vi-VN')})`,
      tone: 'defeat',
      bossMapId: def.bossMapId,
    });
    broadcastWorld({
      type: 'chat',
      msg: {
        id: `bosskill_${now}_${def.bossMapId}`,
        channel: 'system',
        senderId: 'system',
        senderName: 'Thế giới',
        text: `🏆 [Chiến Thắng] ${def.name} (Lv.${def.level}) đã ngã xuống! Kết liễu (thưởng lớn nhất): ${finisherName} (nhận ${finLoot}) · Top #1 ST: ${topName} (${topDmg.toLocaleString('vi-VN')}). Khu Boss sẽ phong ấn lại sau 15 giây!`,
        timestamp: now,
      },
    });
    broadcastEventsStateAll();

    // Lock arena and evict players after 15 seconds celebration
    const prevTimer = bossEvictTimers.get(def.bossMapId);
    if (prevTimer) clearTimeout(prevTimer);
    const timer = setTimeout(() => {
      bossEvictTimers.delete(def.bossMapId);
      evictPlayersFromBossArena(
        def.bossMapId,
        `🔒 Phong ấn ${zone.map.name} đã khép lại sau khi ${def.name} bị tiêu diệt! Bạn đã được đưa về Làng Tone.`,
      );
    }, 15_000);
    bossEvictTimers.set(def.bossMapId, timer);
  });
}

function getOrCreateZone(mapId: number, zoneId: number): ZoneState | null {
  const safeZone = Math.max(0, Math.min(ZONES_PER_MAP - 1, Math.floor(zoneId)));
  const key = zoneKey(mapId, safeZone);
  const existing = zones.get(key);
  if (existing) return existing;

  const map = getMap(mapId);
  if (!map) return null;

  const BOSS_HP_BY_TEMPLATE: Record<number, number> = {
    7: 420000,     // Quỷ Nhãn Vương (Lv.45, ★)
    166: 650000,   // Sơn Tinh (Lv.50, ★)
    167: 900000,   // Thủy Tinh (Lv.55, ★)
    17: 1350000,   // Kiếm Quỷ Băng Giá (Lv.65, ★★)
    140: 1950000,  // Tử Lôi Diệu Thiên Long (Lv.75, ★★)
    141: 2600000,  // Hỏa Kỳ Lân (Lv.85, ★★)
    219: 3200000,  // Băng Ma Quỷ Vương (Lv.92, ★★)
    218: 4000000,  // Tướng giặc (Lv.100, ★★ Supreme World Raid Boss)
  };
  const voidDef = map.isBossArena ? VOID_BOSS_BY_MAP_ID.get(mapId) : undefined;
  const voidRuntime = voidDef ? getVoidBossRuntimeIfLoaded(mapId) : null;
  const mobs = new Map<string, MobRuntimeState>();
  for (const spawn of map.mobs) {
    const tpl = getMobTemplate(spawn.templateId);
    if (!tpl) continue;
    const isBoss = spawn.levelBoss > 0;
    const isVoidRaidBoss = Boolean(voidDef && isBoss);
    const bossMult = isBoss ? (spawn.levelBoss === 2 ? 8 : 4) : 1;
    const maxHp = isVoidRaidBoss
      ? (voidRuntime?.maxHp ?? voidDef!.maxHp)
      : (BOSS_HP_BY_TEMPLATE[spawn.templateId] ??
        Math.max(
          80,
          Math.round((spawn.templateId === 0 ? 320 : Math.max(Math.min(tpl.hp, 15000), spawn.level * 145)) * bossMult),
        ));
    const initHp = isVoidRaidBoss
      ? (voidRuntime?.status === 'defeated' ? 0 : (voidRuntime ? Math.max(1, voidRuntime.currentHp) : maxHp))
      : maxHp;
    const initAlive = isVoidRaidBoss ? voidRuntime?.status !== 'defeated' : true;
    let groundY = spawn.y;
    if (!tpl.flying) {
      const spawnTx = Math.max(0, Math.min(map.tmw - 1, Math.floor(spawn.x / map.tileSize)));
      const spawnTy = Math.max(0, Math.min(map.tmh - 1, Math.floor(spawn.y / map.tileSize)));
      const under = getTileType(map, spawnTx, spawnTy);
      const above = spawnTy > 0 ? getTileType(map, spawnTx, spawnTy - 1) : 0;
      const onValidFloor = isWalkableSurface(under) && !isPureSolidWall(above);
      groundY = onValidFloor ? spawnTy * map.tileSize : findGroundY(map, spawn.x, Math.max(0, spawn.y - 8));
    }
    const mobId = `m_${mapId}_${safeZone}_${spawn.spawnId}`;
    mobs.set(mobId, {
      id: mobId,
      spawnId: spawn.spawnId,
      templateId: spawn.templateId,
      level: Math.max(1, spawn.level),
      levelBoss: spawn.levelBoss,
      x: spawn.x,
      y: groundY,
      homeX: spawn.x,
      homeY: groundY,
      dir: Math.random() > 0.5 ? 1 : -1,
      hp: initHp,
      maxHp,
      alive: initAlive,
      hurtAt: 0,
      attackAt: 0,
      targetPlayerId: null,
    });
  }

  const z: ZoneState = {
    mapId,
    zoneId: safeZone,
    map,
    players: new Map(),
    mobs,
    mobRespawnAt: new Map(),
    drops: new Map(),
  };
  zones.set(key, z);
  return z;
}

function getZoneCounts(mapId: number): number[] {
  const counts: number[] = [];
  for (let i = 0; i < ZONES_PER_MAP; i++) {
    const z = zones.get(zoneKey(mapId, i));
    counts.push(z ? z.players.size : 0);
  }
  return counts;
}

function broadcastMapZoneCounts(mapId: number): void {
  const counts = getZoneCounts(mapId);
  const payload = JSON.stringify({ type: 'zone:counts', mapId, zoneCounts: counts } satisfies ServerWsMessage);
  for (let i = 0; i < ZONES_PER_MAP; i++) {
    const z = zones.get(zoneKey(mapId, i));
    if (!z) continue;
    for (const conn of z.players.values()) {
      if (conn.ws.readyState === 1) {
        conn.ws.send(payload);
      }
    }
  }
}

function emitFx(zone: ZoneState, fx: Omit<FloatingFxEvent, 'id' | 'timestamp'>): void {
  broadcastZone(zone, {
    type: 'fx',
    fx: {
      ...fx,
      id: `fx_${crypto.randomBytes(4).toString('hex')}`,
      timestamp: Date.now(),
    },
  });
}

function addItemToBag(
  player: PrivatePlayerData,
  templateId: number,
  qty: number,
  opts?: { upgrade?: number; sys?: number; rarity?: number; options?: Array<{ id: number; param: number }>; isLock?: boolean },
): boolean {
  const tpl = getItemTemplate(templateId);
  if (!tpl || qty <= 0) return false;
  const amount = Math.max(1, Math.floor(qty));
  const upgrade = opts?.upgrade ?? 0;
  const isEquip = isEquippableItemType(tpl.type);
  const finalRarity = isEquip ? (opts?.rarity ?? 0) : 0;
  const finalLock = Boolean(opts?.isLock);
  const hasCustomOpts = Boolean(opts?.options && opts.options.length > 0);

  if (isStackableItemType(tpl.type) && upgrade === 0 && finalRarity === 0 && !hasCustomOpts) {
    const partialSlots = player.bag.filter(
      (i) =>
        i.templateId === templateId &&
        i.upgrade === 0 &&
        (i.rarity ?? 0) === 0 &&
        Boolean(i.isLock) === finalLock &&
        i.options.length === 0 &&
        i.quantity < MAX_ITEM_STACK,
    );
    const roomInExisting = partialSlots.reduce((sum, s) => sum + (MAX_ITEM_STACK - s.quantity), 0);
    const overflow = Math.max(0, amount - roomInExisting);
    const neededNewSlots = Math.ceil(overflow / MAX_ITEM_STACK);
    if (player.bag.length + neededNewSlots > MAX_BAG_SLOTS) return false;

    let remaining = amount;
    for (const slot of partialSlots) {
      if (remaining <= 0) break;
      const add = Math.min(remaining, MAX_ITEM_STACK - slot.quantity);
      slot.quantity += add;
      remaining -= add;
    }
    while (remaining > 0) {
      const chunk = Math.min(remaining, MAX_ITEM_STACK);
      player.bag.push(createItemInstance(templateId, chunk, 0, [], opts?.sys ?? 0, finalLock, 0));
      remaining -= chunk;
    }
    return true;
  }

  // Non-stackable items (equipment) occupy 1 slot each
  const slotCount = isEquip ? amount : 1;
  if (player.bag.length + slotCount > MAX_BAG_SLOTS) return false;
  let finalOptions = opts?.options ?? [];
  let finalSys = opts?.sys ?? 0;
  if (isEquip && finalOptions.length === 0) {
    const auth = getAuthenticOptionsForTemplate(templateId);
    finalOptions = auth.options;
    if (!finalSys) finalSys = auth.sys;
  }
  if (isEquip) {
    for (let k = 0; k < amount; k++) {
      player.bag.push(createItemInstance(templateId, 1, upgrade, finalOptions, finalSys, finalLock, finalRarity));
    }
  } else {
    player.bag.push(createItemInstance(templateId, amount, upgrade, finalOptions, finalSys, finalLock, finalRarity));
  }
  return true;
}

function gainExp(conn: ClientConn, zone: ZoneState, amount: number): void {
  const p = conn.player;
  const now = Date.now();
  const expBuffMult = getActiveEffects(p)
    .filter((e) => e.kind === 'exp_buff' && e.expiresAt > now)
    .reduce((acc, e) => Math.max(acc, e.expMult ?? 1), 1);
  const passiveExpMult = 1 + (p.expBonusPct ?? 0) / 100;
  p.exp += Math.max(1, Math.round(amount * expBuffMult * passiveExpMult));
  let leveled = false;
  let safety = 0;
  // Unlimited leveling — no level cap!
  while (p.exp >= p.expToNext && safety < 100) {
    safety += 1;
    p.exp -= p.expToNext;
    p.level += 1;
    p.potentialPoints += 5;
    p.skillPoints += 1;
    leveled = true;
    recomputePlayerStats(p);
    p.hp = p.maxHp;
    p.mp = p.maxMp;
  }
  if (leveled) {
    emitFx(zone, { kind: 'levelup', x: p.x, y: p.y - 36, text: `Cấp ${p.level}!` });
    send(conn.ws, {
      type: 'toast',
      tone: 'success',
      text: `Chúc mừng! Bạn đã đạt cấp ${p.level} (+5 Tiềm năng, +1 Kỹ năng).`,
    });
    broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
    promoteQuestIfObjectiveMet(conn, true);
  }
  send(conn.ws, { type: 'player:self', player: p });
  persistPlayerSnapshot(p);
}

function isQuestObjectiveMet(p: PrivatePlayerData, q: QuestDef): boolean {
  const qt = q.questType ?? 'mob';
  if (qt === 'talk_npc') return true;
  if (qt === 'enroll') return p.classId !== 0;
  if (qt === 'level') return q.requiredLevel !== undefined && p.level >= q.requiredLevel;
  if (qt === 'visit_map') return q.targetMapId !== undefined && p.mapId === q.targetMapId;
  return p.task.count >= q.requiredCount;
}

function promoteQuestIfObjectiveMet(conn: ClientConn, notify = true): boolean {
  const p = conn.player;
  if (p.task.step !== 1) return false;
  const q = getActiveQuestDef(p.task.taskId);
  if (!isQuestObjectiveMet(p, q)) return false;

  p.task.step = 2;
  p.task.count = q.requiredCount;
  if (notify) {
    const npcName = getQuestNpcName(q.npcId);
    const mapName = getQuestNpcMapName(q.npcMapId);
    send(conn.ws, {
      type: 'toast',
      tone: 'success',
      text: `✅ Xong mục tiêu [${q.name}]! Quay về gặp ${npcName} (${mapName}) để trả nhiệm vụ & nhận quà.`,
    });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
  }
  return true;
}

function advanceTaskOnMobKill(conn: ClientConn, mobTemplateId: number, mobLevel: number): void {
  const p = conn.player;
  if (p.task.step !== 1) return;
  const quest = getActiveQuestDef(p.task.taskId);
  if (!doesMobMatchQuest(quest, mobTemplateId, mobLevel)) return;

  p.task.count = Math.min(quest.requiredCount, p.task.count + 1);
  if (p.task.count >= quest.requiredCount) {
    promoteQuestIfObjectiveMet(conn, true);
  } else {
    send(conn.ws, {
      type: 'toast',
      tone: 'info',
      text: `${quest.name}: ${p.task.count}/${quest.requiredCount}`,
    });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
  }
}

function advanceTaskOnAction(conn: ClientConn, expectedType: QuestType): void {
  const p = conn.player;
  if (p.task.step !== 1) return;
  const q = getActiveQuestDef(p.task.taskId);
  if (q.questType !== expectedType) return;
  p.task.count = Math.min(q.requiredCount, p.task.count + 1);
  if (!promoteQuestIfObjectiveMet(conn, true)) {
    send(conn.ws, {
      type: 'toast',
      tone: 'info',
      text: `${q.name}: ${p.task.count}/${q.requiredCount}`,
    });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
  }
}

function advanceHiddenMotoQuest(conn: ClientConn, mobTemplateId: number, mobLevel: number): void {
  if (mobTemplateId === 0 || mobLevel < HIDDEN_MOTO_UNLOCK_LEVEL) return;
  const p = conn.player;
  const hm = getHiddenMotoState(p.task.completedIds);
  if (hm.stage !== 'active') return;
  const nextProgress = Math.min(HIDDEN_MOTO_TARGET, hm.progress + 1);
  p.task.completedIds = setHiddenMotoProgressInIds(p.task.completedIds, nextProgress);
  if (nextProgress >= HIDDEN_MOTO_TARGET) {
    send(conn.ws, {
      type: 'toast',
      tone: 'success',
      text: `🏍️ Đã đủ ${HIDDEN_MOTO_TARGET}/${HIDDEN_MOTO_TARGET} Lõi Động Cơ Cổ! Quay về gặp Thợ rèn Kenshinto để lắp ráp Kawasaki H2R Hỏa Long!`,
    });
  } else {
    send(conn.ws, {
      type: 'toast',
      tone: 'info',
      text: `⚙️ Nhiệm vụ ẩn · Lõi Động Cơ Cổ: ${nextProgress}/${HIDDEN_MOTO_TARGET}`,
    });
  }
  send(conn.ws, { type: 'player:self', player: p });
  persistPlayerSnapshot(p);
}

function completeCurrentTask(conn: ClientConn, rewardYen: number, rewardExp: number): void {
  const p = conn.player;
  const finishedId = p.task.taskId;
  if (!p.task.completedIds.includes(finishedId)) {
    p.task.completedIds.push(finishedId);
  }
  p.yen += rewardYen;
  p.task.taskId += 1;
  p.task.step = 0;
  p.task.count = 0;
  const nextQ = getActiveQuestDef(p.task.taskId);
  const nextLabel = nextQ.repeatable ? 'Tuần tra' : `NV #${nextQ.id + 1}`;
  send(conn.ws, {
    type: 'toast',
    tone: 'success',
    text: `Hoàn thành nhiệm vụ! Nhận ${rewardYen.toLocaleString('vi-VN')} Yên & ${rewardExp.toLocaleString('vi-VN')} EXP. Gặp ${getQuestNpcName(nextQ.npcId)} (${getQuestNpcMapName(nextQ.npcMapId)}) để nhận ${nextLabel}.`,
  });
  const zone = zones.get(zoneKey(p.mapId, p.zoneId));
  if (zone) {
    gainExp(conn, zone, rewardExp);
  } else {
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
  }
}

function grantNpcQuestAssist(conn: ClientConn, zone: ZoneState, q: QuestDef): void {
  const assist = q.npcAssist;
  if (!assist) return;
  const p = conn.player;
  const now = Date.now();
  if (assist.healFull) {
    p.hp = p.maxHp;
    p.mp = p.maxMp;
    emitFx(zone, { kind: 'heal', x: p.x, y: p.y - 36, text: 'Hồi đầy HP/MP!' });
  }
  if (assist.itemId !== undefined && (assist.itemQty ?? 1) > 0) {
    addItemToBag(p, assist.itemId, assist.itemQty ?? 1);
  }
  if (assist.bonusItemId !== undefined && (assist.bonusItemQty ?? 1) > 0) {
    addItemToBag(p, assist.bonusItemId, assist.bonusItemQty ?? 1);
  }
  if (assist.expBuffMin && assist.expBuffMin > 0) {
    const ms = assist.expBuffMin * 60 * 1000;
    const prev = getActiveEffects(p).find((e) => e.id === 'exp_x2' && e.expiresAt > now);
    const expiresAt = (prev ? prev.expiresAt : now) + ms;
    upsertActiveEffect(p, {
      id: 'exp_x2',
      kind: 'exp_buff',
      name: 'Chúc Phúc x2 EXP',
      iconId: 248,
      hpPerTick: 0,
      mpPerTick: 0,
      expMult: 2,
      startedAt: now,
      expiresAt,
      durationMs: expiresAt - now,
    });
    emitFx(zone, { kind: 'exp', x: p.x, y: p.y - 44, text: `x2 EXP (${assist.expBuffMin}p)` });
  }
  if (assist.atkBuffMin && assist.atkBuffMin > 0) {
    const ms = assist.atkBuffMin * 60 * 1000;
    p.buffActiveUntil = Math.max(p.buffActiveUntil || 0, now + ms);
    upsertActiveEffect(p, {
      id: 'npc_atk_buff',
      kind: 'buff',
      name: 'Trợ Lực Ninja (+20% Công)',
      iconId: 493,
      hpPerTick: 0,
      mpPerTick: 0,
      atkMult: 1.2,
      startedAt: now,
      expiresAt: now + ms,
      durationMs: ms,
    });
    recomputePlayerStats(p);
    broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
  }
  send(conn.ws, {
    type: 'toast',
    tone: 'success',
    text: `🎁 Trợ giúp từ NPC: ${assist.label}!`,
  });
}

function joinZone(conn: ClientConn, mapId: number, zoneId: number, spawnX?: number, spawnY?: number): void {
  const oldZone = zones.get(zoneKey(conn.player.mapId, conn.player.zoneId));
  let leftOldMapId: number | null = null;
  if (oldZone && oldZone.players.has(conn.player.id)) {
    oldZone.players.delete(conn.player.id);
    broadcastZone(oldZone, { type: 'player:leave', playerId: conn.player.id });
    leftOldMapId = oldZone.mapId;
  }

  const targetZone = getOrCreateZone(mapId, 0) ?? getOrCreateZone(22, 0)!;
  const changedMap = conn.player.mapId !== targetZone.mapId;
  conn.player.mapId = targetZone.mapId;
  conn.player.zoneId = 0;

  if (changedMap) {
    closeTradeForPlayer(conn.player.id, 'Giao dịch bị hủy do một bên chuyển bản đồ.');
    const duelId = playerDuelMap.get(conn.player.id);
    if (duelId) {
      const oppId = getDuelOpponentId(conn.player.id);
      if (oppId) endDuel(duelId, oppId, conn.player.id, `${conn.player.name} đã rời bản đồ và thua tỷ thí.`, false);
    }
    if (conn.player.pkMode && SAFE_MAP_IDS.has(targetZone.mapId)) {
      conn.player.pkMode = false;
      send(conn.ws, { type: 'toast', tone: 'info', text: 'Đã tự động tắt Đồ sát khi vào khu vực an toàn.' });
    }
  }

  const px = spawnX !== undefined ? Math.max(24, Math.min(targetZone.map.tmw * 24 - 24, spawnX)) : targetZone.map.spawnX;
  const py = spawnY !== undefined ? Math.max(24, Math.min(targetZone.map.tmh * 24 - 24, spawnY)) : targetZone.map.spawnY;
  conn.player.x = px;
  conn.player.y = findGroundY(targetZone.map, px, Math.max(0, py - 16));
  conn.player.vx = 0;
  conn.player.vy = 0;
  conn.player.state = 'stand';

  targetZone.players.set(conn.player.id, conn);

  send(conn.ws, {
    type: 'map:init',
    map: targetZone.map,
    zoneId: targetZone.zoneId,
    zoneCounts: getZoneCounts(targetZone.mapId),
    players: Array.from(targetZone.players.values()).map((c) => toPublicPlayer(c.player)),
    mobs: Array.from(targetZone.mobs.values()),
    drops: Array.from(targetZone.drops.values()),
    self: conn.player,
  });
  promoteQuestIfObjectiveMet(conn, true);

  broadcastZone(targetZone, { type: 'player:join', player: toPublicPlayer(conn.player) }, conn.player.id);
  broadcastMapZoneCounts(targetZone.mapId);
  if (leftOldMapId !== null && leftOldMapId !== targetZone.mapId) {
    broadcastMapZoneCounts(leftOldMapId);
  }
  persistPlayerSnapshot(conn.player);
}

export function registerClient(ws: WebSocket, player: PrivatePlayerData): void {
  // Kick duplicate connection for same playerId cleanly and clear its old zone entry
  const prev = allClients.get(player.id);
  if (prev && prev.ws !== ws) {
    const prevZone = zones.get(zoneKey(prev.player.mapId, prev.player.zoneId));
    if (prevZone && prevZone.players.has(player.id)) {
      prevZone.players.delete(player.id);
      broadcastZone(prevZone, { type: 'player:leave', playerId: player.id });
      broadcastMapZoneCounts(prevZone.mapId);
    }
    try {
      prev.ws.close(1000, 'Logged in elsewhere');
    } catch {
      // ignore
    }
  }

  const backfilled = backfillMissingItemOptions(player);
  let migratedSkills = false;
  if (player.classId > 0) {
    const cls = getClassTemplate(player.classId);
    if (cls) {
      for (const stid of cls.skillTemplateIds) {
        if (!player.skills.some((s) => s.templateId === stid)) {
          player.skills.push({ templateId: stid, point: 0 });
          migratedSkills = true;
        }
      }
    }
  }
  const nextHotbar = [...(Array.isArray(player.hotbar) ? player.hotbar : []), null, null, null, null, null]
    .slice(0, 5)
    .map((stid) => {
      if (stid === null || stid === undefined || stid === 0) return null;
      const tpl = getSkillTemplate(stid);
      const sk = player.skills.find((s) => s.templateId === stid);
      if (!tpl || tpl.type === 0 || !sk || sk.point <= 0) return null;
      return stid;
    });
  if (JSON.stringify(nextHotbar) !== JSON.stringify(player.hotbar)) {
    player.hotbar = nextHotbar;
    migratedSkills = true;
  }
  const curQ = getActiveQuestDef(player.task.taskId);
  let migratedTask = false;
  if (player.task.step === 0 && player.task.count > 0) {
    player.task.step = player.task.count >= curQ.requiredCount ? 2 : 1;
    migratedTask = true;
  } else if (player.task.step > 2) {
    player.task.step = 2;
    migratedTask = true;
  }
  recomputePlayerStats(player);
  loadPersistedEffectsForPlayer(player);
  if (backfilled || migratedTask || migratedSkills) persistPlayerSnapshot(player);
  if (player.hp <= 0) player.hp = player.maxHp;

  const conn: ClientConn = {
    ws,
    player,
    cooldowns: new Map(),
    lastMoveSentAt: 0,
    lastHpRegenAt: Date.now(),
    lastEffectTickAt: Date.now(),
    lastWaypointAt: Date.now(),
    lastChatAt: 0,
    deadUntil: 0,
  };
  allClients.set(player.id, conn);

  player.zoneId = 0;
  player.pkMode = false;
  let returnedFromLockedBoss = false;
  if (VOID_BOSS_BY_MAP_ID.has(player.mapId) && getBossStatusSnapshot(player.mapId).isLocked) {
    const tone = getMap(22);
    player.mapId = 22;
    player.x = tone?.spawnX ?? 168;
    player.y = tone?.spawnY ?? 288;
    returnedFromLockedBoss = true;
  }
  send(ws, { type: 'auth:ok', player });
  joinZone(conn, player.mapId, 0, player.x, player.y);
  void pushSocialState(player.id);
  void pushEventsState(player.id);
  if (returnedFromLockedBoss) {
    send(ws, {
      type: 'toast',
      tone: 'warn',
      text: 'Khu Boss Hư Không đã phong ấn lại nên bạn đã được đưa về Làng Tone.',
    });
  }

  send(ws, {
    type: 'chat',
    msg: {
      id: `sys_${Date.now()}`,
      channel: 'system',
      senderId: 'system',
      senderName: 'Hệ thống',
      text: `Chào mừng ${player.name} đến với Ninja School Online! Dùng A/D hoặc ←/→ di chuyển, W/↑/Space nhảy, J/Enter đánh, 1-5 tung chiêu, E nói chuyện NPC.`,
      timestamp: Date.now(),
    },
  });
}

export function unregisterClient(playerId: string, ws: WebSocket): void {
  const conn = allClients.get(playerId);
  if (!conn || conn.ws !== ws) return;
  closeTradeForPlayer(playerId, `${conn.player.name} đã thoát game.`);
  const duelId = playerDuelMap.get(playerId);
  if (duelId) {
    const oppId = getDuelOpponentId(playerId);
    if (oppId) endDuel(duelId, oppId, playerId, `${conn.player.name} đã thoát game và thua tỷ thí.`, false);
  }
  allClients.delete(playerId);
  clearCachedPlayerEvents(playerId);
  const zone = zones.get(zoneKey(conn.player.mapId, conn.player.zoneId));
  if (zone) {
    zone.players.delete(playerId);
    broadcastZone(zone, { type: 'player:leave', playerId });
    broadcastMapZoneCounts(zone.mapId);
  }
  persistPlayerSnapshot(conn.player);
}

export function handleClientMessage(playerId: string, rawPayload: string): void {
  const conn = allClients.get(playerId);
  if (!conn) return;

  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(rawPayload) as Record<string, unknown>;
  } catch {
    return;
  }

  const type = String(msg.type || '');
  const p = conn.player;
  const zone = zones.get(zoneKey(p.mapId, p.zoneId));
  if (!zone && type !== 'ping') return;

  switch (type) {
    case 'ping':
      send(conn.ws, { type: 'pong', ts: Number(msg.ts) || Date.now() });
      break;

    case 'move': {
      if (p.hp <= 0 || !zone) return;
      const now = Date.now();
      if (now - conn.lastMoveSentAt < 25) return;
      conn.lastMoveSentAt = now;

      const nx = Number(msg.x);
      const ny = Number(msg.y);
      const nvx = Number(msg.vx) || 0;
      const nvy = Number(msg.vy) || 0;
      const ndir = Number(msg.dir) < 0 ? -1 : 1;
      const allowedStates: PlayerActionState[] = ['stand', 'run', 'jump', 'fall', 'attack'];
      const nstate = allowedStates.includes(msg.state as PlayerActionState) ? (msg.state as PlayerActionState) : 'stand';

      if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
      const maxX = zone.map.tmw * zone.map.tileSize - 12;
      const maxY = zone.map.tmh * zone.map.tileSize;
      // Basic anti-teleport clamp
      const dx = nx - p.x;
      const dy = ny - p.y;
      if (Math.hypot(dx, dy) > 420) {
        send(conn.ws, { type: 'player:self', player: p });
        return;
      }

      const clampedNx = Math.max(12, Math.min(maxX, nx));
      const clampedNy = Math.max(12, Math.min(maxY, ny));
      const moveDir = clampedNx > p.x ? 1 : clampedNx < p.x ? -1 : 0;
      const checkTx = Math.floor(clampedNx / zone.map.tileSize);
      const checkWaistTy = Math.floor((clampedNy - 12) / zone.map.tileSize);
      const insidePortal = zone.map.waypoints.some(
        (wp) =>
          clampedNx >= wp.minX - 18 &&
          clampedNx <= wp.maxX + 18 &&
          clampedNy >= wp.minY - 26 &&
          clampedNy <= wp.maxY + 26,
      );
      const hitsSolidWall =
        moveDir !== 0 &&
        !insidePortal &&
        isWallBlockingMove(getTileType(zone.map, checkTx, checkWaistTy), moveDir);

      p.x = hitsSolidWall ? p.x : clampedNx;
      p.y = clampedNy;
      p.vx = Math.max(-400, Math.min(400, nvx));
      p.vy = Math.max(-700, Math.min(700, nvy));
      p.dir = ndir;
      p.state = nstate;

      // Auto-pickup drops when player runs/walks directly over them (after initial pop bounce)
      if (p.hp > 0 && zone.drops.size > 0) {
        const nowMove = Date.now();
        for (const [dropId, drop] of Array.from(zone.drops.entries())) {
          const minAge = drop.droppedByPlayer ? 2500 : 420;
          if (nowMove - drop.createdAt < minAge) continue;
          if (Math.abs(drop.x - p.x) <= 34 && Math.abs(drop.y - p.y) <= 46) {
            collectDrop(conn, zone, dropId, true);
          }
        }
      }

      broadcastZone(
        zone,
        {
          type: 'player:moved',
          playerId: p.id,
          x: p.x,
          y: p.y,
          vx: p.vx,
          vy: p.vy,
          dir: p.dir,
          state: p.state,
        },
        p.id,
      );
      break;
    }

    case 'attack': {
      if (!zone || p.hp <= 0) return;
      handleAttack(conn, zone, Number(msg.skillTemplateId) || 0, typeof msg.targetMobId === 'string' ? msg.targetMobId : null);
      break;
    }

    case 'waypoint': {
      if (!zone) return;
      const nowWp = Date.now();
      if (nowWp - conn.lastWaypointAt < 1200) return;
      const targetMapId = Number(msg.targetMapId);
      const wp = zone.map.waypoints.find((w) => w.targetMapId === targetMapId);
      if (wp) {
        const destMap = getMap(wp.targetMapId);
        if (destMap && (VOID_BOSS_BY_MAP_ID.has(destMap.id) ? getBossStatusSnapshot(destMap.id).isLocked : Boolean(destMap.locked))) {
          conn.lastWaypointAt = nowWp;
          send(conn.ws, {
            type: 'toast',
            tone: 'warn',
            text: getBossLockMessage(destMap.id, destMap.name),
          });
          return;
        }
        const safe = destMap ? getSafeWaypointSpawn(destMap, wp.goX, wp.goY) : { x: wp.goX, y: wp.goY };
        conn.lastWaypointAt = nowWp;
        joinZone(conn, wp.targetMapId, p.zoneId, safe.x, safe.y);
      }
      break;
    }

    case 'travel': {
      const targetMapId = Number(msg.mapId);
      const destMap = getMap(targetMapId);
      if (destMap) {
        const isLockedNow = VOID_BOSS_BY_MAP_ID.has(destMap.id)
          ? getBossStatusSnapshot(destMap.id).isLocked
          : Boolean(destMap.locked);
        if (isLockedNow) {
          send(conn.ws, {
            type: 'toast',
            tone: 'warn',
            text: getBossLockMessage(destMap.id, destMap.name),
          });
          return;
        }
        joinZone(conn, targetMapId, p.zoneId);
        send(conn.ws, {
          type: 'toast',
          tone: destMap.isBossArena ? 'warn' : 'info',
          text: destMap.isBossArena
            ? `⚡ Đã bước qua Khe Nứt Hư Không vào ${destMap.name}! Toàn server hợp sức tiêu diệt Boss!`
            : `Đã đến ${destMap.name}.`,
        });
      }
      break;
    }

    case 'zone:switch': {
      if (!zone) return;
      const nextZone = Number(msg.zoneId);
      if (Number.isInteger(nextZone) && nextZone >= 0 && nextZone < ZONES_PER_MAP && nextZone !== p.zoneId) {
        joinZone(conn, p.mapId, nextZone, p.x, p.y);
      }
      break;
    }

    case 'pickup': {
      if (!zone || p.hp <= 0) return;
      const dropId = String(msg.dropId || '');
      collectDrop(conn, zone, dropId, false);
      break;
    }

    case 'item:use': {
      if (!zone) return;
      const uid = String(msg.uid || '');
      const idx = p.bag.findIndex((i) => i.uid === uid);
      if (idx === -1) return;
      const inst = p.bag[idx];
      const tpl = getItemTemplate(inst.templateId);
      if (!tpl) return;

      if (isEquippableItemType(tpl.type)) {
        // Enforce 1-to-1 weapon ↔ class restriction
        if (tpl.type === 1) {
          const reqClass = getWeaponRequiredClass(tpl.id);
          if (reqClass > 0 && p.classId !== reqClass) {
            const reqName = getClassTemplate(reqClass)?.name ?? 'môn phái khác';
            const myName = getClassTemplate(p.classId)?.name ?? 'Chưa nhập học';
            send(conn.ws, {
              type: 'toast',
              tone: 'warn',
              text: `${tpl.name} chỉ dành cho ${reqName}! Hiện bạn là ${myName}.`,
            });
            return;
          }
        }
        // Equip item
        const slotKey = String(tpl.type);
        const prevEquip = p.equipment[slotKey];
        p.equipment[slotKey] = inst;
        p.bag.splice(idx, 1);
        if (prevEquip) {
          p.bag.push(prevEquip);
        }
        recomputePlayerStats(p);
        broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
        send(conn.ws, { type: 'player:self', player: p });
        send(conn.ws, { type: 'toast', tone: 'success', text: `Đã trang bị ${tpl.name}.` });
        persistPlayerSnapshot(p);
      } else if (tpl.type === 16 || tpl.type === 17 || tpl.type === 18) {
        useConsumableItem(conn, zone, idx, tpl);
      } else if (tpl.type === 27) {
        useSpecialItem(conn, zone, idx, tpl);
      }
      break;
    }

    case 'item:unequip': {
      if (!zone) return;
      const slot = String(msg.slot || '');
      const inst = p.equipment[slot];
      if (!inst) return;
      if (p.bag.length >= 42) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Hành trang đã đầy!' });
        return;
      }
      p.equipment[slot] = null;
      p.bag.push(inst);
      recomputePlayerStats(p);
      broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
      send(conn.ws, { type: 'player:self', player: p });
      persistPlayerSnapshot(p);
      break;
    }

    case 'item:sell': {
      const uid = String(msg.uid || '');
      const idx = p.bag.findIndex((i) => i.uid === uid);
      if (idx === -1) return;
      const inst = p.bag[idx];
      const tpl = getItemTemplate(inst.templateId);
      const unitPrice = tpl ? Math.max(20, tpl.level * 35 + inst.upgrade * 120) : 20;
      const gained = unitPrice * inst.quantity;
      p.bag.splice(idx, 1);
      p.yen += gained;
      send(conn.ws, { type: 'player:self', player: p });
      send(conn.ws, { type: 'toast', tone: 'success', text: `Đã bán nhận +${gained} Yên.` });
      persistPlayerSnapshot(p);
      break;
    }

    case 'item:drop': {
      if (!zone || p.hp <= 0) return;
      const uid = String(msg.uid || '');
      const idx = p.bag.findIndex((i) => i.uid === uid);
      if (idx === -1) return;
      const inst = p.bag[idx];
      const tpl = getItemTemplate(inst.templateId);
      if (!tpl) return;
      p.bag.splice(idx, 1);
      const dropX = p.x + p.dir * 28;
      addDrop(zone, inst.templateId, inst.quantity, dropX, p.y, null, Date.now(), inst.rarity ?? 0, {
        upgrade: inst.upgrade,
        options: inst.options,
        sys: inst.sys,
        droppedByPlayer: true,
      });
      const rTag = isEquippableItemType(tpl.type) && (inst.rarity ?? 0) > 0 ? `[${getRarityMeta(inst.rarity).label}] ` : '';
      const upTag = inst.upgrade > 0 ? ` +${inst.upgrade}` : '';
      send(conn.ws, { type: 'player:self', player: p });
      send(conn.ws, {
        type: 'toast',
        tone: 'info',
        text: `Đã ném ${inst.quantity}x ${rTag}${tpl.name}${upTag} ra đất (mọi người đều có thể nhặt).`,
      });
      persistPlayerSnapshot(p);
      break;
    }

    case 'potion:quick': {
      if (!zone || p.hp <= 0) return;
      const kind = msg.kind === 'mp' ? 17 : 16;
      const idx = p.bag.findIndex((i) => getItemTemplate(i.templateId)?.type === kind);
      if (idx === -1) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: kind === 16 ? 'Hết bình HP!' : 'Hết bình MP!' });
        return;
      }
      const inst = p.bag[idx];
      const tpl = getItemTemplate(inst.templateId)!;
      useConsumableItem(conn, zone, idx, tpl);
      break;
    }

    case 'shop:buy': {
      const storeType = Number(msg.storeType);
      const templateId = Number(msg.templateId);
      const qty = Math.max(1, Math.min(MAX_ITEM_STACK, Math.floor(Number(msg.quantity) || 1)));
      const store = getStore(storeType);
      const entry = store.find((e) => e.templateId === templateId);
      if (!entry) return;
      const unitYen = entry.yen > 0 ? entry.yen : entry.coin > 0 ? entry.coin : 200;
      const totalCost = unitYen * qty;
      if (p.yen < totalCost) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: `Không đủ Yên! Cần ${totalCost.toLocaleString('vi-VN')} Yên.` });
        return;
      }
      const ok = addItemToBag(p, entry.templateId, qty, { options: entry.options, sys: entry.sys });
      if (!ok) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Hành trang đã đầy!' });
        return;
      }
      p.yen -= totalCost;
      const tpl = getItemTemplate(entry.templateId);
      send(conn.ws, { type: 'player:self', player: p });
      send(conn.ws, { type: 'toast', tone: 'success', text: `Đã mua ${qty}x ${tpl?.name ?? 'vật phẩm'} (-${totalCost} Yên).` });
      persistPlayerSnapshot(p);
      break;
    }

    case 'secretshop:buy': {
      const templateId = Number(msg.templateId);
      const tpl = getItemTemplate(templateId);
      if (!tpl || tpl.type === 19) return;
      const isEquip = isEquippableItemType(tpl.type);
      const rarity = isEquip ? Math.max(0, Math.min(6, Math.floor(Number(msg.rarity) || 0))) : 0;
      const upgrade = isEquip ? Math.max(0, Math.min(16, Math.floor(Number(msg.upgrade) || 0))) : 0;
      const qty = isEquip ? 1 : Math.max(1, Math.min(MAX_ITEM_STACK, Math.floor(Number(msg.quantity) || 1)));
      const ok = addItemToBag(p, tpl.id, qty, { rarity, upgrade });
      if (!ok) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Hành trang đã đầy (tối đa 42 ô)! Hãy bán bớt vật phẩm.' });
        return;
      }
      const rMeta = getRarityMeta(rarity);
      const suffix = isEquip
        ? ` [${rMeta.label}]${upgrade > 0 ? ` +${upgrade}` : ''}`
        : '';
      send(conn.ws, { type: 'player:self', player: p });
      send(conn.ws, {
        type: 'toast',
        tone: 'success',
        text: `Shop ẩn: Đã nhận ${qty}x ${tpl.name}${suffix} (0 Yên).`,
      });
      persistPlayerSnapshot(p);
      break;
    }

    case 'upgrade': {
      if (!zone) return;
      const equipUid = String(msg.equipUid || '');
      const stoneUid = String(msg.stoneUid || '');
      const useInsurance = Boolean(msg.useInsurance);

      let item = p.bag.find((i) => i.uid === equipUid) ?? Object.values(p.equipment).find((i) => i?.uid === equipUid) ?? null;
      if (!item) return;
      const tpl = getItemTemplate(item.templateId);
      if (!tpl || !isEquippableItemType(tpl.type)) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Chỉ nâng cấp được trang bị!' });
        return;
      }
      if (item.upgrade >= 16) {
        send(conn.ws, { type: 'toast', tone: 'info', text: 'Trang bị đã đạt cấp tối đa (+16)!' });
        return;
      }
      const stoneIdx = p.bag.findIndex((i) => i.uid === stoneUid);
      if (stoneIdx === -1) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Cần chọn Đá nâng cấp!' });
        return;
      }
      const stone = p.bag[stoneIdx];
      const stoneTpl = getItemTemplate(stone.templateId);
      if (!stoneTpl || stoneTpl.type !== 26) return;

      const stoneLevel = stone.templateId + 1;
      const coinTable =
        tpl.type === 1
          ? gameData.upgrades.coinUpWeapon
          : tpl.type === 0 || tpl.type === 2 || tpl.type === 4 || tpl.type === 6 || tpl.type === 8
            ? gameData.upgrades.coinUpClothe
            : gameData.upgrades.coinUpAdorn;
      const baseCost = Math.min(80000, Math.max(200, Math.round((coinTable[item.upgrade] ?? 500) / 10)));
      if (p.yen < baseCost) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: `Cần ${baseCost.toLocaleString('vi-VN')} Yên để đập đồ!` });
        return;
      }

      // Check optional Bảo hiểm sơ cấp (templateId 242): valid for upgrading from +0..+7 (to +1..+8)
      const canUseBasicInsurance = useInsurance && item.upgrade < 8;
      const insIdx = canUseBasicInsurance ? p.bag.findIndex((i) => i.templateId === 242 && i.quantity > 0) : -1;
      const protectedByInsurance = insIdx !== -1;

      p.yen -= baseCost;
      consumeOne(p, stoneIdx);
      if (protectedByInsurance) {
        const freshInsIdx = p.bag.findIndex((i) => i.templateId === 242 && i.quantity > 0);
        if (freshInsIdx !== -1) consumeOne(p, freshInsIdx);
      }

      // Authentic risk-reward upgrade chance scaled by stone tier (supports full +1..+16 range)
      const successRate = Math.min(95, Math.max(8, 86 - item.upgrade * 6 + stoneLevel * 6));
      const roll = Math.random() * 100;
      const success = roll <= successRate;

      if (success) {
        item.upgrade += 1;
        recomputePlayerStats(p);
        broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
        send(conn.ws, {
          type: 'upgrade:result',
          success: true,
          message: `Nâng cấp thành công! ${tpl.name} lên +${item.upgrade} (Tỉ lệ ${successRate}%).`,
          player: p,
        });
      } else if (protectedByInsurance) {
        send(conn.ws, {
          type: 'upgrade:result',
          success: false,
          message: `Thất bại nhưng Bảo hiểm sơ cấp đã giữ nguyên ${tpl.name} ở +${item.upgrade}!`,
          player: p,
        });
      } else if (item.upgrade >= 4) {
        item.upgrade -= 1;
        recomputePlayerStats(p);
        broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
        send(conn.ws, {
          type: 'upgrade:result',
          success: false,
          message: `Nâng cấp thất bại! ${tpl.name} tụt xuống +${item.upgrade} (Tỉ lệ ${successRate}%).`,
          player: p,
        });
      } else {
        send(conn.ws, {
          type: 'upgrade:result',
          success: false,
          message: `Nâng cấp thất bại! Trang bị giữ nguyên +${item.upgrade} (Tỉ lệ ${successRate}%).`,
          player: p,
        });
      }
      advanceTaskOnAction(conn, 'upgrade');
      void trackDailyProgress(p.id, { upgrades: 1 }).then(() => pushEventsState(p.id));
      persistPlayerSnapshot(p);
      break;
    }

    case 'stat:add': {
      const stat = String(msg.stat || '');
      const amount = Math.max(1, Math.min(20, Math.floor(Number(msg.amount) || 1)));
      if (p.potentialPoints < amount) return;
      if (stat === 'str') p.str += amount;
      else if (stat === 'dex') p.dex += amount;
      else if (stat === 'vit') p.vit += amount;
      else if (stat === 'int') p.int += amount;
      else return;

      p.potentialPoints -= amount;
      recomputePlayerStats(p);
      send(conn.ws, { type: 'player:self', player: p });
      persistPlayerSnapshot(p);
      break;
    }

    case 'skill:addPoint': {
      const stid = Number(msg.skillTemplateId);
      if (p.skillPoints <= 0) return;
      const tpl = getSkillTemplate(stid);
      if (!tpl || tpl.maxPoint <= 0 || stid === 0) return;
      if (tpl.classId !== p.classId) return;

      let sk = p.skills.find((s) => s.templateId === stid);
      if (!sk) {
        sk = { templateId: stid, point: 0 };
        p.skills.push(sk);
      }
      const reqLv = getSkillLevelData(tpl, 1)?.level ?? 1;
      if (sk.point <= 0 && p.level < reqLv) {
        send(conn.ws, {
          type: 'toast',
          tone: 'warn',
          text: `Cần đạt cấp ${reqLv} mới học được ${tpl.name}!`,
        });
        return;
      }
      if (sk.point >= Math.max(1, tpl.maxPoint)) return;
      sk.point += 1;
      p.skillPoints -= 1;

      recomputePlayerStats(p);
      send(conn.ws, { type: 'player:self', player: p });
      send(conn.ws, {
        type: 'toast',
        tone: 'success',
        text:
          tpl.type === 0
            ? `Đã tăng bị động ${tpl.name} lên cấp ${sk.point}!`
            : `Đã tăng ${tpl.name} lên cấp ${sk.point}! Chọn ô [1-5] để gán vào thanh kỹ năng.`,
      });
      persistPlayerSnapshot(p);
      break;
    }

    case 'hotbar:set': {
      const slot = Number(msg.slot);
      const stid = msg.skillTemplateId === null ? null : Number(msg.skillTemplateId);
      if (slot < 0 || slot > 4) return;
      if (stid !== null) {
        if (stid === 0) return;
        const tpl = getSkillTemplate(stid);
        if (!tpl || tpl.type === 0) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: 'Chiêu bị động tự kích hoạt, không cần gán vào thanh kỹ năng.' });
          return;
        }
        if (!p.skills.some((s) => s.templateId === stid && s.point > 0)) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: 'Hãy cộng điểm cho kỹ năng này trước khi gán vào thanh chiêu!' });
          return;
        }
        for (let i = 0; i < p.hotbar.length; i++) {
          if (p.hotbar[i] === stid) p.hotbar[i] = null;
        }
      }
      p.hotbar[slot] = stid;
      send(conn.ws, { type: 'player:self', player: p });
      persistPlayerSnapshot(p);
      break;
    }

    case 'class:enroll': {
      if (!zone) return;
      const classId = Number(msg.classId);
      if (classId < 1 || classId > 6) return;
      const cls = getClassTemplate(classId);
      if (!cls) return;

      const isSwitching = p.classId !== 0;
      if (!isSwitching) {
        if (p.level < 10) {
          send(conn.ws, {
            type: 'toast',
            tone: 'warn',
            text: `Cần đạt cấp 10 mới có thể nhập học! (Hiện tại Lv.${p.level}) Hãy làm nhiệm vụ để lên cấp.`,
          });
          return;
        }
      } else {
        if (p.classId === classId) {
          send(conn.ws, { type: 'toast', tone: 'info', text: `Bạn đang thuộc ${cls.name}.` });
          return;
        }
        const scrollIdx = p.bag.findIndex((i) => i.templateId === CLASS_SWITCH_SCROLL_ID && i.quantity > 0);
        if (scrollIdx === -1) {
          send(conn.ws, {
            type: 'toast',
            tone: 'warn',
            text: `Cần có Cuộn Chuyển Đổi Môn Phái (bán tại Kanata · ${CLASS_SWITCH_SCROLL_PRICE.toLocaleString('vi-VN')} Yên) để đổi hệ!`,
          });
          return;
        }
        // Consume 1 switch scroll
        consumeOne(p, scrollIdx);
        // Refund spent skill points from old class skills (never grant free duplicate points)
        const spentOnOld = p.skills
          .filter((s) => s.templateId !== 0)
          .reduce((sum, s) => sum + Math.max(0, s.point), 0);
        p.skillPoints += Math.max(0, spentOnOld);
        // Safely return old weapon to bag (or drop at feet if bag is full)
        const oldWpn = p.equipment['1'];
        if (oldWpn) {
          p.equipment['1'] = null;
          if (p.bag.length < 42) {
            p.bag.push(oldWpn);
          } else {
            addDrop(zone, oldWpn.templateId, oldWpn.quantity, p.x, p.y, null, Date.now(), oldWpn.rarity ?? 0, {
              upgrade: oldWpn.upgrade,
              options: oldWpn.options,
              sys: oldWpn.sys,
              droppedByPlayer: true,
            });
          }
        }
      }

      p.classId = classId;
      // Grant starter weapon for the chosen Ninja school!
      const wpnId = getClassStarterWeapon(classId);
      const wpn = createItemInstance(wpnId, 1, 0, [{ id: 0, param: 60 }, { id: 10, param: 8 }], classId, true);
      p.equipment['1'] = wpn;

      // Unlock full 14-skill school tree at point=0; hotbar remains empty until player spends points & binds!
      p.skills = [{ templateId: 0, point: 1 }];
      for (const stid of cls.skillTemplateIds) {
        p.skills.push({ templateId: stid, point: 0 });
      }
      p.hotbar = [null, null, null, null, null];
      if (!isSwitching) {
        p.skillPoints += 5;
        p.potentialPoints += 10;
      }

      recomputePlayerStats(p);
      p.hp = p.maxHp;
      p.mp = p.maxMp;
      broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
      send(conn.ws, { type: 'player:self', player: p });
      send(conn.ws, {
        type: 'toast',
        tone: 'success',
        text: isSwitching
          ? `Đã chuyển đổi sang ${cls.name}! Điểm kỹ năng đã được hoàn lại và vũ khí mới đã trang bị.`
          : `Nhập học thành công! Bạn đã trở thành ${cls.name} và nhận vũ khí môn phái.`,
      });
      emitFx(zone, { kind: 'levelup', x: p.x, y: p.y - 40, text: cls.name });
      persistPlayerSnapshot(p);
      promoteQuestIfObjectiveMet(conn, true);
      break;
    }

    case 'npc:interact': {
      const npcId = Number(msg.npcId);
      const tpl = getNpcTemplate(npcId);
      if (!tpl) return;
      conn.lastNpcId = npcId;
      send(conn.ws, { type: 'npc:dialog', dialog: buildNpcDialog(npcId, p) });
      break;
    }

    case 'npc:action': {
      if (!zone) return;
      const action = String(msg.action || '');
      if (action === 'heal') {
        p.hp = p.maxHp;
        p.mp = p.maxMp;
        emitFx(zone, { kind: 'heal', x: p.x, y: p.y - 36, text: 'Hồi phục đầy!' });
        send(conn.ws, { type: 'player:self', player: p });
      } else if (action === 'save') {
        p.savedMapId = p.mapId;
        send(conn.ws, { type: 'toast', tone: 'success', text: `Đã lưu tọa độ hồi sinh tại ${zone.map.name}.` });
        send(conn.ws, { type: 'player:self', player: p });
        persistPlayerSnapshot(p);
      } else if (action === 'leaderboard') {
        void getTopPlayers(Array.from(allClients.values()).map((c) => c.player)).then((entries) => {
          send(conn.ws, {
            type: 'leaderboard',
            entries,
          });
        });
      } else if (action === 'quest_accept') {
        const q = getActiveQuestDef(p.task.taskId);
        if (p.task.step !== 0) {
          send(conn.ws, { type: 'toast', tone: 'info', text: 'Bạn đã nhận nhiệm vụ này rồi.' });
          return;
        }
        const activeNpcId = msg.npcId !== undefined ? Number(msg.npcId) : conn.lastNpcId ?? -1;
        const npcHere = zone.map.npcs.some(
          (n) => (n.id === activeNpcId || ((activeNpcId === 7 || activeNpcId === 8) && (n.id === 7 || n.id === 8))) && isQuestNpcMatch(q, n.id),
        );
        if (!isQuestNpcMatch(q, activeNpcId) || !npcHere) {
          send(conn.ws, {
            type: 'toast',
            tone: 'warn',
            text: `Hãy tới ${getQuestNpcMapName(q.npcMapId)} gặp ${getQuestNpcName(q.npcId)} để nhận nhiệm vụ này!`,
          });
          return;
        }
        p.task.step = 1;
        p.task.count = 0;
        const readyNow = promoteQuestIfObjectiveMet(conn, false);
        send(conn.ws, { type: 'player:self', player: p });
        persistPlayerSnapshot(p);
        if (readyNow) {
          send(conn.ws, { type: 'npc:dialog', dialog: buildNpcDialog(activeNpcId, p) });
        } else {
          send(conn.ws, {
            type: 'toast',
            tone: 'success',
            text: `📜 Đã nhận NV #${q.id + 1}: ${q.name}. Hoàn thành rồi quay về gặp ${getQuestNpcName(q.npcId)} nhận quà!`,
          });
        }
      } else if (action === 'quest_complete') {
        const q = getActiveQuestDef(p.task.taskId);
        if (p.task.step === 1 && isQuestObjectiveMet(p, q)) {
          p.task.step = 2;
          p.task.count = q.requiredCount;
        }
        if (p.task.step !== 2) {
          send(conn.ws, {
            type: 'toast',
            tone: 'warn',
            text:
              p.task.step === 0
                ? `Hãy nhận nhiệm vụ từ ${getQuestNpcName(q.npcId)} trước!`
                : `Chưa hoàn thành mục tiêu (${Math.min(p.task.count, q.requiredCount)}/${q.requiredCount})!`,
          });
          return;
        }
        const activeNpcId = msg.npcId !== undefined ? Number(msg.npcId) : conn.lastNpcId ?? -1;
        const npcHere = zone.map.npcs.some(
          (n) => (n.id === activeNpcId || ((activeNpcId === 7 || activeNpcId === 8) && (n.id === 7 || n.id === 8))) && isQuestNpcMatch(q, n.id),
        );
        if (!isQuestNpcMatch(q, activeNpcId) || !npcHere) {
          send(conn.ws, {
            type: 'toast',
            tone: 'warn',
            text: `Hãy quay về ${getQuestNpcMapName(q.npcMapId)} gặp ${getQuestNpcName(q.npcId)} để trả nhiệm vụ và nhận thưởng!`,
          });
          return;
        }
        grantNpcQuestAssist(conn, zone, q);
        completeCurrentTask(conn, q.rewardYen, q.rewardExp);
      } else if (action === 'hidden_clue') {
        const activeNpcId = msg.npcId !== undefined ? Number(msg.npcId) : conn.lastNpcId ?? -1;
        const umayakiHere = (activeNpcId === 7 || activeNpcId === 8) && zone.map.npcs.some((n) => n.id === 7 || n.id === 8);
        if (!umayakiHere) return;
        const tpl = getNpcTemplate(activeNpcId);
        if (p.level < HIDDEN_MOTO_UNLOCK_LEVEL) {
          send(conn.ws, {
            type: 'npc:dialog',
            dialog: {
              npcId: activeNpcId,
              name: tpl?.name ?? 'Umayaki',
              greeting: `Haha, con tinh ý đấy ${p.name}! Đúng là có lời đồn về một "chiến mã thép không cần ăn cỏ" chạy nhanh như gió, nhưng công thức chế tạo rất nguy hiểm. Hãy đạt cấp ${HIDDEN_MOTO_UNLOCK_LEVEL} rồi quay lại hỏi ta nhé!`,
              options: [{ id: 'close', label: 'Tôi hiểu rồi', action: 'close' }],
            },
          });
          return;
        }
        if (!p.task.completedIds.includes(HIDDEN_MOTO_RUMOR_FLAG)) {
          p.task.completedIds.push(HIDDEN_MOTO_RUMOR_FLAG);
          send(conn.ws, { type: 'player:self', player: p });
          persistPlayerSnapshot(p);
        }
        send(conn.ws, {
          type: 'npc:dialog',
          dialog: {
            npcId: activeNpcId,
            name: tpl?.name ?? 'Umayaki',
            greeting: `🤫 Nói nhỏ thôi nhé! Ta nghe đồn Thợ rèn Kenshinto ở Làng Kojin (hoặc Làng Tone / Động Thủy Thạch) đang cất giấu một "Bản vẽ Động Cơ Cổ". Ông ấy cần lõi năng lượng từ quái vật mạnh mới rèn nổi chiến mã hai bánh biết gầm rú!\n\nHãy tới gặp Kenshinto và hỏi thẳng về "Bản vẽ Động Cơ Cổ"!`,
            options: [
              { id: 'go_kojin', label: 'Tới Làng Kojin gặp Kenshinto', action: 'travel', mapId: 10 },
              { id: 'close', label: 'Đóng', action: 'close' },
            ],
          },
        });
      } else if (action === 'hidden_accept') {
        const activeNpcId = msg.npcId !== undefined ? Number(msg.npcId) : conn.lastNpcId ?? -1;
        const kenshintoHere = activeNpcId === 6 && zone.map.npcs.some((n) => n.id === 6);
        if (!kenshintoHere) return;
        const hm = getHiddenMotoState(p.task.completedIds);
        if (hm.stage !== 'locked') {
          send(conn.ws, { type: 'npc:dialog', dialog: buildNpcDialog(6, p) });
          return;
        }
        if (p.level < HIDDEN_MOTO_UNLOCK_LEVEL) {
          send(conn.ws, {
            type: 'toast',
            tone: 'warn',
            text: `Cần đạt Lv.${HIDDEN_MOTO_UNLOCK_LEVEL} mới đủ sức thu thập Lõi Động Cơ Cổ cho Kenshinto!`,
          });
          return;
        }
        if (!p.task.completedIds.includes(HIDDEN_MOTO_RUMOR_FLAG)) {
          p.task.completedIds.push(HIDDEN_MOTO_RUMOR_FLAG);
        }
        if (!p.task.completedIds.includes(HIDDEN_MOTO_ACTIVE_FLAG)) {
          p.task.completedIds.push(HIDDEN_MOTO_ACTIVE_FLAG);
        }
        p.task.completedIds = setHiddenMotoProgressInIds(p.task.completedIds, 0);
        emitFx(zone, { kind: 'levelup', x: p.x, y: p.y - 42, text: 'Mở Nhiệm Vụ Ẩn!' });
        send(conn.ws, {
          type: 'toast',
          tone: 'success',
          text: `✨ Đã mở khóa Nhiệm vụ ẩn: ${HIDDEN_MOTO_QUEST.name}! Hạ ${HIDDEN_MOTO_TARGET} quái Lv.15+ để thu thập Lõi Động Cơ Cổ.`,
        });
        send(conn.ws, { type: 'player:self', player: p });
        persistPlayerSnapshot(p);
      } else if (action === 'hidden_complete') {
        const activeNpcId = msg.npcId !== undefined ? Number(msg.npcId) : conn.lastNpcId ?? -1;
        const kenshintoHere = activeNpcId === 6 && zone.map.npcs.some((n) => n.id === 6);
        if (!kenshintoHere) return;
        const hm = getHiddenMotoState(p.task.completedIds);
        if (hm.stage !== 'ready') {
          send(conn.ws, {
            type: 'toast',
            tone: 'warn',
            text: `Cần đủ ${HIDDEN_MOTO_TARGET} Lõi Động Cơ Cổ (${hm.progress}/${HIDDEN_MOTO_TARGET}) trước khi lắp ráp Xe Moto!`,
          });
          return;
        }
        const motoOpts = getAuthenticOptionsForTemplate(MOTO_ITEM_ID);
        const granted = addItemToBag(p, MOTO_ITEM_ID, 1, {
          rarity: 6,
          upgrade: 0,
          options: motoOpts.options,
          sys: 0,
          isLock: true,
        });
        if (!granted) {
          send(conn.ws, {
            type: 'toast',
            tone: 'warn',
            text: 'Hành trang đã đầy! Hãy dọn trống ít nhất 1 ô rồi quay lại nhận Kawasaki H2R Hỏa Long.',
          });
          return;
        }
        if (!p.task.completedIds.includes(HIDDEN_MOTO_DONE_FLAG)) {
          p.task.completedIds.push(HIDDEN_MOTO_DONE_FLAG);
        }
        p.yen += HIDDEN_MOTO_QUEST.rewardYen;
        emitFx(zone, { kind: 'levelup', x: p.x, y: p.y - 44, text: 'Kawasaki H2R Hỏa Long!' });
        send(conn.ws, {
          type: 'toast',
          tone: 'success',
          text: `🏍️ Chúc mừng! Bạn đã nhận [Vàng] Kawasaki H2R Hỏa Long (+25.000 Yên, +30.000 EXP)! Mở Hành trang để trang bị ngay.`,
        });
        broadcastWorld({
          type: 'chat',
          msg: {
            id: `moto_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            channel: 'system',
            senderId: 'system',
            senderName: 'Bí mật',
            text: `🏍️ ${p.name} đã khám phá Nhiệm vụ ẩn của Kenshinto và chế tạo thành công [Vàng] Kawasaki H2R Hỏa Long!`,
            timestamp: Date.now(),
          },
        });
        gainExp(conn, zone, HIDDEN_MOTO_QUEST.rewardExp);
      }
      break;
    }

    case 'chat': {
      if (!zone) return;
      const now = Date.now();
      if (now - conn.lastChatAt < 400) return;
      conn.lastChatAt = now;
      const text = String(msg.text || '').trim().slice(0, 140);
      if (!text) return;
      if (text.toLowerCase() === 'shopan') return;
      const channel = msg.channel === 'world' ? 'world' : 'map';
      const chatMsg: ChatMessage = {
        id: `c_${now}_${Math.random().toString(36).slice(2, 6)}`,
        channel,
        senderId: p.id,
        senderName: p.name,
        text,
        timestamp: now,
      };
      if (channel === 'world') {
        broadcastWorld({ type: 'chat', msg: chatMsg });
      } else {
        broadcastZone(zone, { type: 'chat', msg: chatMsg });
      }
      break;
    }

    case 'respawn': {
      if (p.hp > 0) return;
      p.hp = p.maxHp;
      p.mp = p.maxMp;
      joinZone(conn, p.savedMapId || 22, p.zoneId);
      send(conn.ws, { type: 'toast', tone: 'info', text: 'Bạn đã hồi sinh tại làng.' });
      break;
    }

    case 'leaderboard:get': {
      void getTopPlayers(Array.from(allClients.values()).map((c) => c.player)).then((entries) => {
        send(conn.ws, {
          type: 'leaderboard',
          entries,
        });
      });
      break;
    }

    // --- Social: Friends ---
    case 'social:get': {
      void pushSocialState(p.id);
      break;
    }

    case 'friend:request': {
      const targetId = String(msg.targetId || '');
      void sendFriendRequest(p.id, targetId).then(async (res) => {
        if (!res.ok) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: res.message });
          return;
        }
        const targetConn = allClients.get(targetId);
        if (res.autoAccepted) {
          send(conn.ws, { type: 'toast', tone: 'success', text: `Hai bạn đã trở thành bạn bè!` });
          if (targetConn) {
            send(targetConn.ws, { type: 'toast', tone: 'success', text: `${p.name} đã chấp nhận kết bạn!` });
          }
        } else {
          send(conn.ws, { type: 'toast', tone: 'info', text: 'Đã gửi lời mời kết bạn.' });
          if (targetConn) {
            send(targetConn.ws, { type: 'toast', tone: 'info', text: `${p.name} gửi cho bạn một lời mời kết bạn!` });
          }
        }
        await pushSocialState(p.id);
        await pushSocialState(targetId);
      });
      break;
    }

    case 'friend:respond': {
      const requesterId = String(msg.requesterId || '');
      const accept = Boolean(msg.accept);
      void respondFriendRequest(p.id, requesterId, accept).then(async (res) => {
        if (!res.ok) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: res.message || 'Không thể xử lý lời mời.' });
          return;
        }
        const reqConn = allClients.get(requesterId);
        if (accept) {
          send(conn.ws, { type: 'toast', tone: 'success', text: 'Đã chấp nhận kết bạn!' });
          if (reqConn) send(reqConn.ws, { type: 'toast', tone: 'success', text: `${p.name} đã đồng ý kết bạn!` });
        } else {
          send(conn.ws, { type: 'toast', tone: 'info', text: 'Đã từ chối lời mời kết bạn.' });
        }
        await pushSocialState(p.id);
        await pushSocialState(requesterId);
      });
      break;
    }

    case 'friend:remove': {
      const targetId = String(msg.targetId || '');
      void removeFriendship(p.id, targetId).then(async () => {
        send(conn.ws, { type: 'toast', tone: 'info', text: 'Đã hủy kết bạn.' });
        await pushSocialState(p.id);
        await pushSocialState(targetId);
      });
      break;
    }

    // --- Private Chat (Friends Only) ---
    case 'pm:history': {
      const peerId = String(msg.peerId || '');
      void areFriends(p.id, peerId).then(async (ok) => {
        if (!ok) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: 'Chỉ có thể chat riêng với bạn bè!' });
          return;
        }
        const messages = await getPrivateChatHistory(p.id, peerId, 50);
        send(conn.ws, { type: 'pm:history', peerId, messages });
      });
      break;
    }

    case 'pm:send': {
      const peerId = String(msg.peerId || '');
      const text = String(msg.text || '').trim().slice(0, 180);
      if (!text) return;
      const nowPm = Date.now();
      if (nowPm - conn.lastChatAt < 350) return;
      conn.lastChatAt = nowPm;
      void areFriends(p.id, peerId).then(async (ok) => {
        if (!ok) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: 'Hãy kết bạn trước để chat riêng!' });
          return;
        }
        const saved = await savePrivateMessage(p.id, peerId, p.name, text);
        send(conn.ws, { type: 'pm:message', msg: saved });
        const peerConn = allClients.get(peerId);
        if (peerConn) {
          send(peerConn.ws, { type: 'pm:message', msg: saved });
        }
      });
      break;
    }

    // --- Trade (Friends Only, Same Map) ---
    case 'trade:invite': {
      const targetId = String(msg.targetId || '');
      if (playerTradeMap.has(p.id)) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Bạn đang trong một giao dịch khác.' });
        return;
      }
      const targetConn = allClients.get(targetId);
      if (!targetConn || targetConn.player.mapId !== p.mapId) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Người chơi không ở cùng bản đồ.' });
        return;
      }
      if (playerTradeMap.has(targetId)) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: `${targetConn.player.name} đang bận giao dịch.` });
        return;
      }
      void areFriends(p.id, targetId).then((ok) => {
        if (!ok) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: 'Phải kết bạn trước mới có thể giao dịch!' });
          return;
        }
        const inviteId = `tri_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        tradeInvites.set(inviteId, { inviteId, fromId: p.id, toId: targetId, createdAt: Date.now() });
        send(targetConn.ws, {
          type: 'trade:invite',
          invite: { inviteId, fromId: p.id, fromName: p.name, fromLevel: p.level },
        });
        send(conn.ws, { type: 'toast', tone: 'info', text: `Đã gửi lời mời giao dịch tới ${targetConn.player.name}.` });
      });
      break;
    }

    case 'trade:respond': {
      const inviteId = String(msg.inviteId || '');
      const accept = Boolean(msg.accept);
      const inv = tradeInvites.get(inviteId);
      tradeInvites.delete(inviteId);
      if (!inv || inv.toId !== p.id) return;
      const fromConn = allClients.get(inv.fromId);
      if (!accept) {
        if (fromConn) send(fromConn.ws, { type: 'toast', tone: 'info', text: `${p.name} đã từ chối giao dịch.` });
        return;
      }
      if (!fromConn || fromConn.player.mapId !== p.mapId || playerTradeMap.has(p.id) || playerTradeMap.has(inv.fromId)) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Không thể bắt đầu giao dịch lúc này.' });
        return;
      }
      void areFriends(p.id, inv.fromId).then((ok) => {
        if (!ok) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: 'Hai bạn cần kết bạn trước khi giao dịch!' });
          return;
        }
        const tradeId = `tr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const trade: InternalTradeSession = {
          tradeId,
          mapId: p.mapId,
          a: { playerId: fromConn.player.id, yen: 0, items: [], locked: false, confirmed: false },
          b: { playerId: p.id, yen: 0, items: [], locked: false, confirmed: false },
        };
        activeTrades.set(tradeId, trade);
        playerTradeMap.set(fromConn.player.id, tradeId);
        playerTradeMap.set(p.id, tradeId);
        syncTradeSession(trade);
      });
      break;
    }

    case 'trade:offer': {
      const tradeId = playerTradeMap.get(p.id);
      if (!tradeId) return;
      const trade = activeTrades.get(tradeId);
      if (!trade) return;
      const myOffer = trade.a.playerId === p.id ? trade.a : trade.b;
      const yen = Math.max(0, Math.min(p.yen, Math.floor(Number(msg.yen) || 0)));
      const rawItems = Array.isArray(msg.items) ? (msg.items as Array<{ uid?: string; quantity?: number }>) : [];
      const sanitized: Array<{ uid: string; quantity: number }> = [];
      const seen = new Set<string>();
      for (const ri of rawItems.slice(0, 12)) {
        const uid = String(ri.uid || '');
        if (!uid || seen.has(uid)) continue;
        const bagItem = p.bag.find((i) => i.uid === uid);
        if (!bagItem) continue;
        seen.add(uid);
        sanitized.push({ uid, quantity: Math.max(1, Math.min(bagItem.quantity, Math.floor(Number(ri.quantity) || 1))) });
      }
      myOffer.yen = yen;
      myOffer.items = sanitized;
      // Classic safety rule: any edit unlocks & unconfirms both sides
      trade.a.locked = false;
      trade.a.confirmed = false;
      trade.b.locked = false;
      trade.b.confirmed = false;
      syncTradeSession(trade);
      break;
    }

    case 'trade:lock': {
      const tradeId = playerTradeMap.get(p.id);
      if (!tradeId) return;
      const trade = activeTrades.get(tradeId);
      if (!trade) return;
      const myOffer = trade.a.playerId === p.id ? trade.a : trade.b;
      myOffer.locked = !myOffer.locked;
      if (!myOffer.locked) {
        trade.a.confirmed = false;
        trade.b.confirmed = false;
      }
      syncTradeSession(trade);
      break;
    }

    case 'trade:confirm': {
      const tradeId = playerTradeMap.get(p.id);
      if (!tradeId) return;
      const trade = activeTrades.get(tradeId);
      if (!trade || !trade.a.locked || !trade.b.locked) return;
      const myOffer = trade.a.playerId === p.id ? trade.a : trade.b;
      myOffer.confirmed = true;
      if (trade.a.confirmed && trade.b.confirmed) {
        finalizeTradeSwap(trade);
      } else {
        syncTradeSession(trade);
      }
      break;
    }

    case 'trade:cancel': {
      closeTradeForPlayer(p.id, `${p.name} đã hủy giao dịch.`);
      break;
    }

    // --- Duel / PK Tỷ thí (Friends Only, 5000 Yên stake, NO Hiếu chiến!) ---
    case 'duel:invite': {
      const targetId = String(msg.targetId || '');
      if (playerDuelMap.has(p.id)) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Bạn đang trong một trận tỷ thí khác!' });
        return;
      }
      if (p.yen < DUEL_STAKE_YEN) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: `Cần tối thiểu ${DUEL_STAKE_YEN.toLocaleString('vi-VN')} Yên để tỷ thí!` });
        return;
      }
      const targetConn = allClients.get(targetId);
      if (!targetConn || targetConn.player.mapId !== p.mapId || targetConn.player.hp <= 0) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Người chơi không ở cùng bản đồ hoặc đang kiệt sức.' });
        return;
      }
      if (playerDuelMap.has(targetId)) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: `${targetConn.player.name} đang tỷ thí với người khác.` });
        return;
      }
      if (targetConn.player.yen < DUEL_STAKE_YEN) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: `${targetConn.player.name} chưa đủ ${DUEL_STAKE_YEN.toLocaleString('vi-VN')} Yên để tỷ thí.` });
        return;
      }
      void areFriends(p.id, targetId).then((ok) => {
        if (!ok) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: 'Phải kết bạn trước mới có thể PK Tỷ thí!' });
          return;
        }
        const inviteId = `dui_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        duelInvites.set(inviteId, { inviteId, fromId: p.id, toId: targetId, createdAt: Date.now() });
        send(targetConn.ws, {
          type: 'duel:invite',
          invite: { inviteId, fromId: p.id, fromName: p.name, fromLevel: p.level, stakeYen: DUEL_STAKE_YEN },
        });
        send(conn.ws, { type: 'toast', tone: 'info', text: `Đã gửi lời mời tỷ thí (${DUEL_STAKE_YEN.toLocaleString('vi-VN')} Yên) tới ${targetConn.player.name}.` });
      });
      break;
    }

    case 'duel:respond': {
      const inviteId = String(msg.inviteId || '');
      const accept = Boolean(msg.accept);
      const inv = duelInvites.get(inviteId);
      duelInvites.delete(inviteId);
      if (!inv || inv.toId !== p.id) return;
      const fromConn = allClients.get(inv.fromId);
      if (!accept) {
        if (fromConn) send(fromConn.ws, { type: 'toast', tone: 'info', text: `${p.name} đã từ chối tỷ thí.` });
        return;
      }
      if (
        !fromConn ||
        fromConn.player.mapId !== p.mapId ||
        p.hp <= 0 ||
        fromConn.player.hp <= 0 ||
        playerDuelMap.has(p.id) ||
        playerDuelMap.has(inv.fromId)
      ) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Không thể bắt đầu tỷ thí lúc này.' });
        return;
      }
      if (p.yen < DUEL_STAKE_YEN || fromConn.player.yen < DUEL_STAKE_YEN) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: `Cả hai cần ít nhất ${DUEL_STAKE_YEN.toLocaleString('vi-VN')} Yên để tỷ thí!` });
        return;
      }
      void areFriends(p.id, inv.fromId).then((ok) => {
        if (!ok) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: 'Hai bạn cần kết bạn trước khi tỷ thí!' });
          return;
        }
        const duelId = `duel_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const startedAt = Date.now();
        const duel: InternalDuelSession = {
          duelId,
          aId: fromConn.player.id,
          bId: p.id,
          mapId: p.mapId,
          stakeYen: DUEL_STAKE_YEN,
          startedAt,
        };
        activeDuels.set(duelId, duel);
        playerDuelMap.set(fromConn.player.id, duelId);
        playerDuelMap.set(p.id, duelId);
        send(fromConn.ws, {
          type: 'duel:state',
          duel: { duelId, opponentId: p.id, opponentName: p.name, stakeYen: DUEL_STAKE_YEN, startedAt },
        });
        send(conn.ws, {
          type: 'duel:state',
          duel: { duelId, opponentId: fromConn.player.id, opponentName: fromConn.player.name, stakeYen: DUEL_STAKE_YEN, startedAt },
        });
        send(fromConn.ws, { type: 'toast', tone: 'warn', text: `⚔️ Tỷ thí với ${p.name} bắt đầu! Cược 5.000 Yên.` });
        send(conn.ws, { type: 'toast', tone: 'warn', text: `⚔️ Tỷ thí với ${fromConn.player.name} bắt đầu! Cược 5.000 Yên.` });
      });
      break;
    }

    case 'duel:forfeit': {
      const duelId = playerDuelMap.get(p.id);
      if (!duelId) return;
      const oppId = getDuelOpponentId(p.id);
      if (oppId) endDuel(duelId, oppId, p.id, `${p.name} đã xin thua tỷ thí.`);
      break;
    }

    // --- Open-world PK Đồ sát toggle ---
    case 'pk:toggle': {
      if (!zone) return;
      const next = typeof msg.enabled === 'boolean' ? msg.enabled : !p.pkMode;
      if (next && SAFE_MAP_IDS.has(zone.mapId)) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Không thể bật Đồ sát trong Làng hoặc Trường học!' });
        return;
      }
      p.pkMode = next;
      send(conn.ws, {
        type: 'toast',
        tone: next ? 'warn' : 'info',
        text: next
          ? 'Đã bật ĐỒ SÁT! Tự động tấn công người chơi trong tầm (chú ý thanh hiếu chiến!).'
          : 'Đã tắt Đồ sát. Người không bật Đồ sát sẽ không thể tấn công bạn.',
      });
      send(conn.ws, { type: 'player:self', player: p });
      broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
      break;
    }

    // --- Events: 7-Day Login, Daily Quests, Weekly & Monthly Void Boss Quests ---
    case 'events:get': {
      void pushEventsState(p.id);
      break;
    }

    case 'events:claimLogin': {
      void claimLoginRewardData(p).then((res) => {
        if (!res.ok) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: res.reason });
          return;
        }
        grantRewardBundleToPlayer(conn, zone, res.reward, `Điểm danh Ngày ${res.day}`);
        void pushEventsState(p.id);
      });
      break;
    }

    case 'events:claimDaily': {
      const questId = String(msg.questId || '');
      void claimDailyQuestData(p, questId).then((res) => {
        if (!res.ok) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: res.reason });
          return;
        }
        grantRewardBundleToPlayer(conn, zone, res.quest, `NV Ngày: ${res.quest.title}`);
        void pushEventsState(p.id);
      });
      break;
    }

    case 'events:claimBossQuest': {
      const cycleType = msg.cycleType === 'monthly' ? 'monthly' : 'weekly';
      void claimBossQuestData(p, cycleType).then((res) => {
        if (!res.ok) {
          send(conn.ws, { type: 'toast', tone: 'warn', text: res.reason });
          return;
        }
        grantRewardBundleToPlayer(conn, zone, res.def, res.def.title);
        void pushEventsState(p.id);
      });
      break;
    }
  }
}

function consumeOne(p: PrivatePlayerData, bagIndex: number): void {
  const inst = p.bag[bagIndex];
  if (!inst) return;
  inst.quantity -= 1;
  if (inst.quantity <= 0) {
    p.bag.splice(bagIndex, 1);
  }
}

function useConsumableItem(
  conn: ClientConn,
  zone: ZoneState,
  bagIndex: number,
  tpl: { id: number; type: number; name: string; level: number; iconId: number },
): void {
  const p = conn.player;
  const now = Date.now();
  const spec = CONSUMABLE_SPECS[tpl.id];

  // Lock HP, MP potions & food when Hiếu chiến bar is full (10/10)
  if ((p.pkPoints ?? 0) >= MAX_PK_POINTS && (tpl.type === 16 || tpl.type === 17 || tpl.type === 18)) {
    send(conn.ws, {
      type: 'toast',
      tone: 'error',
      text: `Thanh hiếu chiến đã đầy (${MAX_PK_POINTS}/${MAX_PK_POINTS})! Bị khóa dùng bình HP, MP và thức ăn. Hãy farm quái để giảm điểm!`,
    });
    return;
  }

  if (tpl.type === 16) {
    // Instant full heal in 1 crisp burst (no timer badge clutter)
    const hpGain = spec?.instantHp ?? Math.max(150, tpl.level * 36 + 150);
    p.hp = Math.min(p.maxHp, p.hp + hpGain);
    consumeOne(p, bagIndex);
    emitFx(zone, { kind: 'heal', x: p.x, y: p.y - 34, text: `+${hpGain} HP` });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
  } else if (tpl.type === 17) {
    const mpGain = spec?.instantMp ?? Math.max(150, tpl.level * 28 + 120);
    p.mp = Math.min(p.maxMp, p.mp + mpGain);
    consumeOne(p, bagIndex);
    emitFx(zone, { kind: 'heal', x: p.x, y: p.y - 34, text: `+${mpGain} MP` });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
  } else if (tpl.type === 18) {
    const hpPerTick = spec?.hpPerTick ?? Math.max(10, Math.round(tpl.level * 1.2 + 5));
    const mpPerTick = spec?.mpPerTick ?? hpPerTick;
    const durationMs = spec?.durationMs ?? 30 * MINUTE;
    p.hp = Math.min(p.maxHp, p.hp + (spec?.instantHp ?? hpPerTick));
    p.mp = Math.min(p.maxMp, p.mp + (spec?.instantMp ?? mpPerTick));
    upsertActiveEffect(p, {
      id: 'food_buff',
      kind: 'food',
      name: tpl.name,
      iconId: tpl.iconId,
      templateId: tpl.id,
      hpPerTick,
      mpPerTick,
      startedAt: now,
      expiresAt: now + durationMs,
      durationMs,
    });
    consumeOne(p, bagIndex);
    emitFx(zone, { kind: 'heal', x: p.x, y: p.y - 34, text: `${tpl.name} (${formatDurationVi(durationMs)})` });
    send(conn.ws, {
      type: 'toast',
      tone: 'success',
      text: `Đã dùng ${tpl.name}: hồi ${hpPerTick} HP & ${mpPerTick} MP mỗi 0.5 giây trong ${formatDurationVi(durationMs)}.`,
    });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
  }
  advanceTaskOnAction(conn, 'use_consumable');
}

function useSpecialItem(
  conn: ClientConn,
  zone: ZoneState,
  bagIndex: number,
  tpl: { id: number; type: number; name: string; level: number; iconId: number },
): void {
  const p = conn.player;
  if (tpl.id === 28) {
    // Nhân sâm ngàn năm: +10% EXP của level hiện tại
    const bonusExp = Math.max(50, Math.round(p.expToNext * 0.1));
    consumeOne(p, bagIndex);
    emitFx(zone, { kind: 'exp', x: p.x, y: p.y - 44, text: `+${bonusExp.toLocaleString('vi-VN')} EXP` });
    send(conn.ws, { type: 'toast', tone: 'success', text: `Dùng ${tpl.name}: +10% EXP (+${bonusExp.toLocaleString('vi-VN')}).` });
    gainExp(conn, zone, bonusExp);
    return;
  }
  if (tpl.id === 252) {
    p.skillPoints += 1;
    consumeOne(p, bagIndex);
    send(conn.ws, { type: 'toast', tone: 'success', text: `Học ${tpl.name}: +1 điểm kỹ năng!` });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
    return;
  }
  if (tpl.id === 253) {
    p.potentialPoints += 10;
    consumeOne(p, bagIndex);
    send(conn.ws, { type: 'toast', tone: 'success', text: `Học ${tpl.name}: +10 điểm tiềm năng!` });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
    return;
  }
  if (tpl.id === 240) {
    const refunded = Math.max(0, (p.str - 10) + (p.dex - 10) + (p.vit - 10) + (p.int - 10));
    p.str = 10; p.dex = 10; p.vit = 10; p.int = 10;
    p.potentialPoints += refunded;
    consumeOne(p, bagIndex);
    recomputePlayerStats(p);
    send(conn.ws, { type: 'toast', tone: 'success', text: `Đã tẩy tiềm năng! Hoàn lại ${refunded} điểm.` });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
    return;
  }
  if (tpl.id === 241) {
    let refunded = 0;
    for (const sk of p.skills) {
      if (sk.templateId === 0) {
        if (sk.point > 1) { refunded += sk.point - 1; sk.point = 1; }
      } else {
        refunded += sk.point;
        sk.point = 0;
      }
    }
    p.skillPoints += refunded;
    consumeOne(p, bagIndex);
    recomputePlayerStats(p);
    send(conn.ws, { type: 'toast', tone: 'success', text: `Đã tẩy kỹ năng! Hoàn lại ${refunded} điểm.` });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
    return;
  }
  if (tpl.id === 34 || tpl.id === 36) {
    if (tpl.id === 34) consumeOne(p, bagIndex);
    joinZone(conn, p.savedMapId || 22, p.zoneId);
    send(conn.ws, { type: 'toast', tone: 'info', text: `Đã dùng ${tpl.name} quay về điểm lưu!` });
    return;
  }
  if (tpl.id === 247) {
    // Thỏi bạc: đổi lấy 50.000 Yên + 200 Xu
    p.yen += 50000;
    p.xu += 200;
    consumeOne(p, bagIndex);
    emitFx(zone, { kind: 'yen', x: p.x, y: p.y - 38, text: '+50.000 Yên' });
    send(conn.ws, { type: 'toast', tone: 'success', text: `Mở ${tpl.name}: nhận +50.000 Yên & +200 Xu!` });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
    return;
  }
  if (tpl.id === 248) {
    // Nấm linh chi: x2 EXP đánh quái trong 5 giờ (cộng dồn khi dùng tiếp)
    const now = Date.now();
    const FIVE_HOURS = 5 * 60 * 60 * 1000;
    const prev = getActiveEffects(p).find((e) => e.id === 'exp_x2' && e.expiresAt > now);
    const baseExpire = prev ? prev.expiresAt : now;
    const expiresAt = baseExpire + FIVE_HOURS;
    const durationMs = expiresAt - now;
    upsertActiveEffect(p, {
      id: 'exp_x2',
      kind: 'exp_buff',
      name: `${tpl.name} (x2 EXP)`,
      iconId: tpl.iconId,
      templateId: tpl.id,
      hpPerTick: 0,
      mpPerTick: 0,
      expMult: 2,
      startedAt: now,
      expiresAt,
      durationMs,
    });
    consumeOne(p, bagIndex);
    emitFx(zone, { kind: 'exp', x: p.x, y: p.y - 44, text: 'x2 EXP (5h)' });
    send(conn.ws, { type: 'toast', tone: 'success', text: `Đã dùng ${tpl.name}: x2 EXP đánh quái (còn ${formatDurationVi(durationMs)})!` });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
    return;
  }
  if (tpl.id === 38) {
    // Phúc nang nhẫn giả: phần thưởng bất ngờ
    consumeOne(p, bagIndex);
    const roll = Math.random();
    let msgText = '';
    if (roll < 0.35) {
      const yenGain = 15000 + Math.floor(Math.random() * 25000);
      p.yen += yenGain;
      msgText = `+${yenGain.toLocaleString('vi-VN')} Yên`;
      emitFx(zone, { kind: 'yen', x: p.x, y: p.y - 38, text: msgText });
    } else if (roll < 0.65) {
      const stoneId = 4 + Math.floor(Math.random() * 4); // Đá cấp 5..8
      const st = getItemTemplate(stoneId);
      addItemToBag(p, stoneId, 1);
      msgText = `1x ${st?.name ?? 'Đá nâng cấp'}`;
    } else if (roll < 0.85) {
      addItemToBag(p, 28, 1); // Nhân sâm ngàn năm
      msgText = '1x Nhân sâm ngàn năm';
    } else {
      addItemToBag(p, 248, 1); // Nấm linh chi
      msgText = '1x Nấm linh chi (x2 EXP)';
    }
    send(conn.ws, { type: 'toast', tone: 'success', text: `Mở ${tpl.name}: nhận ${msgText}!` });
    send(conn.ws, { type: 'player:self', player: p });
    persistPlayerSnapshot(p);
    return;
  }
  if (tpl.id === CLASS_SWITCH_SCROLL_ID) {
    send(conn.ws, {
      type: 'toast',
      tone: 'info',
      text: 'Hãy mang Cuộn Chuyển Đổi đến gặp Cô Toyotomi, Thầy Ookamesama hoặc Thầy Kazeto để đổi hệ môn phái.',
    });
    return;
  }
  send(conn.ws, { type: 'toast', tone: 'info', text: `${tpl.name} hiện chưa hỗ trợ kích hoạt.` });
}

function handleAttack(conn: ClientConn, zone: ZoneState, skillTemplateId: number, targetMobId: string | null): void {
  const p = conn.player;
  const now = Date.now();

  // Require an equipped weapon in slot 1 to attack or use skills
  const eqWpn = p.equipment['1'];
  if (!eqWpn) {
    send(conn.ws, {
      type: 'toast',
      tone: 'warn',
      text: 'Bạn chưa trang bị vũ khí! Hãy mở Hành trang để mang vũ khí vào.',
    });
    return;
  }
  const reqClass = getWeaponRequiredClass(eqWpn.templateId);
  if (reqClass > 0 && p.classId !== reqClass) {
    const reqName = getClassTemplate(reqClass)?.name ?? 'môn phái khác';
    send(conn.ws, {
      type: 'toast',
      tone: 'warn',
      text: `Vũ khí đang cầm chỉ dành cho ${reqName}! Hãy đổi vũ khí đúng hệ để tấn công.`,
    });
    return;
  }

  // Enforce skill belongs to character's chosen class (0 = basic attack allowed for all)
  const myCls = getClassTemplate(p.classId);
  if (
    skillTemplateId !== 0 &&
    myCls &&
    !myCls.skillTemplateIds.includes(skillTemplateId)
  ) {
    skillTemplateId = 0;
  }

  let skillTpl = getSkillTemplate(skillTemplateId);
  let skillState = p.skills.find((s) => s.templateId === skillTemplateId && s.point > 0);
  if (!skillTpl || !skillState || skillTpl.type === 0) {
    skillTpl = getSkillTemplate(0);
    skillState = { templateId: 0, point: 1 };
    skillTemplateId = 0;
  }

  const levelData = getSkillLevelData(skillTpl, skillState.point || 1);
  const cdMs = getSkillCooldownMs(skillTpl, skillState.point || 1);
  const lastCd = conn.cooldowns.get(skillTemplateId) ?? 0;
  if (now < lastCd) return;

  const manaCost = getSkillManaCost(skillTemplateId, skillTpl, skillState.point || 1);
  if (p.mp < manaCost) {
    send(conn.ws, { type: 'toast', tone: 'warn', text: 'Không đủ MP!' });
    return;
  }

  const wasInAir = p.state === 'jump' || p.state === 'fall';
  const prevAttackAt = p.lastAttackAt;
  const pt = Math.max(1, skillState.point || 1);
  p.mp -= manaCost;
  conn.cooldowns.set(skillTemplateId, now + cdMs);
  p.lastSkillId = skillTemplateId;
  p.lastAttackAt = now;
  p.state = 'attack';

  const supportMult = 1 + (p.supportBonusPct ?? 0) / 100;

  // --- Type 2: School Buff / Support Skills matching exact Vietnamese descriptions ---
  if (skillTpl && skillTpl.type === 2) {
    let durationMs = 20000;
    let buffEffect: ActiveEffect = {
      id: `skill_buff_${skillTemplateId}`,
      kind: 'buff',
      name: skillTpl.name || 'Tăng lực',
      iconId: skillTpl.iconId || 0,
      templateId: skillTemplateId,
      hpPerTick: 0,
      mpPerTick: 0,
      atkPctBonus: 20,
      startedAt: now,
      expiresAt: now + durationMs,
      durationMs,
    };
    let toastFx = `${skillTpl.name}!`;
    let shareToAllies = false;

    switch (skillTemplateId) {
      case 6: // Raikou (Kiếm 35): Tàng hình + chí mạng đòn đầu
        durationMs = 12000 + pt * 1500;
        buffEffect = {
          ...buffEffect,
          buffKey: 'stealth',
          atkPctBonus: 12 + pt * 3,
          critNextAttack: true,
          expiresAt: now + durationMs,
          durationMs,
        };
        toastFx = `Ẩn thân · Chí mạng kế tiếp!`;
        break;
      case 13: // Taiyoutama (Phi tiêu 25): Vòng lửa thiêu đốt xung quanh
        durationMs = 18000 + pt * 1500;
        buffEffect = {
          ...buffEffect,
          buffKey: 'burn_aura',
          atkPctBonus: 12 + pt * 2,
          burnAuraDmg: Math.max(15, Math.round(p.atk * (0.28 + pt * 0.04))),
          expiresAt: now + durationMs,
          durationMs,
        };
        toastFx = `Vòng lửa thiêu đốt (${Math.round(durationMs / 1000)}s)!`;
        break;
      case 15: // Hoshitama (Phi tiêu 35): Ẩn thân + hồi HP & MP
        durationMs = 14000 + pt * 1500;
        buffEffect = {
          ...buffEffect,
          buffKey: 'stealth',
          atkPctBonus: 10,
          hpPerTick: Math.round((28 + pt * 12) * supportMult),
          mpPerTick: Math.round((20 + pt * 10) * supportMult),
          expiresAt: now + durationMs,
          durationMs,
        };
        toastFx = `Ẩn thân hồi sinh lực!`;
        break;
      case 22: // Aoiame (Kunai 25): Khúc gỗ thế thân chịu sát thương thay bản thân
        durationMs = 18000;
        buffEffect = {
          ...buffEffect,
          buffKey: 'decoy',
          atkPctBonus: 0,
          absorbCharges: 2 + Math.floor(pt / 2),
          dmgReductionPct: 50,
          expiresAt: now + durationMs,
          durationMs,
        };
        toastFx = `Thế thân (${buffEffect.absorbCharges} lần)!`;
        break;
      case 31: // Sogekihei (Cung 25): Tiêu tốn MP giảm sát thương quái đánh vào bản thân
        durationMs = 25000;
        buffEffect = {
          ...buffEffect,
          buffKey: 'mana_guard',
          atkPctBonus: 8,
          dmgReductionPct: 24 + pt * 4,
          expiresAt: now + durationMs,
          durationMs,
        };
        toastFx = `Khiên Chakra -${buffEffect.dmgReductionPct}% ST!`;
        break;
      case 33: { // Joutenhitomi (Cung 35): Tăng mạnh tấn công nhưng bản thân chịu tổn thương
        durationMs = 18000;
        const selfCost = Math.min(Math.max(0, p.hp - 1), Math.round(p.maxHp * 0.14));
        if (selfCost > 0) {
          p.hp -= selfCost;
          emitFx(zone, { kind: 'damage', x: p.x, y: p.y - 34, text: `-${selfCost}` });
        }
        buffEffect = {
          ...buffEffect,
          buffKey: 'berserk',
          atkPctBonus: 36 + pt * 6,
          expiresAt: now + durationMs,
          durationMs,
        };
        toastFx = `Cuồng công +${buffEffect.atkPctBonus}%!`;
        break;
      }
      case 47: // Suishou (Quạt 15): Hồi HP mỗi giây cho bản thân & đồng đội
        durationMs = 15000;
        shareToAllies = true;
        buffEffect = {
          ...buffEffect,
          buffKey: 'heal_aura',
          atkPctBonus: 0,
          hpPerTick: Math.round((36 + pt * 16) * supportMult),
          expiresAt: now + durationMs,
          durationMs,
        };
        toastFx = `Hồi HP +${buffEffect.hpPerTick * 2}/s!`;
        break;
      case 51: // Hayatemi (Quạt 35): Tăng đồng thời tấn công & phòng thủ cho bản thân & đồng đội
        durationMs = 25000;
        shareToAllies = true;
        buffEffect = {
          ...buffEffect,
          buffKey: 'team_aura',
          atkPctBonus: Math.round((18 + pt * 4) * supportMult),
          defPctBonus: Math.round((22 + pt * 5) * supportMult),
          expiresAt: now + durationMs,
          durationMs,
        };
        toastFx = `Chiến ca +${buffEffect.atkPctBonus}% Công/+${buffEffect.defPctBonus}% Thủ!`;
        break;
      case 52: // Bousouhayate (Quạt 40): Giảm hiệu ứng bất lợi & tăng kháng cho bản thân & đồng đội
        durationMs = 25000;
        shareToAllies = true;
        buffEffect = {
          ...buffEffect,
          buffKey: 'resist_aura',
          atkPctBonus: 0,
          resistBonus: Math.round((35 + pt * 8) * supportMult),
          dmgReductionPct: Math.min(40, Math.round((14 + pt * 2) * supportMult)),
          expiresAt: now + durationMs,
          durationMs,
        };
        toastFx = `Kháng hiệu ứng +${buffEffect.resistBonus}!`;
        break;
      case 58: // Totaaigo (Cung 60): Vòng băng bảo vệ bản thân
        durationMs = 24000;
        buffEffect = {
          ...buffEffect,
          buffKey: 'ice_shield',
          atkPctBonus: 10 + pt,
          defPctBonus: 25 + pt * 3,
          dmgReductionPct: Math.min(48, 22 + pt * 2),
          expiresAt: now + durationMs,
          durationMs,
        };
        toastFx = `Vòng Băng Hộ Thân!`;
        break;
      case 67:
      case 68:
      case 69:
      case 70:
      case 71:
      case 72: // Kage Bunshin (Lv.90): Phân thân hoàn hảo
        durationMs = 30000;
        buffEffect = {
          ...buffEffect,
          buffKey: 'clone',
          atkPctBonus: 32 + pt * 4,
          evasionBonus: 18 + pt * 5,
          resistBonus: 20 + pt * 4,
          expiresAt: now + durationMs,
          durationMs,
        };
        toastFx = `Ảnh Phân Thân (+${buffEffect.atkPctBonus}% Công)!`;
        break;
    }

    p.buffActiveUntil = Math.max(p.buffActiveUntil, now + durationMs);
    upsertActiveEffect(p, buffEffect);
    recomputePlayerStats(p);
    if (skillTemplateId === 47) {
      p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * 0.12));
    }

    emitFx(zone, {
      kind: 'skill',
      x: p.x,
      y: p.y,
      skillId: skillTemplateId,
      classId: p.classId,
      dir: p.dir,
      playerId: p.id,
      inAir: wasInAir,
      text: getClassPrimaryColor(p.classId),
    });
    emitFx(zone, { kind: 'heal', x: p.x, y: p.y - 44, text: toastFx });

    // Share Quạt support buffs with nearby friendly players within dx/dy
    if (shareToAllies) {
      const allyRangeX = Math.max(120, (levelData?.dx ?? 90) * 1.5);
      const allyRangeY = Math.max(110, (levelData?.dy ?? 90) * 1.5);
      const maxAllies = Math.max(1, (levelData?.maxFight ?? 3) - 1);
      const allies = Array.from(zone.players.values())
        .filter((c) => c.player.id !== p.id && c.player.hp > 0 && !c.player.pkMode)
        .filter((c) => Math.abs(c.player.x - p.x) <= allyRangeX && Math.abs(c.player.y - p.y) <= allyRangeY)
        .slice(0, maxAllies);
      for (const allyConn of allies) {
        const ap = allyConn.player;
        ap.buffActiveUntil = Math.max(ap.buffActiveUntil, now + durationMs);
        upsertActiveEffect(ap, { ...buffEffect, id: `${buffEffect.id}_ally` });
        recomputePlayerStats(ap);
        emitFx(zone, { kind: 'heal', x: ap.x, y: ap.y - 40, text: `${skillTpl.name} (+Đồng đội)` });
        send(allyConn.ws, { type: 'player:self', player: ap });
        broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(ap) });
      }
    }

    broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
    send(conn.ws, { type: 'player:self', player: p });
    return;
  }

  // --- Type 4: Kusenmono (#49 Quạt 25) - Revive exhausted ally + grant evasion ---
  if (skillTpl && skillTpl.type === 4) {
    const revRangeX = Math.max(130, (levelData?.dx ?? 80) * 1.6);
    const revRangeY = Math.max(110, (levelData?.dy ?? 80) * 1.6);
    const deadAlly = Array.from(zone.players.values()).find(
      (c) =>
        c.player.id !== p.id &&
        c.player.hp <= 0 &&
        Math.abs(c.player.x - p.x) <= revRangeX &&
        Math.abs(c.player.y - p.y) <= revRangeY,
    );
    const evaDuration = 15000;
    const evaBonus = Math.round((18 + pt * 5) * supportMult);

    emitFx(zone, {
      kind: 'skill',
      x: p.x,
      y: p.y,
      skillId: skillTemplateId,
      classId: p.classId,
      dir: p.dir,
      playerId: p.id,
      inAir: wasInAir,
      text: getClassPrimaryColor(p.classId),
    });

    if (deadAlly) {
      const ap = deadAlly.player;
      ap.hp = Math.max(1, Math.round(ap.maxHp * 0.65));
      ap.mp = Math.max(1, Math.round(ap.maxMp * 0.5));
      ap.state = 'stand';
      ap.buffActiveUntil = Math.max(ap.buffActiveUntil, now + evaDuration);
      upsertActiveEffect(ap, {
        id: 'revive_evasion',
        kind: 'buff',
        name: 'Hồi sinh · Né tránh',
        iconId: skillTpl.iconId || 0,
        hpPerTick: 0,
        mpPerTick: 0,
        evasionBonus: evaBonus,
        startedAt: now,
        expiresAt: now + evaDuration,
        durationMs: evaDuration,
      });
      recomputePlayerStats(ap);
      emitFx(zone, { kind: 'heal', x: ap.x, y: ap.y - 42, text: `Hồi sinh! +${evaBonus} Né` });
      send(deadAlly.ws, { type: 'toast', tone: 'success', text: `Bạn đã được ${p.name} hồi sinh!` });
      send(deadAlly.ws, { type: 'player:self', player: ap });
      broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(ap) });
      send(conn.ws, { type: 'toast', tone: 'success', text: `Đã hồi sinh ${ap.name}!` });
    } else {
      const selfHeal = Math.round(p.maxHp * 0.22 * supportMult);
      p.hp = Math.min(p.maxHp, p.hp + selfHeal);
      p.buffActiveUntil = Math.max(p.buffActiveUntil, now + evaDuration);
      upsertActiveEffect(p, {
        id: 'revive_evasion',
        kind: 'buff',
        name: skillTpl.name,
        iconId: skillTpl.iconId || 0,
        hpPerTick: 0,
        mpPerTick: 0,
        evasionBonus: evaBonus,
        startedAt: now,
        expiresAt: now + evaDuration,
        durationMs: evaDuration,
      });
      recomputePlayerStats(p);
      emitFx(zone, { kind: 'heal', x: p.x, y: p.y - 42, text: `+${selfHeal} HP · +${evaBonus} Né` });
      broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
    }
    send(conn.ws, { type: 'player:self', player: p });
    return;
  }

  // Range from skill template (distinct melee vs ranged feel per Ninja school)
  const isRanged = p.classId === 2 || p.classId === 4 || p.classId === 6;
  const baseRangeX =
    p.classId === 4 ? 260 : // Cung: longest reach
    p.classId === 2 ? 235 : // Phi Tiêu: crisp ranged throw
    p.classId === 6 ? 210 : // Quạt: mid-long wind wave
    p.classId === 5 ? 148 : // Đao: wide heavy cleave
    p.classId === 1 ? 132 : // Kiếm: balanced slash
    120; // Kunai / basic: quick close strike
  const dashExtraRange = skillTemplateId === 42 ? 120 : 0; // Aisubaagu wind-dash close-in
  const rangeX = Math.max(baseRangeX, Math.min(360, (levelData?.dx ?? 100) * 1.45)) + dashExtraRange;
  const rangeY = Math.max(96, Math.min(200, (levelData?.dy ?? 80) * 1.45));
  const maxTargets = Math.max(1, Math.min(6, levelData?.maxFight ?? (skillTpl?.type === 3 ? 4 : 1)));

  // Find candidate alive mobs inside range (prioritize targeted mob)
  const candidates = Array.from(zone.mobs.values())
    .filter((m) => m.alive)
    .filter((m) => Math.abs(m.x - p.x) <= rangeX && Math.abs(m.y - p.y) <= rangeY)
    .sort((a, b) => {
      if (targetMobId) {
        if (a.id === targetMobId) return -1;
        if (b.id === targetMobId) return 1;
      }
      return Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y);
    })
    .slice(0, maxTargets);

  // PvP target detection: Duel opponent OR outside safe maps when attacker OR target has pkMode ON
  const duelOppId = getDuelOpponentId(p.id);
  const canOpenWorldPk = !SAFE_MAP_IDS.has(zone.mapId);
  const pvpTargets = Array.from(zone.players.values())
    .filter((c) => c.player.id !== p.id && c.player.hp > 0)
    .filter((c) => {
      if (duelOppId && c.player.id === duelOppId) return true;
      if (canOpenWorldPk && (Boolean(p.pkMode) || Boolean(c.player.pkMode))) return true;
      return false;
    })
    .filter((c) => Math.abs(c.player.x - p.x) <= rangeX && Math.abs(c.player.y - p.y) <= rangeY)
    .slice(0, maxTargets);

  // Face target if one was hit (prefer mob, fall back to PvP target)
  if (candidates.length > 0) {
    p.dir = candidates[0].x >= p.x ? 1 : -1;
  } else if (pvpTargets.length > 0) {
    p.dir = pvpTargets[0].player.x >= p.x ? 1 : -1;
  }

  // #42 Aisubaagu (Đao 35): Dịch phong thuật nhanh chóng áp sát mục tiêu trước khi chém
  const primaryFxTarget = candidates[0] ?? pvpTargets[0]?.player ?? null;
  if (skillTemplateId === 42 && primaryFxTarget) {
    const destX = Math.max(24, Math.min(zone.map.tmw * zone.map.tileSize - 24, primaryFxTarget.x - p.dir * 26));
    p.x = destX;
    p.y = findGroundY(zone.map, destX, Math.max(0, primaryFxTarget.y - 12));
    broadcastZone(zone, {
      type: 'player:moved',
      playerId: p.id,
      x: p.x,
      y: p.y,
      vx: 0,
      vy: 0,
      dir: p.dir,
      state: 'attack',
    });
  }

  const fxHitTargets = [
    ...candidates.map((m) => ({ x: m.x, y: m.y })),
    ...pvpTargets.map((c) => ({ x: c.player.x, y: c.player.y })),
  ];

  broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
  emitFx(zone, {
    kind: 'skill',
    x: p.x,
    y: p.y,
    skillId: skillTemplateId,
    classId: p.classId,
    dir: p.dir,
    playerId: p.id,
    inAir: wasInAir,
    targetX: primaryFxTarget?.x ?? p.x + p.dir * (isRanged ? 180 : 76),
    targetY: primaryFxTarget ? primaryFxTarget.y - 16 : p.y - 18,
    hitTargets: fxHitTargets,
    text: getClassPrimaryColor(p.classId),
  });

  // Extract authentic offensive power scaling from skill level options
  let optPctBonus = 0;
  let optFlatBonus = 0;
  for (const rawOpt of levelData?.options ?? []) {
    const opt = extractSkillOption(rawOpt);
    if (!opt) continue;
    if (opt.id === 0 || opt.id === 1 || opt.id === 33) optPctBonus += opt.param;
    else if (opt.id === 2 || opt.id === 3 || opt.id === 4 || opt.id === 11) optFlatBonus += opt.param;
  }

  // First-strike passive (#55 Pawaraikou) + Stealth ambush guaranteed crit (#6 Raikou)
  const isFirstStrike = (p.firstStrikePct ?? 0) > 0 && now - prevAttackAt > 3500;
  const firstStrikeMult = isFirstStrike ? 1 + (p.firstStrikePct ?? 0) / 100 : 1;

  const activeList = getActiveEffects(p);
  const stealthCritIdx = activeList.findIndex(
    (e) => e.kind === 'buff' && e.buffKey === 'stealth' && e.critNextAttack && e.expiresAt > now,
  );
  const forceCritFromStealth = stealthCritIdx !== -1;
  if (forceCritFromStealth && (candidates.length > 0 || pvpTargets.length > 0)) {
    // Breaking stealth on ambush strike triggers guaranteed crit and reveals player
    activeList.splice(stealthCritIdx, 1);
    recomputePlayerStats(p);
  }
  const hasBurnAura = activeList.some(
    (e) => e.kind === 'buff' && e.buffKey === 'burn_aura' && e.expiresAt > now,
  );

  // Explicit multi-hit combo counts per NSO skill descriptions (#3: 3 nhát, #12/#16/#39/#64: 2 đòn)
  const comboHits =
    skillTemplateId === 3 ? 3 :
    skillTemplateId === 12 || skillTemplateId === 16 || skillTemplateId === 39 || skillTemplateId === 64 ? 2 :
    1;

  const skillMult =
    skillTemplateId === 0
      ? 1
      : Math.max(1.25, 1.25 + (pt - 1) * 0.14 + Math.min(1.6, optPctBonus / 180));

  for (const mob of candidates) {
    const missChance = Math.max(0, Math.min(18, (mob.level - p.level) * 0.6 - (p.accuracy ?? 0) * 0.08));
    if (missChance > 0 && Math.random() * 100 < missChance) {
      emitFx(zone, { kind: 'miss', x: mob.x, y: mob.y - 34, text: 'Né!' });
      continue;
    }
    const isCrit = forceCritFromStealth || Math.random() * 100 < p.crit;
    const variance = 0.9 + Math.random() * 0.2;
    const mobDef = mob.level * 1.4;
    const critMult = isCrit ? 1.85 + (p.critDmgBonus ?? 0) / 100 : 1;
    const rawDmg = Math.max(
      8,
      ((p.atk * skillMult + optFlatBonus * 0.28) * firstStrikeMult - mobDef) * variance * critMult,
    );
    const dmg = Math.round(rawDmg);

    mob.hp = Math.max(0, mob.hp - dmg);
    mob.hurtAt = now;
    mob.targetPlayerId = mob.templateId === 0 ? null : p.id;
    if (mob.levelBoss > 0 && zone.map.isBossArena && VOID_BOSS_BY_MAP_ID.has(zone.mapId)) {
      handleVoidBossHit(zone, mob, p.id, p.name, dmg);
    }

    // Apply authentic skill CC / DoT effects matching skill descriptions
    const stunExtra = p.stunBonusMs ?? 0;
    if (skillTemplateId === 4 || hasBurnAura || ((skillTemplateId === 61 || skillTemplateId === 62) && Math.random() < 0.35)) {
      mob.burnUntil = now + (skillTemplateId === 4 ? 7000 : 4500);
      mob.burnDmg = Math.max(12, Math.round(p.atk * (skillTemplateId === 4 ? 0.35 : 0.22)));
      mob.burnOwnerId = p.id;
    }
    if (skillTemplateId === 24 || ((skillTemplateId === 63 || skillTemplateId === 64) && Math.random() < 0.35)) {
      const dur = (skillTemplateId === 24 ? 3600 + pt * 450 : 2500) + stunExtra;
      mob.frozenUntil = now + dur;
      emitFx(zone, { kind: 'miss', x: mob.x, y: mob.y - 48, text: 'Đóng băng!' });
    }
    if (skillTemplateId === 40 || ((skillTemplateId === 65 || skillTemplateId === 66) && Math.random() < 0.35)) {
      const dur = (skillTemplateId === 40 ? 4200 + pt * 500 : 2300) + stunExtra;
      mob.stunnedUntil = now + dur;
      emitFx(zone, { kind: 'miss', x: mob.x, y: mob.y - 48, text: 'Choáng!' });
    }

    if (comboHits > 1) {
      let rem = dmg;
      for (let h = 0; h < comboHits; h++) {
        const part = h === comboHits - 1 ? rem : Math.max(1, Math.round(dmg / comboHits));
        rem = Math.max(0, rem - part);
        emitFx(zone, {
          kind: isCrit && h === 0 ? 'crit' : 'damage',
          x: mob.x + (h - (comboHits - 1) / 2) * 14,
          y: mob.y - 32 - h * 11,
          text: isCrit && h === 0 ? `${part}!` : `-${part}`,
        });
      }
    } else {
      emitFx(zone, {
        kind: isCrit ? 'crit' : 'damage',
        x: mob.x + (Math.random() - 0.5) * 14,
        y: mob.y - 34,
        text: isCrit ? `${dmg}!` : `-${dmg}`,
      });
    }

    if (mob.hp <= 0) {
      handleMobKilled(conn, zone, mob, now, skillTemplateId === 4 || Boolean(mob.burnUntil && mob.burnUntil > now));
    }

    broadcastZone(zone, { type: 'mob:update', mob });
  }

  for (const targetConn of pvpTargets) {
    const tp = targetConn.player;
    const isDuelHit = Boolean(duelOppId && tp.id === duelOppId);
    const dodgeChance = Math.min(35, Math.max(0, (tp.evasion ?? 0) * 0.2 - (p.accuracy ?? 0) * 0.08));
    if (dodgeChance > 0 && Math.random() * 100 < dodgeChance) {
      emitFx(zone, { kind: 'miss', x: tp.x, y: tp.y - 36, text: 'Né!' });
      continue;
    }

    // Check target decoy / shield buffs in PvP too
    const tpEffects = getActiveEffects(tp);
    const tpDecoy = tpEffects.find((e) => e.kind === 'buff' && e.buffKey === 'decoy' && (e.absorbCharges ?? 0) > 0 && e.expiresAt > now);
    if (tpDecoy) {
      tpDecoy.absorbCharges = (tpDecoy.absorbCharges ?? 1) - 1;
      if (tpDecoy.absorbCharges <= 0) {
        tp.activeEffects = tpEffects.filter((e) => e !== tpDecoy);
      }
      emitFx(zone, { kind: 'miss', x: tp.x, y: tp.y - 38, text: 'Thế thân!' });
      send(targetConn.ws, { type: 'player:self', player: tp });
      broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(tp) });
      continue;
    }

    const shieldRedPct = tpEffects
      .filter((e) => e.kind === 'buff' && e.expiresAt > now && (e.dmgReductionPct ?? 0) > 0)
      .reduce((acc, e) => Math.max(acc, e.dmgReductionPct ?? 0), 0);

    const isCrit = forceCritFromStealth || Math.random() * 100 < p.crit;
    const variance = 0.9 + Math.random() * 0.2;
    const critMult = isCrit ? 1.6 + (p.critDmgBonus ?? 0) / 100 : 1;
    const rawPvpDmg = Math.max(
      8,
      ((p.atk * skillMult + optFlatBonus * 0.2) * firstStrikeMult - tp.def * 0.55) * 0.65 * variance * critMult * (1 - shieldRedPct / 100),
    );
    const dmg = Math.round(rawPvpDmg);
    tp.hp = Math.max(0, tp.hp - dmg);

    emitFx(zone, {
      kind: isCrit ? 'crit' : 'damage',
      x: tp.x + (Math.random() - 0.5) * 14,
      y: tp.y - 38,
      text: isCrit ? `${dmg}!` : `-${dmg}`,
    });

    if (tp.hp <= 0) {
      if (isDuelHit) {
        const activeDuelId = playerDuelMap.get(p.id);
        if (activeDuelId) {
          endDuel(activeDuelId, p.id, tp.id);
        }
      } else {
        tp.hp = tp.maxHp;
        tp.mp = tp.maxMp;
        tp.state = 'stand';
        joinZone(targetConn, tp.savedMapId || 22, 0);
        send(targetConn.ws, {
          type: 'toast',
          tone: 'error',
          text: `Bạn đã bị ${p.name} hạ gục và được đưa về điểm hồi sinh!`,
        });
        void persistPlayerSnapshot(tp, true);

        // Penalty only applies if attacker has Đồ sát (pkMode) enabled!
        if (p.pkMode) {
          p.pkKills += 1;
          p.pkPoints = Math.min(MAX_PK_POINTS, (p.pkPoints ?? 0) + 1);
          const expLoss = Math.max(1, Math.round(p.expToNext * 0.005));
          p.exp -= expLoss; // Can go negative per requirement!
          send(conn.ws, {
            type: 'toast',
            tone: 'warn',
            text: `Đồ sát ${tp.name}! +1 hiếu chiến (${p.pkPoints}/${MAX_PK_POINTS}) · -${expLoss.toLocaleString('vi-VN')} EXP.${p.pkPoints >= MAX_PK_POINTS ? ' ĐÃ KHÓA HP/MP/THỨC ĂN!' : ''}`,
          });
          broadcastZone(zone, {
            type: 'chat',
            msg: {
              id: `pk_${now}_${Math.random().toString(36).slice(2, 5)}`,
              channel: 'system',
              senderId: 'system',
              senderName: 'Đồ sát',
              text: `🩸 ${p.name} đã đồ sát ${tp.name} tại ${zone.map.name}!`,
              timestamp: now,
            },
          });
          broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
          void persistPlayerSnapshot(p, true);
        } else {
          send(conn.ws, {
            type: 'toast',
            tone: 'info',
            text: `Bạn đã hạ gục kẻ đồ sát ${tp.name} (không tăng điểm hiếu chiến).`,
          });
        }
      }
    } else {
      send(targetConn.ws, { type: 'player:self', player: tp });
      broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(tp) });
    }
  }

  send(conn.ws, { type: 'player:self', player: p });
}

function handleMobKilled(
  conn: ClientConn | undefined,
  zone: ZoneState,
  mob: MobRuntimeState,
  now: number,
  dropKakyuuFood = false,
): void {
  mob.alive = false;
  mob.targetPlayerId = null;
  mob.frozenUntil = 0;
  mob.stunnedUntil = 0;
  mob.burnUntil = 0;
  mob.burnDmg = 0;
  mob.burnOwnerId = null;

  const isVoidBoss = Boolean(mob.levelBoss > 0 && zone.map.isBossArena && VOID_BOSS_BY_MAP_ID.has(zone.mapId));
  if (!isVoidBoss) {
    const spawn = zone.map.mobs.find((s) => s.spawnId === mob.spawnId);
    const respawnMs = mob.levelBoss > 0
      ? Math.max(15000, spawn?.refreshTime ?? 30000)
      : spawn ? Math.max(4000, Math.min(18000, spawn.refreshTime)) : 6000;
    zone.mobRespawnAt.set(mob.id, now + respawnMs);
  } else {
    zone.mobRespawnAt.delete(mob.id);
    handleVoidBossDefeated(zone, mob, conn, now);
  }

  if (!conn) return;
  const p = conn.player;
  p.mobsKilled += 1;
  const isCaveTheme =
    zone.map.zoneTheme === 'cave' || zone.map.zoneTheme === 'ice_cave' || zone.map.zoneTheme === 'snow';
  void trackDailyProgress(p.id, { kills: 1, caveKills: isCaveTheme ? 1 : 0 });
  if ((p.pkPoints ?? 0) > 0) {
    p.pkMobProgress = (p.pkMobProgress ?? 0) + 1;
    if (p.pkMobProgress >= MOBS_PER_PK_DECAY) {
      p.pkMobProgress = 0;
      p.pkPoints = Math.max(0, (p.pkPoints ?? 0) - 1);
      send(conn.ws, {
        type: 'toast',
        tone: 'success',
        text: `Farm đủ ${MOBS_PER_PK_DECAY} quái: giảm 1 điểm hiếu chiến (còn ${p.pkPoints}/${MAX_PK_POINTS}).`,
      });
      broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
    }
  }
  const bossMult = mob.levelBoss > 0 ? (mob.levelBoss === 2 ? 6 : 3.5) : 1;
  const expGain = Math.round((45 + mob.level * 28 + Math.pow(mob.level, 1.25) * 6) * bossMult);
  emitFx(zone, { kind: 'exp', x: mob.x, y: mob.y - 48, text: `+${expGain.toLocaleString('vi-VN')} EXP` });
  gainExp(conn, zone, expGain);
  advanceTaskOnMobKill(conn, mob.templateId, mob.level);
  advanceHiddenMotoQuest(conn, mob.templateId, mob.level);

  if (isVoidBoss) {
    return;
  }

  if (dropKakyuuFood) {
    const foodId = mob.level >= 25 ? 25 : mob.level >= 12 ? 24 : 23;
    addDrop(zone, foodId, 1, mob.x + 12, mob.y, p.id, now);
  }

  // Broadcast world announcement & cinematic boss defeat burst when a legendary raid boss falls
  if (mob.levelBoss > 0 && (zone.map.isBossArena || mob.levelBoss >= 2 || mob.level >= 50)) {
    const mobTpl = getMobTemplate(mob.templateId);
    const isLv99 = mob.level >= 99 || mob.templateId === 218;
    emitFx(zone, {
      kind: 'boss_defeat',
      x: mob.x,
      y: mob.y,
      classId: mob.levelBoss,
      text: isLv99 ? 'red' : 'gold',
    });
    broadcastWorld({
      type: 'chat',
      msg: {
        id: `boss_${now}_${Math.random().toString(36).slice(2, 6)}`,
        channel: 'system',
        senderId: 'system',
        senderName: 'Thế giới',
        text: `⚔️ ${p.name} đã hạ gục ${mob.levelBoss >= 2 ? 'Đại Boss' : 'Boss'} ${mobTpl?.name ?? 'Huyền thoại'} (Lv.${mob.level}) tại ${zone.map.name}!`,
        timestamp: now,
      },
    });

    const earnedAura: 'gold' | 'red' | null =
      mob.level >= 99 || mob.templateId === 218
        ? 'red'
        : mob.level >= 50
          ? 'gold'
          : null;
    if (earnedAura) {
      const ONE_YEAR_MS = 365 * 24 * 3600 * 1000;
      const recipients = zone.map.isBossArena
        ? [...zone.players.values()].filter((c) => c.player.hp > 0)
        : [conn];
      for (const rc of recipients) {
        const tp = rc.player;
        if (tp.bossAura === 'red' && earnedAura === 'gold') continue;
        tp.activeEffects = getActiveEffects(tp).filter((e) => e.kind !== 'boss_aura');
        tp.bossAura = earnedAura;
        upsertActiveEffect(tp, {
          id: earnedAura === 'red' ? 'boss_aura_red' : 'boss_aura_gold',
          kind: 'boss_aura',
          name: earnedAura === 'red' ? 'Huyết Quang Boss 100' : 'Hoàng Kim Boss 50+',
          iconId: 0,
          hpPerTick: 0,
          mpPerTick: 0,
          startedAt: now,
          expiresAt: now + ONE_YEAR_MS,
          durationMs: ONE_YEAR_MS,
        });
        emitFx(zone, {
          kind: 'levelup',
          x: tp.x,
          y: tp.y - 38,
          text: earnedAura === 'red' ? 'Tóc Đỏ · Huyết Quang!' : 'Tóc Vàng · Kim Quang!',
        });
        send(rc.ws, {
          type: 'toast',
          tone: 'success',
          text:
            earnedAura === 'red'
              ? `Hạ gục Boss Lv.${mob.level}! Hào quang đỏ rực rỡ tỏa ra và tóc bạn đã hóa Đỏ!`
              : `Hạ gục Boss Lv.${mob.level}! Hào quang vàng tỏa ra và tóc bạn đã hóa Vàng!`,
        });
        send(rc.ws, { type: 'player:self', player: tp });
        broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(tp) });
      }
    }
  }

  // Server-authoritative item drops!
  spawnDropsForMob(zone, mob, p.id);
}

function spawnDropsForMob(zone: ZoneState, mob: MobRuntimeState, ownerId: string): void {
  const now = Date.now();
  // Always drop Yên
  const yenAmount = Math.round((35 + mob.level * 24 + Math.random() * 25) * (mob.levelBoss > 0 ? (mob.levelBoss >= 2 ? 18 : 10) : 1));
  addDrop(zone, 12, yenAmount, mob.x - 12, mob.y, ownerId, now);

  // Dedicated rich loot shower for legendary raid bosses
  if (mob.levelBoss > 0 && (zone.map.isBossArena || mob.levelBoss >= 2 || mob.level >= 50)) {
    // High-tier upgrade stone (guaranteed, scaled across Lv.45..100)
    const minStone =
      mob.level >= 90 ? 8 : mob.level >= 75 ? 7 : mob.level >= 65 ? 6 : 4; // Đá cấp 5..12
    const maxStone =
      mob.level >= 90 ? 11 : mob.level >= 75 ? 9 : mob.level >= 65 ? 8 : 7;
    const stoneId = minStone + Math.floor(Math.random() * (maxStone - minStone + 1));
    addDrop(zone, stoneId, 1, mob.x + 14, mob.y, ownerId, now);

    // High-tier instant HP & MP potions (guaranteed)
    addDrop(zone, 565, 2, mob.x - 32, mob.y, ownerId, now);
    addDrop(zone, 566, 2, mob.x + 34, mob.y, ownerId, now);

    // Event / Special item drop (guaranteed 1-2 items)
    const eventPool: Record<number, number[]> = {
      7: [242, 28, 38, 247, 248],          // Quỷ Nhãn Vương (Lv.45)
      166: [242, 260, 28, 38, 247, 248],   // Sơn Tinh (Lv.50)
      167: [242, 260, 28, 38, 247, 248],   // Thủy Tinh (Lv.55)
      17: [248, 242, 28, 38, 247, 260],    // Kiếm Quỷ Băng Giá (Lv.65)
      140: [248, 28, 38, 247, 258, 252, 253], // Tử Lôi Diệu Thiên Long (Lv.75)
      141: [248, 28, 38, 247, 259, 252, 253], // Hỏa Kỳ Lân (Lv.85)
      219: [248, 252, 253, 247, 242, 260], // Băng Ma Quỷ Vương (Lv.92)
      218: [248, 252, 253, 258, 259, 247, 242, 260], // Tướng giặc (Lv.100)
    };
    const evList = eventPool[mob.templateId] ?? [28, 38, 247, 248];
    const pickedEvent = evList[Math.floor(Math.random() * evList.length)];
    addDrop(zone, pickedEvent, 1, mob.x - 50, mob.y, ownerId, now);

    if (mob.levelBoss >= 2 || Math.random() < 0.55) {
      const bonusEvent = evList[Math.floor(Math.random() * evList.length)];
      addDrop(zone, bonusEvent, 1, mob.x + 52, mob.y, ownerId, now);
    }

    // Thematic equipment drop
    const gearPoolByBoss: Record<number, number[]> = {
      7: [97, 102, 107, 112, 117, 122, 132, 142], // Quỷ Nhãn Vương (Lv.40-45 gear)
      166: [132, 142, 152, 162, 130, 140], // Sơn Tinh armor
      167: [118, 133, 143, 153, 163, 117], // Thủy Tinh armor/tiêu
      17: [98, 103, 108, 113, 118, 123, 152, 162], // Kiếm Quỷ Băng Giá (Lv.50 gear)
      140: [123, 103, 113, 102, 112, 122], // Lôi/Phong gear
      141: [98, 108, 97, 107, 162, 163],   // Hỏa gear
      219: [98, 103, 108, 113, 118, 123, 153, 163], // Băng Ma Quỷ Vương gear
      218: [98, 103, 108, 113, 118, 123, 162, 163], // Supreme Lv.100 boss set
    };
    const gearPool = gearPoolByBoss[mob.templateId] ?? [98, 103, 108, 113, 118, 123];
    const pickedGear = gearPool[Math.floor(Math.random() * gearPool.length)];
    const gearRarity = rollEquipmentRarity(mob.levelBoss);
    addDrop(zone, pickedGear, 1, mob.x, mob.y, ownerId, now, gearRarity);
    if (gearRarity >= 5) {
      const gearTpl = getItemTemplate(pickedGear);
      const rMeta = getRarityMeta(gearRarity);
      const killer = zone.players.get(ownerId)?.player.name ?? 'Ninja';
      broadcastWorld({
        type: 'chat',
        msg: {
          id: `rare_${now}_${Math.random().toString(36).slice(2, 6)}`,
          channel: 'system',
          senderId: 'system',
          senderName: 'Hiếm',
          text: `✨ ${killer} vừa đánh rơi trang bị [${rMeta.label}] ${gearTpl?.name ?? 'Cực phẩm'} tại ${zone.map.name}!`,
          timestamp: now,
        },
      });
    }
    return;
  }

  // Fallback elite drop (if any)
  if (mob.levelBoss === 1) {
    const eliteStone = mob.level >= 45 ? 4 : 3;
    addDrop(zone, eliteStone, 1, mob.x + 14, mob.y, ownerId, now);
    const eliteGear = [97, 102, 107, 112, 117, 122, 132, 142, 152, 162];
    const picked = eliteGear[Math.floor(Math.random() * eliteGear.length)];
    const gearRarity = rollEquipmentRarity(1);
    addDrop(zone, picked, 1, mob.x + 28, mob.y, ownerId, now, gearRarity);
    return;
  }

  const roll = Math.random();
  if (roll < 0.42) {
    // Upgrade stone (Đá cấp 1..6 based on mob level)
    const stoneId =
      mob.level >= 65 ? 5
        : mob.level >= 45 ? 4
          : mob.level >= 25 ? 3
            : mob.level >= 15 ? 2
              : mob.level >= 7 ? 1 : 0;
    addDrop(zone, stoneId, 1, mob.x + 12, mob.y, ownerId, now);
  } else if (roll < 0.68) {
    // HP / MP potion scaled by region level
    const potId =
      Math.random() > 0.45
        ? mob.level >= 60 ? 17 : mob.level >= 35 ? 16 : mob.level >= 20 ? 15 : mob.level >= 10 ? 14 : 13
        : mob.level >= 60 ? 22 : mob.level >= 35 ? 21 : mob.level >= 20 ? 20 : mob.level >= 10 ? 19 : 18;
    addDrop(zone, potId, 1, mob.x + 12, mob.y, ownerId, now);
  } else if (roll < 0.78 && mob.level >= 5) {
    // Bonus gear drop scaled to hunting zone level with 7-tier rarity roll!
    const gearPool =
      mob.level >= 55
        ? [98, 103, 108, 113, 118, 123, 133, 143, 153, 163]
        : mob.level >= 40
          ? [97, 102, 107, 112, 117, 122, 132, 142, 152, 162]
          : mob.level >= 28
            ? [96, 101, 106, 111, 116, 121, 131, 141, 151]
            : [94, 99, 104, 109, 114, 119, 124, 134, 144];
    const picked = gearPool[Math.floor(Math.random() * gearPool.length)];
    const gearRarity = rollEquipmentRarity(0);
    addDrop(zone, picked, 1, mob.x + 8, mob.y, ownerId, now, gearRarity);
    if (gearRarity >= 5) {
      const gearTpl = getItemTemplate(picked);
      const rMeta = getRarityMeta(gearRarity);
      const killer = zone.players.get(ownerId)?.player.name ?? 'Ninja';
      broadcastWorld({
        type: 'chat',
        msg: {
          id: `rare_${now}_${Math.random().toString(36).slice(2, 6)}`,
          channel: 'system',
          senderId: 'system',
          senderName: 'Hiếm',
          text: `✨ ${killer} vừa đánh rơi trang bị [${rMeta.label}] ${gearTpl?.name ?? 'Cực phẩm'} tại ${zone.map.name}!`,
          timestamp: now,
        },
      });
    }
  }
}

function addDrop(
  zone: ZoneState,
  templateId: number,
  quantity: number,
  x: number,
  y: number,
  ownerId: string | null,
  createdAt: number,
  rarity = 0,
  extra?: { upgrade?: number; options?: Array<{ id: number; param: number }>; sys?: number; droppedByPlayer?: boolean },
): void {
  const safeX = Math.max(24, Math.min(zone.map.tmw * zone.map.tileSize - 24, x));
  const groundY = findGroundY(zone.map, safeX, Math.max(0, y - 16));
  const drop: ItemDropState = {
    id: `dr_${crypto.randomBytes(5).toString('hex')}`,
    templateId,
    quantity,
    rarity,
    upgrade: extra?.upgrade,
    options: extra?.options,
    sys: extra?.sys,
    droppedByPlayer: extra?.droppedByPlayer,
    x: safeX,
    y: groundY,
    ownerId,
    createdAt,
  };
  zone.drops.set(drop.id, drop);
  broadcastZone(zone, { type: 'drop:add', drop });
}

function collectDrop(conn: ClientConn, zone: ZoneState, dropId: string, isAutoWalkOver: boolean): void {
  const p = conn.player;
  const drop = zone.drops.get(dropId);
  if (!drop) {
    if (!isAutoWalkOver) {
      send(conn.ws, { type: 'drop:remove', dropId });
    }
    return;
  }
  if (Math.hypot(drop.x - p.x, drop.y - p.y) > 165) {
    if (!isAutoWalkOver) {
      send(conn.ws, { type: 'toast', tone: 'warn', text: 'Hãy lại gần vật phẩm hơn để nhặt!' });
    }
    return;
  }

  if (drop.templateId === 12) {
    p.yen += drop.quantity;
    emitFx(zone, { kind: 'yen', x: drop.x, y: drop.y - 16, text: `+${drop.quantity} Yên` });
    void trackDailyProgress(p.id, { yenEarned: drop.quantity });
  } else {
    const added = addItemToBag(p, drop.templateId, drop.quantity, {
      rarity: drop.rarity ?? 0,
      upgrade: drop.upgrade ?? 0,
      options: drop.options,
      sys: drop.sys,
    });
    if (!added) {
      if (!isAutoWalkOver) {
        send(conn.ws, { type: 'toast', tone: 'warn', text: 'Hành trang đã đầy!' });
      }
      return;
    }
    const tpl = getItemTemplate(drop.templateId);
    const rTag = tpl && isEquippableItemType(tpl.type) && (drop.rarity ?? 0) > 0 ? `[${getRarityMeta(drop.rarity).label}] ` : '';
    const upTag = (drop.upgrade ?? 0) > 0 ? ` +${drop.upgrade}` : '';
    emitFx(zone, {
      kind: 'loot',
      x: drop.x,
      y: drop.y - 16,
      text: `+${drop.quantity} ${rTag}${tpl?.name ?? 'Vật phẩm'}${upTag}`,
    });
  }

  zone.drops.delete(dropId);
  broadcastZone(zone, { type: 'drop:remove', dropId });
  send(conn.ws, { type: 'player:self', player: p });
  persistPlayerSnapshot(p);
}

function buildNpcDialog(npcId: number, p: PrivatePlayerData): NpcDialogPayload {
  const dialog = buildNpcDialogBase(npcId, p);
  const quest = getActiveQuestDef(p.task.taskId);
  const hm = getHiddenMotoState(p.task.completedIds);

  if (isQuestNpcMatch(quest, npcId)) {
    const qTag = quest.repeatable ? 'Tuần tra' : `#${quest.id + 1}`;
    const assistText = quest.npcAssist ? ` · Quà thêm: ${quest.npcAssist.label}` : '';
    const rewardSummary = `${quest.rewardYen.toLocaleString('vi-VN')} Yên · ${quest.rewardExp.toLocaleString('vi-VN')} EXP${assistText}`;

    if (p.task.step === 0) {
      dialog.options = [
        {
          id: 'quest_accept',
          label: `📜 Nhận NV ${qTag}: ${quest.name} (${rewardSummary})`,
          action: 'quest_accept',
        },
        ...dialog.options,
      ];
      const intro = quest.storyText
        ? `📜 [Nhiệm vụ mới ${qTag}] ${quest.name}\n${quest.storyText}\nMục tiêu: ${quest.targetLabel} (${quest.requiredCount}).`
        : `📜 [Nhiệm vụ mới ${qTag}] ${quest.name}\nMục tiêu: ${quest.targetLabel} (${quest.requiredCount}) · Địa điểm: ${quest.locationHint}.`;
      dialog.greeting = `${intro}\n\n(${dialog.greeting})`;
    } else if (p.task.step === 2 || isQuestObjectiveMet(p, quest)) {
      dialog.options = [
        {
          id: 'quest_complete',
          label: `🎁 Trả NV ${qTag}: ${quest.name} (Nhận ${rewardSummary})`,
          action: 'quest_complete',
        },
        ...dialog.options,
      ];
      dialog.greeting = `✅ Xuất sắc! Con đã hoàn thành mục tiêu nhiệm vụ "${quest.name}". Hãy nhận phần thưởng từ ta!\n\n(${dialog.greeting})`;
    } else {
      const progress = Math.min(p.task.count, quest.requiredCount);
      dialog.greeting = `📌 Nhiệm vụ đang làm (${qTag}): ${quest.name} — ${quest.targetLabel} (${progress}/${quest.requiredCount}). Khi xong hãy quay lại gặp ta nhận quà!\n\n(${dialog.greeting})`;
    }
  }

  // Hidden Quest: Bí Mật Xe Moto (Umayaki -> Kenshinto)
  if ((npcId === 7 || npcId === 8) && hm.stage === 'locked' && !hm.hasRumor) {
    const closeIdx = dialog.options.findIndex((o) => o.action === 'close');
    const clueOpt = {
      id: 'hidden_clue',
      label: '💬 Hỏi nhỏ về tin đồn "chiến mã không cần cỏ"',
      action: 'hidden_clue' as const,
    };
    if (closeIdx >= 0) dialog.options.splice(closeIdx, 0, clueOpt);
    else dialog.options.push(clueOpt);
  } else if (npcId === 6) {
    if (hm.stage === 'locked' && (hm.hasRumor || p.level >= HIDDEN_MOTO_UNLOCK_LEVEL)) {
      const closeIdx = dialog.options.findIndex((o) => o.action === 'close');
      const acceptOpt = {
        id: 'hidden_accept',
        label: '🔍 [Nhiệm vụ ẩn] Hỏi về "Bản vẽ Động Cơ Cổ"',
        action: 'hidden_accept' as const,
      };
      if (closeIdx >= 0) dialog.options.splice(closeIdx, 0, acceptOpt);
      else dialog.options.push(acceptOpt);
    } else if (hm.stage === 'ready') {
      dialog.options = [
        {
          id: 'hidden_complete',
          label: '🏍️ [Nhiệm vụ ẩn] Lắp ráp & Nhận Kawasaki H2R Hỏa Long',
          action: 'hidden_complete',
        },
        ...dialog.options,
      ];
      dialog.greeting = `🏍️ Tuyệt vời! Con đã mang đủ ${hm.target}/${hm.target} Lõi Động Cơ Cổ! Ta có thể rèn xong siêu mô tô Kawasaki H2R Hỏa Long ngay bây giờ!\n\n(${dialog.greeting})`;
    } else if (hm.stage === 'active') {
      dialog.greeting = `⚙️ [Nhiệm vụ ẩn: ${HIDDEN_MOTO_QUEST.name}] Con đã thu thập ${hm.progress}/${hm.target} Lõi Động Cơ Cổ (hạ quái Lv.15+ để tìm thêm).\n\n(${dialog.greeting})`;
    }
  }

  return dialog;
}

function buildNpcDialogBase(npcId: number, p: PrivatePlayerData): NpcDialogPayload {
  const tpl = getNpcTemplate(npcId);
  const name = tpl?.name ?? 'NPC';

  if (npcId === 12) {
    const quest = getActiveQuestDef(p.task.taskId);
    const questNpcName = getQuestNpcName(quest.npcId);
    const questMapName = getQuestNpcMapName(quest.npcMapId);
    const taskText = isQuestNpcMatch(quest, npcId)
      ? `Ta có nhiệm vụ #${quest.id + 1}/100 (${quest.name}) dành cho con.`
      : p.task.step === 0
        ? `Nhiệm vụ tiếp theo (#${quest.id + 1}/100: ${quest.name}) do ${questNpcName} tại ${questMapName} giao.`
        : p.task.step === 2
          ? `Con đã xong mục tiêu NV #${quest.id + 1} (${quest.name}) — hãy gặp ${questNpcName} (${questMapName}) trả nhiệm vụ & nhận quà!`
          : `Con đang làm NV #${quest.id + 1}/100: ${quest.name} (${p.task.count}/${quest.requiredCount}) của ${questNpcName} (${questMapName}).`;
    return {
      npcId,
      name,
      greeting: `Chào ${p.name}! Ta là Trưởng làng Tajima. ${taskText}`,
      options: [
        { id: 'heal', label: 'Hồi phục sinh lực miễn phí', action: 'heal' },
        { id: 'lb', label: 'Xem bảng xếp hạng cao thủ', action: 'leaderboard' },
        { id: 'close', label: 'Tạm biệt', action: 'close' },
      ],
    };
  }
  if (npcId === 3) {
    return {
      npcId,
      name,
      greeting: 'Ta bán dược phẩm hồi HP và MP tinh chế. Con cần mua gì?',
      options: [
        { id: 'hp', label: 'Mua bình HP (Yên)', action: 'shop', storeType: 6 },
        { id: 'food', label: 'Xem thức ăn nhanh', action: 'shop', storeType: 8 },
        { id: 'heal', label: 'Băng bó miễn phí', action: 'heal' },
        { id: 'close', label: 'Đóng', action: 'close' },
      ],
    };
  }
  if (npcId === 4) {
    return {
      npcId,
      name,
      greeting: 'Cơm nắm, Tempura nóng hổi đây! Ăn vào phục hồi cả HP lẫn MP.',
      options: [
        { id: 'food', label: 'Cửa hàng thức ăn', action: 'shop', storeType: 8 },
        { id: 'close', label: 'Đóng', action: 'close' },
      ],
    };
  }
  if (npcId === 0) {
    return {
      npcId,
      name,
      greeting: `Binh khí sắc bén là linh hồn của Ninja. Mỗi môn phái chỉ dùng đúng loại vũ khí của mình! Ta cũng có bán Cuộn Chuyển Đổi Môn Phái (${CLASS_SWITCH_SCROLL_PRICE.toLocaleString('vi-VN')} Yên).`,
      options: [
        { id: 'wpn', label: 'Cửa hàng Binh khí & Cuộn Đổi Phái', action: 'shop', storeType: 2 },
        { id: 'close', label: 'Đóng', action: 'close' },
      ],
    };
  }
  if (npcId === 1) {
    return {
      npcId,
      name,
      greeting: 'Y phục Ninja bền chắc sẽ giúp con giảm sát thương từ quái vật.',
      options: [
        { id: 'armor', label: 'Áo giáp', action: 'shop', storeType: 22 },
        { id: 'pants', label: 'Quần', action: 'shop', storeType: 26 },
        { id: 'gloves', label: 'Găng tay', action: 'shop', storeType: 24 },
        { id: 'shoes', label: 'Giày', action: 'shop', storeType: 28 },
        { id: 'close', label: 'Đóng', action: 'close' },
      ],
    };
  }
  if (npcId === 2) {
    return {
      npcId,
      name,
      greeting: 'Trang sức giúp tăng sinh lực và tỷ lệ chí mạng cho Ninja.',
      options: [
        { id: 'neck', label: 'Dây chuyền (Liên)', action: 'shop', storeType: 16 },
        { id: 'ring', label: 'Nhẫn', action: 'shop', storeType: 17 },
        { id: 'jade', label: 'Ngọc bội', action: 'shop', storeType: 18 },
        { id: 'amulet', label: 'Phù hộ thân', action: 'shop', storeType: 19 },
        { id: 'close', label: 'Đóng', action: 'close' },
      ],
    };
  }
  if (npcId === 6) {
    return {
      npcId,
      name,
      greeting: 'Mang đá nâng cấp và Yên đến đây, ta sẽ giúp con cường hóa trang bị lên +16!',
      options: [
        { id: 'up', label: 'Mở lò nâng cấp trang bị', action: 'upgrade' },
        { id: 'close', label: 'Đóng', action: 'close' },
      ],
    };
  }
  if (npcId === 5) {
    return {
      npcId,
      name,
      greeting: 'Ta có thể lưu tọa độ hồi sinh và hồi phục thể lực cho con.',
      options: [
        { id: 'save', label: 'Lưu tọa độ hồi sinh tại đây', action: 'save' },
        { id: 'heal', label: 'Hồi phục HP & MP', action: 'heal' },
        { id: 'close', label: 'Đóng', action: 'close' },
      ],
    };
  }
  if (npcId === 9) {
    const enrollTag = p.classId === 0
      ? p.level >= 10 ? 'Nhập học' : 'Nhập học (Cần Lv.10)'
      : 'Đổi sang';
    const switchHint = p.classId !== 0 ? ' (Cần Cuộn Chuyển Đổi)' : '';
    return {
      npcId,
      name,
      greeting:
        p.classId === 0
          ? `Trường Hirosaki nổi tiếng về kiếm thuật và phi tiêu. ${p.level >= 10 ? 'Con đã đủ cấp 10, hãy chọn môn phái!' : 'Cần đạt Lv.10 (làm nhiệm vụ để lên cấp) mới có thể nhập học.'}`
          : `Con đang theo học ${getClassTemplate(p.classId)?.name ?? 'môn phái khác'}. Muốn chuyển đổi hệ cần có Cuộn Chuyển Đổi Môn Phái (bán tại Kanata - ${CLASS_SWITCH_SCROLL_PRICE.toLocaleString('vi-VN')} Yên).`,
      options: [
        { id: 'c1', label: `${enrollTag} Ninja Kiếm (Hỏa)${p.classId !== 1 ? switchHint : ''}`, action: 'enroll', classId: 1 },
        { id: 'c2', label: `${enrollTag} Ninja Phi Tiêu (Băng)${p.classId !== 2 ? switchHint : ''}`, action: 'enroll', classId: 2 },
        { id: 'lb', label: 'Bảng xếp hạng', action: 'leaderboard' },
        { id: 'close', label: 'Đóng', action: 'close' },
      ],
    };
  }
  if (npcId === 10) {
    const enrollTag = p.classId === 0
      ? p.level >= 10 ? 'Nhập học' : 'Nhập học (Cần Lv.10)'
      : 'Đổi sang';
    const switchHint = p.classId !== 0 ? ' (Cần Cuộn Chuyển Đổi)' : '';
    return {
      npcId,
      name,
      greeting:
        p.classId === 0
          ? `Trường Ookaza đào tạo Kunai và Cung thủ bậc thầy. ${p.level >= 10 ? 'Con đã sẵn sàng nhập học!' : 'Cần đạt Lv.10 mới có thể nhập học.'}`
          : `Con đang theo học ${getClassTemplate(p.classId)?.name ?? 'môn phái khác'}. Muốn chuyển đổi hệ cần có Cuộn Chuyển Đổi Môn Phái (bán tại Kanata - ${CLASS_SWITCH_SCROLL_PRICE.toLocaleString('vi-VN')} Yên).`,
      options: [
        { id: 'c3', label: `${enrollTag} Ninja Kunai${p.classId !== 3 ? switchHint : ''}`, action: 'enroll', classId: 3 },
        { id: 'c4', label: `${enrollTag} Ninja Cung${p.classId !== 4 ? switchHint : ''}`, action: 'enroll', classId: 4 },
        { id: 'close', label: 'Đóng', action: 'close' },
      ],
    };
  }
  if (npcId === 11) {
    const enrollTag = p.classId === 0
      ? p.level >= 10 ? 'Nhập học' : 'Nhập học (Cần Lv.10)'
      : 'Đổi sang';
    const switchHint = p.classId !== 0 ? ' (Cần Cuộn Chuyển Đổi)' : '';
    return {
      npcId,
      name,
      greeting:
        p.classId === 0
          ? `Trường Haruna tinh thông Đao pháp và Quạt thuật gió mạnh mẽ! ${p.level >= 10 ? 'Con đã đủ cấp 10 để nhập học.' : 'Cần đạt Lv.10 mới có thể nhập học.'}`
          : `Con đang theo học ${getClassTemplate(p.classId)?.name ?? 'môn phái khác'}. Muốn chuyển đổi hệ cần có Cuộn Chuyển Đổi Môn Phái (bán tại Kanata - ${CLASS_SWITCH_SCROLL_PRICE.toLocaleString('vi-VN')} Yên).`,
      options: [
        { id: 'c5', label: `${enrollTag} Ninja Đao (Hỏa)${p.classId !== 5 ? switchHint : ''}`, action: 'enroll', classId: 5 },
        { id: 'c6', label: `${enrollTag} Ninja Quạt (Phong)${p.classId !== 6 ? switchHint : ''}`, action: 'enroll', classId: 6 },
        { id: 'close', label: 'Đóng', action: 'close' },
      ],
    };
  }
  if (npcId === 7 || npcId === 8) {
    return {
      npcId,
      name,
      greeting: 'Ta sẽ đưa con di chuyển nhanh tới các ngôi trường, làng lớn và vùng đất luyện cấp cao!',
      options: [
        { id: 't22', label: 'Về Làng Tone', action: 'travel', mapId: 22 },
        { id: 't1', label: 'Tới Trường Hirosaki (Kiếm / Tiêu)', action: 'travel', mapId: 1 },
        { id: 't27', label: 'Tới Trường Haruna (Đao / Quạt)', action: 'travel', mapId: 27 },
        { id: 't72', label: 'Tới Trường Ookaza (Kunai / Cung)', action: 'travel', mapId: 72 },
        { id: 't10', label: 'Tới Làng Kojin', action: 'travel', mapId: 10 },
        { id: 't33', label: 'Tới Thung Lũng Kuro (Lv.35+)', action: 'travel', mapId: 33 },
        { id: 't36', label: 'Tới Cổ Mộ Bạch Long (Lv.45+)', action: 'travel', mapId: 36 },
        { id: 't39', label: 'Tới Động Thủy Thạch (Hang Cựu Binh Lv.54+)', action: 'travel', mapId: 39 },
        { id: 't42', label: 'Tới Rừng Bạch Dương Tuyết (Núi Tuyết Lv.63+)', action: 'travel', mapId: 42 },
        { id: 't46', label: 'Tới Tuyệt Đỉnh Băng Phong (Lv.75+)', action: 'travel', mapId: 46 },
        { id: 'close', label: 'Đóng', action: 'close' },
      ],
    };
  }

  const flavorGreetings: Record<number, string> = {
    15: `Chào ${p.name}! Ta là Fujiwara. Vùng Cựu Binh Hang Động và Núi Tuyết phía đông ẩn giấu rất nhiều bãi luyện cấp từ Lv.48 tới Lv.78 đấy.`,
    19: `Ta là Kirin của Làng Kojin. Chuẩn bị bình HP/MP đầy đủ trước khi bước vào Hang Đá Obake nhé!`,
    24: `Xin chào ${p.name}, ta là Okanechan! Hãy chăm chỉ làm 100 nhiệm vụ để tích lũy Yên và Đá nâng cấp.`,
    25: `Ta là Hiền nhân Rikudou. Khi kết hợp độ hiếm trang bị cao với cường hóa +12 trở lên, sức mạnh sẽ tăng vượt bậc!`,
    26: `Ta là Goosho. Dù ở làng hay ở Thung Lũng Kuro tiền tuyến, ta luôn sẵn sàng tiếp tế cho các Ninja.`,
    28: `Chào ${p.name}, ta là Shinwa. Quái cấp càng cao càng có cơ hội rơi Đá cấp 4–5 và đồ Lv.30–40 cực hiếm!`,
    29: `Ánh trăng chiếu rọi Làng Tone... Chị Hằng luôn dõi theo và chúc phúc cho hành trình tu luyện của ${p.name}.`,
    30: `Haha, may mắn sẽ mỉm cười với Ninja kiên trì nhất! Chúc ${p.name} sớm nhặt được trang bị Vàng Truyền Thuyết!`,
  };

  return {
    npcId,
    name,
    greeting: flavorGreetings[npcId] ?? `Chào hiệp sĩ ${p.name}! Chúc con phiêu lưu vui vẻ trong thế giới Ninja School.`,
    options: [
      { id: 'heal', label: 'Hồi sức nhanh miễn phí', action: 'heal' },
      { id: 'close', label: 'Đóng', action: 'close' },
    ],
  };
}

const WATER_MOB_MASK =
  TILE_FLAGS.T_WATERFLOW | TILE_FLAGS.T_UNDERWATER | TILE_FLAGS.T_WATERFALL | TILE_FLAGS.T_TOPFALL;

function isTileInWater(map: MapTemplate, tx: number, y: number): boolean {
  const ts = map.tileSize;
  const bodyTy = Math.floor((y - 8) / ts);
  const footTy = Math.floor((y + 4) / ts);
  return (
    (getTileType(map, tx, bodyTy) & WATER_MOB_MASK) !== 0 ||
    (getTileType(map, tx, footTy) & WATER_MOB_MASK) !== 0
  );
}

function canMobStepTo(
  map: MapTemplate,
  nextX: number,
  y: number,
  dir: number,
  isFlying: boolean,
  waterOnly = false,
): boolean {
  const ts = map.tileSize;
  const maxX = map.tmw * ts - 20;
  if (nextX < 20 || nextX > maxX) return false;
  const probeX = nextX + dir * 10;
  const probeTx = Math.floor(probeX / ts);
  const centerTx = Math.floor(nextX / ts);
  if (probeTx < 0 || probeTx >= map.tmw || centerTx < 0 || centerTx >= map.tmw) return false;

  const waistTy = Math.floor((y - 10) / ts);
  const chestTy = Math.floor((y - 22) / ts);
  if (
    isWallBlockingMove(getTileType(map, probeTx, waistTy), dir) ||
    isWallBlockingMove(getTileType(map, probeTx, chestTy), dir)
  ) {
    return false;
  }

  if (waterOnly) {
    if (!isTileInWater(map, centerTx, y) || !isTileInWater(map, probeTx, y)) {
      return false;
    }
  }

  if (!isFlying) {
    const footTy = Math.floor((y + 4) / ts);
    const footFlag = getTileType(map, probeTx, footTy);
    if (!isWalkableSurface(footFlag)) {
      return false;
    }
  }
  return true;
}

// Initialize Void Boss cycle state from PostgreSQL and run 15s schedule announcements/flushes
void initVoidBossCycles().catch((err) => console.error('[events] initVoidBossCycles error:', err));
setInterval(() => {
  void (async () => {
    try {
      await flushAllDirtyBossCycles();
      const events = await tickBossSchedule(Date.now());
      for (const ev of events) {
        if (ev.type === 'spawn') {
          syncVoidBossInZone(ev.bossMapId);
        } else if (ev.type === 'expired') {
          evictPlayersFromBossArena(
            ev.bossMapId,
            `🔒 Thời gian sự kiện đã hết! ${ev.def.name} đã rút lui về Hư Không và khu Boss đã phong ấn lại.`,
          );
          syncVoidBossInZone(ev.bossMapId);
        }
        broadcastWorld({
          type: 'boss:banner',
          title: ev.title,
          subtitle: ev.subtitle,
          tone: ev.type,
          bossMapId: ev.bossMapId,
        });
        broadcastWorld({
          type: 'chat',
          msg: {
            id: `boss_ev_${Date.now()}_${ev.bossMapId}_${ev.type}`,
            channel: 'system',
            senderId: 'system',
            senderName: 'Phong Ấn Quỷ',
            text: ev.chatText,
            timestamp: Date.now(),
          },
        });
      }
      if (events.length > 0) {
        broadcastEventsStateAll();
      }
    } catch (err) {
      console.error('[events] tickBossSchedule error:', err);
    }
  })();
}, 15_000);

// Start authoritative 10Hz game simulation loop
let simTick = 0;
setInterval(() => {
  simTick += 1;
  const now = Date.now();
  const isPatrolSyncTick = simTick % 2 === 0;

  for (const zone of zones.values()) {
    if (zone.players.size === 0) continue;

    // 1. Active timed consumable effects (every 500ms) + passive HP/MP regen for alive players
    for (const conn of zone.players.values()) {
      const p = conn.player;
      let dirty = false;

      if (now - conn.lastEffectTickAt >= 500) {
        conn.lastEffectTickAt = now;
        const effects = getActiveEffects(p);
        if (effects.length > 0) {
          let tickHp = 0;
          let tickMp = 0;
          let removedBuff = false;
          const remaining: ActiveEffect[] = [];
          for (const eff of effects) {
            if (eff.expiresAt <= now) {
              dirty = true;
              if (eff.kind === 'buff') removedBuff = true;
              if (eff.kind === 'food') {
                delete persistedEffects[p.id];
                scheduleSavePersistedEffects();
              }
              continue;
            }
            remaining.push(eff);
            if (p.hp > 0) {
              tickHp += eff.hpPerTick || 0;
              tickMp += eff.mpPerTick || 0;
            }
          }
          p.activeEffects = remaining;
          if (removedBuff && p.buffActiveUntil <= now) {
            recomputePlayerStats(p);
            broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(p) });
          }
          if (p.hp > 0 && (tickHp > 0 || tickMp > 0)) {
            const oldHp = p.hp;
            const oldMp = p.mp;
            p.hp = Math.min(p.maxHp, p.hp + tickHp);
            p.mp = Math.min(p.maxMp, p.mp + tickMp);
            if (p.hp !== oldHp || p.mp !== oldMp) dirty = true;
          }
        }
      }

      if (p.hp > 0 && now - conn.lastHpRegenAt >= 2500) {
        conn.lastHpRegenAt = now;
        const hpRegen = Math.max(4, Math.round(p.maxHp * 0.03)) + Math.round((p.hpRegen5s ?? 0) * 0.5);
        const mpRegen = Math.max(4, Math.round(p.maxMp * 0.05)) + Math.round((p.mpRegen5s ?? 0) * 0.5);
        if (p.hp < p.maxHp || p.mp < p.maxMp) {
          p.hp = Math.min(p.maxHp, p.hp + hpRegen);
          p.mp = Math.min(p.maxMp, p.mp + mpRegen);
          dirty = true;
        }
      }

      if (dirty) {
        send(conn.ws, { type: 'player:self', player: p });
      }
    }

    // 2. Mob respawn + patrol + aggro attacks
    const changedMobs: MobRuntimeState[] = [];
    for (const mob of zone.mobs.values()) {
      if (!mob.alive) {
        if (mob.levelBoss > 0 && zone.map.isBossArena && VOID_BOSS_BY_MAP_ID.has(zone.mapId)) {
          continue;
        }
        const respawnAt = zone.mobRespawnAt.get(mob.id) ?? 0;
        if (now >= respawnAt) {
          mob.alive = true;
          mob.hp = mob.maxHp;
          mob.x = mob.homeX;
          mob.y = mob.homeY;
          mob.targetPlayerId = null;
          zone.mobRespawnAt.delete(mob.id);
          changedMobs.push(mob);
          if (mob.levelBoss > 0 && zone.players.size > 0) {
            const tplRespawn = getMobTemplate(mob.templateId);
            broadcastZone(zone, {
              type: 'toast',
              tone: 'warn',
              text: `${mob.levelBoss >= 2 ? 'Đại Boss' : 'Boss'} ${tplRespawn?.name ?? 'Huyền thoại'} đã tái sinh!`,
            });
          }
        }
        continue;
      }

      const tpl = getMobTemplate(mob.templateId);
      if (!tpl || mob.templateId === 0) continue; // Scarecrow stands still

      // Tick burn DoT every 1 second (simTick runs at 10Hz)
      if (mob.burnUntil && mob.burnUntil > now && simTick % 10 === 0 && (mob.burnDmg ?? 0) > 0) {
        const bDmg = Math.max(4, Math.round(mob.burnDmg!));
        mob.hp = Math.max(0, mob.hp - bDmg);
        mob.hurtAt = now;
        const ownerConn = mob.burnOwnerId ? zone.players.get(mob.burnOwnerId) : undefined;
        if (ownerConn && mob.levelBoss > 0 && zone.map.isBossArena && VOID_BOSS_BY_MAP_ID.has(zone.mapId)) {
          handleVoidBossHit(zone, mob, ownerConn.player.id, ownerConn.player.name, bDmg);
        }
        emitFx(zone, { kind: 'damage', x: mob.x, y: mob.y - 32, text: `🔥 -${bDmg}` });
        if (mob.hp <= 0) {
          handleMobKilled(ownerConn, zone, mob, now, true);
          changedMobs.push(mob);
          continue;
        }
        changedMobs.push(mob);
      }

      // Skip movement & attacks while frozen or stunned
      if ((mob.frozenUntil && mob.frozenUntil > now) || (mob.stunnedUntil && mob.stunnedUntil > now)) {
        continue;
      }

      // Check aggro target (bosses sense intruders from farther away)
      const leashRange = mob.levelBoss > 0 ? 440 : 260;
      const aggroRange = mob.levelBoss > 0 ? 220 : 110;
      let target: ClientConn | undefined;
      if (mob.targetPlayerId) {
        const c = zone.players.get(mob.targetPlayerId);
        if (c && c.player.hp > 0 && Math.hypot(c.player.x - mob.x, c.player.y - mob.y) < leashRange) {
          target = c;
        } else {
          mob.targetPlayerId = null;
        }
      }

      if (!target && tpl.isAttack) {
        for (const c of zone.players.values()) {
          if (c.player.hp <= 0) continue;
          const isStealthed = getActiveEffects(c.player).some(
            (e) => e.kind === 'buff' && e.buffKey === 'stealth' && e.expiresAt > now,
          );
          if (isStealthed) continue;
          if (Math.hypot(c.player.x - mob.x, c.player.y - mob.y) < aggroRange) {
            target = c;
            mob.targetPlayerId = c.player.id;
            break;
          }
        }
      }

      if (target) {
        const dx = target.player.x - mob.x;
        const dist = Math.abs(dx);
        if (dist > 6) {
          mob.dir = dx > 0 ? 1 : -1;
        }
        const hitDist = mob.levelBoss > 0 ? 52 : 34;
        const atkCd = mob.levelBoss >= 2 ? 1250 : mob.levelBoss === 1 ? 1400 : 1500;
        if (dist > hitDist) {
          const nextX = mob.x + mob.dir * Math.min(dist - (hitDist - 4), tpl.speed * (mob.levelBoss > 0 ? 4.4 : 3.8));
          if (canMobStepTo(zone.map, nextX, mob.y, mob.dir, Boolean(tpl.flying), mob.templateId === 16)) {
            mob.x = nextX;
            changedMobs.push(mob);
          }
        } else if (now - mob.attackAt >= atkCd) {
          mob.attackAt = now;
          const tp = target.player;
          // Evasion (Né đòn) check from authentic gear options + buffs
          const dodgeChance = Math.min(45, Math.max(0, (tp.evasion ?? 0) * 0.22 - mob.level * 0.15));
          const isDodged = dodgeChance > 0 && Math.random() * 100 < dodgeChance;
          const tpEffects = getActiveEffects(tp);
          const decoy = !isDodged
            ? tpEffects.find(
                (e) => e.kind === 'buff' && e.buffKey === 'decoy' && (e.absorbCharges ?? 0) > 0 && e.expiresAt > now,
              )
            : undefined;
          emitFx(zone, {
            kind: 'mob_attack',
            x: mob.x,
            y: mob.y,
            targetX: tp.x,
            targetY: tp.y,
            dir: mob.dir,
            playerId: mob.id,
            skillId: mob.templateId,
            classId: mob.levelBoss,
            text: isDodged ? 'miss' : decoy ? 'decoy' : 'hit',
          });
          if (isDodged) {
            emitFx(zone, { kind: 'miss', x: tp.x, y: tp.y - 36, text: 'Né!' });
          } else {
            if (decoy) {
              decoy.absorbCharges = (decoy.absorbCharges ?? 1) - 1;
              if (decoy.absorbCharges <= 0) {
                tp.activeEffects = tpEffects.filter((e) => e !== decoy);
              }
              emitFx(zone, { kind: 'miss', x: tp.x, y: tp.y - 36, text: 'Thế thân!' });
              send(target.ws, { type: 'player:self', player: tp });
              broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(tp) });
              continue;
            }

            const bossAtkBonus = mob.levelBoss >= 2 ? 42 : mob.levelBoss === 1 ? 26 : 6;
            const elemResist = ((tp.resistFire ?? 0) + (tp.resistIce ?? 0) + (tp.resistWind ?? 0)) / 3;
            const totalResist = (tp.resistAll ?? 0) + elemResist * 0.4;
            let mobDmg = Math.max(
              4,
              Math.round(mob.level * 5.2 + bossAtkBonus - tp.def * 0.48 - totalResist * 0.35),
            );

            // Damage shields (Sogekihei mana_guard, Totaaigo ice_shield, Bousouhayate resist_aura)
            const guardRed = tpEffects
              .filter((e) => e.kind === 'buff' && e.expiresAt > now && (e.dmgReductionPct ?? 0) > 0)
              .reduce((acc, e) => Math.max(acc, e.dmgReductionPct ?? 0), 0);
            if (guardRed > 0) {
              const hasManaGuard = tpEffects.some((e) => e.kind === 'buff' && e.buffKey === 'mana_guard' && e.expiresAt > now);
              if (hasManaGuard && tp.mp > 0) {
                const mpCost = Math.min(tp.mp, Math.max(1, Math.round(mobDmg * 0.25)));
                tp.mp -= mpCost;
              }
              mobDmg = Math.max(1, Math.round(mobDmg * (1 - guardRed / 100)));
            }

            tp.hp = Math.max(0, tp.hp - mobDmg);
            emitFx(zone, { kind: 'damage', x: tp.x, y: tp.y - 36, text: `-${mobDmg}` });

            // Ice shield (#58) or Kunai 60x passive (#57 Kitsukemaguma) counter-freeze
            const hasIceShield = tpEffects.some((e) => e.kind === 'buff' && e.buffKey === 'ice_shield' && e.expiresAt > now);
            const passiveFreezeHit = (tp.counterFreezePct ?? 0) > 0 && Math.random() * 100 < (tp.counterFreezePct ?? 0);
            if ((hasIceShield && Math.random() < 0.45) || passiveFreezeHit) {
              mob.frozenUntil = now + (passiveFreezeHit ? (tp.counterFreezeMs || 2000) : 1800);
              emitFx(zone, { kind: 'miss', x: mob.x, y: mob.y - 42, text: 'Đóng băng!' });
              changedMobs.push(mob);
            }

            // Reflect melee damage (Phản đòn cận chiến)
            if ((tp.reflect ?? 0) > 0 && mob.alive) {
              const refDmg = Math.max(1, Math.round(tp.reflect!));
              mob.hp = Math.max(1, mob.hp - refDmg);
              emitFx(zone, { kind: 'damage', x: mob.x, y: mob.y - 30, text: `Phản -${refDmg}` });
              broadcastZone(zone, { type: 'mob:update', mob });
            }
            if (tp.hp <= 0) {
              tp.state = 'dead';
              send(target.ws, { type: 'toast', tone: 'error', text: 'Bạn đã kiệt sức! Bấm Hồi sinh để về làng.' });
              broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(tp) });
            }
            send(target.ws, { type: 'player:self', player: tp });
          }
        }
      } else {
        // Gentle patrol around homeX without crossing walls or walking off cliffs
        const moveStep = tpl.speed * 1.4;
        const nextX = mob.x + mob.dir * moveStep;
        const range = Math.max(40, tpl.rangeMove * 1.4);
        if (!canMobStepTo(zone.map, nextX, mob.y, mob.dir, Boolean(tpl.flying), mob.templateId === 16)) {
          mob.dir = mob.dir === 1 ? -1 : 1;
        } else {
          mob.x = Math.round(nextX * 10) / 10;
          if (mob.x > mob.homeX + range) {
            mob.x = mob.homeX + range;
            mob.dir = -1;
          } else if (mob.x < mob.homeX - range) {
            mob.x = mob.homeX - range;
            mob.dir = 1;
          }
          if (isPatrolSyncTick) {
            changedMobs.push(mob);
          }
        }
      }
    }

    if (changedMobs.length > 0) {
      broadcastZone(zone, { type: 'mobs:sync', mobs: changedMobs });
    }

    // 3. Expire old dropped items (60s)
    for (const [id, drop] of zone.drops.entries()) {
      if (now - drop.createdAt > 60000) {
        zone.drops.delete(id);
        broadcastZone(zone, { type: 'drop:remove', dropId: id });
      }
    }
  }
}, TICK_MS);

export function getLivePlayerCount(): number {
  return allClients.size;
}

export function getOnlinePlayersSnapshot(): Map<string, PrivatePlayerData> {
  const out = new Map<string, PrivatePlayerData>();
  for (const [id, conn] of allClients.entries()) {
    out.set(id, conn.player);
  }
  return out;
}

export function getActiveZonesSummary() {
  const list: Array<{
    mapId: number;
    mapName: string;
    zoneId: number;
    players: number;
    aliveMobs: number;
    totalMobs: number;
    drops: number;
  }> = [];
  for (const z of zones.values()) {
    let aliveMobs = 0;
    for (const m of z.mobs.values()) {
      if (m.alive) aliveMobs += 1;
    }
    list.push({
      mapId: z.mapId,
      mapName: z.map.name,
      zoneId: z.zoneId,
      players: z.players.size,
      aliveMobs,
      totalMobs: z.mobs.size,
      drops: z.drops.size,
    });
  }
  return list.sort((a, b) => b.players - a.players || a.mapId - b.mapId || a.zoneId - b.zoneId);
}

export function adminBroadcast(text: string): number {
  const clean = text.trim().slice(0, 240);
  if (!clean) return 0;
  const msg: ChatMessage = {
    id: `adm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    channel: 'system',
    senderId: 'admin',
    senderName: '[Quản trị]',
    text: clean,
    timestamp: Date.now(),
  };
  broadcastWorld({ type: 'chat', msg });
  broadcastWorld({ type: 'toast', tone: 'warn', text: `[Thông báo] ${clean}` });
  return allClients.size;
}

export function adminKickPlayer(playerId: string, reason = 'Bạn đã bị ngắt kết nối bởi quản trị viên.'): boolean {
  const conn = allClients.get(playerId);
  if (!conn) return false;
  try {
    send(conn.ws, { type: 'toast', tone: 'error', text: reason });
    send(conn.ws, { type: 'auth:error', message: reason });
    conn.ws.close(4001, 'Kicked by admin');
  } catch {
    // ignore close error
  }
  unregisterClient(playerId, conn.ws);
  return true;
}

export async function adminSyncLivePlayer(
  playerId: string,
  updater: (p: PrivatePlayerData) => void,
): Promise<PrivatePlayerData | null> {
  const conn = allClients.get(playerId);
  if (!conn) return null;
  updater(conn.player);
  recomputePlayerStats(conn.player);
  if (conn.player.hp > conn.player.maxHp) conn.player.hp = conn.player.maxHp;
  if (conn.player.mp > conn.player.maxMp) conn.player.mp = conn.player.maxMp;
  const zone = zones.get(zoneKey(conn.player.mapId, conn.player.zoneId));
  if (zone) {
    broadcastZone(zone, { type: 'player:publicUpdate', player: toPublicPlayer(conn.player) });
  }
  send(conn.ws, { type: 'player:self', player: conn.player });
  send(conn.ws, { type: 'toast', tone: 'success', text: 'Quản trị viên đã cập nhật nhân vật của bạn.' });
  await persistPlayerSnapshot(conn.player, true);
  return conn.player;
}

export function adminTeleportPlayer(playerId: string, mapId: number): boolean {
  const conn = allClients.get(playerId);
  const map = getMap(mapId);
  if (!conn || !map) return false;
  joinZone(conn, mapId, 0, map.spawnX, map.spawnY);
  send(conn.ws, { type: 'toast', tone: 'info', text: `Bạn đã được dịch chuyển đến ${map.name}.` });
  return true;
}

export function adminRespawnAllMobs(): number {
  let count = 0;
  for (const zone of zones.values()) {
    const revived: MobRuntimeState[] = [];
    for (const mob of zone.mobs.values()) {
      if (!mob.alive) {
        mob.alive = true;
        mob.hp = mob.maxHp;
        mob.x = mob.homeX;
        mob.y = mob.homeY;
        mob.targetPlayerId = null;
        zone.mobRespawnAt.delete(mob.id);
        revived.push(mob);
        count += 1;
      }
    }
    if (revived.length > 0 && zone.players.size > 0) {
      broadcastZone(zone, { type: 'mobs:sync', mobs: revived });
    }
  }
  return count;
}

