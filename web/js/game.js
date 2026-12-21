import { TILE, GRID, ROWS, PLAYER_SPAWN, ALLY_SPAWN, ENEMY_SPAWNS, BASE_RING, EAGLE, LEVELS, parseLevel } from "./levels.js?v=0.19.0";

export const FIELD_W = GRID * TILE;
export const FIELD_H = ROWS * TILE;
export const TANK = 15;
export const BULLET = 4;
export const TOTAL_ENEMIES = 20;
export const POWER_TYPES = ["star", "helmet", "clock", "grenade", "shovel", "life", "frost", "melt"];
// Firepower is weighted to drop more often than any other single bonus (4:1 each).
export const POWER_WEIGHTS = { star: 4, helmet: 1, clock: 1, grenade: 1, shovel: 1, life: 1, frost: 1, melt: 1 };
// Custom maps store per-bonus drop percentages (chance per killed enemy; the remainder is no drop).
export const DEFAULT_BONUS_RATES = Object.freeze({
  star: 12, helmet: 3, clock: 3, grenade: 3, shovel: 3, life: 3, frost: 3, melt: 3,
});

// Clamps a custom-map bonusRates object to integer percentages 0-100; an invalid total (>100)
// falls back to the defaults. Missing/legacy values return the defaults.
export function normalizeBonusRates(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_BONUS_RATES };
  const out = {};
  let total = 0;
  for (const type of POWER_TYPES) {
    const n = Number(raw[type] ?? 0);
    const value = Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
    out[type] = value;
    total += value;
  }
  return total > 100 ? { ...DEFAULT_BONUS_RATES } : out;
}
export const STAR_MAX = 4;
// Star level 1+ fires faster shells; the level 3+ red shell keeps the same boosted speed.
const PLAYER_FAST_BULLET = 180;

const MAX_ON_FIELD = 4;
const SPAWN_GAP = 1.6;
export const BASE_FALL_TIME = 2.6;
// Seconds a tank keeps gliding after it leaves an ice tile or stops steering on ice.
const ICE_SLIDE = 0.32;
// How long the defending ally holds a sidestep cell after dodging an incoming shell.
const ALLY_DODGE_HOLD = 1.35;
const SPEED = { player: 48, ally: 44, basic: 26, fast: 58, armor: 26, armata: 20 };
const HP = { basic: 1, fast: 1, armor: 4, armata: 3 };
const POINTS = { basic: 100, fast: 200, armor: 400, armata: 400 };
const BULLET_SPEED = { player: 120, ally: 120, basic: 80, fast: 100, armor: 80, armata: 80 };
// cumulative odds for basic / fast; the rest are armor. Stage 1 is mostly basic tanks.
const TYPE_MIX = [[0.7, 0.9], [0.5, 0.8], [0.4, 0.7]];
// Rare Armata heavy tank chance per stage in campaign/survival (custom maps use enemyCounts).
const ARMATA_CHANCE = [0.05, 0.06, 0.07];
// every 3rd enemy (kills 3, 6, 9, 12, 15, 18) carries a power-up: 6 drops per stage
const DROP_AT = new Set([3, 6, 9, 12, 15, 18]);
// Power-ups stay on the field for 24 seconds by default (twice the original 12 s lifetime).
// Custom maps can store their own 1-600 second lifetime; all other modes use 24 s.
export const POWERUP_TTL = 24;
export const BONUS_LIFETIME_MIN = 1;
export const BONUS_LIFETIME_MAX = 600;
export const BONUS_LIFETIME_DEFAULT = POWERUP_TTL;

// Clamps a custom-map bonus lifetime (seconds) to an integer 1-600; missing/invalid -> 24.
export function normalizeBonusLifetime(raw) {
  if (raw === null || raw === undefined || raw === "") return BONUS_LIFETIME_DEFAULT;
  const n = Number(raw);
  if (!Number.isFinite(n)) return BONUS_LIFETIME_DEFAULT;
  return Math.max(BONUS_LIFETIME_MIN, Math.min(BONUS_LIFETIME_MAX, Math.round(n)));
}

// Normalizes optional custom-map bonus spawn places into sorted, unique [row, col] pairs.
export function normalizeBonusSpawns(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const out = [];
  for (const entry of list) {
    if (!Array.isArray(entry) || entry.length !== 2) continue;
    const [r, c] = entry;
    if (!Number.isInteger(r) || !Number.isInteger(c)) continue;
    if (r < 0 || r >= ROWS || c < 0 || c >= GRID) continue;
    const key = r * GRID + c;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([r, c]);
  }
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return out;
}

// Custom maps store counts for each enemy type; the total is their sum (1-100 enemies).
export const ENEMY_TYPES = ["basic", "fast", "armor", "armata"];
export const DEFAULT_ENEMY_COUNTS = Object.freeze({ basic: 14, fast: 4, armor: 2, armata: 0 });
export const ENEMY_COUNT_MIN_TOTAL = 1;
export const ENEMY_COUNT_MAX_TOTAL = 100;

export function normalizeEnemyCounts(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_ENEMY_COUNTS };
  const out = {};
  let total = 0;
  for (const type of ENEMY_TYPES) {
    const n = Number(raw[type] ?? 0);
    const value = Number.isFinite(n) ? Math.max(0, Math.min(ENEMY_COUNT_MAX_TOTAL, Math.round(n))) : 0;
    out[type] = value;
    total += value;
  }
  if (total < ENEMY_COUNT_MIN_TOTAL || total > ENEMY_COUNT_MAX_TOTAL) return { ...DEFAULT_ENEMY_COUNTS };
  return out;
}

// Facts shown on the help screen, kept next to the values they describe.
export const HELP = {
  modes: [
    { name: "CAMPAIGN", lines: ["3 CLASSIC STAGES, 20 TANKS EACH", "CLEAR EVERY STAGE TO WIN"] },
    { name: "SURVIVAL", lines: ["ENDLESS MAPS GENERATED BY AI", "EACH STAGE IS A NEW RANDOM MAP"] },
  ],
  powerups: [
    { kind: "star", glyph: "S", name: "STAR", text: "L1 FAST, L2 2X, L3 RED, L4 CONCRETE" },
    { kind: "helmet", glyph: "H", name: "HELMET", text: "SHIELD FOR 10 SECONDS" },
    { kind: "clock", glyph: "C", name: "CLOCK", text: "FREEZES ENEMIES FOR 6s" },
    { kind: "grenade", glyph: "G", name: "GRENADE", text: "DESTROYS EVERY ENEMY" },
    { kind: "shovel", glyph: "K", name: "SHOVEL", text: "BASE WALL TURNS TO STEEL" },
    { kind: "life", glyph: "L", name: "LIFE", text: "ADDS ONE LIFE" },
    { kind: "frost", glyph: "F", name: "FROST", text: "TURNS WATER TO ICE" },
    { kind: "melt", glyph: "M", name: "MELT", text: "TURNS ICE TO WATER, SINKS TANKS" },
  ],
  enemies: [
    { kind: "basic", name: "BASIC", text: "SLOW, 1 HIT, 100 PTS" },
    { kind: "fast", name: "FAST", text: "QUICK, 1 HIT, 200 PTS" },
    { kind: "armor", name: "ARMOR", text: `${HP.armor} HITS, ${POINTS.armor} PTS` },
    { kind: "armata", name: "ARMATA", text: "BIG RED, 3HP, BREAKS & SHOOTS ALLIES" },
  ],
};
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const SOLID_TANK = new Set(["B", "S", "W", "E"]);
const SOLID_BULLET = new Set(["B", "S", "E"]);
const BASE_RING_SET = new Set(BASE_RING.map(([r, c]) => r * GRID + c));
// Safe places for the defence-mode ally to wait beside the eagle (outside the brick ring).
const ALLY_GUARD_CELLS = [[10, 6], [10, 5], [10, 7], [9, 6], [11, 3], [11, 9], [12, 3], [12, 9]];

function hits(x1, y1, s1, x2, y2, s2) {
  return x1 < x2 + s2 && x1 + s1 > x2 && y1 < y2 + s2 && y1 + s1 > y2;
}

export class Game {
  constructor(levels = LEVELS, rng = Math.random) {
    this.levels = levels;
    this.rng = rng;
    this.mode = "solo";
    this.playMode = "campaign";
    this.allyMode = "attack"; // "attack" (rush enemies and bonuses) | "defend" (guard the eagle)
    this.survivalRows = null;
    this.nextSurvivalMap = null;
    this.customBonusRates = null;
    this.customBonusSpawns = [];
    this.customBonusSpawnCursor = 0;
    this.powerupTtl = POWERUP_TTL;
    this.customEnemyCounts = null;
    this.stageEnemyTotal = TOTAL_ENEMIES;
    this.events = [];
    this.reset();
  }

  // players: "solo" | "coop" (the second tank is driven by the AI ally).
  // options: { survival: boolean, map: string[], custom: boolean, bonusRates: object,
  // bonusSpawns: [[row,col]], bonusLifetime: number } — survival uses the given generated map
  // and keeps going through randomly generated stages instead of the 3 campaign stages. Custom
  // maps are unranked single-stage maps with per-map bonus drop rates, optional fixed spawn
  // places and bonus lifetime.
  start(players = "solo", options = {}) {
    this.mode = players === "coop" ? "coop" : "solo";
    this.playMode = options.custom ? "custom" : (options.survival ? "survival" : "campaign");
    this.survivalRows = (options.survival || options.custom) ? (options.map || this.levels[0]) : null;
    this.customBonusRates = options.custom ? normalizeBonusRates(options.bonusRates) : null;
    this.customBonusSpawns = options.custom ? normalizeBonusSpawns(options.bonusSpawns) : [];
    this.customBonusSpawnCursor = 0;
    this.powerupTtl = options.custom ? normalizeBonusLifetime(options.bonusLifetime) : POWERUP_TTL;
    this.customEnemyCounts = options.custom ? normalizeEnemyCounts(options.enemyCounts) : null;
    this.nextSurvivalMap = null;
    this.reset();
  }

  setNextSurvivalMap(rows) {
    if (Array.isArray(rows) && rows.length) this.nextSurvivalMap = rows;
  }

  setAllyMode(mode) {
    this.allyMode = mode === "defend" ? "defend" : "attack";
    const a = this.ally;
    if (a) {
      a.path = [];
      a.stepCell = null;
      a.goal = null;
      a.goalKey = "";
      a.pathTimer = 0;
    }
    return this.allyMode;
  }

  // Called whenever the tile grid changes (melt/frost/shovel/brick hits) so the ally
  // immediately drops cached paths that may now cross water or newly opened walls.
  resetAllyNavigation() {
    const a = this.ally;
    if (!a) return;
    a.path = [];
    a.stepCell = null;
    a.goal = null;
    a.goalKey = "";
    a.pathTimer = 0;
    a.stuck = 0;
    a.think = 0;
    a.dodgeTimer = 0;
  }

  emit(type, data = {}) {
    this.events.push({ type, ...data });
  }

  drainEvents() {
    const list = this.events;
    this.events = [];
    return list;
  }

  reset() {
    this.score = 0;
    this.lives = 3;
    this.lives2 = 3;
    this.totalKills = 0;
    this.nextSurvivalMap = null;
    this.customBonusSpawnCursor = 0;
    this.runId = (this.runId || 0) + 1;
    this.startStage(0);
  }

  startStage(index, rowsOverride = null, carryOver = false) {
    // Star/firepower upgrades travel to the next stage/map for each surviving tank;
    // losing a tank resets its own Star level in killPlayer/tryRespawn.
    const carriedPlayerStar = carryOver && this.player ? this.player.star || 0 : 0;
    const carriedAllyStar = carryOver && this.ally ? this.ally.star || 0 : 0;
    this.stage = index;
    const rows = (this.playMode === "survival" || this.playMode === "custom")
      ? (rowsOverride || this.survivalRows || this.levels[0])
      : this.levels[index];
    this.grid = parseLevel(rows, index);
    this.bullets = [];
    this.enemies = [];
    this.powerups = [];
    this.spawned = 0;
    this.killed = 0;
    this.spawnTimer = 0.6;
    this.spawnIndex = 0;
    // Pre-roll the enemy roster so the HUD can show each remaining enemy's tank type.
    // Campaign/survival keep the classic 20-enemy stage mix; custom maps use their counts.
    if (this.playMode === "custom" && this.customEnemyCounts) {
      const roster = [];
      for (const type of ENEMY_TYPES) {
        for (let i = 0; i < this.customEnemyCounts[type]; i++) roster.push(type);
      }
      for (let i = roster.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [roster[i], roster[j]] = [roster[j], roster[i]];
      }
      this.enemyRoster = roster;
      this.stageEnemyTotal = roster.length;
    } else {
      this.enemyRoster = Array.from({ length: TOTAL_ENEMIES }, () => this.pickType());
      this.stageEnemyTotal = TOTAL_ENEMIES;
    }
    this.remainingByType = { basic: 0, fast: 0, armor: 0, armata: 0 };
    for (const type of this.enemyRoster) this.remainingByType[type] += 1;
    this.frozen = 0;
    this.shovelTimer = 0;
    this.shovelTiles = [];
    this.baseDestroyed = false;
    this.playerMoving = false;
    this.player = this.makePlayer("player", PLAYER_SPAWN, carriedPlayerStar);
    this.ally = this.mode === "coop" ? this.makePlayer("ally", ALLY_SPAWN, carriedAllyStar) : null;
    this.state = "intro";
    this.timer = 2.0;
    this.emit("stagestart", { stage: index });
  }

  makePlayer(type = "player", spawn = PLAYER_SPAWN, star = 0) {
    return {
      type, team: "player",
      x: spawn.col * TILE, y: spawn.row * TILE,
      dir: 0, star: Math.max(0, Math.min(STAR_MAX, Number(star) || 0)), shield: 0, alive: true, cooldown: 0, moveTimer: 0, hp: 1,
      think: 0, stuck: 0, detour: 0, detourDir: 0, respawnTimer: 0, slide: 0, slideDir: 0,
      path: [], stepCell: null, goal: null, goalKey: "", pathTimer: 0, dodgeTimer: 0,
    };
  }

  players() {
    return this.ally ? [this.player, this.ally] : [this.player];
  }

  alivePlayers() {
    return this.players().filter((p) => p.alive);
  }

  get remainingEnemies() {
    return (this.stageEnemyTotal ?? TOTAL_ENEMIES) - this.killed;
  }

  update(dt, input = {}) {
    if (this.state === "intro") {
      this.timer -= dt;
      if (this.timer <= 0) this.state = "play";
      return;
    }
    if (this.state === "stageclear") {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.playMode === "custom") {
          this.state = "victory";
        } else if (this.playMode === "survival") {
          if (this.nextSurvivalMap) {
            const rows = this.nextSurvivalMap;
            this.nextSurvivalMap = null;
            this.survivalRows = rows;
            this.startStage(this.stage + 1, rows, true);
          } else {
            this.timer = 0; // wait for the next generated map ("needmap" handler in main.js)
          }
        } else if (this.stage + 1 < this.levels.length) {
          this.startStage(this.stage + 1, null, true);
        } else {
          this.state = "victory";
        }
      }
      return;
    }
    if (this.state === "dead") {
      this.timer -= dt;
      if (this.timer <= 0) this.respawnPlayers();
      return;
    }
    if (this.state === "basedestroy") {
      this.timer -= dt;
      this.updateBullets(dt);
      if (this.timer <= 0) this.state = "gameover";
      return;
    }
    if (this.state !== "play") return;

    this.playerMoving = false;
    this.tickTimers(dt);
    if (!this.player.alive) this.tickPlayerRespawn(dt);
    this.updatePlayer(dt, input);
    if (this.ally) {
      this.updateAlly(dt);
      if (!this.ally.alive) this.tickAllyRespawn(dt);
    }
    this.updateEnemies(dt);
    this.updateBullets(dt);
    this.spawnEnemies(dt);
    this.collectPowerups();
    if (this.state === "play" && this.killed >= (this.stageEnemyTotal ?? TOTAL_ENEMIES)) {
      this.state = "stageclear";
      this.timer = 2.0;
      if (this.playMode === "survival") this.emit("needmap", { stage: this.stage + 1 });
    }
  }

  tickTimers(dt) {
    for (const p of this.players()) {
      if (p.shield > 0) p.shield -= dt;
      if (p.moveTimer > 0) p.moveTimer -= dt;
    }
    if (this.frozen > 0) this.frozen -= dt;
    if (this.shovelTimer > 0) {
      this.shovelTimer -= dt;
      if (this.shovelTimer <= 0) this.restoreBase();
    }
    for (const pu of this.powerups) pu.ttl -= dt;
    this.powerups = this.powerups.filter((pu) => pu.ttl > 0);
  }

  updatePlayer(dt, input) {
    const p = this.player;
    if (!p.alive) return;
    if (p.cooldown > 0) p.cooldown -= dt;
    this.playerMoving = this.driveTank(p, input.dir ?? null, dt);
    if (input.fire && p.cooldown <= 0 && this.fire(p)) p.cooldown = 0.35;
  }

  // The co-op partner. Two behaviours selectable with ATTACK / DEFENCE:
  //   attack - rush the nearest power-up (if any), otherwise the nearest enemy, breaking bricks
  //            on the path, firing as soon as an enemy is in line;
  //   defend - actively guard the eagle: aim and fire at the enemy closest to the base, move to
  //            a firing lane inside the base perimeter instead of standing still, sidestep shells
  //            aimed at the ally itself, rush enemies that get close, and only body-block a shell
  //            whose path to the eagle is clear (shells that would hit a base-ring brick are left
  //            to the wall).
  updateAlly(dt) {
    const a = this.ally;
    if (!a.alive) return;
    if (a.cooldown > 0) a.cooldown -= dt;
    if (a.pathTimer > 0) a.pathTimer -= dt;
    if (a.dodgeTimer > 0) a.dodgeTimer = Math.max(0, a.dodgeTimer - dt);
    a.think -= dt;

    const alignedHere = a.stepCell
      ? { r: a.stepCell.r, c: a.stepCell.c }
      : { r: Math.round(a.y / TILE), c: Math.round(a.x / TILE) };

    if (this.allyMode === "defend") {
      // 1) A shell heading straight for the eagle: move into its path if possible.
      const block = this.allyBulletIntercept(a);
      if (block) {
        a.goal = block;
        a.dodgeTimer = 0;
        a.pathTimer = Math.min(a.pathTimer, 0.05);
      } else if (a.dodgeTimer > 0 && a.goal && a.goal.kind === "dodge") {
        // Keep holding the safe cell until the shell has passed.
      } else {
        // 2) A shell heading for the ally itself (not the eagle): sidestep it.
        const dodge = this.allyDodgeGoal(a, alignedHere);
        if (dodge) {
          a.goal = dodge;
          a.dodgeTimer = ALLY_DODGE_HOLD;
          a.pathTimer = Math.min(a.pathTimer, 0.05);
        } else if (a.think <= 0 || !a.goal || a.goal.kind === "block" || a.goal.kind === "dodge") {
          a.think = 0.2;
          a.goal = this.chooseAllyGoal(a);
        }
      }
    } else if (a.think <= 0 || !a.goal) {
      a.think = 0.2;
      a.goal = this.chooseAllyGoal(a);
    }
    if (!a.goal) a.goal = this.allyGuardGoal(a);

    const atGoal = !a.stepCell && alignedHere.r === a.goal.r && alignedHere.c === a.goal.c;
    const goalKey = `${a.goal.kind}:${a.goal.r},${a.goal.c}`;
    const needPath = !atGoal && (a.goalKey !== goalKey || a.pathTimer <= 0 || (!a.stepCell && a.path.length === 0));

    if (needPath) {
      const path = this.allyPathFind(alignedHere, a.goal, true);
      a.pathTimer = 0.35;
      if (path) {
        a.goalKey = goalKey;
        if (a.path.length === 0 || a.goalKey === goalKey) {
          if (a.stepCell) {
            a.path = path;
          } else if (path.length > 0) {
            a.stepCell = path[0];
            a.path = path.slice(1);
          } else {
            a.path = [];
          }
        }
      } else if (!a.stepCell) {
        a.goal = null;
        a.path = [];
      }
    }

    // Advance one tile-aligned waypoint at a time.
    if (a.stepCell) {
      const tx = a.stepCell.c * TILE;
      const ty = a.stepCell.r * TILE;
      const dx = tx - a.x;
      const dy = ty - a.y;
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
        a.x = tx;
        a.y = ty;
        a.stepCell = a.path.length ? a.path.shift() : null;
        a.stuck = 0;
      } else {
        a.dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
        const remaining = Math.abs(dx) + Math.abs(dy);
        const step = Math.min(SPEED.ally * dt, remaining);
        const moved = this.moveTank(a, step);
        if (moved) {
          a.stuck = 0;
          if (Math.abs(tx - a.x) < 0.03 && Math.abs(ty - a.y) < 0.03) {
            a.x = tx;
            a.y = ty;
            a.stepCell = a.path.length ? a.path.shift() : null;
          }
        } else {
          a.stuck += dt;
          const nextTile = this.grid[a.stepCell.r][a.stepCell.c];
          if (nextTile === "B" && a.cooldown <= 0 && this.allyShotSafe(a, a.dir) && this.fire(a)) {
            a.cooldown = this.allyMode === "attack" ? 0.35 : 0.45;
          }
          if (a.stuck > 0.45) {
            a.stuck = 0;
            a.pathTimer = 0;
            a.goal = null;
          }
        }
      }
    }

    // When stationary, turn the hull toward the most important target so the barrel is
    // ready even if the enemy is not yet on the current movement axis.
    if (!a.stepCell) {
      const target = this.allyMode === "defend" ? this.allyDefendTarget(a) : this.allyAttackAimTarget(a);
      if (target) {
        const aim = this.allyAimDir(a, target);
        if (aim !== null) a.dir = aim;
      }
    }

    // Fire at any enemy lined up with the barrel with a clear path (or lined up in attack mode).
    // Never through the eagle or the bricks protecting it.
    if (a.cooldown <= 0 && this.allyShotSafe(a, a.dir)) {
      const inLine = this.enemies.some((e) => e.alive && (
        this.allyMode === "defend" ? this.allyShotClear(a, e) : this.linedUp(a, e)
      ));
      if (inLine && this.fire(a)) {
        a.cooldown = this.allyMode === "attack" ? 0.35 : 0.42;
      }
    }
  }

  allyAimDir(a, e) {
    const dx = (e.x + TANK / 2) - (a.x + TANK / 2);
    const dy = (e.y + TANK / 2) - (a.y + TANK / 2);
    if (Math.abs(dx) < 10) return dy < 0 ? 0 : 2;
    if (Math.abs(dy) < 10) return dx < 0 ? 3 : 1;
    return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
  }

  // True when an enemy is on the barrel axis and no brick/steel/eagle tile stands between it
  // and the ally. Used in defence so the partner does not waste shots into walls (except when
  // explicitly breaking a brick that blocks its path).
  allyShotClear(a, e) {
    if (!this.linedUp(a, e)) return false;
    const [dx, dy] = DIRS[a.dir];
    let r = Math.floor((a.y + TANK / 2) / TILE);
    let c = Math.floor((a.x + TANK / 2) / TILE);
    const er = Math.floor((e.y + TANK / 2) / TILE);
    const ec = Math.floor((e.x + TANK / 2) / TILE);
    for (let i = 0; i < ROWS; i++) {
      r += dy;
      c += dx;
      if (r < 0 || c < 0 || r >= ROWS || c >= GRID) return false;
      if (r === er && c === ec) return true;
      const ch = this.grid[r][c];
      if (ch === "B" || ch === "S" || ch === "E") return false;
    }
    return false;
  }

  allyBulletHitsBox(b, x, y, size, horizon = 1.1) {
    const [dx, dy] = DIRS[b.dir];
    const speed = Math.max(40, Number(b.speed) || 80);
    const step = 0.05;
    let bx = b.x;
    let by = b.y;
    for (let t = 0; t <= horizon + 1e-6; t += step) {
      if (hits(bx, by, BULLET, x, y, size)) return true;
      bx += dx * speed * step;
      by += dy * speed * step;
      if (bx < 0 || by < 0 || bx + BULLET > FIELD_W || by + BULLET > FIELD_H) return false;
      const c = Math.floor((bx + BULLET / 2) / TILE);
      const r = Math.floor((by + BULLET / 2) / TILE);
      if (r < 0 || c < 0 || r >= ROWS || c >= GRID) return false;
      if (SOLID_BULLET.has(this.grid[r][c])) return false;
    }
    return false;
  }

  allyIncomingThreat(a) {
    for (const b of this.bullets) {
      if (b.dead || b.owner.team !== "enemy") continue;
      if (this.allyBulletHitsBox(b, a.x, a.y, TANK, 1.15)) return true;
    }
    return false;
  }

  allyCellSafe(r, c) {
    for (const b of this.bullets) {
      if (b.dead || b.owner.team !== "enemy") continue;
      if (this.allyBulletHitsBox(b, c * TILE, r * TILE, TILE, 0.95)) return false;
    }
    return true;
  }

  allyDodgeGoal(a, start) {
    if (!this.allyIncomingThreat(a)) return null;
    let best = null;
    let bestScore = Infinity;
    const steps = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    for (const [dc, dr] of steps) {
      const r = start.r + dr;
      const c = start.c + dc;
      if (r < 0 || c < 0 || r >= ROWS || c >= GRID) continue;
      if (!".TI".includes(this.grid[r][c])) continue;
      if (this.allTanks().some((o) => o !== a && o.alive && hits(c * TILE, r * TILE, TILE, o.x, o.y, TANK))) continue;
      if (!this.allyCellSafe(r, c)) continue;
      const de = Math.abs(r - EAGLE.row) + Math.abs(c - EAGLE.col);
      const score = de * 10 + (dc !== 0 ? 0.5 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { r, c, kind: "dodge" };
      }
    }
    return best;
  }

  mostThreateningEnemy(a) {
    return this.allyDefendTarget(a);
  }

  allyDefendTarget(a) {
    let best = null;
    let bestScore = Infinity;
    const ar = Math.round(a.y / TILE);
    const ac = Math.round(a.x / TILE);
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const er = Math.round(e.y / TILE);
      const ec = Math.round(e.x / TILE);
      const dEagle = Math.abs(er - EAGLE.row) + Math.abs(ec - EAGLE.col);
      const dAlly = Math.abs(er - ar) + Math.abs(ec - ac);
      let score = dEagle * 100 + dAlly * 4;
      if (er >= 8) score -= 180; // already in the lower half near the base
      if (ec === EAGLE.col) score -= 50; // a direct lane toward the eagle
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  // Defensive firing position inside the perimeter around the eagle: prefer a cell aligned
  // with the target's column (or row) so the barrel can hit it; otherwise the cell closest to
  // the target's column while still staying near the base.
  allyDefendStance(a, target) {
    const start = a.stepCell
      ? { r: a.stepCell.r, c: a.stepCell.c }
      : { r: Math.round(a.y / TILE), c: Math.round(a.x / TILE) };
    const tr = Math.round(target.y / TILE);
    const tc = Math.round(target.x / TILE);
    let aligned = null;
    let alignedScore = Infinity;
    let fallback = null;
    let fallbackScore = Infinity;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < GRID; c++) {
        if (!".TI".includes(this.grid[r][c])) continue;
        const de = Math.abs(r - EAGLE.row) + Math.abs(c - EAGLE.col);
        if (de > 5) continue;
        const sameCell = start.r === r && start.c === c;
        const path = sameCell ? [] : this.allyPathFind(start, { r, c }, true);
        if (!path) continue;
        const pathCost = Math.min(path.length, 12);
        if (c === tc || r === tr) {
          const score = (c === tc ? 0 : 4) + de * 3 + pathCost * 0.15;
          if (score < alignedScore) {
            alignedScore = score;
            aligned = { r, c, kind: "stance" };
          }
        } else {
          const score = Math.abs(c - tc) * 2 + de * 2 + pathCost * 0.25;
          if (score < fallbackScore) {
            fallbackScore = score;
            fallback = { r, c, kind: "stance" };
          }
        }
      }
    }
    return aligned || fallback || this.allyGuardGoal(a);
  }

  allyDefendGoal(a) {
    const target = this.allyDefendTarget(a);
    if (!target) return this.allyGuardGoal(a);
    const er = Math.round(target.y / TILE);
    const ec = Math.round(target.x / TILE);
    const dEagle = Math.abs(er - EAGLE.row) + Math.abs(ec - EAGLE.col);
    const start = a.stepCell ? { r: a.stepCell.r, c: a.stepCell.c } : { r: Math.round(a.y / TILE), c: Math.round(a.x / TILE) };
    const dAlly = Math.abs(er - start.r) + Math.abs(ec - start.c);
    if (dEagle <= 6 || dAlly <= 4) {
      if ((start.r === er && start.c === ec) || this.allyPathFind(start, { r: er, c: ec }, true)) {
        return { r: er, c: ec, kind: "enemy" };
      }
    }
    return this.allyDefendStance(a, target);
  }

  // Dijkstra on the 17x13 tile grid. Steel/water/eagle block; bricks cost extra and can be
  // included when breakBricks is true (never the bricks that protect the eagle).
  allyPathFind(start, goal, breakBricks) {
    if (start.r === goal.r && start.c === goal.c) return [];
    const n = ROWS * GRID;
    const dist = new Array(n).fill(Infinity);
    const prev = new Array(n).fill(-1);
    const done = new Array(n).fill(false);
    const startIdx = start.r * GRID + start.c;
    const goalIdx = goal.r * GRID + goal.c;
    dist[startIdx] = 0;
    for (let iter = 0; iter < n; iter++) {
      let u = -1;
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      }
      if (u === -1 || u === goalIdx) break;
      done[u] = true;
      const ur = Math.floor(u / GRID);
      const uc = u % GRID;
      for (let d = 0; d < 4; d++) {
        const nr = ur + DIRS[d][1];
        const nc = uc + DIRS[d][0];
        if (nr < 0 || nc < 0 || nr >= ROWS || nc >= GRID) continue;
        const ch = this.grid[nr][nc];
        const idx = nr * GRID + nc;
        if (ch === "S" || ch === "W" || ch === "E") continue;
        if (ch === "B" && (!breakBricks || BASE_RING_SET.has(idx))) continue;
        const cost = ch === "B" ? 4 : 1;
        if (dist[u] + cost < dist[idx]) {
          dist[idx] = dist[u] + cost;
          prev[idx] = u;
        }
      }
    }
    if (dist[goalIdx] === Infinity) return null;
    const cells = [];
    let cur = goalIdx;
    while (cur !== -1 && cur !== startIdx) {
      cells.push({ r: Math.floor(cur / GRID), c: cur % GRID });
      cur = prev[cur];
    }
    cells.reverse();
    return cells;
  }

  allyShotSafe(a, dir) {
    const [dx, dy] = DIRS[dir];
    const x0 = a.x + TANK / 2;
    const y0 = a.y + TANK / 2;
    const seen = new Set();
    const maxDist = Math.max(FIELD_W, FIELD_H) * 2;
    for (let step = 0; step <= maxDist; step += 4) {
      const px = x0 + dx * step;
      const py = y0 + dy * step;
      if (px < 0 || py < 0 || px >= FIELD_W || py >= FIELD_H) return true;
      const c = Math.floor(px / TILE);
      const r = Math.floor(py / TILE);
      const idx = r * GRID + c;
      if (seen.has(idx)) continue;
      seen.add(idx);
      const ch = this.grid[r][c];
      if (ch === "E") return false;
      if (ch === "B" && BASE_RING_SET.has(idx)) return false;
      if (ch === "B" || ch === "S") return true;
    }
    return true;
  }

  // True when an enemy shell is heading straight for the eagle with no brick/steel in its way.
  // A shell that will hit a base-ring brick is stopped by that wall and is not a reason to
  // sacrifice the ally; the defence AI keeps fighting instead.
  allyBulletThreatensBase(b) {
    const [dx, dy] = DIRS[b.dir];
    const x0 = b.x + BULLET / 2;
    const y0 = b.y + BULLET / 2;
    const seen = new Set();
    const cells = [];
    const maxDist = Math.max(FIELD_W, FIELD_H) * 2;
    for (let step = 0; step <= maxDist; step += 3) {
      const px = x0 + dx * step;
      const py = y0 + dy * step;
      if (px < 0 || py < 0 || px >= FIELD_W || py >= FIELD_H) return null;
      const c = Math.floor(px / TILE);
      const r = Math.floor(py / TILE);
      const idx = r * GRID + c;
      if (seen.has(idx)) continue;
      seen.add(idx);
      const ch = this.grid[r][c];
      if (ch === "E") return { cells };
      if (ch === "B" || ch === "S") return null;
      cells.push({ r, c });
    }
    return null;
  }

  allyBulletIntercept(a) {
    const start = a.stepCell ? { ...a.stepCell } : { r: Math.round(a.y / TILE), c: Math.round(a.x / TILE) };
    for (const b of this.bullets) {
      if (b.dead || b.owner.team !== "enemy") continue;
      const threat = this.allyBulletThreatensBase(b);
      if (!threat) continue;
      let chosen = null;
      let chosenTime = Infinity;
      let late = null;
      let lateIdx = -1;
      for (let i = 0; i < threat.cells.length; i++) {
        const cell = threat.cells[i];
        const idx = cell.r * GRID + cell.c;
        if (BASE_RING_SET.has(idx)) continue;
        if (!".TI".includes(this.grid[cell.r][cell.c])) continue;
        if (cell.r === start.r && cell.c === start.c) return { r: cell.r, c: cell.c, kind: "block" };
        const path = this.allyPathFind(start, cell, true);
        if (!path) continue;
        const allyTime = (path.length * TILE) / 44;
        const bulletTime = (i * TILE) / Math.max(50, b.speed);
        if (allyTime <= bulletTime + 0.35) {
          if (allyTime < chosenTime) {
            chosenTime = allyTime;
            chosen = { r: cell.r, c: cell.c, kind: "block" };
          }
        } else if (i > lateIdx) {
          lateIdx = i;
          late = { r: cell.r, c: cell.c, kind: "block" };
        }
      }
      return chosen || late;
    }
    return null;
  }

  mostThreateningEnemy(a) {
    let best = null;
    let bestScore = Infinity;
    const ar = Math.round(a.y / TILE);
    const ac = Math.round(a.x / TILE);
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const er = Math.round(e.y / TILE);
      const ec = Math.round(e.x / TILE);
      const dEagle = Math.abs(er - EAGLE.row) + Math.abs(ec - EAGLE.col);
      if (dEagle > 6 && er < 8) continue;
      const score = dEagle * 1000 + Math.abs(er - ar) + Math.abs(ec - ac);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  allyGuardGoal(a) {
    const start = a.stepCell ? { ...a.stepCell } : { r: Math.round(a.y / TILE), c: Math.round(a.x / TILE) };
    for (const [r, c] of ALLY_GUARD_CELLS) {
      if (!".TI".includes(this.grid[r][c])) continue;
      if (start.r === r && start.c === c) return { r, c, kind: "guard" };
      if (this.allyPathFind(start, { r, c }, true)) return { r, c, kind: "guard" };
    }
    return { r: EAGLE.row, c: EAGLE.col, kind: "guard" };
  }

  chooseAllyGoal(a) {
    if (this.allyMode === "defend") {
      return this.allyDefendGoal(a);
    }
    const start = a.stepCell ? { r: a.stepCell.r, c: a.stepCell.c } : { r: Math.round(a.y / TILE), c: Math.round(a.x / TILE) };
    const reachable = (r, c) => (start.r === r && start.c === c) || Boolean(this.allyPathFind(start, { r, c }, true));
    if (this.powerups.length > 0) {
      const options = this.powerups.map((pu) => {
        const r = Math.round(pu.y / TILE), c = Math.round(pu.x / TILE);
        return { r, c, d: Math.abs(r - start.r) + Math.abs(c - start.c) };
      }).sort((x, y) => x.d - y.d);
      for (const opt of options) {
        if (reachable(opt.r, opt.c)) return { r: opt.r, c: opt.c, kind: "powerup" };
      }
    }
    const enemyOptions = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const r = Math.round(e.y / TILE), c = Math.round(e.x / TILE);
      enemyOptions.push({ r, c, d: Math.abs(r - start.r) + Math.abs(c - start.c), e });
    }
    enemyOptions.sort((x, y) => x.d - y.d);
    for (const opt of enemyOptions) {
      if (reachable(opt.r, opt.c)) return { r: opt.r, c: opt.c, kind: "enemy" };
    }
    if (enemyOptions.length) return this.allyAttackStance(a, enemyOptions[0].e);
    return this.allyGuardGoal(a);
  }

  closestEnemy(t) {
    let best = null;
    let bestDist = Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.abs(e.x - t.x) + Math.abs(e.y - t.y);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  // True when no steel/eagle/base-ring brick stops a shell between two cells (water,
  // bushes and ordinary bricks do not stop the barrel; ordinary bricks can be broken).
  allyLineOfFireClear(r, c, tr, tc) {
    if (r === tr) {
      const a = Math.min(c, tc), b = Math.max(c, tc);
      for (let x = a + 1; x < b; x++) {
        const ch = this.grid[r][x];
        if (ch === "S" || ch === "E") return false;
        if (ch === "B" && BASE_RING_SET.has(r * GRID + x)) return false;
      }
      return true;
    }
    if (c === tc) {
      const a = Math.min(r, tr), b = Math.max(r, tr);
      for (let y = a + 1; y < b; y++) {
        const ch = this.grid[y][c];
        if (ch === "S" || ch === "E") return false;
        if (ch === "B" && BASE_RING_SET.has(y * GRID + c)) return false;
      }
      return true;
    }
    return false;
  }

  allyAttackAimTarget(a) {
    const ar = Math.round(a.y / TILE), ac = Math.round(a.x / TILE);
    let aligned = null, alignedDist = Infinity;
    let nearest = null, nearestDist = Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const er = Math.round(e.y / TILE), ec = Math.round(e.x / TILE);
      const d = Math.abs(er - ar) + Math.abs(ec - ac);
      if (d < nearestDist) { nearestDist = d; nearest = e; }
      if (d < alignedDist && this.allyLineOfFireClear(ar, ac, er, ec)) {
        alignedDist = d;
        aligned = e;
      }
    }
    return aligned || nearest;
  }

  // Fallback attack position when enemies are unreachable (for example across water after
  // MELT): pick a reachable cell in the same row/column with a firing line to the target.
  allyAttackStance(a, target) {
    const start = a.stepCell ? { r: a.stepCell.r, c: a.stepCell.c } : { r: Math.round(a.y / TILE), c: Math.round(a.x / TILE) };
    const tr = Math.round(target.y / TILE), tc = Math.round(target.x / TILE);
    let best = null;
    let bestScore = Infinity;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < GRID; c++) {
        if (!".TI".includes(this.grid[r][c])) continue;
        if (r === tr && c === tc) continue;
        if (r !== tr && c !== tc) continue;
        if (!this.allyLineOfFireClear(r, c, tr, tc)) continue;
        const sameCell = start.r === r && start.c === c;
        const path = sameCell ? [] : this.allyPathFind(start, { r, c }, true);
        if (!path) continue;
        const score = path.length + Math.abs(r - EAGLE.row) * 0.15 + Math.abs(c - EAGLE.col) * 0.15;
        if (score < bestScore) {
          bestScore = score;
          best = { r, c, kind: "stance" };
        }
      }
    }
    return best || this.allyGuardGoal(a);
  }

  linedUp(t, e) {
    if (t.dir === 0) return Math.abs(t.x - e.x) < 10 && e.y < t.y;
    if (t.dir === 2) return Math.abs(t.x - e.x) < 10 && e.y > t.y;
    if (t.dir === 1) return Math.abs(t.y - e.y) < 10 && e.x > t.x;
    return Math.abs(t.y - e.y) < 10 && e.x < t.x;
  }

  respawnPlayers() {
    this.tryRespawn(this.player, PLAYER_SPAWN, "lives");
    if (this.ally) this.tryRespawn(this.ally, ALLY_SPAWN, "lives2");
    // If a spawn tile is occupied, retry while the game keeps running instead of
    // freezing forever in the dead state. A surviving co-op partner keeps playing too.
    if (!this.player.alive && this.lives > 0) this.player.respawnTimer = 0.3;
    if (this.ally && !this.ally.alive && this.lives2 > 0) this.ally.respawnTimer = 0.3;
    const anyAlive = this.player.alive || Boolean(this.ally && this.ally.alive);
    const anyLives = this.lives > 0 || Boolean(this.ally && this.lives2 > 0);
    if (anyAlive || anyLives) {
      this.state = "play";
      return;
    }
    this.state = "gameover";
  }

  tryRespawn(tank, spawn, livesKey) {
    if (!tank || tank.alive || this[livesKey] <= 0) return false;
    const x = spawn.col * TILE;
    const y = spawn.row * TILE;
    if (this.blockedTank(tank, x, y)) return false;
    tank.x = x;
    tank.y = y;
    tank.dir = 0;
    tank.star = 0;
    tank.shield = 2;
    tank.alive = true;
    tank.cooldown = 0;
    tank.stuck = 0;
    tank.detour = 0;
    tank.respawnTimer = 0;
    tank.slide = 0;
    tank.path = [];
    tank.stepCell = null;
    tank.goal = null;
    tank.goalKey = "";
    tank.pathTimer = 0;
    tank.dodgeTimer = 0;
    return true;
  }

  tickPlayerRespawn(dt) {
    const p = this.player;
    if (p.alive || p.respawnTimer <= 0) return;
    p.respawnTimer -= dt;
    if (p.respawnTimer <= 0) {
      p.respawnTimer = 0;
      if (!this.tryRespawn(p, PLAYER_SPAWN, "lives") && this.lives > 0) p.respawnTimer = 0.3;
    }
  }

  tickAllyRespawn(dt) {
    const a = this.ally;
    if (!a || a.alive) return;
    if (this.lives2 <= 0) {
      a.respawnTimer = 0;
      return;
    }
    if (a.respawnTimer <= 0) return;
    a.respawnTimer -= dt;
    if (a.respawnTimer <= 0) {
      a.respawnTimer = 0;
      if (!this.tryRespawn(a, ALLY_SPAWN, "lives2") && this.lives2 > 0) a.respawnTimer = 0.3;
    }
  }

  allTanks() {
    const list = this.enemies.slice();
    for (const p of this.alivePlayers()) list.push(p);
    return list;
  }

  tileBlocked(x, y, size, solid) {
    const c0 = Math.floor(x / TILE), c1 = Math.floor((x + size - 0.001) / TILE);
    const r0 = Math.floor(y / TILE), r1 = Math.floor((y + size - 0.001) / TILE);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (r < 0 || c < 0 || r >= ROWS || c >= GRID) return true;
        if (solid.has(this.grid[r][c])) return true;
      }
    }
    return false;
  }

  blockedTank(self, x, y) {
    if (x < 0 || y < 0 || x + TANK > FIELD_W || y + TANK > FIELD_H) return true;
    if (this.tileBlocked(x, y, TANK, SOLID_TANK)) return true;
    for (const o of this.allTanks()) {
      if (o !== self && o.alive && hits(x, y, TANK, o.x, o.y, TANK)) return true;
    }
    return false;
  }

  // Moves a tank forward. When blocked, nudges it onto the grid line so it can pass 1-tile gaps.
  moveTank(t, dist) {
    const [dx, dy] = DIRS[t.dir];
    if (!this.blockedTank(t, t.x + dx * dist, t.y + dy * dist)) {
      t.x += dx * dist;
      t.y += dy * dist;
      t.moveTimer = 0.12;
      return true;
    }
    const axis = dx !== 0 ? "y" : "x";
    const off = Math.round(t[axis] / TILE) * TILE - t[axis];
    if (off !== 0 && Math.abs(off) <= 4) {
      const step = Math.sign(off) * Math.min(Math.abs(off), dist);
      const nx = t.x + (axis === "x" ? step : 0);
      const ny = t.y + (axis === "y" ? step : 0);
      if (!this.blockedTank(t, nx, ny)) {
        t.x = nx;
        t.y = ny;
        t.moveTimer = 0.12;
        return true;
      }
    }
    return false;
  }

  // Ice tiles: a tank that moves on ice keeps gliding in its travel direction for a
  // moment (ICE_SLIDE seconds), even after the input stops or turns elsewhere. The
  // same helper drives the player, the AI ally and the enemies.
  isIce(t) {
    const c = Math.floor((t.x + TANK / 2) / TILE);
    const r = Math.floor((t.y + TANK / 2) / TILE);
    return r >= 0 && c >= 0 && r < ROWS && c < GRID && this.grid[r][c] === "I";
  }

  driveTank(t, desiredDir, dt) {
    const speed = SPEED[t.type];
    const ice = this.isIce(t);
    const sliding = t.slide > 0;

    if (desiredDir !== null && desiredDir !== undefined) {
      if (sliding && desiredDir !== t.slideDir) {
        // Still gliding the old way: the turn waits until the slide runs out.
      } else {
        t.dir = desiredDir;
        const moved = this.moveTank(t, speed * dt);
        if (moved && ice) {
          t.slide = ICE_SLIDE;
          t.slideDir = t.dir;
        } else if (!moved) {
          t.slide = 0;
        }
        return moved;
      }
    }

    if (t.slide > 0) {
      t.dir = t.slideDir;
      const factor = Math.max(0.35, t.slide / ICE_SLIDE);
      const moved = this.moveTank(t, speed * factor * dt);
      t.slide = Math.max(0, t.slide - dt);
      if (!moved) t.slide = 0;
      return moved;
    }
    return false;
  }

  activeBullets(owner) {
    return this.bullets.filter((b) => b.owner === owner).length;
  }

  fire(t, options = {}) {
    const star = t.team === "player" ? Math.max(0, Math.min(STAR_MAX, t.star || 0)) : 0;
    // Star 2 allows two shells in flight; star 3/4 fires a single red piercing shell.
    const max = star === 2 ? 2 : 1;
    if (this.activeBullets(t) >= max) return false;
    const [dx, dy] = DIRS[t.dir];
    const cx = t.x + TANK / 2 - BULLET / 2;
    const cy = t.y + TANK / 2 - BULLET / 2;
    const speed = star >= 1 ? PLAYER_FAST_BULLET : (BULLET_SPEED[t.type] || BULLET_SPEED.player);
    this.bullets.push({
      x: cx + dx * (TANK / 2), y: cy + dy * (TANK / 2), dir: t.dir, owner: t,
      speed, level: star, red: star >= 3, breakSteel: star >= 4, dead: false,
      friendlyFire: Boolean(options.friendlyFire),
    });
    this.emit("shot", { owner: t.type, level: star, red: star >= 3 });
    return true;
  }

  updateEnemies(dt) {
    for (const e of this.enemies) {
      if (e.moveTimer > 0) e.moveTimer -= dt;
      if (e.flash > 0) e.flash -= dt;
    }
    if (this.frozen > 0) return;
    for (const e of this.enemies) {
      if (e.type === "armata") {
        if (!Number.isFinite(e.broken)) e.broken = 0;
        if (!Number.isFinite(e.breakTimer)) e.breakTimer = 3 + this.rng() * 2;
        if (e.broken > 0) {
          e.broken -= dt;
          if (e.broken <= 0) {
            e.broken = 0;
            e.breakTimer = 3 + this.rng() * 2;
            e.turn = 0;
            e.cooldown = 0.4;
          }
          continue; // stopped and silent while broken; renderer draws smoke
        }
        e.breakTimer -= dt;
        if (e.breakTimer <= 0) {
          e.broken = 1.6 + this.rng() * 0.9;
          e.slide = 0;
          e.moveTimer = 0;
          continue;
        }
      }
      e.cooldown -= dt;
      e.turn -= dt;
      if (e.turn <= 0) {
        e.dir = Math.floor(this.rng() * 4);
        e.turn = 0.8 + this.rng() * 1.6;
      }
      if (!this.driveTank(e, e.dir, dt)) {
        e.dir = (e.dir + 1 + Math.floor(this.rng() * 3)) % 4;
        e.turn = 0.3 + this.rng() * 0.5;
      }
      if (e.cooldown <= 0) {
        const rogue = e.type === "armata" && this.armataShootsAlly(e);
        if (!rogue) this.fire(e);
        e.cooldown = 1.2 + this.rng() * 1.6;
      }
    }
  }

  // ARMATA sometimes turns and fires at another enemy tank (friendly fire).
  armataAllyTarget(e) {
    const allies = this.enemies.filter((o) => o.alive && o !== e);
    if (!allies.length) return null;
    const er = Math.round(e.y / TILE), ec = Math.round(e.x / TILE);
    for (const o of allies) {
      const or = Math.round(o.y / TILE), oc = Math.round(o.x / TILE);
      if (or !== er && oc !== ec) continue;
      let clear = true;
      if (or === er) {
        const a = Math.min(oc, ec), b = Math.max(oc, ec);
        for (let c = a + 1; c < b; c++) {
          if (SOLID_BULLET.has(this.grid[er][c])) { clear = false; break; }
        }
      } else {
        const a = Math.min(or, er), b = Math.max(or, er);
        for (let r = a + 1; r < b; r++) {
          if (SOLID_BULLET.has(this.grid[r][ec])) { clear = false; break; }
        }
      }
      if (clear) return o;
    }
    return allies[Math.floor(this.rng() * allies.length)];
  }

  armataShootsAlly(e) {
    if (e.type !== "armata" || this.rng() >= 0.32) return false;
    const target = this.armataAllyTarget(e);
    if (!target) return false;
    const dx = target.x - e.x, dy = target.y - e.y;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return false;
    e.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
    this.fire(e, { friendlyFire: true });
    return true;
  }

  updateBullets(dt) {
    for (const b of this.bullets) {
      if (b.dead) continue;
      b.px = b.x;
      b.py = b.y;
      const [dx, dy] = DIRS[b.dir];
      b.x += dx * b.speed * dt;
      b.y += dy * b.speed * dt;
      if (b.x < 0 || b.y < 0 || b.x + BULLET > FIELD_W || b.y + BULLET > FIELD_H) {
        b.dead = true;
        continue;
      }
      if (this.bulletTileHit(b)) {
        b.dead = true;
        continue;
      }
      if (b.red) {
        // The red shell kills any enemy in one hit and passes straight through it.
        for (const e of this.enemies.slice()) {
          if (e.alive && hits(b.x, b.y, BULLET, e.x, e.y, TANK)) this.killEnemy(e);
        }
        continue;
      }
      const target = this.bulletTankHit(b);
      if (target) {
        b.dead = true;
        this.damageTank(target);
      }
    }
    // Opposing shells that meet cancel each other out (swept boxes so fast bullets
    // cannot pass through each other between frames).
    for (let i = 0; i < this.bullets.length; i++) {
      const a = this.bullets[i];
      if (a.dead) continue;
      for (let j = i + 1; j < this.bullets.length; j++) {
        const b = this.bullets[j];
        if (b.dead || a.owner.team === b.owner.team) continue;
        if (!this.bulletsClash(a, b)) continue;
        const hx = (a.x + b.x) / 2, hy = (a.y + b.y) / 2;
        if (a.red && b.red) {
          a.dead = true;
          b.dead = true;
        } else if (a.red) {
          // A red shell destroys opposing shells without being stopped by them.
          b.dead = true;
          this.emit("hit", { x: hx, y: hy, material: "steel" });
          continue;
        } else if (b.red) {
          a.dead = true;
        } else {
          a.dead = true;
          b.dead = true;
        }
        this.emit("hit", { x: hx, y: hy, material: "steel" });
        break;
      }
    }
    this.bullets = this.bullets.filter((b) => !b.dead);
  }

  bulletsClash(a, b) {
    const ax0 = Math.min(a.px ?? a.x, a.x);
    const ax1 = Math.max(a.px ?? a.x, a.x) + BULLET;
    const ay0 = Math.min(a.py ?? a.y, a.y);
    const ay1 = Math.max(a.py ?? a.y, a.y) + BULLET;
    const bx0 = Math.min(b.px ?? b.x, b.x);
    const bx1 = Math.max(b.px ?? b.x, b.x) + BULLET;
    const by0 = Math.min(b.py ?? b.y, b.y);
    const by1 = Math.max(b.py ?? b.y, b.y) + BULLET;
    return ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0;
  }

  bulletTileHit(b) {
    const c0 = Math.floor(b.x / TILE), c1 = Math.floor((b.x + BULLET - 0.001) / TILE);
    const r0 = Math.floor(b.y / TILE), r1 = Math.floor((b.y + BULLET - 0.001) / TILE);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (r < 0 || c < 0 || r >= ROWS || c >= GRID) continue;
        const ch = this.grid[r][c];
        const x = b.x, y = b.y;
        if (b.red) {
          // Red shell (star 3+): tears through bushes, bricks and enemies; concrete stops
          // it until star 4, which passes through and destroys concrete too.
          if (ch === "T") {
            this.grid[r][c] = ".";
            this.resetAllyNavigation();
            this.emit("hit", { x, y, material: "bush" });
          } else if (ch === "B") {
            this.grid[r][c] = ".";
            this.resetAllyNavigation();
            this.emit("hit", { x, y, material: "brick" });
          } else if (ch === "S") {
            if (b.breakSteel) {
              this.grid[r][c] = ".";
              this.resetAllyNavigation();
              this.emit("hit", { x, y, material: "steel", broke: true });
            } else {
              this.emit("hit", { x, y, material: "steel", broke: false });
              return true;
            }
          } else if (ch === "E") {
            return true; // never harms or passes through the eagle
          }
          continue;
        }
        if (!SOLID_BULLET.has(ch)) continue;
        if (ch === "B") {
          this.grid[r][c] = ".";
          this.resetAllyNavigation();
          this.emit("hit", { x, y, material: "brick" });
        } else if (ch === "S") {
          this.emit("hit", { x, y, material: "steel", broke: false });
        } else if (ch === "E" && b.owner.team === "enemy") {
          this.eagleDestroyed();
        }
        return true;
      }
    }
    return false;
  }

  bulletTankHit(b) {
    if (b.friendlyFire) {
      const ally = this.enemies.find((e) => e.alive && e !== b.owner && hits(b.x, b.y, BULLET, e.x, e.y, TANK));
      if (ally) return ally;
    }
    const targets = b.owner.team === "player" ? this.enemies : this.alivePlayers();
    return targets.find((t) => t.alive && hits(b.x, b.y, BULLET, t.x, t.y, TANK)) || null;
  }

  damageTank(t) {
    if (t.team === "player") {
      if (t.shield <= 0) this.killPlayer(t);
      else this.emit("hit", { x: t.x, y: t.y, material: "steel" });
      return;
    }
    t.hp -= 1;
    t.flash = 0.1;
    if (t.hp <= 0) {
      this.killEnemy(t);
    } else {
      this.emit("hit", { x: t.x, y: t.y, material: "steel" });
    }
  }

  killEnemy(e) {
    e.alive = false;
    this.enemies = this.enemies.filter((x) => x.alive);
    this.score += POINTS[e.type];
    this.killed += 1;
    this.totalKills += 1;
    if (this.remainingByType && this.remainingByType[e.type] > 0) this.remainingByType[e.type] -= 1;
    this.emit("explode", { x: e.x + TANK / 2, y: e.y + TANK / 2, size: "tank", kind: e.type });
    if (this.playMode === "custom") {
      // Custom maps roll a bonus on every kill using the map's own drop percentages.
      const type = this.rollCustomBonusDrop();
      if (type) this.spawnPowerup(type);
    } else if (e.drop) {
      this.spawnPowerup();
    }
  }

  killPlayer(t) {
    t.alive = false;
    t.star = 0;
    this.bullets = this.bullets.filter((b) => b.owner !== t);
    this.emit("explode", { x: t.x + TANK / 2, y: t.y + TANK / 2, size: "tank", kind: t.type });
    if (t === this.ally) {
      this.lives2 -= 1;
      t.respawnTimer = 1.2;
      // If the human partner is already out of lives too, the run is over.
      if (!this.player.alive && this.lives <= 0 && this.lives2 <= 0 && this.state === "play") {
        this.state = "dead";
        this.timer = 1.2;
      }
      return;
    }
    this.lives -= 1;
    this.state = "dead";
    this.timer = 1.2;
  }

  eagleDestroyed() {
    if (this.state === "basedestroy" || this.state === "gameover") return;
    this.baseDestroyed = true;
    this.bullets = [];
    this.state = "basedestroy";
    this.timer = BASE_FALL_TIME;
    this.emit("baseDestroyed", { x: EAGLE.col * TILE + TILE / 2, y: EAGLE.row * TILE + TILE / 2 });
  }

  spawnEnemies(dt) {
    if (this.spawned >= (this.stageEnemyTotal ?? TOTAL_ENEMIES)) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0 || this.enemies.length >= MAX_ON_FIELD) return;
    const sp = ENEMY_SPAWNS[this.spawnIndex % ENEMY_SPAWNS.length];
    this.spawnIndex += 1;
    const x = sp.col * TILE, y = sp.row * TILE;
    if (this.blockedTank(null, x, y)) {
      this.spawnTimer = 0.2;
      return;
    }
    const type = this.enemyRoster[this.spawned] || this.pickType();
    this.spawned += 1;
    this.enemies.push({
      type, team: "enemy", x, y, dir: 2, hp: HP[type], alive: true, moveTimer: 0,
      cooldown: 1 + this.rng() * 1.5, turn: 0.5, flash: 0, drop: DROP_AT.has(this.spawned),
      slide: 0, slideDir: 0, broken: 0,
      breakTimer: type === "armata" ? 3 + this.rng() * 2 : 0,
    });
    this.spawnTimer = SPAWN_GAP;
  }

  pickType() {
    const stage = Math.min(this.stage, TYPE_MIX.length - 1);
    if (this.rng() < (ARMATA_CHANCE[stage] ?? 0)) return "armata";
    const [basicMax, fastMax] = TYPE_MIX[stage];
    const r = this.rng();
    if (r < basicMax) return "basic";
    return r < fastMax ? "fast" : "armor";
  }

  // Picks the next available configured bonus spawn place (rotating through the map's marked
  // tiles). Marked tiles must be empty/ice and free of tanks and existing bonuses.
  pickConfiguredBonusSpawn() {
    const spawns = this.customBonusSpawns;
    if (!spawns.length) return null;
    for (let i = 0; i < spawns.length; i++) {
      const idx = (this.customBonusSpawnCursor + i) % spawns.length;
      const [r, c] = spawns[idx];
      const ch = this.grid[r][c];
      if (ch !== "." && ch !== "I") continue;
      const x = c * TILE, y = r * TILE;
      if (this.allTanks().some((t) => hits(x, y, TILE, t.x, t.y, TANK))) continue;
      if (this.powerups.some((pu) => pu.x === x && pu.y === y)) continue;
      this.customBonusSpawnCursor = (idx + 1) % spawns.length;
      return { x, y };
    }
    return null;
  }

  spawnPowerup(forcedType = null) {
    if (this.playMode === "custom") {
      const marked = this.pickConfiguredBonusSpawn();
      if (marked) {
        const type = forcedType || this.pickPowerupType();
        this.powerups.push({ type, x: marked.x, y: marked.y, ttl: this.powerupTtl });
        return;
      }
    }
    for (let i = 0; i < 200; i++) {
      const r = Math.floor(this.rng() * ROWS), c = Math.floor(this.rng() * GRID);
      if (this.grid[r][c] !== "." && this.grid[r][c] !== "I") continue;
      const x = c * TILE, y = r * TILE;
      if (this.allTanks().some((t) => hits(x, y, TILE, t.x, t.y, TANK))) continue;
      const type = forcedType || this.pickPowerupType();
      this.powerups.push({ type, x, y, ttl: this.powerupTtl });
      return;
    }
  }

  // Rolls one bonus type for a custom-map kill: each bonus has its own percent chance and
  // the remaining percentage (100 - sum) rolls no drop. Returns null on no drop.
  rollCustomBonusDrop() {
    const rates = this.customBonusRates || DEFAULT_BONUS_RATES;
    const roll = this.rng() * 100;
    let acc = 0;
    for (const type of POWER_TYPES) {
      acc += rates[type] || 0;
      if (roll < acc) return type;
    }
    return null;
  }

  pickPowerupType() {
    let total = 0;
    for (const type of POWER_TYPES) total += POWER_WEIGHTS[type] || 1;
    let roll = this.rng() * total;
    for (const type of POWER_TYPES) {
      roll -= POWER_WEIGHTS[type] || 1;
      if (roll < 0) return type;
    }
    return POWER_TYPES[POWER_TYPES.length - 1];
  }

  collectPowerups() {
    const alive = this.alivePlayers();
    if (!alive.length) return;
    this.powerups = this.powerups.filter((pu) => {
      const picker = alive.find((p) => hits(p.x, p.y, TANK, pu.x, pu.y, TILE));
      if (!picker) return true;
      this.applyPowerup(pu.type, picker);
      this.emit("pickup", { kind: pu.type });
      return false;
    });
  }

  applyPowerup(type, picker = this.player) {
    if (type === "star") picker.star = Math.min(STAR_MAX, picker.star + 1);
    else if (type === "helmet") picker.shield = 10;
    else if (type === "clock") this.frozen = 6;
    else if (type === "grenade") {
      for (const e of this.enemies.slice()) this.killEnemy(e);
    } else if (type === "shovel") {
      this.shovelBase();
      this.emit("shovel");
    } else if (type === "life") {
      if (picker === this.ally) this.lives2 += 1;
      else this.lives += 1;
    } else if (type === "frost") {
      this.freezeWater();
      this.emit("frost");
    } else if (type === "melt") {
      this.meltIce();
      this.emit("melt");
    }
  }

  // FROST: every water tile on the stage becomes walkable, slippery ice.
  freezeWater() {
    let changed = false;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < GRID; c++) {
        if (this.grid[r][c] === "W") {
          this.grid[r][c] = "I";
          changed = true;
        }
      }
    }
    if (changed) this.resetAllyNavigation();
  }

  // MELT: every ice tile becomes water. Any tank touching a melted ice tile (including one
  // straddling its edge) falls in and is destroyed, so no tank is left stuck overlapping water.
  meltIce() {
    const melted = new Set();
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < GRID; c++) {
        if (this.grid[r][c] === "I") {
          this.grid[r][c] = "W";
          melted.add(r * GRID + c);
        }
      }
    }
    if (!melted.size) return;
    this.resetAllyNavigation();
    const onMeltedIce = (t) => {
      const c0 = Math.floor(t.x / TILE), c1 = Math.floor((t.x + TANK - 0.001) / TILE);
      const r0 = Math.floor(t.y / TILE), r1 = Math.floor((t.y + TANK - 0.001) / TILE);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (r >= 0 && c >= 0 && r < ROWS && c < GRID && melted.has(r * GRID + c)) return true;
        }
      }
      return false;
    };
    for (const e of this.enemies.slice()) {
      if (e.alive && onMeltedIce(e)) this.killEnemy(e);
    }
    for (const p of this.players()) {
      if (p.alive && onMeltedIce(p)) this.killPlayer(p);
    }
  }

  shovelBase() {
    this.restoreBase();
    for (const [r, c] of BASE_RING) {
      const orig = this.grid[r][c];
      this.shovelTiles.push({ r, c, orig });
      this.grid[r][c] = "S";
    }
    this.resetAllyNavigation();
    this.shovelTimer = 15;
  }

  restoreBase() {
    for (const { r, c, orig } of this.shovelTiles) {
      if (this.grid[r][c] === "S") this.grid[r][c] = orig;
    }
    this.shovelTiles = [];
    this.shovelTimer = 0;
    this.resetAllyNavigation();
  }
}
