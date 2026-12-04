/* ════════════════════════════════════════════════════════════════
   chess/config.js — constants and the board↔world mapping
   ════════════════════════════════════════════════════════════════
   Everything a person would tweak to restyle the board lives here:
   colours, animation speed, and the team materials. No logic.
   ════════════════════════════════════════════════════════════════ */

export const CONFIG = {
  boardSize: 8,
  squareSize: 1,
  // Mid-tone squares on purpose: white pieces need squares darker than
  // themselves and black pieces need squares lighter than themselves, on
  // BOTH colours. A near-black board made black pieces vanish.
  lightSquareColor: 0xb9a074,
  darkSquareColor: 0x5c4b72,
  playerAccent: 0xc9a84c,   // gold — the player's medallion studs
  shadowAccent: 0x6b5b95,   // muted violet — the Shadow side's studs
  moveDurationMs: 380,
  moveLift: 0.45,
  skinTriangleBudget: 250000, // all 3D figures on the board together; beyond this, extra ones keep their medallion
  stressShadowStatues: false, // set by ?stress=shadow: statues on the Shadow's side too, to measure performance
  skins3d: true,              // false = always use the plain pieces + portrait medallions
  // Pacing of the computer's moves (ms) — a beat of "thinking" so its reply
  // doesn't snap back instantly, and slower in the intro so it's watchable.
  aiMoveDelayMs: 350,
  demoMoveDelayMs: 500,
  demoRestartDelayMs: 2500,   // pause before the intro starts a fresh demo game
  demoMaxPlies: 110,          // restart a demo that wanders on (no repetition detection yet)
};

export const N = CONFIG.boardSize;
export const S = CONFIG.squareSize;
export const OFFSET = (N * S) / 2 - S / 2;

// Piece materials per team. These are materials (colour + sheen), not flat
// colours, so they read as ivory and polished obsidian rather than paint.
export const TEAM_STYLES = {
  ivory:    { body: 0xe9e1cd, roughness: 0.42, metalness: 0.10, trim: 0xc9a84c },
  obsidian: { body: 0x17141f, roughness: 0.32, metalness: 0.45, trim: 0x8b7cf6 },
};

// Who wears what. A team-colour picker only needs to change these two
// entries (the object is intentionally mutable).
export const SIDE_STYLE = { player: 'ivory', opponent: 'obsidian' };

// Character figures WITHOUT their own colours are drawn as statues in the team's colour.
// Ivory is exactly the plain pieces' colour. Obsidian is lifted a little from their near-black so a
// detailed figure still shows its form.
//
// envMapIntensity is how strongly the figure reflects the built-in "room". Keep it LOW: the plain
// pieces get no reflection, the board's lights are soft and the scene has no tone mapping, so a strong
// reflection simply clips to flat white (it did at 0.9 — see the first statue screenshots).
// To tune on a real device without redeploying, open chess.html?statueEnv=0.1 (try 0 to 0.4), and/or
// chess.html?statueBright=0.9 (a brightness multiplier; below 1 is darker). Combine: ?statueEnv=0&statueBright=0.92
// The ivory statue takes the plain ivory pieces' own colour, roughness and metalness, so the two can never drift apart
// (an earlier hand-typed copy had slightly different roughness and metalness, and looked a touch too light).
export const STATUE_STYLES = {
  ivory:    { color: TEAM_STYLES.ivory.body, roughness: TEAM_STYLES.ivory.roughness, metalness: TEAM_STYLES.ivory.metalness, envMapIntensity: 0.05 },
  obsidian: { color: 0x2a2838, roughness: 0.30, metalness: 0.25, envMapIntensity: 0.70 },
};

/* COORDINATES: the engine's row 0 is the player's back rank and row 7 is
   the Shadow's. Row 0 is placed NEAREST the camera (+z) so you always play
   from your own end of the board, a-file on your left, like a real board. */
export function squareToWorld(row, col){
  return { x: col * S - OFFSET, z: OFFSET - row * S };
}
