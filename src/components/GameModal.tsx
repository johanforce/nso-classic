import { useState } from 'react';
import { Flame, Info, Lock, X } from 'lucide-react';
import {
  getSkillCooldownMs,
  getSkillLevelData,
  getSkillManaCost,
  type EventsStatePayload,
  type GameCatalog,
  type ItemInstance,
  type ItemOption,
  type LeaderboardEntry,
  type NpcDialogPayload,
  type PrivatePlayerData,
} from '../../shared/types.ts';
import {
  GAME_QUESTS,
  HIDDEN_MOTO_QUEST,
  getActiveQuestDef,
  getHiddenMotoState,
  getQuestNpcMapName,
  getQuestNpcName,
  type QuestType,
} from '../../shared/tasks.ts';
import {
  RARITY_TABLE,
  UPGRADE_AURA_TIERS,
  getItemBagCategory,
  getRarityMeta,
  getUpgradeAuraClass,
  isEquippableItemType,
  type BagCategory,
} from '../../shared/rarity.ts';
import { getClassColor, getClassName, getEquipSlotLabel, getIconUrl, getNpcPortraitUrl } from '../game/assets.ts';
import EventsModal from './EventsModal.tsx';
import type { ActivePanel } from './Hud.tsx';
import WorldMapView from './WorldMapView.tsx';

interface NpcGuideEntry {
  npcId: number;
  name: string;
  category: 'school' | 'village';
  locationLabel: string;
  travelMapId: number;
  role: string;
  functions: string[];
  classesTaught?: Array<{ label: string; color: string }>;
}

const NPC_GUIDE_ENTRIES: NpcGuideEntry[] = [
  {
    npcId: 9,
    name: 'Cô Toyotomi',
    category: 'school',
    locationLabel: 'Trường Hirosaki',
    travelMapId: 1,
    role: 'Hiệu trưởng Trường Hirosaki',
    classesTaught: [
      { label: 'Ninja Kiếm (Hỏa)', color: '#ef4444' },
      { label: 'Ninja Phi Tiêu (Băng)', color: '#38bdf8' },
    ],
    functions: [
      'Cho phép nhập học phái Kiếm (cận chiến công ngoại) hoặc Phi Tiêu (tầm xa tốc đánh nhanh).',
      'Cấp vũ khí môn phái ban đầu, mở khóa bộ chiêu thức riêng và xem Bảng xếp hạng.',
    ],
  },
  {
    npcId: 10,
    name: 'Thầy Ookamesama',
    category: 'school',
    locationLabel: 'Trường Ookaza',
    travelMapId: 72,
    role: 'Hiệu trưởng Trường Ookaza',
    classesTaught: [
      { label: 'Ninja Kunai (Lôi/Băng)', color: '#a78bfa' },
      { label: 'Ninja Cung (Tầm xa)', color: '#22c55e' },
    ],
    functions: [
      'Cho phép nhập học phái Kunai (áp sát linh hoạt) hoặc Cung (tầm bắn xa nhất, chí mạng cao).',
      'Cấp vũ khí môn phái ban đầu và mở khóa bộ chiêu thức Trường Ookaza.',
    ],
  },
  {
    npcId: 11,
    name: 'Thầy Kazeto',
    category: 'school',
    locationLabel: 'Trường Haruna',
    travelMapId: 27,
    role: 'Hiệu trưởng Trường Haruna',
    classesTaught: [
      { label: 'Ninja Đao (Hỏa)', color: '#f97316' },
      { label: 'Ninja Quạt (Phong)', color: '#eab308' },
    ],
    functions: [
      'Cho phép nhập học phái Đao (chém diện rộng uy lực mạnh) hoặc Quạt (chiêu phong thuật, hỗ trợ).',
      'Cấp vũ khí môn phái ban đầu và mở khóa bộ chiêu thức Trường Haruna.',
    ],
  },
  {
    npcId: 12,
    name: 'Trưởng làng Tajima',
    category: 'village',
    locationLabel: 'Làng Tone',
    travelMapId: 22,
    role: 'Trưởng làng & Giao nhiệm vụ',
    functions: [
      'Hướng dẫn tiến độ chuỗi Nhiệm vụ chính tuyến và địa điểm săn quái.',
      'Hồi phục sinh lực miễn phí và mở Bảng xếp hạng cao thủ.',
    ],
  },
  {
    npcId: 6,
    name: 'Kenshinto',
    category: 'village',
    locationLabel: 'Làng Tone · Làng Kojin',
    travelMapId: 22,
    role: 'Thợ rèn cường hóa',
    functions: [
      'Mở lò rèn nâng cấp vũ khí, giáp và trang sức lên tới +12 bằng Đá nâng cấp + Yên.',
      'Trang bị cường hóa +4, +8, +12 trở lên phát sáng hào quang nổi bật.',
    ],
  },
  {
    npcId: 7,
    name: 'Umayaki',
    category: 'village',
    locationLabel: 'Tất cả 3 Trường & 2 Làng',
    travelMapId: 22,
    role: 'Xa phu dịch chuyển nhanh',
    functions: [
      'Đưa người chơi đi thẳng giữa Làng Tone, Làng Kojin và 3 Trường Hirosaki, Haruna, Ookaza.',
    ],
  },
  {
    npcId: 0,
    name: 'Kanata',
    category: 'village',
    locationLabel: 'Trường Hirosaki · Haruna · Ookaza',
    travelMapId: 1,
    role: 'Chủ tiệm Binh khí',
    functions: [
      'Bán Kiếm, Phi Tiêu, Kunai, Cung, Đao, Quạt theo các mốc cấp độ bằng Yên.',
    ],
  },
  {
    npcId: 1,
    name: 'Furoya',
    category: 'village',
    locationLabel: 'Trường Hirosaki · Haruna · Ookaza',
    travelMapId: 1,
    role: 'Chủ tiệm Y phục',
    functions: [
      'Bán Áo giáp, Quần, Găng tay và Giày Ninja tăng HP, Thủ và Tốc độ chạy.',
    ],
  },
  {
    npcId: 2,
    name: 'Ameji',
    category: 'village',
    locationLabel: 'Trường Hirosaki · Haruna · Ookaza',
    travelMapId: 1,
    role: 'Chủ tiệm Trang sức',
    functions: [
      'Bán Dây chuyền (Liên), Nhẫn, Ngọc bội và Phù hộ thân.',
    ],
  },
  {
    npcId: 3,
    name: 'Kiriko',
    category: 'village',
    locationLabel: 'Làng Tone · Làng Kojin · 3 Trường',
    travelMapId: 22,
    role: 'Dược sư hiệu thuốc',
    functions: [
      'Bán bình hồi HP, thức ăn nhanh và băng bó hồi phục thể lực miễn phí.',
    ],
  },
  {
    npcId: 4,
    name: 'Tabemono',
    category: 'village',
    locationLabel: 'Làng Tone · Làng Kojin · 3 Trường',
    travelMapId: 22,
    role: 'Chủ quán ăn',
    functions: [
      'Bán cơm nắm và Tempura giúp phục hồi nhanh cả HP lẫn MP.',
    ],
  },
  {
    npcId: 5,
    name: 'Kamakura',
    category: 'village',
    locationLabel: 'Làng Tone · Làng Kojin · 3 Trường',
    travelMapId: 22,
    role: 'Người giữ điểm hồi sinh',
    functions: [
      'Lưu tọa độ hồi sinh tại bản đồ hiện tại và hồi đầy HP & MP.',
    ],
  },
  {
    npcId: 24,
    name: 'Okanechan · Goosho · Rikudou · Shinwa',
    category: 'village',
    locationLabel: 'Các Làng & 3 Trường (cùng Chị Hằng, Rakkii, Kirin, Fujiwara)',
    travelMapId: 22,
    role: 'Cư dân & NPC sự kiện',
    functions: [
      'Giao lưu, hướng dẫn tân thủ khám phá các vùng đất (Sông Watamaro, Làng Kojin, 3 Trường).',
    ],
  },
];

interface GameModalProps {
  panel: ActivePanel;
  player: PrivatePlayerData;
  catalog: GameCatalog;
  npcDialog: NpcDialogPayload | null;
  activeStoreType: number | null;
  leaderboard: LeaderboardEntry[];
  eventsState?: EventsStatePayload | null;
  eventsNowMs?: number;
  onClose: () => void;
  onOpenPanel?: (panel: ActivePanel) => void;
  onClaimLogin?: () => void;
  onClaimDaily?: (questId: string) => void;
  onClaimBossQuest?: (cycleType: 'weekly' | 'monthly') => void;
  onUseItem: (uid: string) => void;
  onUnequip: (slot: string) => void;
  onSellItem: (uid: string) => void;
  onDropItem?: (uid: string) => void;
  onAddStat: (stat: 'str' | 'dex' | 'vit' | 'int', amount: number) => void;
  onAddSkillPoint: (skillTemplateId: number) => void;
  onBindHotbar: (slot: number, skillTemplateId: number | null) => void;
  onNpcOption: (opt: NpcDialogPayload['options'][number]) => void;
  onBuyItem: (storeType: number, templateId: number, qty: number) => void;
  onSecretBuy?: (templateId: number, qty: number, rarity: number, upgrade: number) => void;
  onUpgrade: (equipUid: string, stoneUid: string, useInsurance?: boolean) => void;
  onTravel: (mapId: number) => void;
}

export default function GameModal({
  panel,
  player,
  catalog,
  npcDialog,
  activeStoreType,
  leaderboard,
  eventsState = null,
  eventsNowMs = Date.now(),
  onClose,
  onOpenPanel,
  onClaimLogin,
  onClaimDaily,
  onClaimBossQuest,
  onUseItem,
  onUnequip,
  onSellItem,
  onDropItem,
  onAddStat,
  onAddSkillPoint,
  onBindHotbar,
  onNpcOption,
  onBuyItem,
  onSecretBuy,
  onUpgrade,
  onTravel,
}: GameModalProps) {
  const [selectedBagItem, setSelectedBagItem] = useState<ItemInstance | null>(null);
  const [selectedEquipSlot, setSelectedEquipSlot] = useState<string | null>(null);
  const [bagTab, setBagTab] = useState<BagCategory>('all');
  const [notebookTab, setNotebookTab] = useState<'rarity' | 'aura' | 'options'>('rarity');
  const [notebookSearch, setNotebookSearch] = useState('');
  const [secretCat, setSecretCat] = useState<'weapon' | 'hat' | 'armor' | 'glove' | 'pants' | 'shoes' | 'jewelry' | 'maskpet' | 'stone' | 'consumable'>('weapon');
  const [secretRarity, setSecretRarity] = useState<number>(6);
  const [secretUpgrade, setSecretUpgrade] = useState<number>(12);
  const [secretSearch, setSecretSearch] = useState('');
  const [shopPreview, setShopPreview] = useState<{
    mode: 'shop' | 'secretshop';
    storeType?: number;
    templateId: number;
    price?: number;
    rarity: number;
    upgrade: number;
    options?: ItemOption[];
    sys?: number;
  } | null>(null);
  const [upgradeEquipUid, setUpgradeEquipUid] = useState<string>('');
  const [upgradeStoneUid, setUpgradeStoneUid] = useState<string>('');
  const [useInsurance, setUseInsurance] = useState<boolean>(true);
  const [npcFilter, setNpcFilter] = useState<'all' | 'school' | 'village'>('all');
  const [showTaskInfo, setShowTaskInfo] = useState(false);
  const [npcSearch, setNpcSearch] = useState('');

  const getOptUnlockLevel = (oid: number) =>
    oid === 27 || oid === 30
      ? 4
      : oid === 28 || oid === 31 || oid === 37
        ? 8
        : oid === 29 || oid === 32 || oid === 38
          ? 12
          : oid === 33 || oid === 34 || oid === 35 || oid === 36 || oid === 39
            ? 14
            : 0;

  const getWeaponClassReq = (tplId: number) =>
    tplId >= 94 && tplId <= 98
      ? 1
      : tplId >= 114 && tplId <= 118
        ? 2
        : tplId >= 99 && tplId <= 103
          ? 3
          : tplId >= 109 && tplId <= 113
            ? 4
            : tplId >= 104 && tplId <= 108
              ? 5
              : tplId >= 119 && tplId <= 123
                ? 6
                : 0;

  if (!panel) return null;

  const titleMap: Record<NonNullable<ActivePanel>, string> = {
    inventory: 'Hành trang & Trang bị',
    stats: 'Thông tin nhân vật',
    skills: 'Kỹ năng môn phái',
    tasks: 'Nhiệm vụ hiện tại',
    events: 'Sự kiện · Quà 7 ngày & Boss Hư Không',
    worldmap: 'Bản đồ lớn Lục Địa Ninja',
    notebook: 'Sổ tay tra cứu — Độ hiếm & Chỉ số',
    leaderboard: 'Bảng xếp hạng cao thủ',
    npcguide: 'Thông tin NPC, Thầy Cô & Trường học',
    npc: npcDialog?.name ?? 'NPC',
    shop: 'Cửa hàng vật phẩm',
    secretshop: 'Cửa hàng ẩn — Test Độ Hiếm & Hào Quang',
    upgrade: 'Lò rèn Kenshinto — Nâng cấp trang bị',
    social: 'Người chơi & Bạn bè',
  };

  return (
    <div
      className="fixed inset-0 z-30 bg-black/55 flex items-center justify-center p-2 sm:p-3"
      onClick={onClose}
    >
      <div
        className={`nso-panel rounded-xl w-full ${
          panel === 'worldmap'
            ? 'max-w-[1080px]'
            : panel === 'events'
              ? 'max-w-[820px]'
              : panel === 'secretshop'
                ? 'max-w-[780px]'
                : 'max-w-[680px]'
        } max-h-[94dvh] sm:max-h-[92vh] flex flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-3.5 py-2.5 sm:px-4 sm:py-3 border-b border-[#7c5630]/80 bg-[#2a1c13]/70">
          <h2 className="font-display text-base sm:text-lg font-bold text-[#ffd97d] truncate">{titleMap[panel]}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-[#52392b] text-[#f1dec0]"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto nso-scroll flex-1">
          {panel === 'inventory' && (
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              {/* Equipment slots */}
              <div className="md:col-span-2 space-y-2">
                <div className="text-xs font-semibold text-[#e6cca5]">Đang trang bị</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {[1, 0, 2, 4, 6, 8, 3, 5, 7, 9, 11, 10, 12].map((slot) => {
                    const inst = player.equipment[String(slot)];
                    const tpl = inst ? catalog.items[String(inst.templateId)] : null;
                    const rMeta = inst ? getRarityMeta(inst.rarity) : null;
                    const auraCls = inst ? getUpgradeAuraClass(inst.upgrade) : '';
                    const isSelEquip = selectedEquipSlot === String(slot) && Boolean(inst);
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => inst && setSelectedEquipSlot(String(slot))}
                        className={`nso-slot rounded-lg p-1.5 flex items-center gap-2 text-left hover:border-[#f4b942] min-h-[44px] ${slot === 12 ? 'col-span-2' : ''} ${auraCls ? `nso-aura-frame ${auraCls}` : ''} ${isSelEquip ? 'ring-2 ring-[#fde047]/80' : ''}`}
                        style={
                          inst && rMeta
                            ? {
                                backgroundColor: rMeta.bgHex,
                                borderColor: isSelEquip ? '#fde047' : rMeta.borderHex,
                              }
                            : undefined
                        }
                        title={inst ? 'Nhấn để xem chi tiết trang bị' : getEquipSlotLabel(slot)}
                      >
                        {tpl ? (
                          <img src={getIconUrl(tpl.iconId)} alt={tpl.name} className="w-7 h-7 pixelated shrink-0" />
                        ) : (
                          <span className="w-7 h-7 rounded bg-[#18100b] text-[9px] text-[#7a5d42] flex items-center justify-center shrink-0">
                            {getEquipSlotLabel(slot).slice(0, 2)}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div
                            className="text-[10px] font-semibold truncate"
                            style={{ color: inst && rMeta && rMeta.tier > 0 ? rMeta.textHex : '#f5ead6' }}
                          >
                            {tpl ? `${tpl.name}${inst!.upgrade > 0 ? ` +${inst!.upgrade}` : ''}` : getEquipSlotLabel(slot)}
                          </div>
                          {tpl && (
                            <div className="text-[9px] text-[#cbb08c] truncate">
                              Cấp {tpl.level}
                              {rMeta && rMeta.tier > 0 ? ` · ${rMeta.label}` : ''}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bag Grid */}
              <div className="md:col-span-3 flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#e6cca5]">Túi đồ ({player.bag.length}/42)</span>
                  <span className="font-num text-[#fde047]">{player.yen.toLocaleString('vi-VN')} Yên</span>
                </div>

                {/* Bag Category Tabs */}
                {(() => {
                  const counts = { all: player.bag.length, equip: 0, stone: 0, consumable: 0 };
                  for (const inst of player.bag) {
                    const tpl = catalog.items[String(inst.templateId)];
                    if (!tpl) continue;
                    counts[getItemBagCategory(tpl.type)] += 1;
                  }
                  const tabs: Array<{ id: BagCategory; label: string; count: number }> = [
                    { id: 'all', label: 'Tất cả', count: counts.all },
                    { id: 'equip', label: 'Trang bị', count: counts.equip },
                    { id: 'stone', label: 'Đá nâng cấp', count: counts.stone },
                    { id: 'consumable', label: 'Tiêu hao', count: counts.consumable },
                  ];
                  const filteredBag = player.bag.filter((inst) => {
                    if (bagTab === 'all') return true;
                    const tpl = catalog.items[String(inst.templateId)];
                    return tpl ? getItemBagCategory(tpl.type) === bagTab : false;
                  });
                  return (
                    <>
                      <div className="grid grid-cols-4 gap-1">
                        {tabs.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setBagTab(t.id)}
                            className={`px-1.5 py-1.5 rounded-md text-[10px] font-semibold border transition-colors whitespace-nowrap ${
                              bagTab === t.id
                                ? 'bg-[#8f5520] border-[#f4c87a] text-white'
                                : 'bg-[#1a120c] border-[#6e4c2d] text-[#d4b891] hover:border-[#f4b942]'
                            }`}
                          >
                            {t.label} ({t.count})
                          </button>
                        ))}
                      </div>

                      {filteredBag.length === 0 ? (
                        <div className="nso-slot rounded-lg p-5 text-center text-xs text-[#a68c6b]">
                          Chưa có vật phẩm nào trong mục này.
                        </div>
                      ) : (
                        <div className="grid grid-cols-6 gap-1.5">
                          {filteredBag.map((inst) => {
                            const tpl = catalog.items[String(inst.templateId)];
                            const isEquipItem = Boolean(tpl && isEquippableItemType(tpl.type));
                            const rMeta = isEquipItem ? getRarityMeta(inst.rarity) : null;
                            const auraCls = isEquipItem ? getUpgradeAuraClass(inst.upgrade) : '';
                            const isSel = selectedBagItem?.uid === inst.uid;
                            return (
                              <button
                                key={inst.uid}
                                type="button"
                                onClick={() => setSelectedBagItem(inst)}
                                className={`relative aspect-square rounded-lg nso-slot flex items-center justify-center transition-transform hover:scale-[1.03] ${
                                  auraCls ? `nso-aura-frame ${auraCls}` : ''
                                } ${isSel ? 'nso-slot-active ring-2 ring-[#fde047]/80' : ''}`}
                                style={
                                  rMeta
                                    ? {
                                        backgroundColor: rMeta.bgHex,
                                        borderColor: isSel ? '#fde047' : rMeta.borderHex,
                                      }
                                    : undefined
                                }
                                title={
                                  rMeta && rMeta.tier > 0
                                    ? `[${rMeta.label}] ${tpl?.name ?? ''}`
                                    : tpl?.name
                                }
                              >
                                <img src={getIconUrl(tpl?.iconId)} alt={tpl?.name ?? ''} className="w-7 h-7 pixelated relative z-10" />
                                {inst.quantity > 1 && (
                                  <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/70 text-[9px] font-num font-bold text-[#fde68a] leading-tight z-10">
                                    {inst.quantity}
                                  </span>
                                )}
                                {inst.upgrade > 0 && (
                                  <span className="absolute top-0.5 left-1 text-[9px] font-num font-bold text-[#fde047] drop-shadow z-10">
                                    +{inst.upgrade}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}

                {selectedBagItem && (() => {
                  const fresh = player.bag.find((i) => i.uid === selectedBagItem.uid);
                  if (!fresh) return null;
                  const tpl = catalog.items[String(fresh.templateId)];
                  if (!tpl) return null;
                  const isEquip = isEquippableItemType(tpl.type);
                  const rMeta = isEquip ? getRarityMeta(fresh.rarity) : null;
                  const auraCls = isEquip ? getUpgradeAuraClass(fresh.upgrade) : '';
                  const rarityMult = rMeta ? rMeta.statMult : 1;
                  const usableSpecialIds = new Set([28, 34, 36, 38, 240, 241, 247, 248, 252, 253]);
                  const isConsumable =
                    tpl.type === 16 || tpl.type === 17 || tpl.type === 18 || (tpl.type === 27 && usableSpecialIds.has(tpl.id));
                  const getOptUnlock = (oid: number) =>
                    oid === 27 || oid === 30
                      ? 4
                      : oid === 28 || oid === 31 || oid === 37
                        ? 8
                        : oid === 29 || oid === 32 || oid === 38
                          ? 12
                          : oid === 33 || oid === 34 || oid === 35 || oid === 36 || oid === 39
                            ? 14
                            : 0;
                  return (
                    <div
                      className="mt-1 p-3 rounded-lg nso-slot space-y-2 border"
                      style={
                        rMeta
                          ? {
                              backgroundColor: rMeta.bgHex,
                              borderColor: rMeta.borderHex,
                            }
                          : undefined
                      }
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-11 h-11 rounded-lg border flex items-center justify-center shrink-0 ${
                            auraCls ? `nso-aura-frame ${auraCls}` : ''
                          }`}
                          style={
                            rMeta
                              ? { backgroundColor: '#17100b', borderColor: rMeta.borderHex }
                              : { backgroundColor: '#17100b', borderColor: '#7c5630' }
                          }
                        >
                          <img src={getIconUrl(tpl.iconId)} alt={tpl.name} className="w-8 h-8 pixelated relative z-10" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div
                            className="text-xs font-bold flex flex-wrap items-center gap-1.5"
                            style={{ color: rMeta && rMeta.tier > 0 ? rMeta.textHex : '#ffd97d' }}
                          >
                            <span>
                              {tpl.name} {fresh.upgrade > 0 ? `+${fresh.upgrade}` : ''}
                              {fresh.quantity > 1 ? ` ×${fresh.quantity}` : ''}
                            </span>
                            {rMeta && (
                              <span
                                className="px-1.5 py-0.5 rounded text-[9px] font-bold border"
                                style={{
                                  borderColor: rMeta.borderHex,
                                  color: rMeta.textHex,
                                  backgroundColor: 'rgba(0,0,0,0.35)',
                                }}
                              >
                                {rMeta.label}
                                {rMeta.statMult > 1 ? ` ×${rMeta.statMult.toFixed(2)}` : ''}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#d6ba92]">
                            Cấp {tpl.level}
                            {!isEquip && ` · ${fresh.quantity}/99`}
                            {' · '}
                            {tpl.description || getEquipSlotLabel(tpl.type)}
                          </div>
                          {tpl.type === 1 && (() => {
                            const reqCls =
                              tpl.id >= 94 && tpl.id <= 98 ? 1 :
                              tpl.id >= 114 && tpl.id <= 118 ? 2 :
                              tpl.id >= 99 && tpl.id <= 103 ? 3 :
                              tpl.id >= 109 && tpl.id <= 113 ? 4 :
                              tpl.id >= 104 && tpl.id <= 108 ? 5 :
                              tpl.id >= 119 && tpl.id <= 123 ? 6 : 0;
                            if (!reqCls) return null;
                            const ok = player.classId === reqCls;
                            return (
                              <div className={`text-[10px] font-bold mt-0.5 ${ok ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>
                                Yêu cầu: {getClassName(reqCls)}{ok ? '' : ' (Khác môn phái)'}
                              </div>
                            );
                          })()}
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                          {(isEquip || isConsumable) && (
                            <button
                              type="button"
                              onClick={() => {
                                onUseItem(fresh.uid);
                                setSelectedBagItem(null);
                              }}
                              className="nso-btn px-2.5 py-1.5 rounded text-xs font-bold"
                            >
                              {isEquip ? 'Mặc' : 'Dùng'}
                            </button>
                          )}
                          {onDropItem && (
                            <button
                              type="button"
                              onClick={() => {
                                onDropItem(fresh.uid);
                                setSelectedBagItem(null);
                              }}
                              className="nso-btn-secondary px-2 py-1.5 rounded text-xs text-[#fde047]"
                              title="Ném vật phẩm ra đất cho mọi người có thể nhặt"
                            >
                              Ném
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onSellItem(fresh.uid);
                              setSelectedBagItem(null);
                            }}
                            className="nso-btn-secondary px-2 py-1.5 rounded text-xs"
                          >
                            Bán
                          </button>
                        </div>
                      </div>
                      {isEquip && fresh.options && fresh.options.length > 0 && (
                        <div className="pt-1.5 border-t border-white/15 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-0.5">
                          {fresh.options.map((opt, oi) => {
                            const optMeta = catalog.itemOptions[String(opt.id)];
                            const reqUp = getOptUnlock(opt.id);
                            const unlocked = fresh.upgrade >= reqUp;
                            const val =
                              reqUp === 0
                                ? Math.round(opt.param * (1 + fresh.upgrade * 0.14) * rarityMult)
                                : Math.round(opt.param * rarityMult);
                            const label = optMeta
                              ? optMeta.name.replace('#', String(val))
                              : `Chỉ số #${opt.id}: +${val}`;
                            return (
                              <div
                                key={`${opt.id}_${oi}`}
                                className={`text-[10px] font-num ${
                                  unlocked
                                    ? reqUp > 0
                                      ? 'text-[#4ade80]'
                                      : 'text-[#f1dec0]'
                                    : 'text-[#8c7355]'
                                }`}
                              >
                                {label}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {selectedEquipSlot !== null && (() => {
                  const eqInst = player.equipment[selectedEquipSlot];
                  const eqTpl = eqInst ? catalog.items[String(eqInst.templateId)] : null;
                  if (!eqInst || !eqTpl) return null;
                  const rMeta = getRarityMeta(eqInst.rarity);
                  const auraCls = getUpgradeAuraClass(eqInst.upgrade);
                  const rarityMult = rMeta ? rMeta.statMult : 1;
                  const reqCls = eqTpl.type === 1 ? getWeaponClassReq(eqTpl.id) : 0;
                  const reqOk = reqCls === 0 || player.classId === reqCls;
                  return (
                    <div
                      className="fixed inset-0 z-40 bg-black/65 flex items-center justify-center p-3"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEquipSlot(null);
                      }}
                    >
                      <div
                        className="nso-panel rounded-xl w-full max-w-[420px] p-4 space-y-3 border"
                        style={{
                          borderColor: rMeta.tier > 0 ? rMeta.borderHex : '#7c5630',
                        }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-start justify-between gap-2 border-b border-[#7c5630]/70 pb-2.5">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-12 h-12 rounded-lg border flex items-center justify-center shrink-0 ${
                                auraCls ? `nso-aura-frame ${auraCls}` : ''
                              }`}
                              style={{ backgroundColor: '#17100b', borderColor: rMeta.borderHex }}
                            >
                              <img src={getIconUrl(eqTpl.iconId)} alt={eqTpl.name} className="w-9 h-9 pixelated relative z-10" />
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <div
                                className="text-sm font-bold flex flex-wrap items-center gap-1.5"
                                style={{ color: rMeta.tier > 0 ? rMeta.textHex : '#ffd97d' }}
                              >
                                <span className="truncate">
                                  {eqTpl.name}
                                  {eqInst.upgrade > 0 ? ` +${eqInst.upgrade}` : ''}
                                </span>
                              </div>
                              <div className="text-[11px] text-[#cbb08c] font-num">
                                {getEquipSlotLabel(Number(selectedEquipSlot))} · Cấp {eqTpl.level}
                                {rMeta.tier > 0 ? ` · ${rMeta.label}` : ''}
                                {rMeta.statMult > 1 ? ` ×${rMeta.statMult.toFixed(2)}` : ''}
                              </div>
                              {reqCls > 0 && (
                                <div className={`text-[10px] font-bold ${reqOk ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>
                                  Môn phái: {getClassName(reqCls)}
                                </div>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedEquipSlot(null)}
                            className="p-1 rounded hover:bg-[#52392b] text-[#f1dec0] shrink-0"
                            aria-label="Đóng"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        {eqTpl.description && (
                          <p className="text-[11px] text-[#d6ba92] leading-snug">{eqTpl.description}</p>
                        )}

                        {eqInst.options && eqInst.options.length > 0 ? (
                          <div className="nso-slot rounded-lg p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1">
                            {eqInst.options.map((opt, oi) => {
                              const optMeta = catalog.itemOptions[String(opt.id)];
                              const reqUp = getOptUnlockLevel(opt.id);
                              const unlocked = eqInst.upgrade >= reqUp;
                              const val =
                                reqUp === 0
                                  ? Math.round(opt.param * (1 + eqInst.upgrade * 0.14) * rarityMult)
                                  : Math.round(opt.param * rarityMult);
                              const label = optMeta
                                ? optMeta.name.replace('#', String(val))
                                : `Chỉ số #${opt.id}: +${val}`;
                              return (
                                <div
                                  key={`${opt.id}_${oi}`}
                                  className={`text-[11px] font-num ${
                                    unlocked
                                      ? reqUp > 0
                                        ? 'text-[#4ade80]'
                                        : 'text-[#f1dec0]'
                                      : 'text-[#8c7355]'
                                  }`}
                                >
                                  {label}
                                  {!unlocked && ` (+${reqUp})`}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="nso-slot rounded-lg p-2.5 text-[11px] text-[#a68c6b]">
                            Không có dòng chỉ số cộng thêm.
                          </div>
                        )}

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              onUnequip(selectedEquipSlot);
                              setSelectedEquipSlot(null);
                            }}
                            className="nso-btn px-4 py-1.5 rounded-lg text-xs font-bold"
                          >
                            Tháo
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedEquipSlot(null)}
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
            </div>
          )}

          {panel === 'stats' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="nso-slot rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d6ba92]">Môn phái</span>
                  <span className="text-xs font-bold" style={{ color: getClassColor(player.classId) }}>
                    {getClassName(player.classId)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d6ba92]">Cấp độ</span>
                  <span className="text-xs font-num font-bold text-[#ffd97d]">Lv.{player.level}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d6ba92]">Kinh nghiệm (EXP)</span>
                  <span className="text-xs font-num font-bold text-[#fde047]">
                    {Math.round(player.exp).toLocaleString('vi-VN')} / {Math.round(player.expToNext).toLocaleString('vi-VN')}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d6ba92]">Tấn công</span>
                  <span className="text-xs font-num font-bold text-[#fca5a5]">{player.atk}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d6ba92]">Phòng thủ</span>
                  <span className="text-xs font-num font-bold text-[#93c5fd]">{player.def}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d6ba92]">Chí mạng</span>
                  <span className="text-xs font-num font-bold text-[#fde047]">{player.crit}%</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d6ba92]">Tốc độ chạy</span>
                  <span className="text-xs font-num font-bold text-[#86efac]">{player.speed}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d6ba92]">Né đòn / Chính xác</span>
                  <span className="text-xs font-num font-bold text-[#e0f2fe]">
                    {player.evasion ?? 0} / {player.accuracy ?? 0}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#d6ba92]">Kháng (Hỏa / Băng / Phong / All)</span>
                  <span className="text-xs font-num font-bold text-[#fcd34d]">
                    {player.resistFire ?? 0}/{player.resistIce ?? 0}/{player.resistWind ?? 0}/{player.resistAll ?? 0}
                  </span>
                </div>
                {((player.reflect ?? 0) > 0 || (player.hpRegen5s ?? 0) > 0 || (player.mpRegen5s ?? 0) > 0) && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#d6ba92]">Phản đòn / Hồi HP·MP 5s</span>
                    <span className="text-xs font-num font-bold text-[#4ade80]">
                      {player.reflect ?? 0} · +{player.hpRegen5s ?? 0}/+{player.mpRegen5s ?? 0}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-[#5a3f28]">
                  <span className="text-xs text-[#d6ba92]">Quái đã hạ</span>
                  <span className="text-xs font-num font-bold text-white">{player.mobsKilled}</span>
                </div>
              </div>

              <div className="nso-slot rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-[#ffd97d]">Điểm tiềm năng</span>
                  <span className="text-sm font-num font-bold text-[#fde047]">{player.potentialPoints}</span>
                </div>
                {[
                  { key: 'str' as const, label: 'Sức mạnh (Công ngoại)', val: player.str },
                  { key: 'dex' as const, label: 'Thân pháp (Chí mạng / Né)', val: player.dex },
                  { key: 'vit' as const, label: 'Thể lực (HP / Thủ)', val: player.vit },
                  { key: 'int' as const, label: 'Chakra (MP / Công nội)', val: player.int },
                ].map((s) => (
                  <div key={s.key} className="flex items-center justify-between gap-2 py-1">
                    <div>
                      <div className="text-xs font-semibold text-[#f5ead6]">{s.label}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-num font-bold text-white w-8 text-right">{s.val}</span>
                      <button
                        type="button"
                        disabled={player.potentialPoints <= 0}
                        onClick={() => onAddStat(s.key, 1)}
                        className="nso-btn w-7 h-7 rounded font-bold text-sm"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {panel === 'skills' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#e6cca5]">
                  Môn phái: <strong style={{ color: getClassColor(player.classId) }}>{getClassName(player.classId)}</strong>
                </span>
                <span className="font-num text-[#fde047]">Điểm kỹ năng: {player.skillPoints}</span>
              </div>

              {player.classId === 0 && (
                <div className="text-xs text-[#fde68a] bg-[#3b2715] border border-[#b8732a]/70 rounded-lg p-3">
                  Hãy dùng <strong>Umayaki</strong> hoặc <strong>Bản đồ</strong> để tới Trường Hirosaki, Haruna hoặc Ookaza nhập học một trong 6 môn phái Ninja và mở khóa tuyệt kỹ!
                </div>
              )}

              <div className="space-y-2">
                {(() => {
                  const classSkillIds =
                    player.classId > 0 ? catalog.classes[String(player.classId)]?.skillTemplateIds ?? [] : [];
                  const skillRows =
                    classSkillIds.length > 0
                      ? classSkillIds.map((id) => {
                          const found = player.skills.find((s) => s.templateId === id);
                          return found ?? { templateId: id, point: 0 };
                        })
                      : player.skills;
                  return skillRows
                    .slice()
                    .sort((a, b) => {
                      const la = getSkillLevelData(catalog.skills[String(a.templateId)], 1)?.level ?? 1;
                      const lb = getSkillLevelData(catalog.skills[String(b.templateId)], 1)?.level ?? 1;
                      return la - lb || a.templateId - b.templateId;
                    })
                    .map((sk) => {
                      const tpl = catalog.skills[String(sk.templateId)];
                      if (!tpl) return null;
                      const reqLv = getSkillLevelData(tpl, 1)?.level ?? 1;
                      const curLvData = getSkillLevelData(tpl, Math.max(1, sk.point));
                      const cdMs = getSkillCooldownMs(tpl, Math.max(1, sk.point));
                      const mana = getSkillManaCost(sk.templateId, tpl, Math.max(1, sk.point));
                      const isLockedByLevel = sk.point <= 0 && player.level < reqLv;
                      const canUpgrade =
                        tpl.maxPoint > 0 &&
                        player.skillPoints > 0 &&
                        sk.point < Math.max(1, tpl.maxPoint) &&
                        !isLockedByLevel;
                      const isPassive = tpl.type === 0;
                      const canBind = !isPassive && sk.point > 0 && tpl.id !== 0;

                      return (
                        <div
                          key={sk.templateId}
                          className={`nso-slot rounded-lg p-3 flex items-center gap-3 ${isLockedByLevel ? 'opacity-70' : ''}`}
                        >
                          <img src={getIconUrl(tpl.iconId)} alt={tpl.name} className="w-10 h-10 pixelated shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-[#ffd97d]">{tpl.name}</span>
                              <span className="text-[10px] font-num text-[#7dd3fc]">
                                {tpl.maxPoint > 0 ? `Lv.${sk.point}/${tpl.maxPoint}` : 'Cơ bản'}
                              </span>
                              <span
                                className={`text-[9px] px-1.5 py-0.5 rounded border ${
                                  isPassive
                                    ? 'bg-[#1e293b] border-[#475569] text-[#cbd5e1]'
                                    : tpl.type === 2 || tpl.type === 4
                                      ? 'bg-[#14532d]/70 border-[#4ade80]/40 text-[#86efac]'
                                      : 'bg-[#451a03]/80 border-[#f59e0b]/40 text-[#fde68a]'
                                }`}
                              >
                                {isPassive ? 'Bị động' : tpl.type === 2 || tpl.type === 4 ? 'Hỗ trợ' : 'Chủ động'}
                              </span>
                              {isLockedByLevel && (
                                <span className="text-[9px] font-num px-1.5 py-0.5 rounded bg-[#450a0a] border border-[#ef4444]/40 text-[#fca5a5]">
                                  Yêu cầu Lv.{reqLv}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#cbb08c] line-clamp-2 mt-0.5">
                              {tpl.description || 'Chiêu thức Ninja'}
                            </p>
                            {!isPassive && curLvData && (
                              <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] font-num text-[#9f8262]">
                                <span>MP: {mana}</span>
                                <span>Hồi: {(cdMs / 1000).toFixed(cdMs >= 5000 ? 0 : 1)}s</span>
                                {tpl.type !== 2 && <span>Mục tiêu: {Math.max(1, curLvData.maxFight)}</span>}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {canBind && (
                              <div className="flex items-center gap-0.5" title="Chọn ô [1-5] để gán hoặc nhấn lại để gỡ">
                                {[0, 1, 2, 3, 4].map((slot) => {
                                  const boundHere = player.hotbar[slot] === sk.templateId;
                                  return (
                                    <button
                                      key={slot}
                                      type="button"
                                      onClick={() => onBindHotbar(slot, boundHere ? null : sk.templateId)}
                                      className={`w-6 h-6 text-[10px] font-num rounded border transition-colors ${
                                        boundHere
                                          ? 'bg-[#b8732a] border-[#f4c87a] text-white'
                                          : 'bg-[#1a120c] border-[#6e4c2d] text-[#c7ae8b] hover:border-[#f4b942]'
                                      }`}
                                      title={boundHere ? `Bấm để gỡ khỏi ô ${slot + 1}` : `Gán vào ô ${slot + 1}`}
                                    >
                                      {slot + 1}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            {tpl.maxPoint > 0 && (
                              <button
                                type="button"
                                disabled={!canUpgrade}
                                onClick={() => onAddSkillPoint(sk.templateId)}
                                className="nso-btn w-8 h-8 rounded font-bold text-sm"
                                title={
                                  isLockedByLevel
                                    ? `Cần đạt cấp ${reqLv} mới học được chiêu này`
                                    : sk.point >= Math.max(1, tpl.maxPoint)
                                      ? 'Đã đạt cấp tối đa'
                                      : 'Cộng 1 điểm kỹ năng'
                                }
                              >
                                +
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    });
                })()}
              </div>
            </div>
          )}

          {panel === 'tasks' && (() => {
            const q = getActiveQuestDef(player.task.taskId);
            const completedMainCount = GAME_QUESTS.filter((item) =>
              player.task.completedIds.includes(item.id),
            ).length;
            const totalPct = Math.round((completedMainCount / GAME_QUESTS.length) * 100);
            const questTypeLabel = (qt?: QuestType): string => {
              switch (qt) {
                case 'talk_npc':
                  return 'Gặp NPC';
                case 'level':
                  return 'Cấp độ';
                case 'enroll':
                  return 'Nhập học';
                case 'visit_map':
                  return 'Thám hiểm';
                case 'upgrade':
                  return 'Lò rèn';
                case 'use_consumable':
                  return 'Hồi sức';
                default:
                  return 'Săn quái';
              }
            };

            const activeStep = player.task.step;
            const count = Math.min(player.task.count, q.requiredCount);
            const pct = Math.max(0, Math.min(100, Math.round((count / Math.max(1, q.requiredCount)) * 100)));
            const npcName = getQuestNpcName(q.npcId);
            const npcMapName = getQuestNpcMapName(q.npcMapId);
            const statusText =
              activeStep === 0
                ? 'Chưa nhận'
                : activeStep === 2
                  ? `Về trả · ${npcName}`
                  : `${count}/${q.requiredCount}`;
            const statusCls =
              activeStep === 0
                ? 'text-[#7dd3fc]'
                : activeStep === 2
                  ? 'text-[#4ade80]'
                  : 'text-[#fde047]';

            const hm = getHiddenMotoState(player.task.completedIds);
            const hmPct = Math.round((hm.progress / Math.max(1, hm.target)) * 100);

            return (
              <div className="space-y-3">
                {/* Single Active Tab & Progress Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#7c5630]/60 pb-2">
                  <div className="px-3 py-1 rounded-lg bg-[#8f5520] border border-[#f4c87a] text-xs font-bold text-white whitespace-nowrap">
                    Đang làm
                  </div>
                  <div className="flex items-center gap-2.5 text-xs text-[#e6cca5] font-num">
                    {hm.stage === 'completed' && (
                      <span className="text-[11px] font-semibold text-[#fde047]">🏍️ Xe Moto: Đã mở</span>
                    )}
                    <span>Cốt truyện: <strong className="text-[#4ade80]">{completedMainCount}/{GAME_QUESTS.length}</strong> ({totalPct}%)</span>
                  </div>
                </div>

                {/* Focused Active Quest Card */}
                <div className="nso-slot nso-slot-active rounded-xl p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-num font-bold text-[#cbb08c] shrink-0">
                          {q.repeatable ? '∞' : `#${q.id + 1}`}
                        </span>
                        <span className="text-sm font-bold text-[#ffd97d] truncate">{q.name}</span>
                        <button
                          type="button"
                          onClick={() => setShowTaskInfo(true)}
                          className="p-0.5 rounded-full text-[#cbb08c] hover:text-[#fde047] hover:bg-white/10 transition-colors shrink-0"
                          title="Xem mô tả & địa điểm chi tiết"
                          aria-label="Thông tin nhiệm vụ"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="text-[11px] text-[#cbb08c]">
                        {questTypeLabel(q.questType)} · {q.locationHint}
                      </div>
                    </div>
                    <span className={`text-xs font-bold font-num whitespace-nowrap shrink-0 ${statusCls}`}>
                      {statusText}
                    </span>
                  </div>

                  {/* Objective & Progress */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#f5ead6] font-medium">{q.targetLabel}</span>
                      <span className="font-num font-bold text-[#fde047] shrink-0">
                        {count}/{q.requiredCount}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#140e09] border border-[#5a3f28] overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${activeStep === 2 ? 'bg-[#22c55e]' : 'bg-gradient-to-r from-[#d97706] to-[#facc15]'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {/* Compact Key Info Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-white/10 text-[11px]">
                    <div className="text-[#93c5fd]">
                      NPC: <strong className="text-[#e0f2fe]">{npcName}</strong> · {npcMapName}
                    </div>
                    <div className="font-num text-[#fde047] sm:text-right">
                      Thưởng: {q.rewardYen.toLocaleString('vi-VN')} Yên · {q.rewardExp.toLocaleString('vi-VN')} EXP
                    </div>
                    {q.npcAssist && (
                      <div className="sm:col-span-2 text-[#86efac]">
                        Quà NPC: <strong>{q.npcAssist.label}</strong>
                      </div>
                    )}
                  </div>

                  {/* Concise Action Buttons */}
                  <div className="pt-1 flex flex-wrap items-center justify-end gap-2">
                    {activeStep !== 1 ? (
                      <button
                        type="button"
                        onClick={() => {
                          onTravel(q.npcMapId);
                          onClose();
                        }}
                        className="nso-btn px-3.5 py-1.5 rounded-lg text-xs font-bold"
                      >
                        {activeStep === 2 ? `Về trả (${npcName})` : `Gặp ${npcName}`}
                      </button>
                    ) : q.questType === 'enroll' ? (
                      [
                        { id: 1, label: 'Trường Hirosaki' },
                        { id: 72, label: 'Trường Ookaza' },
                        { id: 27, label: 'Trường Haruna' },
                      ].map((sch) => (
                        <button
                          key={sch.id}
                          type="button"
                          onClick={() => {
                            onTravel(sch.id);
                            onClose();
                          }}
                          className="nso-btn px-3 py-1.5 rounded-lg text-xs font-bold"
                        >
                          {sch.label}
                        </button>
                      ))
                    ) : (
                      q.travelMapId !== undefined && (
                        <button
                          type="button"
                          onClick={() => {
                            onTravel(q.travelMapId!);
                            onClose();
                          }}
                          className="nso-btn px-3.5 py-1.5 rounded-lg text-xs font-bold"
                        >
                          {q.questType === 'talk_npc' ? `Gặp ${npcName}` : 'Đến làm NV'}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Unlocked Hidden Moto Quest Card (only visible once discovered!) */}
                {(hm.stage === 'active' || hm.stage === 'ready') && (
                  <div className="nso-slot rounded-xl p-3.5 space-y-2.5 border border-[#c084fc]/70 bg-[#261436]/65">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#e879f9] truncate">
                          Nhiệm vụ ẩn · {HIDDEN_MOTO_QUEST.name}
                        </div>
                        <div className="text-[11px] text-[#d8b4fe]">
                          {HIDDEN_MOTO_QUEST.locationHint}
                        </div>
                      </div>
                      <span className={`text-xs font-bold font-num whitespace-nowrap shrink-0 ${hm.stage === 'ready' ? 'text-[#4ade80]' : 'text-[#fde047]'}`}>
                        {hm.stage === 'ready' ? 'Về trả · Kenshinto' : `${hm.progress}/${hm.target}`}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#f5ead6] font-medium">{HIDDEN_MOTO_QUEST.targetLabel}</span>
                        <span className="font-num font-bold text-[#fde047] shrink-0">
                          {hm.progress}/{hm.target}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#140e09] border border-[#581c87] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${hm.stage === 'ready' ? 'bg-[#22c55e]' : 'bg-gradient-to-r from-[#a855f7] to-[#facc15]'}`}
                          style={{ width: `${hmPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/10 text-[11px]">
                      <span className="text-[#fde047] font-semibold">
                        Thưởng: {HIDDEN_MOTO_QUEST.rewardItemName} + {HIDDEN_MOTO_QUEST.rewardYen.toLocaleString('vi-VN')} Yên
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onTravel(hm.stage === 'ready' ? HIDDEN_MOTO_QUEST.npcMapId : 7);
                          onClose();
                        }}
                        className="nso-btn px-3 py-1.5 rounded-lg text-xs font-bold"
                      >
                        {hm.stage === 'ready' ? 'Gặp Kenshinto (Làng Kojin)' : 'Tới Rừng Mishima (Lv.16+)'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Quest Info Dialog */}
                {showTaskInfo && (
                  <div
                    className="fixed inset-0 z-40 bg-black/65 flex items-center justify-center p-3"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowTaskInfo(false);
                    }}
                  >
                    <div
                      className="nso-panel rounded-xl w-full max-w-[420px] p-4 space-y-3 border border-[#f4c87a]/70"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-between border-b border-[#7c5630]/70 pb-2">
                        <span className="text-sm font-bold text-[#ffd97d]">
                          {q.repeatable ? '∞' : `#${q.id + 1}`} · {q.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowTaskInfo(false)}
                          className="p-1 rounded hover:bg-[#52392b] text-[#f1dec0]"
                          aria-label="Đóng"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="space-y-2 text-xs text-[#e6cca5] leading-relaxed">
                        {q.storyText && <p className="italic text-[#f5ead6]">{q.storyText}</p>}
                        <div className="nso-slot rounded-lg p-2.5 space-y-1 text-[11px]">
                          <div>Mục tiêu: <strong className="text-[#fde047]">{q.targetLabel} ({q.requiredCount})</strong></div>
                          <div>Địa điểm: <strong>{q.locationHint}</strong></div>
                          <div>NPC giao & trả: <strong className="text-[#93c5fd]">{npcName} ({npcMapName})</strong></div>
                          <div>Thưởng: <strong className="text-[#fde047]">{q.rewardYen.toLocaleString('vi-VN')} Yên · {q.rewardExp.toLocaleString('vi-VN')} EXP</strong></div>
                          {q.npcAssist && <div>Quà kèm: <strong className="text-[#86efac]">{q.npcAssist.label}</strong></div>}
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setShowTaskInfo(false)}
                          className="nso-btn px-4 py-1.5 rounded-lg text-xs font-bold"
                        >
                          Đóng
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {panel === 'npc' && npcDialog && (
            <div className="space-y-4">
              <div className="nso-slot rounded-xl p-4 text-sm text-[#f5ead6] leading-relaxed whitespace-pre-line">
                {npcDialog.greeting}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {npcDialog.options.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onNpcOption(opt)}
                    className={
                      opt.action === 'quest_complete' || opt.action === 'hidden_complete'
                        ? 'sm:col-span-2 bg-gradient-to-r from-[#15803d] via-[#b45309] to-[#d97706] hover:brightness-110 border border-[#fde047] text-white py-2.5 px-4 rounded-lg text-xs font-bold shadow-md text-left'
                        : opt.action === 'quest_accept' || opt.action === 'hidden_accept'
                          ? 'sm:col-span-2 bg-gradient-to-r from-[#0369a1] via-[#1d4ed8] to-[#0284c7] hover:brightness-110 border border-[#7dd3fc] text-white py-2.5 px-4 rounded-lg text-xs font-bold shadow-md text-left'
                          : opt.action === 'hidden_clue'
                            ? 'sm:col-span-2 bg-gradient-to-r from-[#581c87] to-[#7e22ce] hover:brightness-110 border border-[#d8b4fe] text-white py-2.5 px-4 rounded-lg text-xs font-bold shadow-md text-left'
                            : opt.action === 'close'
                              ? 'nso-btn-secondary py-2.5 px-4 rounded-lg text-xs font-semibold'
                              : 'nso-btn py-2.5 px-4 rounded-lg text-xs font-bold'
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {panel === 'shop' && activeStoreType !== null && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#e6cca5]">Chọn vật phẩm cần mua</span>
                <span className="font-num font-bold text-[#fde047]">Bạn có: {player.yen.toLocaleString('vi-VN')} Yên</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(catalog.stores[String(activeStoreType)] ?? []).map((entry) => {
                  const tpl = catalog.items[String(entry.templateId)];
                  if (!tpl) return null;
                  const price = entry.yen > 0 ? entry.yen : entry.coin > 0 ? entry.coin : 200;
                  return (
                    <div
                      key={entry.templateId}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        setShopPreview({
                          mode: 'shop',
                          storeType: activeStoreType,
                          templateId: entry.templateId,
                          price,
                          rarity: 0,
                          upgrade: 0,
                          options: entry.options,
                          sys: entry.sys,
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setShopPreview({
                            mode: 'shop',
                            storeType: activeStoreType,
                            templateId: entry.templateId,
                            price,
                            rarity: 0,
                            upgrade: 0,
                            options: entry.options,
                            sys: entry.sys,
                          });
                        }
                      }}
                      className="nso-slot rounded-lg p-2.5 flex items-center gap-2.5 cursor-pointer hover:brightness-110 transition"
                    >
                      <img src={getIconUrl(tpl.iconId)} alt={tpl.name} className="w-9 h-9 pixelated shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-bold text-[#ffd97d] truncate">{tpl.name}</div>
                        <div className="text-[10px] font-num text-[#fde047]">
                          Lv.{tpl.level} · {price.toLocaleString('vi-VN')} Yên
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onBuyItem(activeStoreType, entry.templateId, 1);
                        }}
                        className="nso-btn px-3 py-1.5 rounded text-xs font-bold shrink-0"
                      >
                        Mua
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {panel === 'secretshop' && (() => {
            const CAT_TABS: Array<{ id: typeof secretCat; label: string; types: number[]; isEquip: boolean }> = [
              { id: 'weapon', label: 'Vũ khí', types: [1], isEquip: true },
              { id: 'hat', label: 'Nón/Trâm', types: [0], isEquip: true },
              { id: 'armor', label: 'Áo', types: [2], isEquip: true },
              { id: 'glove', label: 'Găng', types: [4], isEquip: true },
              { id: 'pants', label: 'Quần', types: [6], isEquip: true },
              { id: 'shoes', label: 'Giày', types: [8], isEquip: true },
              { id: 'jewelry', label: 'Trang sức', types: [3, 5, 7, 9], isEquip: true },
              { id: 'maskpet', label: 'Mặt nạ & Thú', types: [10, 11], isEquip: true },
              { id: 'stone', label: 'Đá & Bảo hiểm', types: [26, 28], isEquip: false },
              { id: 'consumable', label: 'Tiêu hao & SK', types: [16, 17, 18, 21, 22, 27], isEquip: false },
            ];
            const activeTab = CAT_TABS.find((t) => t.id === secretCat) ?? CAT_TABS[0];
            const q = secretSearch.trim().toLowerCase();
            const items = Object.values(catalog.items)
              .filter((tpl) => activeTab.types.includes(tpl.type))
              .filter((tpl) => !q || tpl.name.toLowerCase().includes(q) || String(tpl.id).includes(q))
              .sort((a, b) => a.level - b.level || a.id - b.id);
            const rMeta = getRarityMeta(secretRarity);
            const auraCls = activeTab.isEquip ? getUpgradeAuraClass(secretUpgrade) : '';
            const UPGRADE_OPTS: Array<{ lv: number; tag: string; color: string }> = [
              { lv: 0, tag: 'Thường', color: '#b8a28c' },
              { lv: 4, tag: 'Lam', color: '#38bdf8' },
              { lv: 8, tag: 'Tím', color: '#c084fc' },
              { lv: 12, tag: 'Đỏ', color: '#f87171' },
              { lv: 15, tag: 'Vàng', color: '#facc15' },
              { lv: 16, tag: 'Max', color: '#fde047' },
            ];

            return (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#fde047] font-semibold">
                    Chế độ thử nghiệm · Tất cả vật phẩm 0 Yên
                  </span>
                  <span className={`font-num font-bold ${player.bag.length >= 42 ? 'text-[#f87171]' : 'text-[#86efac]'}`}>
                    Túi đồ: {player.bag.length}/42 ô
                  </span>
                </div>

                {/* Category tabs */}
                <div className="flex flex-wrap gap-1.5">
                  {CAT_TABS.map((t) => {
                    const active = secretCat === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSecretCat(t.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
                          active ? 'nso-btn' : 'nso-btn-secondary text-[#e6cca5]'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                {/* Rarity & Upgrade selectors (equipment categories only) */}
                {activeTab.isEquip && (
                  <div className="space-y-2 p-2.5 rounded-lg bg-[#1c130d]/85 border border-[#6b4a2a]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#e6cca5] mr-1">Bậc độ hiếm:</span>
                      {RARITY_TABLE.map((meta) => {
                        const selected = secretRarity === meta.tier;
                        return (
                          <button
                            key={meta.tier}
                            type="button"
                            onClick={() => setSecretRarity(meta.tier)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition ${
                              selected ? 'ring-2 ring-[#fde047] scale-[1.03]' : 'opacity-85 hover:opacity-100'
                            }`}
                            style={{
                              backgroundColor: meta.bgHex,
                              borderColor: meta.borderHex,
                              color: meta.textHex,
                            }}
                          >
                            {meta.label} <span className="text-[9px] opacity-80">×{meta.statMult.toFixed(2)}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#e6cca5] mr-1">Cấp cường hóa:</span>
                      {UPGRADE_OPTS.map((opt) => {
                        const selected = secretUpgrade === opt.lv;
                        return (
                          <button
                            key={opt.lv}
                            type="button"
                            onClick={() => setSecretUpgrade(opt.lv)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition ${
                              selected
                                ? 'bg-[#3b291c] border-[#fde047] ring-1 ring-[#fde047]'
                                : 'bg-[#221710] border-[#5a3f28] hover:border-[#a67a4c]'
                            }`}
                            style={{ color: opt.color }}
                          >
                            +{opt.lv} <span className="text-[9px] opacity-80">({opt.tag})</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Search */}
                <input
                  type="text"
                  value={secretSearch}
                  onChange={(e) => setSecretSearch(e.target.value)}
                  placeholder={`Tìm trong ${activeTab.label} (tên hoặc ID)...`}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#18100b] border border-[#6b4a2a] text-xs text-[#f5ead6] placeholder:text-[#9c8266] focus:outline-none focus:border-[#fde047]"
                />

                {/* Item grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[46vh] overflow-y-auto nso-scroll pr-1">
                  {items.length === 0 && (
                    <div className="col-span-full text-center text-xs text-[#a68c6b] py-6">
                      Không tìm thấy vật phẩm phù hợp.
                    </div>
                  )}
                  {items.map((tpl) => {
                    const genderTag = tpl.gender === 0 ? ' · Nữ' : tpl.gender === 1 ? ' · Nam' : '';
                    return (
                      <div
                        key={tpl.id}
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          setShopPreview({
                            mode: 'secretshop',
                            templateId: tpl.id,
                            price: 0,
                            rarity: activeTab.isEquip ? secretRarity : 0,
                            upgrade: activeTab.isEquip ? secretUpgrade : 0,
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setShopPreview({
                              mode: 'secretshop',
                              templateId: tpl.id,
                              price: 0,
                              rarity: activeTab.isEquip ? secretRarity : 0,
                              upgrade: activeTab.isEquip ? secretUpgrade : 0,
                            });
                          }
                        }}
                        className={`nso-slot rounded-lg p-2.5 flex items-center gap-2.5 cursor-pointer hover:brightness-110 transition ${
                          activeTab.isEquip && auraCls ? `nso-aura-frame ${auraCls}` : ''
                        }`}
                        style={
                          activeTab.isEquip
                            ? {
                                backgroundColor: rMeta.bgHex,
                                borderColor: rMeta.borderHex,
                                boxShadow: rMeta.tier > 0 ? `0 0 10px ${rMeta.glowRgba}` : undefined,
                              }
                            : undefined
                        }
                      >
                        <img
                          src={getIconUrl(tpl.iconId)}
                          alt={tpl.name}
                          className="w-9 h-9 pixelated shrink-0 relative z-10"
                        />
                        <div className="flex-1 min-w-0 relative z-10">
                          <div
                            className="text-xs font-bold truncate"
                            style={{ color: activeTab.isEquip && rMeta.tier > 0 ? rMeta.textHex : '#ffd97d' }}
                          >
                            {tpl.name}
                            {activeTab.isEquip && secretUpgrade > 0 ? ` +${secretUpgrade}` : ''}
                          </div>
                          <div className="text-[10px] font-num text-[#d4bc9c] truncate">
                            Lv.{tpl.level}{genderTag} · #{tpl.id}
                            {activeTab.isEquip ? ` · ${rMeta.label}` : ''}
                          </div>
                        </div>

                        {activeTab.isEquip ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSecretBuy?.(tpl.id, 1, secretRarity, secretUpgrade);
                            }}
                            className="nso-btn px-2.5 py-1.5 rounded text-[11px] font-bold shrink-0 relative z-10"
                          >
                            Nhận
                          </button>
                        ) : (
                          <div className="flex items-center gap-1 shrink-0 relative z-10">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSecretBuy?.(tpl.id, 1, 0, 0);
                              }}
                              className="nso-btn-secondary px-2 py-1 rounded text-[10px] font-bold"
                            >
                              x1
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSecretBuy?.(tpl.id, 10, 0, 0);
                              }}
                              className="nso-btn px-2 py-1 rounded text-[10px] font-bold"
                            >
                              x10
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {panel === 'upgrade' && (() => {
            const equipCandidates = [
              ...Object.values(player.equipment).filter((x): x is ItemInstance => Boolean(x)),
              ...player.bag.filter((i) => {
                const t = catalog.items[String(i.templateId)];
                return t && isEquippableItemType(t.type);
              }),
            ];
            const stoneCandidates = player.bag.filter((i) => catalog.items[String(i.templateId)]?.type === 26);
            const insuranceCount = player.bag
              .filter((i) => i.templateId === 242)
              .reduce((sum, i) => sum + i.quantity, 0);
            const selEq = equipCandidates.find((i) => i.uid === upgradeEquipUid) ?? equipCandidates[0];
            const selSt = stoneCandidates.find((i) => i.uid === upgradeStoneUid) ?? stoneCandidates[0];
            const estChance =
              selEq && selSt
                ? Math.min(95, Math.max(8, 86 - selEq.upgrade * 6 + (selSt.templateId + 1) * 6))
                : 0;
            const canUseIns = Boolean(selEq && selEq.upgrade < 8 && insuranceCount > 0);
            const eqTpl = selEq ? catalog.items[String(selEq.templateId)] : undefined;
            const coinTable = eqTpl
              ? eqTpl.type === 1
                ? catalog.upgrades.coinUpWeapon
                : eqTpl.type === 0 || eqTpl.type === 2 || eqTpl.type === 4 || eqTpl.type === 6 || eqTpl.type === 8
                  ? catalog.upgrades.coinUpClothe
                  : catalog.upgrades.coinUpAdorn
              : [];
            const estCost = selEq ? Math.min(80000, Math.max(200, Math.round((coinTable[selEq.upgrade] ?? 500) / 10))) : 0;
            const isMaxed = Boolean(selEq && selEq.upgrade >= 16);

            return (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#e6cca5] mb-1.5">1. Chọn trang bị (Tối đa +16)</div>
                    <div className="space-y-1.5 max-h-[200px] overflow-y-auto nso-scroll">
                      {equipCandidates.map((inst) => {
                        const tpl = catalog.items[String(inst.templateId)];
                        const rMeta = getRarityMeta(inst.rarity);
                        const auraCls = getUpgradeAuraClass(inst.upgrade);
                        const active = selEq?.uid === inst.uid;
                        return (
                          <button
                            key={inst.uid}
                            type="button"
                            onClick={() => setUpgradeEquipUid(inst.uid)}
                            className={`w-full nso-slot rounded-lg p-2 flex items-center gap-2 text-left ${
                              auraCls ? `nso-aura-frame ${auraCls}` : ''
                            } ${active ? 'ring-2 ring-[#fde047]/80' : ''}`}
                            style={{
                              backgroundColor: rMeta.bgHex,
                              borderColor: active ? '#fde047' : rMeta.borderHex,
                            }}
                          >
                            <img src={getIconUrl(tpl?.iconId)} alt="" className="w-7 h-7 pixelated shrink-0 relative z-10" />
                            <div className="min-w-0 flex-1">
                              <div
                                className="text-xs font-semibold truncate"
                                style={{ color: rMeta.tier > 0 ? rMeta.textHex : '#f5ead6' }}
                              >
                                {tpl?.name} {inst.upgrade > 0 ? `+${inst.upgrade}` : ''}
                              </div>
                              <div className="text-[9px] text-[#cbb08c]">{rMeta.label}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-[#e6cca5] mb-1.5">2. Chọn đá cường hóa</div>
                    <div className="space-y-1.5 max-h-[200px] overflow-y-auto nso-scroll">
                      {stoneCandidates.length === 0 && (
                        <div className="text-xs text-[#a68c6b] p-2">Bạn chưa có Đá nâng cấp. Hãy đánh quái để nhặt!</div>
                      )}
                      {stoneCandidates.map((inst) => {
                        const tpl = catalog.items[String(inst.templateId)];
                        const active = selSt?.uid === inst.uid;
                        return (
                          <button
                            key={inst.uid}
                            type="button"
                            onClick={() => setUpgradeStoneUid(inst.uid)}
                            className={`w-full nso-slot rounded-lg p-2 flex items-center gap-2 text-left ${active ? 'nso-slot-active' : ''}`}
                          >
                            <img src={getIconUrl(tpl?.iconId)} alt="" className="w-7 h-7 pixelated" />
                            <span className="text-xs text-[#f5ead6] flex-1">{tpl?.name}</span>
                            <span className="text-xs font-num text-[#fde047]">x{inst.quantity}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="nso-slot rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <label className={`flex items-center gap-2 ${canUseIns ? 'text-[#86efac] cursor-pointer' : 'text-[#8c7355]'}`}>
                      <input
                        type="checkbox"
                        checked={canUseIns && useInsurance}
                        disabled={!canUseIns}
                        onChange={(e) => setUseInsurance(e.target.checked)}
                        className="accent-[#4ade80]"
                      />
                      <span>
                        Dùng Bảo hiểm sơ cấp (+1→+8, đang có <strong>{insuranceCount}</strong>)
                      </span>
                    </label>
                    {selEq && selEq.upgrade >= 4 && !(canUseIns && useInsurance) && !isMaxed && (
                      <span className="text-[10px] text-[#fca5a5]">Thất bại tụt -1 cấp</span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div className="text-xs space-y-0.5">
                      <div className="text-[#e6cca5]">
                        {isMaxed ? (
                          <strong className="text-[#fde047]">Đã đạt cấp tối đa (+16)</strong>
                        ) : (
                          <>
                            Tỉ lệ thành công:{' '}
                            <strong className="font-num text-[#4ade80]">{estChance}%</strong> · Chi phí:{' '}
                            <strong className="font-num text-[#fde047]">{estCost.toLocaleString('vi-VN')} Yên</strong>
                          </>
                        )}
                      </div>
                      <div className="text-[#cbb08c] font-num">Yên hiện có: {player.yen.toLocaleString('vi-VN')}</div>
                    </div>
                    <button
                      type="button"
                      disabled={!selEq || !selSt || isMaxed}
                      onClick={() => selEq && selSt && onUpgrade(selEq.uid, selSt.uid, canUseIns && useInsurance)}
                      className="nso-btn px-6 py-2.5 rounded-lg text-sm font-bold"
                    >
                      Cường hóa
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {panel === 'events' && (
            <EventsModal
              eventsState={eventsState}
              catalog={catalog}
              nowMs={eventsNowMs}
              onClaimLogin={() => onClaimLogin?.()}
              onClaimDaily={(questId) => onClaimDaily?.(questId)}
              onClaimBossQuest={(cycleType) => onClaimBossQuest?.(cycleType)}
              onTravel={onTravel}
              onOpenWorldMap={() => onOpenPanel?.('worldmap')}
              onClose={onClose}
            />
          )}

          {panel === 'worldmap' && (
            <WorldMapView
              player={player}
              catalog={catalog}
              bosses={eventsState?.bosses ?? []}
              nowMs={eventsNowMs}
              onTravel={onTravel}
              onClose={onClose}
              onOpenEvents={() => onOpenPanel?.('events')}
            />
          )}

          {panel === 'notebook' && (() => {
            const optList = Object.values(catalog.itemOptions).filter((o) =>
              !notebookSearch.trim()
                ? true
                : o.name.toLowerCase().includes(notebookSearch.trim().toLowerCase()) ||
                  String(o.id).includes(notebookSearch.trim()),
            );
            return (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'rarity' as const, label: '7 bậc độ hiếm & % rớt' },
                    { id: 'aura' as const, label: 'Mốc hào quang đập đồ' },
                    { id: 'options' as const, label: `Chỉ số gốc (${Object.keys(catalog.itemOptions).length})` },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setNotebookTab(t.id)}
                      className={`px-2 py-2 rounded-lg text-[11px] font-bold border transition-colors ${
                        notebookTab === t.id
                          ? 'bg-[#8f5520] border-[#f4c87a] text-white'
                          : 'bg-[#1a120c] border-[#6e4c2d] text-[#d4b891] hover:border-[#f4b942]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {notebookTab === 'rarity' && (
                  <div className="space-y-2.5">
                    <div className="text-[11px] text-[#d6ba92]">
                      Khi quái hoặc boss rơi trang bị, hệ thống quay 7 bậc độ hiếm dưới đây. Bậc càng cao, tỉ lệ càng siêu hiếm và toàn bộ dòng chỉ số gốc được nhân thêm hệ số sức mạnh tương ứng.
                    </div>
                    <div className="overflow-x-auto nso-scroll">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead>
                          <tr className="border-b border-[#7c5630]/80 text-[#ffd97d]">
                            <th className="py-1.5 pr-2">Bậc màu</th>
                            <th className="py-1.5 px-2 text-center font-num">Hệ số</th>
                            <th className="py-1.5 px-2 text-right font-num">Quái thường</th>
                            <th className="py-1.5 px-2 text-right font-num">Boss ★</th>
                            <th className="py-1.5 pl-2 text-right font-num">Đại Boss ★★</th>
                          </tr>
                        </thead>
                        <tbody>
                          {RARITY_TABLE.map((r) => (
                            <tr key={r.key} className="border-b border-[#5a3f28]/50">
                              <td className="py-2 pr-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="w-7 h-7 rounded-md border flex items-center justify-center shrink-0"
                                    style={{ backgroundColor: r.bgHex, borderColor: r.borderHex }}
                                  >
                                    <img src={getIconUrl(160)} alt="" className="w-5 h-5 pixelated" />
                                  </span>
                                  <span className="font-bold" style={{ color: r.textHex }}>
                                    {r.label}
                                  </span>
                                </div>
                              </td>
                              <td className="py-2 px-2 text-center font-num font-bold text-[#fde68a]">
                                ×{r.statMult.toFixed(2)}
                              </td>
                              <td className="py-2 px-2 text-right font-num text-[#f1dec0]">
                                {r.rates.normal.toFixed(2)}%
                              </td>
                              <td className="py-2 px-2 text-right font-num text-[#7dd3fc]">
                                {r.rates.boss1.toFixed(2)}%
                              </td>
                              <td className="py-2 pl-2 text-right font-num font-bold text-[#fca5a5]">
                                {r.rates.boss2.toFixed(2)}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="nso-slot rounded-lg p-2.5 text-[10px] text-[#cbb08c] space-y-1">
                      <div>• Quái thường: 10% cơ hội rơi trang bị (từ Lv.5 trở lên), sau đó quay bảng trên.</div>
                      <div>• Boss ★ (Bọ Cạp Vương, Ốc Sên Chúa): 650.000 HP — chắc chắn rơi 1 trang bị Lv.40–50.</div>
                      <div>• Đại Boss ★★ (Heo Rừng Chúa, Bọ Chúa Địa Ngục, Xà Vương Tím): 1.2–3.5 triệu HP — chắc chắn rơi trang bị Lv.50 & thông báo toàn máy chủ khi ra đồ Đỏ/Vàng.</div>
                    </div>
                  </div>
                )}

                {notebookTab === 'aura' && (
                  <div className="space-y-2.5">
                    <div className="text-[11px] text-[#d6ba92]">
                      Trang bị cường hóa từ <strong>+4</strong> trở lên sẽ có <strong>hào quang chạy quanh viền khung</strong> (xem thử trực tiếp bên dưới). Cấp tối đa là <strong>+16</strong> theo đúng bảng nâng cấp gốc.
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {UPGRADE_AURA_TIERS.map((a) => (
                        <div key={a.className} className="nso-slot rounded-xl p-3 flex items-center gap-3">
                          <div
                            className={`w-12 h-12 rounded-lg bg-[#1c130d] border flex items-center justify-center shrink-0 nso-aura-frame ${a.className}`}
                            style={{ borderColor: a.colorHex }}
                          >
                            <img src={getIconUrl(160)} alt="" className="w-8 h-8 pixelated relative z-10" />
                            <span className="absolute top-0.5 left-1 text-[8px] font-num font-bold text-[#fde047] z-10">
                              +{a.max}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold" style={{ color: a.colorHex }}>
                              {a.label} (+{a.min} → +{a.max})
                            </div>
                            <div className="text-[10px] text-[#d6ba92] mt-0.5 leading-snug">{a.desc}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="nso-slot rounded-lg p-2.5 text-[10px] text-[#cbb08c] space-y-1">
                      <div>• Mở thêm dòng ẩn gốc tại mốc: <strong>+4</strong> (hồi HP/MP 5s), <strong>+8</strong> (% HP/MP & chí mạng), <strong>+12</strong> (HP/MP & công vũ khí), <strong>+14</strong> (kháng & sát thương chí mạng).</div>
                      <div>• Bảo hiểm sơ cấp dùng cho mốc <strong>+1 → +8</strong> để không bị tụt cấp khi thất bại.</div>
                    </div>
                  </div>
                )}

                {notebookTab === 'options' && (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={notebookSearch}
                      onChange={(e) => setNotebookSearch(e.target.value)}
                      placeholder="Tìm theo tên chỉ số hoặc mã ID (ví dụ: Kháng hỏa, Né đòn, 47)..."
                      className="w-full px-3 py-2 rounded-lg text-xs bg-[#140e09] border border-[#6e4c2d] text-white placeholder-[#8a6e51] focus:outline-none focus:border-[#f4b942]"
                    />
                    <div className="max-h-[300px] overflow-y-auto nso-scroll grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {optList.map((o) => (
                        <div key={o.id} className="nso-slot rounded-md px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px]">
                          <span className="text-[#f1dec0] truncate">{o.name}</span>
                          <span className="font-num text-[#a68c6b] shrink-0">#{o.id}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {panel === 'leaderboard' && (
            <div className="space-y-1.5">
              {leaderboard.length === 0 ? (
                <div className="text-xs text-[#cbb08c] text-center py-6">Chưa có dữ liệu xếp hạng.</div>
              ) : (
                leaderboard.map((entry) => (
                  <div key={`${entry.rank}_${entry.name}`} className="nso-slot rounded-lg px-3 py-2 flex items-center gap-3 text-xs">
                    <span className={`font-num font-bold w-6 text-center ${entry.rank <= 3 ? 'text-[#fde047]' : 'text-[#cbb08c]'}`}>
                      #{entry.rank}
                    </span>
                    <span className="font-bold text-[#f5ead6] flex-1 truncate">{entry.name}</span>
                    <span className="text-[11px]" style={{ color: getClassColor(entry.classId) }}>
                      {getClassName(entry.classId)}
                    </span>
                    <span className="font-num font-bold text-[#7dd3fc] w-14 text-right">Lv.{entry.level}</span>
                    <span className="font-num text-[#fde047] w-20 text-right">{entry.yen.toLocaleString('vi-VN')}</span>
                  </div>
                ))
              )}
            </div>
          )}
          {panel === 'npcguide' && (() => {
            const q = npcSearch.trim().toLowerCase();
            const list = NPC_GUIDE_ENTRIES.filter((entry) => {
              if (npcFilter !== 'all' && entry.category !== npcFilter) return false;
              if (!q) return true;
              const hay = [
                entry.name,
                entry.locationLabel,
                entry.role,
                ...entry.functions,
                ...(entry.classesTaught?.map((c) => c.label) ?? []),
              ]
                .join(' ')
                .toLowerCase();
              return hay.includes(q);
            });

            return (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {[
                      { id: 'all' as const, label: 'Tất cả' },
                      { id: 'school' as const, label: '3 Trường & Thầy Cô' },
                      { id: 'village' as const, label: 'Làng & Dịch vụ' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setNpcFilter(tab.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
                          npcFilter === tab.id
                            ? 'bg-[#b8732a] border-[#f4c87a] text-white'
                            : 'bg-[#1a120c] border-[#6e4c2d] text-[#d6ba92] hover:border-[#f4b942]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={npcSearch}
                    onChange={(e) => setNpcSearch(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                    placeholder="Tìm thầy cô, trường, chức năng..."
                    className="w-full sm:w-52 px-2.5 py-1 rounded-md text-xs bg-[#140e09]/90 border border-[#6e4c2d] text-white placeholder-[#8a6e51] focus:outline-none focus:border-[#f4b942]"
                  />
                </div>

                <div className="space-y-2">
                  {list.length === 0 ? (
                    <div className="text-xs text-[#cbb08c] text-center py-6">
                      Không tìm thấy NPC phù hợp.
                    </div>
                  ) : (
                    list.map((entry) => {
                      const isHere = player.mapId === entry.travelMapId;
                      return (
                        <div
                          key={entry.npcId}
                          className={`nso-slot rounded-xl p-3 flex items-start gap-3 ${
                            entry.category === 'school' ? 'border-[#f4b942]/60 bg-[#2c1d13]/85' : ''
                          }`}
                        >
                          <div className="w-11 h-11 rounded-lg bg-[#18100b] border border-[#6e4c2d] flex items-center justify-center shrink-0">
                            <img
                              src={getNpcPortraitUrl(entry.npcId)}
                              alt={entry.name}
                              className="w-9 h-9 object-contain pixelated"
                            />
                          </div>

                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="text-xs font-bold text-[#ffd97d]">{entry.name}</span>
                                <span className="text-[11px] text-[#cbb08c]"> · {entry.role}</span>
                              </div>
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#18100b] border border-[#7c5630] text-[#7dd3fc]">
                                {entry.locationLabel}
                              </span>
                            </div>

                            {entry.classesTaught && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {entry.classesTaught.map((c) => (
                                  <span
                                    key={c.label}
                                    className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#140e09] border border-[#5a3f28]"
                                    style={{ color: c.color }}
                                  >
                                    {c.label}
                                  </span>
                                ))}
                              </div>
                            )}

                            <ul className="space-y-0.5 text-[11px] text-[#f5ead6]/90 leading-snug">
                              {entry.functions.map((fn, idx) => (
                                <li key={idx}>• {fn}</li>
                              ))}
                            </ul>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              onTravel(entry.travelMapId);
                              onClose();
                            }}
                            className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${
                              isHere ? 'nso-btn-secondary text-[#86efac]' : 'nso-btn'
                            }`}
                          >
                            {isHere ? 'Đang ở đây' : 'Tới ngay'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Shop / Hidden Shop Item Detail Dialog */}
      {shopPreview && (panel === 'shop' || panel === 'secretshop') && (() => {
        const tpl = catalog.items[String(shopPreview.templateId)];
        if (!tpl) return null;
        const isEquip = isEquippableItemType(tpl.type);
        const rMeta = isEquip ? getRarityMeta(shopPreview.rarity) : null;
        const auraCls = isEquip ? getUpgradeAuraClass(shopPreview.upgrade) : '';
        const auraInfo = isEquip
          ? UPGRADE_AURA_TIERS.find((t) => shopPreview.upgrade >= t.min && shopPreview.upgrade <= t.max)
          : undefined;
        const rarityMult = rMeta ? rMeta.statMult : 1;

        const getOptUnlock = (oid: number) =>
          oid === 27 || oid === 30
            ? 4
            : oid === 28 || oid === 31 || oid === 37
              ? 8
              : oid === 29 || oid === 32 || oid === 38
                ? 12
                : oid === 33 || oid === 34 || oid === 35 || oid === 36 || oid === 39
                  ? 14
                  : 0;

        // Resolve authentic options from store entry or closest-level store item of same type
        let previewOpts: ItemOption[] = shopPreview.options ? [...shopPreview.options] : [];
        let previewSys = shopPreview.sys ?? 0;
        if (isEquip && previewOpts.length === 0) {
          let foundDirect = false;
          const sameType: Array<{ level: number; options: ItemOption[]; sys: number }> = [];
          for (const entries of Object.values(catalog.stores)) {
            for (const e of entries) {
              if (!e.options || e.options.length === 0) continue;
              const etpl = catalog.items[String(e.templateId)];
              if (!etpl || !isEquippableItemType(etpl.type)) continue;
              if (e.templateId === tpl.id && !foundDirect) {
                previewOpts = e.options;
                previewSys = e.sys ?? 0;
                foundDirect = true;
                break;
              }
              if (etpl.type === tpl.type) {
                sameType.push({ level: etpl.level, options: e.options, sys: e.sys ?? 0 });
              }
            }
            if (foundDirect) break;
          }
          if (!foundDirect && tpl.id === 246) {
            previewOpts = [
              { id: 0, param: 40 },
              { id: 1, param: 40 },
            ];
          } else if (!foundDirect && sameType.length > 0) {
            let best = sameType[0];
            let bestDiff = Math.abs(best.level - tpl.level);
            for (const c of sameType) {
              const diff = Math.abs(c.level - tpl.level);
              if (diff < bestDiff) {
                best = c;
                bestDiff = diff;
              }
            }
            previewOpts = best.options;
            previewSys = best.sys;
          }
        }

        const sysLabel = previewSys === 1 ? 'Hệ Hỏa' : previewSys === 2 ? 'Hệ Băng' : previewSys === 3 ? 'Hệ Phong' : '';
        const genderLabel = tpl.gender === 0 ? 'Nữ' : tpl.gender === 1 ? 'Nam' : 'Dùng chung';
        const UPGRADE_OPTS = [0, 4, 8, 12, 15, 16];

        return (
          <div
            className="fixed inset-0 z-40 bg-black/65 flex items-center justify-center p-3"
            onClick={(e) => {
              e.stopPropagation();
              setShopPreview(null);
            }}
          >
            <div
              className="w-full max-w-[420px] rounded-xl p-4 border-2 shadow-2xl space-y-3"
              style={{
                backgroundColor: rMeta ? rMeta.bgHex : '#2a1c13',
                borderColor: rMeta ? rMeta.borderHex : '#8c6239',
                boxShadow: rMeta && rMeta.tier > 0 ? `0 0 28px ${rMeta.glowRgba}` : '0 12px 32px rgba(0,0,0,0.6)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-start gap-3">
                <div
                  className={`w-14 h-14 rounded-lg border flex items-center justify-center shrink-0 ${
                    auraCls ? `nso-aura-frame ${auraCls}` : ''
                  }`}
                  style={{
                    backgroundColor: '#160f0a',
                    borderColor: rMeta ? rMeta.borderHex : '#7c5630',
                  }}
                >
                  <img src={getIconUrl(tpl.iconId)} alt={tpl.name} className="w-10 h-10 pixelated relative z-10" />
                </div>

                <div className="flex-1 min-w-0">
                  <div
                    className="text-sm font-bold leading-snug"
                    style={{ color: rMeta && rMeta.tier > 0 ? rMeta.textHex : '#ffd97d' }}
                  >
                    {tpl.name}
                    {isEquip && shopPreview.upgrade > 0 ? ` +${shopPreview.upgrade}` : ''}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {rMeta && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-bold border"
                        style={{
                          borderColor: rMeta.borderHex,
                          color: rMeta.textHex,
                          backgroundColor: 'rgba(0,0,0,0.4)',
                        }}
                      >
                        {rMeta.label}
                        {rMeta.statMult > 1 ? ` ×${rMeta.statMult.toFixed(2)}` : ''}
                      </span>
                    )}
                    {auraInfo && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-bold border"
                        style={{
                          borderColor: auraInfo.colorHex,
                          color: auraInfo.colorHex,
                          backgroundColor: 'rgba(0,0,0,0.4)',
                        }}
                      >
                        {auraInfo.label}
                      </span>
                    )}
                    <span className="text-[10px] text-[#e6cca5]/90 font-num">ID #{tpl.id}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShopPreview(null)}
                  className="p-1 rounded-md hover:bg-black/30 text-[#f1dec0]"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Meta info */}
              <div className="grid grid-cols-2 gap-1.5 text-[11px] text-[#f5ead6]/90 bg-black/25 rounded-lg p-2.5 border border-white/10">
                <div>
                  Cấp yêu cầu: <span className="font-num font-bold text-[#fde047]">Lv.{tpl.level}</span>
                </div>
                <div>
                  Loại: <span className="font-semibold text-[#ffd97d]">{isEquip ? getEquipSlotLabel(tpl.type) : 'Vật phẩm'}</span>
                </div>
                {isEquip && (
                  <div>
                    Giới tính: <span className="font-semibold">{genderLabel}</span>
                  </div>
                )}
                {isEquip && sysLabel && (
                  <div>
                    Thuộc tính: <span className="font-semibold text-[#7dd3fc]">{sysLabel}</span>
                  </div>
                )}
                {tpl.type === 1 && (() => {
                  const reqCls =
                    tpl.id >= 94 && tpl.id <= 98 ? 1 :
                    tpl.id >= 114 && tpl.id <= 118 ? 2 :
                    tpl.id >= 99 && tpl.id <= 103 ? 3 :
                    tpl.id >= 109 && tpl.id <= 113 ? 4 :
                    tpl.id >= 104 && tpl.id <= 108 ? 5 :
                    tpl.id >= 119 && tpl.id <= 123 ? 6 : 0;
                  if (!reqCls) return null;
                  const ok = player.classId === reqCls;
                  return (
                    <div className="col-span-2">
                      Môn phái:{' '}
                      <span className={`font-bold ${ok ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>
                        {getClassName(reqCls)}{ok ? '' : ' (Bạn chưa theo hệ này)'}
                      </span>
                    </div>
                  );
                })()}
                {shopPreview.mode === 'shop' && (
                  <div className="col-span-2">
                    Giá bán: <span className="font-num font-bold text-[#fde047]">{(shopPreview.price ?? 0).toLocaleString('vi-VN')} Yên</span>
                  </div>
                )}
              </div>

              {/* Description */}
              {tpl.description && (
                <div className="text-[11px] text-[#e6cca5] leading-relaxed italic px-0.5">
                  {tpl.description}
                </div>
              )}

              {/* Live rarity/upgrade switcher inside hidden shop preview */}
              {shopPreview.mode === 'secretshop' && isEquip && (
                <div className="space-y-1.5 bg-black/30 rounded-lg p-2 border border-white/10">
                  <div className="flex flex-wrap gap-1">
                    {RARITY_TABLE.map((meta) => (
                      <button
                        key={meta.tier}
                        type="button"
                        onClick={() => {
                          setSecretRarity(meta.tier);
                          setShopPreview((cur) => (cur ? { ...cur, rarity: meta.tier } : cur));
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border transition ${
                          shopPreview.rarity === meta.tier ? 'ring-1 ring-[#fde047]' : 'opacity-75 hover:opacity-100'
                        }`}
                        style={{
                          backgroundColor: meta.bgHex,
                          borderColor: meta.borderHex,
                          color: meta.textHex,
                        }}
                      >
                        {meta.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {UPGRADE_OPTS.map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => {
                          setSecretUpgrade(lv);
                          setShopPreview((cur) => (cur ? { ...cur, upgrade: lv } : cur));
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border transition ${
                          shopPreview.upgrade === lv
                            ? 'bg-[#3b291c] border-[#fde047] text-[#fde047]'
                            : 'bg-[#1a120c] border-[#5a3f28] text-[#d6ba92]'
                        }`}
                      >
                        +{lv}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Authentic item options */}
              {isEquip && (
                <div className="bg-black/30 rounded-lg p-2.5 border border-white/10 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-[#cbb08c] mb-1">
                    Chỉ số trang bị
                  </div>
                  {previewOpts.length === 0 ? (
                    <div className="text-[11px] text-[#a68c6b]">Không có chỉ số kèm theo.</div>
                  ) : (
                    previewOpts.map((opt, idx) => {
                      const optMeta = catalog.itemOptions[String(opt.id)];
                      const reqUp = getOptUnlock(opt.id);
                      const unlocked = shopPreview.upgrade >= reqUp;
                      const val =
                        reqUp === 0
                          ? Math.round(opt.param * (1 + shopPreview.upgrade * 0.14) * rarityMult)
                          : Math.round(opt.param * rarityMult);
                      const label = optMeta
                        ? optMeta.name.replace('#', String(val))
                        : `Chỉ số #${opt.id}: +${val}`;
                      return (
                        <div
                          key={`${opt.id}_${idx}`}
                          className={`flex items-center justify-between gap-2 text-[11px] font-num ${
                            unlocked
                              ? reqUp > 0
                                ? 'text-[#4ade80]'
                                : 'text-[#f5ead6]'
                              : 'text-[#8c7355]'
                          }`}
                        >
                          <span>{label}</span>
                          {!unlocked && (
                            <span className="text-[9px] px-1 py-0.5 rounded bg-black/40 border border-[#6b5340]/60 shrink-0">
                              Mở +{reqUp}
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* Actions */}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShopPreview(null)}
                  className="nso-btn-secondary px-3 py-1.5 rounded-lg text-xs font-semibold"
                >
                  Đóng
                </button>
                {shopPreview.mode === 'shop' && shopPreview.storeType !== undefined ? (
                  <button
                    type="button"
                    onClick={() => {
                      onBuyItem(shopPreview.storeType!, tpl.id, 1);
                      setShopPreview(null);
                    }}
                    className="nso-btn px-4 py-1.5 rounded-lg text-xs font-bold"
                  >
                    Mua ({(shopPreview.price ?? 0).toLocaleString('vi-VN')} Yên)
                  </button>
                ) : isEquip ? (
                  <button
                    type="button"
                    onClick={() => {
                      onSecretBuy?.(tpl.id, 1, shopPreview.rarity, shopPreview.upgrade);
                      setShopPreview(null);
                    }}
                    className="nso-btn px-4 py-1.5 rounded-lg text-xs font-bold"
                  >
                    Nhận miễn phí
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onSecretBuy?.(tpl.id, 1, 0, 0);
                        setShopPreview(null);
                      }}
                      className="nso-btn-secondary px-3 py-1.5 rounded-lg text-xs font-bold"
                    >
                      Nhận x1
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSecretBuy?.(tpl.id, 10, 0, 0);
                        setShopPreview(null);
                      }}
                      className="nso-btn px-4 py-1.5 rounded-lg text-xs font-bold"
                    >
                      Nhận x10
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
