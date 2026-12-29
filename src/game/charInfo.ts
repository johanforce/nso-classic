// Exact official CharInfo[30][4][3] animation frame table extracted verbatim
// from Phong940253/ninja-school-unity-decompile/Char.cs
// Slot 0 = HEAD, Slot 1 = LEG, Slot 2 = BODY, Slot 3 = HAIR/CLOAK
// Each entry = [partFrameIndex, dx, dy]

export const CHAR_INFO: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> = [
  // 0: Stand idle 1
  [[0, -10, 32], [1, -7, 7], [1, -11, 15], [1, -9, 45]],
  // 1: Stand idle 2 (breathe)
  [[0, -10, 33], [1, -7, 7], [1, -11, 16], [1, -9, 46]],
  // 2..6: Run cycle (5 frames)
  [[1, -10, 33], [2, -10, 11], [2, -9, 16], [1, -12, 49]],
  [[1, -10, 32], [3, -11, 9], [3, -11, 16], [1, -13, 47]],
  [[1, -10, 34], [4, -9, 9], [4, -8, 16], [1, -12, 47]],
  [[1, -10, 34], [5, -11, 11], [5, -10, 17], [1, -13, 49]],
  [[1, -10, 33], [6, -9, 9], [6, -8, 16], [1, -12, 47]],
  // 7: Jump
  [[0, -9, 36], [7, -5, 15], [7, -10, 21], [1, -8, 49]],
  // 8..11: Flip / somersault
  [[4, -13, 26], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
  [[5, -13, 25], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
  [[6, -12, 26], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
  [[7, -13, 25], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
  // 12: Fall
  [[0, -9, 35], [8, -4, 13], [8, -14, 27], [1, -9, 49]],
  // 13..20: Ground attack frames
  [[0, -9, 31], [9, -11, 8], [10, -10, 17], [0, 0, 0]],
  [[2, -7, 33], [9, -11, 8], [11, -8, 15], [0, 0, 0]],
  [[2, -8, 32], [9, -11, 8], [12, -8, 14], [0, 0, 0]],
  [[2, -7, 32], [9, -11, 8], [13, -12, 15], [0, 0, 0]],
  [[0, -11, 31], [9, -11, 8], [14, -15, 18], [0, 0, 0]],
  [[2, -9, 32], [9, -11, 8], [15, -13, 19], [0, 0, 0]],
  [[2, -9, 31], [9, -11, 8], [16, -7, 22], [0, 0, 0]],
  [[2, -9, 32], [9, -11, 8], [17, -11, 18], [0, 0, 0]],
  // 21: Sit / injured
  [[3, -12, 34], [8, -4, 13], [8, -15, 25], [1, -10, 46]],
  // 22..29: Air attack frames
  [[0, -9, 32], [8, -4, 9], [10, -10, 18], [0, 0, 0]],
  [[2, -7, 34], [8, -4, 9], [11, -8, 16], [0, 0, 0]],
  [[2, -8, 33], [8, -4, 9], [12, -8, 15], [0, 0, 0]],
  [[2, -7, 33], [8, -4, 9], [13, -12, 16], [0, 0, 0]],
  [[0, -11, 32], [7, -5, 9], [14, -15, 19], [0, 0, 0]],
  [[2, -9, 33], [7, -5, 9], [15, -13, 20], [0, 0, 0]],
  [[2, -9, 32], [7, -5, 9], [16, -7, 23], [0, 0, 0]],
  [[2, -9, 33], [7, -5, 9], [17, -11, 19], [0, 0, 0]],
];

// Official starter part IDs from unity/CreateCharScr.cs
export const DEFAULT_LEG_PART: Record<number, number> = {
  0: 9, // Nữ
  1: 0, // Nam
};

export const DEFAULT_BODY_PART: Record<number, number> = {
  0: 10, // Nữ
  1: 1,  // Nam
};

export const DEFAULT_HAIR_PARTS: Record<number, readonly number[]> = {
  0: [11, 26, 27, 28], // Nữ
  1: [2, 23, 24, 25],  // Nam
};

// Official portrait head icon IDs (pi[0].id for each starter hair)
export const HAIR_PORTRAIT_IDS: Record<number, readonly number[]> = {
  0: [146, 435, 438, 441], // Nữ
  1: [32, 426, 429, 432],  // Nam
};

export function selectCharFrame(
  state: 'stand' | 'run' | 'jump' | 'fall' | 'attack' | 'dead',
  timeMs: number,
  lastAttackAt: number,
  phaseSeed = 0,
): number {
  const t = timeMs + phaseSeed * 137;
  const atkAge = timeMs - lastAttackAt;
  if (state === 'attack' || (atkAge >= 0 && atkAge < 280)) {
    const step = Math.min(4, Math.floor(Math.max(0, atkAge) / 56));
    // Alternate between ground slash combo frames 13..17
    return 13 + step;
  }
  if (state === 'dead') return 21;
  if (state === 'jump') return 7;
  if (state === 'fall') return 12;
  if (state === 'run') {
    // Authentic 5-frame run cycle (cf = 2, 3, 4, 5, 6)
    return 2 + (Math.floor(t / 78) % 5);
  }
  // Idle breathing (cf = 0, 1)
  return Math.floor(t / 480) % 2;
}
