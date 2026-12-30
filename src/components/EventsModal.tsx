import { useState } from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  Crown,
  Flame,
  Gift,
  Info,
  Lock,
  Moon,
  ScrollText,
  Sparkles,
  Swords,
  Unlock,
  X,
} from 'lucide-react';
import {
  DAILY_QUEST_DEFS,
  LOGIN_7_DAYS,
  MONTHLY_BOSS_QUEST_DEF,
  VOID_BOSS_BY_MAP_ID,
  WEEKLY_BOSS_QUEST_DEF,
  formatCountdown,
} from '../../shared/events.ts';
import type { EventsStatePayload, GameCatalog } from '../../shared/types.ts';

interface EventsModalProps {
  eventsState: EventsStatePayload | null;
  catalog: GameCatalog;
  nowMs: number;
  onClaimLogin: () => void;
  onClaimDaily: (questId: string) => void;
  onClaimBossQuest: (cycleType: 'weekly' | 'monthly') => void;
  onTravel: (mapId: number) => void;
  onOpenWorldMap: () => void;
  onClose: () => void;
}

function fmtShort(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return n.toLocaleString('vi-VN');
}

export default function EventsModal({
  eventsState,
  catalog,
  nowMs,
  onClaimLogin,
  onClaimDaily,
  onClaimBossQuest,
  onTravel,
  onOpenWorldMap,
  onClose,
}: EventsModalProps) {
  const [tab, setTab] = useState<'login' | 'daily' | 'boss'>('boss');
  const [showRuleInfo, setShowRuleInfo] = useState(false);
  const [infoBossMapId, setInfoBossMapId] = useState<number | null>(null);
  const [infoQuestCycle, setInfoQuestCycle] = useState<'weekly' | 'monthly' | null>(null);

  if (!eventsState) {
    return (
      <div className="py-10 text-center text-xs text-[#cbb08c]">
        Đang đồng bộ dữ liệu sự kiện & Phong Ấn Quỷ từ máy chủ...
      </div>
    );
  }

  const dailyClaimable = eventsState.daily.filter((d) => !d.claimed && d.progress >= d.target).length;
  const bossQuestClaimable =
    (!eventsState.weeklyBossQuest.claimed &&
      (eventsState.weeklyBossQuest.damage >= eventsState.weeklyBossQuest.targetDamage || eventsState.weeklyBossQuest.kills > 0)
      ? 1
      : 0) +
    (!eventsState.monthlyBossQuest.claimed &&
      (eventsState.monthlyBossQuest.damage >= eventsState.monthlyBossQuest.targetDamage || eventsState.monthlyBossQuest.kills > 0)
      ? 1
      : 0);

  const inspectedBoss = infoBossMapId !== null
    ? eventsState.bosses.find((b) => b.bossMapId === infoBossMapId) ?? null
    : null;
  const inspectedBossDef = inspectedBoss ? VOID_BOSS_BY_MAP_ID.get(inspectedBoss.bossMapId) ?? null : null;

  return (
    <div className="space-y-3">
      {/* Navigation Tabs */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => setTab('login')}
          className={`relative px-2 py-2 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 transition-colors ${
            tab === 'login'
              ? 'bg-[#8f5520] border-[#f4c87a] text-white'
              : 'bg-[#1a120c] border-[#6e4c2d] text-[#d4b891] hover:border-[#f4b942]'
          }`}
        >
          <CalendarCheck className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Quà 7 Ngày</span>
          {eventsState.login.canClaimToday && (
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#ef4444] border border-[#fecaca]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setTab('daily')}
          className={`relative px-2 py-2 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 transition-colors ${
            tab === 'daily'
              ? 'bg-[#8f5520] border-[#f4c87a] text-white'
              : 'bg-[#1a120c] border-[#6e4c2d] text-[#d4b891] hover:border-[#f4b942]'
          }`}
        >
          <ScrollText className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">NV Ngày</span>
          {dailyClaimable > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#ef4444] text-[9px] font-num font-bold text-white flex items-center justify-center">
              {dailyClaimable}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setTab('boss')}
          className={`relative px-2 py-2 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 transition-colors ${
            tab === 'boss'
              ? 'bg-[#6b21a8] border-[#e9d5ff] text-white'
              : 'bg-[#1a120c] border-[#6e4c2d] text-[#e9d5ff] hover:border-[#c084fc]'
          }`}
        >
          <Flame className="w-3.5 h-3.5 shrink-0 text-[#fb923c]" />
          <span className="truncate">Boss Hư Không</span>
          {(bossQuestClaimable > 0 || eventsState.activeBossCount > 0) && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#ea580c] text-[9px] font-num font-bold text-white flex items-center justify-center">
              {eventsState.activeBossCount > 0 ? eventsState.activeBossCount : bossQuestClaimable}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: 7-DAY LOGIN REWARDS */}
      {tab === 'login' && (
        <div className="space-y-3">
          <div className="nso-slot rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-[#e6cca5]">
              Chuỗi điểm danh: <strong className="font-num text-[#fde047]">{eventsState.login.loginDay}/7 ngày</strong>
              <span className="text-[11px] text-[#cbb08c] ml-2">
                (Làm mới lúc 00:00 mỗi ngày · Giờ VN)
              </span>
            </div>
            <button
              type="button"
              disabled={!eventsState.login.canClaimToday}
              onClick={onClaimLogin}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 ${
                eventsState.login.canClaimToday
                  ? 'nso-btn'
                  : 'bg-[#251a13] border border-[#5a422b] text-[#9f8262] cursor-not-allowed'
              }`}
            >
              <Gift className="w-3.5 h-3.5" />
              {eventsState.login.canClaimToday ? `Nhận quà Ngày ${eventsState.login.nextDayToClaim}` : 'Hôm nay đã nhận'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {LOGIN_7_DAYS.map((d) => {
              const isClaimed =
                d.day <= eventsState.login.loginDay &&
                !(eventsState.login.loginDay === 7 && eventsState.login.canClaimToday);
              const isNext = eventsState.login.canClaimToday && d.day === eventsState.login.nextDayToClaim;
              return (
                <div
                  key={d.day}
                  className={`rounded-xl p-2.5 border flex flex-col justify-between gap-1.5 ${
                    d.day === 7 ? 'sm:col-span-2' : ''
                  } ${
                    isNext
                      ? 'bg-[#3b2511]/95 border-[#fde047] shadow-[0_0_12px_rgba(250,204,21,0.28)]'
                      : isClaimed
                        ? 'bg-[#14261a]/75 border-[#22c55e]/55 opacity-85'
                        : 'nso-slot border-[#6e4c2d]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-bold ${d.day === 7 ? 'text-[#fde047]' : 'text-[#ffd97d]'}`}>
                      {d.title}
                    </span>
                    {isClaimed ? (
                      <CheckCircle2 className="w-4 h-4 text-[#4ade80]" />
                    ) : isNext ? (
                      <span className="px-1.5 py-0.5 rounded bg-[#ca8a04] text-[9px] font-bold text-white">
                        Hôm nay
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[10px] font-num text-[#e6cca5] space-y-0.5">
                    <div className="text-[#fde047]">+{d.yen.toLocaleString('vi-VN')} Yên · +{d.luong} Lượng</div>
                    <div className="text-[#7dd3fc]">+{d.exp.toLocaleString('vi-VN')} EXP</div>
                    <div className="text-[#f5ead6] pt-0.5">
                      {d.items.map((it) => `${it.qty}x ${it.label}`).join(' · ')}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: DAILY QUESTS */}
      {tab === 'daily' && (
        <div className="space-y-2.5">
          <div className="nso-slot rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#cbb08c]">
            <span>Hoàn thành nhiệm vụ mỗi ngày để nhận Đá nâng cấp, Yên, Lượng và phúc nang.</span>
            <span className="font-num text-[#fde047]">Ngày: {eventsState.vnDateKey} (Reset 00:00 VN)</span>
          </div>

          <div className="space-y-2">
            {DAILY_QUEST_DEFS.map((q) => {
              const st = eventsState.daily.find((d) => d.id === q.id);
              const prog = st?.progress ?? 0;
              const pct = Math.min(100, Math.round((prog / q.target) * 100));
              const done = prog >= q.target;
              const claimed = Boolean(st?.claimed);
              return (
                <div
                  key={q.id}
                  className={`nso-slot rounded-xl p-3 border flex flex-wrap items-center justify-between gap-3 ${
                    claimed ? 'border-[#22c55e]/45 opacity-80' : done ? 'border-[#fde047]' : 'border-[#6e4c2d]'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#ffd97d]">{q.title}</span>
                      <span className="text-[10px] font-num text-[#7dd3fc]">
                        {prog.toLocaleString('vi-VN')}/{q.target.toLocaleString('vi-VN')}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#d6ba92]">{q.description}</div>
                    <div className="h-1.5 rounded bg-[#140e09] border border-[#5a3f28] overflow-hidden max-w-[320px]">
                      <div
                        className={`h-full transition-all duration-300 ${done ? 'bg-[#22c55e]' : 'bg-gradient-to-r from-[#d97706] to-[#facc15]'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="text-[10px] font-num text-[#e6cca5]">
                      Thưởng: <span className="text-[#fde047]">{q.yen.toLocaleString('vi-VN')} Yên</span> ·{' '}
                      <span className="text-[#7dd3fc]">{q.luong} Lượng</span> ·{' '}
                      <span className="text-[#86efac]">{q.exp.toLocaleString('vi-VN')} EXP</span> ·{' '}
                      {q.items.map((it) => `${it.qty}x ${it.label}`).join(', ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!done || claimed}
                    onClick={() => onClaimDaily(q.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold shrink-0 ${
                      claimed
                        ? 'bg-[#14532d]/60 border border-[#22c55e]/50 text-[#86efac] cursor-default'
                        : done
                          ? 'nso-btn'
                          : 'bg-[#251a13] border border-[#5a422b] text-[#9f8262] cursor-not-allowed'
                    }`}
                  >
                    {claimed ? 'Đã nhận' : done ? 'Nhận thưởng' : `${pct}%`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: VOID BOSS RAIDS (COMPACT + INFO DIALOGS) */}
      {tab === 'boss' && (
        <div className="space-y-3">
          {/* Compact Top Bar */}
          <div className="rounded-xl px-3 py-2 bg-gradient-to-r from-[#2c1242]/95 via-[#1a1019]/95 to-[#401a0c]/95 border border-[#a855f7]/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Moon className="w-4 h-4 text-[#fde047] shrink-0" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-[#f3e8ff] truncate">Phong Ấn Hư Không</span>
                  <button
                    type="button"
                    onClick={() => setShowRuleInfo(true)}
                    className="p-0.5 rounded-full text-[#d8b4fe] hover:text-[#fde047] hover:bg-white/10 transition-colors shrink-0"
                    title="Xem thể lệ Boss Hư Không"
                    aria-label="Thông tin thể lệ Boss Hư Không"
                  >
                    <Info className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-[10px] text-[#d8b4fe]/85 truncate">
                  Mở T7–CN (Tuần) & Ngày 1–3 đầu tháng (Tháng)
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenWorldMap}
              className="px-2.5 py-1.5 rounded-md text-[10px] font-bold bg-[#3b1557] border border-[#d8b4fe]/60 text-[#f3e8ff] hover:bg-[#581c87] shrink-0 whitespace-nowrap"
            >
              Mở Bản Đồ
            </button>
          </div>

          {/* Compact Weekly & Monthly Boss Quest Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {[
              {
                cycleType: 'weekly' as const,
                shortTitle: 'NV Boss Tuần',
                def: WEEKLY_BOSS_QUEST_DEF,
                prog: eventsState.weeklyBossQuest.damage,
                kills: eventsState.weeklyBossQuest.kills,
                claimed: eventsState.weeklyBossQuest.claimed,
                border: 'border-[#fb923c]/65',
                bg: 'bg-[#2a150b]/85',
                accent: 'text-[#fdba74]',
              },
              {
                cycleType: 'monthly' as const,
                shortTitle: 'NV Boss Tháng',
                def: MONTHLY_BOSS_QUEST_DEF,
                prog: eventsState.monthlyBossQuest.damage,
                kills: eventsState.monthlyBossQuest.kills,
                claimed: eventsState.monthlyBossQuest.claimed,
                border: 'border-[#c084fc]/65',
                bg: 'bg-[#221233]/85',
                accent: 'text-[#e9d5ff]',
              },
            ].map((bq) => {
              const done = bq.prog >= bq.def.targetDamage || bq.kills > 0;
              const pct = Math.min(100, Math.round((bq.prog / bq.def.targetDamage) * 100));
              return (
                <div key={bq.cycleType} className={`rounded-xl px-2.5 py-2 border ${bq.bg} ${bq.border} space-y-1.5`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className={`text-[11px] font-bold truncate ${bq.accent}`}>{bq.shortTitle}</span>
                      <button
                        type="button"
                        onClick={() => setInfoQuestCycle(bq.cycleType)}
                        className="p-0.5 rounded-full text-[#cbb08c] hover:text-[#fde047] hover:bg-white/10 transition-colors shrink-0"
                        title="Xem chi tiết phần thưởng nhiệm vụ"
                        aria-label={`Chi tiết ${bq.shortTitle}`}
                      >
                        <Info className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-num text-[#e6cca5]">
                        {fmtShort(bq.prog)}/{fmtShort(bq.def.targetDamage)}
                      </span>
                      <button
                        type="button"
                        disabled={!done || bq.claimed}
                        onClick={() => onClaimBossQuest(bq.cycleType)}
                        className={`px-2.5 py-1 rounded text-[10px] font-bold ${
                          bq.claimed
                            ? 'bg-[#14532d]/60 border border-[#22c55e]/50 text-[#86efac]'
                            : done
                              ? 'nso-btn'
                              : 'bg-[#1f1612] border border-[#574135] text-[#9f8262] cursor-not-allowed'
                        }`}
                      >
                        {bq.claimed ? 'Đã nhận' : done ? 'Nhận' : `${pct}%`}
                      </button>
                    </div>
                  </div>
                  <div className="h-1.5 rounded bg-black/45 overflow-hidden">
                    <div
                      className={`h-full ${bq.cycleType === 'monthly' ? 'bg-gradient-to-r from-[#9333ea] to-[#e879f9]' : 'bg-gradient-to-r from-[#ea580c] to-[#facc15]'}`}
                      style={{ width: `${done ? 100 : pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Compact Boss Raid Cards */}
          {(['weekly', 'monthly'] as const).map((ctype) => {
            const list = eventsState.bosses.filter((b) => b.cycleType === ctype);
            return (
              <div key={ctype} className="space-y-1.5">
                <div className={`text-[11px] font-bold flex items-center gap-1.5 ${
                  ctype === 'monthly' ? 'text-[#e9d5ff]' : 'text-[#fdba74]'
                }`}>
                  {ctype === 'monthly' ? <Sparkles className="w-3.5 h-3.5 text-[#c084fc]" /> : <Flame className="w-3.5 h-3.5 text-[#fb923c]" />}
                  <span>{ctype === 'monthly' ? 'Đại Boss Tháng · Ngày 1–3' : 'Boss Tuần · Thứ 7 – CN'}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {list.map((b) => {
                    const tpl = catalog.mobs[String(b.bossTemplateId)];
                    const img = tpl?.frames?.[0];
                    const isActive = b.status === 'active';
                    return (
                      <div
                        key={b.bossMapId}
                        className={`rounded-xl p-2.5 border space-y-2 ${
                          isActive
                            ? 'bg-[#2e1218]/90 border-[#f87171]'
                            : b.status === 'defeated'
                              ? 'bg-[#1a181e]/85 border-[#4b5563]/65 opacity-80'
                              : 'bg-[#1c1322]/85 border-[#6b21a8]/50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="w-11 h-11 rounded-lg bg-black/50 border border-white/15 flex items-center justify-center shrink-0 overflow-hidden">
                            {img ? (
                              <img src={img} alt={b.name} className="w-10 h-10 object-contain" />
                            ) : (
                              <Flame className="w-5 h-5 text-[#c084fc]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-1">
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="text-xs font-bold text-[#fde047] truncate">
                                  {b.bossTier >= 2 ? '★★ ' : '★ '}
                                  {b.name}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setInfoBossMapId(b.bossMapId)}
                                  className="p-0.5 rounded-full text-[#d8b4fe] hover:text-[#fde047] hover:bg-white/10 transition-colors shrink-0"
                                  title="Xem chi tiết rơi đồ & thưởng"
                                  aria-label={`Thông tin ${b.name}`}
                                >
                                  <Info className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <span className="text-[10px] font-num text-[#cbd5e1] shrink-0">Lv.{b.level}</span>
                            </div>

                            <div className="flex items-center justify-between gap-1 text-[10px]">
                              <span className="text-[#d8b4fe] truncate">{b.element} · {b.hostMapName}</span>
                              <span className={`font-num shrink-0 ${isActive ? 'text-[#fca5a5] font-bold' : 'text-[#cbb08c]'}`}>
                                {isActive
                                  ? `${b.hpPct}% HP`
                                  : b.status === 'defeated'
                                    ? 'Đã hạ'
                                    : formatCountdown(b.nextOpenMs - nowMs)}
                              </span>
                            </div>

                            <div className="h-1.5 rounded bg-black/55 overflow-hidden">
                              <div
                                className={`h-full transition-all duration-300 ${
                                  isActive
                                    ? 'bg-gradient-to-r from-[#dc2626] to-[#fb923c]'
                                    : b.status === 'defeated'
                                      ? 'bg-[#4b5563]'
                                      : 'bg-[#6b21a8]/55'
                                }`}
                                style={{ width: `${isActive ? b.hpPct : b.status === 'defeated' ? 0 : 100}%` }}
                              />
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={b.isLocked}
                          onClick={() => {
                            if (b.isLocked) return;
                            onTravel(b.bossMapId);
                            onClose();
                          }}
                          className={`w-full py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 ${
                            b.isLocked
                              ? 'bg-[#1a131c] border border-[#4c3852] text-[#a78bfa] cursor-not-allowed'
                              : 'bg-gradient-to-r from-[#b91c1c] to-[#ea580c] border border-[#fde047] text-white hover:brightness-110'
                          }`}
                        >
                          {b.isLocked ? (
                            <>
                              <Lock className="w-3 h-3" /> Đang phong ấn
                            </>
                          ) : (
                            <>
                              <Unlock className="w-3 h-3" /> Vào Khe Nứt
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* INFO DIALOG 1: VOID BOSS EVENT RULES */}
      {showRuleInfo && (
        <div
          className="fixed inset-0 z-40 bg-black/65 flex items-center justify-center p-3"
          onClick={() => setShowRuleInfo(false)}
        >
          <div
            className="nso-panel rounded-xl w-full max-w-[440px] p-4 space-y-3 border border-[#c084fc]/70"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#7c5630]/70 pb-2">
              <div className="flex items-center gap-1.5 text-sm font-bold text-[#fde047]">
                <Moon className="w-4 h-4 text-[#e9d5ff]" />
                <span>Thể lệ Phong Ấn Hư Không</span>
              </div>
              <button
                type="button"
                onClick={() => setShowRuleInfo(false)}
                className="p-1 rounded hover:bg-[#52392b] text-[#f1dec0]"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs text-[#e6cca5] leading-relaxed">
              <p>
                • <strong className="text-[#ffd97d]">Lịch mở ấn:</strong> Boss Tuần mở vào{' '}
                <strong className="text-white">Thứ 7 – Chủ nhật</strong>; Đại Boss Tháng mở vào{' '}
                <strong className="text-[#e9d5ff]">Trăng Khuyết (Ngày 1–3 đầu tháng)</strong>.
              </p>
              <p>
                • <strong className="text-[#ffd97d]">Đánh hội đồng toàn server:</strong> Boss xuất hiện 1 lần mỗi chu kỳ với
                máu siêu lớn. Sau khi bị tiêu diệt hoặc hết thời gian sự kiện, khe nứt sẽ phong ấn lại ngay.
              </p>
              <p>
                • <strong className="text-[#86efac]">Thưởng Kết Liễu (Last Hit):</strong> Người tung đòn kết liễu nhận phần
                thưởng Yên & Lượng lớn hơn cả Top #1 sát thương, kèm vật phẩm quý rơi theo hệ của Boss.
              </p>
              <p>
                • <strong className="text-[#7dd3fc]">Đường vào khe nứt:</strong> Leo lên vách đá cao ở cuối map giữ ấn để
                vào thẳng hoặc nhấn nút <strong>Vào Khe Nứt</strong> khi ấn mở.
              </p>
            </div>
            <div className="flex justify-end pt-1">
              <button type="button" onClick={() => setShowRuleInfo(false)} className="nso-btn px-4 py-1.5 rounded-lg text-xs font-bold">
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INFO DIALOG 2: BOSS QUEST DETAIL */}
      {infoQuestCycle && (() => {
        const qDef = infoQuestCycle === 'weekly' ? WEEKLY_BOSS_QUEST_DEF : MONTHLY_BOSS_QUEST_DEF;
        const st = infoQuestCycle === 'weekly' ? eventsState.weeklyBossQuest : eventsState.monthlyBossQuest;
        return (
          <div
            className="fixed inset-0 z-40 bg-black/65 flex items-center justify-center p-3"
            onClick={() => setInfoQuestCycle(null)}
          >
            <div
              className="nso-panel rounded-xl w-full max-w-[400px] p-4 space-y-3 border border-[#f4c87a]/70"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#7c5630]/70 pb-2">
                <span className="text-sm font-bold text-[#ffd97d]">{qDef.title}</span>
                <button
                  type="button"
                  onClick={() => setInfoQuestCycle(null)}
                  className="p-1 rounded hover:bg-[#52392b] text-[#f1dec0]"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2 text-xs text-[#e6cca5]">
                <div>{qDef.description}</div>
                <div className="nso-slot rounded-lg p-2.5 space-y-1 font-num text-[11px]">
                  <div>Sát thương tích lũy: <strong className="text-[#fde047]">{st.damage.toLocaleString('vi-VN')} / {qDef.targetDamage.toLocaleString('vi-VN')}</strong></div>
                  <div>Số lần hạ / Top: <strong className="text-[#86efac]">{st.kills}</strong></div>
                </div>
                <div className="space-y-1 text-[11px]">
                  <div className="font-semibold text-[#ffd97d]">Phần thưởng hoàn thành:</div>
                  <div className="font-num text-[#fde047]">
                    {qDef.yen.toLocaleString('vi-VN')} Yên · {qDef.luong} Lượng · {qDef.exp.toLocaleString('vi-VN')} EXP
                  </div>
                  <div className="text-[#f5ead6]">
                    Vật phẩm: {qDef.items.map((it) => `${it.qty}x ${it.label}`).join(', ')}
                  </div>
                </div>
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={() => setInfoQuestCycle(null)} className="nso-btn px-4 py-1.5 rounded-lg text-xs font-bold">
                  Đóng
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* INFO DIALOG 3: INDIVIDUAL VOID BOSS DETAIL */}
      {inspectedBoss && inspectedBossDef && (() => {
        const tpl = catalog.mobs[String(inspectedBoss.bossTemplateId)];
        const img = tpl?.frames?.[0];
        return (
          <div
            className="fixed inset-0 z-40 bg-black/65 flex items-center justify-center p-3"
            onClick={() => setInfoBossMapId(null)}
          >
            <div
              className="nso-panel rounded-xl w-full max-w-[440px] p-4 space-y-3 border border-[#c084fc]/70"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2 border-b border-[#7c5630]/70 pb-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-11 h-11 rounded-lg bg-black/50 border border-white/15 flex items-center justify-center shrink-0">
                    {img ? <img src={img} alt={inspectedBoss.name} className="w-10 h-10 object-contain" /> : <Flame className="w-5 h-5 text-[#c084fc]" />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#fde047] truncate">
                      {inspectedBoss.bossTier >= 2 ? '★★ ' : '★ '}
                      {inspectedBoss.name} (Lv.{inspectedBoss.level})
                    </div>
                    <div className="text-[11px] text-[#d8b4fe]">
                      {inspectedBoss.element} · Cổng vào: {inspectedBoss.hostMapName}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInfoBossMapId(null)}
                  className="p-1 rounded hover:bg-[#52392b] text-[#f1dec0] shrink-0"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2 text-xs">
                <div className="nso-slot rounded-lg p-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-num">
                    <span className="text-[#cbb08c]">Trạng thái</span>
                    <span className={inspectedBoss.status === 'active' ? 'text-[#fca5a5] font-bold' : 'text-[#e6cca5]'}>
                      {inspectedBoss.status === 'active'
                        ? `HP ${fmtShort(inspectedBoss.currentHp)} / ${fmtShort(inspectedBoss.maxHp)} (${inspectedBoss.hpPct}%)`
                        : inspectedBoss.status === 'defeated'
                          ? 'Đã tiêu diệt (Chờ chu kỳ sau)'
                          : `Đang phong ấn · Mở sau ${formatCountdown(inspectedBoss.nextOpenMs - nowMs)}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/10">
                    <span className="flex items-center gap-1 text-[#fde047]">
                      <Crown className="w-3.5 h-3.5" /> Top #1: <strong>{inspectedBoss.topDamagerName ?? '—'}</strong>
                    </span>
                    <span className="flex items-center gap-1 text-[#86efac]">
                      <Swords className="w-3.5 h-3.5" /> Kết liễu: <strong>{inspectedBoss.finisherName ?? '—'}</strong>
                    </span>
                  </div>
                </div>

                <div className="nso-slot rounded-lg p-2.5 space-y-1.5 text-[11px]">
                  <div className="text-[#cbb08c]">
                    Vật phẩm rơi theo hệ (<strong className="text-[#e9d5ff]">{inspectedBoss.natureLabel}</strong>):{' '}
                    <span className="text-[#fde68a]">
                      {inspectedBossDef.signatureDrops.map((d) => `${d.qty}x ${d.label}`).join(', ')}
                    </span>
                  </div>
                  <div className="text-[#86efac] font-num">
                    Thưởng Kết liễu: {fmtShort(inspectedBossDef.finisherReward.yen)} Yên · {inspectedBossDef.finisherReward.luong} Lượng
                  </div>
                  <div className="text-[#fde047] font-num">
                    Thưởng Top #1 ST: {fmtShort(inspectedBossDef.topDamageReward.yen)} Yên · {inspectedBossDef.topDamageReward.luong} Lượng
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                {!inspectedBoss.isLocked && (
                  <button
                    type="button"
                    onClick={() => {
                      onTravel(inspectedBoss.bossMapId);
                      setInfoBossMapId(null);
                      onClose();
                    }}
                    className="nso-btn px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1"
                  >
                    <Unlock className="w-3.5 h-3.5" /> Vào Khe Nứt
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInfoBossMapId(null)}
                  className="nso-btn-secondary px-4 py-1.5 rounded-lg text-xs font-semibold"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
