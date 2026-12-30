import { and, desc, eq, sql } from 'drizzle-orm';
import {
  DAILY_QUEST_DEFS,
  LOGIN_7_DAYS,
  MONTHLY_BOSS_QUEST_DEF,
  VOID_BOSS_BY_MAP_ID,
  VOID_BOSS_DEFS,
  WEEKLY_BOSS_QUEST_DEF,
  formatCountdown,
  getCycleWindow,
  getVNDateKey,
  getVNMonthKey,
  getVNWeekKey,
  type BossCycleType,
  type BossRaidStatus,
  type VoidBossDef,
} from '../shared/events.ts';
import type {
  BossRaidPublicState,
  BossRaidTopDamager,
  EventsStatePayload,
  PrivatePlayerData,
} from '../shared/types.ts';
import { db } from '../src/db/index.ts';
import {
  bossRaidCycles,
  bossRaidDamage,
  players,
  playerEvents,
  type PlayerDailyProgressJson,
} from '../src/db/schema.ts';

interface RuntimeBossCycle {
  dbId: number;
  bossMapId: number;
  cycleKey: string;
  cycleType: BossCycleType;
  maxHp: number;
  currentHp: number;
  status: 'active' | 'defeated' | 'expired';
  lastMilestonePct: number;
  topDamagerId: string | null;
  topDamagerName: string | null;
  topDamage: number;
  finisherId: string | null;
  finisherName: string | null;
  announcedUpcoming: boolean;
  announcedSpawn: boolean;
  rewardsGranted: boolean;
  damageMap: Map<string, { playerName: string; damage: number }>;
  dirty: boolean;
}

const activeCycles = new Map<string, RuntimeBossCycle>(); // `${bossMapId}:${cycleKey}`
const upcomingAnnouncedKeys = new Set<string>(); // `${bossMapId}:${cycleKey}:${minutes}`
const cachedPlayerEvents = new Map<
  string,
  {
    loginDay: number;
    lastLoginClaimDate: string | null;
    dailyDateKey: string;
    daily: PlayerDailyProgressJson;
    weeklyKey: string;
    weeklyBossDamage: number;
    weeklyBossKills: number;
    weeklyBossClaimed: boolean;
    monthlyKey: string;
    monthlyBossDamage: number;
    monthlyBossKills: number;
    monthlyBossClaimed: boolean;
  }
>();

function cacheKey(bossMapId: number, cycleKey: string): string {
  return `${bossMapId}:${cycleKey}`;
}

function emptyDaily(): PlayerDailyProgressJson {
  return { kills: 0, caveKills: 0, upgrades: 0, yenEarned: 0, claimed: [] };
}

export async function ensureBossCycleRow(def: VoidBossDef, cycleKey: string): Promise<RuntimeBossCycle> {
  const ck = cacheKey(def.bossMapId, cycleKey);
  const existing = activeCycles.get(ck);
  if (existing) return existing;

  const rows = await db
    .select()
    .from(bossRaidCycles)
    .where(and(eq(bossRaidCycles.bossMapId, def.bossMapId), eq(bossRaidCycles.cycleKey, cycleKey)))
    .limit(1);

  let row = rows[0];
  if (!row) {
    const inserted = await db
      .insert(bossRaidCycles)
      .values({
        bossMapId: def.bossMapId,
        cycleKey,
        cycleType: def.cycleType,
        bossTemplateId: def.bossTemplateId,
        bossName: def.name,
        maxHp: def.maxHp,
        currentHp: def.maxHp,
        status: 'active',
        lastMilestonePct: 100,
        topDamage: 0,
        announcedUpcoming: false,
        announcedSpawn: false,
        rewardsGranted: false,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted[0]) {
      row = inserted[0];
    } else {
      const refetch = await db
        .select()
        .from(bossRaidCycles)
        .where(and(eq(bossRaidCycles.bossMapId, def.bossMapId), eq(bossRaidCycles.cycleKey, cycleKey)))
        .limit(1);
      row = refetch[0];
    }
  }

  const dmgRows = await db
    .select()
    .from(bossRaidDamage)
    .where(eq(bossRaidDamage.cycleId, row.id))
    .orderBy(desc(bossRaidDamage.damage));

  const damageMap = new Map<string, { playerName: string; damage: number }>();
  for (const d of dmgRows) {
    damageMap.set(d.playerId, { playerName: d.playerName, damage: Number(d.damage) });
  }

  const runtime: RuntimeBossCycle = {
    dbId: row.id,
    bossMapId: row.bossMapId,
    cycleKey: row.cycleKey,
    cycleType: row.cycleType as BossCycleType,
    maxHp: Number(row.maxHp),
    currentHp: Math.max(0, Number(row.currentHp)),
    status: (row.status as RuntimeBossCycle['status']) || 'active',
    lastMilestonePct: row.lastMilestonePct ?? 100,
    topDamagerId: row.topDamagerId ?? null,
    topDamagerName: row.topDamagerName ?? null,
    topDamage: Number(row.topDamage ?? 0),
    finisherId: row.finisherId ?? null,
    finisherName: row.finisherName ?? null,
    announcedUpcoming: Boolean(row.announcedUpcoming),
    announcedSpawn: Boolean(row.announcedSpawn),
    rewardsGranted: Boolean(row.rewardsGranted),
    damageMap,
    dirty: false,
  };
  activeCycles.set(ck, runtime);
  return runtime;
}

export async function initVoidBossCycles(): Promise<void> {
  const now = Date.now();
  for (const def of VOID_BOSS_DEFS) {
    const win = getCycleWindow(def.cycleType, now);
    await ensureBossCycleRow(def, win.cycleKey);
  }
}

export function getVoidBossRuntimeIfLoaded(bossMapId: number, nowMs: number = Date.now()): RuntimeBossCycle | null {
  const def = VOID_BOSS_BY_MAP_ID.get(bossMapId);
  if (!def) return null;
  const win = getCycleWindow(def.cycleType, nowMs);
  return activeCycles.get(cacheKey(bossMapId, win.cycleKey)) ?? null;
}

export function getBossStatusSnapshot(bossMapId: number, nowMs: number = Date.now()): {
  def: VoidBossDef | undefined;
  status: BossRaidStatus;
  isLocked: boolean;
  windowStartMs: number;
  windowEndMs: number;
  nextOpenMs: number;
  cycleKey: string;
  runtime: RuntimeBossCycle | null;
} {
  const def = VOID_BOSS_BY_MAP_ID.get(bossMapId);
  if (!def) {
    return {
      def: undefined,
      status: 'sealed',
      isLocked: true,
      windowStartMs: 0,
      windowEndMs: 0,
      nextOpenMs: 0,
      cycleKey: '',
      runtime: null,
    };
  }
  const win = getCycleWindow(def.cycleType, nowMs);
  const runtime = activeCycles.get(cacheKey(bossMapId, win.cycleKey)) ?? null;
  let status: BossRaidStatus = 'sealed';
  if (win.isOpen) {
    if (runtime?.status === 'defeated') status = 'defeated';
    else if (runtime?.status === 'expired') status = 'expired';
    else status = 'active';
  } else {
    const msToOpen = win.windowStartMs - nowMs;
    if (msToOpen > 0 && msToOpen <= 15 * 60 * 1000) status = 'upcoming';
    else status = 'sealed';
  }
  return {
    def,
    status,
    isLocked: status !== 'active',
    windowStartMs: win.windowStartMs,
    windowEndMs: win.windowEndMs,
    nextOpenMs: win.isOpen ? win.nextOpenMs : win.windowStartMs,
    cycleKey: win.cycleKey,
    runtime,
  };
}

export function buildBossPublicStates(myPlayerId: string, nowMs: number = Date.now()): BossRaidPublicState[] {
  return VOID_BOSS_DEFS.map((def) => {
    const snap = getBossStatusSnapshot(def.bossMapId, nowMs);
    const rt = snap.runtime;
    const maxHp = rt?.maxHp ?? def.maxHp;
    const currentHp =
      snap.status === 'defeated'
        ? 0
        : snap.status === 'active'
          ? (rt?.currentHp ?? def.maxHp)
          : def.maxHp;
    const hpPct = maxHp > 0 ? Math.max(0, Math.min(100, Math.round((currentHp / maxHp) * 1000) / 10)) : 0;
    const topList: BossRaidTopDamager[] = rt
      ? [...rt.damageMap.entries()]
          .map(([playerId, v]) => ({ playerId, playerName: v.playerName, damage: v.damage }))
          .sort((a, b) => b.damage - a.damage)
          .slice(0, 5)
      : [];
    const myDamage = rt?.damageMap.get(myPlayerId)?.damage ?? 0;

    return {
      bossMapId: def.bossMapId,
      bossTemplateId: def.bossTemplateId,
      name: def.name,
      level: def.level,
      bossTier: def.bossTier,
      cycleType: def.cycleType,
      cycleKey: snap.cycleKey,
      hostMapId: def.hostMapId,
      hostMapName: def.hostMapName,
      element: def.element,
      natureLabel: def.natureLabel,
      auraColor: def.auraColor,
      status: snap.status,
      maxHp,
      currentHp,
      hpPct,
      isLocked: snap.isLocked,
      windowStartMs: snap.windowStartMs,
      windowEndMs: snap.windowEndMs,
      nextOpenMs: snap.nextOpenMs,
      topDamagerId: rt?.topDamagerId ?? null,
      topDamagerName: rt?.topDamagerName ?? null,
      topDamage: rt?.topDamage ?? 0,
      finisherId: rt?.finisherId ?? null,
      finisherName: rt?.finisherName ?? null,
      myDamage,
      topList,
    };
  });
}

export async function recordVoidBossDamage(
  bossMapId: number,
  playerId: string,
  playerName: string,
  dmg: number,
  newHp: number,
): Promise<{
  cycle: RuntimeBossCycle;
  crossedMilestone: number | null;
} | null> {
  if (dmg <= 0) return null;
  const def = VOID_BOSS_BY_MAP_ID.get(bossMapId);
  if (!def) return null;
  const win = getCycleWindow(def.cycleType, Date.now());
  if (!win.isOpen) return null;
  const cycle = await ensureBossCycleRow(def, win.cycleKey);
  if (cycle.status !== 'active') return null;

  cycle.currentHp = Math.max(0, newHp);
  const prev = cycle.damageMap.get(playerId);
  const nextDmg = (prev?.damage ?? 0) + Math.round(dmg);
  cycle.damageMap.set(playerId, { playerName, damage: nextDmg });
  if (nextDmg > cycle.topDamage) {
    cycle.topDamage = nextDmg;
    cycle.topDamagerId = playerId;
    cycle.topDamagerName = playerName;
  }

  let crossedMilestone: number | null = null;
  const pct = cycle.maxHp > 0 ? (cycle.currentHp / cycle.maxHp) * 100 : 0;
  for (const m of [75, 50, 25, 10, 5]) {
    if (pct <= m && cycle.lastMilestonePct > m && cycle.currentHp > 0) {
      cycle.lastMilestonePct = m;
      crossedMilestone = m;
      break;
    }
  }
  cycle.dirty = true;

  // Also track player's weekly/monthly boss quest damage
  const pe = await loadPlayerEvents(playerId);
  if (def.cycleType === 'weekly') {
    pe.weeklyBossDamage += Math.round(dmg);
  } else {
    pe.monthlyBossDamage += Math.round(dmg);
  }
  await persistPlayerEvents(playerId, pe);

  return { cycle, crossedMilestone };
}

export async function finalizeVoidBossDefeat(
  bossMapId: number,
  finisherId: string,
  finisherName: string,
): Promise<RuntimeBossCycle | null> {
  const def = VOID_BOSS_BY_MAP_ID.get(bossMapId);
  if (!def) return null;
  const win = getCycleWindow(def.cycleType, Date.now());
  const cycle = await ensureBossCycleRow(def, win.cycleKey);
  if (cycle.status === 'defeated') return cycle;

  cycle.status = 'defeated';
  cycle.currentHp = 0;
  cycle.finisherId = finisherId;
  cycle.finisherName = finisherName;
  cycle.lastMilestonePct = 0;
  cycle.rewardsGranted = true;
  cycle.dirty = false;

  await flushCycleToDb(cycle);

  // Increment finisher's weekly/monthly kill counter (and top damager too!)
  const killerEvents = await loadPlayerEvents(finisherId);
  if (def.cycleType === 'weekly') killerEvents.weeklyBossKills += 1;
  else killerEvents.monthlyBossKills += 1;
  await persistPlayerEvents(finisherId, killerEvents);

  if (cycle.topDamagerId && cycle.topDamagerId !== finisherId) {
    const topEvents = await loadPlayerEvents(cycle.topDamagerId);
    if (def.cycleType === 'weekly') topEvents.weeklyBossKills += 1;
    else topEvents.monthlyBossKills += 1;
    await persistPlayerEvents(cycle.topDamagerId, topEvents);
  }

  return cycle;
}

export async function flushCycleToDb(cycle: RuntimeBossCycle): Promise<void> {
  try {
    await db
      .update(bossRaidCycles)
      .set({
        currentHp: cycle.currentHp,
        status: cycle.status,
        lastMilestonePct: cycle.lastMilestonePct,
        topDamagerId: cycle.topDamagerId,
        topDamagerName: cycle.topDamagerName,
        topDamage: cycle.topDamage,
        finisherId: cycle.finisherId,
        finisherName: cycle.finisherName,
        announcedUpcoming: cycle.announcedUpcoming,
        announcedSpawn: cycle.announcedSpawn,
        rewardsGranted: cycle.rewardsGranted,
        updatedAt: new Date(),
      })
      .where(eq(bossRaidCycles.id, cycle.dbId));

    for (const [playerId, v] of cycle.damageMap.entries()) {
      await db
        .insert(bossRaidDamage)
        .values({
          cycleId: cycle.dbId,
          playerId,
          playerName: v.playerName,
          damage: v.damage,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [bossRaidDamage.cycleId, bossRaidDamage.playerId],
          set: {
            playerName: v.playerName,
            damage: v.damage,
            updatedAt: new Date(),
          },
        });
    }
    cycle.dirty = false;
  } catch (err) {
    console.error('[events] Failed to flush boss cycle:', err);
  }
}

export async function flushAllDirtyBossCycles(): Promise<void> {
  for (const cycle of activeCycles.values()) {
    if (cycle.dirty) {
      await flushCycleToDb(cycle);
    }
  }
}

export async function grantOfflineCurrencyReward(
  playerId: string,
  yen: number,
  luong: number,
  exp: number,
): Promise<void> {
  try {
    await db
      .update(players)
      .set({
        yen: sql`${players.yen} + ${Math.max(0, Math.round(yen))}`,
        luong: sql`${players.luong} + ${Math.max(0, Math.round(luong))}`,
        exp: sql`${players.exp} + ${Math.max(0, Math.round(exp))}`,
        updatedAt: new Date(),
      })
      .where(eq(players.id, playerId));
  } catch (err) {
    console.error('[events] Offline boss reward failed:', err);
  }
}

export interface BossScheduleTickEvent {
  type: 'upcoming' | 'spawn' | 'expired';
  bossMapId: number;
  def: VoidBossDef;
  title: string;
  subtitle: string;
  chatText: string;
}

export async function tickBossSchedule(nowMs: number = Date.now()): Promise<BossScheduleTickEvent[]> {
  const events: BossScheduleTickEvent[] = [];

  for (const def of VOID_BOSS_DEFS) {
    const win = getCycleWindow(def.cycleType, nowMs);
    const cycle = await ensureBossCycleRow(def, win.cycleKey);

    if (!win.isOpen) {
      const msToOpen = win.windowStartMs - nowMs;
      if (msToOpen > 0 && msToOpen <= 10 * 60 * 1000) {
        const bucket = msToOpen <= 60 * 1000 ? 1 : msToOpen <= 5 * 60 * 1000 ? 5 : 10;
        const uk = `${def.bossMapId}:${win.cycleKey}:${bucket}`;
        if (!upcomingAnnouncedKeys.has(uk)) {
          upcomingAnnouncedKeys.add(uk);
          const timeLabel = formatCountdown(msToOpen);
          events.push({
            type: 'upcoming',
            bossMapId: def.bossMapId,
            def,
            title: `Phong Ấn Quỷ Rung Chuyển!`,
            subtitle: `${def.name} (Lv.${def.level}) sắp xuất hiện sau ${timeLabel}`,
            chatText: `⚠️ [Phong Ấn Quỷ] ${def.cycleType === 'monthly' ? 'Trăng Khuyết đầu tháng sắp đến' : 'Cuối tuần sắp mở'}! ${def.name} (Lv.${def.level}) sẽ xuất hiện tại ${def.hostMapName} sau ${timeLabel}!`,
          });
        }
      }
      continue;
    }

    // Window IS open right now
    if (cycle.status === 'active' && !cycle.announcedSpawn) {
      cycle.announcedSpawn = true;
      cycle.dirty = true;
      await flushCycleToDb(cycle);
      events.push({
        type: 'spawn',
        bossMapId: def.bossMapId,
        def,
        title: def.cycleType === 'monthly' ? `🌑 Trăng Khuyết · Boss Hư Không Giáng Lâm!` : `🔥 Cuối Tuần · Khe Nứt Hư Không Mở!`,
        subtitle: `${def.name} (Lv.${def.level}) đã xuất hiện tại ${def.hostMapName}`,
        chatText: `🔥 [Boss Hư Không] Phong ấn suy yếu! ${def.name} (Lv.${def.level} · ${(def.maxHp / 1_000_000).toFixed(1)}M HP) đã giáng lâm từ khe nứt tại ${def.hostMapName}! Toàn máy chủ hợp sức tiêu diệt!`,
      });
    }
  }

  // Also check any previously loaded cycles whose window has ended
  for (const cycle of activeCycles.values()) {
    const def = VOID_BOSS_BY_MAP_ID.get(cycle.bossMapId);
    if (!def) continue;
    const win = getCycleWindow(def.cycleType, nowMs);
    if (cycle.cycleKey !== win.cycleKey && cycle.status === 'active') {
      cycle.status = 'expired';
      await flushCycleToDb(cycle);
      events.push({
        type: 'expired',
        bossMapId: def.bossMapId,
        def,
        title: `Phong Ấn Đã Khép Lại`,
        subtitle: `${def.name} đã rút lui về Hư Không`,
        chatText: `🔒 [Phong Ấn Quỷ] Thời gian sự kiện đã hết! ${def.name} đã rút về Hư Không — khu Boss đã được phong ấn lại.`,
      });
    }
  }

  return events;
}

// ==================== PLAYER DAILY, LOGIN & BOSS QUESTS ====================
export async function loadPlayerEvents(playerId: string) {
  const today = getVNDateKey();
  const week = getVNWeekKey();
  const month = getVNMonthKey();

  let st = cachedPlayerEvents.get(playerId);
  if (!st) {
    const rows = await db
      .select()
      .from(playerEvents)
      .where(eq(playerEvents.playerId, playerId))
      .limit(1);
    let row = rows[0];
    if (!row) {
      await db
        .insert(playerEvents)
        .values({
          playerId,
          loginDay: 0,
          lastLoginClaimDate: null,
          dailyDateKey: today,
          dailyJson: emptyDaily(),
          weeklyKey: week,
          weeklyBossDamage: 0,
          weeklyBossKills: 0,
          weeklyBossClaimed: false,
          monthlyKey: month,
          monthlyBossDamage: 0,
          monthlyBossKills: 0,
          monthlyBossClaimed: false,
        })
        .onConflictDoNothing();
      const refetch = await db
        .select()
        .from(playerEvents)
        .where(eq(playerEvents.playerId, playerId))
        .limit(1);
      row = refetch[0];
    }
    st = {
      loginDay: row?.loginDay ?? 0,
      lastLoginClaimDate: row?.lastLoginClaimDate ?? null,
      dailyDateKey: row?.dailyDateKey || today,
      daily: row?.dailyJson ?? emptyDaily(),
      weeklyKey: row?.weeklyKey || week,
      weeklyBossDamage: Number(row?.weeklyBossDamage ?? 0),
      weeklyBossKills: Number(row?.weeklyBossKills ?? 0),
      weeklyBossClaimed: Boolean(row?.weeklyBossClaimed),
      monthlyKey: row?.monthlyKey || month,
      monthlyBossDamage: Number(row?.monthlyBossDamage ?? 0),
      monthlyBossKills: Number(row?.monthlyBossKills ?? 0),
      monthlyBossClaimed: Boolean(row?.monthlyBossClaimed),
    };
    cachedPlayerEvents.set(playerId, st);
  }

  let resetDirty = false;
  if (st.dailyDateKey !== today) {
    st.dailyDateKey = today;
    st.daily = emptyDaily();
    resetDirty = true;
  }
  if (st.weeklyKey !== week) {
    st.weeklyKey = week;
    st.weeklyBossDamage = 0;
    st.weeklyBossKills = 0;
    st.weeklyBossClaimed = false;
    resetDirty = true;
  }
  if (st.monthlyKey !== month) {
    st.monthlyKey = month;
    st.monthlyBossDamage = 0;
    st.monthlyBossKills = 0;
    st.monthlyBossClaimed = false;
    resetDirty = true;
  }
  if (resetDirty) {
    await persistPlayerEvents(playerId, st);
  }
  return st;
}

export async function persistPlayerEvents(
  playerId: string,
  st: Awaited<ReturnType<typeof loadPlayerEvents>>,
): Promise<void> {
  try {
    await db
      .insert(playerEvents)
      .values({
        playerId,
        loginDay: st.loginDay,
        lastLoginClaimDate: st.lastLoginClaimDate,
        dailyDateKey: st.dailyDateKey,
        dailyJson: st.daily,
        weeklyKey: st.weeklyKey,
        weeklyBossDamage: st.weeklyBossDamage,
        weeklyBossKills: st.weeklyBossKills,
        weeklyBossClaimed: st.weeklyBossClaimed,
        monthlyKey: st.monthlyKey,
        monthlyBossDamage: st.monthlyBossDamage,
        monthlyBossKills: st.monthlyBossKills,
        monthlyBossClaimed: st.monthlyBossClaimed,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: playerEvents.playerId,
        set: {
          loginDay: st.loginDay,
          lastLoginClaimDate: st.lastLoginClaimDate,
          dailyDateKey: st.dailyDateKey,
          dailyJson: st.daily,
          weeklyKey: st.weeklyKey,
          weeklyBossDamage: st.weeklyBossDamage,
          weeklyBossKills: st.weeklyBossKills,
          weeklyBossClaimed: st.weeklyBossClaimed,
          monthlyKey: st.monthlyKey,
          monthlyBossDamage: st.monthlyBossDamage,
          monthlyBossKills: st.monthlyBossKills,
          monthlyBossClaimed: st.monthlyBossClaimed,
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    console.error('[events] Persist playerEvents failed:', err);
  }
}

export function clearCachedPlayerEvents(playerId: string): void {
  cachedPlayerEvents.delete(playerId);
}

export async function trackDailyProgress(
  playerId: string,
  patch: Partial<{ kills: number; caveKills: number; upgrades: number; yenEarned: number }>,
): Promise<void> {
  const st = await loadPlayerEvents(playerId);
  if (patch.kills) st.daily.kills += patch.kills;
  if (patch.caveKills) st.daily.caveKills += patch.caveKills;
  if (patch.upgrades) st.daily.upgrades += patch.upgrades;
  if (patch.yenEarned) st.daily.yenEarned += patch.yenEarned;
  await persistPlayerEvents(playerId, st);
}

export async function buildEventsStatePayload(playerId: string, nowMs: number = Date.now()): Promise<EventsStatePayload> {
  const st = await loadPlayerEvents(playerId);
  const today = getVNDateKey(nowMs);
  const canClaimToday = st.lastLoginClaimDate !== today;
  const nextDayToClaim = st.loginDay >= 7 ? (canClaimToday ? 1 : 7) : st.loginDay + 1;

  const daily = DAILY_QUEST_DEFS.map((q) => {
    const progress =
      q.id === 'daily_kills'
        ? st.daily.kills
        : q.id === 'daily_cave'
          ? st.daily.caveKills
          : q.id === 'daily_upgrade'
            ? st.daily.upgrades
            : st.daily.yenEarned;
    return {
      id: q.id,
      progress: Math.min(q.target, progress),
      target: q.target,
      claimed: st.daily.claimed.includes(q.id),
    };
  });

  const bosses = buildBossPublicStates(playerId, nowMs);
  const activeBossCount = bosses.filter((b) => b.status === 'active').length;

  let claimableCount = canClaimToday ? 1 : 0;
  for (const dq of daily) {
    if (!dq.claimed && dq.progress >= dq.target) claimableCount++;
  }
  if (!st.weeklyBossClaimed && (st.weeklyBossDamage >= WEEKLY_BOSS_QUEST_DEF.targetDamage || st.weeklyBossKills > 0)) {
    claimableCount++;
  }
  if (!st.monthlyBossClaimed && (st.monthlyBossDamage >= MONTHLY_BOSS_QUEST_DEF.targetDamage || st.monthlyBossKills > 0)) {
    claimableCount++;
  }

  return {
    serverTimeMs: nowMs,
    vnDateKey: today,
    vnWeekKey: getVNWeekKey(nowMs),
    vnMonthKey: getVNMonthKey(nowMs),
    login: {
      loginDay: st.loginDay,
      canClaimToday,
      nextDayToClaim,
      lastClaimDate: st.lastLoginClaimDate,
    },
    daily,
    weeklyBossQuest: {
      damage: st.weeklyBossDamage,
      kills: st.weeklyBossKills,
      targetDamage: WEEKLY_BOSS_QUEST_DEF.targetDamage,
      claimed: st.weeklyBossClaimed,
    },
    monthlyBossQuest: {
      damage: st.monthlyBossDamage,
      kills: st.monthlyBossKills,
      targetDamage: MONTHLY_BOSS_QUEST_DEF.targetDamage,
      claimed: st.monthlyBossClaimed,
    },
    bosses,
    claimableCount,
    activeBossCount,
  };
}

export async function claimLoginRewardData(p: PrivatePlayerData): Promise<
  | { ok: false; reason: string }
  | { ok: true; day: number; reward: (typeof LOGIN_7_DAYS)[number] }
> {
  const st = await loadPlayerEvents(p.id);
  const today = getVNDateKey();
  if (st.lastLoginClaimDate === today) {
    return { ok: false, reason: 'Hôm nay bạn đã điểm danh nhận quà rồi!' };
  }
  const nextDay = st.loginDay >= 7 ? 1 : st.loginDay + 1;
  const reward = LOGIN_7_DAYS[nextDay - 1] ?? LOGIN_7_DAYS[0];
  st.loginDay = nextDay;
  st.lastLoginClaimDate = today;
  await persistPlayerEvents(p.id, st);
  return { ok: true, day: nextDay, reward };
}

export async function claimDailyQuestData(
  p: PrivatePlayerData,
  questId: string,
): Promise<
  | { ok: false; reason: string }
  | { ok: true; quest: (typeof DAILY_QUEST_DEFS)[number] }
> {
  const quest = DAILY_QUEST_DEFS.find((q) => q.id === questId);
  if (!quest) return { ok: false, reason: 'Nhiệm vụ hàng ngày không hợp lệ.' };
  const st = await loadPlayerEvents(p.id);
  if (st.daily.claimed.includes(quest.id)) {
    return { ok: false, reason: 'Bạn đã nhận thưởng nhiệm vụ này hôm nay rồi.' };
  }
  const prog =
    quest.id === 'daily_kills'
      ? st.daily.kills
      : quest.id === 'daily_cave'
        ? st.daily.caveKills
        : quest.id === 'daily_upgrade'
          ? st.daily.upgrades
          : st.daily.yenEarned;
  if (prog < quest.target) {
    return { ok: false, reason: `Chưa hoàn thành mục tiêu (${prog}/${quest.target}).` };
  }
  st.daily.claimed.push(quest.id);
  await persistPlayerEvents(p.id, st);
  return { ok: true, quest };
}

export async function claimBossQuestData(
  p: PrivatePlayerData,
  cycleType: BossCycleType,
): Promise<
  | { ok: false; reason: string }
  | { ok: true; def: typeof WEEKLY_BOSS_QUEST_DEF }
> {
  const st = await loadPlayerEvents(p.id);
  if (cycleType === 'weekly') {
    if (st.weeklyBossClaimed) return { ok: false, reason: 'Đã nhận thưởng nhiệm vụ Boss Tuần này rồi.' };
    if (st.weeklyBossDamage < WEEKLY_BOSS_QUEST_DEF.targetDamage && st.weeklyBossKills <= 0) {
      return { ok: false, reason: `Cần gây ít nhất ${WEEKLY_BOSS_QUEST_DEF.targetDamage.toLocaleString('vi-VN')} sát thương lên Boss Tuần.` };
    }
    st.weeklyBossClaimed = true;
    await persistPlayerEvents(p.id, st);
    return { ok: true, def: WEEKLY_BOSS_QUEST_DEF };
  }
  if (st.monthlyBossClaimed) return { ok: false, reason: 'Đã nhận thưởng nhiệm vụ Boss Tháng này rồi.' };
  if (st.monthlyBossDamage < MONTHLY_BOSS_QUEST_DEF.targetDamage && st.monthlyBossKills <= 0) {
    return { ok: false, reason: `Cần gây ít nhất ${MONTHLY_BOSS_QUEST_DEF.targetDamage.toLocaleString('vi-VN')} sát thương lên Boss Tháng.` };
  }
  st.monthlyBossClaimed = true;
  await persistPlayerEvents(p.id, st);
  return { ok: true, def: MONTHLY_BOSS_QUEST_DEF };
}
