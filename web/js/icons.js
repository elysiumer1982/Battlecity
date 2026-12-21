// Custom pixel-style bonus icons shared by the battlefield and the Help screen.
// Each badge is a dark colour-coded tile with a bright symbol: bullet (Star/firepower),
// teal helmet, clock, grenade, shovel, red heart (Life), snowflake (Frost) and flame (Melt).

const POWERUP_BADGE = {
  star: { bg: "#2b2410", border: "#ffd54f" },
  helmet: { bg: "#0d2b33", border: "#4dd0e1" },
  clock: { bg: "#102a43", border: "#90caf9" },
  grenade: { bg: "#1f2a12", border: "#8bc34a" },
  shovel: { bg: "#2a1f1a", border: "#a1887f" },
  life: { bg: "#2f1013", border: "#ef5350" },
  frost: { bg: "#0e2433", border: "#81d4fa" },
  melt: { bg: "#2b1510", border: "#ff7043" },
};

export function drawPowerupBadge(ctx, type, x, y, size) {
  const style = POWERUP_BADGE[type] || POWERUP_BADGE.star;
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  const sz = Math.max(8, Math.round(size));
  ctx.fillStyle = style.bg;
  ctx.fillRect(x0, y0, sz, sz);
  ctx.fillStyle = style.border;
  ctx.fillRect(x0, y0, sz, 1);
  ctx.fillRect(x0, y0 + sz - 1, sz, 1);
  ctx.fillRect(x0, y0, 1, sz);
  ctx.fillRect(x0 + sz - 1, y0, 1, sz);

  const u = sz / 16;
  const R = (color, rx, ry, rw, rh) => {
    ctx.fillStyle = color;
    const px = Math.round(x0 + rx * u);
    const py = Math.round(y0 + ry * u);
    const pw = Math.max(1, Math.round(x0 + (rx + rw) * u) - px);
    const ph = Math.max(1, Math.round(y0 + (ry + rh) * u) - py);
    ctx.fillRect(px, py, pw, ph);
  };

  if (type === "life") {
    // Red heart
    R("#7f1414", 4, 4, 3, 2); R("#7f1414", 9, 4, 3, 2);
    R("#7f1414", 3, 5, 4, 4); R("#7f1414", 9, 5, 4, 4);
    R("#7f1414", 4, 9, 8, 2); R("#7f1414", 5, 11, 6, 2); R("#7f1414", 6, 13, 4, 1);
    R("#ef5350", 4, 5, 3, 2); R("#ef5350", 9, 5, 3, 2);
    R("#ef5350", 3, 6, 10, 3); R("#ef5350", 4, 9, 8, 2);
    R("#ef5350", 5, 11, 6, 2); R("#ef5350", 6, 13, 4, 1);
    R("#ff8a80", 4, 6, 2, 2); R("#ffcdd2", 5, 11, 1, 1);
  } else if (type === "star") {
    // Bullet / firepower upgrade
    R("#6d4c00", 7, 1, 2, 1);
    R("#8a5a00", 6, 2, 4, 1);
    R("#8a5a00", 5, 3, 6, 2);
    R("#ffd54f", 6, 2, 2, 1);
    R("#ffe082", 5, 3, 5, 2);
    R("#f2c94c", 4, 5, 8, 7);
    R("#8a5a00", 3, 5, 1, 7); R("#8a5a00", 12, 5, 1, 7);
    R("#b8900f", 4, 11, 8, 1);
    R("#b8900f", 4, 12, 8, 1);
    R("#6d4c00", 3, 14, 10, 1);
    R("#fff8e1", 6, 5, 2, 5);
    R("#d84315", 4, 9, 8, 1);
  } else if (type === "helmet") {
    // Teal helmet with visor
    R("#00838f", 5, 2, 6, 2);
    R("#4dd0e1", 3, 4, 10, 2);
    R("#4dd0e1", 2, 6, 12, 4);
    R("#26c6da", 2, 10, 12, 2);
    R("#006064", 2, 12, 12, 1);
    R("#102a43", 4, 8, 8, 2);
    R("#80deea", 4, 5, 2, 3);
    R("#e1f5fe", 6, 5, 2, 1);
    R("#b2ebf2", 4, 7, 2, 1);
    R("#00838f", 9, 8, 1, 1);
  } else if (type === "clock") {
    // Clock face with hands
    R("#1565c0", 7, 1, 2, 1);
    R("#90caf9", 6, 2, 4, 1);
    R("#90caf9", 4, 3, 8, 1);
    R("#90caf9", 3, 4, 10, 1);
    R("#90caf9", 2, 5, 12, 6);
    R("#90caf9", 3, 11, 10, 1);
    R("#90caf9", 4, 12, 8, 1);
    R("#90caf9", 6, 13, 4, 1);
    R("#f5fbff", 4, 4, 8, 8);
    R("#e3f2fd", 5, 5, 6, 6);
    R("#102a43", 7, 5, 2, 4);
    R("#102a43", 8, 8, 3, 1);
    R("#102a43", 7, 7, 2, 2);
  } else if (type === "grenade") {
    // Green grenade with fuse and spark
    R("#ffb300", 12, 1, 2, 2);
    R("#ff9800", 11, 0, 1, 1);
    R("#90a4ae", 7, 1, 3, 1);
    R("#607d8b", 7, 2, 3, 2);
    R("#455a64", 8, 3, 4, 1);
    R("#2e7d32", 5, 4, 6, 2);
    R("#1b5e20", 3, 6, 10, 6);
    R("#4caf50", 4, 6, 8, 6);
    R("#2e7d32", 4, 8, 8, 1);
    R("#2e7d32", 4, 10, 8, 1);
    R("#81c784", 5, 7, 2, 2);
    R("#1b5e20", 5, 12, 6, 1);
    R("#1b5e20", 4, 13, 8, 1);
  } else if (type === "shovel") {
    // Shovel with metal blade
    R("#a1887f", 11, 2, 3, 2);
    R("#8d6e63", 10, 4, 2, 2);
    R("#a1887f", 8, 6, 2, 3);
    R("#8d6e63", 6, 9, 2, 2);
    R("#cfd8dc", 4, 10, 6, 2);
    R("#b0bec5", 3, 12, 6, 2);
    R("#78909c", 4, 14, 4, 1);
    R("#ffffff", 5, 11, 1, 2);
    R("#546e7a", 6, 12, 2, 1);
  } else if (type === "frost") {
    // Blue-white snowflake
    R("#ffffff", 7, 2, 2, 12);
    R("#ffffff", 2, 7, 12, 2);
    R("#81d4fa", 4, 4, 2, 2); R("#81d4fa", 10, 4, 2, 2);
    R("#81d4fa", 4, 10, 2, 2); R("#81d4fa", 10, 10, 2, 2);
    R("#81d4fa", 3, 3, 2, 2); R("#81d4fa", 11, 3, 2, 2);
    R("#81d4fa", 3, 11, 2, 2); R("#81d4fa", 11, 11, 2, 2);
    R("#e1f5fe", 7, 1, 2, 2); R("#e1f5fe", 1, 7, 2, 2);
    R("#e1f5fe", 13, 7, 2, 2); R("#e1f5fe", 7, 13, 2, 2);
    R("#4fc3f7", 5, 5, 1, 2); R("#4fc3f7", 10, 5, 1, 2);
    R("#4fc3f7", 5, 9, 1, 2); R("#4fc3f7", 10, 9, 1, 2);
    R("#ffffff", 6, 6, 4, 4);
  } else {
    // Melt: orange flame
    R("#d84315", 7, 2, 2, 2);
    R("#ff7043", 6, 4, 4, 2);
    R("#ff7043", 5, 6, 6, 3);
    R("#ff7043", 4, 8, 8, 4);
    R("#ff9800", 4, 7, 8, 6);
    R("#ffb74d", 5, 9, 6, 4);
    R("#ffe082", 6, 10, 4, 4);
    R("#fff8e1", 7, 11, 2, 2);
    R("#ff7043", 4, 11, 2, 2); R("#ff7043", 10, 10, 2, 3);
  }
}
