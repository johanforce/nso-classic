import { useEffect, useRef, useState } from 'react';
import { ArrowUp, MessageCircle, PackageOpen, Plus, Swords } from 'lucide-react';
import {
  getSkillCooldownMs,
  getSkillManaCost,
  type GameCatalog,
  type PrivatePlayerData,
} from '../../shared/types.ts';
import { getIconUrl } from '../game/assets.ts';

interface MobileCombatPadProps {
  player: PrivatePlayerData;
  catalog: GameCatalog;
  hpCount: number;
  mpCount: number;
  cooldowns: Record<number, number>;
  hasNearbyNpc: boolean;
  hasNearbyDrop: boolean;
  onAttack: (skillTemplateId?: number) => void;
  onJump: () => void;
  onQuickPotion: (kind: 'hp' | 'mp') => void;
  onPickupNearest: () => void;
  onInteractNearestNpc: () => void;
  onOpenSkills: () => void;
}

// Quarter-circle arc offsets (relative to bottom-right anchor) for slots 2..5
const SKILL_ARC_OFFSETS: Array<{ right: number; bottom: number }> = [
  { right: 98, bottom: 2 },   // Slot 2 (left of basic attack)
  { right: 88, bottom: 56 },  // Slot 3 (lower-diagonal)
  { right: 54, bottom: 98 },  // Slot 4 (upper-diagonal)
  { right: 2, bottom: 108 },  // Slot 5 (above basic attack)
];

export default function MobileCombatPad({
  player,
  catalog,
  hpCount,
  mpCount,
  cooldowns,
  hasNearbyNpc,
  hasNearbyDrop,
  onAttack,
  onJump,
  onQuickPotion,
  onPickupNearest,
  onInteractNearestNpc,
  onOpenSkills,
}: MobileCombatPadProps) {
  const holdTimerRef = useRef<number | null>(null);
  const [holdingAttack, setHoldingAttack] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Tick smoothly only while any hotbar skill is actively cooling down
  const hasActiveCooldown = player.hotbar.some((stid) => stid !== null && (cooldowns[stid] ?? 0) > now);

  useEffect(() => {
    if (!hasActiveCooldown) return;
    const id = window.setInterval(() => setNow(Date.now()), 80);
    return () => window.clearInterval(id);
  }, [hasActiveCooldown]);

  useEffect(() => {
    setNow(Date.now());
  }, [cooldowns]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        window.clearInterval(holdTimerRef.current);
      }
    };
  }, []);

  const stopHoldAttack = () => {
    setHoldingAttack(false);
    if (holdTimerRef.current !== null) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const primarySkillId = player.hotbar[0] ?? 0;
  const primarySkillTpl = catalog.skills[String(primarySkillId)];

  const startHoldAttack = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setHoldingAttack(true);
    onAttack(primarySkillId);
    if (holdTimerRef.current !== null) {
      window.clearInterval(holdTimerRef.current);
    }
    holdTimerRef.current = window.setInterval(() => {
      onAttack(primarySkillId);
    }, 280);
  };

  const getSkillCooldownInfo = (stid: number) => {
    const skTpl = catalog.skills[String(stid)];
    const skState = player.skills.find((s) => s.templateId === stid);
    const point = skState?.point ?? 1;
    const totalCd = getSkillCooldownMs(skTpl, point);
    const manaCost = getSkillManaCost(stid, skTpl, point);
    const until = cooldowns[stid] ?? 0;
    const remaining = Math.max(0, until - now);
    const pct = remaining > 0 ? Math.min(1, remaining / totalCd) : 0;
    return {
      skTpl,
      remaining,
      pct,
      notEnoughMana: player.mp < manaCost,
    };
  };

  const formatCd = (ms: number) => (ms >= 10000 ? `${Math.ceil(ms / 1000)}s` : `${(ms / 1000).toFixed(1)}`);
  const primaryCdInfo = getSkillCooldownInfo(primarySkillId);

  return (
    <div
      className="relative w-[228px] h-[176px] touch-none select-none pointer-events-auto"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Contextual NPC / Loot quick triggers floating cleanly beside combat wheel */}
      {(hasNearbyNpc || hasNearbyDrop) && (
        <div className="absolute right-[156px] bottom-[8px] flex flex-col gap-1.5 items-end">
          {hasNearbyNpc && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onInteractNearestNpc();
              }}
              className="nso-btn min-h-[42px] px-3 rounded-full text-xs font-bold flex items-center gap-1.5 shadow-lg whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              NPC
            </button>
          )}
          {hasNearbyDrop && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onPickupNearest();
              }}
              className="nso-btn-secondary min-h-[42px] px-3 rounded-full text-xs font-bold text-[#7dd3fc] flex items-center gap-1.5 shadow-lg whitespace-nowrap"
            >
              <PackageOpen className="w-3.5 h-3.5" />
              Nhặt đồ
            </button>
          )}
        </div>
      )}

      {/* Quick HP / MP Potions tucked left of the skill wheel */}
      <div className="absolute right-[148px] bottom-[62px] flex flex-col gap-2">
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onQuickPotion('hp');
          }}
          className="relative w-11 h-11 rounded-full nso-slot flex items-center justify-center border-[#ef4444]/80 active:scale-95 transition-transform shadow-md"
          title="Bơm HP"
        >
          <img src={getIconUrl(959)} alt="HP" className="w-6 h-6 pixelated" />
          <span className="absolute -bottom-1 -right-0.5 text-[9px] font-num font-bold bg-[#7f1d1d] border border-[#fca5a5]/60 px-1 rounded-full text-white leading-tight">
            {hpCount}
          </span>
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onQuickPotion('mp');
          }}
          className="relative w-11 h-11 rounded-full nso-slot flex items-center justify-center border-[#38bdf8]/80 active:scale-95 transition-transform shadow-md"
          title="Bơm Chakra"
        >
          <img src={getIconUrl(958)} alt="MP" className="w-6 h-6 pixelated" />
          <span className="absolute -bottom-1 -right-0.5 text-[9px] font-num font-bold bg-[#1e3a8a] border border-[#93c5fd]/60 px-1 rounded-full text-white leading-tight">
            {mpCount}
          </span>
        </button>
      </div>

      {/* Dedicated Jump Button */}
      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onJump();
        }}
        className="absolute right-[112px] bottom-[118px] w-11 h-11 rounded-full nso-btn-secondary border-[#f4c87a]/70 flex items-center justify-center active:scale-90 transition-transform shadow-md"
        title="Nhảy"
        aria-label="Nhảy"
      >
        <ArrowUp className="w-5 h-5 text-[#ffd97d]" />
      </button>

      {/* MOBA Quarter-Circle Skill Arc (Hotbar slots 2..5) */}
      {[1, 2, 3, 4].map((slotIdx, arcIdx) => {
        const stid = player.hotbar[slotIdx];
        const pos = SKILL_ARC_OFFSETS[arcIdx];
        if (stid === null || stid === undefined) {
          return (
            <button
              key={slotIdx}
              type="button"
              onClick={onOpenSkills}
              style={{ right: pos.right, bottom: pos.bottom }}
              className="absolute w-11 h-11 rounded-full bg-[#1a110b]/60 border border-dashed border-[#8a643c]/65 flex items-center justify-center text-[#9e815e] active:scale-95 transition-transform"
              title="Gán chiêu thức"
            >
              <Plus className="w-4 h-4 opacity-70" />
            </button>
          );
        }

        const info = getSkillCooldownInfo(stid);
        return (
          <button
            key={slotIdx}
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onAttack(stid);
            }}
            style={{ right: pos.right, bottom: pos.bottom }}
            className={`absolute w-12 h-12 rounded-full nso-slot overflow-hidden flex items-center justify-center active:scale-90 transition-transform shadow-lg ${
              info.notEnoughMana ? 'opacity-55 border-[#64748b]' : 'border-[#f4c87a]/85'
            }`}
            title={info.skTpl?.name ?? `Chiêu ${slotIdx + 1}`}
          >
            {info.skTpl ? (
              <img src={getIconUrl(info.skTpl.iconId)} alt={info.skTpl.name} className="w-7 h-7 pixelated" />
            ) : (
              <Swords className="w-5 h-5 text-[#ffd97d]" />
            )}

            {/* Live sweep cooldown overlay */}
            {info.remaining > 0 && (
              <div
                className="absolute inset-0 flex items-center justify-center"
                style={{
                  background: `conic-gradient(rgba(10, 8, 6, 0.78) ${Math.round(info.pct * 360)}deg, transparent 0deg)`,
                }}
              >
                <span className="text-[10px] font-num font-bold text-[#fde68a] drop-shadow">
                  {formatCd(info.remaining)}
                </span>
              </div>
            )}

            <span className="absolute bottom-0.5 right-1.5 text-[8px] font-num font-bold text-[#ffd97d]/85 drop-shadow">
              {slotIdx + 1}
            </span>
          </button>
        );
      })}

      {/* Primary Big Attack / Auto-Combo Button */}
      <button
        type="button"
        onPointerDown={startHoldAttack}
        onPointerUp={stopHoldAttack}
        onPointerCancel={stopHoldAttack}
        onPointerLeave={stopHoldAttack}
        className={`absolute right-1 bottom-1 w-[72px] h-[72px] rounded-full nso-btn overflow-hidden flex flex-col items-center justify-center shadow-[0_6px_18px_rgba(0,0,0,0.6)] transition-transform ${
          holdingAttack ? 'scale-90 brightness-110' : 'active:scale-95'
        } ${primaryCdInfo.notEnoughMana ? 'opacity-65' : ''}`}
        title="Giữ để đánh liên tục"
        aria-label="Tấn công"
      >
        {primarySkillTpl ? (
          <img src={getIconUrl(primarySkillTpl.iconId)} alt={primarySkillTpl.name} className="w-9 h-9 pixelated" />
        ) : (
          <Swords className="w-8 h-8 text-[#fff6e5]" />
        )}
        <span className="text-[9px] font-bold text-[#fff6e5]/90 leading-none mt-0.5">Đánh</span>
        {primaryCdInfo.remaining > 0 && (
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{
              background: `conic-gradient(rgba(10, 8, 6, 0.72) ${Math.round(primaryCdInfo.pct * 360)}deg, transparent 0deg)`,
            }}
          >
            <span className="text-xs font-num font-bold text-[#fde68a] drop-shadow">
              {formatCd(primaryCdInfo.remaining)}
            </span>
          </div>
        )}
      </button>
    </div>
  );
}
