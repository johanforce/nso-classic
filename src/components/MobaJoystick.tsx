import { useEffect, useRef, useState } from 'react';
import { nsoAudio } from '../game/audio.ts';

interface MobaJoystickProps {
  onDirectionChange: (dir: { left: boolean; right: boolean; down: boolean; up: boolean }) => void;
  onJump: () => void;
}

const PAD_RADIUS = 58;
const KNOB_MAX_OFFSET = 38;

export default function MobaJoystick({ onDirectionChange, onJump }: MobaJoystickProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const centerRef = useRef({ x: 0, y: 0 });
  const jumpArmedRef = useRef(true);
  const lastDirRef = useRef({ left: false, right: false, down: false, up: false });

  const [active, setActive] = useState(false);
  const [knobPos, setKnobPos] = useState({ x: 0, y: 0 });
  const [angleDeg, setAngleDeg] = useState<number | null>(null);
  const [isJumpTilt, setIsJumpTilt] = useState(false);

  const emitDir = (next: { left: boolean; right: boolean; down: boolean; up: boolean }) => {
    const prev = lastDirRef.current;
    if (
      prev.left !== next.left ||
      prev.right !== next.right ||
      prev.down !== next.down ||
      prev.up !== next.up
    ) {
      lastDirRef.current = next;
      onDirectionChange(next);
    }
  };

  const resetStick = () => {
    activePointerIdRef.current = null;
    jumpArmedRef.current = true;
    setActive(false);
    setKnobPos({ x: 0, y: 0 });
    setAngleDeg(null);
    setIsJumpTilt(false);
    emitDir({ left: false, right: false, down: false, up: false });
  };

  useEffect(() => {
    return () => {
      onDirectionChange({ left: false, right: false, down: false, up: false });
    };
  }, [onDirectionChange]);

  const updateFromClientPos = (clientX: number, clientY: number) => {
    const dx = clientX - centerRef.current.x;
    const dy = clientY - centerRef.current.y;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, KNOB_MAX_OFFSET);
    const angle = Math.atan2(dy, dx);

    const kx = dist > 0.5 ? Math.cos(angle) * clampedDist : 0;
    const ky = dist > 0.5 ? Math.sin(angle) * clampedDist : 0;
    setKnobPos({ x: kx, y: ky });

    if (dist > 8) {
      setAngleDeg((angle * 180) / Math.PI);
    } else {
      setAngleDeg(null);
    }

    const nx = kx / KNOB_MAX_OFFSET;
    const ny = ky / KNOB_MAX_OFFSET;
    const radial = Math.hypot(nx, ny);

    const left = nx < -0.22;
    const right = nx > 0.22;
    const down = ny > 0.55;
    // Diagonal-up (upper-left / upper-right) and straight-up all engage Jump cleanly
    const up = radial > 0.35 && ny < -0.36;
    setIsJumpTilt(up);
    emitDir({ left, right, down, up });

    if (up) {
      if (jumpArmedRef.current) {
        jumpArmedRef.current = false;
        onJump();
      }
    } else if (ny > -0.25) {
      jumpArmedRef.current = true;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== null) return;
    e.preventDefault();
    e.stopPropagation();
    nsoAudio.unlock();

    const rect = padRef.current?.getBoundingClientRect();
    if (!rect) return;
    centerRef.current = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    activePointerIdRef.current = e.pointerId;
    setActive(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    updateFromClientPos(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateFromClientPos(e.clientX, e.clientY);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    resetStick();
  };

  return (
    <div
      ref={padRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={resetStick}
      onContextMenu={(e) => e.preventDefault()}
      style={{ width: PAD_RADIUS * 2, height: PAD_RADIUS * 2 }}
      className="relative rounded-full touch-none select-none flex items-center justify-center"
      aria-label="Cần điều khiển di chuyển"
    >
      {/* Outer MOBA track ring */}
      <div
        className={`absolute inset-0 rounded-full border-2 transition-colors duration-150 ${
          active
            ? isJumpTilt
              ? 'bg-[#1a110b]/60 border-[#7dd3fc]/95 shadow-[0_0_20px_rgba(56,189,248,0.38)]'
              : 'bg-[#1a110b]/60 border-[#f4c87a]/90 shadow-[0_0_18px_rgba(244,185,66,0.28)]'
            : 'bg-[#1a110b]/42 border-[#9d6f3d]/70 shadow-[0_4px_14px_rgba(0,0,0,0.45)]'
        }`}
      >
        {/* Inner guidance ring */}
        <div className="absolute inset-4 rounded-full border border-[#cfa468]/20 pointer-events-none" />

        {/* Subtle directional markers */}
        <span className="absolute top-1.5 left-1/2 -translate-x-1/2 text-[9px] font-bold text-[#e6cca5]/55 pointer-events-none">
          ▲
        </span>
        <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[9px] font-bold text-[#e6cca5]/45 pointer-events-none">
          ▼
        </span>
        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[9px] font-bold text-[#e6cca5]/55 pointer-events-none">
          ◀
        </span>
        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[9px] font-bold text-[#e6cca5]/55 pointer-events-none">
          ▶
        </span>

        {/* Active directional wedge highlight */}
        {active && angleDeg !== null && (
          <div
            className="absolute inset-0 rounded-full pointer-events-none"
            style={{
              transform: `rotate(${angleDeg + 90}deg)`,
              background: isJumpTilt
                ? 'conic-gradient(from -32deg at 50% 50%, rgba(125, 211, 252, 0.38) 0deg, rgba(125, 211, 252, 0.38) 64deg, transparent 65deg)'
                : 'conic-gradient(from -32deg at 50% 50%, rgba(244, 200, 122, 0.32) 0deg, rgba(244, 200, 122, 0.32) 64deg, transparent 65deg)',
            }}
          />
        )}
      </div>

      {/* Analog Thumb Puck */}
      <div
        className={`relative w-12 h-12 rounded-full border-2 pointer-events-none flex items-center justify-center transition-shadow duration-150 ${
          active
            ? isJumpTilt
              ? 'bg-gradient-to-b from-[#38bdf8] to-[#0369a1] border-[#e0f2fe] shadow-[0_0_16px_rgba(56,189,248,0.65)]'
              : 'bg-gradient-to-b from-[#d89440] to-[#864c16] border-[#fff0c7] shadow-[0_0_14px_rgba(244,185,66,0.6)]'
            : 'bg-gradient-to-b from-[#6d4932] to-[#3a2519] border-[#d4a66a]/85 shadow-[0_3px_10px_rgba(0,0,0,0.65)]'
        }`}
        style={{
          transform: `translate3d(${knobPos.x}px, ${knobPos.y}px, 0)`,
        }}
      >
        <div className="w-4 h-4 rounded-full border border-[#fff3d6]/45 bg-[#fff3d6]/15" />
      </div>
    </div>
  );
}
