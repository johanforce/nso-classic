import { TILE_FLAGS, type MapTemplate, type PlayerActionState } from '../../shared/types.ts';

export const GRAVITY = 1080;
export const JUMP_VELOCITY = -435;
export const PLAYER_HALF_W = 10;
export const PLAYER_HEIGHT = 38;

export interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jumpPressed: boolean;
}

export interface LocalPhysicsBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: number;
  onGround: boolean;
  dropThroughUntil: number;
  state: PlayerActionState;
  attackAnimUntil: number;
}

export function tileTypeAtPixel(map: MapTemplate, px: number, py: number): number {
  const tx = Math.floor(px / map.tileSize);
  const ty = Math.floor(py / map.tileSize);
  if (tx < 0 || tx >= map.tmw) return TILE_FLAGS.T_SOLIDGROUND;
  if (ty < 0) return 0;
  if (ty >= map.tmh) return TILE_FLAGS.T_TOP | TILE_FLAGS.T_SOLIDGROUND;
  return map.types[ty * map.tmw + tx] ?? 0;
}

export function hasFlag(map: MapTemplate, px: number, py: number, flag: number): boolean {
  return (tileTypeAtPixel(map, px, py) & flag) === flag;
}

export function stepPlayerPhysics(
  body: LocalPhysicsBody,
  map: MapTemplate,
  input: InputState,
  speed: number,
  dt: number,
  now: number,
): void {
  const safeDt = Math.min(0.05, Math.max(0.001, dt));

  // Horizontal velocity
  let moveDir = 0;
  if (input.left) moveDir -= 1;
  if (input.right) moveDir += 1;

  if (moveDir !== 0) {
    body.vx = moveDir * speed;
    body.dir = moveDir;
  } else {
    body.vx = 0;
  }

  // Drop through one-way T_TOP platforms when holding Down + Jump
  if (input.jumpPressed && input.down && body.onGround) {
    const footL = tileTypeAtPixel(map, body.x - 6, body.y + 4);
    const footR = tileTypeAtPixel(map, body.x + 6, body.y + 4);
    const onSolidFloor =
      ((footL | footR) & TILE_FLAGS.T_SOLIDGROUND) === TILE_FLAGS.T_SOLIDGROUND;
    if (!onSolidFloor) {
      body.dropThroughUntil = now + 260;
      body.y += 4;
      body.vy = 110;
      body.onGround = false;
      input.jumpPressed = false;
    } else {
      input.jumpPressed = false;
    }
  } else if ((input.jumpPressed || input.up) && body.onGround) {
    body.vy = JUMP_VELOCITY;
    body.onGround = false;
    input.jumpPressed = false;
  }

  // Apply X with waist-level solid wall checks (matches classic NSO clearance so low overhangs
  // and side waypoint portal borders never trap or block the player)
  const nextX = body.x + body.vx * safeDt;
  const maxX = map.tmw * map.tileSize - PLAYER_HALF_W - 2;
  const clampedX = Math.max(PLAYER_HALF_W + 2, Math.min(maxX, nextX));
  if (body.vx !== 0) {
    const sideX = body.vx > 0 ? clampedX + PLAYER_HALF_W : clampedX - PLAYER_HALF_W;
    const probeY = body.y - 12;
    const insidePortal = map.waypoints.some(
      (wp) =>
        sideX >= wp.minX - 10 &&
        sideX <= wp.maxX + 10 &&
        body.y >= wp.minY - 26 &&
        body.y <= wp.maxY + 26,
    );
    const wallFlag = body.vx > 0 ? TILE_FLAGS.T_LEFT : TILE_FLAGS.T_RIGHT;
    const hitWall = !insidePortal && (tileTypeAtPixel(map, sideX, probeY) & wallFlag) !== 0;
    if (!hitWall) {
      body.x = clampedX;
    } else {
      body.vx = 0;
    }
  }

  // Gravity & vertical move
  const prevY = body.y;
  body.vy = Math.min(620, body.vy + GRAVITY * safeDt);
  const nextY = body.y + body.vy * safeDt;

  if (body.vy >= 0) {
    // Check landing on T_TOP or T_BRIDGE or T_SOLIDGROUND
    const isDropping = now < body.dropThroughUntil;
    const footLeft = body.x - 7;
    const footRight = body.x + 7;
    const startTile = Math.floor(prevY / map.tileSize);
    const endTile = Math.floor(nextY / map.tileSize);
    let landedY: number | null = null;

    for (let ty = startTile; ty <= endTile; ty++) {
      const py = ty * map.tileSize;
      if (py < prevY - 6) continue;
      const tL = tileTypeAtPixel(map, footLeft, py + 1);
      const tR = tileTypeAtPixel(map, footRight, py + 1);
      const isSolid =
        ((tL | tR) & TILE_FLAGS.T_SOLIDGROUND) === TILE_FLAGS.T_SOLIDGROUND;
      const isTop =
        ((tL | tR) & (TILE_FLAGS.T_TOP | TILE_FLAGS.T_BRIDGE)) !== 0;

      if (isTop && (!isDropping || isSolid)) {
        landedY = py;
        break;
      }
    }

    if (landedY !== null) {
      body.y = landedY;
      body.vy = 0;
      body.onGround = true;
    } else {
      body.y = nextY;
      body.onGround = false;
    }
  } else {
    body.y = Math.max(24, nextY);
    body.onGround = false;
  }

  // Safety floor clamp so players can never fall out of the map
  const maxY = (map.tmh - 1) * map.tileSize;
  if (body.y > maxY) {
    body.y = maxY;
    body.vy = 0;
    body.onGround = true;
  }

  // Animation state
  if (now < body.attackAnimUntil) {
    body.state = 'attack';
  } else if (!body.onGround) {
    body.state = body.vy < 0 ? 'jump' : 'fall';
  } else if (Math.abs(body.vx) > 5) {
    body.state = 'run';
  } else {
    body.state = 'stand';
  }
}

export function checkWaypointHit(map: MapTemplate, x: number, y: number): number | null {
  for (const wp of map.waypoints) {
    const padX = 18;
    const padY = 26;
    if (
      x >= wp.minX - padX &&
      x <= wp.maxX + padX &&
      y >= wp.minY - padY &&
      y <= wp.maxY + padY
    ) {
      return wp.targetMapId;
    }
  }
  return null;
}

export function getNearbyWaypointIds(map: MapTemplate, x: number, y: number, padX = 28, padY = 34): number[] {
  const ids: number[] = [];
  for (const wp of map.waypoints) {
    if (
      x >= wp.minX - padX &&
      x <= wp.maxX + padX &&
      y >= wp.minY - padY &&
      y <= wp.maxY + padY
    ) {
      ids.push(wp.targetMapId);
    }
  }
  return ids;
}

