// Pixel-art sprites, 16x16, drawn facing up and rotated at runtime.
// Each row lists the left 8 columns; the right 8 are mirrored, so tanks stay symmetric.
// Letters: . transparent, k outline, B body, b body shade, h highlight, g barrel,
// G turret accent, x track (replaced by animated T/t), T/t track dark and light.
const TANK_HALF = [
  ".......g",
  ".......g",
  "......kG",
  ".....kBB",
  "...kkBBB",
  "xxxkBBBB",
  "xxxkBhBB",
  "xxxkBBBB",
  "xxxkbBBB",
  "xxxkBBBB",
  "xxxkBBBB",
  "xxxkkkkk",
  "xxx.....",
  "xxx.....",
  "xxx.....",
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
  player: { k: "#15110a", B: "#f2c94c", b: "#b8900f", h: "#fff3b0", g: "#3d3d3d", G: "#e0a800", T: "#3c2f05", t: "#6d5a12" },
  basic: { k: "#111111", B: "#a3a3a3", b: "#6e6e6e", h: "#d8d8d8", g: "#444444", G: "#8a8a8a", T: "#333333", t: "#5a5a5a" },
  fast: { k: "#111111", B: "#e4e9ee", b: "#98a3ad", h: "#ffffff", g: "#3f4a52", G: "#c3ccd4", T: "#3a3f44", t: "#6b747c" },
  armor: { k: "#0f1a0a", B: "#6f9a3c", b: "#3f5e22", h: "#b5d98a", g: "#2c3d19", G: "#557a2a", T: "#23301a", t: "#44602f" },
};
const DAMAGED_BODY = { armor2: "#557a2a", armor1: "#3d5a20" };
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

const TANK_UP = mirror(TANK_HALF).map((row) => [...row]);
const EAGLE_UP = mirror(EAGLE_HALF).map((row) => [...row]);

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

// type: player | basic | fast | armor; hp: remaining hits (armor only); star: player upgrade 0-3
export function tankSprite(type, dir, frame = 0, star = 0, hp = 1) {
  const key = `tank|${type}|${dir}|${frame}|${star}|${hp}`;
  return cached(key, () => {
    const palette = { ...TANK_PALETTE[type] };
    if (type === "armor" && hp <= 2) palette.B = hp === 2 ? DAMAGED_BODY.armor2 : DAMAGED_BODY.armor1;
    if (type === "player") {
      if (star >= 1) palette.g = "#9e9e9e";
      if (star >= 2) palette.g = "#d0d0d0";
      if (star >= 3) palette.g = "#ffffff";
    }
    const grid = rotate(animateTracks(TANK_UP, frame), dir);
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
