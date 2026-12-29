import crypto from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { AdminAuditLogRow } from '../shared/types.ts';
import { db } from '../src/db/index.ts';
import { adminAuditLogs, adminConfig, adminSessions } from '../src/db/schema.ts';

const CONFIG_KEY = 'primary';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function getEnvPassword(): string {
  return (process.env.ADMIN_PASSWORD ?? '').trim();
}

function hashSecret(password: string, salt?: string): { hash: string; salt: string } {
  const realSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, realSalt, 64).toString('hex');
  return { hash: derived, salt: realSalt };
}

function verifyHash(password: string, expectedHash: string, salt: string): boolean {
  const { hash } = hashSecret(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function createAdminToken(adminEmail?: string | null): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(adminSessions).values({
    tokenHash,
    adminEmail: adminEmail ?? null,
    expiresAt,
  });
  return token;
}

async function ensureAdminConfigRow(): Promise<typeof adminConfig.$inferSelect | null> {
  const [existing] = await db
    .select()
    .from(adminConfig)
    .where(eq(adminConfig.key, CONFIG_KEY))
    .limit(1);
  if (existing) {
    return existing;
  }

  const envPass = getEnvPassword();
  if (envPass.length > 0) {
    const { hash, salt } = hashSecret(envPass);
    await db
      .insert(adminConfig)
      .values({
        key: CONFIG_KEY,
        passwordHash: hash,
        passwordSalt: salt,
      })
      .onConflictDoNothing({ target: adminConfig.key });

    const [seeded] = await db
      .select()
      .from(adminConfig)
      .where(eq(adminConfig.key, CONFIG_KEY))
      .limit(1);
    return seeded ?? null;
  }

  return null;
}

export async function getAdminAuthStatus(): Promise<{ configured: boolean; source: 'database' | 'unclaimed' }> {
  try {
    const row = await ensureAdminConfigRow();
    if (row) {
      return { configured: true, source: 'database' };
    }
    return { configured: false, source: 'unclaimed' };
  } catch (error) {
    console.error('Database getAdminAuthStatus failed:', error);
    throw new Error('Không thể kiểm tra cấu hình quản trị.', { cause: error });
  }
}

export async function claimInitialAdminPassword(
  password: string,
): Promise<{ ok: true; token: string } | { ok: false; status: number; message: string }> {
  if (typeof password !== 'string' || password.length < 6 || password.length > 64) {
    return { ok: false, status: 400, message: 'Mật khẩu quản trị cần từ 6 đến 64 ký tự.' };
  }
  try {
    const existing = await ensureAdminConfigRow();
    if (existing) {
      return { ok: false, status: 409, message: 'Mật khẩu quản trị đã được thiết lập trong cơ sở dữ liệu.' };
    }
    const { hash, salt } = hashSecret(password);
    const inserted = await db
      .insert(adminConfig)
      .values({
        key: CONFIG_KEY,
        passwordHash: hash,
        passwordSalt: salt,
      })
      .onConflictDoNothing({ target: adminConfig.key })
      .returning({ key: adminConfig.key });

    if (inserted.length === 0) {
      return { ok: false, status: 409, message: 'Mật khẩu quản trị đã được thiết lập.' };
    }
    await recordAdminAudit({
      actor: 'admin',
      action: 'admin_setup',
      details: { message: 'Thiết lập mật khẩu quản trị lưu vào cơ sở dữ liệu' },
    });
    return { ok: true, token: await createAdminToken('admin') };
  } catch (error) {
    console.error('Database claimInitialAdminPassword failed:', error);
    throw new Error('Không thể lưu mật khẩu quản trị.', { cause: error });
  }
}

export async function loginAdmin(password: string): Promise<{ ok: true; token: string } | { ok: false; message: string }> {
  if (typeof password !== 'string' || password.length === 0) {
    return { ok: false, message: 'Vui lòng nhập mật khẩu quản trị.' };
  }
  try {
    const row = await ensureAdminConfigRow();
    const valid = row ? verifyHash(password, row.passwordHash, row.passwordSalt) : false;
    if (!valid) {
      return { ok: false, message: 'Mật khẩu quản trị không đúng.' };
    }
    return { ok: true, token: await createAdminToken('admin') };
  } catch (error) {
    console.error('Database loginAdmin failed:', error);
    throw new Error('Không thể xác thực quản trị viên.', { cause: error });
  }
}

export async function changeAdminPassword(params: {
  currentPassword: string;
  newPassword: string;
  actor?: string;
}): Promise<{ ok: true; token: string } | { ok: false; status: number; message: string }> {
  if (typeof params.currentPassword !== 'string' || params.currentPassword.length === 0) {
    return { ok: false, status: 400, message: 'Vui lòng nhập mật khẩu hiện tại.' };
  }
  if (typeof params.newPassword !== 'string' || params.newPassword.length < 6 || params.newPassword.length > 64) {
    return { ok: false, status: 400, message: 'Mật khẩu quản trị mới cần từ 6 đến 64 ký tự.' };
  }
  try {
    const row = await ensureAdminConfigRow();
    if (!row || !verifyHash(params.currentPassword, row.passwordHash, row.passwordSalt)) {
      return { ok: false, status: 401, message: 'Mật khẩu quản trị hiện tại không đúng.' };
    }

    const { hash, salt } = hashSecret(params.newPassword);
    await db
      .update(adminConfig)
      .set({
        passwordHash: hash,
        passwordSalt: salt,
        updatedAt: new Date(),
      })
      .where(eq(adminConfig.key, CONFIG_KEY));

    // Invalidate prior admin sessions so stale tokens cannot remain active after password rotation
    await db.delete(adminSessions);

    await recordAdminAudit({
      actor: params.actor || 'admin',
      action: 'admin_password_change',
      details: { message: 'Đổi mật khẩu quản trị lưu trong cơ sở dữ liệu' },
    });

    return { ok: true, token: await createAdminToken(params.actor || 'admin') };
  } catch (error) {
    console.error('Database changeAdminPassword failed:', error);
    throw new Error('Không thể cập nhật mật khẩu quản trị.', { cause: error });
  }
}

export async function verifyAdminToken(token: string | null | undefined): Promise<{ ok: boolean; actor: string }> {
  if (!token || typeof token !== 'string') return { ok: false, actor: '' };
  const tokenHash = sha256Hex(token);
  try {
    const [session] = await db
      .select()
      .from(adminSessions)
      .where(eq(adminSessions.tokenHash, tokenHash))
      .limit(1);
    if (!session) return { ok: false, actor: '' };
    if (session.expiresAt.getTime() < Date.now()) {
      await db.delete(adminSessions).where(eq(adminSessions.tokenHash, tokenHash));
      return { ok: false, actor: '' };
    }
    return { ok: true, actor: session.adminEmail || 'admin' };
  } catch (error) {
    console.error('Database verifyAdminToken failed:', error);
    return { ok: false, actor: '' };
  }
}

export async function logoutAdminToken(token: string | null | undefined): Promise<void> {
  if (!token) return;
  try {
    await db.delete(adminSessions).where(eq(adminSessions.tokenHash, sha256Hex(token)));
  } catch (error) {
    console.error('Database logoutAdminToken failed:', error);
  }
}

export async function recordAdminAudit(entry: {
  actor: string;
  action: string;
  targetPlayerId?: string | null;
  targetName?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(adminAuditLogs).values({
      actor: entry.actor || 'admin',
      action: entry.action,
      targetPlayerId: entry.targetPlayerId ?? null,
      targetName: entry.targetName ?? null,
      detailsJson: entry.details ?? {},
    });
  } catch (error) {
    console.error('Database recordAdminAudit failed:', error);
  }
}

export async function getRecentAdminAuditLogs(limit = 50): Promise<AdminAuditLogRow[]> {
  try {
    const rows = await db
      .select()
      .from(adminAuditLogs)
      .orderBy(desc(adminAuditLogs.createdAt), desc(adminAuditLogs.id))
      .limit(Math.max(1, Math.min(200, limit)));
    return rows.map((r) => ({
      id: r.id,
      actor: r.actor,
      action: r.action,
      targetPlayerId: r.targetPlayerId,
      targetName: r.targetName,
      details: (r.detailsJson ?? {}) as Record<string, unknown>,
      createdAt: r.createdAt.getTime(),
    }));
  } catch (error) {
    console.error('Database getRecentAdminAuditLogs failed:', error);
    return [];
  }
}
