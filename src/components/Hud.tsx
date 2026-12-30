import { useEffect, useRef, useState } from 'react';
import {
  Backpack,
  BookMarked,
  BookOpen,
  GraduationCap,
  LayoutGrid,
  LogOut,
  Map as MapIcon,
  Maximize2,
  MessageCircle,
  ScrollText,
  Send,
  Shield,
  Skull,
  Swords,
  Trophy,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  getSkillCooldownMs,
  getSkillManaCost,
  type ChatMessage,
  type GameCatalog,
  type MapTemplate,
  type MobRuntimeState,
  type PrivatePlayerData,
  type PublicPlayerState,
} from '../../shared/types.ts';
import { getActiveQuestDef, getQuestNpcMapName, getQuestNpcName } from '../../shared/tasks.ts';
import { getClassName, getHeadPortraitUrl, getIconUrl } from '../game/assets.ts';
import { renderMiniMap } from '../game/renderer.ts';
import MobileCombatPad from './MobileCombatPad.tsx';
import MobileMenuDialog from './MobileMenuDialog.tsx';
import MobaJoystick from './MobaJoystick.tsx';

export type ActivePanel = null | 'inventory' | 'stats' | 'skills' | 'tasks' | 'worldmap' | 'notebook' | 'leaderboard' | 'npcguide' | 'npc' | 'shop' | 'secretshop' | 'upgrade' | 'social';

interface HudProps {
  player: PrivatePlayerData;
  map: MapTemplate;
  catalog: GameCatalog;
  zoneId: number;
  zoneCounts: number[];
  players: PublicPlayerState[];
  mobs: MobRuntimeState[];
  selectedMob: MobRuntimeState | null;
  chatMessages: ChatMessage[];
  socialBadgeCount: number;
  isSafeMap: boolean;
  onTogglePkMode: () => void;
  onOpenPanel: (panel: ActivePanel) => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
  onSwitchZone: (zone: number) => void;
  onAttack: (skillTemplateId?: number) => void;
  onQuickPotion: (kind: 'hp' | 'mp') => void;
  onSendChat: (text: string, channel: 'map' | 'world') => void;
  onRespawn: () => void;
  onTouchMove: (dir: 'left' | 'right' | 'down' | 'jump', pressed: boolean) => void;
  onTouchVector: (dir: { left: boolean; right: boolean; down: boolean; up: boolean }) => void;
  onPickupNearest: () => void;
  onInteractNearestNpc: () => void;
  hasNearbyNpc: boolean;
  hasNearbyDrop: boolean;
  isMobile: boolean;
  isFullscreen: boolean;
  cooldowns: Record<number, number>;
  fps: number;
  pingMs: number | null;
  onRequestLandscape: () => void;
}

export default function Hud({
  player,
  map,
  catalog,
  zoneId,
  zoneCounts,
  players,
  mobs,
  selectedMob,
  chatMessages,
  socialBadgeCount,
  isSafeMap,
  onTogglePkMode,
  onOpenPanel,
  onOpenAdmin,
  onLogout,
  onSwitchZone,
  onAttack,
  onQuickPotion,
  onSendChat,
  onRespawn,
  onTouchMove,
  onTouchVector,
  onPickupNearest,
  onInteractNearestNpc,
  hasNearbyNpc,
  hasNearbyDrop,
  isMobile,
  isFullscreen,
  cooldowns,
  fps,
  pingMs,
  onRequestLandscape,
}: HudProps) {
  const miniRef = useRef<HTMLCanvasElement | null>(null);
  const [chatText, setChatText] = useState('');
  const [chatChannel, setChatChannel] = useState<'map' | 'world'>('map');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [mobileChatFilter, setMobileChatFilter] = useState<'all' | 'map' | 'world'>('all');
  const [seenChatCount, setSeenChatCount] = useState(0);
  const mobileChatScrollRef = useRef<HTMLDivElement | null>(null);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [cdNow, setCdNow] = useState(() => Date.now());

  const activeEffects = (player.activeEffects ?? []).filter((e) => e.expiresAt > nowTs);
  const hasDesktopActiveCd =
    !isMobile &&
    player.hotbar.some((stid) => stid !== null && (cooldowns[stid] ?? 0) > cdNow);

  useEffect(() => {
    if (!hasDesktopActiveCd) return;
    const id = window.setInterval(() => setCdNow(Date.now()), 80);
    return () => window.clearInterval(id);
  }, [hasDesktopActiveCd]);

  // Also sync cdNow whenever cooldowns map updates so timer starts immediately on cast
  useEffect(() => {
    if (!isMobile) setCdNow(Date.now());
  }, [cooldowns, isMobile]);

  const getDesktopSkillCd = (stid: number) => {
    const skTpl = catalog.skills[String(stid)];
    const skState = player.skills.find((s) => s.templateId === stid);
    const point = skState?.point ?? 1;
    const totalCd = getSkillCooldownMs(skTpl, point);
    const manaCost = getSkillManaCost(stid, skTpl, point);
    const until = cooldowns[stid] ?? 0;
    const remaining = Math.max(0, until - cdNow);
    const pct = remaining > 0 ? Math.min(1, remaining / totalCd) : 0;
    return { skTpl, remaining, pct, notEnoughMana: player.mp < manaCost };
  };

  const formatCdLabel = (ms: number) => (ms >= 10000 ? `${Math.ceil(ms / 1000)}s` : `${(ms / 1000).toFixed(1)}`);

  useEffect(() => {
    if (mobileChatOpen) {
      setSeenChatCount(chatMessages.length);
      const el = mobileChatScrollRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [mobileChatOpen, chatMessages.length]);

  const unreadChatCount = isMobile && !mobileChatOpen ? Math.max(0, chatMessages.length - seenChatCount) : 0;

  useEffect(() => {
    if ((player.activeEffects?.length ?? 0) === 0) return;
    const id = window.setInterval(() => setNowTs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [player.activeEffects?.length]);

  const formatEffectRemaining = (expiresAt: number) => {
    const ms = Math.max(0, expiresAt - nowTs);
    const totalSec = Math.ceil(ms / 1000);
    if (totalSec >= 86400) {
      const d = Math.floor(totalSec / 86400);
      const h = Math.floor((totalSec % 86400) / 3600);
      return `${d}d${h}h`;
    }
    if (totalSec >= 3600) {
      const h = Math.floor(totalSec / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      return `${h}h${m}m`;
    }
    if (totalSec >= 60) {
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      return `${m}:${String(s).padStart(2, '0')}`;
    }
    return `${totalSec}s`;
  };

  const hpPct = Math.max(0, Math.min(100, (player.hp / Math.max(1, player.maxHp)) * 100));
  const mpPct = Math.max(0, Math.min(100, (player.mp / Math.max(1, player.maxMp)) * 100));
  const rawExpPct = (player.exp / Math.max(1, player.expToNext)) * 100;
  const expPct = Math.max(0, Math.min(100, rawExpPct));
  const isNegativeExp = player.exp < 0;
  const expLabel = isNegativeExp
    ? rawExpPct.toFixed(2)
    : expPct < 1 && expPct > 0
      ? expPct.toFixed(2)
      : expPct.toFixed(1);
  const pkPoints = player.pkPoints ?? 0;
  const pkMobProgress = player.pkMobProgress ?? 0;
  const pkLocked = pkPoints >= 10;
  const pkPct = Math.max(0, Math.min(100, (pkPoints / 10) * 100));

  const hpCount = player.bag
    .filter((i) => catalog.items[String(i.templateId)]?.type === 16)
    .reduce((sum, i) => sum + i.quantity, 0);
  const mpCount = player.bag
    .filter((i) => catalog.items[String(i.templateId)]?.type === 17)
    .reduce((sum, i) => sum + i.quantity, 0);

  const activeQuest = getActiveQuestDef(player.task.taskId);
  const questNpcName = getQuestNpcName(activeQuest.npcId);
  const questNpcMap = getQuestNpcMapName(activeQuest.npcMapId);
  const questStep = player.task.step;

  useEffect(() => {
    const canvas = miniRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderMiniMap(ctx, canvas.width, canvas.height, map, players, player.id, mobs);
  }, [map, players, player.id, mobs]);

  function handleChatSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!chatText.trim()) return;
    onSendChat(chatText.trim(), chatChannel);
    setChatText('');
  }

  const pendingUnspentPoints = player.potentialPoints + player.skillPoints;
  const fpsTone = fps >= 50 ? 'text-[#4ade80]' : fps >= 30 ? 'text-[#facc15]' : 'text-[#f87171]';
  const pingTone =
    pingMs === null
      ? 'text-[#cbb08c]'
      : pingMs < 80
        ? 'text-[#4ade80]'
        : pingMs < 160
          ? 'text-[#facc15]'
          : 'text-[#f87171]';

  // Dedicated streamlined Mobile MOBA HUD (Desktop web UI below remains completely untouched)
  if (isMobile) {
    return (
      <div
        className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2"
        style={{
          paddingLeft: 'max(0.5rem, env(safe-area-inset-left))',
          paddingRight: 'max(0.5rem, env(safe-area-inset-right))',
          paddingTop: 'max(0.4rem, env(safe-area-inset-top))',
          paddingBottom: 'max(0.4rem, env(safe-area-inset-bottom))',
        }}
      >
        {/* MOBILE TOP ROW: Avatar/Stats/Quest (Left) + Target Mob (Center) + Info Hub Button (Right) */}
        <div className="flex items-start justify-between gap-2">
          {/* Top-Left: Avatar, Lv, HP, Chakra, Yen, EXP & Quest */}
          <div className="pointer-events-auto flex flex-col items-start gap-1 max-w-[240px]">
            <div className="nso-panel rounded-xl px-2 py-1.5 flex items-center gap-2 w-full">
              <button
                type="button"
                onClick={() => onOpenPanel('stats')}
                className="relative w-10 h-10 rounded-lg nso-slot flex items-center justify-center shrink-0"
                title="Thông tin nhân vật"
              >
                <img
                  src={getHeadPortraitUrl(player.hair, player.gender)}
                  alt={player.name}
                  className="w-8 h-8 object-contain pixelated"
                />
                <span className="absolute -bottom-1 -right-1 px-1 bg-[#8f5520] border border-[#f4c87a] rounded text-[9px] font-bold font-num text-white leading-tight">
                  {player.level}
                </span>
              </button>

              <div className="flex-1 min-w-0 space-y-0.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-[#ffd97d] truncate">{player.name}</span>
                  <span className="text-[9px] text-[#d6ba92] shrink-0">{getClassName(player.classId)}</span>
                </div>

                {/* HP Bar */}
                <div className="relative h-2.5 rounded bg-[#1a0d0d] border border-[#6e3838] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#b91c1c] to-[#ef4444] transition-all duration-150"
                    style={{ width: `${hpPct}%` }}
                  />
                  <span className="absolute inset-0 flex items-center justify-center text-[8px] font-bold font-num text-white drop-shadow">
                    {Math.round(player.hp)}/{Math.round(player.maxHp)}
                  </span>
                </div>

                {/* Chakra (MP) Bar */}
                <div className="relative h-2 rounded bg-[#0d1424] border border-[#314a7a] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#1d4ed8] to-[#38bdf8] transition-all duration-150"
                    style={{ width: `${mpPct}%` }}
                  />
                  <span className="absolute inset-0 flex items-center justify-center text-[7px] font-bold font-num text-white drop-shadow">
                    {Math.round(player.mp)}/{Math.round(player.maxMp)}
                  </span>
                </div>

                {/* EXP Bar */}
                <div className="relative h-2 rounded bg-[#1b1609] border border-[#785a1c] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#b45309] via-[#eab308] to-[#fde047] transition-all duration-150"
                    style={{ width: `${expPct}%` }}
                  />
                  <span className={`absolute inset-0 flex items-center justify-center text-[7px] font-bold font-num drop-shadow ${isNegativeExp ? 'text-[#fca5a5]' : 'text-white'}`}>
                    EXP {expLabel}%
                  </span>
                </div>

                {/* Yen */}
                <div className="flex items-center justify-between gap-1 text-[9px] font-num text-[#f2dfb9]">
                  <span className="text-[#fde047] truncate">{player.yen.toLocaleString('vi-VN')} Yên</span>
                  <span className={`shrink-0 ${isNegativeExp ? 'text-[#f87171]' : 'text-[#d6ba92]'}`}>
                    {Math.round(player.exp).toLocaleString('vi-VN')}/{Math.round(player.expToNext).toLocaleString('vi-VN')}
                  </span>
                </div>
              </div>
            </div>

            {/* Hiếu chiến bar (Mobile) */}
            {(pkPoints > 0 || player.pkMode) && (
              <div className="w-full rounded-lg bg-[#240d0d]/92 border border-[#ef4444]/85 px-2 py-1 space-y-0.5">
                <div className="flex items-center justify-between text-[9px] font-bold">
                  <span className="text-[#fca5a5] flex items-center gap-1">
                    <Skull className="w-3 h-3" />
                    Hiếu chiến {pkPoints}/10
                  </span>
                  <span className="text-[#fde68a] font-num">
                    {pkLocked ? 'Khóa HP/MP/Ăn!' : `Farm ${pkMobProgress}/5`}
                  </span>
                </div>
                <div className="h-1.5 rounded bg-[#140707] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${pkLocked ? 'bg-[#ef4444]' : 'bg-gradient-to-r from-[#b91c1c] to-[#f97316]'}`}
                    style={{ width: `${pkPct}%` }}
                  />
                </div>
              </div>
            )}

            {/* Active Timed Consumables / Buffs Strip (Mobile) */}
            {activeEffects.length > 0 && (
              <div className="flex items-center gap-1 flex-wrap">
                {activeEffects.map((eff) => {
                  const pct = Math.max(0, Math.min(100, ((eff.expiresAt - nowTs) / Math.max(1, eff.durationMs)) * 100));
                  return (
                    <div
                      key={eff.id}
                      className="relative flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#1e140d]/90 border border-[#b8893f]/85 shadow-sm overflow-hidden"
                      title={`${eff.name}${eff.hpPerTick > 0 ? ` · +${eff.hpPerTick} HP/0.5s` : ''}${eff.mpPerTick > 0 ? ` · +${eff.mpPerTick} MP/0.5s` : ''}${eff.expMult && eff.expMult > 1 ? ` · x${eff.expMult} EXP` : ''}`}
                    >
                      <div
                        className={`absolute bottom-0 left-0 h-[2px] ${
                          eff.kind === 'hp_regen'
                            ? 'bg-[#ef4444]'
                            : eff.kind === 'food'
                              ? 'bg-[#22c55e]'
                              : eff.kind === 'exp_buff'
                                ? 'bg-[#a855f7]'
                                : eff.kind === 'boss_aura'
                                  ? eff.id === 'boss_aura_red' ? 'bg-[#ef4444]' : 'bg-[#facc15]'
                                  : 'bg-[#facc15]'
                        }`}
                        style={{ width: eff.kind === 'boss_aura' ? '100%' : `${pct}%` }}
                      />
                      {eff.kind === 'boss_aura' ? (
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            eff.id === 'boss_aura_red'
                              ? 'bg-[#ef4444] shadow-[0_0_6px_#ef4444]'
                              : 'bg-[#facc15] shadow-[0_0_6px_#facc15]'
                          }`}
                        />
                      ) : (
                        <img src={getIconUrl(eff.iconId)} alt={eff.name} className="w-4 h-4 pixelated shrink-0" />
                      )}
                      <span className="text-[9px] font-num font-bold text-[#fef3c7] leading-none">
                        {eff.kind === 'boss_aura' ? '∞' : formatEffectRemaining(eff.expiresAt)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Compact Quest Card */}
            <button
              type="button"
              onClick={() => onOpenPanel('tasks')}
              className={`w-full text-left rounded-lg px-2 py-1 active:scale-[0.99] border ${
                questStep === 2
                  ? 'bg-[#0f291e]/90 border-[#22c55e]/85'
                  : questStep === 0
                    ? 'bg-[#172336]/90 border-[#38bdf8]/80'
                    : 'bg-[#1f150e]/82 border-[#7c5630]/80'
              }`}
            >
              <div className="text-[10px] font-bold text-[#ffd97d] truncate">
                {activeQuest.repeatable ? '∞' : `#${activeQuest.id + 1}/100`} · {activeQuest.name}
              </div>
              <div className={`text-[9px] truncate ${questStep === 2 ? 'text-[#86efac] font-semibold' : questStep === 0 ? 'text-[#7dd3fc] font-semibold' : 'text-[#e5cfa8]'}`}>
                {questStep === 0
                  ? `Gặp ${questNpcName} (${questNpcMap}) nhận NV`
                  : questStep === 2
                    ? `Xong! Về gặp ${questNpcName} (${questNpcMap}) nhận quà`
                    : `${activeQuest.targetLabel} (${Math.min(player.task.count, activeQuest.requiredCount)}/${activeQuest.requiredCount})`}
              </div>
            </button>
          </div>

          {/* Center-Top: Selected Target Mob Bar on Mobile */}
          {selectedMob && selectedMob.alive && (
            <div className="nso-panel rounded-lg px-2.5 py-1 flex flex-col items-center min-w-[125px] max-w-[180px]">
              <span className="text-[10px] font-bold text-[#fde68a] truncate max-w-full">
                {catalog.mobs[String(selectedMob.templateId)]?.name ?? 'Quái'} Lv.{selectedMob.level}
              </span>
              <div className="w-full h-2 rounded bg-[#1a0d0d] border border-[#6e3838] overflow-hidden mt-0.5">
                <div
                  className="h-full bg-gradient-to-r from-[#dc2626] to-[#f97316]"
                  style={{ width: `${Math.max(0, (selectedMob.hp / Math.max(1, selectedMob.maxHp)) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {/* Top-Right: Map Tag + Fullscreen Rotate + Chat + Menu + FPS/Ping */}
          <div className="pointer-events-auto flex flex-col items-end gap-1">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setMobileChatOpen(false);
                  setMobileMenuOpen(false);
                  onOpenPanel('worldmap');
                }}
                className="nso-panel border-[#7c5630] hover:border-[#f4b942] rounded-xl px-2.5 h-11 text-right max-w-[136px] flex flex-col justify-center shadow-md border transition-colors"
                title="Mở bản đồ thế giới"
                aria-label="Mở bản đồ thế giới"
              >
                <div className="text-[10px] font-bold text-[#ffd97d] truncate leading-tight">
                  {map.name}
                </div>
                <div className="text-[9px] font-num text-[#7dd3fc] whitespace-nowrap leading-tight">
                  Khu chung · {players.length} ng
                </div>
              </button>

              {!isFullscreen && (
                <button
                  type="button"
                  onClick={onRequestLandscape}
                  className="nso-btn-secondary w-11 h-11 rounded-xl flex items-center justify-center shadow-md"
                  title="Toàn màn hình & Xoay ngang"
                  aria-label="Toàn màn hình"
                >
                  <Maximize2 className="w-4 h-4 text-[#ffd97d]" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setMobileChatOpen((v) => !v);
                }}
                className={`relative w-11 h-11 rounded-xl flex items-center justify-center shadow-md ${
                  mobileChatOpen ? 'nso-btn' : 'nso-btn-secondary'
                }`}
                title="Mở khung chat"
                aria-label="Mở khung chat"
              >
                <MessageCircle className="w-5 h-5 text-[#ffd97d]" />
                {unreadChatCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#ef4444] border border-[#fecaca] text-[9px] font-bold text-white flex items-center justify-center font-num">
                    {unreadChatCount > 9 ? '9+' : unreadChatCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileChatOpen(false);
                  setMobileMenuOpen(false);
                  onOpenPanel('social');
                }}
                className="relative nso-btn-secondary w-11 h-11 rounded-xl flex items-center justify-center shadow-md"
                title="Người chơi & Bạn bè"
                aria-label="Người chơi & Bạn bè"
              >
                <Users className="w-5 h-5 text-[#ffd97d]" />
                {socialBadgeCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#dc2626] border border-[#fecaca] text-[9px] font-bold text-white flex items-center justify-center font-num">
                    {socialBadgeCount > 9 ? '9+' : socialBadgeCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileChatOpen(false);
                  setMobileMenuOpen(true);
                }}
                className="relative nso-btn w-11 h-11 rounded-xl flex items-center justify-center shadow-md"
                title="Mở bảng thông tin & tính năng"
                aria-label="Mở menu thông tin"
              >
                <LayoutGrid className="w-5 h-5" />
                {pendingUnspentPoints > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#dc2626] border border-[#fecaca] text-[9px] font-bold text-white flex items-center justify-center font-num">
                    {pendingUnspentPoints}
                  </span>
                )}
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isSafeMap && !player.pkMode}
                onClick={onTogglePkMode}
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border flex items-center gap-1 shadow-sm transition-colors ${
                  player.pkMode
                    ? 'bg-[#991b1b] border-[#fca5a5] text-white'
                    : isSafeMap
                      ? 'bg-[#1a110b]/60 border-[#5a422b]/60 text-[#8a6e51] opacity-70'
                      : 'bg-[#1a110b]/85 border-[#991b1b]/80 text-[#fca5a5]'
                }`}
                title={isSafeMap ? 'Không thể bật Đồ sát trong Làng/Trường' : 'Bật/Tắt Đồ sát tự đánh'}
              >
                <Skull className="w-3 h-3" />
                {player.pkMode ? 'Đồ sát: BẬT' : 'Đồ sát'}
              </button>
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#1a110b]/82 border border-[#7c5630]/75 text-[10px] font-num font-semibold shadow-sm">
                <span className={fpsTone}>FPS {fps}</span>
                <span className="text-[#6e4c2d]" aria-hidden="true">|</span>
                <span className={pingTone}>{pingMs === null ? 'Ping --' : `${pingMs}ms`}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Dead Overlay */}
        {player.hp <= 0 && (
          <div className="pointer-events-auto fixed inset-0 z-40 bg-black/55 flex items-center justify-center p-4">
            <div className="nso-panel rounded-xl px-6 py-5 text-center space-y-3 max-w-[320px]">
              <h2 className="font-display text-xl font-bold text-[#f87171]">Bạn đã kiệt sức</h2>
              <p className="text-xs text-[#e5cfa8]">Nhấn hồi sinh để quay về điểm lưu tọa độ tại làng.</p>
              <button type="button" onClick={onRespawn} className="nso-btn px-6 py-2.5 rounded-lg text-sm font-bold">
                Hồi sinh về làng
              </button>
            </div>
          </div>
        )}

        {/* MOBILE BOTTOM ROW: MOBA Joystick (Left) & Combat Skill Wheel (Right) */}
        <div className="flex items-end justify-between gap-2 mt-auto">
          <div className="pointer-events-auto pl-1 pb-0.5">
            <MobaJoystick
              onDirectionChange={onTouchVector}
              onJump={() => {
                onTouchMove('jump', true);
                window.setTimeout(() => onTouchMove('jump', false), 60);
              }}
            />
          </div>

          <MobileCombatPad
            player={player}
            catalog={catalog}
            hpCount={hpCount}
            mpCount={mpCount}
            cooldowns={cooldowns}
            hasNearbyNpc={hasNearbyNpc}
            hasNearbyDrop={hasNearbyDrop}
            onAttack={onAttack}
            onJump={() => {
              onTouchMove('jump', true);
              window.setTimeout(() => onTouchMove('jump', false), 60);
            }}
            onQuickPotion={onQuickPotion}
            onPickupNearest={onPickupNearest}
            onInteractNearestNpc={onInteractNearestNpc}
            onOpenSkills={() => onOpenPanel('skills')}
          />
        </div>

        {/* Dedicated Standalone Mobile Chat Panel (separate from Menu/Settings) */}
        {mobileChatOpen && (
          <div
            className="pointer-events-auto fixed inset-0 z-40 bg-black/45 flex items-start justify-center p-2.5 pt-14"
            onClick={() => setMobileChatOpen(false)}
          >
            <div
              className="nso-panel rounded-xl w-full max-w-[440px] flex flex-col overflow-hidden text-[#f5ead6] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              {/* Chat Header */}
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#7c5630]/80 bg-[#1f150e]/90">
                <div className="flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-[#ffd97d]" />
                  <span className="font-display text-xs font-bold text-[#ffd97d]">Khung Chat</span>
                </div>
                <div className="flex items-center gap-1">
                  {(['all', 'map', 'world'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setMobileChatFilter(tab)}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                        mobileChatFilter === tab
                          ? 'bg-[#8f5520] border-[#f4c87a] text-white'
                          : 'bg-[#1a120c] border-[#6e4c2d] text-[#d4b891]'
                      }`}
                    >
                      {tab === 'all' ? 'Tất cả' : tab === 'map' ? 'Khu' : 'Thế giới'}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setMobileChatOpen(false)}
                    className="ml-1 w-8 h-8 rounded-lg hover:bg-[#52392b] flex items-center justify-center text-[#f1dec0]"
                    aria-label="Đóng chat"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Chat History */}
              <div
                ref={mobileChatScrollRef}
                className="h-[170px] max-h-[38dvh] overflow-y-auto nso-scroll px-3 py-2 space-y-1 text-xs leading-snug bg-[#140e09]/65"
              >
                {(() => {
                  const filtered = chatMessages.filter((m) =>
                    mobileChatFilter === 'all' ? true : m.channel === mobileChatFilter,
                  );
                  if (filtered.length === 0) {
                    return (
                      <div className="text-[#8a6e51] text-[11px] py-4 text-center">
                        Chưa có tin nhắn nào. Hãy bắt đầu trò chuyện!
                      </div>
                    );
                  }
                  return filtered.slice(-40).map((m) => (
                    <div key={m.id} className="break-words">
                      <span
                        className={
                          m.channel === 'system'
                            ? 'text-[#fde047] font-semibold'
                            : m.channel === 'world'
                              ? 'text-[#f9a8d4] font-semibold'
                              : 'text-[#7dd3fc] font-semibold'
                        }
                      >
                        {m.channel === 'world' ? '[TG] ' : m.channel === 'map' ? '[Khu] ' : ''}
                        {m.senderName}:
                      </span>{' '}
                      <span className="text-[#f5ead6]/95">{m.text}</span>
                    </div>
                  ));
                })()}
              </div>

              {/* Chat Input Form */}
              <form
                onSubmit={handleChatSubmit}
                className="flex items-center gap-1.5 p-2 border-t border-[#7c5630]/80 bg-[#1f150e]/90"
              >
                <button
                  type="button"
                  onClick={() => setChatChannel((c) => (c === 'map' ? 'world' : 'map'))}
                  className="min-h-[40px] px-2.5 text-[11px] font-bold rounded-lg bg-[#2a1c13] border border-[#6e4c2d] text-[#ffd97d] whitespace-nowrap"
                  title="Đổi kênh gửi"
                >
                  {chatChannel === 'map' ? 'Khu' : 'TG'}
                </button>
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder={chatChannel === 'map' ? 'Nhắn trong khu...' : 'Nhắn toàn thế giới...'}
                  maxLength={120}
                  className="flex-1 min-w-0 min-h-[40px] px-2.5 text-xs rounded-lg bg-[#140e09] border border-[#6e4c2d] text-white placeholder-[#8a6e51] focus:outline-none focus:border-[#f4b942]"
                />
                <button
                  type="submit"
                  className="min-h-[40px] min-w-[44px] rounded-lg bg-[#8f5520] hover:bg-[#a96426] text-white flex items-center justify-center"
                  title="Gửi tin nhắn"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Unified Mobile Menu & Settings Dialog (Chat removed & separated) */}
        {mobileMenuOpen && (
          <MobileMenuDialog
            player={player}
            map={map}
            zoneId={zoneId}
            zoneCounts={zoneCounts}
            socialBadgeCount={socialBadgeCount}
            isFullscreen={isFullscreen}
            onClose={() => setMobileMenuOpen(false)}
            onOpenPanel={onOpenPanel}
            onSwitchZone={onSwitchZone}
            onRequestLandscape={onRequestLandscape}
            onOpenAdmin={onOpenAdmin}
            onLogout={onLogout}
          />
        )}
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-3">
      {/* TOP ROW */}
      <div className="flex items-start justify-between gap-2">
        {/* Top-Left: Classic NSO Character Bar + Timed Effect Countdowns */}
        <div className="pointer-events-auto flex flex-col items-start gap-1.5 max-w-[320px]">
        <div className="nso-panel rounded-xl px-2.5 py-2 flex items-center gap-2.5 w-full">
          <button
            type="button"
            onClick={() => onOpenPanel('stats')}
            className="relative w-12 h-12 rounded-lg nso-slot flex items-center justify-center shrink-0 hover:border-[#f4b942] transition-colors"
            title="Nhân vật (C)"
          >
            <img
              src={getHeadPortraitUrl(player.hair, player.gender)}
              alt={player.name}
              className="w-10 h-10 object-contain pixelated"
            />
            <span className="absolute -bottom-1 -right-1 px-1.5 py-0.2 bg-[#8f5520] border border-[#f4c87a] rounded text-[10px] font-bold font-num text-white leading-tight">
              {player.level}
            </span>
          </button>

          <div className="flex-1 min-w-[175px] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#ffd97d] truncate max-w-[120px]">{player.name}</span>
              <span className="text-[10px] text-[#d6ba92] truncate">{getClassName(player.classId)}</span>
            </div>

            {/* HP Bar */}
            <div className="relative h-3 rounded bg-[#1a0d0d] border border-[#6e3838] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#b91c1c] to-[#ef4444] transition-all duration-150"
                style={{ width: `${hpPct}%` }}
              />
              <span className="absolute inset-0 flex items-center justify-center text-[9px] font-bold font-num text-white drop-shadow">
                HP {Math.round(player.hp)}/{Math.round(player.maxHp)}
              </span>
            </div>

            {/* MP Bar */}
            <div className="relative h-2.5 rounded bg-[#0d1424] border border-[#314a7a] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#1d4ed8] to-[#38bdf8] transition-all duration-150"
                style={{ width: `${mpPct}%` }}
              />
              <span className="absolute inset-0 flex items-center justify-center text-[8px] font-bold font-num text-white drop-shadow">
                MP {Math.round(player.mp)}/{Math.round(player.maxMp)}
              </span>
            </div>

            {/* Visual EXP Progress Bar */}
            <div className="relative h-2.5 rounded bg-[#1b1609] border border-[#8a6520] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#b45309] via-[#eab308] to-[#fde047] transition-all duration-150"
                style={{ width: `${expPct}%` }}
              />
              <span className={`absolute inset-0 flex items-center justify-center text-[8px] font-bold font-num drop-shadow ${isNegativeExp ? 'text-[#fca5a5]' : 'text-white'}`}>
                EXP {Math.round(player.exp).toLocaleString('vi-VN')}/{Math.round(player.expToNext).toLocaleString('vi-VN')} ({expLabel}%)
              </span>
            </div>

            {/* Currencies */}
            <div className="flex items-center justify-between gap-2 text-[10px] font-num text-[#f2dfb9]">
              <span className="text-[#fde047]">{player.yen.toLocaleString('vi-VN')} Yên</span>
              <span className="text-[#7dd3fc]">{player.mobsKilled.toLocaleString('vi-VN')} quái</span>
            </div>
          </div>
        </div>

        {/* Hiếu chiến bar (Desktop) */}
        {(pkPoints > 0 || player.pkMode) && (
          <div className="w-full rounded-xl bg-[#240d0d]/92 border border-[#ef4444]/85 px-3 py-1.5 space-y-1 shadow-md">
            <div className="flex items-center justify-between text-[10px] font-bold">
              <span className="text-[#fca5a5] flex items-center gap-1">
                <Skull className="w-3.5 h-3.5" />
                Hiếu chiến: {pkPoints}/10
              </span>
              <span className={pkLocked ? 'text-[#f87171]' : 'text-[#fde68a]'}>
                {pkLocked ? 'KHÓA HP/MP/Thức ăn!' : `Farm ${pkMobProgress}/5 quái giảm 1`}
              </span>
            </div>
            <div className="h-2 rounded bg-[#140707] border border-[#6e2424] overflow-hidden">
              <div
                className={`h-full transition-all duration-200 ${pkLocked ? 'bg-[#ef4444]' : 'bg-gradient-to-r from-[#b91c1c] to-[#f97316]'}`}
                style={{ width: `${pkPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Active Timed Consumables / Buffs Strip (Desktop) */}
        {activeEffects.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {activeEffects.map((eff) => {
              const pct = Math.max(0, Math.min(100, ((eff.expiresAt - nowTs) / Math.max(1, eff.durationMs)) * 100));
              const descParts = [eff.name];
              if (eff.hpPerTick > 0) descParts.push(`+${eff.hpPerTick} HP/0.5s`);
              if (eff.mpPerTick > 0) descParts.push(`+${eff.mpPerTick} MP/0.5s`);
              if (eff.atkMult && eff.atkMult > 1) descParts.push(`+${Math.round((eff.atkMult - 1) * 100)}% Lực đánh`);
              if (eff.expMult && eff.expMult > 1) descParts.push(`x${eff.expMult} EXP`);
              return (
                <div
                  key={eff.id}
                  className="relative flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#1e140d]/92 border border-[#c89643]/85 shadow-md overflow-hidden"
                  title={descParts.join(' · ')}
                >
                  <div
                    className={`absolute bottom-0 left-0 h-[2px] ${
                      eff.kind === 'hp_regen'
                        ? 'bg-[#ef4444]'
                        : eff.kind === 'food'
                          ? 'bg-[#22c55e]'
                          : eff.kind === 'exp_buff'
                            ? 'bg-[#a855f7]'
                            : eff.kind === 'boss_aura'
                              ? eff.id === 'boss_aura_red' ? 'bg-[#ef4444]' : 'bg-[#facc15]'
                              : 'bg-[#facc15]'
                    }`}
                    style={{ width: eff.kind === 'boss_aura' ? '100%' : `${pct}%` }}
                  />
                  {eff.kind === 'boss_aura' ? (
                    <span
                      className={`w-3.5 h-3.5 rounded-full shrink-0 ${
                        eff.id === 'boss_aura_red'
                          ? 'bg-[#ef4444] shadow-[0_0_8px_#ef4444]'
                          : 'bg-[#facc15] shadow-[0_0_8px_#facc15]'
                      }`}
                    />
                  ) : (
                    <img src={getIconUrl(eff.iconId)} alt={eff.name} className="w-5 h-5 pixelated shrink-0" />
                  )}
                  <div className="flex flex-col leading-tight">
                    <span className="text-[9px] font-semibold text-[#ffd97d] max-w-[78px] truncate">{eff.name}</span>
                    <span className="text-[10px] font-num font-bold text-[#fef3c7]">
                      {eff.kind === 'boss_aura' ? 'Vĩnh viễn' : formatEffectRemaining(eff.expiresAt)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        </div>

        {/* Center-top: Selected Target Mob Bar */}
        {selectedMob && selectedMob.alive && (
          <div className="hidden md:flex nso-panel rounded-lg px-3 py-1.5 items-center gap-2.5">
            <span className="text-xs font-bold text-[#fde68a]">
              {catalog.mobs[String(selectedMob.templateId)]?.name ?? 'Quái'} Lv.{selectedMob.level}
            </span>
            <div className="w-28 h-2.5 rounded bg-[#1a0d0d] border border-[#6e3838] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#dc2626] to-[#f97316]"
                style={{ width: `${Math.max(0, (selectedMob.hp / Math.max(1, selectedMob.maxHp)) * 100)}%` }}
              />
            </div>
            <span className="text-[10px] font-num text-white">
              {selectedMob.hp}/{selectedMob.maxHp}
            </span>
          </div>
        )}

        {/* Top-Right: Authentic Mini-Map & Zone Switcher */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5">
          <div className="nso-panel rounded-xl p-1.5 w-[178px]">
            <div className="flex items-center justify-between gap-1 px-1 mb-1">
              <span className="text-[11px] font-bold text-[#ffd97d] truncate max-w-[112px]">
                {map.name}
              </span>
              <span className="text-[10px] font-num px-1.5 py-0.5 rounded bg-[#211610] border border-[#7c5630] text-[#7dd3fc] whitespace-nowrap">
                Khu chung
              </span>
            </div>
            <div
              onClick={() => onOpenPanel('worldmap')}
              className="relative cursor-pointer rounded overflow-hidden border border-[#7c5630]"
              title="Mở bản đồ thế giới (M)"
            >
              <canvas ref={miniRef} width={162} height={68} className="block w-full h-[68px]" />
              <span className="absolute bottom-0.5 left-1 text-[9px] font-num font-bold drop-shadow bg-[#140e09]/65 px-1 rounded">
                <span className={fpsTone}>{fps} FPS</span>
                <span className="text-[#8a6e51] mx-0.5">·</span>
                <span className={pingTone}>{pingMs === null ? '--' : `${pingMs}ms`}</span>
              </span>
              <span className="absolute bottom-0.5 right-1 text-[9px] font-num text-[#fef08a]/90 drop-shadow">
                {players.length} người
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isSafeMap && !player.pkMode}
              onClick={onTogglePkMode}
              className={`h-8 px-2 rounded-lg text-[10px] font-bold border flex items-center gap-1 transition-colors ${
                player.pkMode
                  ? 'bg-[#991b1b] border-[#fca5a5] text-white shadow-[0_0_8px_rgba(239,68,68,0.65)]'
                  : isSafeMap
                    ? 'nso-btn-secondary opacity-50 cursor-not-allowed text-[#9f8262]'
                    : 'nso-btn-secondary border-[#991b1b]/80 text-[#fca5a5] hover:border-[#ef4444]'
              }`}
              title={
                isSafeMap
                  ? 'Không thể bật Đồ sát trong Làng hoặc Trường học'
                  : player.pkMode
                    ? 'Tắt chế độ Đồ sát'
                    : 'Bật Đồ sát (tự động tấn công người chơi bật PK trong tầm)'
              }
            >
              <Skull className="w-3.5 h-3.5" />
              <span>{player.pkMode ? 'Đồ sát' : 'PK'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenPanel('npcguide')}
              className="nso-btn-secondary w-8 h-8 rounded-lg flex items-center justify-center"
              title="Thông tin NPC & Trường học (N)"
            >
              <GraduationCap className="w-4 h-4 text-[#ffd97d]" />
            </button>
            <button
              type="button"
              onClick={() => onOpenPanel('leaderboard')}
              className="nso-btn-secondary w-8 h-8 rounded-lg flex items-center justify-center"
              title="Bảng xếp hạng"
            >
              <Trophy className="w-4 h-4 text-[#ffd97d]" />
            </button>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="nso-btn-secondary w-8 h-8 rounded-lg flex items-center justify-center"
              title="Quản trị máy chủ"
            >
              <Shield className="w-4 h-4 text-[#ffd97d]" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="nso-btn-secondary w-8 h-8 rounded-lg flex items-center justify-center hover:border-[#ef4444]"
              title="Đăng xuất"
            >
              <LogOut className="w-4 h-4 text-[#fca5a5]" />
            </button>
          </div>
        </div>
      </div>

      {/* Active Quest compact hint (left side) */}
      <button
        type="button"
        onClick={() => onOpenPanel('tasks')}
        className={`pointer-events-auto self-start mt-1.5 hidden sm:flex flex-col items-start text-left rounded-lg px-2.5 py-1.5 max-w-[280px] border transition-colors ${
          questStep === 2
            ? 'bg-[#0f291e]/85 hover:bg-[#133828]/95 border-[#22c55e]/85'
            : questStep === 0
              ? 'bg-[#172336]/85 hover:bg-[#1d2e47]/95 border-[#38bdf8]/80'
              : 'bg-[#1f150e]/75 hover:bg-[#2a1c13]/90 border-[#7c5630]/75'
        }`}
      >
        <span className="text-[10px] font-bold text-[#ffd97d] line-clamp-1">
          {activeQuest.repeatable ? '∞' : `#${activeQuest.id + 1}/100`} · {activeQuest.name}
        </span>
        {questStep === 0 ? (
          <>
            <span className="text-[10px] font-semibold text-[#7dd3fc] line-clamp-1">
              Chưa nhận · Gặp {questNpcName}
            </span>
            <span className="text-[9px] text-[#bae6fd] line-clamp-1">
              Vị trí: {questNpcMap}
            </span>
          </>
        ) : questStep === 2 ? (
          <>
            <span className="text-[10px] font-semibold text-[#86efac] line-clamp-1">
              ✓ Đã xong mục tiêu! Về gặp {questNpcName}
            </span>
            <span className="text-[9px] text-[#bbf7d0] line-clamp-1">
              Trả NV & nhận thưởng tại: {questNpcMap}
            </span>
          </>
        ) : (
          <>
            <span className="text-[10px] text-[#e5cfa8] line-clamp-1">
              {activeQuest.targetLabel} ({Math.min(player.task.count, activeQuest.requiredCount)}/{activeQuest.requiredCount})
            </span>
            <span className="text-[9px] text-[#c7a982] line-clamp-1">
              {activeQuest.locationHint} · Trả tại {questNpcName}
            </span>
          </>
        )}
      </button>

      {/* Dead Overlay */}
      {player.hp <= 0 && (
        <div className="pointer-events-auto fixed inset-0 z-40 bg-black/55 flex items-center justify-center">
          <div className="nso-panel rounded-xl px-8 py-6 text-center space-y-4">
            <h2 className="font-display text-2xl font-bold text-[#f87171]">Bạn đã kiệt sức</h2>
            <p className="text-xs text-[#e5cfa8]">Nhấn hồi sinh để quay về điểm lưu tọa độ tại làng.</p>
            <button type="button" onClick={onRespawn} className="nso-btn px-6 py-2.5 rounded-lg text-sm font-bold">
              Hồi sinh về làng
            </button>
          </div>
        </div>
      )}

      {/* BOTTOM ROW */}
      <div className="flex flex-col gap-2 mt-auto">
        {/* Contextual proximity buttons */}
        {(hasNearbyNpc || hasNearbyDrop) && (
          <div className="flex items-center justify-center gap-2 pointer-events-auto">
            {hasNearbyNpc && (
              <button
                type="button"
                onClick={onInteractNearestNpc}
                className="nso-btn px-4 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap"
              >
                Nói chuyện NPC (E)
              </button>
            )}
            {hasNearbyDrop && (
              <button
                type="button"
                onClick={onPickupNearest}
                className="nso-btn-secondary px-4 py-1.5 rounded-lg text-xs font-bold text-[#7dd3fc] whitespace-nowrap"
              >
                Nhặt vật phẩm (F)
              </button>
            )}
          </div>
        )}

        <div className="flex items-end justify-between gap-2">
          {/* Bottom-Left: Chat + Touch D-pad */}
          <div className="flex flex-col gap-1.5 pointer-events-auto max-w-[290px] w-full">
            {/* Mobile D-Pad */}
            <div className="flex sm:hidden items-center gap-2 mb-1">
              <button
                type="button"
                onPointerDown={() => onTouchMove('left', true)}
                onPointerUp={() => onTouchMove('left', false)}
                onPointerLeave={() => onTouchMove('left', false)}
                className="nso-btn-secondary w-11 h-11 rounded-lg font-bold text-base"
              >
                ←
              </button>
              <button
                type="button"
                onPointerDown={() => onTouchMove('down', true)}
                onPointerUp={() => onTouchMove('down', false)}
                onPointerLeave={() => onTouchMove('down', false)}
                className="nso-btn-secondary w-11 h-11 rounded-lg font-bold text-sm"
              >
                ↓
              </button>
              <button
                type="button"
                onPointerDown={() => onTouchMove('right', true)}
                onPointerUp={() => onTouchMove('right', false)}
                onPointerLeave={() => onTouchMove('right', false)}
                className="nso-btn-secondary w-11 h-11 rounded-lg font-bold text-base"
              >
                →
              </button>
            </div>

            {/* Compact Chat box */}
            <div className="hidden sm:flex flex-col bg-[#160f0a]/72 border border-[#7c5630]/70 rounded-lg p-1.5">
              <div className="max-h-[72px] overflow-y-auto nso-scroll space-y-0.5 text-[11px] leading-snug mb-1">
                {chatMessages.slice(-6).map((m) => (
                  <div key={m.id} className="break-words">
                    <span
                      className={
                        m.channel === 'system'
                          ? 'text-[#fde047] font-semibold'
                          : m.channel === 'world'
                            ? 'text-[#f9a8d4] font-semibold'
                            : 'text-[#7dd3fc] font-semibold'
                      }
                    >
                      {m.channel === 'world' ? '[TG] ' : ''}
                      {m.senderName}:
                    </span>{' '}
                    <span className="text-[#f5ead6]/95">{m.text}</span>
                  </div>
                ))}
              </div>
              <form onSubmit={handleChatSubmit} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setChatChannel((c) => (c === 'map' ? 'world' : 'map'))}
                  className="px-1.5 py-1 text-[10px] font-bold rounded bg-[#2a1c13] border border-[#6e4c2d] text-[#ffd97d] whitespace-nowrap"
                >
                  {chatChannel === 'map' ? 'Khu' : 'TG'}
                </button>
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Chat nhanh..."
                  maxLength={120}
                  onKeyDown={(e) => e.stopPropagation()}
                  className="flex-1 min-w-0 px-2 py-1 text-[11px] rounded bg-[#140e09]/90 border border-[#6e4c2d] text-white placeholder-[#8a6e51] focus:outline-none focus:border-[#f4b942]"
                />
                <button
                  type="submit"
                  className="p-1.5 rounded bg-[#8f5520] hover:bg-[#a96426] text-white"
                  title="Gửi"
                >
                  <Send className="w-3 h-3" />
                </button>
              </form>
            </div>
          </div>

          {/* Bottom-Center: Main Menu Strip */}
          <div className="pointer-events-auto nso-panel rounded-xl px-1.5 py-1.5 flex items-center gap-1">
            {[
              { id: 'inventory' as const, label: 'Hành trang', icon: Backpack, badge: 0 },
              { id: 'stats' as const, label: 'Nhân vật', icon: User, badge: player.potentialPoints },
              { id: 'skills' as const, label: 'Kỹ năng', icon: BookOpen, badge: player.skillPoints },
              { id: 'tasks' as const, label: 'Nhiệm vụ', icon: ScrollText, badge: 0 },
              { id: 'worldmap' as const, label: 'Bản đồ', icon: MapIcon, badge: 0 },
              { id: 'social' as const, label: 'Bạn bè', icon: Users, badge: socialBadgeCount },
              { id: 'notebook' as const, label: 'Sổ tay', icon: BookMarked, badge: 0 },
            ].map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => onOpenPanel(btn.id)}
                className="relative flex flex-col items-center justify-center px-2.5 py-1.5 rounded-lg hover:bg-[#52392b]/70 transition-colors min-w-[56px]"
              >
                <btn.icon className="w-4 h-4 text-[#ffd97d]" />
                <span className="text-[10px] font-medium text-[#f1dec0] whitespace-nowrap mt-0.5">{btn.label}</span>
                {btn.badge > 0 && (
                  <span className="absolute top-0.5 right-1 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#dc2626] text-[9px] font-bold text-white flex items-center justify-center font-num">
                    {btn.badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Bottom-Right: Skill Hotbar + Potions + Attack */}
          <div className="pointer-events-auto flex items-end gap-1.5">
            <div className="flex flex-col gap-1.5 items-end">
              {/* Quick Potions */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onQuickPotion('hp')}
                  className="relative w-9 h-9 rounded-lg nso-slot flex items-center justify-center hover:border-[#ef4444]"
                  title="Bơm HP (Q)"
                >
                  <img src={getIconUrl(959)} alt="HP" className="w-6 h-6 pixelated" />
                  <span className="absolute -bottom-0.5 -right-0.5 text-[9px] font-num font-bold bg-[#7f1d1d] px-1 rounded text-white">
                    {hpCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onQuickPotion('mp')}
                  className="relative w-9 h-9 rounded-lg nso-slot flex items-center justify-center hover:border-[#38bdf8]"
                  title="Bơm MP (R)"
                >
                  <img src={getIconUrl(958)} alt="MP" className="w-6 h-6 pixelated" />
                  <span className="absolute -bottom-0.5 -right-0.5 text-[9px] font-num font-bold bg-[#1e3a8a] px-1 rounded text-white">
                    {mpCount}
                  </span>
                </button>
              </div>

              {/* 5 Skill Slots with live cooldown sweep & countdown */}
              <div className="flex items-center gap-1">
                {player.hotbar.map((stid, i) => {
                  if (stid === null) {
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => onOpenPanel('skills')}
                        className="relative w-10 h-10 rounded-lg nso-slot flex items-center justify-center hover:border-[#f4b942] active:scale-95 transition-transform"
                        title={`Ô chiêu ${i + 1}`}
                      >
                        <span className="text-[10px] text-[#6e523a]">—</span>
                        <span className="absolute top-0.5 left-1 text-[9px] font-num font-bold text-[#ffd97d]/85">
                          {i + 1}
                        </span>
                      </button>
                    );
                  }
                  const cd = getDesktopSkillCd(stid);
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => onAttack(stid)}
                      className={`relative w-10 h-10 rounded-lg nso-slot overflow-hidden flex items-center justify-center hover:border-[#f4b942] active:scale-95 transition-transform ${
                        cd.notEnoughMana ? 'opacity-55 border-[#64748b]' : ''
                      }`}
                      title={
                        cd.skTpl
                          ? `${cd.skTpl.name} (${i + 1})${cd.remaining > 0 ? ` · Hồi ${formatCdLabel(cd.remaining)}` : ''}`
                          : `Ô chiêu ${i + 1}`
                      }
                    >
                      {cd.skTpl ? (
                        <img src={getIconUrl(cd.skTpl.iconId)} alt={cd.skTpl.name} className="w-7 h-7 pixelated" />
                      ) : (
                        <span className="text-[10px] text-[#6e523a]">—</span>
                      )}

                      {cd.remaining > 0 && (
                        <div
                          className="absolute inset-0 flex items-center justify-center"
                          style={{
                            background: `conic-gradient(rgba(10, 8, 6, 0.78) ${Math.round(cd.pct * 360)}deg, transparent 0deg)`,
                          }}
                        >
                          <span className="text-[10px] font-num font-bold text-[#fde68a] drop-shadow">
                            {formatCdLabel(cd.remaining)}
                          </span>
                        </div>
                      )}

                      <span className="absolute top-0.5 left-1 text-[9px] font-num font-bold text-[#ffd97d]/85 drop-shadow">
                        {i + 1}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Attack + Jump Buttons */}
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onPointerDown={() => onTouchMove('jump', true)}
                onPointerUp={() => onTouchMove('jump', false)}
                className="nso-btn-secondary w-12 h-9 rounded-lg text-[11px] font-bold"
                title="Nhảy (W / Space)"
              >
                Nhảy
              </button>
              {(() => {
                const primaryCd = getDesktopSkillCd(player.hotbar[0] ?? 0);
                return (
                  <button
                    type="button"
                    onClick={() => onAttack(player.hotbar[0] ?? 0)}
                    className="relative overflow-hidden nso-btn w-12 h-12 rounded-xl flex items-center justify-center active:scale-95"
                    title="Đánh (J / Enter)"
                  >
                    <Swords className="w-6 h-6" />
                    {primaryCd.remaining > 0 && (
                      <div
                        className="absolute inset-0 flex items-center justify-center"
                        style={{
                          background: `conic-gradient(rgba(10, 8, 6, 0.72) ${Math.round(primaryCd.pct * 360)}deg, transparent 0deg)`,
                        }}
                      >
                        <span className="text-[11px] font-num font-bold text-[#fde68a] drop-shadow">
                          {formatCdLabel(primaryCd.remaining)}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
