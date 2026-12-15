import { api, getToken, getUser, saveSession, clearSession } from "./api.js";

const $ = (id) => document.getElementById(id);
let savedRun = -1;

function say(text, isError = false) {
  const el = $("msg");
  el.textContent = text;
  el.classList.toggle("error", isError);
}

function showSession() {
  const user = getUser();
  const signedIn = Boolean(getToken() && user);
  $("auth-form").hidden = signedIn;
  $("session").hidden = !signedIn;
  $("who").textContent = signedIn ? `Signed in as ${user.username}` : "";
}

async function loadBoard() {
  const { scores } = await api("scores?limit=10");
  const list = $("scores");
  list.innerHTML = "";
  for (const row of scores) {
    const li = document.createElement("li");
    const who = document.createElement("span");
    who.textContent = row.username;
    const pts = document.createElement("span");
    const modeTag = row.mode === "survival" ? "SV" : "S";
    pts.textContent = `${String(row.score).padStart(6, "0")}  ${modeTag}${row.stage}`;
    li.append(who, pts);
    list.append(li);
  }
  if (!scores.length) {
    const li = document.createElement("li");
    li.textContent = "no scores yet";
    list.append(li);
  }
}

async function authenticate(path) {
  const username = $("username").value.trim();
  const password = $("password").value;
  try {
    const { token, user } = await api(path, { method: "POST", body: { username, password } });
    saveSession(token, user);
    $("password").value = "";
    showSession();
    say(path === "register" ? "Account created" : "Signed in");
    await loadBoard();
  } catch (err) {
    say(err.message, true);
  }
}

// Submits each finished run once: game.runId changes on every restart.
export function checkRun(game) {
  const over = game.state === "gameover" || game.state === "victory";
  if (!over || savedRun === game.runId || !getToken()) return;
  savedRun = game.runId;
  const body = {
    score: game.score,
    stage: game.stage + 1,
    kills: game.totalKills,
    result: game.state === "victory" ? "victory" : "gameover",
    mode: game.playMode === "survival" ? "survival" : "campaign",
  };
  api("scores", { method: "POST", body })
    .then((res) => {
      say(`Score saved, rank #${res.rank}`);
      return loadBoard();
    })
    .catch((err) => say(`Score not saved: ${err.message}`, true));
}

export function initAccount() {
  $("auth-form").addEventListener("submit", (e) => {
    e.preventDefault();
    authenticate("login");
  });
  $("login").addEventListener("click", () => authenticate("login"));
  $("register").addEventListener("click", () => authenticate("register"));
  $("logout").addEventListener("click", async () => {
    try {
      await api("logout", { method: "POST" });
    } catch {
      // the server session may already be gone; clear the local one anyway
    }
    clearSession();
    showSession();
    say("Signed out");
  });
  showSession();
  loadBoard().catch(() => say("Leaderboard unavailable (API not reachable)", true));
}
