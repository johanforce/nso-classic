export const TILE_FLAGS = {
  T_EMPTY: 0,
  T_TOP: 2,
  T_LEFT: 4,
  T_RIGHT: 8,
  T_TREE: 16,
  T_WATERFALL: 32,
  T_WATERFLOW: 64,
  T_TOPFALL: 128,
  T_OUTSIDE: 256,
  T_DOWN1PIXEL: 512,
  T_BRIDGE: 1024,
  T_UNDERWATER: 2048,
  T_SOLIDGROUND: 4096,
  T_BOTTOM: 8192,
} as const;

export interface Waypoint {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  goX: number;
  goY: number;
  targetMapId: number;
}

export interface MapNpcSpawn {
  id: number;
  x: number;
  y: number;
  type: number;
}

export interface MapMobSpawn {
  spawnId: number;
  templateId: number;
  level: number;
  x: number;
  y: number;
  levelBoss: number;
  refreshTime: number;
}

export interface MapTemplate {
  id: number;
  name: string;
  description: string;
  tmw: number;
  tmh: number;
  tileSize: number;
  tileID: number;
  bgID: number;
  typeMap: number;
  spawnX: number;
  spawnY: number;
  tiles: number[];
  types: number[];
  waypoints: Waypoint[];
  npcs: MapNpcSpawn[];
  mobs: MapMobSpawn[];
  isBossArena?: boolean;
  bossTemplateId?: number;
  bossLevel?: number;
  bossTier?: 1 | 2;
  locked?: boolean;
  requiredQuestId?: number | null;
  eventTheme?: 'thunder' | 'fire' | 'mountain' | 'water' | 'warlord';
  zoneTheme?: 'cave' | 'snow' | 'ice_cave';
}

export interface NpcTemplate {
  id: number;
  name: string;
  headId: number;
  bodyId: number;
  legId: number;
  spriteKey: string;
}

export interface MobTemplate {
  id: number;
  type: number;
  name: string;
  hp: number;
  isBoss: boolean;
  rangeMove: number;
  speed: number;
  isAttack: boolean;
  flying: boolean;
  frames: string[];
}

export interface NClass {
  id: number;
  name: string;
  skillTemplateIds: number[];
}

export interface SkillLevel {
  skillId: number;
  point: number;
  level: number;
  manaUse: number;
  coolDown: number;
  dx: number;
  dy: number;
  maxFight: number;
  options: Array<{ id?: number; param?: number } | number[]>;
}

export interface SkillTemplate {
  id: number;
  classId: number;
  name: string;
  maxPoint: number;
  type: number; // 0=passive, 1=attack, 2=buff, 3=aoe/cc
  iconId: number;
  description: string;
  levels: SkillLevel[];
}

export function extractSkillOption(
  opt: { id?: number; param?: number } | number[] | undefined,
): { id: number; param: number } | null {
  if (!opt) return null;
  if (Array.isArray(opt)) {
    const param = Number(opt[0]);
    const id = Number(opt[1]);
    if (!Number.isFinite(id) || !Number.isFinite(param)) return null;
    return { id, param };
  }
  const id = Number(opt.id);
  const param = Number(opt.param);
  if (!Number.isFinite(id) || !Number.isFinite(param)) return null;
  return { id, param };
}

export function getSkillLevelData(
  skillTpl: SkillTemplate | undefined,
  point: number,
): SkillLevel | undefined {
  if (!skillTpl || !skillTpl.levels || skillTpl.levels.length === 0) return undefined;
  // gameData levels array usually starts at point=0 (unlearned placeholder); match exact point first
  const exact = skillTpl.levels.find((l) => l.point === point);
  if (exact) return exact;
  const clamped = Math.max(0, Math.min(point, skillTpl.levels.length - 1));
  return skillTpl.levels[clamped];
}

export function getSkillCooldownMs(
  skillTpl: SkillTemplate | undefined,
  point: number,
): number {
  const lvl = getSkillLevelData(skillTpl, point);
  const raw = lvl?.coolDown ?? 450;
  // Guard against placeholder 0ms or extreme 800s entries
  const fallback = raw > 0 ? raw : 450;
  return Math.max(320, Math.min(120000, fallback));
}

export function getSkillManaCost(
  skillTemplateId: number,
  skillTpl: SkillTemplate | undefined,
  point: number,
): number {
  if (skillTemplateId === 0) return 0;
  const lvl = getSkillLevelData(skillTpl, point);
  return Math.max(4, lvl?.manaUse ?? 10);
}

export interface ItemTemplate {
  id: number;
  type: number; // 0=hat,1=weapon,2=armor,3=neck,4=glove,5=ring,6=pant,7=jade,8=shoe,9=amulet,16=hp,17=mp,18=food,19=yen,26=stone
  gender: number; // 0=female,1=male,2=both
  name: string;
  description: string;
  level: number;
  iconId: number;
  part: number;
  isUpToUp: boolean;
}

export interface ItemOption {
  id: number;
  param: number;
}

export interface ItemInstance {
  uid: string;
  templateId: number;
  quantity: number;
  upgrade: number;
  isLock: boolean;
  sys: number;
  rarity?: number;
  options: ItemOption[];
}

export interface StoreEntry {
  templateId: number;
  sys: number;
  coin: number;
  gold: number;
  yen: number;
  options: ItemOption[];
}

export interface TaskTemplate {
  id: number;
  name: string;
  detail: string;
  subNames: string[];
  counts: number[];
}

export interface GameCatalog {
  mapsMeta: Array<{
    id: number;
    name: string;
    description: string;
    tileID: number;
    bgID: number;
    tmw: number;
    tmh: number;
    waypoints: Array<{ targetMapId: number }>;
    mobCount: number;
    npcCount: number;
    minMobLevel: number;
    maxMobLevel: number;
    isBossArena?: boolean;
    bossTemplateId?: number;
    bossLevel?: number;
    bossTier?: 1 | 2;
    locked?: boolean;
    requiredQuestId?: number | null;
    eventTheme?: 'thunder' | 'fire' | 'mountain' | 'water' | 'warlord';
    zoneTheme?: 'cave' | 'snow' | 'ice_cave';
  }>;
  npcs: Record<string, NpcTemplate>;
  mobs: Record<string, MobTemplate>;
  classes: Record<string, NClass>;
  skills: Record<string, SkillTemplate>;
  items: Record<string, ItemTemplate>;
  itemOptions: Record<string, { id: number; name: string; type: number }>;
  stores: Record<string, StoreEntry[]>;
  expTable: number[];
  tasks: TaskTemplate[];
  upgrades: {
    coinUpWeapon: number[];
    coinUpClothe: number[];
    coinUpAdorn: number[];
    upWeapon: number[];
    upClothe: number[];
    upAdorn: number[];
    crystal: number[];
  };
}

export interface PlayerSkillState {
  templateId: number;
  point: number;
}

export interface PlayerTaskState {
  taskId: number;
  step: number;
  count: number;
  completedIds: number[];
}

export type PlayerActionState = 'stand' | 'run' | 'jump' | 'fall' | 'attack' | 'dead';

export interface PublicPlayerState {
  id: string;
  name: string;
  gender: number; // 0=nu, 1=nam
  hair: number; // 0..3
  classId: number; // 0..6
  level: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: number; // 1 right, -1 left
  state: PlayerActionState;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  weaponTemplateId: number | null;
  weaponUpgrade: number;
  hatTemplateId: number | null;
  armorTemplateId: number | null;
  maskTemplateId?: number | null;
  petTemplateId?: number | null;
  mountTemplateId?: number | null;
  buffActiveUntil: number;
  bossAura?: 'gold' | 'red' | null;
  pkMode?: boolean;
  pkPoints?: number;
  stealthUntil?: number;
  shieldUntil?: number;
  cloneUntil?: number;
  lastSkillId: number;
  lastAttackAt: number;
}

export type SkillBuffKey =
  | 'stealth'
  | 'burn_aura'
  | 'decoy'
  | 'mana_guard'
  | 'berserk'
  | 'heal_aura'
  | 'team_aura'
  | 'resist_aura'
  | 'ice_shield'
  | 'clone';

export interface ActiveEffect {
  id: string;
  kind: 'hp_regen' | 'mp_regen' | 'food' | 'buff' | 'exp_buff' | 'boss_aura';
  name: string;
  iconId: number;
  templateId?: number;
  hpPerTick: number;
  mpPerTick: number;
  atkMult?: number;
  expMult?: number;
  buffKey?: SkillBuffKey;
  atkPctBonus?: number;
  defPctBonus?: number;
  dmgReductionPct?: number;
  evasionBonus?: number;
  resistBonus?: number;
  absorbCharges?: number;
  burnAuraDmg?: number;
  critNextAttack?: boolean;
  startedAt: number;
  expiresAt: number;
  durationMs: number;
}

export interface PrivatePlayerData extends PublicPlayerState {
  server: string;
  mapId: number;
  zoneId: number;
  exp: number;
  expToNext: number;
  yen: number;
  xu: number;
  luong: number;
  potentialPoints: number;
  skillPoints: number;
  // Base stats
  str: number; // Sức mạnh
  dex: number; // Thân pháp
  vit: number; // Thể lực
  int: number; // Chakra
  // Derived combat stats
  atk: number;
  def: number;
  crit: number;
  speed: number;
  evasion?: number;
  accuracy?: number;
  reflect?: number;
  critDmgBonus?: number;
  resistFire?: number;
  resistIce?: number;
  resistWind?: number;
  resistAll?: number;
  hpRegen5s?: number;
  mpRegen5s?: number;
  expBonusPct?: number;
  supportBonusPct?: number;
  counterFreezePct?: number;
  counterFreezeMs?: number;
  firstStrikePct?: number;
  stunBonusMs?: number;
  // Equipment slots indexed by type (0..9)
  equipment: Record<string, ItemInstance | null>;
  bag: ItemInstance[];
  skills: PlayerSkillState[];
  hotbar: Array<number | null>; // 5 skillTemplateIds
  task: PlayerTaskState;
  savedMapId: number;
  pkKills: number;
  pkPoints?: number;
  pkMobProgress?: number;
  mobsKilled: number;
  activeEffects?: ActiveEffect[];
}

export interface FriendEntry {
  id: string;
  name: string;
  classId: number;
  level: number;
  gender: number;
  hair: number;
  online: boolean;
  mapId?: number;
}

export interface FriendRequestEntry {
  id: string; // requesterId or addresseeId
  name: string;
  classId: number;
  level: number;
  gender: number;
  hair: number;
  direction: 'incoming' | 'outgoing';
}

export interface SocialStatePayload {
  friends: FriendEntry[];
  incoming: FriendRequestEntry[];
  outgoing: FriendRequestEntry[];
}

export interface PrivateChatMessage {
  id: string;
  senderId: string;
  receiverId: string;
  senderName: string;
  text: string;
  timestamp: number;
}

export interface TradePartyState {
  playerId: string;
  name: string;
  yen: number;
  items: ItemInstance[];
  locked: boolean;
  confirmed: boolean;
}

export interface TradeSessionPayload {
  tradeId: string;
  self: TradePartyState;
  partner: TradePartyState;
}

export interface TradeInvitePayload {
  inviteId: string;
  fromId: string;
  fromName: string;
  fromLevel: number;
}

export interface DuelInvitePayload {
  inviteId: string;
  fromId: string;
  fromName: string;
  fromLevel: number;
  stakeYen: number;
}

export interface DuelActivePayload {
  duelId: string;
  opponentId: string;
  opponentName: string;
  stakeYen: number;
  startedAt: number;
}

export interface MobRuntimeState {
  id: string;
  spawnId: number;
  templateId: number;
  level: number;
  levelBoss: number;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  dir: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  hurtAt: number;
  attackAt: number;
  targetPlayerId: string | null;
  frozenUntil?: number;
  stunnedUntil?: number;
  burnUntil?: number;
  burnDmg?: number;
  burnOwnerId?: string | null;
}

export interface ItemDropState {
  id: string;
  templateId: number;
  quantity: number;
  rarity?: number;
  upgrade?: number;
  options?: ItemOption[];
  sys?: number;
  droppedByPlayer?: boolean;
  x: number;
  y: number;
  ownerId: string | null;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  channel: 'map' | 'world' | 'system';
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
}

export interface FloatingFxEvent {
  id: string;
  kind: 'damage' | 'crit' | 'miss' | 'heal' | 'exp' | 'yen' | 'skill' | 'levelup' | 'loot' | 'boss_defeat' | 'mob_attack';
  x: number;
  y: number;
  text?: string;
  skillId?: number;
  classId?: number;
  dir?: number;
  targetX?: number;
  targetY?: number;
  playerId?: string;
  inAir?: boolean;
  hitTargets?: Array<{ x: number; y: number }>;
  timestamp: number;
}

export interface NpcDialogPayload {
  npcId: number;
  name: string;
  greeting: string;
  options: Array<{
    id: string;
    label: string;
    action:
      | 'shop'
      | 'upgrade'
      | 'enroll'
      | 'travel'
      | 'task'
      | 'heal'
      | 'save'
      | 'leaderboard'
      | 'quest_accept'
      | 'quest_complete'
      | 'hidden_clue'
      | 'hidden_accept'
      | 'hidden_complete'
      | 'close';
    storeType?: number;
    classId?: number;
    mapId?: number;
  }>;
}

export interface LeaderboardEntry {
  rank: number;
  name: string;
  classId: number;
  level: number;
  yen: number;
  mobsKilled: number;
}

export type ServerWsMessage =
  | { type: 'auth:ok'; player: PrivatePlayerData }
  | { type: 'auth:error'; message: string }
  | {
      type: 'map:init';
      map: MapTemplate;
      zoneId: number;
      zoneCounts: number[];
      players: PublicPlayerState[];
      mobs: MobRuntimeState[];
      drops: ItemDropState[];
      self: PrivatePlayerData;
    }
  | { type: 'player:join'; player: PublicPlayerState }
  | { type: 'player:leave'; playerId: string }
  | { type: 'zone:counts'; mapId: number; zoneCounts: number[] }
  | {
      type: 'player:moved';
      playerId: string;
      x: number;
      y: number;
      vx: number;
      vy: number;
      dir: number;
      state: PlayerActionState;
    }
  | { type: 'player:publicUpdate'; player: PublicPlayerState }
  | { type: 'player:self'; player: PrivatePlayerData }
  | { type: 'mobs:sync'; mobs: MobRuntimeState[] }
  | { type: 'mob:update'; mob: MobRuntimeState }
  | { type: 'drop:add'; drop: ItemDropState }
  | { type: 'drop:remove'; dropId: string }
  | { type: 'fx'; fx: FloatingFxEvent }
  | { type: 'chat'; msg: ChatMessage }
  | { type: 'npc:dialog'; dialog: NpcDialogPayload }
  | { type: 'toast'; text: string; tone?: 'info' | 'success' | 'warn' | 'error' }
  | { type: 'upgrade:result'; success: boolean; message: string; player: PrivatePlayerData }
  | { type: 'leaderboard'; entries: LeaderboardEntry[] }
  | { type: 'social:state'; social: SocialStatePayload }
  | { type: 'pm:message'; msg: PrivateChatMessage }
  | { type: 'pm:history'; peerId: string; messages: PrivateChatMessage[] }
  | { type: 'trade:invite'; invite: TradeInvitePayload }
  | { type: 'trade:state'; trade: TradeSessionPayload }
  | { type: 'trade:closed'; reason: string }
  | { type: 'duel:invite'; invite: DuelInvitePayload }
  | { type: 'duel:state'; duel: DuelActivePayload }
  | { type: 'duel:ended'; won: boolean; opponentName: string; yenDelta: number }
  | { type: 'events:state'; events: EventsStatePayload }
  | { type: 'boss:banner'; title: string; subtitle: string; tone: 'upcoming' | 'spawn' | 'hp' | 'defeat' | 'expired'; bossMapId?: number }
  | { type: 'pong'; ts: number };

export interface BossRaidTopDamager {
  playerId: string;
  playerName: string;
  damage: number;
}

export interface BossRaidPublicState {
  bossMapId: number;
  bossTemplateId: number;
  name: string;
  level: number;
  bossTier: 1 | 2;
  cycleType: 'weekly' | 'monthly';
  cycleKey: string;
  hostMapId: number;
  hostMapName: string;
  element: string;
  natureLabel: string;
  auraColor: string;
  status: 'sealed' | 'upcoming' | 'active' | 'defeated' | 'expired';
  maxHp: number;
  currentHp: number;
  hpPct: number;
  isLocked: boolean;
  windowStartMs: number;
  windowEndMs: number;
  nextOpenMs: number;
  topDamagerId: string | null;
  topDamagerName: string | null;
  topDamage: number;
  finisherId: string | null;
  finisherName: string | null;
  myDamage: number;
  topList: BossRaidTopDamager[];
}

export interface PlayerDailyQuestStatus {
  id: 'daily_kills' | 'daily_cave' | 'daily_upgrade' | 'daily_yen';
  progress: number;
  target: number;
  claimed: boolean;
}

export interface EventsStatePayload {
  serverTimeMs: number;
  vnDateKey: string;
  vnWeekKey: string;
  vnMonthKey: string;
  login: {
    loginDay: number; // 0..7 claimed count in current cycle
    canClaimToday: boolean;
    nextDayToClaim: number; // 1..7
    lastClaimDate: string | null;
  };
  daily: PlayerDailyQuestStatus[];
  weeklyBossQuest: {
    damage: number;
    kills: number;
    targetDamage: number;
    claimed: boolean;
  };
  monthlyBossQuest: {
    damage: number;
    kills: number;
    targetDamage: number;
    claimed: boolean;
  };
  bosses: BossRaidPublicState[];
  claimableCount: number;
  activeBossCount: number;
}

export type AccountApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface AdminAccountRow {
  username: string;
  playerId: string;
  name: string;
  authProvider?: string;
  email?: string | null;
  classId: number;
  level: number;
  yen: number;
  xu: number;
  luong: number;
  hp: number;
  maxHp: number;
  str: number;
  dex: number;
  vit: number;
  int: number;
  potentialPoints: number;
  skillPoints: number;
  mapId: number;
  zoneId: number;
  mobsKilled: number;
  isOnline: boolean;
  approvalStatus: AccountApprovalStatus;
  banned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AdminAuditLogRow {
  id: number;
  actor: string;
  action: string;
  targetPlayerId: string | null;
  targetName: string | null;
  details: Record<string, unknown>;
  createdAt: number;
}

export interface AdminZoneRow {
  mapId: number;
  mapName: string;
  zoneId: number;
  players: number;
  aliveMobs: number;
  totalMobs: number;
  drops: number;
}

export interface AdminOverviewPayload {
  serverName: string;
  uptimeSec: number;
  memoryMb: number;
  onlineCount: number;
  registeredCount: number;
  pendingCount: number;
  activeZonesCount: number;
  totalMaps: number;
  totalItems: number;
  totalSkills: number;
  zones: AdminZoneRow[];
  accounts: AdminAccountRow[];
  auditLogs?: AdminAuditLogRow[];
}

