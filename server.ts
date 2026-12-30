import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  deleteAccountByUsername,
  findAccountPlayerById,
  flushAllPendingSaves,
  getPlayerForSession,
  getRegisteredCount,
  getSession,
  getTopPlayers,
  isAccountActiveByPlayerId,
  listAllAccountsWithOnline,
  loginAccount,
  loginOrCreateGoogleAccount,
  logoutSession,
  persistPlayerSnapshot,
  registerAccount,
  setAccountApprovalByPlayerId,
  setAccountBannedByPlayerId,
  validateSessionDetailed,
} from './server/accounts.ts';
import {
  changeAdminPassword,
  claimInitialAdminPassword,
  getAdminAuthStatus,
  getRecentAdminAuditLogs,
  loginAdmin,
  logoutAdminToken,
  recordAdminAudit,
  verifyAdminToken,
} from './server/adminAuth.ts';
import { getGameCatalog, getMap, recomputePlayerStats } from './server/gameData.ts';
import {
  adminBroadcast,
  adminKickPlayer,
  adminRespawnAllMobs,
  adminSyncLivePlayer,
  adminTeleportPlayer,
  getActiveZonesSummary,
  getLivePlayerCount,
  getOnlinePlayersSnapshot,
  handleClientMessage,
  registerClient,
  unregisterClient,
} from './server/world.ts';
import { requireFirebaseAuth, type AuthRequest } from './src/middleware/auth.ts';
import type { PrivatePlayerData } from './shared/types.ts';

const PORT = Number(process.env.PORT || 3000);
const SERVER_STARTED_AT = Date.now();

interface AdminRequest extends express.Request {
  adminActor?: string;
}

function readBearerToken(req: express.Request): string {
  const authHeader = req.headers.authorization ?? '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

function clampInt(raw: unknown, min: number, max: number): number {
  const n = Math.trunc(Number(raw));
  if (!Number.isFinite(n)) return 0;
  return Math.max(min, Math.min(max, n));
}

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '128kb' }));

  // Auth routes (Cloud SQL PostgreSQL + Firebase Auth)
  app.post('/api/auth/register', async (req, res) => {
    try {
      const body = req.body ?? {};
      const result = await registerAccount({
        username: String(body.username ?? ''),
        password: String(body.password ?? ''),
        charName: String(body.charName ?? ''),
        gender: Number(body.gender ?? 1),
        hair: Number(body.hair ?? 0),
        server: 'Làng Tone',
      });
      if (!result.ok) {
        res.status(400).json({ error: result.message });
        return;
      }
      res.status(202).json({ pendingApproval: result.pendingApproval, message: result.message });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({ error: 'Không thể tạo tài khoản lúc này. Vui lòng thử lại.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const body = req.body ?? {};
      const result = await loginAccount({
        username: String(body.username ?? ''),
        password: String(body.password ?? ''),
      });
      if (!result.ok) {
        res.status(401).json({ error: result.message });
        return;
      }
      res.json({ token: result.token, player: result.player });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Không thể đăng nhập lúc này. Vui lòng thử lại.' });
    }
  });

  app.post('/api/auth/google', requireFirebaseAuth, async (req: AuthRequest, res) => {
    try {
      const decoded = req.user!;
      const body = req.body ?? {};
      const result = await loginOrCreateGoogleAccount({
        firebaseUid: decoded.uid,
        email: decoded.email ?? `${decoded.uid}@firebase.local`,
        displayName: typeof body.charName === 'string' && body.charName.trim()
          ? body.charName.trim()
          : decoded.name ?? null,
        gender: Number(body.gender ?? 1),
        hair: Number(body.hair ?? 0),
      });
      if (!result.ok) {
        res.status(403).json({ error: result.message });
        return;
      }
      if (result.pendingApproval) {
        res.status(202).json({ pendingApproval: true, message: result.message });
        return;
      }
      res.json({ token: result.token, player: result.player });
    } catch (error) {
      console.error('Google login error:', error);
      res.status(500).json({ error: 'Không thể đăng nhập bằng Google lúc này.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    try {
      const token = readBearerToken(req);
      const session = await logoutSession(token);
      if (session) {
        adminKickPlayer(session.playerId, 'Bạn đã đăng xuất.');
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Logout error:', error);
      res.status(500).json({ error: 'Lỗi đăng xuất.' });
    }
  });

  app.get('/api/auth/me', async (req, res) => {
    try {
      const token = readBearerToken(req);
      const session = await getSession(token);
      if (!session) {
        res.status(401).json({ error: 'Chưa đăng nhập' });
        return;
      }
      const player = await getPlayerForSession(session);
      if (!player) {
        res.status(404).json({ error: 'Không tìm thấy nhân vật' });
        return;
      }
      res.json({ player });
    } catch (error) {
      console.error('Auth me error:', error);
      res.status(500).json({ error: 'Không thể tải thông tin nhân vật.' });
    }
  });

  // Public game catalog & map APIs
  const catalogCache = getGameCatalog();
  app.get('/api/game/catalog', (_req, res) => {
    res.json(catalogCache);
  });

  app.get('/api/game/map/:id', (req, res) => {
    const mapId = Number(req.params.id);
    const mp = getMap(mapId);
    if (!mp) {
      res.status(404).json({ error: 'Map not found' });
      return;
    }
    res.json(mp);
  });

  app.get('/api/game/leaderboard', async (_req, res) => {
    try {
      const live = Array.from(getOnlinePlayersSnapshot().values());
      const entries = await getTopPlayers(live);
      res.json({ entries, online: getLivePlayerCount() });
    } catch (error) {
      console.error('Leaderboard error:', error);
      res.status(500).json({ error: 'Không thể tải bảng xếp hạng.' });
    }
  });

  // Admin auth & protected dashboard APIs
  const requireAdmin: express.RequestHandler = async (req: AdminRequest, res, next) => {
    const token = readBearerToken(req);
    const check = await verifyAdminToken(token);
    if (!check.ok) {
      res.status(401).json({ error: 'Chưa xác thực quyền quản trị.' });
      return;
    }
    req.adminActor = check.actor;
    next();
  };

  app.get('/api/admin/status', async (_req, res) => {
    try {
      res.json(await getAdminAuthStatus());
    } catch (error) {
      console.error('Admin status error:', error);
      res.status(500).json({ error: 'Không thể kiểm tra trạng thái quản trị.' });
    }
  });

  app.post('/api/admin/setup', async (req, res) => {
    try {
      const password = String(req.body?.password ?? '');
      const result = await claimInitialAdminPassword(password);
      if (!result.ok) {
        res.status(result.status).json({ error: result.message });
        return;
      }
      res.json({ token: result.token });
    } catch (error) {
      console.error('Admin setup error:', error);
      res.status(500).json({ error: 'Không thể thiết lập mật khẩu quản trị.' });
    }
  });

  app.post('/api/admin/login', async (req, res) => {
    try {
      const password = String(req.body?.password ?? '');
      const result = await loginAdmin(password);
      if (!result.ok) {
        res.status(401).json({ error: result.message });
        return;
      }
      res.json({ token: result.token });
    } catch (error) {
      console.error('Admin login error:', error);
      res.status(500).json({ error: 'Không thể đăng nhập quản trị.' });
    }
  });

  app.post('/api/admin/logout', async (req, res) => {
    await logoutAdminToken(readBearerToken(req));
    res.json({ ok: true });
  });

  app.post('/api/admin/change-password', requireAdmin, async (req: AdminRequest, res) => {
    try {
      const currentPassword = String(req.body?.currentPassword ?? '');
      const newPassword = String(req.body?.newPassword ?? '');
      const result = await changeAdminPassword({
        currentPassword,
        newPassword,
        actor: req.adminActor || 'admin',
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.message });
        return;
      }
      res.json({ ok: true, token: result.token });
    } catch (error) {
      console.error('Admin change password error:', error);
      res.status(500).json({ error: 'Không thể cập nhật mật khẩu quản trị.' });
    }
  });

  app.get('/api/admin/overview', requireAdmin, async (_req, res) => {
    try {
      const onlineMap = getOnlinePlayersSnapshot();
      const zoneList = getActiveZonesSummary();
      const [accountRows, registeredCount, auditLogs] = await Promise.all([
        listAllAccountsWithOnline(onlineMap),
        getRegisteredCount(),
        getRecentAdminAuditLogs(50),
      ]);
      const pendingCount = accountRows.filter((a) => a.approvalStatus === 'pending').length;
      res.json({
        serverName: 'Làng Tone',
        uptimeSec: Math.floor((Date.now() - SERVER_STARTED_AT) / 1000),
        memoryMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
        onlineCount: onlineMap.size,
        registeredCount,
        pendingCount,
        activeZonesCount: zoneList.filter((z) => z.players > 0).length,
        totalMaps: catalogCache.mapsMeta.length,
        totalItems: Object.keys(catalogCache.items).length,
        totalSkills: Object.keys(catalogCache.skills).length,
        zones: zoneList,
        accounts: accountRows,
        auditLogs,
      });
    } catch (error) {
      console.error('Admin overview error:', error);
      res.status(500).json({ error: 'Không thể tải dữ liệu quản trị từ cơ sở dữ liệu.' });
    }
  });

  app.post('/api/admin/broadcast', requireAdmin, async (req: AdminRequest, res) => {
    const text = String(req.body?.text ?? '').trim();
    if (!text) {
      res.status(400).json({ error: 'Nội dung thông báo không được trống.' });
      return;
    }
    const recipients = adminBroadcast(text);
    await recordAdminAudit({
      actor: req.adminActor || 'admin',
      action: 'broadcast',
      details: { text: text.slice(0, 120), recipients },
    });
    res.json({ ok: true, recipients });
  });

  app.post('/api/admin/mobs/respawn', requireAdmin, async (req: AdminRequest, res) => {
    const revived = adminRespawnAllMobs();
    await recordAdminAudit({
      actor: req.adminActor || 'admin',
      action: 'respawn_mobs',
      details: { revived },
    });
    res.json({ ok: true, revived });
  });

  app.post('/api/admin/players/:id/grant', requireAdmin, async (req: AdminRequest, res) => {
    try {
      const playerId = String(req.params.id ?? '');
      const body = req.body ?? {};
      const addYen = clampInt(body.yen ?? 0, -100_000_000, 100_000_000);
      const addXu = clampInt(body.xu ?? 0, -100_000_000, 100_000_000);
      const addLuong = clampInt(body.luong ?? 0, -1_000_000, 1_000_000);
      const addLevel = clampInt(body.level ?? 0, -10, 50);
      const addPotential = clampInt(body.potentialPoints ?? 0, -1000, 5000);
      const addSkillPoints = clampInt(body.skillPoints ?? 0, -200, 500);
      const addStr = clampInt(body.str ?? 0, -1000, 5000);
      const addDex = clampInt(body.dex ?? 0, -1000, 5000);
      const addVit = clampInt(body.vit ?? 0, -1000, 5000);
      const addInt = clampInt(body.int ?? 0, -1000, 5000);
      const healFull = Boolean(body.heal);

      const mutate = (p: PrivatePlayerData) => {
        if (addYen !== 0) p.yen = Math.max(0, p.yen + addYen);
        if (addXu !== 0) p.xu = Math.max(0, p.xu + addXu);
        if (addLuong !== 0) p.luong = Math.max(0, p.luong + addLuong);
        if (addLevel !== 0) {
          const nextLevel = Math.max(1, Math.min(120, p.level + addLevel));
          const delta = nextLevel - p.level;
          p.level = nextLevel;
          if (delta > 0) {
            p.potentialPoints += delta * 5;
            p.skillPoints += delta;
          }
        }
        if (addPotential !== 0) p.potentialPoints = Math.max(0, p.potentialPoints + addPotential);
        if (addSkillPoints !== 0) p.skillPoints = Math.max(0, p.skillPoints + addSkillPoints);
        if (addStr !== 0) p.str = Math.max(1, p.str + addStr);
        if (addDex !== 0) p.dex = Math.max(1, p.dex + addDex);
        if (addVit !== 0) p.vit = Math.max(1, p.vit + addVit);
        if (addInt !== 0) p.int = Math.max(1, p.int + addInt);
        recomputePlayerStats(p);
        if (healFull) {
          p.hp = p.maxHp;
          p.mp = p.maxMp;
        }
      };

      const serialize = (p: PrivatePlayerData) => ({
        id: p.id,
        name: p.name,
        level: p.level,
        yen: p.yen,
        xu: p.xu,
        luong: p.luong,
        str: p.str,
        dex: p.dex,
        vit: p.vit,
        int: p.int,
        potentialPoints: p.potentialPoints,
        skillPoints: p.skillPoints,
      });

      const auditDetails = {
        yen: addYen,
        xu: addXu,
        luong: addLuong,
        level: addLevel,
        potentialPoints: addPotential,
        skillPoints: addSkillPoints,
        str: addStr,
        dex: addDex,
        vit: addVit,
        int: addInt,
        heal: healFull,
      };

      const liveUpdated = await adminSyncLivePlayer(playerId, mutate);
      if (liveUpdated) {
        await recordAdminAudit({
          actor: req.adminActor || 'admin',
          action: 'grant',
          targetPlayerId: liveUpdated.id,
          targetName: liveUpdated.name,
          details: { ...auditDetails, online: true, persisted: true },
        });
        res.json({ ok: true, online: true, persisted: true, player: serialize(liveUpdated) });
        return;
      }

      const found = await findAccountPlayerById(playerId);
      if (!found) {
        res.status(404).json({ error: 'Không tìm thấy nhân vật.' });
        return;
      }
      mutate(found.player);
      await persistPlayerSnapshot(found.player, true);
      await recordAdminAudit({
        actor: req.adminActor || 'admin',
        action: 'grant',
        targetPlayerId: found.player.id,
        targetName: found.player.name,
        details: { ...auditDetails, online: false, persisted: true },
      });
      res.json({ ok: true, online: false, persisted: true, player: serialize(found.player) });
    } catch (error) {
      console.error('Admin grant error:', error);
      res.status(500).json({ error: 'Không thể lưu thay đổi chỉ số vào cơ sở dữ liệu.' });
    }
  });

  app.post('/api/admin/players/:id/kick', requireAdmin, async (req: AdminRequest, res) => {
    const playerId = String(req.params.id ?? '');
    const ok = adminKickPlayer(playerId);
    if (!ok) {
      res.status(404).json({ error: 'Người chơi hiện không online.' });
      return;
    }
    await recordAdminAudit({
      actor: req.adminActor || 'admin',
      action: 'kick',
      targetPlayerId: playerId,
    });
    res.json({ ok: true });
  });

  app.post('/api/admin/players/:id/approval', requireAdmin, async (req: AdminRequest, res) => {
    try {
      const playerId = String(req.params.id ?? '');
      const status = req.body?.status === 'rejected' ? 'rejected' : req.body?.status === 'approved' ? 'approved' : null;
      if (!status) {
        res.status(400).json({ error: 'Trạng thái duyệt không hợp lệ.' });
        return;
      }
      const result = await setAccountApprovalByPlayerId(playerId, status);
      if (!result.ok) {
        res.status(404).json({ error: result.message });
        return;
      }
      if (status === 'rejected') {
        adminKickPlayer(playerId, 'Tài khoản của bạn chưa được xét duyệt hoặc đã bị từ chối.');
      }
      await recordAdminAudit({
        actor: req.adminActor || 'admin',
        action: status === 'approved' ? 'approve' : 'reject',
        targetPlayerId: playerId,
        targetName: result.name,
        details: { username: result.username, status },
      });
      res.json({ ok: true, status, username: result.username, name: result.name });
    } catch (error) {
      console.error('Admin approval error:', error);
      res.status(500).json({ error: 'Không thể cập nhật trạng thái xét duyệt.' });
    }
  });

  app.post('/api/admin/players/:id/ban', requireAdmin, async (req: AdminRequest, res) => {
    try {
      const playerId = String(req.params.id ?? '');
      const banned = Boolean(req.body?.banned);
      const result = await setAccountBannedByPlayerId(playerId, banned);
      if (!result.ok) {
        res.status(400).json({ error: result.message });
        return;
      }
      if (banned) {
        adminKickPlayer(playerId, 'Tài khoản của bạn đã bị khóa bởi quản trị viên.');
      }
      await recordAdminAudit({
        actor: req.adminActor || 'admin',
        action: banned ? 'ban' : 'unban',
        targetPlayerId: playerId,
        targetName: result.name,
        details: { username: result.username },
      });
      res.json({ ok: true, banned, username: result.username, name: result.name });
    } catch (error) {
      console.error('Admin ban error:', error);
      res.status(500).json({ error: 'Không thể cập nhật trạng thái khóa tài khoản.' });
    }
  });

  app.post('/api/admin/players/:id/teleport', requireAdmin, async (req: AdminRequest, res) => {
    const playerId = String(req.params.id ?? '');
    const mapId = clampInt(req.body?.mapId, 0, 999);
    const ok = adminTeleportPlayer(playerId, mapId);
    if (!ok) {
      res.status(400).json({ error: 'Người chơi không online hoặc bản đồ không hợp lệ.' });
      return;
    }
    await recordAdminAudit({
      actor: req.adminActor || 'admin',
      action: 'teleport',
      targetPlayerId: playerId,
      details: { mapId, mapName: getMap(mapId)?.name ?? null },
    });
    res.json({ ok: true });
  });

  app.delete('/api/admin/accounts/:username', requireAdmin, async (req: AdminRequest, res) => {
    try {
      const username = String(req.params.username ?? '');
      const result = await deleteAccountByUsername(username);
      if (!result.ok) {
        res.status(404).json({ error: result.message });
        return;
      }
      adminKickPlayer(result.playerId, 'Tài khoản của bạn đã bị xóa bởi quản trị viên.');
      await recordAdminAudit({
        actor: req.adminActor || 'admin',
        action: 'delete',
        targetPlayerId: result.playerId,
        targetName: result.name,
        details: { username },
      });
      res.json({ ok: true, name: result.name });
    } catch (error) {
      console.error('Admin delete account error:', error);
      res.status(500).json({ error: 'Không thể xóa tài khoản.' });
    }
  });

  // Serve Vite in dev or built dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // Real-time WebSocket game server on /ws
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws) => {
    let authedPlayerId: string | null = null;

    ws.on('message', async (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf-8');
      if (!authedPlayerId) {
        try {
          const parsed = JSON.parse(text) as { type?: string; token?: string };
          if (parsed.type === 'auth' && typeof parsed.token === 'string') {
            const validation = await validateSessionDetailed(parsed.token);
            if (validation.status === 'db_error') {
              ws.send(JSON.stringify({ type: 'toast', tone: 'warn', text: 'Máy chủ đang bận, đang tự kết nối lại...' }));
              ws.close(1011, 'Transient DB error');
              return;
            }
            if (validation.status === 'invalid') {
              ws.send(JSON.stringify({ type: 'auth:error', message: 'Phiên đăng nhập không hợp lệ, chưa được duyệt hoặc đã bị khóa.' }));
              ws.close();
              return;
            }
            const player = await getPlayerForSession(validation.session);
            if (!player || !(await isAccountActiveByPlayerId(player.id))) {
              ws.send(JSON.stringify({ type: 'auth:error', message: 'Phiên đăng nhập không hợp lệ, chưa được duyệt hoặc đã bị khóa.' }));
              ws.close();
              return;
            }
            authedPlayerId = player.id;
            registerClient(ws, player);
          }
        } catch (err) {
          console.error('WS auth error:', err);
          ws.send(JSON.stringify({ type: 'toast', tone: 'warn', text: 'Kết nối xác thực tạm lỗi, đang thử lại...' }));
          ws.close(1011, 'Transient auth error');
        }
        return;
      }

      handleClientMessage(authedPlayerId, text);
    });

    ws.on('close', () => {
      if (authedPlayerId) {
        unregisterClient(authedPlayerId, ws);
      }
    });
  });

  // Flush pending DB writes gracefully on shutdown
  const shutdown = async () => {
    await flushAllPendingSaves();
    process.exit(0);
  };
  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Ninja School Online server listening on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
