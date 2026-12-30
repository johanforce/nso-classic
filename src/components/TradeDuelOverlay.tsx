import { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, Lock, Swords, Unlock, X } from 'lucide-react';
import type {
  DuelActivePayload,
  DuelInvitePayload,
  GameCatalog,
  PrivatePlayerData,
  TradeInvitePayload,
  TradeSessionPayload,
} from '../../shared/types.ts';
import { getIconUrl } from '../game/assets.ts';

interface TradeDuelOverlayProps {
  self: PrivatePlayerData;
  catalog: GameCatalog;
  tradeInvite: TradeInvitePayload | null;
  activeTrade: TradeSessionPayload | null;
  duelInvite: DuelInvitePayload | null;
  activeDuel: DuelActivePayload | null;
  onRespondTradeInvite: (inviteId: string, accept: boolean) => void;
  onUpdateTradeOffer: (yen: number, items: Array<{ uid: string; quantity: number }>) => void;
  onToggleTradeLock: () => void;
  onConfirmTrade: () => void;
  onCancelTrade: () => void;
  onRespondDuelInvite: (inviteId: string, accept: boolean) => void;
  onForfeitDuel: () => void;
}

export default function TradeDuelOverlay({
  self,
  catalog,
  tradeInvite,
  activeTrade,
  duelInvite,
  activeDuel,
  onRespondTradeInvite,
  onUpdateTradeOffer,
  onToggleTradeLock,
  onConfirmTrade,
  onCancelTrade,
  onRespondDuelInvite,
  onForfeitDuel,
}: TradeDuelOverlayProps) {
  const [offerYen, setOfferYen] = useState(0);
  const [offerItems, setOfferItems] = useState<Array<{ uid: string; quantity: number }>>([]);

  // Sync local draft when a new trade session starts
  useEffect(() => {
    if (!activeTrade) {
      setOfferYen(0);
      setOfferItems([]);
    } else {
      setOfferYen(activeTrade.self.yen);
      setOfferItems(activeTrade.self.items.map((it) => ({ uid: it.uid, quantity: it.quantity })));
    }
  }, [activeTrade?.tradeId]);

  const applyOffer = (nextYen: number, nextItems: Array<{ uid: string; quantity: number }>) => {
    const clampedYen = Math.max(0, Math.min(self.yen, Math.floor(nextYen || 0)));
    setOfferYen(clampedYen);
    setOfferItems(nextItems);
    onUpdateTradeOffer(clampedYen, nextItems);
  };

  const toggleBagItem = (uid: string, maxQty: number) => {
    const existing = offerItems.find((i) => i.uid === uid);
    if (existing) {
      applyOffer(
        offerYen,
        offerItems.filter((i) => i.uid !== uid),
      );
    } else {
      if (offerItems.length >= 12) return;
      applyOffer(offerYen, [...offerItems, { uid, quantity: maxQty }]);
    }
  };

  const changeItemQty = (uid: string, qty: number, maxQty: number) => {
    const clamped = Math.max(1, Math.min(maxQty, Math.floor(qty || 1)));
    applyOffer(
      offerYen,
      offerItems.map((i) => (i.uid === uid ? { uid, quantity: clamped } : i)),
    );
  };

  return (
    <>
      {/* Active Duel Top-Center Banner */}
      {activeDuel && (
        <div className="pointer-events-auto fixed top-3 left-1/2 -translate-x-1/2 z-30">
          <div className="nso-panel rounded-xl border-[#ef4444] bg-[#2a1111]/95 px-3.5 py-2 flex items-center gap-3 shadow-xl">
            <Swords className="w-4 h-4 text-[#f87171] shrink-0" />
            <div className="text-xs leading-tight">
              <div className="font-bold text-[#fecaca]">
                Tỷ thí với <span className="text-[#fde047]">{activeDuel.opponentName}</span>
              </div>
              <div className="text-[10px] text-[#fca5a5] font-num">
                Cược {activeDuel.stakeYen.toLocaleString('vi-VN')} Yên · Không tăng Hiếu chiến
              </div>
            </div>
            <button
              type="button"
              onClick={onForfeitDuel}
              className="min-h-[34px] px-2.5 rounded-lg bg-[#7f1d1d] hover:bg-[#991b1b] border border-[#f87171] text-[11px] font-bold text-white whitespace-nowrap"
            >
              Xin thua
            </button>
          </div>
        </div>
      )}

      {/* Incoming Trade / Duel Invites Stack */}
      {(tradeInvite || duelInvite) && !activeTrade && (
        <div className="pointer-events-auto fixed bottom-24 sm:bottom-20 left-1/2 -translate-x-1/2 z-40 flex flex-col gap-2 w-[92vw] max-w-[360px]">
          {tradeInvite && (
            <div className="nso-panel rounded-xl border-[#f4b942] p-3 shadow-2xl space-y-2.5">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-[#fde047] shrink-0" />
                <div className="text-xs text-[#f5ead6]">
                  <strong className="text-[#ffd97d]">{tradeInvite.fromName}</strong> (Lv.{tradeInvite.fromLevel}) mời bạn <strong>Giao dịch</strong>.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRespondTradeInvite(tradeInvite.inviteId, true)}
                  className="flex-1 min-h-[38px] nso-btn rounded-lg text-xs font-bold flex items-center justify-center gap-1"
                >
                  <Check className="w-4 h-4" />
                  Chấp nhận
                </button>
                <button
                  type="button"
                  onClick={() => onRespondTradeInvite(tradeInvite.inviteId, false)}
                  className="flex-1 min-h-[38px] nso-btn-secondary rounded-lg text-xs font-semibold text-[#fca5a5]"
                >
                  Từ chối
                </button>
              </div>
            </div>
          )}

          {duelInvite && (
            <div className="nso-panel rounded-xl border-[#ef4444] bg-[#2a1212]/95 p-3 shadow-2xl space-y-2.5">
              <div className="flex items-center gap-2">
                <Swords className="w-4 h-4 text-[#f87171] shrink-0" />
                <div className="text-xs text-[#f5ead6]">
                  <strong className="text-[#ffd97d]">{duelInvite.fromName}</strong> (Lv.{duelInvite.fromLevel}) thách đấu <strong>PK Tỷ thí</strong> cược{' '}
                  <span className="font-num text-[#fde047] font-bold">
                    {duelInvite.stakeYen.toLocaleString('vi-VN')} Yên
                  </span>
                  !
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRespondDuelInvite(duelInvite.inviteId, true)}
                  className="flex-1 min-h-[38px] rounded-lg bg-[#b91c1c] hover:bg-[#dc2626] border border-[#fca5a5] text-white text-xs font-bold flex items-center justify-center gap-1"
                >
                  <Swords className="w-3.5 h-3.5" />
                  Nhận kèo 5k
                </button>
                <button
                  type="button"
                  onClick={() => onRespondDuelInvite(duelInvite.inviteId, false)}
                  className="flex-1 min-h-[38px] nso-btn-secondary rounded-lg text-xs font-semibold text-[#fca5a5]"
                >
                  Từ chối
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Active Trade Window */}
      {activeTrade && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-2 sm:p-4"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="nso-panel rounded-xl w-full max-w-[700px] max-h-[90dvh] flex flex-col overflow-hidden text-[#f5ead6] shadow-2xl">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#7c5630]/80 bg-[#1f150e]/90">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-[#fde047]" />
                <h2 className="font-display text-sm sm:text-base font-bold text-[#ffd97d]">
                  Giao dịch với {activeTrade.partner.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={onCancelTrade}
                className="min-w-[38px] min-h-[38px] rounded-lg hover:bg-[#52392b] flex items-center justify-center text-[#fca5a5]"
                title="Hủy giao dịch"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto nso-scroll p-3 space-y-3 bg-[#150f0a]/70">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Self Offer */}
                <div className={`nso-slot rounded-xl p-2.5 space-y-2 ${activeTrade.self.locked ? 'border-[#4ade80]' : ''}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#ffd97d]">Bạn ({self.name})</span>
                    <span className={`text-[10px] font-bold flex items-center gap-1 ${activeTrade.self.locked ? 'text-[#4ade80]' : 'text-[#cbb08c]'}`}>
                      {activeTrade.self.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      {activeTrade.self.confirmed ? 'Đã xác nhận' : activeTrade.self.locked ? 'Đã khóa' : 'Đang chọn'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] text-[#cbb08c] shrink-0">Yên:</label>
                    <input
                      type="number"
                      min={0}
                      max={self.yen}
                      value={offerYen}
                      onChange={(e) => applyOffer(Number(e.target.value), offerItems)}
                      className="flex-1 min-w-0 min-h-[34px] px-2 rounded bg-[#140e09] border border-[#6e4c2d] text-xs font-num text-[#fde047] focus:outline-none focus:border-[#f4b942]"
                    />
                    <span className="text-[10px] text-[#9f8262] font-num shrink-0">
                      / {self.yen.toLocaleString('vi-VN')}
                    </span>
                  </div>

                  <div className="min-h-[68px] space-y-1">
                    {activeTrade.self.items.length === 0 ? (
                      <div className="text-[11px] text-[#8a6e51] py-3 text-center">
                        Chọn vật phẩm từ hành trang bên dưới
                      </div>
                    ) : (
                      activeTrade.self.items.map((it) => {
                        const tpl = catalog.items[String(it.templateId)];
                        const bagItem = self.bag.find((b) => b.uid === it.uid);
                        return (
                          <div key={it.uid} className="flex items-center justify-between gap-2 bg-[#1e140d] border border-[#6e4c2d]/80 rounded-lg px-2 py-1 text-[11px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {tpl && <img src={getIconUrl(tpl.iconId)} alt={tpl.name} className="w-5 h-5 pixelated shrink-0" />}
                              <span className="truncate">{tpl?.name ?? `#${it.templateId}`}</span>
                              {it.upgrade > 0 && <span className="text-[#fde047] font-num">+{it.upgrade}</span>}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {bagItem && bagItem.quantity > 1 && (
                                <input
                                  type="number"
                                  min={1}
                                  max={bagItem.quantity}
                                  value={it.quantity}
                                  onChange={(e) => changeItemQty(it.uid, Number(e.target.value), bagItem.quantity)}
                                  className="w-12 px-1 py-0.5 rounded bg-[#140e09] border border-[#6e4c2d] text-[10px] font-num text-center"
                                />
                              )}
                              <span className="font-num text-[#fde68a]">x{it.quantity}</span>
                              <button
                                type="button"
                                onClick={() => toggleBagItem(it.uid, bagItem?.quantity ?? it.quantity)}
                                className="text-[#fca5a5] hover:text-white"
                                title="Bỏ ra"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Partner Offer */}
                <div className={`nso-slot rounded-xl p-2.5 space-y-2 ${activeTrade.partner.locked ? 'border-[#4ade80]' : ''}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#7dd3fc]">{activeTrade.partner.name}</span>
                    <span className={`text-[10px] font-bold flex items-center gap-1 ${activeTrade.partner.locked ? 'text-[#4ade80]' : 'text-[#cbb08c]'}`}>
                      {activeTrade.partner.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      {activeTrade.partner.confirmed ? 'Đã xác nhận' : activeTrade.partner.locked ? 'Đã khóa' : 'Đang chọn'}
                    </span>
                  </div>

                  <div className="min-h-[34px] flex items-center px-2.5 rounded bg-[#140e09]/80 border border-[#6e4c2d]/70 text-xs font-num text-[#fde047]">
                    {activeTrade.partner.yen.toLocaleString('vi-VN')} Yên
                  </div>

                  <div className="min-h-[68px] space-y-1">
                    {activeTrade.partner.items.length === 0 ? (
                      <div className="text-[11px] text-[#8a6e51] py-3 text-center">
                        Chưa đặt vật phẩm nào
                      </div>
                    ) : (
                      activeTrade.partner.items.map((it) => {
                        const tpl = catalog.items[String(it.templateId)];
                        return (
                          <div key={it.uid} className="flex items-center justify-between gap-2 bg-[#1e140d] border border-[#6e4c2d]/80 rounded-lg px-2 py-1 text-[11px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {tpl && <img src={getIconUrl(tpl.iconId)} alt={tpl.name} className="w-5 h-5 pixelated shrink-0" />}
                              <span className="truncate">{tpl?.name ?? `#${it.templateId}`}</span>
                              {it.upgrade > 0 && <span className="text-[#fde047] font-num">+{it.upgrade}</span>}
                            </div>
                            <span className="font-num text-[#fde68a] shrink-0">x{it.quantity}</span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {/* Bag Picker */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-[#d6ba92]">
                  Chọn vật phẩm từ hành trang ({self.bag.length} ô)
                </div>
                <div className="grid grid-cols-5 sm:grid-cols-7 gap-1.5 max-h-[145px] overflow-y-auto nso-scroll p-1 bg-[#120c08]/70 rounded-lg border border-[#6e4c2d]/60">
                  {self.bag.map((item) => {
                    const tpl = catalog.items[String(item.templateId)];
                    const picked = offerItems.some((o) => o.uid === item.uid);
                    return (
                      <button
                        key={item.uid}
                        type="button"
                        onClick={() => toggleBagItem(item.uid, item.quantity)}
                        className={`relative aspect-square rounded-lg flex flex-col items-center justify-center p-1 border transition-colors ${
                          picked
                            ? 'bg-[#3b2912] border-[#4ade80]'
                            : 'bg-[#1d140e] border-[#6e4c2d] hover:border-[#f4b942]'
                        }`}
                        title={`${tpl?.name ?? item.templateId}${item.upgrade > 0 ? ` +${item.upgrade}` : ''}`}
                      >
                        {tpl && <img src={getIconUrl(tpl.iconId)} alt={tpl.name} className="w-7 h-7 pixelated" />}
                        {item.quantity > 1 && (
                          <span className="absolute bottom-0.5 right-1 text-[9px] font-num font-bold text-white drop-shadow">
                            {item.quantity}
                          </span>
                        )}
                        {item.upgrade > 0 && (
                          <span className="absolute top-0.5 left-1 text-[9px] font-num font-bold text-[#fde047]">
                            +{item.upgrade}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Footer Controls */}
            <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-t border-[#7c5630]/80 bg-[#1f150e]/95">
              <button
                type="button"
                onClick={onCancelTrade}
                className="nso-btn-secondary min-h-[40px] px-4 rounded-lg text-xs font-semibold text-[#fca5a5]"
              >
                Hủy
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleTradeLock}
                  className={`min-h-[40px] px-4 rounded-lg text-xs font-bold flex items-center gap-1.5 border ${
                    activeTrade.self.locked
                      ? 'bg-[#14532d] border-[#4ade80] text-[#dcfce7]'
                      : 'nso-btn-secondary text-[#ffd97d]'
                  }`}
                >
                  {activeTrade.self.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  {activeTrade.self.locked ? 'Mở khóa' : 'Khóa'}
                </button>
                <button
                  type="button"
                  disabled={!activeTrade.self.locked || !activeTrade.partner.locked || activeTrade.self.confirmed}
                  onClick={onConfirmTrade}
                  className="nso-btn min-h-[40px] px-5 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Check className="w-4 h-4" />
                  {activeTrade.self.confirmed ? 'Chờ đối phương...' : 'Xác nhận'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
