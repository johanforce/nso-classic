import { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Smartphone } from 'lucide-react';
import type {
  ChatMessage,
  GameCatalog,
  ItemDropState,
  LeaderboardEntry,
  MapTemplate,
  MobRuntimeState,
  NpcDialogPayload,
  PrivatePlayerData,
  PublicPlayerState,
  ServerWsMessage,
} from '../shared/types.ts';
import AdminDashboard from './components/AdminDashboard.tsx';
import AuthScreen from './components/AuthScreen.tsx';
import GameModal from './components/GameModal.tsx';
import Hud, { type ActivePanel } from './components/Hud.tsx';
import { useMobileGameMode } from './hooks/useMobileGameMode.ts';
import { preloadCoreAssets, preloadSkillAssets } from './game/assets.ts';
import {
  checkWaypointHit,
  getNearbyWaypointIds,
  stepPlayerPhysics,
  type InputState,
  type LocalPhysicsBody,
} from './game/physics.ts';
import {
  renderGameWorld,
  type ActiveFx,
  type CollectingDropFx,
  type DropSpawnAnim,
  type MobDeathAnim,
  type SpeechBubble,
} from './game/renderer.ts';

interface ToastItem {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warn' | 'error';
}

export default function App() {
  const [catalog, setCatalog] = useState<GameCatalog | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [player, setPlayer] = useState<PrivatePlayerData | null>(null);
  const [map, setMap] = useState<MapTemplate | null>(null);
  const [zoneId, setZoneId] = useState(0);
  const [zoneCounts, setZoneCounts] = useState<number[]>([0, 0, 0, 0, 0]);
  const [players, setPlayers] = useState<PublicPlayerState[]>([]);
  const [mobs, setMobs] = useState<MobRuntimeState[]>([]);
  const [drops, setDrops] = useState<ItemDropState[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [selectedMobId, setSelectedMobId] = useState<string | null>(null);
  const [selectedNpcId, setSelectedNpcId] = useState<number | null>(null);
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  const [npcDialog, setNpcDialog] = useState<NpcDialogPayload | null>(null);
  const [activeStoreType, setActiveStoreType] = useState<number | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [showAdmin, setShowAdmin] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [cooldowns, setCooldowns] = useState<Record<number, number>>({});
  const [dismissedPortraitPrompt, setDismissedPortraitPrompt] = useState(false);
  const [fps, setFps] = useState(60);
  const [pingMs, setPingMs] = useState<number | null>(null);

  const { isMobile, isPortrait, isFullscreen, requestLandscapeFullscreen } = useMobileGameMode();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const cooldownRef = useRef<Record<number, number>>({});

  // High-frequency refs for 60fps loop without triggering React re-renders per frame
  const mapRef = useRef<MapTemplate | null>(null);
  const catalogRef = useRef<GameCatalog | null>(null);
  const selfRef = useRef<PrivatePlayerData | null>(null);
  const playersRef = useRef<Map<string, PublicPlayerState>>(new Map());
  const mobsRef = useRef<Map<string, MobRuntimeState>>(new Map());
  const dropsRef = useRef<Map<string, ItemDropState>>(new Map());
  const dropAnimsRef = useRef<Map<string, DropSpawnAnim>>(new Map());
  const autoPickupSentRef = useRef<Map<string, number>>(new Map());
  const collectingDropsRef = useRef<CollectingDropFx[]>([]);
  const mobDeathAnimsRef = useRef<MobDeathAnim[]>([]);
  const fxRef = useRef<ActiveFx[]>([]);
  const bubblesRef = useRef<Map<string, SpeechBubble>>(new Map());
  const selectedMobRef = useRef<string | null>(null);
  const selectedNpcRef = useRef<number | null>(null);
  const camRef = useRef({ x: 0, y: 0 });
  const inputRef = useRef<InputState>({ left: false, right: false, up: false, down: false, jumpPressed: false });
  const physicsRef = useRef<LocalPhysicsBody>({
    x: 1700,
    y: 220,
    vx: 0,
    vy: 0,
    dir: 1,
    onGround: false,
    dropThroughUntil: 0,
    state: 'stand',
    attackAnimUntil: 0,
  });
  const lastMoveSendRef = useRef(0);
  const lastWaypointRef = useRef(0);
  const spawnBlockedWaypointsRef = useRef<Set<number>>(new Set());
  const lastMobUiSyncRef = useRef(0);
  const fpsCounterRef = useRef({ frames: 0, lastAt: 0 });

  const pushToast = useCallback((text: string, tone: ToastItem['tone'] = 'info') => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const resetClientSession = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      try {
        ws.close(1000, 'Logout');
      } catch {
        // ignore close error
      }
    }
    playersRef.current.clear();
    mobsRef.current.clear();
    dropsRef.current.clear();
    dropAnimsRef.current.clear();
    collectingDropsRef.current = [];
    mobDeathAnimsRef.current = [];
    fxRef.current = [];
    bubblesRef.current.clear();
    mapRef.current = null;
    selfRef.current = null;
    selectedMobRef.current = null;
    selectedNpcRef.current = null;
    setToken(null);
    setPlayer(null);
    setMap(null);
    setPlayers([]);
    setMobs([]);
    setDrops([]);
    setChatMessages([]);
    setSelectedMobId(null);
    setSelectedNpcId(null);
    setActivePanel(null);
    setNpcDialog(null);
    setActiveStoreType(null);
  }, []);

  const handleLogout = useCallback(async () => {
    const curToken = token;
    resetClientSession();
    if (curToken) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${curToken}` },
      }).catch(() => {});
    }
    pushToast('Đã đăng xuất.', 'info');
  }, [pushToast, resetClientSession, token]);

  // Load game catalog once at startup
  useEffect(() => {
    preloadCoreAssets();
    fetch('/api/game/catalog')
      .then((r) => r.json())
      .then((data: GameCatalog) => {
        catalogRef.current = data;
        setCatalog(data);
      })
      .catch(() => {
        pushToast('Không thể tải dữ liệu game.', 'error');
      });
  }, [pushToast]);

  // Keep refs synced with state
  useEffect(() => {
    selectedMobRef.current = selectedMobId;
  }, [selectedMobId]);
  useEffect(() => {
    selectedNpcRef.current = selectedNpcId;
  }, [selectedNpcId]);

  // Preload all skill effect & projectile sprites for learned skills + hotbar so first cast renders smoothly
  useEffect(() => {
    if (!player) return;
    const ids = new Set<number>([0]);
    for (const sk of player.skills) ids.add(sk.templateId);
    for (const h of player.hotbar) {
      if (h !== null) ids.add(h);
    }
    preloadSkillAssets(Array.from(ids));
  }, [player?.skills, player?.hotbar, player?.classId]);

  // Connect WebSocket once authenticated
  useEffect(() => {
    if (!token) return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    const sendPing = () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping', ts: Math.round(performance.now()) }));
      }
    };

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token }));
      sendPing();
    };

    const pingIntervalId = window.setInterval(sendPing, 2000);

    ws.onmessage = (event) => {
      let msg: ServerWsMessage;
      try {
        msg = JSON.parse(event.data as string) as ServerWsMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'auth:ok':
          selfRef.current = msg.player;
          setPlayer(msg.player);
          break;

        case 'auth:error':
          pushToast(msg.message, 'error');
          resetClientSession();
          break;

        case 'map:init': {
          mapRef.current = msg.map;
          setMap(msg.map);
          setZoneId(msg.zoneId);
          setZoneCounts(msg.zoneCounts);
          selfRef.current = msg.self;
          setPlayer(msg.self);

          // Sync physics body to server spawn
          physicsRef.current = {
            x: msg.self.x,
            y: msg.self.y,
            vx: 0,
            vy: 0,
            dir: msg.self.dir,
            onGround: true,
            dropThroughUntil: 0,
            state: 'stand',
            attackAnimUntil: 0,
          };

          playersRef.current = new Map(msg.players.map((p) => [p.id, p]));
          setPlayers(msg.players);

          mobsRef.current = new Map(msg.mobs.map((m) => [m.id, m]));
          setMobs(msg.mobs);

          dropsRef.current = new Map(msg.drops.map((d) => [d.id, d]));
          dropAnimsRef.current.clear();
          autoPickupSentRef.current.clear();
          collectingDropsRef.current = [];
          mobDeathAnimsRef.current = [];
          setDrops(msg.drops);

          fxRef.current = [];
          setSelectedMobId(null);
          setSelectedNpcId(null);
          lastWaypointRef.current = performance.now() + 900;
          // Lock any waypoint near the spawn point until the player physically walks out of it
          spawnBlockedWaypointsRef.current = new Set(getNearbyWaypointIds(msg.map, msg.self.x, msg.self.y, 26, 32));
          break;
        }

        case 'player:join':
          if (!playersRef.current.has(msg.player.id)) {
            playersRef.current.set(msg.player.id, msg.player);
            setPlayers(Array.from(playersRef.current.values()));
          }
          break;

        case 'player:leave':
          if (playersRef.current.delete(msg.playerId)) {
            setPlayers(Array.from(playersRef.current.values()));
          }
          break;

        case 'player:moved': {
          const existing = playersRef.current.get(msg.playerId);
          if (existing) {
            existing.x = msg.x;
            existing.y = msg.y;
            existing.vx = msg.vx;
            existing.vy = msg.vy;
            existing.dir = msg.dir;
            existing.state = msg.state;
          }
          break;
        }

        case 'player:publicUpdate': {
          playersRef.current.set(msg.player.id, msg.player);
          setPlayers(Array.from(playersRef.current.values()));
          break;
        }

        case 'player:self': {
          selfRef.current = msg.player;
          setPlayer(msg.player);
          const selfPub = playersRef.current.get(msg.player.id);
          if (selfPub) {
            Object.assign(selfPub, msg.player);
          }
          break;
        }

        case 'mobs:sync': {
          const nowSync = performance.now();
          for (const m of msg.mobs) {
            const prev = mobsRef.current.get(m.id);
            if (prev && prev.alive && !m.alive) {
              const selfX = selfRef.current ? physicsRef.current.x : m.x;
              mobDeathAnimsRef.current.push({
                id: m.id,
                templateId: m.templateId,
                levelBoss: m.levelBoss,
                dir: prev.dir,
                knockDir: m.x >= selfX ? 1 : -1,
                startX: prev.x,
                startY: prev.y,
                startAt: nowSync,
              });
            }
            mobsRef.current.set(m.id, m);
          }
          if (nowSync - lastMobUiSyncRef.current > 250) {
            lastMobUiSyncRef.current = nowSync;
            setMobs(Array.from(mobsRef.current.values()));
          }
          break;
        }

        case 'mob:update': {
          const prevMob = mobsRef.current.get(msg.mob.id);
          const nowMob = performance.now();
          const aliveChanged = Boolean(prevMob && prevMob.alive !== msg.mob.alive);
          if (prevMob && prevMob.alive && !msg.mob.alive) {
            const selfX = selfRef.current ? physicsRef.current.x : msg.mob.x;
            mobDeathAnimsRef.current.push({
              id: msg.mob.id,
              templateId: msg.mob.templateId,
              levelBoss: msg.mob.levelBoss,
              dir: prevMob.dir,
              knockDir: msg.mob.x >= selfX ? 1 : -1,
              startX: prevMob.x,
              startY: prevMob.y,
              startAt: nowMob,
            });
            if (mobDeathAnimsRef.current.length > 24) {
              mobDeathAnimsRef.current.splice(0, mobDeathAnimsRef.current.length - 24);
            }
          }
          mobsRef.current.set(msg.mob.id, msg.mob);
          // Only push React state immediately for the selected target or death/respawn;
          // throttle background mob updates to prevent full-tree re-render lag spikes.
          if (
            aliveChanged ||
            msg.mob.id === selectedMobRef.current ||
            nowMob - lastMobUiSyncRef.current > 250
          ) {
            lastMobUiSyncRef.current = nowMob;
            setMobs(Array.from(mobsRef.current.values()));
          }
          break;
        }

        case 'drop:add':
          dropsRef.current.set(msg.drop.id, msg.drop);
          dropAnimsRef.current.set(msg.drop.id, {
            startX: msg.drop.x,
            startY: msg.drop.y - 26,
            bornAt: performance.now(),
          });
          setDrops(Array.from(dropsRef.current.values()));
          break;

        case 'drop:remove': {
          const removed = dropsRef.current.get(msg.dropId);
          if (removed) {
            collectingDropsRef.current.push({
              id: removed.id,
              templateId: removed.templateId,
              quantity: removed.quantity,
              fromX: removed.x,
              fromY: removed.y,
              startAt: performance.now(),
            });
            if (collectingDropsRef.current.length > 24) {
              collectingDropsRef.current.splice(0, collectingDropsRef.current.length - 24);
            }
          }
          dropAnimsRef.current.delete(msg.dropId);
          autoPickupSentRef.current.delete(msg.dropId);
          dropsRef.current.delete(msg.dropId);
          setDrops(Array.from(dropsRef.current.values()));
          break;
        }

        case 'fx':
          if (msg.fx.kind === 'skill' && msg.fx.skillId !== undefined) {
            preloadSkillAssets([msg.fx.skillId]);
          }
          fxRef.current.push({
            ...msg.fx,
            startX: msg.fx.x,
            startY: msg.fx.y,
            timestamp: performance.now(),
          });
          if (fxRef.current.length > 60) {
            fxRef.current.splice(0, fxRef.current.length - 60);
          }
          break;

        case 'chat':
          setChatMessages((prev) => [...prev.slice(-40), msg.msg]);
          if (msg.msg.channel !== 'system') {
            bubblesRef.current.set(msg.msg.senderId, {
              text: msg.msg.text,
              until: performance.now() + 4200,
            });
          }
          break;

        case 'npc:dialog':
          setNpcDialog(msg.dialog);
          setActivePanel('npc');
          break;

        case 'toast':
          pushToast(msg.text, msg.tone ?? 'info');
          break;

        case 'upgrade:result':
          selfRef.current = msg.player;
          setPlayer(msg.player);
          pushToast(msg.message, msg.success ? 'success' : 'warn');
          break;

        case 'leaderboard':
          setLeaderboard(msg.entries);
          break;

        case 'pong': {
          const rtt = Math.max(0, Math.round(performance.now() - msg.ts));
          if (rtt < 15000) {
            setPingMs(rtt);
          }
          break;
        }
      }
    };

    ws.onclose = () => {
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
      setPingMs(null);
    };

    return () => {
      window.clearInterval(pingIntervalId);
      ws.close();
      wsRef.current = null;
    };
  }, [token, pushToast]);

  // Helper actions
  const triggerAttack = useCallback(
    (skillTemplateId?: number) => {
      const p = selfRef.current;
      const cat = catalogRef.current;
      if (!p || p.hp <= 0) return;

      if (!p.equipment?.['1']) {
        const nowWarn = Date.now();
        if (nowWarn - (cooldownRef.current[-99] ?? 0) > 1200) {
          cooldownRef.current = { ...cooldownRef.current, [-99]: nowWarn };
          pushToast('Bạn chưa trang bị vũ khí! Hãy mở Hành trang để mang vũ khí vào.', 'warn');
        }
        return;
      }

      const requestedId = skillTemplateId ?? p.hotbar[0] ?? 0;
      const learned = p.skills.find((s) => s.templateId === requestedId && s.point > 0);
      const skillId = learned ? requestedId : 0;
      const skillTpl = cat?.skills[String(skillId)];
      const lvlIdx = Math.max(0, Math.min(((learned?.point ?? 1) - 1), (skillTpl?.levels.length ?? 1) - 1));
      const lvlData = skillTpl?.levels[lvlIdx];
      const cdMs = Math.max(320, lvlData?.coolDown ?? 450);
      const manaCost = skillId === 0 ? 0 : Math.max(4, lvlData?.manaUse ?? 10);

      const nowMs = Date.now();
      if (nowMs < (cooldownRef.current[skillId] ?? 0)) {
        return;
      }
      if (p.mp < manaCost) {
        pushToast('Không đủ MP!', 'warn');
        return;
      }

      cooldownRef.current = { ...cooldownRef.current, [skillId]: nowMs + cdMs };
      setCooldowns(cooldownRef.current);

      physicsRef.current.attackAnimUntil = performance.now() + 240;
      const selfPub = playersRef.current.get(p.id);
      if (selfPub) {
        selfPub.lastAttackAt = performance.now();
        selfPub.lastSkillId = skillId;
        selfPub.state = 'attack';
      }

      // Auto-select nearest alive mob if none selected or out of range
      let targetId = selectedMobRef.current;
      const sel = targetId ? mobsRef.current.get(targetId) : undefined;
      if (!sel || !sel.alive || Math.hypot(sel.x - physicsRef.current.x, sel.y - physicsRef.current.y) > 320) {
        let bestDist = 300;
        let bestId: string | null = null;
        for (const m of mobsRef.current.values()) {
          if (!m.alive) continue;
          const d = Math.hypot(m.x - physicsRef.current.x, m.y - physicsRef.current.y);
          if (d < bestDist) {
            bestDist = d;
            bestId = m.id;
          }
        }
        targetId = bestId;
        setSelectedMobId(bestId);
      }

      sendWs({ type: 'attack', skillTemplateId: skillId, targetMobId: targetId });
    },
    [pushToast, sendWs],
  );

  const pickupNearestDrop = useCallback(() => {
    const body = physicsRef.current;
    let bestId: string | null = null;
    let bestDist = 155;
    for (const d of dropsRef.current.values()) {
      const dist = Math.hypot(d.x - body.x, d.y - body.y);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = d.id;
      }
    }
    if (bestId) {
      // Flush latest position so server distance check matches local position
      sendWs({
        type: 'move',
        x: Math.round(body.x),
        y: Math.round(body.y),
        vx: Math.round(body.vx),
        vy: Math.round(body.vy),
        dir: body.dir,
        state: body.state,
      });
      sendWs({ type: 'pickup', dropId: bestId });
    }
  }, [sendWs]);

  const interactNearestNpc = useCallback(() => {
    const mp = mapRef.current;
    if (!mp) return;
    let bestId: number | null = null;
    let bestDist = 115;
    for (const npc of mp.npcs) {
      const dist = Math.hypot(npc.x - physicsRef.current.x, npc.y - physicsRef.current.y);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = npc.id;
      }
    }
    if (bestId !== null) {
      setSelectedNpcId(bestId);
      sendWs({ type: 'npc:interact', npcId: bestId });
    }
  }, [sendWs]);

  // Keyboard bindings
  useEffect(() => {
    if (!player) return;

    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const k = e.key.toLowerCase();

      if (k === 'escape') {
        setActivePanel(null);
        return;
      }
      if (k === 'a' || e.key === 'ArrowLeft') inputRef.current.left = true;
      if (k === 'd' || e.key === 'ArrowRight') inputRef.current.right = true;
      if (k === 's' || e.key === 'ArrowDown') inputRef.current.down = true;
      if (k === 'w' || e.key === 'ArrowUp' || k === ' ') {
        e.preventDefault();
        inputRef.current.jumpPressed = true;
      }
      if (k === 'j' || e.key === 'Enter' || k === 'k') {
        e.preventDefault();
        triggerAttack();
      }
      if (['1', '2', '3', '4', '5'].includes(k)) {
        const idx = Number(k) - 1;
        const stid = selfRef.current?.hotbar[idx];
        if (stid !== null && stid !== undefined) triggerAttack(stid);
      }
      if (k === 'q') {
        sendWs({ type: 'potion:quick', kind: 'hp' });
      }
      if (k === 'r') {
        sendWs({ type: 'potion:quick', kind: 'mp' });
      }
      if (k === 'f') pickupNearestDrop();
      if (k === 'e') interactNearestNpc();
      if (k === 'i') setActivePanel((p) => (p === 'inventory' ? null : 'inventory'));
      if (k === 'c') setActivePanel((p) => (p === 'stats' ? null : 'stats'));
      if (k === 'l') setActivePanel((p) => (p === 'skills' ? null : 'skills'));
      if (k === 'm') setActivePanel((p) => (p === 'worldmap' ? null : 'worldmap'));
      if (k === 'n') setActivePanel((p) => (p === 'npcguide' ? null : 'npcguide'));
    }

    function onKeyUp(e: KeyboardEvent) {
      const k = e.key.toLowerCase();
      if (k === 'a' || e.key === 'ArrowLeft') inputRef.current.left = false;
      if (k === 'd' || e.key === 'ArrowRight') inputRef.current.right = false;
      if (k === 's' || e.key === 'ArrowDown') inputRef.current.down = false;
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [player, triggerAttack, pickupNearestDrop, interactNearestNpc, sendWs]);

  // 60fps Game Loop (physics + camera + rendering)
  useEffect(() => {
    if (!token) return;
    let rafId = 0;
    let prevTime = performance.now();

    function frame(now: number) {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;

      const canvas = canvasRef.current;
      const mp = mapRef.current;
      const cat = catalogRef.current;
      const me = selfRef.current;

      if (canvas && mp && cat && me) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const viewW = window.innerWidth;
        const viewH = window.innerHeight;
        const targetW = Math.round(viewW * dpr);
        const targetH = Math.round(viewH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
          canvas.style.width = `${viewW}px`;
          canvas.style.height = `${viewH}px`;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          // Step local physics prediction
          const body = physicsRef.current;
          if (me.hp > 0) {
            stepPlayerPhysics(body, mp, inputRef.current, me.speed, dt, now);

            // Auto-update local player public copy
            const selfPub = playersRef.current.get(me.id);
            if (selfPub) {
              selfPub.x = body.x;
              selfPub.y = body.y;
              selfPub.vx = body.vx;
              selfPub.vy = body.vy;
              selfPub.dir = body.dir;
              selfPub.state = body.state;
            }

            // Send throttled movement to server
            if (now - lastMoveSendRef.current >= 55) {
              lastMoveSendRef.current = now;
              sendWs({
                type: 'move',
                x: Math.round(body.x),
                y: Math.round(body.y),
                vx: Math.round(body.vx),
                vy: Math.round(body.vy),
                dir: body.dir,
                state: body.state,
              });
            }

            // Check waypoint portal transition (unlock spawn-adjacent portals only after walking away)
            if (spawnBlockedWaypointsRef.current.size > 0) {
              const stillNear = new Set(getNearbyWaypointIds(mp, body.x, body.y, 24, 30));
              for (const blockedId of Array.from(spawnBlockedWaypointsRef.current)) {
                if (!stillNear.has(blockedId)) {
                  spawnBlockedWaypointsRef.current.delete(blockedId);
                }
              }
            }
            if (now > lastWaypointRef.current) {
              const targetMapId = checkWaypointHit(mp, body.x, body.y);
              if (targetMapId !== null && !spawnBlockedWaypointsRef.current.has(targetMapId)) {
                lastWaypointRef.current = now + 1500;
                sendWs({ type: 'waypoint', targetMapId });
              }
            }

            // Walk-over auto-pickup: touching a settled drop automatically collects it and syncs position
            if (dropsRef.current.size > 0) {
              let sentMoveForPickup = false;
              for (const d of dropsRef.current.values()) {
                const anim = dropAnimsRef.current.get(d.id);
                if (anim && now - anim.bornAt < 420) continue;
                const lastTry = autoPickupSentRef.current.get(d.id) ?? 0;
                if (now - lastTry < 1100) continue;
                if (Math.abs(d.x - body.x) <= 34 && Math.abs(d.y - body.y) <= 46) {
                  autoPickupSentRef.current.set(d.id, now);
                  if (!sentMoveForPickup) {
                    sentMoveForPickup = true;
                    lastMoveSendRef.current = now;
                    sendWs({
                      type: 'move',
                      x: Math.round(body.x),
                      y: Math.round(body.y),
                      vx: Math.round(body.vx),
                      vy: Math.round(body.vy),
                      dir: body.dir,
                      state: body.state,
                    });
                  }
                  sendWs({ type: 'pickup', dropId: d.id });
                }
              }
            }
          }

          // Compute crisp zoom level based on viewport height so classic NSO maps fill the screen generously
          const zoom = Math.max(1.25, Math.min(2.2, viewH / 340));
          const visW = viewW / zoom;
          const visH = viewH / zoom;
          const worldW = mp.tmw * mp.tileSize;
          const worldH = mp.tmh * mp.tileSize;

          const targetCamX = Math.max(0, Math.min(Math.max(0, worldW - visW), body.x - visW / 2));
          const targetCamY = Math.max(0, Math.min(Math.max(0, worldH - visH), body.y - visH * 0.62));
          camRef.current.x += (targetCamX - camRef.current.x) * Math.min(1, dt * 8);
          camRef.current.y += (targetCamY - camRef.current.y) * Math.min(1, dt * 8);

          // Prune expired FX & drop collect animations (skill animations can run up to ~1.5s, boss_defeat ~2.4s)
          fxRef.current = fxRef.current.filter((fx) =>
            now - fx.timestamp < (fx.kind === 'boss_defeat' ? 2400 : fx.kind === 'levelup' || fx.kind === 'skill' ? 1500 : 950),
          );
          collectingDropsRef.current = collectingDropsRef.current.filter((c) => now - c.startAt < 260);
          mobDeathAnimsRef.current = mobDeathAnimsRef.current.filter(
            (d) => now - d.startAt < (d.levelBoss > 0 ? 1400 : 520),
          );
          for (const [id, anim] of dropAnimsRef.current.entries()) {
            if (now - anim.bornAt > 560) {
              dropAnimsRef.current.delete(id);
            }
          }

          renderGameWorld(ctx, viewW, viewH, {
            map: mp,
            catalog: cat,
            players: Array.from(playersRef.current.values()),
            selfId: me.id,
            mobs: Array.from(mobsRef.current.values()),
            mobDeathAnims: mobDeathAnimsRef.current,
            drops: Array.from(dropsRef.current.values()),
            dropAnims: dropAnimsRef.current,
            collectingDrops: collectingDropsRef.current,
            selectedMobId: selectedMobRef.current,
            selectedNpcId: selectedNpcRef.current,
            fxList: fxRef.current,
            bubbles: bubblesRef.current,
            camX: camRef.current.x,
            camY: camRef.current.y,
            time: now,
            zoom,
          });
        }
      }

      // Update smoothed FPS readout roughly twice per second (avoids extra React renders)
      const fpsTrack = fpsCounterRef.current;
      if (fpsTrack.lastAt === 0) {
        fpsTrack.lastAt = now;
        fpsTrack.frames = 0;
      }
      fpsTrack.frames += 1;
      const elapsedFps = now - fpsTrack.lastAt;
      if (elapsedFps >= 500) {
        const nextFps = Math.max(1, Math.round((fpsTrack.frames * 1000) / elapsedFps));
        setFps(nextFps);
        fpsTrack.frames = 0;
        fpsTrack.lastAt = now;
      }

      rafId = requestAnimationFrame(frame);
    }

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [token, sendWs]);

  // Canvas click targeting (Mob / NPC / Drop)
  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const mp = mapRef.current;
      const me = selfRef.current;
      if (!mp || !me) return;

      const viewH = window.innerHeight;
      const zoom = Math.max(1.25, Math.min(2.2, viewH / 340));
      const worldX = e.clientX / zoom + camRef.current.x;
      const worldY = e.clientY / zoom + camRef.current.y;

      // 1. Check drop click
      for (const drop of dropsRef.current.values()) {
        if (Math.hypot(drop.x - worldX, drop.y - 10 - worldY) < 28) {
          const body = physicsRef.current;
          sendWs({
            type: 'move',
            x: Math.round(body.x),
            y: Math.round(body.y),
            vx: Math.round(body.vx),
            vy: Math.round(body.vy),
            dir: body.dir,
            state: body.state,
          });
          sendWs({ type: 'pickup', dropId: drop.id });
          return;
        }
      }

      // 2. Check NPC click
      for (const npc of mp.npcs) {
        if (Math.hypot(npc.x - worldX, npc.y - 24 - worldY) < 34) {
          setSelectedNpcId(npc.id);
          sendWs({ type: 'npc:interact', npcId: npc.id });
          return;
        }
      }

      // 3. Check Mob click (select & attack!)
      for (const m of mobsRef.current.values()) {
        if (!m.alive) continue;
        if (Math.hypot(m.x - worldX, m.y - 22 - worldY) < 36) {
          setSelectedMobId(m.id);
          selectedMobRef.current = m.id;
          triggerAttack();
          return;
        }
      }
    },
    [sendWs, triggerAttack],
  );

  const handleTouchVector = useCallback((dir: { left: boolean; right: boolean; down: boolean; up: boolean }) => {
    inputRef.current.left = dir.left;
    inputRef.current.right = dir.right;
    inputRef.current.down = dir.down;
    inputRef.current.up = dir.up;
  }, []);

  const handleTouchMove = useCallback((dir: 'left' | 'right' | 'down' | 'jump', pressed: boolean) => {
    if (dir === 'left') inputRef.current.left = pressed;
    else if (dir === 'right') inputRef.current.right = pressed;
    else if (dir === 'down') inputRef.current.down = pressed;
    else if (dir === 'jump' && pressed) inputRef.current.jumpPressed = true;
  }, []);

  // Proximity UI hints
  const hasNearbyNpc = Boolean(
    map?.npcs.some((n) => Math.hypot(n.x - (player?.x ?? 0), n.y - (player?.y ?? 0)) < 95) ||
      map?.npcs.some((n) => Math.hypot(n.x - physicsRef.current.x, n.y - physicsRef.current.y) < 95),
  );
  const hasNearbyDrop = drops.some(
    (d) => Math.hypot(d.x - physicsRef.current.x, d.y - physicsRef.current.y) < 155,
  );
  const selectedMob = selectedMobId ? mobs.find((m) => m.id === selectedMobId) ?? null : null;

  if (!token || !player || !map || !catalog) {
    return (
      <div className="relative w-full h-full">
        <AuthScreen
          onAuthenticated={(tok, pl) => {
            setToken(tok);
            setPlayer(pl);
            selfRef.current = pl;
          }}
          onOpenAdmin={() => setShowAdmin(true)}
        />
        {showAdmin && (
          <AdminDashboard
            catalog={catalog}
            adminToken={adminToken}
            onAdminTokenChange={setAdminToken}
            onClose={() => setShowAdmin(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#18120e]">
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        className={`block w-full h-full cursor-crosshair pixelated ${isMobile ? 'touch-none' : ''}`}
      />

      {/* Toast stack */}
      <div className="pointer-events-none fixed top-14 sm:top-20 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-1.5">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold shadow-lg border ${
              t.tone === 'success'
                ? 'bg-[#14532d]/92 border-[#4ade80] text-[#dcfce7]'
                : t.tone === 'error'
                  ? 'bg-[#7f1d1d]/92 border-[#f87171] text-[#fee2e2]'
                  : t.tone === 'warn'
                    ? 'bg-[#78350f]/92 border-[#fbbf24] text-[#fef3c7]'
                    : 'bg-[#2a1c13]/92 border-[#f4c87a] text-[#fff6e5]'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>

      {/* Mobile Portrait Orientation Prompt (Xoay ngang màn hình để chơi) */}
      {isMobile && isPortrait && !dismissedPortraitPrompt && (
        <div className="fixed inset-0 z-50 bg-[#120b07]/92 flex items-center justify-center p-5">
          <div className="nso-panel rounded-2xl p-6 max-w-[340px] w-full text-center space-y-4">
            <div className="mx-auto w-16 h-16 rounded-2xl nso-slot flex items-center justify-center">
              <Smartphone className="w-8 h-8 text-[#ffd97d] animate-rotate-phone" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold text-[#ffd97d]">
                Xoay ngang màn hình để chơi
              </h2>
              <p className="text-xs text-[#e5cfa8] leading-relaxed">
                Giao diện Mobile tối ưu cho màn hình ngang với cần điều khiển MOBA và vòng tròn kỹ năng rảnh tay.
              </p>
            </div>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={async () => {
                  await requestLandscapeFullscreen();
                }}
                className="w-full min-h-[44px] nso-btn rounded-xl text-sm font-bold flex items-center justify-center gap-2"
              >
                <Maximize2 className="w-4 h-4" />
                Xoay ngang & Toàn màn hình
              </button>
              <button
                type="button"
                onClick={() => setDismissedPortraitPrompt(true)}
                className="w-full min-h-[40px] nso-btn-secondary rounded-xl text-xs font-semibold text-[#cbb08c]"
              >
                Tiếp tục chơi dọc tạm thời
              </button>
            </div>
          </div>
        </div>
      )}

      <Hud
        player={player}
        map={map}
        catalog={catalog}
        zoneId={zoneId}
        zoneCounts={zoneCounts}
        players={players}
        mobs={mobs}
        selectedMob={selectedMob}
        chatMessages={chatMessages}
        onOpenPanel={(panel) => {
          if (panel === 'leaderboard') {
            sendWs({ type: 'leaderboard:get' });
          }
          setActivePanel((cur) => (cur === panel ? null : panel));
        }}
        onOpenAdmin={() => {
          setShowAdmin(true);
        }}
        onLogout={handleLogout}
        onSwitchZone={(z) => sendWs({ type: 'zone:switch', zoneId: z })}
        onAttack={triggerAttack}
        onQuickPotion={(kind) => {
          sendWs({ type: 'potion:quick', kind });
        }}
        onSendChat={(text, channel) => {
          if (text.trim().toLowerCase() === 'shopan') {
            setActivePanel('secretshop');
            return;
          }
          sendWs({ type: 'chat', text, channel });
        }}
        onRespawn={() => sendWs({ type: 'respawn' })}
        onTouchMove={handleTouchMove}
        onTouchVector={handleTouchVector}
        onPickupNearest={pickupNearestDrop}
        onInteractNearestNpc={interactNearestNpc}
        hasNearbyNpc={hasNearbyNpc}
        hasNearbyDrop={hasNearbyDrop}
        isMobile={isMobile}
        isFullscreen={isFullscreen}
        cooldowns={cooldowns}
        fps={fps}
        pingMs={pingMs}
        onRequestLandscape={() => {
          void requestLandscapeFullscreen();
        }}
      />

      <GameModal
        panel={activePanel}
        player={player}
        catalog={catalog}
        npcDialog={npcDialog}
        activeStoreType={activeStoreType}
        leaderboard={leaderboard}
        onClose={() => setActivePanel(null)}
        onUseItem={(uid) => {
          sendWs({ type: 'item:use', uid });
        }}
        onUnequip={(slot) => {
          sendWs({ type: 'item:unequip', slot });
        }}
        onSellItem={(uid) => {
          sendWs({ type: 'item:sell', uid });
        }}
        onDropItem={(uid) => {
          sendWs({ type: 'item:drop', uid });
        }}
        onAddStat={(stat, amount) => {
          sendWs({ type: 'stat:add', stat, amount });
        }}
        onAddSkillPoint={(skillTemplateId) => {
          sendWs({ type: 'skill:addPoint', skillTemplateId });
        }}
        onBindHotbar={(slot, skillTemplateId) => {
          sendWs({ type: 'hotbar:set', slot, skillTemplateId });
        }}
        onNpcOption={(opt) => {
          if (opt.action === 'close') {
            setActivePanel(null);
          } else if (opt.action === 'shop' && opt.storeType !== undefined) {
            setActiveStoreType(opt.storeType);
            setActivePanel('shop');
          } else if (opt.action === 'upgrade') {
            setActivePanel('upgrade');
          } else if (opt.action === 'enroll' && opt.classId !== undefined) {
            sendWs({ type: 'class:enroll', classId: opt.classId });
            setActivePanel(null);
          } else if (opt.action === 'travel' && opt.mapId !== undefined) {
            sendWs({ type: 'travel', mapId: opt.mapId });
            setActivePanel(null);
          } else if (opt.action === 'heal' || opt.action === 'save' || opt.action === 'quest_complete') {
            sendWs({ type: 'npc:action', action: opt.action });
            setActivePanel(null);
          } else if (opt.action === 'leaderboard') {
            sendWs({ type: 'leaderboard:get' });
            setActivePanel('leaderboard');
          }
        }}
        onBuyItem={(storeType, templateId, qty) => {
          sendWs({ type: 'shop:buy', storeType, templateId, quantity: qty });
        }}
        onSecretBuy={(templateId, qty, rarity, upgrade) => {
          sendWs({ type: 'secretshop:buy', templateId, quantity: qty, rarity, upgrade });
        }}
        onUpgrade={(equipUid, stoneUid, useInsurance) => {
          sendWs({ type: 'upgrade', equipUid, stoneUid, useInsurance });
        }}
        onTravel={(mapId) => {
          sendWs({ type: 'travel', mapId });
        }}
      />

      {showAdmin && (
        <AdminDashboard
          catalog={catalog}
          adminToken={adminToken}
          onAdminTokenChange={setAdminToken}
          onClose={() => setShowAdmin(false)}
        />
      )}
    </div>
  );
}
