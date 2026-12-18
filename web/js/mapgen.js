// Survival map validation and an offline procedural fallback. The same rules are enforced
// by the PHP API/LLM validator (api/src/Maps.php) and by scripts/check-levels.mjs.
import { GRID, ROWS, ENEMY_SPAWNS, PLAYER_SPAWN, ALLY_SPAWN } from "./levels.js?v=0.16.0";

export const BASE_ROW_15 = "....BBBBB....";
export const BASE_ROW_16 = "....BBEBB....";
const ALLOWED = new Set(".BSWTIE".split(""));
// Water counts as passable for reachability because the Frost bonus turns it into ice.
const HARD = new Set(["S", "E"]);

export const MAP_THEMES = [
  "river crossing with narrow bridges",
  "steel bunkers and fortified corridors",
  "open arena with scattered islands",
  "frozen lake with slippery diagonals",
  "forest trails and hidden ambush pockets",
  "brick labyrinth with several loops",
  "crossroads with four open lanes",
  "broken ruins with asymmetric chambers",
  "canal grid with steel crossings",
  "maze of short brick walls and clear avenues",
];

function flood(rows, startRow, startCol, blocked) {
  const seen = new Set([startRow * GRID + startCol]);
  const stack = [[startRow, startCol]];
  while (stack.length) {
    const [r, c] = stack.pop();
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nc < 0 || nr >= ROWS || nc >= GRID) continue;
      const idx = nr * GRID + nc;
      if (seen.has(idx)) continue;
      if (blocked.has(rows[nr][nc])) continue;
      seen.add(idx);
      stack.push([nr, nc]);
    }
  }
  return seen.size;
}

export function validateSurvivalRows(input) {
  const errors = [];
  if (!Array.isArray(input) || input.length !== ROWS) {
    return { valid: false, errors: [`map must have ${ROWS} rows`], stats: {} };
  }
  const rows = input.map((r) => (typeof r === "string" ? r : ""));
  rows.forEach((row, r) => {
    if (row.length !== GRID) errors.push(`row ${r} must be 13 characters`);
    for (const ch of row) if (!ALLOWED.has(ch)) errors.push(`row ${r} has invalid tile '${ch}'`);
  });
  if (errors.length) return { valid: false, errors: errors.slice(0, 10), stats: {} };
  if (rows[ROWS - 2] !== BASE_ROW_15) errors.push(`row ${ROWS - 2} must be ` + BASE_ROW_15);
  if (rows[ROWS - 1] !== BASE_ROW_16) errors.push(`row ${ROWS - 1} must be ` + BASE_ROW_16);
  const stats = { bricks: 0, steel: 0, water: 0, ice: 0, bush: 0, empty: 0 };
  let eagles = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < GRID; c++) {
      const ch = rows[r][c];
      if (ch === "B") stats.bricks++;
      else if (ch === "S") stats.steel++;
      else if (ch === "W") stats.water++;
      else if (ch === "I") stats.ice++;
      else if (ch === "T") stats.bush++;
      else if (ch === ".") stats.empty++;
      else if (ch === "E") {
        eagles++;
        if (r !== ROWS - 1 || c !== 6) errors.push(`eagle may only be at row ${ROWS - 1} col 6`);
      }
    }
  }
  if (eagles !== 1) errors.push("exactly one eagle is required");
  for (const s of [...ENEMY_SPAWNS, PLAYER_SPAWN, ALLY_SPAWN]) {
    if (rows[s.row][s.col] !== ".") errors.push(`spawn ${s.row},${s.col} must be '.'`);
  }
  if (stats.bricks < 18 || stats.bricks > 62) errors.push(`bricks count ${stats.bricks} outside 18-62`);
  if (stats.steel < 2 || stats.steel > 16) errors.push(`steel count ${stats.steel} outside 2-16`);
  if (stats.water > 10) errors.push(`water count ${stats.water} outside 0-10`);
  if (stats.ice > 14) errors.push(`ice count ${stats.ice} outside 0-14`);
  if (stats.bush > 14) errors.push(`bush count ${stats.bush} outside 0-14`);

  let nonHard = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < GRID; c++) if (!HARD.has(rows[r][c])) nonHard++;
  for (const s of [...ENEMY_SPAWNS, PLAYER_SPAWN]) {
    if (HARD.has(rows[s.row][s.col])) continue;
    const reached = flood(rows, s.row, s.col, HARD);
    if (reached !== nonHard) errors.push(`from spawn ${s.row},${s.col} ${reached}/${nonHard} tiles reachable`);
  }
  const openBlocked = new Set(["B", "S", "E"]); // W passable (Frost turns water to ice)
  for (const s of [...ENEMY_SPAWNS, PLAYER_SPAWN, ALLY_SPAWN]) {
    if (rows[s.row][s.col] !== ".") continue;
    const open = flood(rows, s.row, s.col, openBlocked);
    if (open < 20) errors.push(`spawn ${s.row},${s.col} has only ${open} open tiles (needs 20)`);
  }
  return { valid: errors.length === 0, errors, stats };
}

// Offline fallback: random map that always passes validateSurvivalRows. Normally the server
// generates survival maps with GLM; this keeps Survival playable without a network connection.
export function generateFallbackMap(rng = Math.random, theme = null) {
  const chosen = theme || MAP_THEMES[Math.floor(rng() * MAP_THEMES.length)];
  const t = chosen.toLowerCase();
  const weights = { B: 26, S: 4, W: 2, I: 0, T: 2 };
  if (/(ice|frozen|snow)/.test(t)) { weights.I = 9; weights.B = 20; weights.W = 1; }
  else if (/(water|river|canal|lake)/.test(t)) { weights.W = 7; weights.I = 1; weights.B = 20; }
  else if (/(steel|fort|bunker)/.test(t)) { weights.S = 9; weights.B = 22; }
  else if (/(forest|bush|jungle)/.test(t)) { weights.T = 9; weights.I = 1; weights.B = 20; }
  else if (/(brick|labyrinth|maze|ruin)/.test(t)) { weights.B = 35; weights.S = 3; }

  const protectedCells = new Set();
  const freeRowLimit = ROWS - 2;
  for (const s of ENEMY_SPAWNS) {
    protectedCells.add(s.row * GRID + s.col);
    for (const [dr, dc] of [[0, 1], [0, -1], [1, 0]]) {
      const nr = s.row + dr, nc = s.col + dc;
      if (nr >= 0 && nr < freeRowLimit && nc >= 0 && nc < GRID) protectedCells.add(nr * GRID + nc);
    }
  }
  for (const [r, c] of [[ROWS - 2, 3], [ROWS - 2, 9], [ROWS - 1, 3], [ROWS - 1, 9]]) protectedCells.add(r * GRID + c);

  for (let attempt = 0; attempt < 300; attempt++) {
    const grid = Array.from({ length: ROWS }, () => Array(GRID).fill("."));
    grid[ROWS - 2] = BASE_ROW_15.split("");
    grid[ROWS - 1] = BASE_ROW_16.split("");
    const scale = 0.8 + rng() * 0.4;
    const targets = {
      B: Math.max(18, Math.min(58, Math.round((28 + rng() * 22) * (weights.B / 26)))),
      S: Math.max(2, Math.min(14, Math.round(weights.S * (0.5 + rng() * 0.9) * scale))),
      W: Math.max(0, Math.min(10, Math.round(weights.W * rng() * 1.2))),
      I: Math.max(0, Math.min(14, Math.round(weights.I * (0.5 + rng() * 0.9)))),
      T: Math.max(0, Math.min(14, Math.round(weights.T * rng() * 1.3))),
    };
    const free = [];
    for (let r = 0; r < freeRowLimit; r++) for (let c = 0; c < GRID; c++) if (!protectedCells.has(r * GRID + c)) free.push([r, c]);
    for (let i = free.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [free[i], free[j]] = [free[j], free[i]];
    }
    let cursor = 0;
    let placedB = 0;
    for (const kind of ["S", "W", "I", "T", "B"]) {
      let placed = 0;
      const need = targets[kind];
      const limit = cursor + free.length;
      while (placed < need && cursor < limit) {
        const [r, c] = free[cursor++ % free.length];
        if (grid[r][c] !== ".") continue;
        if (kind === "B") {
          if (rng() < 0.55) {
            grid[r][c] = "B"; placed++; placedB++;
            for (const [dr, dc] of [[0, 1], [1, 0]]) {
              const nr = r + dr, nc = c + dc;
              if (nr < freeRowLimit && nc < GRID && grid[nr][nc] === "." && !protectedCells.has(nr * GRID + nc) && placed < need && placedB < targets.B && rng() < 0.45) {
                grid[nr][nc] = "B"; placed++; placedB++;
              }
            }
          }
        } else {
          grid[r][c] = kind; placed++;
        }
      }
    }
    const rows = grid.map((r) => r.join(""));
    if (validateSurvivalRows(rows).valid) return rows;
  }
  return [
    ".............",
    "..BBB...BBB..",
    ".............",
    "..S.......S..",
    ".............",
    "...T.....T...",
    "..BB.....BB..",
    ".............",
    "..S.......S..",
    ".............",
    "....B...B....",
    ".............",
    "..T.......T..",
    ".............",
    "...S.....S...",
    BASE_ROW_15,
    BASE_ROW_16,
  ];
}
