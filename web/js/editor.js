// Map editor and community maps browser. Users paint a 17x13 map, validate it, upload it
// to POST /api/maps/custom, and load/play maps uploaded by everyone.
import { api, getToken, getUser } from "./api.js?v=0.19.0";
import { APP_VERSION } from "./version.js?v=0.19.0";
import { GRID, ROWS, EAGLE, ENEMY_SPAWNS, PLAYER_SPAWN, ALLY_SPAWN, LEVELS } from "./levels.js?v=0.19.0";
import {
  BONUS_LIFETIME_DEFAULT,
  BONUS_LIFETIME_MAX,
  BONUS_LIFETIME_MIN,
  DEFAULT_BONUS_RATES,
  DEFAULT_ENEMY_COUNTS,
  ENEMY_COUNT_MAX_TOTAL,
  ENEMY_COUNT_MIN_TOTAL,
  ENEMY_TYPES,
  POWER_TYPES,
  normalizeBonusLifetime,
  normalizeBonusRates,
  normalizeBonusSpawns,
  normalizeEnemyCounts,
} from "./game.js?v=0.19.0";

const $ = (id) => document.getElementById(id);
const ALLOWED = /^[.BSWTIE]+$/;
const TILE_NAMES = { ".": "empty", B: "brick", S: "steel", W: "water", T: "bush", I: "ice", E: "eagle" };
const BONUS_LABELS = {
  star: "STAR", helmet: "HELMET", clock: "CLOCK", grenade: "GRENADE",
  shovel: "SHOVEL", life: "LIFE", frost: "FROST", melt: "MELT",
};
const SPAWN_INFO = new Map();
for (const s of ENEMY_SPAWNS) SPAWN_INFO.set(`${s.row},${s.col}`, { marker: "X", cls: "mk-X", name: "enemy spawn" });
SPAWN_INFO.set(`${PLAYER_SPAWN.row},${PLAYER_SPAWN.col}`, { marker: "P", cls: "", name: "player spawn" });
SPAWN_INFO.set(`${ALLY_SPAWN.row},${ALLY_SPAWN.col}`, { marker: "A", cls: "mk-A", name: "ally spawn" });

let menuRef = null;
let onPlayRef = null;
let rows = [];
let brush = ".";
let painting = false;
let paintPointer = null;
let gridBuilt = false;
let communitySeq = 0;
const bonusRateInputs = {};
const bonusSpawns = new Set();
const strokeVisited = new Set();

function spawnKey(r, c) {
  return `${r},${c}`;
}

function updateBonusStatus() {
  const status = $("editor-bonus-status");
  if (!status) return;
  const life = readBonusLifetime();
  const lifeInput = $("editor-bonus-lifetime");
  if (lifeInput) {
    lifeInput.classList.toggle("invalid", Boolean(life.error));
    lifeInput.setAttribute("aria-invalid", life.error ? "true" : "false");
  }
  const { total, invalid } = readBonusRates();
  if (invalid) {
    status.textContent = invalid;
    status.classList.add("error");
    return;
  }
  if (total > 100) {
    status.textContent = `Total ${total}% exceeds 100% by ${total - 100}%`;
    status.classList.add("error");
    return;
  }
  if (life.error) {
    status.textContent = life.error;
    status.classList.add("error");
    return;
  }
  status.classList.remove("error");
  status.textContent = `Total ${total}% drop · ${100 - total}% no drop`;
}

function setBonusRates(raw) {
  const rates = normalizeBonusRates(raw);
  for (const type of POWER_TYPES) {
    const input = bonusRateInputs[type] || $(`editor-bonus-${type}`);
    if (input) input.value = String(rates[type]);
  }
  updateBonusStatus();
}

function readBonusRates() {
  const rates = {};
  let total = 0;
  let invalid = null;
  for (const type of POWER_TYPES) {
    const input = bonusRateInputs[type] || $(`editor-bonus-${type}`);
    const raw = String(input?.value ?? "").trim();
    const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isInteger(n) || n < 0 || n > 100) {
      if (!invalid) invalid = `${BONUS_LABELS[type] || type} % must be a whole number 0-100`;
      rates[type] = 0;
    } else {
      rates[type] = n;
      total += n;
    }
  }
  return { rates, total, invalid };
}

function currentBonusRates() {
  const { rates, total, invalid } = readBonusRates();
  if (invalid) {
    showMsg(`Bonus chances: ${invalid}`, "error");
    return null;
  }
  if (total > 100) {
    showMsg(`Bonus chances total ${total}% exceeds 100%`, "error");
    return null;
  }
  return { ...rates };
}

function setBonusLifetime(raw) {
  const input = $("editor-bonus-lifetime");
  if (input) input.value = String(normalizeBonusLifetime(raw));
  updateBonusStatus();
}

function readBonusLifetime() {
  const input = $("editor-bonus-lifetime");
  const raw = String(input?.value ?? "").trim();
  const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n < BONUS_LIFETIME_MIN || n > BONUS_LIFETIME_MAX) {
    return { value: null, error: `Bonus lifetime must be a whole number ${BONUS_LIFETIME_MIN}-${BONUS_LIFETIME_MAX} seconds` };
  }
  return { value: n, error: null };
}

function currentBonusLifetime() {
  const { value, error } = readBonusLifetime();
  if (error) {
    showMsg(error, "error");
    return null;
  }
  return value;
}

function bonusSpawnsList() {
  return Array.from(bonusSpawns, (key) => key.split(",").map(Number))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

function updateBonusSpawnCount() {
  const el = $("editor-bonus-spawn-count");
  if (el) el.textContent = `Spawn tiles: ${bonusSpawns.size}${bonusSpawns.size ? "" : " (random)"}`;
  const clear = $("editor-spawns-clear");
  if (clear) clear.disabled = bonusSpawns.size === 0;
}

function refreshBonusSpawnCells() {
  if (!gridBuilt) return;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < GRID; c++) updateCell(r, c);
}

function setBonusSpawns(raw) {
  bonusSpawns.clear();
  for (const [r, c] of normalizeBonusSpawns(raw)) bonusSpawns.add(spawnKey(r, c));
  refreshBonusSpawnCells();
  updateBonusSpawnCount();
}

function setEnemyCounts(raw) {
  const counts = normalizeEnemyCounts(raw);
  for (const type of ENEMY_TYPES) {
    const input = $(`editor-enemy-${type}`);
    if (input) input.value = String(counts[type]);
  }
  updateEnemyStatus();
}

function readEnemyCounts() {
  const counts = {};
  let total = 0;
  let invalid = null;
  for (const type of ENEMY_TYPES) {
    const input = $(`editor-enemy-${type}`);
    const raw = String(input?.value ?? "").trim();
    const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isInteger(n) || n < 0 || n > ENEMY_COUNT_MAX_TOTAL) {
      if (!invalid) invalid = `${type.toUpperCase()} enemies must be a whole number 0-${ENEMY_COUNT_MAX_TOTAL}`;
      counts[type] = 0;
    } else {
      counts[type] = n;
      total += n;
    }
  }
  if (!invalid && (total < ENEMY_COUNT_MIN_TOTAL || total > ENEMY_COUNT_MAX_TOTAL)) {
    invalid = `Total enemies must be ${ENEMY_COUNT_MIN_TOTAL}-${ENEMY_COUNT_MAX_TOTAL}`;
  }
  return { counts, total, invalid };
}

function updateEnemyStatus() {
  const status = $("editor-enemies-status");
  if (!status) return;
  const { counts, total, invalid } = readEnemyCounts();
  if (invalid) {
    status.textContent = invalid;
    status.classList.add("error");
    return;
  }
  status.classList.remove("error");
  status.textContent = `Total enemies: ${total} (${ENEMY_TYPES.map((type) => `${counts[type]} ${type}`).join(", ")})`;
}

function currentEnemyCounts() {
  const { counts, invalid } = readEnemyCounts();
  if (invalid) {
    showMsg(`Enemies: ${invalid}`, "error");
    return null;
  }
  return { ...counts };
}

function buildEnemyControls() {
  for (const type of ENEMY_TYPES) {
    const input = $(`editor-enemy-${type}`);
    if (input) input.addEventListener("input", updateEnemyStatus);
  }
  $("editor-enemies-reset")?.addEventListener("click", () => {
    setEnemyCounts(DEFAULT_ENEMY_COUNTS);
    showMsg("Enemies reset to defaults", "ok");
  });
  setEnemyCounts(DEFAULT_ENEMY_COUNTS);
}

function currentBonusSettings() {
  const rates = currentBonusRates();
  if (!rates) return null;
  const lifetime = currentBonusLifetime();
  if (lifetime === null) return null;
  const enemyCounts = currentEnemyCounts();
  if (!enemyCounts) return null;
  return { bonusRates: rates, bonusSpawns: bonusSpawnsList(), bonusLifetime: lifetime, enemyCounts };
}

function buildBonusControls() {
  for (const type of POWER_TYPES) {
    const input = $(`editor-bonus-${type}`);
    if (!input) continue;
    bonusRateInputs[type] = input;
    input.addEventListener("input", updateBonusStatus);
  }
  $("editor-bonus-lifetime")?.addEventListener("input", updateBonusStatus);
  $("editor-bonus-reset")?.addEventListener("click", () => {
    setBonusRates(DEFAULT_BONUS_RATES);
    setBonusLifetime(BONUS_LIFETIME_DEFAULT);
    showMsg("Bonus drop chances and lifetime reset to defaults", "ok");
  });
  $("editor-spawns-clear")?.addEventListener("click", () => {
    bonusSpawns.clear();
    refreshBonusSpawnCells();
    updateBonusSpawnCount();
    showMsg("Bonus spawn tiles cleared — drops use random free tiles", "ok");
  });
  setBonusRates(DEFAULT_BONUS_RATES);
  setBonusLifetime(BONUS_LIFETIME_DEFAULT);
  updateBonusSpawnCount();
}

function emptyMap() {
  const map = Array.from({ length: ROWS }, () => Array(GRID).fill("."));
  map[EAGLE.row][EAGLE.col] = "E";
  return map;
}

function isLocked(r, c) {
  return (r === EAGLE.row && c === EAGLE.col) || SPAWN_INFO.has(`${r},${c}`);
}

function setMap(inputRows) {
  rows = [];
  for (let r = 0; r < ROWS; r++) {
    const s = String((Array.isArray(inputRows) && inputRows[r]) || ".............").slice(0, GRID).padEnd(GRID, ".");
    rows.push(s.split(""));
  }
  rows[EAGLE.row][EAGLE.col] = "E";
  for (const key of SPAWN_INFO.keys()) {
    const [r, c] = key.split(",").map(Number);
    rows[r][c] = ".";
  }
  bonusSpawns.clear();
  updateBonusSpawnCount();
  if (gridBuilt) {
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < GRID; c++) updateCell(r, c);
  }
}

function updateCell(r, c) {
  const gridEl = $("editor-grid");
  if (!gridEl) return;
  const el = gridEl.children[r * GRID + c];
  if (!el) return;
  const ch = rows[r][c];
  const spawn = SPAWN_INFO.get(`${r},${c}`);
  if (r === EAGLE.row && c === EAGLE.col) {
    el.className = "tile t-E";
    el.textContent = "E";
    el.setAttribute("aria-label", `row ${r + 1} col ${c + 1}, eagle, locked`);
  } else if (spawn) {
    el.className = `tile locked-spawn ${spawn.cls}`.trim();
    el.textContent = spawn.marker;
    el.setAttribute("aria-label", `row ${r + 1} col ${c + 1}, ${spawn.name}, locked empty`);
  } else {
    const hasSpawn = bonusSpawns.has(spawnKey(r, c));
    el.className = ch === "." ? "tile" : `tile t-${ch}`;
    if (hasSpawn) el.classList.add("has-bonus-spawn");
    el.textContent = "";
    el.setAttribute("aria-label", `row ${r + 1} col ${c + 1}, ${TILE_NAMES[ch] || ch}${hasSpawn ? ", bonus spawn place" : ""}`);
  }
}

function buildGrid() {
  const gridEl = $("editor-grid");
  if (!gridEl) return;
  gridEl.innerHTML = "";
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < GRID; c++) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "tile";
      el.dataset.r = String(r);
      el.dataset.c = String(c);
      el.setAttribute("role", "gridcell");
      gridEl.append(el);
    }
  }
  gridBuilt = true;
  setMap(LEVELS[0]);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < GRID; c++) updateCell(r, c);

  gridEl.addEventListener("pointerdown", (e) => {
    if (!isEditorOpen()) return;
    const el = e.target.closest(".tile");
    if (!el) return;
    e.preventDefault();
    const r = Number(el.dataset.r), c = Number(el.dataset.c);
    if (e.button === 2) {
      eraseCell(r, c);
      return;
    }
    painting = true;
    paintPointer = e.pointerId;
    strokeVisited.clear();
    paintCell(r, c, brush);
    try { gridEl.setPointerCapture(e.pointerId); } catch {}
  });
  gridEl.addEventListener("pointermove", (e) => {
    if (!painting || e.pointerId !== paintPointer) return;
    e.preventDefault();
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const tile = el && el.closest ? el.closest(".tile") : null;
    if (!tile || !gridEl.contains(tile)) return;
    paintCell(Number(tile.dataset.r), Number(tile.dataset.c), brush);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    gridEl.addEventListener(type, (e) => {
      if (e.pointerId !== paintPointer) return;
      painting = false;
      paintPointer = null;
      strokeVisited.clear();
    });
  }
  gridEl.addEventListener("contextmenu", (e) => e.preventDefault());
}

function paintCell(r, c, ch) {
  if (!rows.length || isLocked(r, c)) return;
  if (ch === "@") {
    const key = spawnKey(r, c);
    if (strokeVisited.has(key)) return;
    strokeVisited.add(key);
    if (rows[r][c] !== "." && rows[r][c] !== "I") return;
    if (bonusSpawns.has(key)) bonusSpawns.delete(key);
    else bonusSpawns.add(key);
    updateCell(r, c);
    updateBonusSpawnCount();
    return;
  }
  if (!TILE_NAMES[ch] || ch === "E") return;
  if (rows[r][c] === ch) return;
  rows[r][c] = ch;
  if (ch !== "." && ch !== "I") bonusSpawns.delete(spawnKey(r, c));
  updateCell(r, c);
  updateBonusSpawnCount();
}

function eraseCell(r, c) {
  if (!rows.length || isLocked(r, c)) return;
  const key = spawnKey(r, c);
  if (bonusSpawns.has(key)) {
    bonusSpawns.delete(key);
    updateCell(r, c);
    updateBonusSpawnCount();
    return;
  }
  paintCell(r, c, ".");
}

function setBrush(ch) {
  if (ch !== "@" && (!TILE_NAMES[ch] || ch === "E")) return;
  brush = ch;
  document.querySelectorAll("#editor-palette [data-paint]").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.paint === ch);
  });
}

function rowsToStrings() {
  return rows.map((r) => r.join(""));
}

function validateRows(inputRows) {
  // Water is treated as passable for reachability because Frost can turn it into ice.
  const errors = [];
  if (!Array.isArray(inputRows) || inputRows.length !== ROWS) return ["map must have 17 rows"];
  const grid = [];
  for (let r = 0; r < ROWS; r++) {
    const row = typeof inputRows[r] === "string" ? inputRows[r] : "";
    if (row.length !== GRID) {
      errors.push(`row ${r} must be 13 characters`);
      grid.push([]);
      continue;
    }
    if (!ALLOWED.test(row)) errors.push(`row ${r} has invalid tile(s)`);
    grid.push(row.split(""));
  }
  if (errors.length) return errors;
  let eagles = 0;
  let nonHard = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < GRID; c++) {
      const ch = grid[r][c];
      if (ch === "E") {
        eagles++;
        if (r !== EAGLE.row || c !== EAGLE.col) errors.push("eagle E must be at row 16 col 6");
      }
      if (ch !== "S" && ch !== "E") nonHard++; // water is passable via Frost -> ice
    }
  }
  if (eagles !== 1) errors.push("exactly one eagle E is required at row 16 col 6");
  const spawns = [...ENEMY_SPAWNS, PLAYER_SPAWN, ALLY_SPAWN];
  for (const s of spawns) {
    if (grid[s.row][s.col] !== ".") errors.push(`spawn row ${s.row} col ${s.col} must be '.'`);
  }
  if (errors.length) return errors;
  const flood = (startR, startC) => {
    const seen = new Set();
    const stack = [[startR, startC]];
    seen.add(startR * GRID + startC);
    let count = 0;
    while (stack.length) {
      const [r, c] = stack.pop();
      count++;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= ROWS || nc >= GRID) continue;
        const idx = nr * GRID + nc;
        if (seen.has(idx)) continue;
        const ch = grid[nr][nc];
        if (ch === "S" || ch === "E") continue;
        seen.add(idx);
        stack.push([nr, nc]);
      }
    }
    return count;
  };
  for (const s of spawns) {
    const reached = flood(s.row, s.col);
    if (reached !== nonHard) {
      errors.push(`from spawn row ${s.row} col ${s.col} only ${reached} of ${nonHard} playable tiles are reachable (walled off area)`);
    }
  }
  let adjacent = false;
  for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nr = EAGLE.row + dr, nc = EAGLE.col + dc;
    if (nr < 0 || nc < 0 || nr >= ROWS || nc >= GRID) continue;
    if (!["S", "E"].includes(grid[nr][nc])) { adjacent = true; break; }
  }
  if (!adjacent) errors.push("eagle is completely sealed by steel; leave at least one reachable tile beside it");
  return errors;
}

function showMsg(text, kind = "") {
  const el = $("editor-msg");
  if (!el) return;
  el.textContent = text || "";
  el.classList.toggle("error", kind === "error");
  el.classList.toggle("ok", kind === "ok");
}

function setAiStatus(text, kind = "") {
  const el = $("editor-ai-status");
  if (!el) return;
  el.textContent = text || "";
  el.classList.toggle("error", kind === "error");
  el.classList.toggle("ok", kind === "ok");
}

function appendAiMessage(role, text, extraClass = "") {
  const log = $("editor-ai-log");
  if (!log) return null;
  const welcome = log.querySelector(".editor-ai-welcome");
  if (welcome) welcome.remove();
  const el = document.createElement("div");
  el.className = `editor-ai-msg ${role}${extraClass ? ` ${extraClass}` : ""}`;
  el.textContent = text;
  log.append(el);
  log.scrollTop = log.scrollHeight;
  return el;
}

async function generateAiMap() {
  const promptInput = $("editor-ai-prompt");
  const description = (promptInput?.value || "").trim();
  if (!description) {
    promptInput?.classList.add("invalid");
    setAiStatus("Describe the map you want first", "error");
    promptInput?.focus();
    return;
  }
  if (description.length > 500) {
    promptInput?.classList.add("invalid");
    setAiStatus("Description must be 500 characters or less", "error");
    promptInput?.focus();
    return;
  }
  promptInput?.classList.remove("invalid");
  const btn = $("editor-ai-generate");
  if (btn) btn.disabled = true;
  appendAiMessage("user", description);
  const pending = appendAiMessage("assistant", "Generating a workable map…", "pending");
  setAiStatus("AI agent is designing your map…");
  const timeout = new Promise((_, reject) => {
    setTimeout(() => reject(new Error("generation timed out — please try again")), 60000);
  });
  try {
    const res = await Promise.race([
      api("maps/custom/generate", { method: "POST", body: { description } }),
      timeout,
    ]);
    const generated = Array.isArray(res.rows) ? res.rows : [];
    const errors = validateRows(generated);
    if (errors.length) throw new Error(`generated map failed validation: ${errors[0]}`);
    const title = (typeof res.title === "string" && res.title.trim() ? res.title.trim() : "AI Generated Map").slice(0, 40);
    const enemyCounts = normalizeEnemyCounts(res.enemyCounts);
    const bonusRates = normalizeBonusRates(res.bonusRates);
    const bonusLifetime = normalizeBonusLifetime(res.bonusLifetime);
    const bonusSpawns = normalizeBonusSpawns(res.bonusSpawns);
    setMap(generated);
    setBonusRates(bonusRates);
    setBonusLifetime(bonusLifetime);
    setEnemyCounts(enemyCounts);
    setBonusSpawns(bonusSpawns);
    const titleInput = $("editor-title");
    if (titleInput) titleInput.value = title;
    const meta = res.meta && typeof res.meta === "object" ? res.meta : {};
    const sourceText = meta.source === "ai"
      ? `Generated by ${meta.provider || "AI"}${meta.model ? ` (${meta.model})` : ""}`
      : "AI unavailable, so a local fallback map was generated";
    const enemyTotal = enemyCounts.basic + enemyCounts.fast + enemyCounts.armor + enemyCounts.armata;
    const spawnText = bonusSpawns.length
      ? `${bonusSpawns.length} bonus spawn place${bonusSpawns.length === 1 ? "" : "s"}`
      : "random bonus spawns";
    const settingsText = `${enemyTotal} enemies (${enemyCounts.basic} basic, ${enemyCounts.fast} fast, ${enemyCounts.armor} armor, ${enemyCounts.armata} armata), bonus lifetime ${bonusLifetime}s, ${spawnText}`;
    const doneText = `${sourceText}. Loaded "${title}" with ${settingsText} — edit it freely and upload only if you want to save it.`;
    if (pending) {
      pending.classList.remove("pending");
      pending.textContent = doneText;
    }
    const log = $("editor-ai-log");
    if (log) log.scrollTop = log.scrollHeight;
    if (promptInput) promptInput.value = "";
    setAiStatus("Map and settings generated and loaded into the editor. Edit them, then upload if you like it.", "ok");
    showMsg(`AI generated map "${title}" loaded with its enemy and bonus settings — edit it and upload if you want to keep it`, "ok");
  } catch (err) {
    const message = err && err.message ? err.message : "unknown error";
    if (pending) {
      pending.classList.remove("pending");
      pending.classList.add("error");
      pending.textContent = `Generation failed: ${message}`;
    }
    const log = $("editor-ai-log");
    if (log) log.scrollTop = log.scrollHeight;
    setAiStatus(`Generation failed: ${message}`, "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function uploadMap() {
  const title = ($("editor-title")?.value || "").trim();
  if (!title) { showMsg("Give your map a title first", "error"); $("editor-title")?.focus(); return; }
  const strings = rowsToStrings();
  const errors = validateRows(strings);
  if (errors.length) { showMsg(`Can't upload: ${errors[0]}`, "error"); return; }
  const settings = currentBonusSettings();
  if (!settings) return;
  const btn = $("editor-upload");
  if (btn) btn.disabled = true;
  showMsg("Uploading…");
  try {
    const res = await api("maps/custom", {
      method: "POST",
      body: {
        title,
        author: ($("editor-author")?.value || "").trim(),
        rows: strings,
        bonusRates: settings.bonusRates,
        bonusSpawns: settings.bonusSpawns,
        bonusLifetime: settings.bonusLifetime,
        enemyCounts: settings.enemyCounts,
      },
    });
    showMsg(`Uploaded "${res.map.title}" by ${res.map.author} — now in Community Maps`, "ok");
    await loadCommunity();
  } catch (err) {
    showMsg(`Upload failed: ${err.message}`, "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function playDraft(players) {
  const strings = rowsToStrings();
  const errors = validateRows(strings);
  if (errors.length) { showMsg(`Can't play: ${errors[0]}`, "error"); return; }
  const settings = currentBonusSettings();
  if (!settings) return;
  if (onPlayRef) onPlayRef(strings, players, settings);
}

async function loadCommunity() {
  const box = $("editor-community");
  if (!box) return;
  const seq = ++communitySeq;
  box.textContent = "Loading…";
  try {
    const res = await api("maps/custom?limit=30");
    if (seq !== communitySeq) return;
    const maps = Array.isArray(res.maps) ? res.maps : [];
    box.innerHTML = "";
    if (!maps.length) {
      const empty = document.createElement("div");
      empty.className = "community-empty";
      empty.textContent = "No uploaded maps yet — be the first!";
      box.append(empty);
      return;
    }
    for (const map of maps) {
      const item = document.createElement("div");
      item.className = "community-item";
      const info = document.createElement("div");
      info.className = "community-info";
      const strong = document.createElement("strong");
      strong.textContent = map.title || "(untitled)";
      const small = document.createElement("small");
      const date = String(map.created_at || "").slice(0, 10);
      small.textContent = `by ${map.author || "guest"}${date ? ` · ${date}` : ""}`;
      info.append(strong, small);
      const btns = document.createElement("div");
      btns.className = "community-btns";
      const loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.textContent = "LOAD";
      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "community-play";
      playBtn.textContent = "PLAY";
      loadBtn.addEventListener("click", () => {
        setMap(map.rows);
        setBonusRates(map.bonusRates);
        setBonusLifetime(map.bonusLifetime);
        setBonusSpawns(map.bonusSpawns);
        setEnemyCounts(map.enemyCounts);
        const titleInput = $("editor-title");
        const authorInput = $("editor-author");
        if (titleInput) titleInput.value = map.title || "";
        if (authorInput && !authorInput.disabled) authorInput.value = map.author || "";
        showMsg(`Loaded "${map.title}" into the editor with its bonus settings`, "ok");
      });
      playBtn.addEventListener("click", () => {
        const mapRows = Array.isArray(map.rows) ? map.rows : [];
        const errors = validateRows(mapRows);
        if (errors.length) { showMsg(`Stored map failed validation: ${errors[0]}`, "error"); return; }
        if (onPlayRef) onPlayRef(mapRows, "solo", {
          bonusRates: normalizeBonusRates(map.bonusRates),
          bonusSpawns: normalizeBonusSpawns(map.bonusSpawns),
          bonusLifetime: normalizeBonusLifetime(map.bonusLifetime),
          enemyCounts: normalizeEnemyCounts(map.enemyCounts),
        });
      });
      btns.append(loadBtn, playBtn);
      if (map.mine === true) {
        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "community-delete";
        deleteBtn.textContent = "DELETE";
        deleteBtn.addEventListener("click", async () => {
          const ok = window.confirm(`Delete "${map.title || "this map"}"? This cannot be undone.`);
          if (!ok) return;
          deleteBtn.disabled = true;
          try {
            await api(`maps/custom?id=${encodeURIComponent(map.id)}`, { method: "DELETE" });
            showMsg(`Deleted "${map.title || "map"}"`, "ok");
            await loadCommunity();
          } catch (err) {
            deleteBtn.disabled = false;
            showMsg(`Delete failed: ${err.message}`, "error");
          }
        });
        btns.append(deleteBtn);
      }
      item.append(info, btns);
      box.append(item);
    }
  } catch (err) {
    if (seq !== communitySeq) return;
    box.innerHTML = "";
    const fail = document.createElement("div");
    fail.className = "community-empty";
    fail.textContent = `Community maps unavailable: ${err.message}`;
    box.append(fail);
  }
}

function updateAuthorHint() {
  const input = $("editor-author");
  if (!input) return;
  const user = getToken() && getUser();
  if (user && user.username) {
    input.value = "";
    input.disabled = true;
    input.placeholder = `signed in as ${user.username}`;
  } else {
    input.disabled = false;
    input.placeholder = "guest";
  }
}

export function isEditorOpen() {
  const modal = $("editor-modal");
  return Boolean(modal && !modal.hidden);
}

export function openEditor() {
  const modal = $("editor-modal");
  if (!modal) return;
  modal.hidden = false;
  const kicker = $("editor-kicker");
  if (kicker) kicker.textContent = `BATTLECITY · COMMUNITY MAPS · APP v${APP_VERSION}`;
  updateAuthorHint();
  loadCommunity();
}

export function closeEditor() {
  const modal = $("editor-modal");
  if (modal) modal.hidden = true;
  painting = false;
  paintPointer = null;
}

export function initEditor({ menu, onPlay } = {}) {
  menuRef = menu;
  onPlayRef = onPlay;
  buildGrid();
  buildEnemyControls();
  buildBonusControls();
  document.querySelectorAll("#editor-palette [data-paint]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setBrush(btn.dataset.paint);
      btn.blur();
    });
  });
  $("editor-close")?.addEventListener("click", () => { if (menuRef) menuRef.back(); });
  $("editor-ai-generate")?.addEventListener("click", generateAiMap);
  $("editor-ai-prompt")?.addEventListener("input", () => {
    if (($("editor-ai-prompt")?.value || "").trim()) $("editor-ai-prompt")?.classList.remove("invalid");
  });
  $("editor-ai-prompt")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      generateAiMap();
    }
  });
  $("editor-upload")?.addEventListener("click", uploadMap);
  $("editor-play-solo")?.addEventListener("click", () => playDraft("solo"));
  $("editor-play-coop")?.addEventListener("click", () => playDraft("coop"));
  $("editor-template")?.addEventListener("click", () => {
    setMap(LEVELS[0]);
    showMsg("Classic template loaded", "ok");
  });
  $("editor-clear")?.addEventListener("click", () => {
    setMap(emptyMap());
    showMsg("Map cleared (eagle and spawns kept)", "ok");
  });
  $("editor-refresh")?.addEventListener("click", () => loadCommunity());
  document.addEventListener("keydown", (e) => {
    if (!isEditorOpen()) return;
    if (e.key !== "Escape") return;
    const target = e.target;
    if (target instanceof HTMLElement && target.closest("input, textarea, select")) return;
    e.preventDefault();
    e.stopPropagation();
    if (menuRef) menuRef.back();
  });
}
