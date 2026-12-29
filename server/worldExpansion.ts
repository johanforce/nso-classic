import type { MapMobSpawn, MapNpcSpawn, MapTemplate, MobTemplate } from '../shared/types.ts';

interface RawLike {
  maps: Record<string, MapTemplate>;
  mobs: Record<string, MobTemplate>;
}

interface ZoneMobMix {
  templateId: number;
  level: number;
  weight: number;
}

function cloneMapBase(base: MapTemplate): MapTemplate {
  return {
    ...base,
    tiles: [...base.tiles],
    types: [...base.types],
    waypoints: [],
    npcs: [],
    mobs: [],
    isBossArena: false,
    bossTemplateId: undefined,
    bossLevel: undefined,
    bossTier: undefined,
    locked: false,
    requiredQuestId: undefined,
    eventTheme: undefined,
    zoneTheme: undefined,
  };
}

function buildMobSpawnsFromTemplate(
  base: MapTemplate,
  targetCount: number,
  mix: ZoneMobMix[],
): MapMobSpawn[] {
  const anchors = base.mobs.filter((m) => m.templateId !== 0);
  const points = anchors.length > 0 ? anchors : [{ x: base.spawnX + 120, y: base.spawnY }];

  const pool: ZoneMobMix[] = [];
  for (const item of mix) {
    const w = Math.max(1, item.weight);
    for (let i = 0; i < w; i++) pool.push(item);
  }

  const spawns: MapMobSpawn[] = [];
  const total = Math.max(1, targetCount);
  for (let i = 0; i < total; i++) {
    const anchor = points[i % points.length];
    const jitter = i >= points.length ? (((i % 5) - 2) * 26) : 0;
    const minX = 72;
    const maxX = base.tmw * base.tileSize - 72;
    const sx = Math.max(minX, Math.min(maxX, anchor.x + jitter));
    const entry = pool[i % pool.length];
    spawns.push({
      spawnId: i,
      templateId: entry.templateId,
      level: entry.level,
      x: sx,
      y: anchor.y,
      levelBoss: 0,
      refreshTime: 7500 + (i % 4) * 1400,
    });
  }

  return spawns;
}

/**
 * Expands the world eastward from Làng Kojin (10) with:
 * - Maps 31..36 (Lv.25-48): Mid-to-High frontier hunting maps (no bosses inside normal hunting maps)
 * - Maps 37..46 (Lv.48-78): 10 Veteran Cave, Ice Cavern & Snow Mountain maps
 * - Boss Arenas 106 & 107: Dedicated isolated arenas for Boss Quỷ Nhãn Vương & Boss Kiếm Quỷ Băng Giá
 */
export function applyWorldExpansion(raw: RawLike): void {
  const m3 = raw.maps['3'];
  const m4 = raw.maps['4'];
  const m5 = raw.maps['5'];
  const m8 = raw.maps['8'];
  const m9 = raw.maps['9'];
  const m10 = raw.maps['10'];
  const m23 = raw.maps['23'];
  const m25 = raw.maps['25'];
  const m26 = raw.maps['26'];
  const m103 = raw.maps['103'];
  if (!m3 || !m4 || !m5 || !m8 || !m9 || !m10 || !m23 || !m25 || !m26 || !m103) return;

  // Connect Làng Kojin (10) east terrace -> Hang Đá Obake (31)
  if (!m10.waypoints.some((w) => w.targetMapId === 31)) {
    m10.waypoints.push({
      minX: 1776,
      maxX: 1806,
      minY: 192,
      maxY: 216,
      goX: 56,
      goY: 168,
      targetMapId: 31,
    });
  }

  // Map 31: Hang Đá Obake (Lv.25-28, Cave theme)
  if (!raw.maps['31']) {
    const map31 = cloneMapBase(m8);
    map31.id = 31;
    map31.name = 'Hang Đá Obake';
    map31.description = 'Hang động rêu phong phía đông Làng Kojin, nơi Cánh cam, Ốc đá và Quỷ 1 mắt ẩn náu (Lv.25-28).';
    map31.tileID = 1;
    map31.bgID = 6;
    map31.zoneTheme = 'cave';
    map31.spawnX = 96;
    map31.spawnY = 168;
    map31.waypoints = [
      { minX: 0, maxX: 24, minY: 144, maxY: 168, goX: 1720, goY: 216, targetMapId: 10 },
      { minX: 1896, maxX: 1920, minY: 240, maxY: 264, goX: 56, goY: 216, targetMapId: 32 },
    ];
    map31.mobs = buildMobSpawnsFromTemplate(m8, 26, [
      { templateId: 11, level: 25, weight: 3 },
      { templateId: 15, level: 26, weight: 3 },
      { templateId: 7, level: 28, weight: 2 },
    ]);
    raw.maps['31'] = map31;
  }

  // Map 32: Rừng Sương Mù (Lv.30-32)
  if (!raw.maps['32']) {
    const map32 = cloneMapBase(m4);
    map32.id = 32;
    map32.name = 'Rừng Sương Mù';
    map32.description = 'Khu rừng cổ thụ phủ sương quanh năm, thích hợp luyện cấp 30-32 cùng Muỗi rừng, Quỷ 1 chân và Bọ nón cối.';
    map32.tileID = 1;
    map32.bgID = 5;
    map32.spawnX = 96;
    map32.spawnY = 216;
    map32.waypoints = [
      { minX: 0, maxX: 24, minY: 192, maxY: 216, goX: 1860, goY: 264, targetMapId: 31 },
      { minX: 2856, maxX: 2880, minY: 192, maxY: 216, goX: 56, goY: 216, targetMapId: 33 },
    ];
    map32.mobs = buildMobSpawnsFromTemplate(m4, 28, [
      { templateId: 8, level: 30, weight: 3 },
      { templateId: 9, level: 31, weight: 3 },
      { templateId: 18, level: 32, weight: 2 },
    ]);
    raw.maps['32'] = map32;
  }

  // Map 33: Thung Lũng Kuro (Lv.35-37) + Kiriko & Goosho
  if (!raw.maps['33']) {
    const map33 = cloneMapBase(m25);
    map33.id = 33;
    map33.name = 'Thung Lũng Kuro';
    map33.description = 'Hẻm núi hoang vu cấp 35-37 với Kiếm quỷ, Chuồn chuồn và Ốc đá. Có trạm tiếp tế tiền tuyến.';
    map33.tileID = 2;
    map33.bgID = 3;
    map33.spawnX = 96;
    map33.spawnY = 240;
    map33.waypoints = [
      { minX: 0, maxX: 24, minY: 192, maxY: 216, goX: 2816, goY: 216, targetMapId: 32 },
      { minX: 2376, maxX: 2400, minY: 240, maxY: 264, goX: 56, goY: 240, targetMapId: 34 },
    ];
    const npcs33: MapNpcSpawn[] = [
      { id: 3, x: 140, y: 240, type: 1 },
      { id: 26, x: 224, y: 240, type: 1 },
    ];
    map33.npcs = npcs33;
    map33.mobs = buildMobSpawnsFromTemplate(m25, 30, [
      { templateId: 17, level: 35, weight: 3 },
      { templateId: 19, level: 36, weight: 3 },
      { templateId: 15, level: 37, weight: 2 },
    ]);
    raw.maps['33'] = map33;
  }

  // Map 34: Đèo Tuyết Sơn (Lv.40-42, Snow theme)
  if (!raw.maps['34']) {
    const map34 = cloneMapBase(m26);
    map34.id = 34;
    map34.name = 'Đèo Tuyết Sơn';
    map34.description = 'Đèo cao tuyết phủ quanh năm, nơi tụ hội Bướm lửa, Bọ nón cối và Sâu xanh cấp 40-42.';
    map34.tileID = 2;
    map34.bgID = 7;
    map34.zoneTheme = 'snow';
    map34.spawnX = 96;
    map34.spawnY = 240;
    map34.waypoints = [
      { minX: 0, maxX: 24, minY: 216, maxY: 240, goX: 2336, goY: 264, targetMapId: 33 },
      { minX: 3576, maxX: 3600, minY: 216, maxY: 240, goX: 56, goY: 144, targetMapId: 35 },
    ];
    map34.mobs = buildMobSpawnsFromTemplate(m26, 32, [
      { templateId: 14, level: 40, weight: 3 },
      { templateId: 18, level: 41, weight: 3 },
      { templateId: 20, level: 42, weight: 2 },
    ]);
    raw.maps['34'] = map34;
  }

  // Map 35: Đầm Lầy Huyết Ảnh (Lv.43-45, normal hunting only - boss moved to arena 106)
  if (!raw.maps['35']) {
    const map35 = cloneMapBase(m5);
    map35.id = 35;
    map35.name = 'Đầm Lầy Huyết Ảnh';
    map35.description = 'Vùng đầm lầy nguy hiểm bậc 43-45 với Piranha đỏ, Chuột đồng và Quỷ 1 chân.';
    map35.tileID = 1;
    map35.bgID = 1;
    map35.spawnX = 96;
    map35.spawnY = 144;
    map35.waypoints = [
      { minX: 0, maxX: 24, minY: 120, maxY: 144, goX: 3536, goY: 240, targetMapId: 34 },
      { minX: 1680, maxX: 1728, minY: 348, maxY: 360, goX: 56, goY: 288, targetMapId: 36 },
    ];
    map35.mobs = buildMobSpawnsFromTemplate(m5, 29, [
      { templateId: 21, level: 43, weight: 3 },
      { templateId: 22, level: 44, weight: 3 },
      { templateId: 9, level: 45, weight: 2 },
    ]);
    raw.maps['35'] = map35;
  }

  // Map 36: Cổ Mộ Bạch Long (Lv.45-48, Cave theme, boss moved to arena 107) -> connects east to 37
  if (!raw.maps['36']) {
    const map36 = cloneMapBase(m9);
    map36.id = 36;
    map36.name = 'Cổ Mộ Bạch Long';
    map36.description = 'Cửa ngõ khu vực Cựu Binh (Lv.45-48), dẫn sâu vào chuỗi Hang Động Ngầm và Núi Tuyết Viễn Chinh.';
    map36.tileID = 1;
    map36.bgID = 6;
    map36.zoneTheme = 'cave';
    map36.spawnX = 96;
    map36.spawnY = 288;
    map36.waypoints = [
      { minX: 0, maxX: 24, minY: 264, maxY: 288, goX: 1640, goY: 336, targetMapId: 35 },
      { minX: 1896, maxX: 1920, minY: 240, maxY: 264, goX: 56, goY: 288, targetMapId: 37 },
    ];
    const npcs36: MapNpcSpawn[] = [
      { id: 5, x: 112, y: 288, type: 1 },
      { id: 15, x: 192, y: 288, type: 1 },
    ];
    map36.npcs = npcs36;
    map36.mobs = buildMobSpawnsFromTemplate(m9, 29, [
      { templateId: 17, level: 46, weight: 3 },
      { templateId: 13, level: 47, weight: 3 },
      { templateId: 22, level: 48, weight: 2 },
    ]);
    raw.maps['36'] = map36;
  }

  // ==================== 10 VETERAN CAVE & SNOW MAPS (37..46, Lv.48-78) ====================

  // Map 37: Hang Ha Khởi Nguyên (Lv.48-50, Cave)
  if (!raw.maps['37']) {
    const map37 = cloneMapBase(m3);
    map37.id = 37;
    map37.name = 'Hang Ha Khởi Nguyên';
    map37.description = 'Hang động đá ngầm tầng thứ nhất của khu Cựu Binh (Lv.48-50), âm u với Dơi, Nhện đốm và Quỷ 1 mắt.';
    map37.tileID = 2;
    map37.bgID = 6;
    map37.zoneTheme = 'cave';
    map37.spawnX = 96;
    map37.spawnY = 288;
    map37.waypoints = [
      { minX: 0, maxX: 24, minY: 264, maxY: 288, goX: 1852, goY: 264, targetMapId: 36 },
      { minX: 1416, maxX: 1440, minY: 240, maxY: 264, goX: 56, goY: 216, targetMapId: 38 },
    ];
    map37.mobs = buildMobSpawnsFromTemplate(m3, 28, [
      { templateId: 13, level: 48, weight: 3 },
      { templateId: 6, level: 49, weight: 3 },
      { templateId: 7, level: 50, weight: 2 },
    ]);
    raw.maps['37'] = map37;
  }

  // Map 38: Hang Khói Mù (Lv.51-53, Cave)
  if (!raw.maps['38']) {
    const map38 = cloneMapBase(m25);
    map38.id = 38;
    map38.name = 'Hang Khói Mù';
    map38.description = 'Mạch hang động phủ khói lưu huỳnh dành cho Cựu Binh cấp 51-53 luyện công.';
    map38.tileID = 2;
    map38.bgID = 6;
    map38.zoneTheme = 'cave';
    map38.spawnX = 96;
    map38.spawnY = 216;
    map38.waypoints = [
      { minX: 0, maxX: 24, minY: 192, maxY: 216, goX: 1376, goY: 264, targetMapId: 37 },
      { minX: 2376, maxX: 2400, minY: 240, maxY: 264, goX: 56, goY: 288, targetMapId: 39 },
    ];
    map38.mobs = buildMobSpawnsFromTemplate(m25, 30, [
      { templateId: 12, level: 51, weight: 3 },
      { templateId: 8, level: 52, weight: 3 },
      { templateId: 15, level: 53, weight: 2 },
    ]);
    raw.maps['38'] = map38;
  }

  // Map 39: Động Thủy Thạch (Lv.54-56, Cave + Trạm hồi sức Kiriko & Lò rèn Kenshinto)
  if (!raw.maps['39']) {
    const map39 = cloneMapBase(m9);
    map39.id = 39;
    map39.name = 'Động Thủy Thạch';
    map39.description = 'Hang ngầm có dòng suối lạnh và nhũ đá lấp lánh (Lv.54-56), có trạm Dược sư Kiriko & Lò rèn Kenshinto.';
    map39.tileID = 1;
    map39.bgID = 6;
    map39.zoneTheme = 'cave';
    map39.spawnX = 96;
    map39.spawnY = 288;
    map39.waypoints = [
      { minX: 0, maxX: 24, minY: 264, maxY: 288, goX: 2336, goY: 264, targetMapId: 38 },
      { minX: 1896, maxX: 1920, minY: 240, maxY: 264, goX: 56, goY: 168, targetMapId: 40 },
    ];
    map39.npcs = [
      { id: 3, x: 112, y: 288, type: 1 }, // Kiriko
      { id: 6, x: 196, y: 288, type: 1 }, // Kenshinto
    ];
    map39.mobs = buildMobSpawnsFromTemplate(m9, 28, [
      { templateId: 16, level: 54, weight: 3 },
      { templateId: 21, level: 55, weight: 3 },
      { templateId: 9, level: 56, weight: 2 },
    ]);
    raw.maps['39'] = map39;
  }

  // Map 40: Hầm Ngục Tối Cổ (Lv.57-59, Cave)
  if (!raw.maps['40']) {
    const map40 = cloneMapBase(m8);
    map40.id = 40;
    map40.name = 'Hầm Ngục Tối Cổ';
    map40.description = 'Tầng hang sâu nhất thông sang dãy núi tuyết (Lv.57-59), đầy rẫy Kiếm quỷ, Bọ nón cối và Chuột đồng.';
    map40.tileID = 1;
    map40.bgID = 6;
    map40.zoneTheme = 'cave';
    map40.spawnX = 96;
    map40.spawnY = 168;
    map40.waypoints = [
      { minX: 0, maxX: 24, minY: 144, maxY: 168, goX: 1852, goY: 264, targetMapId: 39 },
      { minX: 1896, maxX: 1920, minY: 240, maxY: 264, goX: 660, goY: 1848, targetMapId: 41 },
    ];
    map40.mobs = buildMobSpawnsFromTemplate(m8, 28, [
      { templateId: 17, level: 57, weight: 3 },
      { templateId: 18, level: 58, weight: 3 },
      { templateId: 22, level: 59, weight: 2 },
    ]);
    raw.maps['40'] = map40;
  }

  // Map 41: Vách Băng Đăng Sơn (Lv.60-62, Ice Cave Vertical Climb)
  if (!raw.maps['41']) {
    const map41 = cloneMapBase(m23);
    map41.id = 41;
    map41.name = 'Vách Băng Đăng Sơn';
    map41.description = 'Đường hầm vách đá phủ băng dựng đứng dẫn lên Đỉnh Tuyết Cựu Binh (Lv.60-62).';
    map41.tileID = 2;
    map41.bgID = 6;
    map41.zoneTheme = 'ice_cave';
    map41.spawnX = 648;
    map41.spawnY = 1848;
    map41.waypoints = [
      { minX: 696, maxX: 720, minY: 1824, maxY: 1848, goX: 1852, goY: 264, targetMapId: 40 },
      { minX: 696, maxX: 720, minY: 96, maxY: 120, goX: 56, goY: 216, targetMapId: 42 },
    ];
    map41.mobs = buildMobSpawnsFromTemplate(m23, 26, [
      { templateId: 15, level: 60, weight: 3 },
      { templateId: 13, level: 61, weight: 3 },
      { templateId: 19, level: 62, weight: 2 },
    ]);
    raw.maps['41'] = map41;
  }

  // Map 42: Rừng Bạch Dương Tuyết (Lv.63-65, Snow + Trạm Goosho & Xa phu Umayaki)
  if (!raw.maps['42']) {
    const map42 = cloneMapBase(m4);
    map42.id = 42;
    map42.name = 'Rừng Bạch Dương Tuyết';
    map42.description = 'Khu rừng phủ tuyết trắng xóa dành cho Cựu Binh cấp 63-65, có trạm tiếp tế Goosho & Xa phu Umayaki.';
    map42.tileID = 1;
    map42.bgID = 7;
    map42.zoneTheme = 'snow';
    map42.spawnX = 96;
    map42.spawnY = 216;
    map42.waypoints = [
      { minX: 0, maxX: 24, minY: 192, maxY: 216, goX: 660, goY: 120, targetMapId: 41 },
      { minX: 2856, maxX: 2880, minY: 192, maxY: 216, goX: 56, goY: 144, targetMapId: 43 },
    ];
    map42.npcs = [
      { id: 26, x: 112, y: 216, type: 1 }, // Goosho
      { id: 7, x: 196, y: 216, type: 1 },  // Umayaki
    ];
    map42.mobs = buildMobSpawnsFromTemplate(m4, 30, [
      { templateId: 4, level: 63, weight: 3 },
      { templateId: 3, level: 64, weight: 3 },
      { templateId: 10, level: 65, weight: 2 },
    ]);
    raw.maps['42'] = map42;
  }

  // Map 43: Hang Băng Giá (Lv.66-68, Ice Cave)
  if (!raw.maps['43']) {
    const map43 = cloneMapBase(m5);
    map43.id = 43;
    map43.name = 'Hang Băng Giá';
    map43.description = 'Động băng vĩnh cửu lạnh buốt xương (Lv.66-68), thử thách sức bền của những Ninja dày dạn nhất.';
    map43.tileID = 1;
    map43.bgID = 6;
    map43.zoneTheme = 'ice_cave';
    map43.spawnX = 96;
    map43.spawnY = 144;
    map43.waypoints = [
      { minX: 0, maxX: 24, minY: 120, maxY: 144, goX: 2816, goY: 216, targetMapId: 42 },
      { minX: 1680, maxX: 1728, minY: 348, maxY: 360, goX: 56, goY: 216, targetMapId: 44 },
    ];
    map43.mobs = buildMobSpawnsFromTemplate(m5, 30, [
      { templateId: 14, level: 66, weight: 3 },
      { templateId: 7, level: 67, weight: 3 },
      { templateId: 18, level: 68, weight: 2 },
    ]);
    raw.maps['43'] = map43;
  }

  // Map 44: Đỉnh Tuyết Okama (Lv.69-71, Snow)
  if (!raw.maps['44']) {
    const map44 = cloneMapBase(m25);
    map44.id = 44;
    map44.name = 'Đỉnh Tuyết Okama';
    map44.description = 'Triền núi tuyết mây mù quanh năm (Lv.69-71), nơi Chuồn chuồn băng, Sâu xanh và Kiếm quỷ hoành hành.';
    map44.tileID = 2;
    map44.bgID = 7;
    map44.zoneTheme = 'snow';
    map44.spawnX = 96;
    map44.spawnY = 216;
    map44.waypoints = [
      { minX: 0, maxX: 24, minY: 192, maxY: 216, goX: 1640, goY: 336, targetMapId: 43 },
      { minX: 2376, maxX: 2400, minY: 240, maxY: 264, goX: 56, goY: 288, targetMapId: 45 },
    ];
    map44.mobs = buildMobSpawnsFromTemplate(m25, 32, [
      { templateId: 19, level: 69, weight: 3 },
      { templateId: 20, level: 70, weight: 3 },
      { templateId: 17, level: 71, weight: 2 },
    ]);
    raw.maps['44'] = map44;
  }

  // Map 45: Động Băng Tinh Tuyền (Lv.72-74, Ice Cave)
  if (!raw.maps['45']) {
    const map45 = cloneMapBase(m9);
    map45.id = 45;
    map45.name = 'Động Băng Tinh Tuyền';
    map45.description = 'Hang băng kết tinh thủy tinh xanh thẫm (Lv.72-74), nguồn EXP dồi dào cho Cựu Binh cấp cao.';
    map45.tileID = 1;
    map45.bgID = 6;
    map45.zoneTheme = 'ice_cave';
    map45.spawnX = 96;
    map45.spawnY = 288;
    map45.waypoints = [
      { minX: 0, maxX: 24, minY: 264, maxY: 288, goX: 2336, goY: 264, targetMapId: 44 },
      { minX: 1896, maxX: 1920, minY: 240, maxY: 264, goX: 56, goY: 240, targetMapId: 46 },
    ];
    map45.mobs = buildMobSpawnsFromTemplate(m9, 32, [
      { templateId: 21, level: 72, weight: 3 },
      { templateId: 9, level: 73, weight: 3 },
      { templateId: 22, level: 74, weight: 2 },
    ]);
    raw.maps['45'] = map45;
  }

  // Map 46: Tuyệt Đỉnh Băng Phong (Lv.75-78, Snow + Kamakura & Fujiwara)
  if (!raw.maps['46']) {
    const map46 = cloneMapBase(m26);
    map46.id = 46;
    map46.name = 'Tuyệt Đỉnh Băng Phong';
    map46.description = 'Đỉnh tuyết cao nhất thế giới Ninja (Lv.75-78) với trại tiền đồn Kamakura & Trưởng lão Fujiwara.';
    map46.tileID = 2;
    map46.bgID = 7;
    map46.zoneTheme = 'snow';
    map46.spawnX = 96;
    map46.spawnY = 240;
    map46.waypoints = [
      { minX: 0, maxX: 24, minY: 216, maxY: 240, goX: 1852, goY: 264, targetMapId: 45 },
    ];
    map46.npcs = [
      { id: 5, x: 112, y: 240, type: 1 },  // Kamakura
      { id: 15, x: 196, y: 240, type: 1 }, // Fujiwara
    ];
    map46.mobs = buildMobSpawnsFromTemplate(m26, 34, [
      { templateId: 17, level: 75, weight: 3 },
      { templateId: 20, level: 76, weight: 3 },
      { templateId: 14, level: 78, weight: 2 },
    ]);
    raw.maps['46'] = map46;
  }

  // ==================== BOSS ARENAS DISTRIBUTED LV.45–100 (101..108) ====================

  // Register custom Veteran Snow Boss template 219 (Băng Ma Quỷ Vương) using verified /assets/mobs/9/ sprites
  if (!raw.mobs['219']) {
    const baseMob9 = raw.mobs['9'];
    raw.mobs['219'] = {
      id: 219,
      name: 'Băng Ma Quỷ Vương',
      type: baseMob9?.type ?? 2,
      hp: 3200000,
      speed: 5,
      rangeMove: 70,
      flying: false,
      isBoss: true,
      isAttack: true,
      frames: baseMob9?.frames ?? [
        '/assets/mobs/9/m1800.png',
        '/assets/mobs/9/m1801.png',
        '/assets/mobs/9/m1802.png',
        '/assets/mobs/9/m1803.png',
      ],
    };
  }

  // Rebalance core Boss Arenas across Lv.50 -> Lv.100 for dungeon & progression pacing:
  // 106 (45) -> 103 (50) -> 104 (55) -> 107 (65) -> 101 (75) -> 102 (85) -> 108 (92) -> 105 (100)
  const rebalanceArena = (
    mapId: number,
    bossLevel: number,
    bossTier: 1 | 2,
    levelBoss: 1 | 2,
    description: string,
  ) => {
    const arena = raw.maps[String(mapId)];
    if (!arena) return;
    arena.bossLevel = bossLevel;
    arena.bossTier = bossTier;
    arena.description = description;
    if (arena.mobs[0]) {
      arena.mobs[0].level = bossLevel;
      arena.mobs[0].levelBoss = levelBoss;
    }
  };

  rebalanceArena(
    103,
    50,
    1,
    1,
    'Khu boss Sơn Tinh (Lv.50) — rơi Đá cấp 5-8, Bảo hiểm sơ cấp & trang bị Lv.45-50 (mở Kim Quang Tóc Vàng).',
  );
  rebalanceArena(
    104,
    55,
    1,
    1,
    'Khu boss Thủy Tinh (Lv.55) — rơi Đá cấp 5-8, Nấm linh chi & trang bị Lv.45-50 (mở Kim Quang Tóc Vàng).',
  );
  rebalanceArena(
    101,
    75,
    2,
    2,
    'Khu Đại Boss Tử Lôi Diệu Thiên Long (Lv.75) — rơi Đá cấp 7-10, Bảo hiểm & trang bị hiếm Hệ Lôi/Phong.',
  );
  rebalanceArena(
    102,
    85,
    2,
    2,
    'Khu Đại Boss Hỏa Kỳ Lân (Lv.85) — rơi Đá cấp 8-10, Sách kỹ năng & trang bị hiếm Hệ Hỏa.',
  );
  rebalanceArena(
    105,
    100,
    2,
    2,
    'Khu Đại Boss Tướng Giặc (Lv.100) — Boss tối thượng rơi Đá cấp 9-12 & mở khóa Huyết Quang Tóc Đỏ!',
  );

  // Boss Arena 106: Điện Quỷ Nhãn Vương (Boss Quỷ 1 mắt Lv.45, Cave theme)
  if (!raw.maps['106']) {
    const boss106 = cloneMapBase(m103);
    boss106.id = 106;
    boss106.name = 'Điện Quỷ Nhãn Vương';
    boss106.description = 'Khu boss hang động riêng của Quỷ Nhãn Vương (Lv.45) — rơi Đá cấp 5-7, Bảo hiểm sơ cấp & trang bị Lv.40-45.';
    boss106.tileID = 2;
    boss106.bgID = 6;
    boss106.zoneTheme = 'cave';
    boss106.isBossArena = true;
    boss106.bossTemplateId = 7;
    boss106.bossLevel = 45;
    boss106.bossTier = 1;
    boss106.locked = false;
    boss106.eventTheme = 'mountain';
    boss106.spawnX = 140;
    boss106.spawnY = 240;
    boss106.waypoints = [
      { minX: 0, maxX: 24, minY: 192, maxY: 240, goX: 96, goY: 288, targetMapId: 36 },
    ];
    boss106.mobs = [
      {
        spawnId: 1,
        templateId: 7,
        level: 45,
        x: 672,
        y: 240,
        levelBoss: 1,
        refreshTime: 25000,
      },
    ];
    raw.maps['106'] = boss106;
  }

  // Boss Arena 107: Hang Băng Tuyết Quỷ Kiếm (Đại Boss Kiếm quỷ Lv.65, Ice Cave theme)
  if (!raw.maps['107']) {
    const boss107 = cloneMapBase(m103);
    boss107.id = 107;
    boss107.name = 'Hang Băng Tuyết Quỷ Kiếm';
    boss107.description = 'Khu Đại Boss hang băng riêng của Kiếm Quỷ Băng Giá (Lv.65) — rơi Đá cấp 7-9, Nấm linh chi & trang bị Lv.50.';
    boss107.tileID = 2;
    boss107.bgID = 6;
    boss107.zoneTheme = 'ice_cave';
    boss107.isBossArena = true;
    boss107.bossTemplateId = 17;
    boss107.bossLevel = 65;
    boss107.bossTier = 2;
    boss107.locked = false;
    boss107.eventTheme = 'water';
    boss107.spawnX = 140;
    boss107.spawnY = 240;
    boss107.waypoints = [
      { minX: 0, maxX: 24, minY: 192, maxY: 240, goX: 96, goY: 216, targetMapId: 42 },
    ];
    boss107.mobs = [
      {
        spawnId: 1,
        templateId: 17,
        level: 65,
        x: 672,
        y: 240,
        levelBoss: 2,
        refreshTime: 30000,
      },
    ];
    raw.maps['107'] = boss107;
  }

  // Boss Arena 108: Đỉnh Tuyết Băng Ma Vương (Đại Boss Băng Ma Quỷ Vương Lv.92, Snow Peak theme)
  if (!raw.maps['108']) {
    const boss108 = cloneMapBase(m103);
    boss108.id = 108;
    boss108.name = 'Đỉnh Tuyết Băng Ma Vương';
    boss108.description = 'Khu Đại Boss đỉnh tuyết riêng của Băng Ma Quỷ Vương (Lv.92) — rơi Đá cấp 8-11, Thỏi bạc & trang bị cực phẩm.';
    boss108.tileID = 2;
    boss108.bgID = 7;
    boss108.zoneTheme = 'snow';
    boss108.isBossArena = true;
    boss108.bossTemplateId = 219;
    boss108.bossLevel = 92;
    boss108.bossTier = 2;
    boss108.locked = false;
    boss108.eventTheme = 'water';
    boss108.spawnX = 140;
    boss108.spawnY = 240;
    boss108.waypoints = [
      { minX: 0, maxX: 24, minY: 192, maxY: 240, goX: 96, goY: 216, targetMapId: 46 },
    ];
    boss108.mobs = [
      {
        spawnId: 1,
        templateId: 219,
        level: 92,
        x: 672,
        y: 240,
        levelBoss: 2,
        refreshTime: 30000,
      },
    ];
    raw.maps['108'] = boss108;
  }
}
