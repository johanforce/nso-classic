import {
  bigint,
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { ItemOption } from '../../shared/types.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('user'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const accounts = pgTable('accounts', {
  id: serial('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  passwordSalt: text('password_salt').notNull(),
  authProvider: text('auth_provider').notNull().default('local'), // 'local' | 'google'
  firebaseUid: text('firebase_uid')
    .unique()
    .references(() => users.uid, { onDelete: 'set null' }),
  email: text('email'),
  approvalStatus: text('approval_status').notNull().default('approved'), // 'pending' | 'approved' | 'rejected'
  approvedAt: timestamp('approved_at'),
  banned: boolean('banned').notNull().default(false),
  banReason: text('ban_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const players = pgTable('players', {
  id: text('id').primaryKey(),
  accountId: integer('account_id')
    .notNull()
    .unique()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  name: text('name').notNull().unique(),
  server: text('server').notNull().default('Làng Tone'),
  gender: integer('gender').notNull().default(1),
  hair: integer('hair').notNull().default(0),
  classId: integer('class_id').notNull().default(0),
  level: integer('level').notNull().default(1),
  mapId: integer('map_id').notNull().default(22),
  zoneId: integer('zone_id').notNull().default(0),
  savedMapId: integer('saved_map_id').notNull().default(22),
  x: doublePrecision('x').notNull().default(1836),
  y: doublePrecision('y').notNull().default(264),
  hp: integer('hp').notNull().default(260),
  maxHp: integer('max_hp').notNull().default(260),
  mp: integer('mp').notNull().default(160),
  maxMp: integer('max_mp').notNull().default(160),
  exp: bigint('exp', { mode: 'number' }).notNull().default(0),
  expToNext: bigint('exp_to_next', { mode: 'number' }).notNull().default(200),
  yen: bigint('yen', { mode: 'number' }).notNull().default(1500),
  xu: bigint('xu', { mode: 'number' }).notNull().default(5000),
  luong: bigint('luong', { mode: 'number' }).notNull().default(50),
  potentialPoints: integer('potential_points').notNull().default(5),
  skillPoints: integer('skill_points').notNull().default(1),
  str: integer('str').notNull().default(10),
  dex: integer('dex').notNull().default(10),
  vit: integer('vit').notNull().default(10),
  int: integer('int').notNull().default(10),
  atk: integer('atk').notNull().default(30),
  def: integer('def').notNull().default(12),
  crit: integer('crit').notNull().default(8),
  speed: integer('speed').notNull().default(170),
  hotbarJson: jsonb('hotbar_json').$type<Array<number | null>>().notNull().default([0, null, null, null, null]),
  pkKills: integer('pk_kills').notNull().default(0),
  pkPoints: integer('pk_points').notNull().default(0),
  pkMobProgress: integer('pk_mob_progress').notNull().default(0),
  mobsKilled: integer('mobs_killed').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const playerItems = pgTable('player_items', {
  uid: text('uid').primaryKey(),
  playerId: text('player_id')
    .notNull()
    .references(() => players.id, { onDelete: 'cascade' }),
  location: text('location').notNull(), // 'bag' | 'equipment'
  slotKey: text('slot_key'), // '0'..'9' when equipped
  templateId: integer('template_id').notNull(),
  quantity: integer('quantity').notNull().default(1),
  upgrade: integer('upgrade').notNull().default(0),
  sys: integer('sys').notNull().default(0),
  isLock: boolean('is_lock').notNull().default(false),
  optionsJson: jsonb('options_json').$type<ItemOption[]>().notNull().default([]),
  position: integer('position').notNull().default(0),
});

export const playerSkills = pgTable(
  'player_skills',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    templateId: integer('template_id').notNull(),
    point: integer('point').notNull().default(0),
  },
  (table) => [uniqueIndex('player_skills_player_template_idx').on(table.playerId, table.templateId)],
);

export const playerTasks = pgTable('player_tasks', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  taskId: integer('task_id').notNull().default(0),
  step: integer('step').notNull().default(0),
  count: integer('count').notNull().default(0),
  completedIdsJson: jsonb('completed_ids_json').$type<number[]>().notNull().default([]),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  accountId: integer('account_id')
    .notNull()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  playerId: text('player_id')
    .notNull()
    .references(() => players.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
});

export const adminConfig = pgTable('admin_config', {
  key: text('key').primaryKey(),
  passwordHash: text('password_hash').notNull(),
  passwordSalt: text('password_salt').notNull(),
  claimedAt: timestamp('claimed_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminSessions = pgTable('admin_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  adminEmail: text('admin_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
});

export const adminAuditLogs = pgTable('admin_audit_logs', {
  id: serial('id').primaryKey(),
  actor: text('actor').notNull(),
  action: text('action').notNull(),
  targetPlayerId: text('target_player_id'),
  targetName: text('target_name'),
  detailsJson: jsonb('details_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const friendships = pgTable(
  'friendships',
  {
    id: serial('id').primaryKey(),
    requesterId: text('requester_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    addresseeId: text('addressee_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'), // 'pending' | 'accepted'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('friendships_pair_idx').on(table.requesterId, table.addresseeId)],
);

export const privateMessages = pgTable('private_messages', {
  id: serial('id').primaryKey(),
  senderId: text('sender_id')
    .notNull()
    .references(() => players.id, { onDelete: 'cascade' }),
  receiverId: text('receiver_id')
    .notNull()
    .references(() => players.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
