import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  MessageSquare,
  Send,
  Swords,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  GameCatalog,
  MapTemplate,
  PrivateChatMessage,
  PrivatePlayerData,
  PublicPlayerState,
  SocialStatePayload,
} from '../../shared/types.ts';
import { getClassName, getHeadPortraitUrl } from '../game/assets.ts';

export type SocialTab = 'map' | 'friends' | 'chat';

interface SocialPanelProps {
  self: PrivatePlayerData;
  map: MapTemplate;
  catalog: GameCatalog;
  playersInMap: PublicPlayerState[];
  social: SocialStatePayload;
  pmThreads: Record<string, PrivateChatMessage[]>;
  unreadPmByPeer: Record<string, number>;
  initialTab?: SocialTab;
  initialChatPeerId?: string | null;
  onClose: () => void;
  onRefreshSocial: () => void;
  onSendFriendRequest: (targetId: string) => void;
  onRespondFriendRequest: (requesterId: string, accept: boolean) => void;
  onRemoveFriend: (targetId: string) => void;
  onRequestPmHistory: (peerId: string) => void;
  onSendPm: (peerId: string, text: string) => void;
  onClearUnreadPm: (peerId: string) => void;
  onInviteTrade: (targetId: string) => void;
  onInviteDuel: (targetId: string) => void;
}

export default function SocialPanel({
  self,
  map,
  catalog,
  playersInMap,
  social,
  pmThreads,
  unreadPmByPeer,
  initialTab = 'map',
  initialChatPeerId = null,
  onClose,
  onRefreshSocial,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onRequestPmHistory,
  onSendPm,
  onClearUnreadPm,
  onInviteTrade,
  onInviteDuel,
}: SocialPanelProps) {
  const [tab, setTab] = useState<SocialTab>(initialTab);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(
    initialChatPeerId ?? social.friends[0]?.id ?? null,
  );
  const [pmInput, setPmInput] = useState('');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onRefreshSocial();
  }, [onRefreshSocial]);

  useEffect(() => {
    if (initialChatPeerId) {
      setSelectedPeerId(initialChatPeerId);
      setTab('chat');
    }
  }, [initialChatPeerId]);

  useEffect(() => {
    if (tab === 'chat' && !selectedPeerId && social.friends.length > 0) {
      setSelectedPeerId(social.friends[0].id);
    }
  }, [tab, selectedPeerId, social.friends]);

  useEffect(() => {
    if (tab === 'chat' && selectedPeerId) {
      onRequestPmHistory(selectedPeerId);
      onClearUnreadPm(selectedPeerId);
    }
  }, [tab, selectedPeerId, onRequestPmHistory, onClearUnreadPm]);

  const activeThread = selectedPeerId ? pmThreads[selectedPeerId] ?? [] : [];

  useEffect(() => {
    if (tab === 'chat' && selectedPeerId) {
      if (unreadPmByPeer[selectedPeerId]) {
        onClearUnreadPm(selectedPeerId);
      }
      const el = chatScrollRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [tab, selectedPeerId, activeThread.length, unreadPmByPeer, onClearUnreadPm]);

  const friendIds = useMemo(() => new Set(social.friends.map((f) => f.id)), [social.friends]);
  const incomingIds = useMemo(() => new Set(social.incoming.map((r) => r.id)), [social.incoming]);
  const outgoingIds = useMemo(() => new Set(social.outgoing.map((r) => r.id)), [social.outgoing]);
  const inMapIds = useMemo(() => new Set(playersInMap.map((p) => p.id)), [playersInMap]);

  const totalUnreadPm = useMemo(
    () => Object.values(unreadPmByPeer).reduce((sum, n) => sum + n, 0),
    [unreadPmByPeer],
  );

  const selectedPeer = social.friends.find((f) => f.id === selectedPeerId) ?? null;

  const getMapName = (mapId?: number) => {
    if (mapId === undefined) return '';
    return catalog.mapsMeta.find((m) => m.id === mapId)?.name ?? `Map ${mapId}`;
  };

  const openChatWith = (peerId: string) => {
    setSelectedPeerId(peerId);
    setTab('chat');
    onClearUnreadPm(peerId);
  };

  const handleSendPmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pmInput.trim();
    if (!trimmed || !selectedPeerId) return;
    onSendPm(selectedPeerId, trimmed);
    setPmInput('');
  };

  const formatTime = (ts: number) => {
    try {
      return new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-black/60 flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="nso-panel rounded-xl w-full max-w-[680px] max-h-[88dvh] flex flex-col overflow-hidden text-[#f5ead6] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#7c5630]/80 bg-[#1f150e]/90">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 text-[#ffd97d] shrink-0" />
            <h2 className="font-display text-sm sm:text-base font-bold text-[#ffd97d] truncate">
              Người chơi & Bạn bè
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-[#52392b] flex items-center justify-center text-[#f1dec0]"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1.5 px-3 py-2 border-b border-[#7c5630]/60 bg-[#1a120c]/80">
          <button
            type="button"
            onClick={() => setTab('map')}
            className={`min-h-[40px] px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors border ${
              tab === 'map'
                ? 'bg-[#8f5520] border-[#f4c87a] text-white'
                : 'bg-[#261a12] border-[#6e4c2d] text-[#d6ba92] hover:text-[#ffd97d]'
            }`}
          >
            <span>Trong bản đồ</span>
            <span className="font-num text-[10px] px-1.5 py-0.5 rounded bg-black/30">
              {playersInMap.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTab('friends')}
            className={`relative min-h-[40px] px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors border ${
              tab === 'friends'
                ? 'bg-[#8f5520] border-[#f4c87a] text-white'
                : 'bg-[#261a12] border-[#6e4c2d] text-[#d6ba92] hover:text-[#ffd97d]'
            }`}
          >
            <span>Bạn bè</span>
            <span className="font-num text-[10px] px-1.5 py-0.5 rounded bg-black/30">
              {social.friends.length}
            </span>
            {social.incoming.length > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#dc2626] border border-[#fecaca] text-[10px] font-bold text-white flex items-center justify-center font-num">
                {social.incoming.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('chat')}
            className={`relative min-h-[40px] px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors border ${
              tab === 'chat'
                ? 'bg-[#8f5520] border-[#f4c87a] text-white'
                : 'bg-[#261a12] border-[#6e4c2d] text-[#d6ba92] hover:text-[#ffd97d]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Chat riêng</span>
            {totalUnreadPm > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#dc2626] border border-[#fecaca] text-[10px] font-bold text-white flex items-center justify-center font-num">
                {totalUnreadPm > 9 ? '9+' : totalUnreadPm}
              </span>
            )}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto nso-scroll p-3 bg-[#150f0a]/65">
          {tab === 'map' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[#cbb08c] px-1">
                <span>
                  Bản đồ: <strong className="text-[#ffd97d]">{map.name}</strong> (Khu chung)
                </span>
                <span>Cần kết bạn để Chat riêng, Giao dịch và Tỷ thí</span>
              </div>

              {playersInMap.length === 0 ? (
                <div className="nso-slot rounded-xl p-6 text-center text-xs text-[#cbb08c]">
                  Không có người chơi nào trong bản đồ này.
                </div>
              ) : (
                <div className="space-y-2">
                  {playersInMap.map((pl) => {
                    const isSelf = pl.id === self.id;
                    const isFriend = friendIds.has(pl.id);
                    const isIncoming = incomingIds.has(pl.id);
                    const isOutgoing = outgoingIds.has(pl.id);
                    return (
                      <div
                        key={pl.id}
                        className={`nso-slot rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 ${
                          pl.pkMode ? 'border-[#ef4444]/80 bg-[#2a1212]/70' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative w-10 h-10 rounded-lg bg-[#1d140e] border border-[#7c5630] flex items-center justify-center shrink-0">
                            <img
                              src={getHeadPortraitUrl(pl.hair, pl.gender)}
                              alt={pl.name}
                              className="w-8 h-8 object-contain pixelated"
                            />
                            {pl.pkMode && (
                              <span
                                className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full bg-[#dc2626] border border-[#fecaca]"
                                title="Đang bật Đồ sát"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-[#ffd97d] truncate max-w-[140px]">
                                {pl.name}
                              </span>
                              <span className="text-[10px] font-num text-[#fde68a]">Lv.{pl.level}</span>
                              {isSelf && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#3b2c1a] text-[#fde047] font-bold">
                                  Bạn
                                </span>
                              )}
                              {isFriend && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#14532d] text-[#86efac] font-bold">
                                  Bạn bè
                                </span>
                              )}
                              {pl.pkMode && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#7f1d1d] text-[#fecaca] font-bold">
                                  Đồ sát
                                </span>
                              )}
                              {(pl.pkPoints ?? 0) > 0 && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#450a0a] border border-[#ef4444]/60 text-[#fca5a5] font-num">
                                  HC {pl.pkPoints}/10
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-[#cbb08c]">{getClassName(pl.classId)}</div>
                          </div>
                        </div>

                        {!isSelf && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {isFriend ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openChatWith(pl.id)}
                                  className="nso-btn-secondary min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold text-[#7dd3fc] flex items-center gap-1"
                                  title="Chat riêng"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">Chat</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onInviteTrade(pl.id)}
                                  className="nso-btn-secondary min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold text-[#fde047] flex items-center gap-1"
                                  title="Mời giao dịch"
                                >
                                  <ArrowLeftRight className="w-3.5 h-3.5" />
                                  <span>Giao dịch</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onInviteDuel(pl.id)}
                                  className="nso-btn-secondary min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold text-[#fca5a5] flex items-center gap-1"
                                  title="Mời PK Tỷ thí (cược 5.000 Yên)"
                                >
                                  <Swords className="w-3.5 h-3.5" />
                                  <span>Tỷ thí 5k</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onRemoveFriend(pl.id)}
                                  className="nso-btn-secondary min-h-[36px] px-2 rounded-lg text-[11px] text-[#fca5a5] hover:border-[#ef4444]"
                                  title="Hủy kết bạn"
                                >
                                  <UserMinus className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : isIncoming ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onRespondFriendRequest(pl.id, true)}
                                  className="min-h-[36px] px-2.5 rounded-lg bg-[#15803d] hover:bg-[#16a34a] text-white text-[11px] font-bold flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  Đồng ý
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onRespondFriendRequest(pl.id, false)}
                                  className="nso-btn-secondary min-h-[36px] px-2.5 rounded-lg text-[11px] text-[#fca5a5]"
                                >
                                  Từ chối
                                </button>
                              </>
                            ) : isOutgoing ? (
                              <span className="text-[11px] px-2.5 py-1.5 rounded-lg bg-[#2a1c13] border border-[#6e4c2d] text-[#cbb08c]">
                                Đã gửi lời mời
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onSendFriendRequest(pl.id)}
                                className="nso-btn min-h-[36px] px-3 rounded-lg text-[11px] font-bold flex items-center gap-1"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                                Kết bạn
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'friends' && (
            <div className="space-y-4">
              {/* Incoming friend requests */}
              {social.incoming.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-[#fde047]">
                    Lời mời kết bạn đến ({social.incoming.length})
                  </div>
                  {social.incoming.map((req) => (
                    <div
                      key={req.id}
                      className="nso-slot rounded-xl p-2.5 border-[#f4b942]/80 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-[#1d140e] border border-[#7c5630] flex items-center justify-center shrink-0">
                          <img
                            src={getHeadPortraitUrl(req.hair, req.gender)}
                            alt={req.name}
                            className="w-7 h-7 object-contain pixelated"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#ffd97d] truncate">{req.name}</div>
                          <div className="text-[10px] text-[#cbb08c]">
                            Lv.{req.level} · {getClassName(req.classId)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onRespondFriendRequest(req.id, true)}
                          className="min-h-[36px] px-3 rounded-lg bg-[#15803d] hover:bg-[#16a34a] text-white text-[11px] font-bold flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Đồng ý
                        </button>
                        <button
                          type="button"
                          onClick={() => onRespondFriendRequest(req.id, false)}
                          className="nso-btn-secondary min-h-[36px] px-2.5 rounded-lg text-[11px] text-[#fca5a5]"
                        >
                          Từ chối
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Friends list */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-[#ffd97d]">
                  Danh sách bạn bè ({social.friends.length})
                </div>
                {social.friends.length === 0 ? (
                  <div className="nso-slot rounded-xl p-6 text-center text-xs text-[#cbb08c]">
                    Bạn chưa có người bạn nào. Hãy mở tab <strong className="text-[#ffd97d]">Trong bản đồ</strong> để gửi lời mời kết bạn!
                  </div>
                ) : (
                  social.friends.map((fr) => {
                    const sameMap = fr.online && inMapIds.has(fr.id);
                    const unread = unreadPmByPeer[fr.id] ?? 0;
                    return (
                      <div
                        key={fr.id}
                        className="nso-slot rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative w-10 h-10 rounded-lg bg-[#1d140e] border border-[#7c5630] flex items-center justify-center shrink-0">
                            <img
                              src={getHeadPortraitUrl(fr.hair, fr.gender)}
                              alt={fr.name}
                              className="w-8 h-8 object-contain pixelated"
                            />
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border border-[#140e09] ${
                                fr.online ? 'bg-[#22c55e]' : 'bg-[#6b7280]'
                              }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-[#ffd97d] truncate">{fr.name}</span>
                              <span className="text-[10px] font-num text-[#fde68a]">Lv.{fr.level}</span>
                            </div>
                            <div className="text-[10px] text-[#cbb08c] truncate">
                              {fr.online
                                ? `Đang online · ${getMapName(fr.mapId)}`
                                : 'Ngoại tuyến'}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openChatWith(fr.id)}
                            className="relative nso-btn-secondary min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold text-[#7dd3fc] flex items-center gap-1"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>Chat riêng</span>
                            {unread > 0 && (
                              <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-[#dc2626] text-[9px] font-bold text-white flex items-center justify-center font-num">
                                {unread}
                              </span>
                            )}
                          </button>
                          {sameMap && (
                            <>
                              <button
                                type="button"
                                onClick={() => onInviteTrade(fr.id)}
                                className="nso-btn-secondary min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold text-[#fde047] flex items-center gap-1"
                              >
                                <ArrowLeftRight className="w-3.5 h-3.5" />
                                <span>GD</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onInviteDuel(fr.id)}
                                className="nso-btn-secondary min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold text-[#fca5a5] flex items-center gap-1"
                              >
                                <Swords className="w-3.5 h-3.5" />
                                <span>5k</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onRemoveFriend(fr.id)}
                            className="nso-btn-secondary min-h-[36px] px-2 rounded-lg text-[11px] text-[#fca5a5] hover:border-[#ef4444]"
                            title="Hủy kết bạn"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Outgoing pending requests */}
              {social.outgoing.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#cbb08c]">
                    Đang chờ phản hồi ({social.outgoing.length})
                  </div>
                  {social.outgoing.map((req) => (
                    <div
                      key={req.id}
                      className="rounded-lg bg-[#1d140e]/80 border border-[#6e4c2d]/70 px-3 py-2 flex items-center justify-between text-xs"
                    >
                      <span className="text-[#e5cfa8]">
                        {req.name} <span className="text-[10px] text-[#cbb08c]">Lv.{req.level}</span>
                      </span>
                      <span className="text-[10px] text-[#fde68a]">Chờ đồng ý...</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'chat' && (
            social.friends.length === 0 ? (
              <div className="nso-slot rounded-xl p-6 text-center text-xs text-[#cbb08c]">
                Hãy kết bạn trước để mở cuộc trò chuyện riêng!
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2.5 h-[330px] max-h-[58dvh]">
                {/* Friend picker */}
                <div className="sm:w-[175px] flex sm:flex-col gap-1.5 overflow-x-auto sm:overflow-y-auto nso-scroll shrink-0 pb-1 sm:pb-0">
                  {social.friends.map((fr) => {
                    const active = fr.id === selectedPeerId;
                    const unread = unreadPmByPeer[fr.id] ?? 0;
                    return (
                      <button
                        key={fr.id}
                        type="button"
                        onClick={() => openChatWith(fr.id)}
                        className={`relative flex items-center gap-2 px-2.5 py-2 rounded-lg text-left border shrink-0 transition-colors ${
                          active
                            ? 'bg-[#5c3718] border-[#f4c87a] text-white'
                            : 'bg-[#21160f] border-[#6e4c2d] text-[#d6ba92] hover:border-[#c89643]'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            fr.online ? 'bg-[#22c55e]' : 'bg-[#6b7280]'
                          }`}
                        />
                        <span className="text-xs font-semibold truncate max-w-[105px]">{fr.name}</span>
                        {unread > 0 && (
                          <span className="ml-auto min-w-[16px] h-[16px] px-1 rounded-full bg-[#dc2626] text-[9px] font-bold text-white flex items-center justify-center font-num">
                            {unread}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Chat thread */}
                <div className="flex-1 flex flex-col min-w-0 min-h-0 nso-slot rounded-xl overflow-hidden">
                  <div className="px-3 py-1.5 border-b border-[#6e4c2d]/70 bg-[#1d140e]/85 flex items-center justify-between text-[11px]">
                    <span className="font-bold text-[#ffd97d] truncate">
                      {selectedPeer ? `${selectedPeer.name} (Lv.${selectedPeer.level})` : 'Chọn bạn bè'}
                    </span>
                    {selectedPeer && (
                      <span className={selectedPeer.online ? 'text-[#4ade80]' : 'text-[#9ca3af]'}>
                        {selectedPeer.online ? 'Đang online' : 'Ngoại tuyến'}
                      </span>
                    )}
                  </div>

                  <div
                    ref={chatScrollRef}
                    className="flex-1 overflow-y-auto nso-scroll p-2.5 space-y-2 text-xs"
                  >
                    {activeThread.length === 0 ? (
                      <div className="text-center text-[#9f8262] py-6 text-[11px]">
                        Chưa có tin nhắn riêng nào. Hãy gửi lời chào!
                      </div>
                    ) : (
                      activeThread.map((m) => {
                        const mine = m.senderId === self.id;
                        return (
                          <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                            <div
                              className={`max-w-[82%] rounded-xl px-3 py-1.5 break-words border ${
                                mine
                                  ? 'bg-[#6e3f19] border-[#c89643]/80 text-[#fff6e5]'
                                  : 'bg-[#261b13] border-[#6e4c2d] text-[#f5ead6]'
                              }`}
                            >
                              {m.text}
                            </div>
                            <span className="text-[9px] text-[#9f8262] mt-0.5 px-1 font-num">
                              {formatTime(m.timestamp)}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <form
                    onSubmit={handleSendPmSubmit}
                    className="flex items-center gap-1.5 p-2 border-t border-[#6e4c2d]/70 bg-[#1d140e]/85"
                  >
                    <input
                      type="text"
                      value={pmInput}
                      onChange={(e) => setPmInput(e.target.value)}
                      placeholder={selectedPeer ? `Nhắn riêng cho ${selectedPeer.name}...` : 'Chọn bạn để nhắn...'}
                      maxLength={180}
                      disabled={!selectedPeer}
                      className="flex-1 min-w-0 min-h-[38px] px-2.5 text-xs rounded-lg bg-[#140e09] border border-[#6e4c2d] text-white placeholder-[#8a6e51] focus:outline-none focus:border-[#f4b942] disabled:opacity-50"
                    />
                    <button
                      type="submit"
                      disabled={!selectedPeer || !pmInput.trim()}
                      className="nso-btn min-h-[38px] min-w-[44px] rounded-lg flex items-center justify-center disabled:opacity-45"
                      title="Gửi"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
