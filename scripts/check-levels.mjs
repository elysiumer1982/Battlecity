// Validates the level layouts shipped in web/js/levels.js.
// Fails if an enemy spawn is walled off (unreachable) or boxed in by bricks,
// which strands enemies and can make a stage impossible to clear.
//
// Run: node scripts/check-levels.mjs
import { LEVELS, GRID, ROWS, ENEMY_SPAWNS, parseLevel } from "../web/js/levels.js";

// Steel and the eagle block permanently; water counts as passable because Frost turns it into ice.
const HARD = new Set(["S", "E"]);
// Bricks can be shot open; water is passable via Frost -> ice. Only bricks/steel/eagle block open area.
const OPEN_BLOCKED = new Set(["B", "S", "E"]);
// A spawn must open onto at least this many free tiles without shooting bricks.
const MIN_OPEN_AREA = 30;

const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function flood(grid, start, solid) {
  const seen = new Set([start.row + "," + start.col]);
  const queue = [[start.row, start.col]];
  while (queue.length) {
    const [r, c] = queue.shift();
    for (const [dr, dc] of DIRECTIONS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nc < 0 || nr >= ROWS || nc >= GRID) continue;
      const key = nr + "," + nc;
      if (seen.has(key) || solid.has(grid[nr][nc])) continue;
      seen.add(key);
      queue.push([nr, nc]);
    }
  }
  return seen;
}

let failures = 0;

LEVELS.forEach((rows, index) => {
  let grid;
  try {
    grid = parseLevel(rows, index);
  } catch (err) {
    console.error(`FAIL level ${index + 1}: ${err.message}`);
    failures += 1;
    return;
  }

  let nonHard = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < GRID; c++) {
      if (!HARD.has(grid[r][c])) nonHard += 1;
    }
  }

  const report = [];
  for (const spawn of ENEMY_SPAWNS) {
    const hardReach = flood(grid, spawn, HARD);
    const openReach = flood(grid, spawn, OPEN_BLOCKED);
    const label = `(${spawn.row},${spawn.col})`;
    if (hardReach.size !== nonHard) {
      console.error(`FAIL level ${index + 1}: enemy spawn ${label} reaches ${hardReach.size}/${nonHard} playable tiles (walled off)`);
      failures += 1;
    }
    if (openReach.size < MIN_OPEN_AREA) {
      console.error(`FAIL level ${index + 1}: enemy spawn ${label} has only ${openReach.size} open tiles before shooting (needs ${MIN_OPEN_AREA})`);
      failures += 1;
    }
    report.push(`${label} open=${openReach.size} reach=${hardReach.size}/${nonHard}`);
  }
  console.log(`level ${index + 1}: ${report.join(" | ")}`);
});

if (failures) {
  console.error(`${failures} level check(s) failed`);
  process.exit(1);
}
console.log("all level checks passed");
