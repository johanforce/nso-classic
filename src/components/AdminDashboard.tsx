import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Check,
  HeartPulse,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Unlock,
  UserX,
  Users,
  X,
} from 'lucide-react';
import type { AdminAccountRow, AdminOverviewPayload, GameCatalog } from '../../shared/types.ts';
import { getClassName } from '../game/assets.ts';

interface AdminDashboardProps {
  catalog: GameCatalog | null;
  adminToken: string | null;
  onAdminTokenChange: (token: string | null) => void;
  onClose: () => void;
}

type AdminTab = 'overview' | 'players' | 'zones' | 'audit';

const AUDIT_LABELS: Record<string, string> = {
  grant: 'Cộng chỉ số',
  approve: 'Duyệt tài khoản',
  reject: 'Từ chối tài khoản',
  ban: 'Khóa tài khoản',
  unban: 'Mở khóa',
  delete: 'Xóa tài khoản',
  kick: 'Ngắt kết nối',
  teleport: 'Dịch chuyển',
  broadcast: 'Phát thông báo',
  respawn_mobs: 'Hồi sinh quái',
  admin_setup: 'Thiết lập quản trị',
  admin_password_change: 'Đổi mật khẩu admin',
};

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}g ${m}p`;
  if (m > 0) return `${m}p ${s}s`;
  return `${s}s`;
}

export default function AdminDashboard({
  catalog,
  adminToken,
  onAdminTokenChange,
  onClose,
}: AdminDashboardProps) {
  const [authSource, setAuthSource] = useState<'database' | 'unclaimed' | 'loading'>('loading');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [onlyPending, setOnlyPending] = useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [currentAdminPass, setCurrentAdminPass] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [confirmNewAdminPass, setConfirmNewAdminPass] = useState('');
  const [grantTarget, setGrantTarget] = useState<AdminAccountRow | null>(null);
  const [grantYen, setGrantYen] = useState('10000');
  const [grantXu, setGrantXu] = useState('0');
  const [grantLuong, setGrantLuong] = useState('0');
  const [grantLevel, setGrantLevel] = useState('0');
  const [grantPotential, setGrantPotential] = useState('0');
  const [grantSkillPts, setGrantSkillPts] = useState('0');
  const [grantStr, setGrantStr] = useState('0');
  const [grantDex, setGrantDex] = useState('0');
  const [grantVit, setGrantVit] = useState('0');
  const [grantInt, setGrantInt] = useState('0');
  const [teleportMapId, setTeleportMapId] = useState('22');
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<string | null>(null);

  const flash = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    setStatusMsg({ text, tone });
    setTimeout(() => {
      setStatusMsg((cur) => (cur?.text === text ? null : cur));
    }, 3500);
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/status');
      const data = await r.json();
      setAuthSource(data.source ?? 'unclaimed');
    } catch {
      setAuthError('Không thể kiểm tra trạng thái quản trị.');
      setAuthSource('unclaimed');
    }
  }, []);

  const fetchOverview = useCallback(async (tok: string) => {
    setBusy(true);
    try {
      const r = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (r.status === 401) {
        onAdminTokenChange(null);
        setOverview(null);
        return;
      }
      const data = await r.json();
      if (!r.ok) {
        flash(data.error || 'Không thể tải dữ liệu.', 'err');
        return;
      }
      setOverview(data as AdminOverviewPayload);
    } catch {
      flash('Lỗi kết nối máy chủ.', 'err');
    } finally {
      setBusy(false);
    }
  }, [flash, onAdminTokenChange]);

  useEffect(() => {
    if (!adminToken) {
      loadStatus();
    } else {
      fetchOverview(adminToken);
    }
  }, [adminToken, fetchOverview, loadStatus]);

  async function handleSetup(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    if (password.length < 6) {
      setAuthError('Mật khẩu cần tối thiểu 6 ký tự.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('Xác nhận mật khẩu chưa khớp.');
      return;
    }
    setAuthBusy(true);
    try {
      const r = await fetch('/api/admin/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await r.json();
      if (!r.ok) {
        setAuthError(data.error || 'Không thể thiết lập mật khẩu.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setAuthSource('database');
      onAdminTokenChange(data.token);
    } catch {
      setAuthError('Không thể kết nối máy chủ.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const r = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await r.json();
      if (!r.ok) {
        setAuthError(data.error || 'Mật khẩu không đúng.');
        return;
      }
      setPassword('');
      onAdminTokenChange(data.token);
    } catch {
      setAuthError('Không thể kết nối máy chủ.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleAdminLogout() {
    if (adminToken) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
    }
    setOverview(null);
    onAdminTokenChange(null);
  }

  async function adminPost(url: string, body: Record<string, unknown> = {}, method: 'POST' | 'DELETE' = 'POST') {
    if (!adminToken) return null;
    try {
      const r = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: method === 'POST' ? JSON.stringify(body) : undefined,
      });
      if (r.status === 401) {
        onAdminTokenChange(null);
        return null;
      }
      const data = await r.json();
      if (!r.ok) {
        flash(data.error || 'Thao tác thất bại.', 'err');
        return null;
      }
      return data;
    } catch {
      flash('Lỗi kết nối máy chủ.', 'err');
      return null;
    }
  }

  async function submitBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (!broadcastText.trim()) return;
    const res = await adminPost('/api/admin/broadcast', { text: broadcastText.trim() });
    if (res) {
      setBroadcastText('');
      flash(`Đã gửi thông báo tới ${res.recipients ?? 0} người chơi online.`);
    }
  }

  async function handleRespawnMobs() {
    const res = await adminPost('/api/admin/mobs/respawn');
    if (res) {
      flash(`Đã hồi sinh ${res.revived ?? 0} quái vật.`);
      if (adminToken) fetchOverview(adminToken);
    }
  }

  async function handleGrantSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!grantTarget) return;
    const res = await adminPost(`/api/admin/players/${encodeURIComponent(grantTarget.playerId)}/grant`, {
      yen: Number(grantYen) || 0,
      xu: Number(grantXu) || 0,
      luong: Number(grantLuong) || 0,
      level: Number(grantLevel) || 0,
      potentialPoints: Number(grantPotential) || 0,
      skillPoints: Number(grantSkillPts) || 0,
      str: Number(grantStr) || 0,
      dex: Number(grantDex) || 0,
      vit: Number(grantVit) || 0,
      int: Number(grantInt) || 0,
      heal: true,
    });
    if (res) {
      flash(`Đã cộng và lưu vĩnh viễn vào cơ sở dữ liệu cho ${grantTarget.name}.`);
      setGrantTarget(null);
      setGrantYen('0');
      setGrantXu('0');
      setGrantLuong('0');
      setGrantLevel('0');
      setGrantPotential('0');
      setGrantSkillPts('0');
      setGrantStr('0');
      setGrantDex('0');
      setGrantVit('0');
      setGrantInt('0');
      if (adminToken) fetchOverview(adminToken);
    }
  }

  async function handleTeleport(row: AdminAccountRow) {
    const res = await adminPost(`/api/admin/players/${encodeURIComponent(row.playerId)}/teleport`, {
      mapId: Number(teleportMapId),
    });
    if (res) {
      flash(`Đã dịch chuyển ${row.name}.`);
      if (adminToken) fetchOverview(adminToken);
    }
  }

  async function handleQuickHeal(row: AdminAccountRow) {
    const res = await adminPost(`/api/admin/players/${encodeURIComponent(row.playerId)}/grant`, {
      heal: true,
    });
    if (res) {
      flash(`Đã hồi đầy HP/MP cho ${row.name}.`);
      if (adminToken) fetchOverview(adminToken);
    }
  }

  async function handleKick(row: AdminAccountRow) {
    const res = await adminPost(`/api/admin/players/${encodeURIComponent(row.playerId)}/kick`);
    if (res) {
      flash(`Đã ngắt kết nối ${row.name}.`);
      if (adminToken) fetchOverview(adminToken);
    }
  }

  async function handleApproval(row: AdminAccountRow, status: 'approved' | 'rejected') {
    const res = await adminPost(`/api/admin/players/${encodeURIComponent(row.playerId)}/approval`, {
      status,
    });
    if (res) {
      flash(status === 'approved' ? `Đã duyệt kích hoạt tài khoản ${row.username}.` : `Đã từ chối tài khoản ${row.username}.`);
      if (adminToken) fetchOverview(adminToken);
    }
  }

  async function handleChangeAdminPassword(e: React.FormEvent) {
    e.preventDefault();
    if (newAdminPass.length < 6) {
      flash('Mật khẩu quản trị mới cần tối thiểu 6 ký tự.', 'err');
      return;
    }
    if (newAdminPass !== confirmNewAdminPass) {
      flash('Xác nhận mật khẩu quản trị mới chưa khớp.', 'err');
      return;
    }
    const res = await adminPost('/api/admin/change-password', {
      currentPassword: currentAdminPass,
      newPassword: newAdminPass,
    });
    if (res) {
      setCurrentAdminPass('');
      setNewAdminPass('');
      setConfirmNewAdminPass('');
      if (typeof res.token === 'string') {
        onAdminTokenChange(res.token);
      }
      flash('Đã đổi mật khẩu quản trị và lưu mã hóa vào cơ sở dữ liệu.');
    }
  }

  async function handleBanToggle(row: AdminAccountRow) {
    const res = await adminPost(`/api/admin/players/${encodeURIComponent(row.playerId)}/ban`, {
      banned: !row.banned,
    });
    if (res) {
      flash(!row.banned ? `Đã khóa tài khoản ${row.username}.` : `Đã mở khóa ${row.username}.`);
      if (adminToken) fetchOverview(adminToken);
    }
  }

  async function handleDelete(row: AdminAccountRow) {
    const res = await adminPost(`/api/admin/accounts/${encodeURIComponent(row.username)}`, {}, 'DELETE');
    if (res) {
      setConfirmDeleteUser(null);
      flash(`Đã xóa tài khoản ${row.username}.`);
      if (adminToken) fetchOverview(adminToken);
    }
  }

  const filteredAccounts = (overview?.accounts ?? []).filter((a) => {
    if (onlyPending && a.approvalStatus !== 'pending') return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      a.name.toLowerCase().includes(q) ||
      a.username.toLowerCase().includes(q)
    );
  });

  const mapsById = new Map<number, string>();
  catalog?.mapsMeta.forEach((m) => mapsById.set(m.id, m.name));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        className="nso-panel rounded-xl w-full max-w-[920px] max-h-[88vh] flex flex-col text-[#f5ead6] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#7c5630]/80 bg-[#1f150e]/85">
          <div className="flex items-center gap-2.5 min-w-0">
            <Shield className="w-5 h-5 text-[#ffd97d] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-[#ffd97d] leading-tight truncate">
                Bảng Quản Trị Máy Chủ
              </h2>
              <p className="text-[11px] text-[#cbb08c] truncate">
                Máy chủ duy nhất: Làng Tone
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {adminToken && (
              <>
                <button
                  type="button"
                  onClick={() => fetchOverview(adminToken)}
                  disabled={busy}
                  className="nso-btn-secondary px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                  Làm mới
                </button>
                <button
                  type="button"
                  onClick={handleAdminLogout}
                  className="nso-btn-secondary px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1 text-[#fca5a5] whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Thoát admin
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[#52392b]/70 text-[#e0c397]"
              title="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Auth Gate */}
        {!adminToken ? (
          <div className="p-6 flex items-center justify-center">
            <div className="w-full max-w-[380px] space-y-4">
              {authSource === 'loading' ? (
                <p className="text-center text-sm text-[#d6ba92]">Đang kiểm tra trạng thái...</p>
              ) : authSource === 'unclaimed' ? (
                <form onSubmit={handleSetup} className="space-y-3">
                  <div className="flex items-center gap-2 text-[#fde68a]">
                    <Lock className="w-4 h-4" />
                    <h3 className="font-bold text-sm">Thiết lập mật khẩu quản trị lần đầu</h3>
                  </div>
                  <p className="text-xs text-[#d6ba92] leading-relaxed">
                    Máy chủ chưa đặt mật khẩu quản trị. Hãy tạo mật khẩu riêng (ít nhất 6 ký tự) để khóa và bảo vệ bảng quản trị này.
                  </p>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mật khẩu quản trị mới"
                    required
                    minLength={6}
                    className="w-full px-3 py-2 text-sm rounded-lg nso-slot text-white placeholder-[#8f7458] focus:outline-none focus:border-[#f4b942]"
                  />
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu"
                    required
                    minLength={6}
                    className="w-full px-3 py-2 text-sm rounded-lg nso-slot text-white placeholder-[#8f7458] focus:outline-none focus:border-[#f4b942]"
                  />
                  {authError && (
                    <div className="text-xs text-[#fecaca] bg-[#7f1d1d]/70 border border-[#ef4444]/60 rounded-lg px-3 py-2">
                      {authError}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full py-2.5 rounded-lg nso-btn text-sm font-bold"
                  >
                    {authBusy ? 'Đang lưu...' : 'Xác nhận & Mở quản trị'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-3">
                  <div className="flex items-center gap-2 text-[#fde68a]">
                    <Lock className="w-4 h-4" />
                    <h3 className="font-bold text-sm">Đăng nhập Quản trị viên</h3>
                  </div>
                  <p className="text-xs text-[#d6ba92]">
                    Nhập mật khẩu quản trị được lưu bảo mật trong cơ sở dữ liệu máy chủ (không lưu tại trình duyệt).
                  </p>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mật khẩu quản trị"
                    required
                    autoFocus
                    className="w-full px-3 py-2 text-sm rounded-lg nso-slot text-white placeholder-[#8f7458] focus:outline-none focus:border-[#f4b942]"
                  />
                  {authError && (
                    <div className="text-xs text-[#fecaca] bg-[#7f1d1d]/70 border border-[#ef4444]/60 rounded-lg px-3 py-2">
                      {authError}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full py-2.5 rounded-lg nso-btn text-sm font-bold"
                  >
                    {authBusy ? 'Đang xác thực...' : 'Mở bảng quản trị'}
                  </button>
                </form>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col flex-1 min-h-0">
            {/* Tabs & toast feedback */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[#7c5630]/50 bg-[#1a120c]/60">
              <div className="flex items-center gap-1.5">
                {[
                  { id: 'overview' as const, label: 'Tổng quan' },
                  {
                    id: 'players' as const,
                    label:
                      (overview?.pendingCount ?? 0) > 0
                        ? `Người chơi (${overview?.accounts.length ?? 0} · ${overview?.pendingCount} chờ)`
                        : `Người chơi (${overview?.accounts.length ?? 0})`,
                  },
                  { id: 'zones' as const, label: `Bản đồ & Khu (${overview?.zones.length ?? 0})` },
                  { id: 'audit' as const, label: `Nhật ký (${overview?.auditLogs?.length ?? 0})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap transition-colors ${
                      tab === t.id
                        ? 'bg-[#8f5520] border-[#f4c87a] text-white'
                        : 'bg-[#211610] border-[#6e4c2d] text-[#d4b891] hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {statusMsg && (
                <span
                  className={`text-xs px-2.5 py-1 rounded border ${
                    statusMsg.tone === 'ok'
                      ? 'bg-[#14532d]/80 border-[#4ade80] text-[#dcfce7]'
                      : 'bg-[#7f1d1d]/80 border-[#f87171] text-[#fee2e2]'
                  }`}
                >
                  {statusMsg.text}
                </span>
              )}
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto nso-scroll p-4 space-y-4">
              {tab === 'overview' && overview && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="nso-slot rounded-lg p-3">
                      <div className="text-[11px] text-[#cbb08c] flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-[#4ade80]" />
                        Đang online
                      </div>
                      <div className="text-xl font-bold font-num text-white mt-0.5">{overview.onlineCount}</div>
                      <div className="text-[10px] text-[#9e8669]">Đang kết nối</div>
                    </div>
                    <div className="nso-slot rounded-lg p-3">
                      <div className="text-[11px] text-[#cbb08c]">Tài khoản</div>
                      <div className="text-xl font-bold font-num text-[#ffd97d] mt-0.5">{overview.registeredCount}</div>
                      <div className={`text-[10px] ${overview.pendingCount > 0 ? 'text-[#fbbf24] font-semibold' : 'text-[#9e8669]'}`}>
                        Chờ xét duyệt: {overview.pendingCount}
                      </div>
                    </div>
                    <div className="nso-slot rounded-lg p-3">
                      <div className="text-[11px] text-[#cbb08c]">Khu hoạt động</div>
                      <div className="text-xl font-bold font-num text-[#7dd3fc] mt-0.5">{overview.activeZonesCount}</div>
                      <div className="text-[10px] text-[#9e8669]">{overview.totalMaps} bản đồ gốc</div>
                    </div>
                    <div className="nso-slot rounded-lg p-3">
                      <div className="text-[11px] text-[#cbb08c]">Uptime / RAM</div>
                      <div className="text-lg font-bold font-num text-white mt-0.5">{formatUptime(overview.uptimeSec)}</div>
                      <div className="text-[10px] text-[#9e8669] font-num">{overview.memoryMb} MB</div>
                    </div>
                  </div>

                  {overview.pendingCount > 0 && (
                    <div className="nso-slot rounded-lg p-3 border-[#f59e0b]/70 bg-[#78350f]/35 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs text-[#fde68a]">
                        Có <span className="font-bold font-num">{overview.pendingCount}</span> tài khoản mới đang chờ quản trị viên xét duyệt vào game.
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setOnlyPending(true);
                          setTab('players');
                        }}
                        className="nso-btn px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap"
                      >
                        Xem danh sách chờ duyệt
                      </button>
                    </div>
                  )}

                  {/* World Broadcast */}
                  <form onSubmit={submitBroadcast} className="nso-slot rounded-lg p-3 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#ffd97d]">
                      <Megaphone className="w-4 h-4" />
                      Gửi thông báo toàn máy chủ
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={broadcastText}
                        onChange={(e) => setBroadcastText(e.target.value)}
                        maxLength={240}
                        placeholder="Ví dụ: Sự kiện x2 EXP bắt đầu trong 10 phút nữa!"
                        className="flex-1 px-3 py-2 text-xs rounded-lg bg-[#160f0a] border border-[#6e4c2d] text-white placeholder-[#8f7458] focus:outline-none focus:border-[#f4b942]"
                      />
                      <button type="submit" className="nso-btn px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap">
                        Phát thông báo
                      </button>
                    </div>
                  </form>

                  {/* Quick maintenance */}
                  <div className="nso-slot rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-[#fde68a]">Điều khiển nhanh thế giới</div>
                      <div className="text-[11px] text-[#cbb08c]">
                        {overview.totalItems} vật phẩm · {overview.totalSkills} kỹ năng · {overview.totalMaps} bản đồ
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleRespawnMobs}
                      className="nso-btn-secondary px-3.5 py-2 rounded-lg text-xs font-semibold text-[#4ade80] flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Hồi sinh toàn bộ quái
                    </button>
                  </div>

                  {/* Admin Password Security (Database-backed) */}
                  <form onSubmit={handleChangeAdminPassword} className="nso-slot rounded-lg p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#ffd97d]">
                        <KeyRound className="w-4 h-4" />
                        Đổi mật khẩu quản trị (Lưu trong cơ sở dữ liệu)
                      </div>
                      <span className="text-[10px] text-[#a99071]">Mã hóa bảo mật phía máy chủ · Không lưu trên trình duyệt</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <input
                        type="password"
                        value={currentAdminPass}
                        onChange={(e) => setCurrentAdminPass(e.target.value)}
                        placeholder="Mật khẩu hiện tại"
                        required
                        className="px-3 py-1.5 text-xs rounded-lg bg-[#160f0a] border border-[#6e4c2d] text-white placeholder-[#8f7458] focus:outline-none focus:border-[#f4b942]"
                      />
                      <input
                        type="password"
                        value={newAdminPass}
                        onChange={(e) => setNewAdminPass(e.target.value)}
                        placeholder="Mật khẩu mới (>= 6 ký tự)"
                        required
                        minLength={6}
                        className="px-3 py-1.5 text-xs rounded-lg bg-[#160f0a] border border-[#6e4c2d] text-white placeholder-[#8f7458] focus:outline-none focus:border-[#f4b942]"
                      />
                      <input
                        type="password"
                        value={confirmNewAdminPass}
                        onChange={(e) => setConfirmNewAdminPass(e.target.value)}
                        placeholder="Nhập lại mật khẩu mới"
                        required
                        minLength={6}
                        className="px-3 py-1.5 text-xs rounded-lg bg-[#160f0a] border border-[#6e4c2d] text-white placeholder-[#8f7458] focus:outline-none focus:border-[#f4b942]"
                      />
                      <button type="submit" className="nso-btn px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap">
                        Cập nhật mật khẩu
                      </button>
                    </div>
                  </form>
                </>
              )}

              {tab === 'players' && overview && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-[#a18562] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Tìm theo tên nhân vật hoặc tài khoản..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg nso-slot text-white placeholder-[#8f7458] focus:outline-none focus:border-[#f4b942]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setOnlyPending((prev) => !prev)}
                      className={`px-2.5 py-1.5 text-xs rounded-lg border whitespace-nowrap ${
                        onlyPending
                          ? 'bg-[#8f5520] border-[#f4c87a] text-white font-semibold'
                          : 'nso-slot text-[#fde68a] hover:border-[#f4c87a]'
                      }`}
                    >
                      Chờ duyệt ({overview.pendingCount})
                    </button>
                    {catalog && (
                      <select
                        value={teleportMapId}
                        onChange={(e) => setTeleportMapId(e.target.value)}
                        className="px-2.5 py-1.5 text-xs rounded-lg nso-slot text-[#fde68a] focus:outline-none focus:border-[#f4b942]"
                        title="Bản đồ dịch chuyển"
                      >
                        {catalog.mapsMeta.map((m) => (
                          <option key={m.id} value={m.id} className="bg-[#1b120c]">
                            Dịch chuyển tới: {m.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Grant form drawer */}
                  {grantTarget && (
                    <form onSubmit={handleGrantSubmit} className="nso-slot rounded-lg p-3 border-[#f4c87a] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-[#ffd97d]">
                            Cộng tài nguyên & chỉ số cho {grantTarget.name} (Lv.{grantTarget.level})
                          </span>
                          <div className="text-[10px] text-[#cbb08c] font-num">
                            SM {grantTarget.str} · TP {grantTarget.dex} · TL {grantTarget.vit} · CK {grantTarget.int} · TN {grantTarget.potentialPoints} · KN {grantTarget.skillPoints}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setGrantTarget(null)}
                          className="text-[#c9b08e] hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                        <label className="space-y-1">
                          <span className="text-[10px] text-[#cbb08c]">+/- Yên</span>
                          <input
                            type="number"
                            value={grantYen}
                            onChange={(e) => setGrantYen(e.target.value)}
                            className="w-full px-2 py-1 rounded bg-[#160f0a] border border-[#6e4c2d] text-white font-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] text-[#cbb08c]">+/- Xu</span>
                          <input
                            type="number"
                            value={grantXu}
                            onChange={(e) => setGrantXu(e.target.value)}
                            className="w-full px-2 py-1 rounded bg-[#160f0a] border border-[#6e4c2d] text-white font-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] text-[#cbb08c]">+/- Lượng</span>
                          <input
                            type="number"
                            value={grantLuong}
                            onChange={(e) => setGrantLuong(e.target.value)}
                            className="w-full px-2 py-1 rounded bg-[#160f0a] border border-[#6e4c2d] text-white font-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] text-[#cbb08c]">+/- Cấp</span>
                          <input
                            type="number"
                            value={grantLevel}
                            onChange={(e) => setGrantLevel(e.target.value)}
                            className="w-full px-2 py-1 rounded bg-[#160f0a] border border-[#6e4c2d] text-white font-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] text-[#cbb08c]">+/- Điểm TN</span>
                          <input
                            type="number"
                            value={grantPotential}
                            onChange={(e) => setGrantPotential(e.target.value)}
                            className="w-full px-2 py-1 rounded bg-[#160f0a] border border-[#6e4c2d] text-white font-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] text-[#cbb08c]">+/- Điểm KN</span>
                          <input
                            type="number"
                            value={grantSkillPts}
                            onChange={(e) => setGrantSkillPts(e.target.value)}
                            className="w-full px-2 py-1 rounded bg-[#160f0a] border border-[#6e4c2d] text-white font-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] text-[#cbb08c]">+/- Sức mạnh</span>
                          <input
                            type="number"
                            value={grantStr}
                            onChange={(e) => setGrantStr(e.target.value)}
                            className="w-full px-2 py-1 rounded bg-[#160f0a] border border-[#6e4c2d] text-white font-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] text-[#cbb08c]">+/- Thân pháp</span>
                          <input
                            type="number"
                            value={grantDex}
                            onChange={(e) => setGrantDex(e.target.value)}
                            className="w-full px-2 py-1 rounded bg-[#160f0a] border border-[#6e4c2d] text-white font-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] text-[#cbb08c]">+/- Thể lực</span>
                          <input
                            type="number"
                            value={grantVit}
                            onChange={(e) => setGrantVit(e.target.value)}
                            className="w-full px-2 py-1 rounded bg-[#160f0a] border border-[#6e4c2d] text-white font-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] text-[#cbb08c]">+/- Chakra</span>
                          <input
                            type="number"
                            value={grantInt}
                            onChange={(e) => setGrantInt(e.target.value)}
                            className="w-full px-2 py-1 rounded bg-[#160f0a] border border-[#6e4c2d] text-white font-num"
                          />
                        </label>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setGrantTarget(null)}
                          className="nso-btn-secondary px-3 py-1.5 rounded text-xs"
                        >
                          Hủy
                        </button>
                        <button type="submit" className="nso-btn px-3.5 py-1.5 rounded text-xs font-bold">
                          Áp dụng & Lưu ngay
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="overflow-x-auto rounded-lg border border-[#7c5630]/60">
                    <table className="w-full text-left text-xs border-collapse min-w-[660px]">
                      <thead className="bg-[#1b120c] text-[#d6ba92]">
                        <tr>
                          <th className="py-2 px-2.5 font-semibold">Nhân vật</th>
                          <th className="py-2 px-2 font-semibold">Trạng thái</th>
                          <th className="py-2 px-2 font-semibold">Cấp / Phái</th>
                          <th className="py-2 px-2 font-semibold">Yên / Xu / Lượng</th>
                          <th className="py-2 px-2 font-semibold">Vị trí</th>
                          <th className="py-2 px-2.5 font-semibold text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#5a3d24]/45">
                        {filteredAccounts.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-6 text-center text-[#9e8669]">
                              Chưa có tài khoản hoặc người chơi nào phù hợp.
                            </td>
                          </tr>
                        ) : (
                          filteredAccounts.map((row) => (
                            <tr key={row.playerId} className="hover:bg-[#2a1d14]/65">
                              <td className="py-2 px-2.5">
                                <div className="font-bold text-[#ffd97d]">{row.name}</div>
                                <div className="text-[10px] text-[#a99071]">
                                  {row.authProvider === 'google'
                                    ? `${row.email || row.username} (Google)`
                                    : row.username}
                                </div>
                              </td>
                              <td className="py-2 px-2">
                                {row.banned ? (
                                  <span className="text-[10px] font-semibold text-[#fca5a5]">Đã khóa</span>
                                ) : row.approvalStatus === 'pending' ? (
                                  <span className="text-[10px] font-semibold text-[#fbbf24]">Chờ duyệt</span>
                                ) : row.approvalStatus === 'rejected' ? (
                                  <span className="text-[10px] font-semibold text-[#f87171]">Từ chối</span>
                                ) : row.isOnline ? (
                                  <span className="text-[10px] font-semibold text-[#4ade80]">Online</span>
                                ) : (
                                  <span className="text-[10px] text-[#9e8669]">Offline</span>
                                )}
                              </td>
                              <td className="py-2 px-2">
                                <div className="font-num text-white">Lv.{row.level}</div>
                                <div className="text-[10px] text-[#cbb08c]">{getClassName(row.classId)}</div>
                              </td>
                              <td className="py-2 px-2 font-num text-[11px] text-[#f2dfb9]">
                                <div>{row.yen.toLocaleString('vi-VN')} Yên</div>
                                <div className="text-[10px] text-[#cbb08c]">
                                  {row.xu.toLocaleString('vi-VN')} Xu · {row.luong} Lượng
                                </div>
                              </td>
                              <td className="py-2 px-2 text-[11px] text-[#7dd3fc]">
                                {mapsById.get(row.mapId) ?? `Map ${row.mapId}`}
                                <div className="text-[10px] text-[#a99071]">Khu {row.zoneId}</div>
                              </td>
                              <td className="py-2 px-2.5">
                                <div className="flex items-center justify-end gap-1">
                                  {row.approvalStatus !== 'approved' && (
                                    <button
                                      type="button"
                                      onClick={() => handleApproval(row, 'approved')}
                                      className="px-2 py-1 rounded bg-[#14532d]/85 border border-[#4ade80] text-[10px] font-semibold text-[#dcfce7] hover:bg-[#166534] flex items-center gap-1"
                                      title="Phê duyệt kích hoạt tài khoản"
                                    >
                                      <Check className="w-3 h-3" />
                                      Duyệt
                                    </button>
                                  )}
                                  {row.approvalStatus === 'pending' && (
                                    <button
                                      type="button"
                                      onClick={() => handleApproval(row, 'rejected')}
                                      className="px-2 py-1 rounded bg-[#7f1d1d]/80 border border-[#f87171] text-[10px] font-semibold text-[#fee2e2] hover:bg-[#991b1b]"
                                      title="Từ chối tài khoản"
                                    >
                                      Từ chối
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setGrantTarget(row)}
                                    className="px-1.5 py-1 rounded bg-[#2a1c13] border border-[#7c5630] text-[10px] text-[#ffd97d] hover:border-[#f4c87a]"
                                    title="Cộng Yên / Xu / Lượng / Cấp"
                                  >
                                    Cộng
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleQuickHeal(row)}
                                    className="p-1 rounded bg-[#2a1c13] border border-[#7c5630] text-[#4ade80] hover:border-[#4ade80]"
                                    title="Hồi đầy HP/MP"
                                  >
                                    <HeartPulse className="w-3.5 h-3.5" />
                                  </button>
                                  {row.isOnline && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleTeleport(row)}
                                        className="p-1 rounded bg-[#2a1c13] border border-[#7c5630] text-[#7dd3fc] hover:border-[#7dd3fc]"
                                        title="Dịch chuyển tới bản đồ đã chọn"
                                      >
                                        <MapPin className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleKick(row)}
                                        className="p-1 rounded bg-[#2a1c13] border border-[#7c5630] text-[#fbbf24] hover:border-[#fbbf24]"
                                        title="Ngắt kết nối (Kick)"
                                      >
                                        <UserX className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleBanToggle(row)}
                                    className={`p-1 rounded bg-[#2a1c13] border border-[#7c5630] ${
                                      row.banned ? 'text-[#4ade80] hover:border-[#4ade80]' : 'text-[#f87171] hover:border-[#f87171]'
                                    }`}
                                    title={row.banned ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
                                  >
                                    {row.banned ? <Unlock className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                                  </button>
                                  {confirmDeleteUser === row.username ? (
                                    <button
                                      type="button"
                                      onClick={() => handleDelete(row)}
                                      className="px-1.5 py-1 rounded bg-[#991b1b] border border-[#f87171] text-[10px] font-bold text-white"
                                    >
                                      Xóa?
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteUser(row.username)}
                                      className="p-1 rounded bg-[#2a1c13] border border-[#7c5630] text-[#fca5a5] hover:border-[#ef4444]"
                                      title="Xóa tài khoản"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {tab === 'zones' && overview && (
                <div className="overflow-x-auto rounded-lg border border-[#7c5630]/60">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#1b120c] text-[#d6ba92]">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Bản đồ</th>
                        <th className="py-2 px-3 font-semibold">Khu</th>
                        <th className="py-2 px-3 font-semibold">Người chơi</th>
                        <th className="py-2 px-3 font-semibold">Quái sống</th>
                        <th className="py-2 px-3 font-semibold">Vật phẩm rơi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#5a3d24]/45">
                      {overview.zones.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-[#9e8669]">
                            Chưa có khu nào được kích hoạt.
                          </td>
                        </tr>
                      ) : (
                        overview.zones.map((z) => (
                          <tr key={`${z.mapId}_${z.zoneId}`} className="hover:bg-[#2a1d14]/65">
                            <td className="py-2 px-3 font-semibold text-[#ffd97d]">
                              {z.mapName} <span className="text-[10px] text-[#9e8669] font-num">#{z.mapId}</span>
                            </td>
                            <td className="py-2 px-3 font-num text-[#7dd3fc]">Khu {z.zoneId}</td>
                            <td className="py-2 px-3 font-num text-white">{z.players}</td>
                            <td className="py-2 px-3 font-num text-[#4ade80]">
                              {z.aliveMobs}/{z.totalMobs}
                            </td>
                            <td className="py-2 px-3 font-num text-[#fde68a]">{z.drops}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {tab === 'audit' && overview && (
                <div className="overflow-x-auto rounded-lg border border-[#7c5630]/60">
                  <table className="w-full text-left text-xs border-collapse min-w-[600px]">
                    <thead className="bg-[#1b120c] text-[#d6ba92]">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Thời gian</th>
                        <th className="py-2 px-3 font-semibold">Hành động</th>
                        <th className="py-2 px-3 font-semibold">Mục tiêu</th>
                        <th className="py-2 px-3 font-semibold">Chi tiết</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#5a3d24]/45">
                      {(overview.auditLogs ?? []).length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-[#9e8669]">
                            Chưa có nhật ký thao tác quản trị nào.
                          </td>
                        </tr>
                      ) : (
                        (overview.auditLogs ?? []).map((log) => {
                          const compactDetails = Object.entries(log.details ?? {})
                            .filter(([, v]) => v !== 0 && v !== false && v !== null && v !== undefined && v !== '')
                            .map(([k, v]) => `${k}: ${String(v)}`)
                            .join(' · ');
                          return (
                            <tr key={log.id} className="hover:bg-[#2a1d14]/65">
                              <td className="py-2 px-3 font-num text-[11px] text-[#cbb08c] whitespace-nowrap">
                                {new Date(log.createdAt).toLocaleString('vi-VN')}
                              </td>
                              <td className="py-2 px-3 font-semibold text-[#ffd97d] whitespace-nowrap">
                                {AUDIT_LABELS[log.action] ?? log.action}
                              </td>
                              <td className="py-2 px-3 text-[#f5ead6]">
                                {log.targetName || log.targetPlayerId || '—'}
                              </td>
                              <td className="py-2 px-3 text-[11px] text-[#d6ba92] font-num">
                                {compactDetails || '—'}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
