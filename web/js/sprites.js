// Pixel-art sprites, 16x16, drawn facing up and rotated at runtime.
// Each row lists the left 8 columns; the right 8 are mirrored, so tanks stay symmetric.
// Letters: . transparent, k outline, B hull, b hull shade, c turret, h hatch/highlight,
// g barrel, m muzzle, x track (replaced by animated T/t), T/t track dark and light.
// Layout: tracks in columns 0-2 and 13-15, hull in 3-12, turret in 5-10, barrel in 7-8.
const TANK_HALF = [
  "......mm",
  ".......g",
  "xxu.kkkg",
  "xxu.BBBg",
  "xxuBBhBg",
  "xxuBBBgg",
  "xxuBBBcc",
  "xxuBBdcc",
  "xxuBBdch",
  "xxuBBdch",
  "xxuBBdcc",
  "xxuBBBcc",
  "xxuBBBBB",
  "xxu.Bbbb",
  "xxu..kkk",
];

// FAST: slim chassis with 2px tracks and a long, thin 2px barrel (rows 0-2).
const FAST_HALF = [
  ".......g",
  ".......g",
  ".......g",
  "xx..kkkg",
  "xx.BBBgg",
  "xx.BBhBg",
  "xx.BBBcc",
  "xx.BBdcc",
  "xx.BBdch",
  "xx.BBdch",
  "xx.BBdcc",
  "xx.BBBcc",
  "xx.BBBBB",
  "xx.BBbbb",
  "xx..kkkk",
];

// ARMOR: heavy 4px tracks, wide blocky turret/armor plates and a short thick 4px barrel.
const ARMOR_HALF = [
  "......mm",
  "......gg",
  "....kkkk",
  "xxxxBBcc",
  "xxxxBccc",
  "xxxxBccc",
  "xxxxBchc",
  "xxxxBchc",
  "xxxxBcdc",
  "xxxxBcdc",
  "xxxxBccc",
  "xxxxBccc",
  "xxxxBBBB",
  "xxxx.Bbb",
  "xxxx..kk",
];

// ARMATA: big red heavy tank with wide 4px tracks, bulky hull and a thick 4px barrel.
const ARMATA_HALF = [
  "......mm",
  "......gg",
  "......gg",
  "..kkkkgg",
  "xxBBBBcc",
  "xxBBBBcc",
  "xxBBBBcd",
  "uuBBBBch",
  "uuBBBBch",
  "uuBBBBcd",
  "uuBBBBcc",
  "uuBBBBcc",
  "uuBBBBBB",
  "xx.BBbbb",
  "xx..kkkk",
];

const EAGLE_HALF = [
  ".......k",
  "......kY",
  ".....kYh",
  "....kYhY",
  "...kYhYY",
  "..kYhYYY",
  ".kYYYYYY",
  "kkYYYYYs",
  "kYYYYYss",
  ".kYYYss.",
  "..kYYs..",
  "..kkkk..",
];

const TANK_PALETTE = {
  player: { k: "#15110a", u: "#5a4708", B: "#f2c94c", b: "#b8900f", c: "#ffe066", d: "#a8790a", h: "#fffbe6", g: "#3d3d3d", m: "#6b6b6b", T: "#6d5a12", t: "#b8900f" },
  ally: { k: "#06131c", u: "#0d3b4a", B: "#29b6f6", b: "#0277bd", c: "#b3e5fc", d: "#01579b", h: "#e1f5fe", g: "#1b3a4a", m: "#3d6577", T: "#0e4b63", t: "#1d7fa6" },
  basic: { k: "#111111", u: "#333333", B: "#a3a3a3", b: "#6e6e6e", c: "#d8d8d8", d: "#555555", h: "#ffffff", g: "#444444", m: "#6b6b6b", T: "#4a4a4a", t: "#7a7a7a" },
  fast: { k: "#111111", u: "#3a3f44", B: "#e4e9ee", b: "#98a3ad", c: "#ffffff", d: "#6b747c", h: "#ffffff", g: "#3f4a52", m: "#6b747c", T: "#5a646c", t: "#8f99a2" },
  armor: { k: "#0f1a0a", u: "#23301a", B: "#6f9a3c", b: "#3f5e22", c: "#a8d46a", d: "#2f4718", h: "#d9f0b0", g: "#2c3d19", m: "#44602f", T: "#35491f", t: "#557a2a" },
  armata: { k: "#220606", u: "#4a0d0d", B: "#c62828", b: "#7f1d1d", c: "#ef5350", d: "#8e1b1b", h: "#ffcdd2", g: "#333333", m: "#666666", T: "#6b1414", t: "#b71c1c" },
};
const DAMAGED_BODY = { armor2: "#557a2a", armor1: "#3d5a20" };
const DAMAGED_TURRET = { armor2: "#6a8f3a", armor1: "#4d6f2a" };
const EAGLE_PALETTE = { k: "#1b1b1b", Y: "#f2c94c", h: "#fff3b0", s: "#a67c12" };
const EAGLE_BROKEN = { k: "#1b1b1b", Y: "#8a8a8a", h: "#b5b5b5", s: "#5c5c5c" };

const SIZE = 16;
const cache = new Map();

function mirror(half) {
  const rows = half.map((row) => {
    if (row.length !== 8) throw new Error(`sprite row must be 8 chars: "${row}"`);
    return row + [...row].reverse().join("");
  });
  while (rows.length < SIZE) rows.push(".".repeat(SIZE));
  return rows;
}

function buildUp(half) {
  return mirror(half).map((row) => [...row]);
}
const TANK_UP = {
  basic: buildUp(TANK_HALF),
  fast: buildUp(FAST_HALF),
  armor: buildUp(ARMOR_HALF),
  armata: buildUp(ARMATA_HALF),
};
const EAGLE_UP = buildUp(EAGLE_HALF);

function rotate(grid, dir) {
  if (dir === 0) return grid;
  const out = Array.from({ length: SIZE }, () => Array(SIZE).fill("."));
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (dir === 1) out[r][c] = grid[SIZE - 1 - c][r];
      else if (dir === 2) out[r][c] = grid[SIZE - 1 - r][SIZE - 1 - c];
      else out[r][c] = grid[c][SIZE - 1 - r];
    }
  }
  return out;
}

function animateTracks(grid, frame) {
  return grid.map((row, r) => row.map((ch) => (ch === "x" ? ((r + frame) % 2 === 0 ? "T" : "t") : ch)));
}

function paint(grid, palette) {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const g = canvas.getContext("2d");
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const ch = grid[r][c];
      if (ch === "." || !palette[ch]) continue;
      g.fillStyle = palette[ch];
      g.fillRect(c, r, 1, 1);
    }
  }
  return canvas;
}

function cached(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

// type: player | ally | basic | fast | armor | armata; hp: remaining hits (armor/armata); star: player upgrade 0-4
export function tankSprite(type, dir, frame = 0, star = 0, hp = 1) {
  const key = `tank|${type}|${dir}|${frame}|${star}|${hp}`;
  return cached(key, () => {
    const palette = { ...TANK_PALETTE[type] };
    if (type === "armor" && hp <= 2) {
      const stage = hp === 2 ? "armor2" : "armor1";
      palette.B = DAMAGED_BODY[stage];
      palette.c = DAMAGED_TURRET[stage];
      palette.b = "#2f4718";
    }
    if (type === "armata" && hp <= 2) {
      palette.B = hp <= 1 ? "#7f1414" : "#a71d1d";
      palette.c = hp <= 1 ? "#b02a2a" : "#d63a3a";
      palette.b = "#5a1414";
    }
    if (type === "player") {
      if (star >= 1) palette.g = "#9e9e9e";
      if (star >= 2) palette.g = "#d0d0d0";
      if (star >= 3) {
        palette.g = "#ffffff";
        palette.m = "#ffffff";
      }
    }
    const shape = type === "fast" || type === "armor" || type === "armata" ? type : "basic";
    const grid = rotate(animateTracks(TANK_UP[shape], frame), dir);
    return paint(grid, palette);
  });
}

// whole: intact eagle; left / right: the two halves after the base is destroyed
export function eagleSprite(part = "whole") {
  return cached(`eagle|${part}`, () => {
    const palette = part === "whole" ? EAGLE_PALETTE : EAGLE_BROKEN;
    const canvas = paint(EAGLE_UP, palette);
    if (part === "whole") return canvas;
    const half = document.createElement("canvas");
    half.width = SIZE;
    half.height = SIZE;
    const g = half.getContext("2d");
    const sx = part === "left" ? 0 : 8;
    g.drawImage(canvas, sx, 0, 8, SIZE, sx, 0, 8, SIZE);
    return half;
  });
}

export const TANK_SIZE = SIZE;
