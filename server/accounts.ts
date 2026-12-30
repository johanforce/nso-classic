import crypto from 'node:crypto';
import { and, desc, eq, inArray, lt, or } from 'drizzle-orm';
import type {
  AccountApprovalStatus,
  AdminAccountRow,
  FriendEntry,
  FriendRequestEntry,
  ItemInstance,
  ItemOption,
  LeaderboardEntry,
  PrivateChatMessage,
  PrivatePlayerData,
  SocialStatePayload,
} from '../shared/types.ts';
import { db } from '../src/db/index.ts';
import {
  accounts,
  friendships,
  playerItems,
  players,
  playerSkills,
  playerTasks,
  privateMessages,
  sessions,
  users,
} from '../src/db/schema.ts';
import {
  consolidateStackableBag,
  createItemInstance,
  findGroundY,
  getMap,
  getSkillTemplate,
  recomputePlayerStats,
} from './gameData.ts';

export interface SessionInfo {
  tokenHash: string;
  accountId: number;
  username: string;
  playerId: string;
  createdAt: number;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_SLIDING_RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000;

// Short debounce write-behind queue for non-critical high-frequency gameplay updates (XP, movement)
const pendingPlayerSaves = new Map<string, { timer: NodeJS.Timeout; player: PrivatePlayerData }>();

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const realSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, realSalt, 64).toString('hex');
  return { hash: derived, salt: realSalt };
}

function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function sanitizeName(raw: string): string {
  return raw.replace(/[^\p{L}\p{N}_ -]/gu, '').trim().slice(0, 18);
}

function sanitizeUsernameFromEmail(email: string, uid: string): string {
  const local = email.split('@')[0]?.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'ninja';
  const base = local.slice(0, 13);
  const suffix = uid.slice(0, 6).toLowerCase().replace(/[^a-z0-9]/g, 'x');
  return `${base}_${suffix}`.slice(0, 20);
}

export function createStarterPlayer(opts: {
  id: string;
  name: string;
  gender: number;
  hair: number;
  server: string;
}): PrivatePlayerData {
  const startMap = getMap(22);
  const spawnX = 1836;
  const spawnY = startMap ? findGroundY(startMap, spawnX, 200) : 264;
  const starterWeapon = createItemInstance(194, 1, 0, [{ id: 0, param: 15 }], 0, true);

  const player: PrivatePlayerData = {
    id: opts.id,
    name: opts.name,
    server: opts.server || 'Làng Tone',
    gender: opts.gender === 0 ? 0 : 1,
    hair: Math.max(0, Math.min(3, Math.floor(opts.hair || 0))),
    classId: 0,
    level: 1,
    mapId: 22,
    zoneId: 0,
    x: spawnX,
    y: spawnY,
    vx: 0,
    vy: 0,
    dir: 1,
    state: 'stand',
    hp: 260,
    maxHp: 260,
    mp: 160,
    maxMp: 160,
    exp: 0,
    expToNext: 200,
    yen: 1500,
    xu: 5000,
    luong: 50,
    potentialPoints: 5,
    skillPoints: 1,
    str: 10,
    dex: 10,
    vit: 10,
    int: 10,
    atk: 30,
    def: 12,
    crit: 8,
    speed: 170,
    weaponTemplateId: 194,
    weaponUpgrade: 0,
    hatTemplateId: null,
    armorTemplateId: null,
    buffActiveUntil: 0,
    lastSkillId: 0,
    lastAttackAt: 0,
    equipment: {
      '0': null,
      '1': starterWeapon,
      '2': null,
      '3': null,
      '4': null,
      '5': null,
      '6': null,
      '7': null,
      '8': null,
      '9': null,
      '10': null,
      '11': null,
      '12': null,
    },
    bag: [
      createItemInstance(13, 15, 0, [], 0, false),
      createItemInstance(18, 12, 0, [], 0, false),
      createItemInstance(23, 5, 0, [], 0, false),
      createItemInstance(0, 6, 0, [], 0, false),
      createItemInstance(1, 3, 0, [], 0, false),
      createItemInstance(2, 1, 0, [], 0, false),
    ],
    skills: [{ templateId: 0, point: 1 }],
    hotbar: [null, null, null, null, null],
    task: {
      taskId: 0,
      step: 0,
      count: 0,
      completedIds: [],
    },
    savedMapId: 22,
    pkKills: 0,
    mobsKilled: 0,
  };

  recomputePlayerStats(player);
  player.hp = player.maxHp;
  player.mp = player.maxMp;
  return player;
}

function emptyEquipment(): Record<string, ItemInstance | null> {
  return {
    '0': null,
    '1': null,
    '2': null,
    '3': null,
    '4': null,
    '5': null,
    '6': null,
    '7': null,
    '8': null,
    '9': null,
    '10': null,
    '11': null,
    '12': null,
  };
}

function hydratePlayer(
  pRow: typeof players.$inferSelect,
  itemRows: Array<typeof playerItems.$inferSelect>,
  skillRows: Array<typeof playerSkills.$inferSelect>,
  taskRow: typeof playerTasks.$inferSelect | undefined,
): PrivatePlayerData {
  const equipment = emptyEquipment();
  const bag: ItemInstance[] = [];

  for (const row of itemRows.sort((a, b) => a.position - b.position)) {
    const inst: ItemInstance = {
      uid: row.uid,
      templateId: row.templateId,
      quantity: row.quantity,
      upgrade: row.upgrade,
      isLock: row.isLock,
      sys: row.sys,
      options: (row.optionsJson ?? []) as ItemOption[],
    };
    if (row.location === 'equipment' && row.slotKey) {
      equipment[row.slotKey] = inst;
    } else {
      bag.push(inst);
    }
  }
  const consolidatedBag = consolidateStackableBag(bag);

  const rawHotbar = Array.isArray(pRow.hotbarJson)
    ? [...pRow.hotbarJson, null, null, null, null, null].slice(0, 5)
    : [null, null, null, null, null];
  const learnedMap = new Map(skillRows.map((s) => [s.templateId, s.point]));
  const hotbar = rawHotbar.map((stid) => {
    if (stid === null || stid === undefined || stid === 0) return null;
    const pt = learnedMap.get(Number(stid)) ?? 0;
    const tpl = getSkillTemplate(Number(stid));
    if (pt <= 0 || !tpl || tpl.type === 0) return null;
    return Number(stid);
  });

  const player: PrivatePlayerData = {
    id: pRow.id,
    name: pRow.name,
    server: pRow.server || 'Làng Tone',
    gender: pRow.gender,
    hair: pRow.hair,
    classId: pRow.classId,
    level: pRow.level,
    mapId: pRow.mapId,
    zoneId: 0,
    x: pRow.x,
    y: pRow.y,
    vx: 0,
    vy: 0,
    dir: 1,
    state: 'stand',
    hp: pRow.hp,
    maxHp: pRow.maxHp,
    mp: pRow.mp,
    maxMp: pRow.maxMp,
    exp: Number(pRow.exp),
    expToNext: Number(pRow.expToNext),
    yen: Number(pRow.yen),
    xu: Number(pRow.xu),
    luong: Number(pRow.luong),
    potentialPoints: pRow.potentialPoints,
    skillPoints: pRow.skillPoints,
    str: pRow.str,
    dex: pRow.dex,
    vit: pRow.vit,
    int: pRow.int,
    atk: pRow.atk,
    def: pRow.def,
    crit: pRow.crit,
    speed: pRow.speed,
    weaponTemplateId: null,
    weaponUpgrade: 0,
    hatTemplateId: null,
    armorTemplateId: null,
    buffActiveUntil: 0,
    lastSkillId: 0,
    lastAttackAt: 0,
    equipment,
    bag: consolidatedBag,
    skills: skillRows.length > 0 ? skillRows.map((s) => ({ templateId: s.templateId, point: s.point })) : [{ templateId: 0, point: 1 }],
    hotbar,
    task: taskRow
      ? {
          taskId: taskRow.taskId,
          step: taskRow.step,
          count: taskRow.count,
          completedIds: Array.isArray(taskRow.completedIdsJson) ? taskRow.completedIdsJson : [],
        }
      : { taskId: 0, step: 0, count: 0, completedIds: [] },
    savedMapId: pRow.savedMapId,
    pkKills: pRow.pkKills,
    pkPoints: pRow.pkPoints ?? 0,
    pkMobProgress: pRow.pkMobProgress ?? 0,
    pkMode: false,
    mobsKilled: pRow.mobsKilled,
  };

  recomputePlayerStats(player);
  return player;
}

async function loadPlayerByIdTx(playerId: string): Promise<PrivatePlayerData | null> {
  const [pRow] = await db.select().from(players).where(eq(players.id, playerId)).limit(1);
  if (!pRow) return null;
  const [itemRows, skillRows, taskRows] = await Promise.all([
    db.select().from(playerItems).where(eq(playerItems.playerId, playerId)),
    db.select().from(playerSkills).where(eq(playerSkills.playerId, playerId)),
    db.select().from(playerTasks).where(eq(playerTasks.playerId, playerId)).limit(1),
  ]);
  return hydratePlayer(pRow, itemRows, skillRows, taskRows[0]);
}

async function writePlayerSnapshotTx(player: PrivatePlayerData): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(players)
      .set({
        name: player.name,
        server: player.server,
        gender: player.gender,
        hair: player.hair,
        classId: player.classId,
        level: player.level,
        mapId: player.mapId,
        zoneId: player.zoneId,
        savedMapId: player.savedMapId,
        x: player.x,
        y: player.y,
        hp: Math.round(player.hp),
        maxHp: Math.round(player.maxHp),
        mp: Math.round(player.mp),
        maxMp: Math.round(player.maxMp),
        exp: Math.round(player.exp),
        expToNext: Math.max(1, Math.round(player.expToNext)),
        yen: Math.max(0, Math.round(player.yen)),
        xu: Math.max(0, Math.round(player.xu)),
        luong: Math.max(0, Math.round(player.luong)),
        potentialPoints: Math.max(0, Math.round(player.potentialPoints)),
        skillPoints: Math.max(0, Math.round(player.skillPoints)),
        str: Math.max(1, Math.round(player.str)),
        dex: Math.max(1, Math.round(player.dex)),
        vit: Math.max(1, Math.round(player.vit)),
        int: Math.max(1, Math.round(player.int)),
        atk: Math.max(1, Math.round(player.atk)),
        def: Math.max(0, Math.round(player.def)),
        crit: Math.max(0, Math.round(player.crit)),
        speed: Math.max(60, Math.round(player.speed)),
        hotbarJson: player.hotbar,
        pkKills: Math.max(0, Math.round(player.pkKills)),
        pkPoints: Math.max(0, Math.min(10, Math.round(player.pkPoints ?? 0))),
        pkMobProgress: Math.max(0, Math.min(4, Math.round(player.pkMobProgress ?? 0))),
        mobsKilled: Math.max(0, Math.round(player.mobsKilled)),
        updatedAt: new Date(),
      })
      .where(eq(players.id, player.id));

    await tx.delete(playerItems).where(eq(playerItems.playerId, player.id));
    const itemInserts: Array<typeof playerItems.$inferInsert> = [];
    let pos = 0;
    for (const [slotKey, inst] of Object.entries(player.equipment)) {
      if (!inst) continue;
      itemInserts.push({
        uid: inst.uid,
        playerId: player.id,
        location: 'equipment',
        slotKey,
        templateId: inst.templateId,
        quantity: inst.quantity,
        upgrade: inst.upgrade,
        sys: inst.sys,
        isLock: inst.isLock,
        optionsJson: inst.options ?? [],
        position: pos++,
      });
    }
    for (const inst of player.bag) {
      itemInserts.push({
        uid: inst.uid,
        playerId: player.id,
        location: 'bag',
        slotKey: null,
        templateId: inst.templateId,
        quantity: inst.quantity,
        upgrade: inst.upgrade,
        sys: inst.sys,
        isLock: inst.isLock,
        optionsJson: inst.options ?? [],
        position: pos++,
      });
    }
    if (itemInserts.length > 0) {
      await tx.insert(playerItems).values(itemInserts);
    }

    await tx.delete(playerSkills).where(eq(playerSkills.playerId, player.id));
    if (player.skills.length > 0) {
      await tx.insert(playerSkills).values(
        player.skills.map((s) => ({
          playerId: player.id,
          templateId: s.templateId,
          point: s.point,
        })),
      );
    }

    await tx
      .insert(playerTasks)
      .values({
        playerId: player.id,
        taskId: player.task.taskId,
        step: player.task.step,
        count: player.task.count,
        completedIdsJson: player.task.completedIds ?? [],
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: playerTasks.playerId,
        set: {
          taskId: player.task.taskId,
          step: player.task.step,
          count: player.task.count,
          completedIdsJson: player.task.completedIds ?? [],
          updatedAt: new Date(),
        },
      });
  });
}

async function insertInitialAccountWithPlayer(opts: {
  username: string;
  passwordHash: string;
  passwordSalt: string;
  authProvider: 'local' | 'google';
  firebaseUid?: string | null;
  email?: string | null;
  approvalStatus?: AccountApprovalStatus;
  player: PrivatePlayerData;
}): Promise<{ accountId: number; player: PrivatePlayerData }> {
  const status: AccountApprovalStatus = opts.approvalStatus ?? 'pending';
  return await db.transaction(async (tx) => {
    const [acc] = await tx
      .insert(accounts)
      .values({
        username: opts.username,
        passwordHash: opts.passwordHash,
        passwordSalt: opts.passwordSalt,
        authProvider: opts.authProvider,
        firebaseUid: opts.firebaseUid ?? null,
        email: opts.email ?? null,
        approvalStatus: status,
        approvedAt: status === 'approved' ? new Date() : null,
        banned: false,
      })
      .returning({ id: accounts.id });

    await tx.insert(players).values({
      id: opts.player.id,
      accountId: acc.id,
      name: opts.player.name,
      server: opts.player.server,
      gender: opts.player.gender,
      hair: opts.player.hair,
      classId: opts.player.classId,
      level: opts.player.level,
      mapId: opts.player.mapId,
      zoneId: opts.player.zoneId,
      savedMapId: opts.player.savedMapId,
      x: opts.player.x,
      y: opts.player.y,
      hp: Math.round(opts.player.hp),
      maxHp: Math.round(opts.player.maxHp),
      mp: Math.round(opts.player.mp),
      maxMp: Math.round(opts.player.maxMp),
      exp: Math.max(0, Math.round(opts.player.exp)),
      expToNext: Math.max(1, Math.round(opts.player.expToNext)),
      yen: Math.max(0, Math.round(opts.player.yen)),
      xu: Math.max(0, Math.round(opts.player.xu)),
      luong: Math.max(0, Math.round(opts.player.luong)),
      potentialPoints: opts.player.potentialPoints,
      skillPoints: opts.player.skillPoints,
      str: opts.player.str,
      dex: opts.player.dex,
      vit: opts.player.vit,
      int: opts.player.int,
      atk: opts.player.atk,
      def: opts.player.def,
      crit: opts.player.crit,
      speed: opts.player.speed,
      hotbarJson: opts.player.hotbar,
      pkKills: opts.player.pkKills,
      mobsKilled: opts.player.mobsKilled,
    });

    const itemInserts: Array<typeof playerItems.$inferInsert> = [];
    let pos = 0;
    for (const [slotKey, inst] of Object.entries(opts.player.equipment)) {
      if (!inst) continue;
      itemInserts.push({
        uid: inst.uid,
        playerId: opts.player.id,
        location: 'equipment',
        slotKey,
        templateId: inst.templateId,
        quantity: inst.quantity,
        upgrade: inst.upgrade,
        sys: inst.sys,
        isLock: inst.isLock,
        optionsJson: inst.options ?? [],
        position: pos++,
      });
    }
    for (const inst of opts.player.bag) {
      itemInserts.push({
        uid: inst.uid,
        playerId: opts.player.id,
        location: 'bag',
        slotKey: null,
        templateId: inst.templateId,
        quantity: inst.quantity,
        upgrade: inst.upgrade,
        sys: inst.sys,
        isLock: inst.isLock,
        optionsJson: inst.options ?? [],
        position: pos++,
      });
    }
    if (itemInserts.length > 0) {
      await tx.insert(playerItems).values(itemInserts);
    }

    if (opts.player.skills.length > 0) {
      await tx.insert(playerSkills).values(
        opts.player.skills.map((s) => ({
          playerId: opts.player.id,
          templateId: s.templateId,
          point: s.point,
        })),
      );
    }

    await tx.insert(playerTasks).values({
      playerId: opts.player.id,
      taskId: opts.player.task.taskId,
      step: opts.player.task.step,
      count: opts.player.task.count,
      completedIdsJson: opts.player.task.completedIds ?? [],
    });

    return { accountId: acc.id, player: opts.player };
  });
}

async function createDbSession(accountId: number, playerId: string): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({
    tokenHash,
    accountId,
    playerId,
    expiresAt,
  });
  return token;
}

export async function registerAccount(params: {
  username: string;
  password: string;
  charName: string;
  gender: number;
  hair: number;
  server: string;
}): Promise<{ ok: true; pendingApproval: true; message: string } | { ok: false; message: string }> {
  const username = params.username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    return { ok: false, message: 'Tài khoản cần 3–20 ký tự (chữ không dấu, số, _).' };
  }
  if (params.password.length < 4 || params.password.length > 64) {
    return { ok: false, message: 'Mật khẩu cần tối thiểu 4 ký tự.' };
  }
  const cleanCharName = sanitizeName(params.charName || username);
  if (cleanCharName.length < 2) {
    return { ok: false, message: 'Tên nhân vật cần ít nhất 2 ký tự.' };
  }

  try {
    const [existingAcc] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.username, username))
      .limit(1);
    if (existingAcc) {
      return { ok: false, message: 'Tên tài khoản này đã được đăng ký.' };
    }

    const [existingPlayer] = await db
      .select({ id: players.id })
      .from(players)
      .where(eq(players.name, cleanCharName))
      .limit(1);
    if (existingPlayer) {
      return { ok: false, message: 'Tên nhân vật đã tồn tại.' };
    }

    const { hash, salt } = hashPassword(params.password);
    const playerId = `pl_${crypto.randomBytes(8).toString('hex')}`;
    const starter = createStarterPlayer({
      id: playerId,
      name: cleanCharName,
      gender: params.gender,
      hair: params.hair,
      server: params.server,
    });

    await insertInitialAccountWithPlayer({
      username,
      passwordHash: hash,
      passwordSalt: salt,
      authProvider: 'local',
      approvalStatus: 'pending',
      player: starter,
    });

    return {
      ok: true,
      pendingApproval: true,
      message: 'Đăng ký thành công! Tài khoản của bạn đang chờ quản trị viên xét duyệt kích hoạt trước khi vào game.',
    };
  } catch (error) {
    console.error('Database registerAccount failed:', error);
    throw new Error('Không thể tạo tài khoản lúc này. Vui lòng thử lại.', { cause: error });
  }
}

export async function loginAccount(params: {
  username: string;
  password: string;
}): Promise<{ ok: true; token: string; player: PrivatePlayerData } | { ok: false; message: string }> {
  const username = params.username.trim().toLowerCase();
  try {
    const [acc] = await db
      .select()
      .from(accounts)
      .where(eq(accounts.username, username))
      .limit(1);
    if (!acc || acc.authProvider !== 'local' || !verifyPassword(params.password, acc.passwordHash, acc.passwordSalt)) {
      return { ok: false, message: 'Sai tài khoản hoặc mật khẩu.' };
    }
    if (acc.banned) {
      return { ok: false, message: 'Tài khoản này đã bị khóa bởi quản trị viên.' };
    }
    if (acc.approvalStatus === 'pending') {
      return { ok: false, message: 'Tài khoản đang chờ quản trị viên xét duyệt kích hoạt.' };
    }
    if (acc.approvalStatus === 'rejected') {
      return { ok: false, message: 'Tài khoản này đã bị từ chối xét duyệt.' };
    }

    const [pRow] = await db.select({ id: players.id }).from(players).where(eq(players.accountId, acc.id)).limit(1);
    if (!pRow) {
      return { ok: false, message: 'Không tìm thấy nhân vật.' };
    }
    const player = await loadPlayerByIdTx(pRow.id);
    if (!player) {
      return { ok: false, message: 'Không thể tải dữ liệu nhân vật.' };
    }

    const token = await createDbSession(acc.id, player.id);
    return { ok: true, token, player };
  } catch (error) {
    console.error('Database loginAccount failed:', error);
    throw new Error('Không thể đăng nhập lúc này. Vui lòng thử lại.', { cause: error });
  }
}

export async function loginOrCreateGoogleAccount(params: {
  firebaseUid: string;
  email: string;
  displayName?: string | null;
  gender?: number;
  hair?: number;
}): Promise<
  | { ok: true; pendingApproval: false; token: string; player: PrivatePlayerData }
  | { ok: true; pendingApproval: true; message: string }
  | { ok: false; message: string }
> {
  try {
    // Atomic upsert into Firebase-linked users table
    await db
      .insert(users)
      .values({
        uid: params.firebaseUid,
        email: params.email,
        displayName: params.displayName ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: params.email,
          displayName: params.displayName ?? null,
          updatedAt: new Date(),
        },
      });

    const [existing] = await db
      .select()
      .from(accounts)
      .where(eq(accounts.firebaseUid, params.firebaseUid))
      .limit(1);

    if (existing) {
      if (existing.banned) {
        return { ok: false, message: 'Tài khoản Google này đã bị khóa bởi quản trị viên.' };
      }
      if (existing.approvalStatus === 'pending') {
        return { ok: false, message: 'Tài khoản Google của bạn đang chờ quản trị viên xét duyệt kích hoạt.' };
      }
      if (existing.approvalStatus === 'rejected') {
        return { ok: false, message: 'Tài khoản Google này đã bị từ chối xét duyệt.' };
      }
      const [pRow] = await db
        .select({ id: players.id })
        .from(players)
        .where(eq(players.accountId, existing.id))
        .limit(1);
      if (!pRow) {
        return { ok: false, message: 'Không tìm thấy nhân vật.' };
      }
      const player = await loadPlayerByIdTx(pRow.id);
      if (!player) {
        return { ok: false, message: 'Không thể tải dữ liệu nhân vật.' };
      }
      const token = await createDbSession(existing.id, player.id);
      return { ok: true, pendingApproval: false, token, player };
    }

    // Create a brand new Google-linked game account & starter Ninja character (requires admin approval)
    let username = sanitizeUsernameFromEmail(params.email, params.firebaseUid);
    const [dupUser] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.username, username))
      .limit(1);
    if (dupUser) {
      username = `g_${crypto.randomBytes(4).toString('hex')}`;
    }

    let charName = sanitizeName(params.displayName || params.email.split('@')[0] || 'Ninja');
    if (charName.length < 2) charName = `Ninja${Math.floor(100 + Math.random() * 900)}`;
    const [dupName] = await db
      .select({ id: players.id })
      .from(players)
      .where(eq(players.name, charName))
      .limit(1);
    if (dupName) {
      charName = `${charName.slice(0, 13)}${Math.floor(100 + Math.random() * 899)}`;
    }

    const { hash, salt } = hashPassword(crypto.randomBytes(32).toString('hex'));
    const playerId = `pl_${crypto.randomBytes(8).toString('hex')}`;
    const starter = createStarterPlayer({
      id: playerId,
      name: charName,
      gender: params.gender ?? 1,
      hair: params.hair ?? 0,
      server: 'Làng Tone',
    });

    await insertInitialAccountWithPlayer({
      username,
      passwordHash: hash,
      passwordSalt: salt,
      authProvider: 'google',
      firebaseUid: params.firebaseUid,
      email: params.email,
      approvalStatus: 'pending',
      player: starter,
    });

    return {
      ok: true,
      pendingApproval: true,
      message: 'Đã gửi yêu cầu tạo tài khoản Google! Vui lòng chờ quản trị viên xét duyệt để đăng nhập.',
    };
  } catch (error) {
    console.error('Database loginOrCreateGoogleAccount failed:', error);
    throw new Error('Không thể đăng nhập Google lúc này. Vui lòng thử lại.', { cause: error });
  }
}

export type SessionValidationResult =
  | { status: 'ok'; session: SessionInfo }
  | { status: 'invalid' }
  | { status: 'db_error' };

export async function validateSessionDetailed(token: string | null | undefined): Promise<SessionValidationResult> {
  if (!token || typeof token !== 'string') return { status: 'invalid' };
  const tokenHash = sha256Hex(token);

  try {
    const rows = await db
      .select({
        tokenHash: sessions.tokenHash,
        accountId: sessions.accountId,
        playerId: sessions.playerId,
        createdAt: sessions.createdAt,
        expiresAt: sessions.expiresAt,
        username: accounts.username,
        banned: accounts.banned,
        approvalStatus: accounts.approvalStatus,
      })
      .from(sessions)
      .innerJoin(accounts, eq(sessions.accountId, accounts.id))
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);

    const row = rows[0];
    if (!row || row.banned || row.approvalStatus !== 'approved') return { status: 'invalid' };

    const now = Date.now();
    if (!row.expiresAt || row.expiresAt.getTime() <= now) {
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
      return { status: 'invalid' };
    }

    // Sliding expiration: silently extend active sessions when less than 15 days remain
    if (row.expiresAt.getTime() - now < SESSION_SLIDING_RENEW_THRESHOLD_MS) {
      const nextExpiry = new Date(now + SESSION_TTL_MS);
      void db
        .update(sessions)
        .set({ expiresAt: nextExpiry })
        .where(eq(sessions.tokenHash, tokenHash))
        .catch(() => {});
    }

    return {
      status: 'ok',
      session: {
        tokenHash: row.tokenHash,
        accountId: row.accountId,
        username: row.username,
        playerId: row.playerId,
        createdAt: row.createdAt.getTime(),
      },
    };
  } catch (error) {
    console.error('Database validateSessionDetailed failed:', error);
    return { status: 'db_error' };
  }
}

export async function getSession(token: string | null | undefined): Promise<SessionInfo | null> {
  const result = await validateSessionDetailed(token);
  return result.status === 'ok' ? result.session : null;
}

export async function getPlayerForSession(session: SessionInfo): Promise<PrivatePlayerData | null> {
  try {
    return await loadPlayerByIdTx(session.playerId);
  } catch (error) {
    console.error('Database getPlayerForSession failed:', error);
    return null;
  }
}

export function persistPlayerSnapshot(player: PrivatePlayerData, immediate = false): Promise<void> {
  if (immediate) {
    const existing = pendingPlayerSaves.get(player.id);
    if (existing) {
      clearTimeout(existing.timer);
      pendingPlayerSaves.delete(player.id);
    }
    return writePlayerSnapshotTx(player).catch((error) => {
      console.error('Immediate player DB save failed:', error);
      throw new Error('Không thể lưu dữ liệu nhân vật vào cơ sở dữ liệu.', { cause: error });
    });
  }

  const existing = pendingPlayerSaves.get(player.id);
  if (existing) {
    existing.player = player;
    return Promise.resolve();
  }
  const timer = setTimeout(() => {
    const entry = pendingPlayerSaves.get(player.id);
    pendingPlayerSaves.delete(player.id);
    if (entry) {
      writePlayerSnapshotTx(entry.player).catch((err) => {
        console.error('Background player DB save failed:', err);
      });
    }
  }, 1500);
  pendingPlayerSaves.set(player.id, { timer, player });
  return Promise.resolve();
}

export async function flushAllPendingSaves(): Promise<void> {
  const entries = Array.from(pendingPlayerSaves.entries());
  pendingPlayerSaves.clear();
  for (const [, entry] of entries) {
    clearTimeout(entry.timer);
    try {
      await writePlayerSnapshotTx(entry.player);
    } catch (err) {
      console.error('Shutdown flush failed for player:', entry.player.id, err);
    }
  }
}

export async function getTopPlayers(livePlayers: PrivatePlayerData[] = []): Promise<LeaderboardEntry[]> {
  try {
    const dbRows = await db
      .select({
        id: players.id,
        name: players.name,
        classId: players.classId,
        level: players.level,
        exp: players.exp,
        yen: players.yen,
        mobsKilled: players.mobsKilled,
      })
      .from(players)
      .innerJoin(accounts, eq(players.accountId, accounts.id))
      .where(and(eq(accounts.banned, false), eq(accounts.approvalStatus, 'approved')))
      .orderBy(desc(players.level), desc(players.exp), desc(players.yen))
      .limit(30);

    const byId = new Map<string, { name: string; classId: number; level: number; exp: number; yen: number; mobsKilled: number }>();
    for (const r of dbRows) {
      byId.set(r.id, {
        name: r.name,
        classId: r.classId,
        level: r.level,
        exp: Number(r.exp),
        yen: Number(r.yen),
        mobsKilled: r.mobsKilled,
      });
    }
    for (const lp of livePlayers) {
      byId.set(lp.id, {
        name: lp.name,
        classId: lp.classId,
        level: lp.level,
        exp: lp.exp,
        yen: lp.yen,
        mobsKilled: lp.mobsKilled,
      });
    }

    return Array.from(byId.values())
      .sort((a, b) => b.level - a.level || b.exp - a.exp || b.yen - a.yen)
      .slice(0, 20)
      .map((p, i) => ({
        rank: i + 1,
        name: p.name,
        classId: p.classId,
        level: p.level,
        yen: p.yen,
        mobsKilled: p.mobsKilled,
      }));
  } catch (error) {
    console.error('Database getTopPlayers failed:', error);
    return livePlayers
      .sort((a, b) => b.level - a.level || b.exp - a.exp || b.yen - a.yen)
      .slice(0, 20)
      .map((p, i) => ({
        rank: i + 1,
        name: p.name,
        classId: p.classId,
        level: p.level,
        yen: p.yen,
        mobsKilled: p.mobsKilled,
      }));
  }
}

export async function logoutSession(token: string | null | undefined): Promise<SessionInfo | null> {
  if (!token || typeof token !== 'string') return null;
  const tokenHash = sha256Hex(token);
  try {
    const [deleted] = await db
      .delete(sessions)
      .where(eq(sessions.tokenHash, tokenHash))
      .returning();
    if (!deleted) return null;
    return {
      tokenHash: deleted.tokenHash,
      accountId: deleted.accountId,
      username: '',
      playerId: deleted.playerId,
      createdAt: deleted.createdAt.getTime(),
    };
  } catch (error) {
    console.error('Database logoutSession failed:', error);
    return null;
  }
}

export async function revokeSessionsForPlayer(playerId: string): Promise<void> {
  try {
    await db.delete(sessions).where(eq(sessions.playerId, playerId));
  } catch (error) {
    console.error('Database revokeSessionsForPlayer failed:', error);
  }
}

export async function getRegisteredCount(): Promise<number> {
  try {
    const rows = await db.select({ id: accounts.id }).from(accounts);
    return rows.length;
  } catch (error) {
    console.error('Database getRegisteredCount failed:', error);
    return 0;
  }
}

export async function isAccountActiveByPlayerId(playerId: string): Promise<boolean> {
  try {
    const rows = await db
      .select({
        banned: accounts.banned,
        approvalStatus: accounts.approvalStatus,
      })
      .from(players)
      .innerJoin(accounts, eq(players.accountId, accounts.id))
      .where(eq(players.id, playerId))
      .limit(1);
    const row = rows[0];
    if (!row) return false;
    return !row.banned && row.approvalStatus === 'approved';
  } catch (error) {
    console.error('Database isAccountActiveByPlayerId failed:', error);
    return false;
  }
}

export async function listAllAccountsWithOnline(onlineMap: Map<string, PrivatePlayerData>): Promise<AdminAccountRow[]> {
  const rows: AdminAccountRow[] = [];

  try {
    const dbRows = await db
      .select({
        username: accounts.username,
        authProvider: accounts.authProvider,
        email: accounts.email,
        approvalStatus: accounts.approvalStatus,
        banned: accounts.banned,
        createdAt: accounts.createdAt,
        updatedAt: accounts.updatedAt,
        player: players,
      })
      .from(accounts)
      .innerJoin(players, eq(players.accountId, accounts.id));

    for (const r of dbRows) {
      const live = onlineMap.get(r.player.id);
      const p = live ?? {
        id: r.player.id,
        name: r.player.name,
        classId: r.player.classId,
        level: r.player.level,
        yen: Number(r.player.yen),
        xu: Number(r.player.xu),
        luong: Number(r.player.luong),
        hp: r.player.hp,
        maxHp: r.player.maxHp,
        str: r.player.str,
        dex: r.player.dex,
        vit: r.player.vit,
        int: r.player.int,
        potentialPoints: r.player.potentialPoints,
        skillPoints: r.player.skillPoints,
        mapId: r.player.mapId,
        zoneId: r.player.zoneId,
        mobsKilled: r.player.mobsKilled,
      };
      const approvalStatus: AccountApprovalStatus =
        r.approvalStatus === 'pending' || r.approvalStatus === 'rejected' ? r.approvalStatus : 'approved';
      rows.push({
        username: r.username,
        playerId: p.id,
        name: p.name,
        authProvider: r.authProvider,
        email: r.email,
        classId: p.classId,
        level: p.level,
        yen: p.yen,
        xu: p.xu,
        luong: p.luong,
        hp: p.hp,
        maxHp: p.maxHp,
        str: p.str,
        dex: p.dex,
        vit: p.vit,
        int: p.int,
        potentialPoints: p.potentialPoints,
        skillPoints: p.skillPoints,
        mapId: p.mapId,
        zoneId: p.zoneId,
        mobsKilled: p.mobsKilled,
        isOnline: Boolean(live),
        approvalStatus,
        banned: Boolean(r.banned),
        createdAt: r.createdAt.getTime(),
        updatedAt: r.updatedAt.getTime(),
      });
    }
  } catch (error) {
    console.error('Database listAllAccountsWithOnline failed:', error);
    throw new Error('Không thể tải danh sách tài khoản.', { cause: error });
  }

  return rows.sort(
    (a, b) =>
      Number(b.approvalStatus === 'pending') - Number(a.approvalStatus === 'pending') ||
      Number(b.isOnline) - Number(a.isOnline) ||
      b.level - a.level ||
      b.updatedAt - a.updatedAt,
  );
}

export async function findAccountPlayerById(
  playerId: string,
): Promise<{ player: PrivatePlayerData; username: string } | null> {
  try {
    const rows = await db
      .select({ username: accounts.username, playerId: players.id })
      .from(players)
      .innerJoin(accounts, eq(players.accountId, accounts.id))
      .where(eq(players.id, playerId))
      .limit(1);
    if (!rows[0]) return null;
    const player = await loadPlayerByIdTx(playerId);
    if (!player) return null;
    return { player, username: rows[0].username };
  } catch (error) {
    console.error('Database findAccountPlayerById failed:', error);
    throw new Error('Không thể đọc dữ liệu nhân vật.', { cause: error });
  }
}

export async function setAccountApprovalByPlayerId(
  playerId: string,
  status: 'approved' | 'rejected',
): Promise<{ ok: true; username: string; name: string } | { ok: false; message: string }> {
  try {
    const rows = await db
      .select({ accountId: accounts.id, username: accounts.username, name: players.name })
      .from(players)
      .innerJoin(accounts, eq(players.accountId, accounts.id))
      .where(eq(players.id, playerId))
      .limit(1);
    if (!rows[0]) {
      return { ok: false, message: 'Không tìm thấy tài khoản.' };
    }
    await db
      .update(accounts)
      .set({
        approvalStatus: status,
        approvedAt: status === 'approved' ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(accounts.id, rows[0].accountId));

    if (status === 'rejected') {
      await revokeSessionsForPlayer(playerId);
    }
    return { ok: true, username: rows[0].username, name: rows[0].name };
  } catch (error) {
    console.error('Database setAccountApprovalByPlayerId failed:', error);
    throw new Error('Không thể cập nhật trạng thái duyệt tài khoản.', { cause: error });
  }
}

export async function setAccountBannedByPlayerId(
  playerId: string,
  banned: boolean,
): Promise<{ ok: true; username: string; name: string } | { ok: false; message: string }> {
  try {
    const rows = await db
      .select({ accountId: accounts.id, username: accounts.username, name: players.name })
      .from(players)
      .innerJoin(accounts, eq(players.accountId, accounts.id))
      .where(eq(players.id, playerId))
      .limit(1);
    if (!rows[0]) {
      return { ok: false, message: 'Không tìm thấy tài khoản.' };
    }
    await db
      .update(accounts)
      .set({ banned, updatedAt: new Date() })
      .where(eq(accounts.id, rows[0].accountId));
    if (banned) {
      await revokeSessionsForPlayer(playerId);
    }
    return { ok: true, username: rows[0].username, name: rows[0].name };
  } catch (error) {
    console.error('Database setAccountBannedByPlayerId failed:', error);
    throw new Error('Không thể cập nhật trạng thái tài khoản.', { cause: error });
  }
}

export async function deleteAccountByUsername(
  rawUsername: string,
): Promise<{ ok: true; playerId: string; name: string } | { ok: false; message: string }> {
  const key = rawUsername.trim().toLowerCase();
  try {
    const rows = await db
      .select({ accountId: accounts.id, playerId: players.id, name: players.name })
      .from(accounts)
      .innerJoin(players, eq(players.accountId, accounts.id))
      .where(eq(accounts.username, key))
      .limit(1);
    if (!rows[0]) {
      return { ok: false, message: 'Không tìm thấy tài khoản.' };
    }
    await db.delete(accounts).where(eq(accounts.id, rows[0].accountId));
    return { ok: true, playerId: rows[0].playerId, name: rows[0].name };
  } catch (error) {
    console.error('Database deleteAccountByUsername failed:', error);
    throw new Error('Không thể xóa tài khoản.', { cause: error });
  }
}

export async function pruneExpiredDbSessions(): Promise<void> {
  try {
    await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  } catch {
    // ignore cleanup errors
  }
}

export async function getSocialState(
  playerId: string,
  livePlayers: Map<string, PrivatePlayerData>,
): Promise<SocialStatePayload> {
  try {
    const rows = await db
      .select()
      .from(friendships)
      .where(or(eq(friendships.requesterId, playerId), eq(friendships.addresseeId, playerId)));

    const otherIds = Array.from(
      new Set(rows.map((r) => (r.requesterId === playerId ? r.addresseeId : r.requesterId))),
    );
    if (otherIds.length === 0) {
      return { friends: [], incoming: [], outgoing: [] };
    }

    const otherRows = await db
      .select({
        id: players.id,
        name: players.name,
        classId: players.classId,
        level: players.level,
        gender: players.gender,
        hair: players.hair,
        mapId: players.mapId,
      })
      .from(players)
      .where(inArray(players.id, otherIds));

    const byId = new Map(otherRows.map((p) => [p.id, p]));
    const friends: FriendEntry[] = [];
    const incoming: FriendRequestEntry[] = [];
    const outgoing: FriendRequestEntry[] = [];

    for (const r of rows) {
      const otherId = r.requesterId === playerId ? r.addresseeId : r.requesterId;
      const meta = byId.get(otherId);
      if (!meta) continue;
      const live = livePlayers.get(otherId);

      if (r.status === 'accepted') {
        friends.push({
          id: meta.id,
          name: live?.name ?? meta.name,
          classId: live?.classId ?? meta.classId,
          level: live?.level ?? meta.level,
          gender: live?.gender ?? meta.gender,
          hair: live?.hair ?? meta.hair,
          online: Boolean(live),
          mapId: live?.mapId ?? meta.mapId,
        });
      } else if (r.addresseeId === playerId) {
        incoming.push({
          id: meta.id,
          name: live?.name ?? meta.name,
          classId: live?.classId ?? meta.classId,
          level: live?.level ?? meta.level,
          gender: live?.gender ?? meta.gender,
          hair: live?.hair ?? meta.hair,
          direction: 'incoming',
        });
      } else {
        outgoing.push({
          id: meta.id,
          name: live?.name ?? meta.name,
          classId: live?.classId ?? meta.classId,
          level: live?.level ?? meta.level,
          gender: live?.gender ?? meta.gender,
          hair: live?.hair ?? meta.hair,
          direction: 'outgoing',
        });
      }
    }

    friends.sort((a, b) => Number(b.online) - Number(a.online) || b.level - a.level);
    return { friends, incoming, outgoing };
  } catch (error) {
    console.error('Database getSocialState failed:', error);
    return { friends: [], incoming: [], outgoing: [] };
  }
}

export async function areFriends(playerA: string, playerB: string): Promise<boolean> {
  if (!playerA || !playerB || playerA === playerB) return false;
  try {
    const rows = await db
      .select({ id: friendships.id })
      .from(friendships)
      .where(
        and(
          eq(friendships.status, 'accepted'),
          or(
            and(eq(friendships.requesterId, playerA), eq(friendships.addresseeId, playerB)),
            and(eq(friendships.requesterId, playerB), eq(friendships.addresseeId, playerA)),
          ),
        ),
      )
      .limit(1);
    return Boolean(rows[0]);
  } catch (error) {
    console.error('Database areFriends failed:', error);
    return false;
  }
}

export async function sendFriendRequest(
  fromId: string,
  toId: string,
): Promise<{ ok: true; autoAccepted: boolean } | { ok: false; message: string }> {
  if (!fromId || !toId || fromId === toId) {
    return { ok: false, message: 'Không thể tự kết bạn với chính mình.' };
  }
  try {
    const existing = await db
      .select()
      .from(friendships)
      .where(
        or(
          and(eq(friendships.requesterId, fromId), eq(friendships.addresseeId, toId)),
          and(eq(friendships.requesterId, toId), eq(friendships.addresseeId, fromId)),
        ),
      )
      .limit(1);

    if (existing[0]) {
      if (existing[0].status === 'accepted') {
        return { ok: false, message: 'Hai bạn đã là bạn bè.' };
      }
      if (existing[0].requesterId === toId) {
        await db
          .update(friendships)
          .set({ status: 'accepted', updatedAt: new Date() })
          .where(eq(friendships.id, existing[0].id));
        return { ok: true, autoAccepted: true };
      }
      return { ok: false, message: 'Bạn đã gửi lời mời kết bạn rồi.' };
    }

    await db.insert(friendships).values({
      requesterId: fromId,
      addresseeId: toId,
      status: 'pending',
    });
    return { ok: true, autoAccepted: false };
  } catch (error) {
    console.error('Database sendFriendRequest failed:', error);
    return { ok: false, message: 'Không thể gửi lời mời kết bạn lúc này.' };
  }
}

export async function respondFriendRequest(
  addresseeId: string,
  requesterId: string,
  accept: boolean,
): Promise<{ ok: boolean; message?: string }> {
  try {
    const rows = await db
      .select()
      .from(friendships)
      .where(
        and(
          eq(friendships.requesterId, requesterId),
          eq(friendships.addresseeId, addresseeId),
          eq(friendships.status, 'pending'),
        ),
      )
      .limit(1);
    if (!rows[0]) {
      return { ok: false, message: 'Không tìm thấy lời mời kết bạn.' };
    }
    if (accept) {
      await db
        .update(friendships)
        .set({ status: 'accepted', updatedAt: new Date() })
        .where(eq(friendships.id, rows[0].id));
    } else {
      await db.delete(friendships).where(eq(friendships.id, rows[0].id));
    }
    return { ok: true };
  } catch (error) {
    console.error('Database respondFriendRequest failed:', error);
    return { ok: false, message: 'Không thể xử lý lời mời kết bạn.' };
  }
}

export async function removeFriendship(playerA: string, playerB: string): Promise<boolean> {
  try {
    await db
      .delete(friendships)
      .where(
        or(
          and(eq(friendships.requesterId, playerA), eq(friendships.addresseeId, playerB)),
          and(eq(friendships.requesterId, playerB), eq(friendships.addresseeId, playerA)),
        ),
      );
    return true;
  } catch (error) {
    console.error('Database removeFriendship failed:', error);
    return false;
  }
}

export async function savePrivateMessage(
  senderId: string,
  receiverId: string,
  senderName: string,
  text: string,
): Promise<PrivateChatMessage> {
  const clean = text.trim().slice(0, 180);
  try {
    const [row] = await db
      .insert(privateMessages)
      .values({ senderId, receiverId, text: clean })
      .returning({ id: privateMessages.id, createdAt: privateMessages.createdAt });
    return {
      id: `pm_${row.id}`,
      senderId,
      receiverId,
      senderName,
      text: clean,
      timestamp: row.createdAt.getTime(),
    };
  } catch (error) {
    console.error('Database savePrivateMessage failed:', error);
    return {
      id: `pm_tmp_${Date.now()}`,
      senderId,
      receiverId,
      senderName,
      text: clean,
      timestamp: Date.now(),
    };
  }
}

export async function getPrivateChatHistory(
  playerA: string,
  playerB: string,
  limit = 50,
): Promise<PrivateChatMessage[]> {
  try {
    const rows = await db
      .select({
        id: privateMessages.id,
        senderId: privateMessages.senderId,
        receiverId: privateMessages.receiverId,
        text: privateMessages.text,
        createdAt: privateMessages.createdAt,
        senderName: players.name,
      })
      .from(privateMessages)
      .innerJoin(players, eq(privateMessages.senderId, players.id))
      .where(
        or(
          and(eq(privateMessages.senderId, playerA), eq(privateMessages.receiverId, playerB)),
          and(eq(privateMessages.senderId, playerB), eq(privateMessages.receiverId, playerA)),
        ),
      )
      .orderBy(desc(privateMessages.id))
      .limit(limit);

    return rows
      .reverse()
      .map((r) => ({
        id: `pm_${r.id}`,
        senderId: r.senderId,
        receiverId: r.receiverId,
        senderName: r.senderName,
        text: r.text,
        timestamp: r.createdAt.getTime(),
      }));
  } catch (error) {
    console.error('Database getPrivateChatHistory failed:', error);
    return [];
  }
}
