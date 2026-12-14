import { TILE, GRID } from "./levels.js";
import { FIELD, TANK, BULLET, TOTAL_ENEMIES } from "./game.js";

export const W = 256;
export const H = 240;
const OX = 16;
const OY = 16;

const C = {
  brick: "#b5532a", brickDark: "#5e2409", steel: "#aab5c0", steelLight: "#dfe7ef", steelDark: "#5d6873",
  water: "#1f4fa0", waterLight: "#6fa6e8", ice: "#d6f0fb", bush: "#2f8a3c", bushDark: "#174d20",
  player: "#f2c94c", playerDark: "#8a6a12", basic: "#9b9b9b", fast: "#e6e6e6", armor: "#5f8f3a",
  eagle: "#f2c94c", hud: "#ffffff",
};
const POWER_STYLE = {
  star: ["#ffd54f", "S"], helmet: ["#4dd0e1", "H"], clock: ["#ffffff", "C"],
  grenade: ["#ef5350", "G"], shovel: ["#8d6e63", "K"],
};
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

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

function drawEagle(ctx, x, y, alive) {
  ctx.fillStyle = alive ? C.eagle : "#6b6b6b";
  ctx.beginPath();
  ctx.moveTo(x + 8, y + 1);
  ctx.lineTo(x + 15, y + 8);
  ctx.lineTo(x + 12, y + 15);
  ctx.lineTo(x + 8, y + 11);
  ctx.lineTo(x + 4, y + 15);
  ctx.lineTo(x + 1, y + 8);
  ctx.closePath();
  ctx.fill();
}

function drawTank(ctx, x, y, dir, body, track) {
  ctx.fillStyle = track;
  ctx.fillRect(x, y, 3, TANK);
  ctx.fillRect(x + TANK - 3, y, 3, TANK);
  ctx.fillStyle = body;
  ctx.fillRect(x + 3, y + 2, TANK - 6, TANK - 4);
  ctx.fillStyle = track;
  ctx.fillRect(x + 6, y + 6, 3, 3);
  const [dx, dy] = DIRS[dir];
  const bx = x + TANK / 2 - 1.5 + dx * 7;
  const by = y + TANK / 2 - 1.5 + dy * 7;
  ctx.fillStyle = body;
  ctx.fillRect(bx, by, 3, 3);
}

function drawPowerup(ctx, pu, t) {
  if (pu.ttl < 3 && Math.floor(t * 6) % 2 === 0) return;
  const [color, glyph] = POWER_STYLE[pu.type];
  ctx.fillStyle = color;
  ctx.fillRect(pu.x + 1, pu.y + 1, TILE - 2, TILE - 2);
  text(ctx, glyph, pu.x + 8, pu.y + 4, "#102a43", "center");
}

function drawField(ctx, game, t) {
  const g = game.grid;
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      const ch = g[r][c];
      const x = c * TILE, y = r * TILE;
      if (ch === "B") drawBrick(ctx, x, y);
      else if (ch === "S") drawSteel(ctx, x, y);
      else if (ch === "W") drawWater(ctx, x, y, t);
      else if (ch === "I") drawIce(ctx, x, y);
      else if (ch === "E") drawEagle(ctx, x, y, true);
    }
  }
  for (const pu of game.powerups) drawPowerup(ctx, pu, t);
  for (const e of game.enemies) {
    const color = e.flash > 0 ? "#ffffff" : C[e.type];
    drawTank(ctx, e.x, e.y, e.dir, color, "#4a4a4a");
  }
  const p = game.player;
  if (p.alive) {
    drawTank(ctx, p.x, p.y, p.dir, p.star >= 3 ? "#ffe082" : C.player, C.playerDark);
    if (p.shield > 0 && Math.floor(t * 10) % 2 === 0) {
      ctx.strokeStyle = "#e0f7fa";
      ctx.strokeRect(p.x - 1.5, p.y - 1.5, TANK + 3, TANK + 3);
    }
  }
  ctx.fillStyle = C.hud;
  for (const b of game.bullets) ctx.fillRect(b.x, b.y, BULLET, BULLET);
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      if (g[r][c] === "T") drawBush(ctx, c * TILE, r * TILE);
    }
  }
}

function drawHud(ctx, game) {
  text(ctx, `SCORE ${String(game.score).padStart(6, "0")}`, 4, 4);
  const remaining = game.remainingEnemies;
  for (let i = 0; i < remaining; i++) {
    ctx.fillStyle = C.basic;
    ctx.fillRect(230 + (i % 2) * 9, 22 + Math.floor(i / 2) * 9, 5, 5);
  }
  ctx.fillStyle = C.player;
  ctx.fillRect(230, 150, 8, 8);
  text(ctx, `x${Math.max(0, game.lives)}`, 240, 150);
  text(ctx, `ST ${game.stage + 1}`, 230, 170);
  text(ctx, `${TOTAL_ENEMIES - remaining}/${TOTAL_ENEMIES}`, 230, 180);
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

export function render(ctx, game, t, paused = false) {
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(OX, OY);
  ctx.fillStyle = "#111111";
  ctx.fillRect(0, 0, FIELD, FIELD);
  drawField(ctx, game, t);
  ctx.restore();
  drawHud(ctx, game);
  overlay(ctx, game);
  if (paused) text(ctx, "PAUSED", W / 2, H / 2 - 4, C.hud, "center");
}
