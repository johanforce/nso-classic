import { useMemo, useState } from 'react';
import {
  Compass,
  Crown,
  Flame,
  List,
  Lock,
  MapPin,
  Moon,
  RotateCcw,
  Swords,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  VOID_BOSS_BY_MAP_ID,
  WORLD_MAP_HEIGHT,
  WORLD_MAP_NODES,
  WORLD_MAP_REGIONS,
  WORLD_MAP_WIDTH,
  formatCountdown,
} from '../../shared/events.ts';
import type {
  BossRaidPublicState,
  GameCatalog,
  PrivatePlayerData,
} from '../../shared/types.ts';
import fantasyWorldMapBg from '../assets/images/fantasy_ninja_world_map_1798643155989.jpg';

interface WorldMapViewProps {
  player: PrivatePlayerData;
  catalog: GameCatalog;
  bosses: BossRaidPublicState[];
  nowMs: number;
  onTravel: (mapId: number) => void;
  onClose: () => void;
  onOpenEvents: () => void;
}

function formatHpShort(hp: number): string {
  if (hp >= 1_000_000) return `${(hp / 1_000_000).toFixed(hp >= 10_000_000 ? 1 : 2)}M`;
  if (hp >= 1_000) return `${Math.round(hp / 1_000)}K`;
  return String(Math.round(hp));
}

export default function WorldMapView({
  player,
  catalog,
  bosses,
  nowMs,
  onTravel,
  onClose,
  onOpenEvents,
}: WorldMapViewProps) {
  const [viewMode, setViewMode] = useState<'map' | 'list'>('map');
  const [selectedMapId, setSelectedMapId] = useState<number>(player.mapId);
  const [hoveredMapId, setHoveredMapId] = useState<number | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragState, setDragState] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [bgFailed, setBgFailed] = useState(false);

  const metaById = useMemo(
    () => new Map(catalog.mapsMeta.map((m) => [m.id, m])),
    [catalog.mapsMeta],
  );
  const nodeById = useMemo(
    () => new Map(WORLD_MAP_NODES.map((n) => [n.mapId, n])),
    [],
  );
  const bossByMapId = useMemo(
    () => new Map(bosses.map((b) => [b.bossMapId, b])),
    [bosses],
  );

  // Deduplicated undirected edges connecting all 42 maps (real waypoints + Void Rift portals)
  const edges = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ fromId: number; toId: number; isVoid: boolean; cycle?: 'weekly' | 'monthly' }> = [];
    for (const m of catalog.mapsMeta) {
      if (!nodeById.has(m.id)) continue;
      for (const wp of m.waypoints) {
        if (!nodeById.has(wp.targetMapId)) continue;
        const a = Math.min(m.id, wp.targetMapId);
        const b = Math.max(m.id, wp.targetMapId);
        const key = `${a}-${b}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const voidDef = VOID_BOSS_BY_MAP_ID.get(a) ?? VOID_BOSS_BY_MAP_ID.get(b);
        list.push({
          fromId: a,
          toId: b,
          isVoid: Boolean(voidDef),
          cycle: voidDef?.cycleType,
        });
      }
    }
    return list;
  }, [catalog.mapsMeta, nodeById]);

  const selectedMeta = metaById.get(selectedMapId) ?? metaById.get(player.mapId);
  const selectedVoidDef = selectedMeta ? VOID_BOSS_BY_MAP_ID.get(selectedMeta.id) : undefined;
  const selectedBossState = selectedMeta ? bossByMapId.get(selectedMeta.id) : undefined;
  const selectedIsLocked = selectedVoidDef
    ? (selectedBossState?.isLocked ?? true)
    : Boolean(selectedMeta?.locked);

  const activeBossCount = bosses.filter((b) => b.status === 'active').length;

  const connectedNeighbors = useMemo(() => {
    if (!selectedMeta) return [];
    const ids = new Set<number>();
    for (const wp of selectedMeta.waypoints) ids.add(wp.targetMapId);
    return [...ids]
      .map((id) => metaById.get(id))
      .filter((m): m is NonNullable<typeof m> => Boolean(m));
  }, [selectedMeta, metaById]);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('button')) return;
    setDragState({
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    });
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragState) return;
    setPan({
      x: Math.max(-520, Math.min(520, dragState.origX + (e.clientX - dragState.startX))),
      y: Math.max(-320, Math.min(320, dragState.origY + (e.clientY - dragState.startY))),
    });
  }

  function handlePointerUp() {
    setDragState(null);
  }

  function resetView() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  const statusText = (b: BossRaidPublicState | undefined, lockedFallback: boolean) => {
    if (!b) {
      return lockedFallback
        ? { text: 'Đang phong ấn', cls: 'text-[#d4b891]' }
        : { text: 'Đang mở', cls: 'text-[#86efac]' };
    }
    if (b.status === 'active') {
      return { text: `Đang mở · ${b.hpPct}% HP`, cls: 'text-[#fca5a5]' };
    }
    if (b.status === 'upcoming') {
      return { text: 'Sắp khai mở', cls: 'text-[#fde047]' };
    }
    if (b.status === 'defeated') {
      return { text: 'Đã tiêu diệt (Khóa)', cls: 'text-[#cbd5e1]' };
    }
    return {
      text: `Phong ấn · ${formatCountdown(b.nextOpenMs - nowMs)}`,
      cls: 'text-[#d8b4fe]',
    };
  };

  return (
    <div className="space-y-2.5">
      {/* Compact Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#160f0a] border border-[#6e4c2d]/70">
          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              viewMode === 'map'
                ? 'bg-[#8f5520] text-[#fff8dc] shadow-sm'
                : 'text-[#d4b891] hover:text-[#ffd97d]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            Bản đồ lục địa
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              viewMode === 'list'
                ? 'bg-[#8f5520] text-[#fff8dc] shadow-sm'
                : 'text-[#d4b891] hover:text-[#ffd97d]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Danh sách ({catalog.mapsMeta.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenEvents}
            className="px-3 py-1.5 rounded-lg text-[11px] font-semibold border bg-[#3b1557]/85 border-[#c084fc]/60 text-[#f3e8ff] hover:bg-[#4c1d95] flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Moon className="w-3.5 h-3.5 text-[#fde047]" />
            {activeBossCount > 0 ? `${activeBossCount} Boss đang mở` : 'Lịch Phong Ấn'}
          </button>

          {viewMode === 'map' && (
            <div className="flex items-center gap-0.5 bg-[#160f0a] border border-[#6e4c2d]/70 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.9, +(z - 0.15).toFixed(2)))}
                className="p-1.5 rounded hover:bg-[#3d291c] text-[#ffd97d]"
                title="Thu nhỏ"
                aria-label="Thu nhỏ bản đồ"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[10px] font-num text-[#e6cca5] w-9 text-center tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2, +(z + 0.15).toFixed(2)))}
                className="p-1.5 rounded hover:bg-[#3d291c] text-[#ffd97d]"
                title="Phóng to"
                aria-label="Phóng to bản đồ"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={resetView}
                className="p-1.5 rounded hover:bg-[#3d291c] text-[#cbb08c]"
                title="Đặt lại góc nhìn"
                aria-label="Đặt lại góc nhìn"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Quiet Unboxed Legend Line */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-[#d6ba92] px-0.5">
        <span>
          Phong Ấn Quỷ suy yếu vào <strong className="text-[#fde68a]">Thứ 7 – CN</strong> và <strong className="text-[#e9d5ff]">Ngày 1–3 (Trăng Khuyết)</strong> · Kéo thả để di chuyển bản đồ
        </span>
        <span className="flex items-center gap-3 text-[10px] whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5 text-[#f5e1b8]">
            <span className="w-3.5 h-0.5 bg-[#fef0c7] inline-block" /> Đường nối
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#fdba74]">
            <span className="w-3.5 h-0.5 border-t border-dashed border-[#fb923c] inline-block" /> Khe nứt Tuần
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#e9d5ff]">
            <span className="w-3.5 h-0.5 border-t border-dashed border-[#d8b4fe] inline-block" /> Khe nứt Tháng
          </span>
        </span>
      </div>

      {viewMode === 'map' ? (
        <div className="space-y-2.5">
          {/* Illustrated Fantasy World Atlas Viewport */}
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) => {
                const next = z + (e.deltaY < 0 ? 0.12 : -0.12);
                return Math.max(0.9, Math.min(2, +next.toFixed(2)));
              });
            }}
            className={`relative w-full aspect-[16/9] max-h-[520px] rounded-xl border-2 border-[#8c6438]/90 bg-[#0d222b] overflow-hidden select-none touch-none shadow-[inset_0_0_40px_rgba(0,0,0,0.55)] ${
              dragState ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <div
              className="relative w-full h-full origin-center transition-transform duration-100 ease-out"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
            >
              {/* Hand-painted fantasy continent artwork */}
              {!bgFailed ? (
                <img
                  src={fantasyWorldMapBg}
                  alt="Bản đồ thế giới lục địa Ninja"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  onError={() => setBgFailed(true)}
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
                />
              ) : (
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'radial-gradient(circle at 22% 72%, #3f6212 0%, transparent 32%), radial-gradient(circle at 28% 28%, #5b3b4e 0%, transparent 30%), radial-gradient(circle at 52% 45%, #4d5d2b 0%, transparent 32%), radial-gradient(circle at 78% 36%, #3f3a36 0%, transparent 30%), radial-gradient(circle at 82% 74%, #365770 0%, transparent 28%), #0f252e',
                  }}
                />
              )}

              {/* Subtle Interactive SVG Cartography Overlay (Roads, Void Rifts, Pins & Labels) */}
              <svg
                viewBox={`0 0 ${WORLD_MAP_WIDTH} ${WORLD_MAP_HEIGHT}`}
                className="relative z-10 w-full h-full"
              >
                <defs>
                  <filter id="atlasTextShadow" x="-25%" y="-25%" width="150%" height="150%">
                    <feDropShadow dx="0" dy="1.2" stdDeviation="1.8" floodColor="#090604" floodOpacity="0.95" />
                  </filter>
                  <filter id="voidRiftGlow" x="-40%" y="-40%" width="180%" height="180%">
                    <feGaussianBlur stdDeviation="2.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                {/* Antique Compass Rose in Western Ocean */}
                <g transform="translate(86, 134)" opacity="0.72" className="pointer-events-none">
                  <circle r="32" fill="rgba(9, 25, 32, 0.42)" stroke="#e9cfa0" strokeWidth="1" />
                  <circle r="27" fill="none" stroke="#e9cfa0" strokeWidth="0.6" strokeDasharray="3 3" />
                  <polygon points="0,-28 5,-6 0,0 -5,-6" fill="#fde68a" />
                  <polygon points="0,28 5,6 0,0 -5,6" fill="#c9ae7e" />
                  <polygon points="28,0 6,5 0,0 6,-5" fill="#c9ae7e" />
                  <polygon points="-28,0 -6,5 0,0 -6,-5" fill="#c9ae7e" />
                  <circle r="2.8" fill="#fef3c7" stroke="#5c3d1e" strokeWidth="1" />
                  <text y="-36" textAnchor="middle" fill="#fde68a" fontSize="10" fontWeight="700" fontFamily="serif">B</text>
                  <text y="45" textAnchor="middle" fill="#e9cfa0" fontSize="9" fontFamily="serif">N</text>
                  <text x="39" y="3.5" textAnchor="middle" fill="#e9cfa0" fontSize="9" fontFamily="serif">Đ</text>
                  <text x="-39" y="3.5" textAnchor="middle" fill="#e9cfa0" fontSize="9" fontFamily="serif">T</text>
                </g>

                {/* Cartographic Region Titles (Unboxed, blended directly onto sea/margins) */}
                {WORLD_MAP_REGIONS.map((reg) => (
                  <text
                    key={reg.id}
                    x={reg.x}
                    y={reg.y}
                    textAnchor="middle"
                    fill={reg.labelColor}
                    fontSize={reg.id.startsWith('void_') ? '13.5' : '15.5'}
                    fontWeight="800"
                    fontFamily="Georgia, 'Times New Roman', serif"
                    letterSpacing="1.2"
                    filter="url(#atlasTextShadow)"
                    opacity="0.92"
                    className="pointer-events-none"
                  >
                    {reg.label}
                  </text>
                ))}

                {/* Connected Roads & Glowing Void Rift Links */}
                {edges.map((edge) => {
                  const a = nodeById.get(edge.fromId);
                  const b = nodeById.get(edge.toId);
                  if (!a || !b) return null;
                  const voidMapId = VOID_BOSS_BY_MAP_ID.has(edge.fromId)
                    ? edge.fromId
                    : VOID_BOSS_BY_MAP_ID.has(edge.toId)
                      ? edge.toId
                      : null;
                  const bossState = voidMapId !== null ? bossByMapId.get(voidMapId) : undefined;
                  const isVoidActive = bossState?.status === 'active';
                  const focusId = hoveredMapId ?? selectedMapId;
                  const isFocusedEdge = edge.fromId === focusId || edge.toId === focusId;

                  if (edge.isVoid) {
                    const mx = (a.x + b.x) / 2;
                    const my = (a.y + b.y) / 2 + (edge.cycle === 'monthly' ? -24 : 26);
                    const strokeColor =
                      edge.cycle === 'monthly'
                        ? isVoidActive ? '#f0abfc' : '#d8b4fe'
                        : isVoidActive ? '#fdba74' : '#fb923c';
                    return (
                      <path
                        key={`e_${edge.fromId}_${edge.toId}`}
                        d={`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={isVoidActive ? 3.2 : isFocusedEdge ? 2.6 : 1.7}
                        strokeDasharray="6 5"
                        opacity={isVoidActive ? 0.95 : isFocusedEdge ? 0.95 : 0.58}
                        filter={isVoidActive || isFocusedEdge ? 'url(#voidRiftGlow)' : undefined}
                      />
                    );
                  }

                  return (
                    <g key={`e_${edge.fromId}_${edge.toId}`}>
                      {/* Dark ink casing so road reads clearly over every biome */}
                      <line
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke="rgba(18, 12, 8, 0.65)"
                        strokeWidth={isFocusedEdge ? 5 : 3.2}
                        strokeLinecap="round"
                      />
                      <line
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke={isFocusedEdge ? '#fde047' : '#fef3c7'}
                        strokeWidth={isFocusedEdge ? 2.6 : 1.5}
                        strokeDasharray={isFocusedEdge ? undefined : '4 3'}
                        strokeLinecap="round"
                        opacity={isFocusedEdge ? 0.98 : 0.72}
                      />
                    </g>
                  );
                })}

                {/* Map Location Pins */}
                {WORLD_MAP_NODES.map((node) => {
                  const meta = metaById.get(node.mapId);
                  if (!meta) return null;
                  const voidDef = VOID_BOSS_BY_MAP_ID.get(node.mapId);
                  const bossState = bossByMapId.get(node.mapId);
                  const isCurrent = node.mapId === player.mapId;
                  const isSelected = node.mapId === selectedMapId;
                  const isHovered = node.mapId === hoveredMapId;
                  const isSafeHub =
                    node.mapId === 22 ||
                    node.mapId === 10 ||
                    node.mapId === 1 ||
                    node.mapId === 27 ||
                    node.mapId === 72;
                  const isVoid = Boolean(voidDef);
                  const isVoidActive = bossState?.status === 'active';
                  const isLocked = isVoid ? (bossState?.isLocked ?? true) : Boolean(meta.locked);

                  const r = isVoid ? 14 : isSafeHub ? 12 : 8.5;
                  const fill = isVoid
                    ? isVoidActive
                      ? voidDef!.cycleType === 'monthly' ? '#9333ea' : '#ea580c'
                      : voidDef!.cycleType === 'monthly' ? '#2e1065' : '#431407'
                    : isSafeHub
                      ? '#15803d'
                      : meta.zoneTheme === 'ice_cave'
                        ? '#0369a1'
                        : meta.zoneTheme === 'snow'
                          ? '#1d4ed8'
                          : meta.zoneTheme === 'cave'
                            ? '#57534e'
                            : '#b45309';

                  const stroke = isSelected
                    ? '#fef08a'
                    : isCurrent
                      ? '#86efac'
                      : isHovered
                        ? '#ffffff'
                        : isVoid
                          ? voidDef!.cycleType === 'monthly' ? '#e879f9' : '#fb923c'
                          : '#fef3c7';

                  // Show crisp text label always for hubs/bosses/selected/hovered; subtle short text for regular spots
                  const showLabel = true;
                  const labelOffsetY = isVoid ? (node.mapId === 105 ? -20 : r + 13) : r + 12;

                  return (
                    <g
                      key={node.mapId}
                      transform={`translate(${node.x}, ${node.y})`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedMapId(node.mapId);
                      }}
                      onMouseEnter={() => setHoveredMapId(node.mapId)}
                      onMouseLeave={() => setHoveredMapId((cur) => (cur === node.mapId ? null : cur))}
                      style={{ cursor: 'pointer' }}
                    >
                      {/* Expanding ring only for real-time player location or active Void Boss */}
                      {(isCurrent || isVoidActive) && (
                        <circle
                          r={r + 4}
                          fill="none"
                          stroke={isVoidActive ? '#fde047' : '#86efac'}
                          strokeWidth="2"
                        >
                          <animate
                            attributeName="r"
                            values={`${r + 2};${r + 10};${r + 2}`}
                            dur="1.8s"
                            repeatCount="indefinite"
                          />
                          <animate
                            attributeName="opacity"
                            values="0.95;0.15;0.95"
                            dur="1.8s"
                            repeatCount="indefinite"
                          />
                        </circle>
                      )}

                      {/* Outer shadow halo for figure-ground contrast on painted terrain */}
                      <circle r={r + 2.2} fill="rgba(12, 8, 5, 0.72)" />

                      <circle
                        r={isSelected || isHovered ? r + 1.5 : r}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isSelected || isCurrent ? 2.6 : 1.7}
                      />

                      {/* Inner pin marker */}
                      {isVoid ? (
                        <text
                          x={0}
                          y={3.8}
                          textAnchor="middle"
                          fill={isLocked ? '#e2e8f0' : '#fef08a'}
                          fontSize="10"
                          fontWeight="800"
                        >
                          {isLocked ? '×' : '⚔'}
                        </text>
                      ) : isSafeHub ? (
                        <text
                          x={0}
                          y={3.6}
                          textAnchor="middle"
                          fill="#fef9c3"
                          fontSize="9.5"
                          fontWeight="900"
                        >
                          ★
                        </text>
                      ) : (
                        <circle r={2.5} fill="#fef9c3" />
                      )}

                      {/* Live HP bar above active Void Boss island */}
                      {isVoid && isVoidActive && bossState && (
                        <g transform="translate(-22, -23)">
                          <rect width={44} height={5} rx={2.5} fill="#14090d" stroke="#fca5a5" strokeWidth="0.7" />
                          <rect
                            width={Math.max(2, (44 * bossState.hpPct) / 100)}
                            height={5}
                            rx={2.5}
                            fill="#ef4444"
                          />
                        </g>
                      )}

                      {/* Clean unboxed cartography text label with crisp dark halo */}
                      {showLabel && (
                        <text
                          x={0}
                          y={labelOffsetY}
                          textAnchor="middle"
                          fontSize={isSelected || isHovered || isVoid || isSafeHub ? '10.5' : '9.2'}
                          fontWeight={isSelected || isHovered || isVoid || isSafeHub ? '800' : '700'}
                          fill={
                            isSelected || isHovered
                              ? '#fef08a'
                              : isCurrent
                                ? '#86efac'
                                : isVoid
                                  ? voidDef!.cycleType === 'monthly' ? '#f5d0fe' : '#fed7aa'
                                  : isSafeHub
                                    ? '#fef9c3'
                                    : '#ffffff'
                          }
                          stroke="rgba(10, 7, 5, 0.92)"
                          strokeWidth="3.2"
                          paintOrder="stroke fill"
                          strokeLinejoin="round"
                        >
                          {node.shortLabel ?? meta.name}
                        </text>
                      )}

                      {/* Player marker arrow */}
                      {isCurrent && (
                        <g transform={`translate(0, ${-(r + 8)})`}>
                          <polygon points="0,6 -5,-2 5,-2" fill="#4ade80" stroke="#052e16" strokeWidth="1" />
                        </g>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Clean Selected Location Inspector Bar */}
          {selectedMeta && (() => {
            const sb = statusText(selectedBossState, selectedIsLocked);
            const bossTpl = selectedVoidDef ? catalog.mobs[String(selectedVoidDef.bossTemplateId)] : undefined;
            const bossImg = bossTpl?.frames?.[0];
            return (
              <div
                className={`rounded-xl p-3.5 border ${
                  selectedVoidDef
                    ? 'bg-[#1f1126]/92 border-[#9333ea]/55'
                    : 'nso-slot border-[#7c5630]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {selectedVoidDef && (
                      <div className="w-14 h-14 rounded-lg bg-[#140a16] border border-[#a855f7]/50 flex items-center justify-center shrink-0 overflow-hidden">
                        {bossImg ? (
                          <img src={bossImg} alt={selectedVoidDef.name} className="w-12 h-12 object-contain" />
                        ) : (
                          <Flame className="w-6 h-6 text-[#c084fc]" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-sm font-bold text-[#ffd97d]">{selectedMeta.name}</span>
                        {selectedMeta.id === player.mapId && (
                          <span className="text-[11px] font-semibold text-[#86efac]">
                            · Bạn đang ở đây
                          </span>
                        )}
                        {selectedVoidDef && (
                          <span className={`text-[11px] font-semibold ${sb.cls}`}>
                            · {sb.text}
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-[#d6ba92]">
                        {selectedVoidDef ? (
                          <>
                            <span>{selectedVoidDef.cycleType === 'monthly' ? 'Boss Tháng (Trăng Khuyết 1–3)' : 'Boss Tuần (T7–CN)'}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-num">Lv.{selectedVoidDef.level}</span>
                            <span aria-hidden="true"> · </span>
                            <span>Hệ {selectedVoidDef.element}</span>
                            <span aria-hidden="true"> · </span>
                            <span>Cổng từ {selectedVoidDef.hostMapName}</span>
                          </>
                        ) : (
                          <>
                            <span className="font-num">
                              {selectedMeta.mobCount > 0 ? `Quái Lv.${selectedMeta.minMobLevel}–${selectedMeta.maxMobLevel}` : 'Khu vực an toàn'}
                            </span>
                            {selectedMeta.npcCount > 0 && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="font-num">{selectedMeta.npcCount} NPC</span>
                              </>
                            )}
                            <span aria-hidden="true"> · </span>
                            <span>{selectedMeta.description}</span>
                          </>
                        )}
                      </div>

                      {selectedVoidDef && selectedBossState && (
                        <div className="space-y-1.5 pt-1">
                          <div className="flex items-center justify-between text-[10px] font-num">
                            <span className="text-[#fca5a5] font-semibold tabular-nums">
                              HP {formatHpShort(selectedBossState.currentHp)} / {formatHpShort(selectedBossState.maxHp)} ({selectedBossState.hpPct}%)
                            </span>
                            {selectedBossState.myDamage > 0 && (
                              <span className="text-[#7dd3fc] tabular-nums">
                                Sát thương của bạn: {selectedBossState.myDamage.toLocaleString('vi-VN')}
                              </span>
                            )}
                          </div>
                          <div className="h-1.5 rounded bg-[#140a0e] border border-[#7f1d1d]/70 overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-[#b91c1c] via-[#ef4444] to-[#f97316] transition-all duration-300"
                              style={{ width: `${selectedBossState.hpPct}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-[#e6cca5]">
                            <span className="inline-flex items-center gap-1 text-[#fde047]">
                              <Crown className="w-3 h-3" />
                              Top #1: <strong>{selectedBossState.topDamagerName ?? 'Chưa có'}</strong>
                              {selectedBossState.topDamage > 0 ? ` (${formatHpShort(selectedBossState.topDamage)})` : ''}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[#86efac]">
                              <Swords className="w-3 h-3" />
                              Kết liễu: <strong>{selectedBossState.finisherName ?? 'Chưa có'}</strong>
                            </span>
                            <span className="text-[#d8b4fe]">
                              Rơi: {selectedVoidDef.signatureDrops.map((d) => `${d.qty}x ${d.label}`).join(' · ')}
                            </span>
                          </div>
                        </div>
                      )}

                      {connectedNeighbors.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] text-[#a68c6b]">Đường sang:</span>
                          {connectedNeighbors.map((nb) => {
                            const nbVoid = VOID_BOSS_BY_MAP_ID.get(nb.id);
                            const nbBoss = bossByMapId.get(nb.id);
                            const nbLocked = nbVoid ? (nbBoss?.isLocked ?? true) : Boolean(nb.locked);
                            return (
                              <button
                                key={nb.id}
                                type="button"
                                onClick={() => setSelectedMapId(nb.id)}
                                className={`px-2 py-0.5 rounded text-[10px] border transition-colors whitespace-nowrap ${
                                  nbVoid
                                    ? nbLocked
                                      ? 'bg-[#211428] border-[#7e22ce]/50 text-[#d8b4fe] hover:border-[#c084fc]'
                                      : 'bg-[#581c87] border-[#e879f9] text-white font-semibold'
                                    : 'bg-[#1a120c] border-[#6e4c2d] text-[#e6cca5] hover:border-[#fde047]'
                                }`}
                              >
                                {nb.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={selectedIsLocked || selectedMeta.id === player.mapId}
                    onClick={() => {
                      if (selectedIsLocked) return;
                      onTravel(selectedMeta.id);
                      onClose();
                    }}
                    className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      selectedMeta.id === player.mapId
                        ? 'bg-[#14532d]/60 border border-[#22c55e]/50 text-[#86efac] cursor-default'
                        : selectedIsLocked
                          ? 'bg-[#2b1f1c] border border-[#6e4c2d] text-[#a68c6b] cursor-not-allowed'
                          : selectedVoidDef
                            ? 'bg-gradient-to-r from-[#7e22ce] to-[#ea580c] border border-[#fde047] text-white hover:brightness-110'
                            : 'nso-btn'
                    }`}
                  >
                    {selectedMeta.id === player.mapId ? (
                      <>
                        <MapPin className="w-3.5 h-3.5" /> Hiện tại
                      </>
                    ) : selectedIsLocked ? (
                      <>
                        <Lock className="w-3.5 h-3.5" /> Đang khóa
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3.5 h-3.5" /> {selectedVoidDef ? 'Vào Khe Nứt' : 'Dịch chuyển'}
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      ) : (
        /* Quick List Mode */
        <div className="space-y-4">
          {[
            { label: 'Làng & Tam Đại Trường Học', ids: [22, 10, 1, 72, 27], color: 'text-[#86efac]' },
            { label: 'Khu Tân Thủ & Trung Cấp (Lv.1–22)', ids: [23, 25, 21, 26, 2, 3, 4, 5, 6, 20, 7, 8, 9], color: 'text-[#fcd34d]' },
            { label: 'Biên Ải & Cổ Mộ (Lv.25–58)', ids: [31, 32, 33, 34, 35, 36, 37, 38, 39, 40], color: 'text-[#e7e5e4]' },
            { label: 'Tuyết Sơn & Hang Băng (Lv.60–78)', ids: [41, 42, 43, 44, 45, 46], color: 'text-[#7dd3fc]' },
          ].map((group) => (
            <div key={group.label}>
              <div className={`text-xs font-bold mb-1.5 ${group.color}`}>
                {group.label}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {group.ids.map((id) => {
                  const m = metaById.get(id);
                  if (!m) return null;
                  const isCurrent = m.id === player.mapId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        onTravel(m.id);
                        onClose();
                      }}
                      className={`nso-slot rounded-lg p-2 text-left hover:border-[#f4b942] ${
                        isCurrent ? 'nso-slot-active' : ''
                      }`}
                    >
                      <div className="text-xs font-bold text-[#ffd97d] truncate">{m.name}</div>
                      <div className="text-[10px] text-[#cbb08c] font-num tabular-nums">
                        {m.npcCount > 0 ? `${m.npcCount} NPC · ` : ''}
                        {m.mobCount > 0 ? `Lv.${m.minMobLevel}-${m.maxMobLevel}` : 'An toàn'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          <div className="pt-2 border-t border-[#7c5630]/60">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#e9d5ff] mb-2">
              <Flame className="w-3.5 h-3.5 text-[#c084fc]" />
              <span>Hang Boss Hư Không (Thứ 7 – CN & Ngày 1–3 đầu tháng)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {bosses.map((b) => {
                const sb = statusText(b, b.isLocked);
                const tpl = catalog.mobs[String(b.bossTemplateId)];
                const img = tpl?.frames?.[0];
                return (
                  <button
                    key={b.bossMapId}
                    type="button"
                    disabled={b.isLocked}
                    onClick={() => {
                      if (b.isLocked) return;
                      onTravel(b.bossMapId);
                      onClose();
                    }}
                    className={`rounded-lg p-2.5 text-left flex items-center gap-2.5 border transition-colors ${
                      b.isLocked
                        ? 'bg-[#1c1418]/75 border-[#57414d]/60 opacity-75 cursor-not-allowed'
                        : 'bg-[#2a1428]/90 border-[#e879f9] hover:brightness-110'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-lg bg-[#140a14] border border-[#7e22ce]/60 flex items-center justify-center shrink-0 overflow-hidden">
                      {img ? <img src={img} alt={b.name} className="w-10 h-10 object-contain" /> : <Flame className="w-5 h-5 text-[#c084fc]" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-[#fde047] truncate">{b.name}</span>
                        {b.isLocked && <Lock className="w-3 h-3 text-[#cbd5e1] shrink-0" />}
                      </div>
                      <div className="text-[10px] text-[#d8b4fe] truncate">
                        {b.cycleType === 'monthly' ? 'Tháng' : 'Tuần'} · Lv.{b.level} · {b.hostMapName}
                      </div>
                      <div className={`text-[10px] font-semibold mt-0.5 ${sb.cls}`}>
                        {sb.text}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
