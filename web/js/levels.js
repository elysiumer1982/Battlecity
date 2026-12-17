// Tile legend: . empty  B brick  S steel  W water  T bush  I ice  E eagle (base)
export const TILE = 16;
export const GRID = 13; // columns
export const ROWS = 17; // 13 + 4 extra rows above the base
export const EAGLE = { row: 16, col: 6 };
export const PLAYER_SPAWN = { row: 16, col: 9 };
// Co-op partner starts on the other side of the eagle.
export const ALLY_SPAWN = { row: 16, col: 3 };
export const ENEMY_SPAWNS = [
  { row: 0, col: 0 },
  { row: 0, col: 6 },
  { row: 0, col: 12 },
];
// Brick tiles around the eagle; the shovel power-up turns these into steel for a while.
export const BASE_RING = [[15, 4], [15, 5], [15, 6], [15, 7], [15, 8], [16, 4], [16, 5], [16, 7], [16, 8]];

export const LEVELS = [
  [
    ".............",
    ".BB.BB.BB.BB.",
    ".............",
    ".B.B.B.B.B.B.",
    ".............",
    ".BB.BB.BB.BB.",
    ".BB.BB.BB.BB.",
    ".............",
    "BB.BB.BB.BB.B",
    "BB.BB.BB.BB.B",
    ".............",
    ".TTT.....TTT.",
    ".TTT.WWW.TTT.",
    ".............",
    "..B.B...B.B..",
    "....BBBBB....",
    "....BBEBB....",
  ],
  [
    ".............",
    "..S.......S..",
    ".............",
    ".TT.BB.BB.TT.",
    "..S.B...B.S..",
    "S..BB.B.BB..S",
    "....TT.TT....",
    ".BB.WWW.WWW.B",
    ".BB.WWW.WWW.B",
    ".............",
    "..IIIII.IIIII",
    "SSS.BBB.BBB.S",
    ".TT.BBB.BBB.T",
    "B.B.S.....S.B",
    ".B.B.B.BBB.B.",
    "....BBBBB....",
    "....BBEBB....",
  ],
  [
    ".............",
    "..SS.....SS..",
    ".............",
    ".B.BBB.BBB.B.",
    "..SS.B.B.SS..",
    "...BBB.BBB...",
    ".B.BWB.BWB.B.",
    "SS.B.W.W.B.SS",
    "..TTT...TTT..",
    ".B.TTT.TTT.B.",
    "IIIIIIIIIIIII",
    ".B.B.B.B.B.B.",
    "SSS.BBB.BBB.S",
    "....WWW.WWW..",
    ".B.B.S.S.B.B.",
    "....BBBBB....",
    "....BBEBB....",
  ],
];

// Returns a mutable grid of chars and throws a readable error for malformed levels.
export function parseLevel(rows, index = 0) {
  const label = `level ${index + 1}`;
  if (rows.length !== ROWS) throw new Error(`${label}: expected ${ROWS} rows, got ${rows.length}`);
  rows.forEach((row, r) => {
    if (row.length !== GRID) throw new Error(`${label}: row ${r} has length ${row.length}, expected ${GRID}`);
  });
  const grid = rows.map((row) => row.split(""));
  const check = (p, what) => {
    if (grid[p.row][p.col] !== ".") throw new Error(`${label}: ${what} tile must be empty`);
  };
  ENEMY_SPAWNS.forEach((p) => check(p, "enemy spawn"));
  check(PLAYER_SPAWN, "player spawn");
  check(ALLY_SPAWN, "co-op spawn");
  if (grid[EAGLE.row][EAGLE.col] !== "E") throw new Error(`${label}: eagle missing`);
  return grid;
}
