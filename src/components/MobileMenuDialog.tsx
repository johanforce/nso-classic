import {
  Backpack,
  BookMarked,
  BookOpen,
  GraduationCap,
  LogOut,
  Map as MapIcon,
  Maximize2,
  ScrollText,
  Shield,
  Trophy,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { MapTemplate, PrivatePlayerData } from '../../shared/types.ts';
import { getClassName, getHeadPortraitUrl } from '../game/assets.ts';
import type { ActivePanel } from './Hud.tsx';

interface MobileMenuDialogProps {
  player: PrivatePlayerData;
  map: MapTemplate;
  zoneId: number;
  zoneCounts: number[];
  muted: boolean;
  isFullscreen: boolean;
  onClose: () => void;
  onOpenPanel: (panel: ActivePanel) => void;
  onSwitchZone: (zone: number) => void;
  onToggleMute: () => void;
  onRequestLandscape: () => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
}

export default function MobileMenuDialog({
  player,
  map,
  zoneId,
  zoneCounts,
  muted,
  isFullscreen,
  onClose,
  onOpenPanel,
  onSwitchZone,
  onToggleMute,
  onRequestLandscape,
  onOpenAdmin,
  onLogout,
}: MobileMenuDialogProps) {
  const openAndClose = (panel: ActivePanel) => {
    onClose();
    onOpenPanel(panel);
  };

  const menuItems: Array<{
    id: ActivePanel;
    label: string;
    icon: typeof Backpack;
    badge: number;
  }> = [
    { id: 'inventory', label: 'Hành trang', icon: Backpack, badge: 0 },
    { id: 'stats', label: 'Nhân vật', icon: User, badge: player.potentialPoints },
    { id: 'skills', label: 'Kỹ năng', icon: BookOpen, badge: player.skillPoints },
    { id: 'tasks', label: 'Nhiệm vụ', icon: ScrollText, badge: 0 },
    { id: 'worldmap', label: 'Bản đồ', icon: MapIcon, badge: 0 },
    { id: 'notebook', label: 'Sổ tay', icon: BookMarked, badge: 0 },
    { id: 'npcguide', label: 'Thông tin NPC', icon: GraduationCap, badge: 0 },
    { id: 'leaderboard', label: 'Xếp hạng', icon: Trophy, badge: 0 },
  ];

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 bg-black/65 flex items-center justify-center p-2.5"
      onClick={onClose}
    >
      <div
        className="nso-panel rounded-xl w-full max-w-[580px] max-h-[92dvh] flex flex-col overflow-hidden text-[#f5ead6]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {/* Header: Character Snapshot + Quick System Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[#7c5630]/80 bg-[#1f150e]/85">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-11 h-11 rounded-lg nso-slot flex items-center justify-center shrink-0">
              <img
                src={getHeadPortraitUrl(player.hair, player.gender)}
                alt={player.name}
                className="w-9 h-9 object-contain pixelated"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-sm font-bold text-[#ffd97d] truncate">{player.name}</span>
                <span className="text-[11px] font-num text-[#fde68a] shrink-0">Lv.{player.level}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 text-[10px] font-num text-[#d6ba92]">
                <span>{getClassName(player.classId)}</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#fde047]">{player.yen.toLocaleString('vi-VN')} Yên</span>
                <span aria-hidden="true">·</span>
                <span>{player.xu.toLocaleString('vi-VN')} Xu</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#7dd3fc]">{player.luong} Lượng</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRequestLandscape}
              className="nso-btn-secondary min-h-[40px] px-2.5 rounded-lg text-[11px] font-semibold text-[#ffd97d] flex items-center gap-1 whitespace-nowrap"
              title="Xoay ngang & Toàn màn hình"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              {isFullscreen ? 'Xoay ngang' : 'Toàn màn hình'}
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="nso-btn-secondary min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center"
              title={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
            >
              {muted ? <VolumeX className="w-4 h-4 text-[#cbd5e1]" /> : <Volume2 className="w-4 h-4 text-[#ffd97d]" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-[#52392b] flex items-center justify-center text-[#f1dec0]"
              aria-label="Đóng menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Hub Body */}
        <div className="p-3 overflow-y-auto nso-scroll space-y-3">
          {/* Primary Feature Grid */}
          <div className="grid grid-cols-4 gap-2">
            {menuItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openAndClose(item.id)}
                className="relative nso-slot hover:border-[#f4b942] rounded-xl py-2.5 px-2 min-h-[58px] flex flex-col items-center justify-center gap-1 transition-colors"
              >
                <item.icon className="w-4 h-4 text-[#ffd97d]" />
                <span className="text-[11px] font-medium text-[#f5ead6] whitespace-nowrap">{item.label}</span>
                {item.badge > 0 && (
                  <span className="absolute top-1 right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#dc2626] text-[9px] font-bold text-white flex items-center justify-center font-num">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAdmin();
              }}
              className="nso-slot hover:border-[#f4b942] rounded-xl py-2.5 px-2 min-h-[58px] flex flex-col items-center justify-center gap-1 transition-colors"
            >
              <Shield className="w-4 h-4 text-[#ffd97d]" />
              <span className="text-[11px] font-medium text-[#f5ead6] whitespace-nowrap">Quản trị</span>
            </button>
          </div>

          {/* Map & Zone Switcher */}
          <div className="nso-slot rounded-xl p-2.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#ffd97d]">{map.name}</span>
              <span className="text-[11px] text-[#cbb08c] font-num">Đang ở Khu {zoneId}</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {zoneCounts.map((cnt, z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => {
                    onSwitchZone(z);
                    onClose();
                  }}
                  className={`min-h-[38px] rounded-lg text-[11px] font-num font-semibold border transition-colors whitespace-nowrap ${
                    z === zoneId
                      ? 'bg-[#b8732a] border-[#f4c87a] text-white'
                      : 'bg-[#1a120c] border-[#6e4c2d] text-[#d4b891] hover:border-[#f4b942]'
                  }`}
                >
                  Khu {z} ({cnt})
                </button>
              ))}
            </div>
          </div>

          {/* Logout Row */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="w-full min-h-[42px] rounded-xl bg-[#7f1d1d]/55 hover:bg-[#991b1b]/75 border border-[#ef4444]/60 text-xs font-bold text-[#fecaca] flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            Đăng xuất tài khoản
          </button>
        </div>
      </div>
    </div>
  );
}
