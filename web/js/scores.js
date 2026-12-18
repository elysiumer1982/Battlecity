// Scores menu data: loads the leaderboard into the canvas menu and runs login searches.
import { api } from "./api.js?v=0.17.0";

const $ = (id) => document.getElementById(id);
let menuRef = null;
let requestSeq = 0;

function setStatus(text) {
  const el = $("score-msg");
  if (el) el.textContent = text;
}

async function loadScores(query) {
  if (!menuRef) return;
  const seq = ++requestSeq;
  const clean = String(query || "").trim().slice(0, 20);
  menuRef.setScores({ rows: [], query: clean, status: "loading" });
  setStatus(clean ? `Searching scores for ${clean}` : "Loading top scores");
  try {
    const path = clean ? `scores?limit=10&username=${encodeURIComponent(clean)}` : "scores?limit=10";
    const res = await api(path);
    if (seq !== requestSeq) return;
    const rows = Array.isArray(res.scores) ? res.scores : [];
    menuRef.setScores({ rows, query: clean, status: "ready" });
    setStatus(rows.length ? `${rows.length} score${rows.length === 1 ? "" : "s"}` : `No scores found for ${clean || "this search"}`);
  } catch (err) {
    if (seq !== requestSeq) return;
    menuRef.setScores({ rows: [], query: clean, status: "error" });
    setStatus(`Scores unavailable: ${err.message}`);
  }
}

// Called when the menu enters the SCORES line: clears the filter and reloads top scores.
export function openScores() {
  const input = $("score-user");
  if (input) input.value = "";
  return loadScores("");
}

export function refreshScores() {
  const input = $("score-user");
  return loadScores(input ? input.value : "");
}

export function initScores(menu) {
  menuRef = menu;
  const form = $("score-search");
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("score-user");
      loadScores(input ? input.value : "");
    });
  }
  const clear = $("score-clear");
  if (clear) {
    clear.addEventListener("click", () => {
      const input = $("score-user");
      if (input) input.value = "";
      loadScores("");
    });
  }
  const input = $("score-user");
  if (input) {
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        input.blur();
        if (menuRef) menuRef.back();
      }
    });
  }
  menu.setScores({ rows: [], query: "", status: "ready" });
}
