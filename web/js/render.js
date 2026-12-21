import { TILE, GRID, ROWS, EAGLE } from "./levels.js?v=0.19.0";
import { FIELD_W, FIELD_H, TANK, BULLET, TOTAL_ENEMIES, BASE_FALL_TIME } from "./game.js?v=0.19.0";
import { tankSprite, eagleSprite } from "./sprites.js?v=0.19.0";
import { drawPowerupBadge } from "./icons.js?v=0.19.0";

const OX = 16;
const OY = 16;
export const W = OX + FIELD_W + 32;
export const H = OY + FIELD_H + OY;

const C = {
  brick: "#b5532a", brickDark: "#5e2409", steel: "#aab5c0", steelLight: "#dfe7ef", steelDark: "#5d6873",
  water: "#1f4fa0", waterLight: "#6fa6e8", ice: "#d6f0fb", bush: "#2f8a3c", bushDark: "#174d20",
  hud: "#ffffff", player: "#f2c94c",
};

function text(ctx, str, x, y, color = C.hud, align = "left") {
  ctx.fillStyle = color;
  ctx.font = "8px monospace";
  ctx.textAlign = align;
  ctx.textBaseline = "top";
  ctx.fillText(str, x, y);
}

function drawBrick(ctx, x, y) {
  ctx.fillStyle = C.brick;
  ctx.fillRect(x, y, TILE, TILE);
  ctx.fillStyle = C.brickDark;
  for (const row of [4, 8, 12]) ctx.fillRect(x, y + row, TILE, 1);
  ctx.fillRect(x + 8, y, 1, 4);
  ctx.fillRect(x + 4, y + 4, 1, 4);
  ctx.fillRect(x + 12, y + 4, 1, 4);
  ctx.fillRect(x + 8, y + 8, 1, 4);
  ctx.fillRect(x + 4, y + 12, 1, 4);
  ctx.fillRect(x + 12, y + 12, 1, 4);
}

function drawSteel(ctx, x, y) {
  ctx.fillStyle = C.steel;
  ctx.fillRect(x, y, TILE, TILE);
  ctx.fillStyle = C.steelLight;
  ctx.fillRect(x + 2, y + 2, 5, 2);
  ctx.fillRect(x + 9, y + 9, 5, 2);
  ctx.fillStyle = C.steelDark;
  ctx.fillRect(x, y + TILE - 1, TILE, 1);
  ctx.fillRect(x + TILE - 1, y, 1, TILE);
}

function drawWater(ctx, x, y, t) {
  ctx.fillStyle = C.water;
  ctx.fillRect(x, y, TILE, TILE);
  ctx.fillStyle = C.waterLight;
  const off = Math.floor(t * 4) % 8;
  ctx.fillRect(x + ((2 + off) % 12), y + 4, 4, 1);
  ctx.fillRect(x + ((8 + off) % 12), y + 11, 4, 1);
}

function drawIce(ctx, x, y) {
  ctx.fillStyle = C.ice;
  ctx.fillRect(x, y, TILE, TILE);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x + 3, y + 3, 2, 2);
  ctx.fillRect(x + 10, y + 9, 2, 2);
}

function drawBush(ctx, x, y) {
  ctx.fillStyle = C.bush;
  ctx.fillRect(x, y, TILE, TILE);
  ctx.fillStyle = C.bushDark;
  ctx.fillRect(x + 3, y + 3, 3, 3);
  ctx.fillRect(x + 9, y + 7, 3, 3);
  ctx.fillRect(x + 4, y + 11, 3, 2);
}

function drawBase(ctx, game) {
  const x = EAGLE.col * TILE, y = EAGLE.row * TILE;
  if (!game.baseDestroyed) {
    ctx.drawImage(eagleSprite("whole"), x, y);
    return;
  }
  const fall = game.state === "basedestroy" ? Math.min(1, (BASE_FALL_TIME - game.timer) / BASE_FALL_TIME) : 1;
  for (const [part, dir] of [["left", -1], ["right", 1]]) {
    ctx.save();
    const cx = x + TILE / 2, cy = y + TILE / 2;
    ctx.translate(cx + dir * fall * 6, cy + fall * fall * 40);
    ctx.rotate(dir * fall * 0.6);
    ctx.drawImage(eagleSprite(part), -TILE / 2, -TILE / 2);
    ctx.restore();
  }
}

function drawField(ctx, game, t) {
  const g = game.grid;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < GRID; c++) {
      const ch = g[r][c];
      const x = c * TILE, y = r * TILE;
      if (ch === "B") drawBrick(ctx, x, y);
      else if (ch === "S") drawSteel(ctx, x, y);
      else if (ch === "W") drawWater(ctx, x, y, t);
      else if (ch === "I") drawIce(ctx, x, y);
    }
  }
  drawBase(ctx, game);
  for (const pu of game.powerups) drawPowerup(ctx, pu, t);
  for (const e of game.enemies) {
    const frame = e.moveTimer > 0 ? Math.floor(t * 12) % 2 : 0;
    const hp = e.type === "armor" || e.type === "armata" ? e.hp : 1;
    const sprite = tankSprite(e.type, e.dir, frame, 0, hp);
    const big = e.type === "armata";
    const size = big ? TILE + 4 : TILE;
    const off = big ? 2 : 0;
    if (e.flash > 0) ctx.globalAlpha = 0.6;
    ctx.drawImage(sprite, e.x - off, e.y - off, size, size);
    if (e.flash > 0) ctx.globalAlpha = 1;
    if (big && e.broken > 0) drawArmataSmoke(ctx, e, t);
  }
  for (const tank of game.players()) {
    if (!tank.alive) continue;
    const frame = tank.moveTimer > 0 ? Math.floor(t * 12) % 2 : 0;
    ctx.drawImage(tankSprite(tank.type, tank.dir, frame, tank.star), tank.x, tank.y);
    if (tank.shield > 0) drawShield(ctx, tank, t);
  }
  for (const b of game.bullets) {
    const bx = Math.round(b.x), by = Math.round(b.y);
    if (b.red) {
      ctx.fillStyle = "#ff3b30";
      ctx.fillRect(bx, by, BULLET, BULLET);
      ctx.fillStyle = "#ffb199";
      ctx.fillRect(bx + 1, by + 1, 2, 2);
    } else if (b.friendlyFire) {
      ctx.fillStyle = "#ff9800";
      ctx.fillRect(bx, by, BULLET, BULLET);
      ctx.fillStyle = "#ffe082";
      ctx.fillRect(bx + 1, by + 1, 2, 2);
    } else {
      ctx.fillStyle = C.hud;
      ctx.fillRect(bx, by, BULLET, BULLET);
    }
  }
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < GRID; c++) {
      if (g[r][c] === "T") drawBush(ctx, c * TILE, r * TILE);
    }
  }
}

function drawShield(ctx, p, t) {
  ctx.strokeStyle = "#e0f7fa";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(p.x + TANK / 2, p.y + TANK / 2, 10 + Math.sin(t * 16) * 1, 0, Math.PI * 2);
  ctx.stroke();
}

// Broken-down Armata: rising gray smoke puffs over the stopped tank.
function drawArmataSmoke(ctx, e, t) {
  const cx = e.x + TILE / 2;
  for (let i = 0; i < 5; i++) {
    const phase = (t * 0.9 + i * 0.22) % 1;
    const sx = cx + Math.sin(t * 3.1 + i * 1.7) * 4;
    const sy = e.y + 2 - phase * 15;
    const r = 1.4 + phase * 3.6;
    ctx.globalAlpha = Math.max(0, 0.82 * (1 - phase));
    ctx.fillStyle = i % 2 === 0 ? "#eceff1" : "#90a4ae";
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawPowerup(ctx, pu, t) {
  if (pu.ttl < 3 && Math.floor(t * 6) % 2 === 0) return;
  drawPowerupBadge(ctx, pu.type, pu.x + 1, pu.y + 1, TILE - 2);
}

function drawHud(ctx, game, muted) {
  text(ctx, `SCORE ${String(game.score).padStart(6, "0")}`, 4, 4);
  const remaining = game.remainingEnemies;
  const hy = Math.round((H - 240) / 2);
  const counts = game.remainingByType || { basic: remaining, fast: 0, armor: 0, armata: 0 };
  const icons = {
    basic: tankSprite("basic", 0, 0),
    fast: tankSprite("fast", 0, 0),
    armor: tankSprite("armor", 0, 0),
    armata: tankSprite("armata", 0, 0),
  };
  const order = [];
  for (const type of ["basic", "fast", "armor", "armata"]) {
    for (let i = 0; i < (counts[type] || 0); i++) order.push(type);
  }
  const shown = order.slice(0, 20);
  for (let i = 0; i < shown.length; i++) {
    ctx.drawImage(icons[shown[i]], 227 + (i % 2) * 12, hy + 22 + Math.floor(i / 2) * 11, 10, 10);
  }
  if (order.length > shown.length) text(ctx, `+${order.length - shown.length}`, 227, hy + 22 + 10 * 11, C.hud);
  ctx.drawImage(tankSprite("player", 0, 0, 0), 228, hy + 144, 8, 8);
  text(ctx, `x${Math.max(0, game.lives)}`, 239, hy + 148);
  if (game.ally) {
    ctx.drawImage(tankSprite("ally", 0, 0, 0), 228, hy + 155, 8, 8);
    text(ctx, `x${Math.max(0, game.lives2)}`, 239, hy + 159);
  }
  const total = game.stageEnemyTotal ?? TOTAL_ENEMIES;
  text(ctx, `ST ${game.stage + 1}`, 230, hy + 174);
  text(ctx, `${total - remaining}/${total}`, 230, hy + 184);
  text(ctx, muted ? "M:OFF" : "M:ON", 230, hy + 204);
}

function overlay(ctx, game) {
  const cx = W / 2;
  const cy = H / 2;
  if (game.state === "intro") text(ctx, `STAGE ${game.stage + 1}`, cx, cy - 4, C.hud, "center");
  if (game.state === "stageclear") text(ctx, "STAGE CLEAR", cx, cy - 4, C.hud, "center");
  if (game.state === "gameover") {
    text(ctx, "GAME OVER", cx, cy - 8, "#ef5350", "center");
    text(ctx, "ENTER - RESTART", cx, cy + 4, C.hud, "center");
  }
  if (game.state === "victory") {
    text(ctx, "VICTORY", cx, cy - 12, C.player, "center");
    text(ctx, `SCORE ${game.score}`, cx, cy, C.hud, "center");
    text(ctx, "ENTER - RESTART", cx, cy + 12, C.hud, "center");
  }
}

export function render(ctx, game, t, { paused = false, muted = false, fx = null } = {}) {
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, W, H);
  const [sx, sy] = fx ? fx.offset() : [0, 0];
  ctx.save();
  ctx.translate(OX + sx, OY + sy);
  ctx.fillStyle = "#111111";
  ctx.fillRect(-sx, -sy, FIELD_W, FIELD_H);
  drawField(ctx, game, t);
  if (fx) fx.draw(ctx);
  ctx.restore();
  drawHud(ctx, game, muted);
  overlay(ctx, game);
  if (paused) text(ctx, "PAUSED", W / 2, H / 2 - 4, C.hud, "center");
}
