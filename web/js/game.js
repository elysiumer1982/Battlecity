import { TILE, GRID, PLAYER_SPAWN, ALLY_SPAWN, ENEMY_SPAWNS, BASE_RING, EAGLE, LEVELS, parseLevel } from "./levels.js";

export const FIELD = GRID * TILE;
export const TANK = 15;
export const BULLET = 4;
export const TOTAL_ENEMIES = 20;
export const POWER_TYPES = ["star", "helmet", "clock", "grenade", "shovel"];

const MAX_ON_FIELD = 4;
const SPAWN_GAP = 1.6;
export const BASE_FALL_TIME = 2.6;
// Seconds a tank keeps gliding after it leaves an ice tile or stops steering on ice.
const ICE_SLIDE = 0.32;
const SPEED = { player: 48, ally: 44, basic: 26, fast: 58, armor: 26 };
const HP = { basic: 1, fast: 1, armor: 4 };
const POINTS = { basic: 100, fast: 200, armor: 400 };
const BULLET_SPEED = { player: 120, ally: 120, basic: 80, fast: 100, armor: 80 };
// cumulative odds for basic / fast; the rest are armor. Stage 1 is mostly basic tanks.
const TYPE_MIX = [[0.7, 0.9], [0.5, 0.8], [0.4, 0.7]];
// the 4th, 11th and 18th enemies carry a power-up
const DROP_AT = new Set([4, 11, 18]);

// Facts shown on the help screen, kept next to the values they describe.
export const HELP = {
  powerups: [
    { kind: "star", glyph: "S", name: "STAR", text: "CANNON UP, 3 BREAKS STEEL" },
    { kind: "helmet", glyph: "H", name: "HELMET", text: "SHIELD FOR 10 SECONDS" },
    { kind: "clock", glyph: "C", name: "CLOCK", text: "FREEZES ENEMIES FOR 6s" },
    { kind: "grenade", glyph: "G", name: "GRENADE", text: "DESTROYS EVERY ENEMY" },
    { kind: "shovel", glyph: "K", name: "SHOVEL", text: "BASE WALL TURNS TO STEEL" },
  ],
  enemies: [
    { kind: "basic", name: "BASIC", text: "SLOW, 1 HIT, 100 PTS" },
    { kind: "fast", name: "FAST", text: "QUICK, 1 HIT, 200 PTS" },
    { kind: "armor", name: "ARMOR", text: `${HP.armor} HITS, ${POINTS.armor} PTS` },
  ],
};
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const SOLID_TANK = new Set(["B", "S", "W", "E"]);
const SOLID_BULLET = new Set(["B", "S", "E"]);

function hits(x1, y1, s1, x2, y2, s2) {
  return x1 < x2 + s2 && x1 + s1 > x2 && y1 < y2 + s2 && y1 + s1 > y2;
}

export class Game {
  constructor(levels = LEVELS, rng = Math.random) {
    this.levels = levels;
    this.rng = rng;
    this.mode = "solo";
    this.events = [];
    this.reset();
  }

  // "solo" or "coop" (the second tank is driven by the AI ally).
  start(mode = "solo") {
    this.mode = mode === "coop" ? "coop" : "solo";
    this.reset();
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
    this.runId = (this.runId || 0) + 1;
    this.startStage(0);
  }

  startStage(index) {
    this.stage = index;
    this.grid = parseLevel(this.levels[index], index);
    this.bullets = [];
    this.enemies = [];
    this.powerups = [];
    this.spawned = 0;
    this.killed = 0;
    this.spawnTimer = 0.6;
    this.spawnIndex = 0;
    this.frozen = 0;
    this.shovelTimer = 0;
    this.shovelTiles = [];
    this.baseDestroyed = false;
    this.playerMoving = false;
    this.player = this.makePlayer("player", PLAYER_SPAWN);
    this.ally = this.mode === "coop" ? this.makePlayer("ally", ALLY_SPAWN) : null;
    this.state = "intro";
    this.timer = 2.0;
    this.emit("stagestart", { stage: index });
  }

  makePlayer(type = "player", spawn = PLAYER_SPAWN) {
    return {
      type, team: "player",
      x: spawn.col * TILE, y: spawn.row * TILE,
      dir: 0, star: 0, shield: 0, alive: true, cooldown: 0, moveTimer: 0, hp: 1,
      think: 0, stuck: 0, detour: 0, detourDir: 0, respawnTimer: 0, slide: 0, slideDir: 0,
    };
  }

  players() {
    return this.ally ? [this.player, this.ally] : [this.player];
  }

  alivePlayers() {
    return this.players().filter((p) => p.alive);
  }

  get remainingEnemies() {
    return TOTAL_ENEMIES - this.killed;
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
        if (this.stage + 1 < this.levels.length) this.startStage(this.stage + 1);
        else this.state = "victory";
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
    this.updatePlayer(dt, input);
    if (this.ally) {
      this.updateAlly(dt);
      if (!this.ally.alive) this.tickAllyRespawn(dt);
    }
    this.updateEnemies(dt);
    this.updateBullets(dt);
    this.spawnEnemies(dt);
    this.collectPowerups();
    if (this.state === "play" && this.killed >= TOTAL_ENEMIES) {
      this.state = "stageclear";
      this.timer = 2.0;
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

  // The co-op partner: chase the closest enemy, line up on an axis, fire. It backs
  // off the eagle when the field is clear and sidesteps when a wall blocks the path.
  updateAlly(dt) {
    const a = this.ally;
    if (!a.alive) return;
    if (a.cooldown > 0) a.cooldown -= dt;
    if (a.detour > 0) a.detour -= dt;

    const target = this.closestEnemy(a);
    a.think -= dt;
    if (a.think <= 0 || !target) a.think = 0.15;

    if (a.detour > 0) {
      a.dir = a.detourDir;
    } else if (target) {
      const dx = target.x - a.x;
      const dy = target.y - a.y;
      if (Math.abs(dy) < TILE * 0.6) a.dir = dx > 0 ? 1 : 3;
      else if (Math.abs(dx) < TILE * 0.6) a.dir = dy > 0 ? 2 : 0;
      else a.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
    } else {
      // No enemies on the field: sit next to the eagle instead of wandering off.
      const bx = EAGLE.col * TILE, by = EAGLE.row * TILE;
      if (Math.abs(a.x - bx) > TILE * 1.5) a.dir = a.x > bx ? 3 : 1;
      else if (Math.abs(a.y - by) > TILE * 1.5) a.dir = a.y > by ? 0 : 2;
    }

    const moved = this.driveTank(a, a.dir, dt);
    if (!moved && !target) a.dir = (a.dir + 1 + Math.floor(this.rng() * 3)) % 4;
    if (!moved && target) {
      a.stuck += dt;
      if (a.stuck > 0.25) {
        a.detour = 0.6;
        a.detourDir = (a.dir + (this.rng() < 0.5 ? 1 : 3)) % 4;
        a.stuck = 0;
      }
    } else {
      a.stuck = 0;
    }

    if (a.cooldown <= 0 && target && this.linedUp(a, target) && this.fire(a)) a.cooldown = 0.5;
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

  linedUp(t, e) {
    if (t.dir === 0) return Math.abs(t.x - e.x) < 10 && e.y < t.y;
    if (t.dir === 2) return Math.abs(t.x - e.x) < 10 && e.y > t.y;
    if (t.dir === 1) return Math.abs(t.y - e.y) < 10 && e.x > t.x;
    return Math.abs(t.y - e.y) < 10 && e.x < t.x;
  }

  respawnPlayers() {
    const p = this.tryRespawn(this.player, PLAYER_SPAWN, "lives");
    const a = this.ally ? this.tryRespawn(this.ally, ALLY_SPAWN, "lives2") : false;
    if (p || a) {
      this.state = "play";
      return;
    }
    if (this.lives <= 0 && (!this.ally || this.lives2 <= 0)) {
      this.state = "gameover";
      return;
    }
    this.timer = 0.3; // the spawn tile is still blocked, try again shortly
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
    return true;
  }

  tickAllyRespawn(dt) {
    const a = this.ally;
    if (a.respawnTimer <= 0) return;
    a.respawnTimer -= dt;
    if (a.respawnTimer <= 0) {
      a.respawnTimer = 0;
      if (!this.tryRespawn(a, ALLY_SPAWN, "lives2")) a.respawnTimer = 0.3;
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
        if (r < 0 || c < 0 || r >= GRID || c >= GRID) return true;
        if (solid.has(this.grid[r][c])) return true;
      }
    }
    return false;
  }

  blockedTank(self, x, y) {
    if (x < 0 || y < 0 || x + TANK > FIELD || y + TANK > FIELD) return true;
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
    return r >= 0 && c >= 0 && r < GRID && c < GRID && this.grid[r][c] === "I";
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

  fire(t) {
    const max = t.team === "player" && t.star >= 2 ? 2 : 1;
    if (this.activeBullets(t) >= max) return false;
    const [dx, dy] = DIRS[t.dir];
    const cx = t.x + TANK / 2 - BULLET / 2;
    const cy = t.y + TANK / 2 - BULLET / 2;
    this.bullets.push({
      x: cx + dx * (TANK / 2), y: cy + dy * (TANK / 2), dir: t.dir, owner: t,
      speed: BULLET_SPEED[t.type] || BULLET_SPEED.player,
      power: t.team === "player" && t.star >= 3, dead: false,
    });
    this.emit("shot", { owner: t.type });
    return true;
  }

  updateEnemies(dt) {
    for (const e of this.enemies) {
      if (e.moveTimer > 0) e.moveTimer -= dt;
      if (e.flash > 0) e.flash -= dt;
    }
    if (this.frozen > 0) return;
    for (const e of this.enemies) {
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
        this.fire(e);
        e.cooldown = 1.2 + this.rng() * 1.6;
      }
    }
  }

  updateBullets(dt) {
    for (const b of this.bullets) {
      if (b.dead) continue;
      b.px = b.x;
      b.py = b.y;
      const [dx, dy] = DIRS[b.dir];
      b.x += dx * b.speed * dt;
      b.y += dy * b.speed * dt;
      if (b.x < 0 || b.y < 0 || b.x + BULLET > FIELD || b.y + BULLET > FIELD) {
        b.dead = true;
        continue;
      }
      if (this.bulletTileHit(b)) {
        b.dead = true;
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
        a.dead = true;
        b.dead = true;
        this.emit("hit", { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, material: "steel" });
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
        const ch = this.grid[r][c];
        if (!SOLID_BULLET.has(ch)) continue;
        const x = b.x, y = b.y;
        if (ch === "B") {
          this.grid[r][c] = ".";
          this.emit("hit", { x, y, material: "brick" });
        } else if (ch === "S") {
          if (b.power) this.grid[r][c] = ".";
          this.emit("hit", { x, y, material: "steel", broke: b.power });
        } else if (ch === "E" && b.owner.team === "enemy") {
          this.eagleDestroyed();
        }
        return true;
      }
    }
    return false;
  }

  bulletTankHit(b) {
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
    this.emit("explode", { x: e.x + TANK / 2, y: e.y + TANK / 2, size: "tank", kind: e.type });
    if (e.drop) this.spawnPowerup();
  }

  killPlayer(t) {
    t.alive = false;
    t.star = 0;
    this.bullets = this.bullets.filter((b) => b.owner !== t);
    this.emit("explode", { x: t.x + TANK / 2, y: t.y + TANK / 2, size: "tank", kind: t.type });
    if (t === this.ally) {
      this.lives2 -= 1;
      t.respawnTimer = 1.2;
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
    if (this.spawned >= TOTAL_ENEMIES) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0 || this.enemies.length >= MAX_ON_FIELD) return;
    const sp = ENEMY_SPAWNS[this.spawnIndex % ENEMY_SPAWNS.length];
    this.spawnIndex += 1;
    const x = sp.col * TILE, y = sp.row * TILE;
    if (this.blockedTank(null, x, y)) {
      this.spawnTimer = 0.2;
      return;
    }
    this.spawned += 1;
    const type = this.pickType();
    this.enemies.push({
      type, team: "enemy", x, y, dir: 2, hp: HP[type], alive: true, moveTimer: 0,
      cooldown: 1 + this.rng() * 1.5, turn: 0.5, flash: 0, drop: DROP_AT.has(this.spawned),
      slide: 0, slideDir: 0,
    });
    this.spawnTimer = SPAWN_GAP;
  }

  pickType() {
    const [basicMax, fastMax] = TYPE_MIX[Math.min(this.stage, TYPE_MIX.length - 1)];
    const r = this.rng();
    if (r < basicMax) return "basic";
    return r < fastMax ? "fast" : "armor";
  }

  spawnPowerup() {
    for (let i = 0; i < 200; i++) {
      const r = Math.floor(this.rng() * GRID), c = Math.floor(this.rng() * GRID);
      if (this.grid[r][c] !== "." && this.grid[r][c] !== "I") continue;
      const x = c * TILE, y = r * TILE;
      if (this.allTanks().some((t) => hits(x, y, TILE, t.x, t.y, TANK))) continue;
      const type = POWER_TYPES[Math.floor(this.rng() * POWER_TYPES.length)];
      this.powerups.push({ type, x, y, ttl: 12 });
      return;
    }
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
    if (type === "star") picker.star = Math.min(3, picker.star + 1);
    else if (type === "helmet") picker.shield = 10;
    else if (type === "clock") this.frozen = 6;
    else if (type === "grenade") {
      for (const e of this.enemies.slice()) this.killEnemy(e);
    } else if (type === "shovel") {
      this.shovelBase();
      this.emit("shovel");
    }
  }

  shovelBase() {
    this.restoreBase();
    for (const [r, c] of BASE_RING) {
      const orig = this.grid[r][c];
      this.shovelTiles.push({ r, c, orig });
      this.grid[r][c] = "S";
    }
    this.shovelTimer = 15;
  }

  restoreBase() {
    for (const { r, c, orig } of this.shovelTiles) {
      if (this.grid[r][c] === "S") this.grid[r][c] = orig;
    }
    this.shovelTiles = [];
    this.shovelTimer = 0;
  }
}
