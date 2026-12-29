import { useState } from 'react';
import { Shield } from 'lucide-react';
import { getHeadPortraitUrl } from '../game/assets.ts';
import { nsoAudio } from '../game/audio.ts';
import { signInWithGoogle } from '../lib/firebase.ts';
import type { PrivatePlayerData } from '../../shared/types.ts';

interface AuthScreenProps {
  onAuthenticated: (token: string, player: PrivatePlayerData) => void;
  onOpenAdmin: () => void;
}

export default function AuthScreen({ onAuthenticated, onOpenAdmin }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [charName, setCharName] = useState('');
  const [gender, setGender] = useState<0 | 1>(1);
  const [hair, setHair] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);

  async function submitAuth(e: React.FormEvent) {
    e.preventDefault();
    nsoAudio.unlock();
    nsoAudio.playSfx('click');
    setError(null);
    setPendingNotice(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'login'
          ? { username, password }
          : { username, password, charName: charName || username, gender, hair, server: 'Làng Tone' };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể đăng nhập.');
        return;
      }
      if (data.pendingApproval) {
        setPendingNotice(data.message || 'Tài khoản đã được tạo và đang chờ quản trị viên xét duyệt.');
        setPassword('');
        setMode('login');
        return;
      }
      onAuthenticated(data.token, data.player);
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    nsoAudio.unlock();
    nsoAudio.playSfx('click');
    setError(null);
    setPendingNotice(null);
    setLoading(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const res = await fetch('/api/auth/google', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          charName: charName.trim() || undefined,
          gender,
          hair,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể đăng nhập bằng Google.');
        return;
      }
      if (data.pendingApproval) {
        setPendingNotice(data.message || 'Tài khoản Google đang chờ quản trị viên xét duyệt kích hoạt.');
        return;
      }
      onAuthenticated(data.token, data.player);
    } catch {
      setError('Đăng nhập Google đã bị hủy hoặc không thành công.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative w-full h-full flex items-center justify-center overflow-y-auto py-4 bg-gradient-to-b from-[#3f7eb4] via-[#7eb8e2] to-[#d9ead3]">
      {/* Authentic NSO layered landscape backdrop */}
      <div
        className="absolute inset-0 bg-cover bg-center opacity-35 pixelated"
        style={{ backgroundImage: "url('/assets/misc/title_bg.jpg')" }}
      />
      <div
        className="absolute bottom-14 left-0 right-0 h-32 opacity-85 pointer-events-none pixelated"
        style={{ backgroundImage: "url('/assets/bg/bg20.png')", backgroundRepeat: 'repeat-x', backgroundPosition: 'bottom center', backgroundSize: 'auto 100%' }}
      />
      <div
        className="absolute bottom-4 left-0 right-0 h-28 opacity-90 pointer-events-none pixelated"
        style={{ backgroundImage: "url('/assets/bg/bg10.png')", backgroundRepeat: 'repeat-x', backgroundPosition: 'bottom center', backgroundSize: 'auto 100%' }}
      />
      <div
        className="absolute bottom-0 left-0 right-0 h-24 pointer-events-none pixelated"
        style={{ backgroundImage: "url('/assets/bg/bg00.png')", backgroundRepeat: 'repeat-x', backgroundPosition: 'bottom center', backgroundSize: 'auto 100%' }}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#17100b]/55 via-[#17100b]/35 to-[#17100b]/75 pointer-events-none" />

      <button
        type="button"
        onClick={onOpenAdmin}
        className="absolute top-3 right-3 z-20 nso-btn-secondary px-3 py-1.5 rounded-lg text-xs font-semibold text-[#ffd97d] flex items-center gap-1.5"
        title="Mở bảng quản trị máy chủ"
      >
        <Shield className="w-3.5 h-3.5" />
        Quản trị
      </button>

      <div className="relative z-10 w-full max-w-[460px] mx-4 my-auto nso-panel rounded-xl p-5 sm:p-6 text-[#f5ead6]">
        {/* Brand lockup */}
        <div className="flex flex-col items-center text-center mb-5">
          <div className="flex items-center gap-3 mb-1">
            <img
              src="/assets/misc/nso_icon.png"
              alt="Ninja School Online"
              className="w-11 h-11 rounded-lg border-2 border-[#f4c87a] shadow-md pixelated"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#ffd97d] drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)] leading-none">
              Ninja School
            </h1>
          </div>
          <p className="text-xs text-[#e6cca5]/90">
            Máy chủ Làng Tone · 18 bản đồ gốc · 6 môn phái
          </p>
        </div>

        {/* Mode switch */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#1c130d]/85 border border-[#7c5630] mb-4">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              setPendingNotice(null);
            }}
            className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              mode === 'login' ? 'bg-[#8f5520] text-[#fff6e5] border border-[#f4c87a]/70' : 'text-[#c9b08e] hover:text-white'
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
              setPendingNotice(null);
            }}
            className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              mode === 'register' ? 'bg-[#8f5520] text-[#fff6e5] border border-[#f4c87a]/70' : 'text-[#c9b08e] hover:text-white'
            }`}
          >
            Tạo tài khoản
          </button>
        </div>

        <form onSubmit={submitAuth} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#dfbf90] mb-1">Tài khoản</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="vd: sasuke"
                required
                className="w-full px-3 py-2 text-sm rounded-lg nso-slot text-[#fff6e5] placeholder-[#8f7458] focus:outline-none focus:border-[#f4b942]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#dfbf90] mb-1">Mật khẩu</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                required
                className="w-full px-3 py-2 text-sm rounded-lg nso-slot text-[#fff6e5] placeholder-[#8f7458] focus:outline-none focus:border-[#f4b942]"
              />
            </div>
          </div>

          {mode === 'register' && (
            <div className="p-3 rounded-lg nso-slot flex items-center gap-3">
              <div className="w-14 h-14 rounded-lg bg-[#2f2016] border border-[#9d6f3d] flex items-center justify-center shrink-0">
                <img
                  src={getHeadPortraitUrl(hair, gender)}
                  alt="Avatar Ninja"
                  className="w-11 h-11 object-contain pixelated"
                />
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <input
                  type="text"
                  value={charName}
                  onChange={(e) => setCharName(e.target.value)}
                  placeholder="Tên nhân vật Ninja"
                  maxLength={18}
                  className="w-full px-2.5 py-1.5 text-xs rounded bg-[#18100b] border border-[#6e4c2d] text-[#fff6e5] placeholder-[#8f7458] focus:outline-none focus:border-[#f4b942]"
                />
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setGender(1)}
                    className={`px-2.5 py-1 rounded border whitespace-nowrap ${
                      gender === 1 ? 'bg-[#8f5520] border-[#f4c87a] text-white' : 'bg-[#1a120c] border-[#6e4c2d] text-[#c7ae8b]'
                    }`}
                  >
                    Nam
                  </button>
                  <button
                    type="button"
                    onClick={() => setGender(0)}
                    className={`px-2.5 py-1 rounded border whitespace-nowrap ${
                      gender === 0 ? 'bg-[#8f5520] border-[#f4c87a] text-white' : 'bg-[#1a120c] border-[#6e4c2d] text-[#c7ae8b]'
                    }`}
                  >
                    Nữ
                  </button>
                  <button
                    type="button"
                    onClick={() => setHair((h) => (h + 1) % 4)}
                    className="ml-auto px-2.5 py-1 rounded border bg-[#1a120c] border-[#6e4c2d] text-[#f4c87a] hover:bg-[#2a1c13] whitespace-nowrap"
                  >
                    Đổi tóc ({hair + 1}/4)
                  </button>
                </div>
              </div>
            </div>
          )}

          {mode === 'register' && (
            <div className="text-[11px] text-[#fde68a] bg-[#78350f]/55 border border-[#f59e0b]/50 rounded-lg px-3 py-2">
              Lưu ý: Tài khoản mới tạo sẽ ở trạng thái chờ và cần quản trị viên xét duyệt trước khi đăng nhập.
            </div>
          )}

          {pendingNotice && (
            <div className="text-xs text-[#dcfce7] bg-[#14532d]/75 border border-[#4ade80]/70 rounded-lg px-3 py-2">
              {pendingNotice}
            </div>
          )}

          {error && (
            <div className="text-xs text-[#fecaca] bg-[#7f1d1d]/70 border border-[#ef4444]/60 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg nso-btn text-sm font-bold tracking-wide"
          >
            {loading ? 'Đang kết nối...' : mode === 'login' ? 'Đăng nhập vào game' : 'Gửi đăng ký (Chờ Admin duyệt)'}
          </button>
        </form>

        <div className="flex items-center gap-3 my-3.5">
          <div className="h-px flex-1 bg-[#7c5630]/60" />
          <span className="text-[11px] text-[#bfa582]">hoặc</span>
          <div className="h-px flex-1 bg-[#7c5630]/60" />
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-[#fff8eb] hover:bg-white text-[#23170f] border border-[#f4c87a] text-sm font-bold transition-colors flex items-center justify-center gap-2"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            Đăng nhập bằng Google
          </button>
        </div>
      </div>
    </div>
  );
}
