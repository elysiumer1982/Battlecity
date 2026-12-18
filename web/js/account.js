import { api, getToken, getUser, saveSession, clearSession } from "./api.js?v=0.18.0";

const $ = (id) => document.getElementById(id);
let savedRun = -1;
let endRun = -1;
let endGame = null;
let endBusy = false;

function say(text, isError = false) {
  const el = $("msg");
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("error", isError);
}

function isSignedIn() {
  return Boolean(getToken() && getUser());
}

function showSession() {
  const user = getUser();
  const signedIn = isSignedIn();
  $("auth-form").hidden = signedIn;
  $("session").hidden = !signedIn;
  $("who").textContent = signedIn ? `Signed in as ${user.username}` : "";
}

function endSay(text, isError = false) {
  const el = $("end-msg");
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("error", isError);
}

function setEndBusy(busy) {
  endBusy = busy;
  for (const id of ["end-login", "end-register", "end-skip"]) {
    const el = $(id);
    if (el) el.disabled = busy;
  }
}

export function isEndPromptOpen() {
  const modal = $("end-modal");
  return Boolean(modal && !modal.hidden);
}

function runSummary(game) {
  return `SCORE ${String(game.score).padStart(6, "0")}  ${game.totalKills} KILLS  STAGE ${game.stage + 1}`;
}

function submitRun(game) {
  return api("scores", {
    method: "POST",
    body: {
      score: game.score,
      stage: game.stage + 1,
      kills: game.totalKills,
      result: game.state === "victory" ? "victory" : "gameover",
      mode: game.playMode === "survival" ? "survival" : "campaign",
    },
  });
}

function showEndPrompt(game) {
  const modal = $("end-modal");
  if (!modal) return;
  endRun = game.runId;
  endGame = game;
  $("end-title").textContent = game.state === "victory" ? "VICTORY" : "GAME OVER";
  $("end-score").textContent = runSummary(game);
  $("end-text").textContent = "SIGN IN OR REGISTER TO SUBMIT YOUR SCORE";
  $("end-auth-form").hidden = false;
  $("end-done").hidden = true;
  $("end-username").value = "";
  $("end-password").value = "";
  endSay("");
  setEndBusy(false);
  modal.hidden = false;
  try { $("end-username").focus(); } catch {}
}

function closeEndPrompt() {
  const modal = $("end-modal");
  if (modal) modal.hidden = true;
  endGame = null;
}

function declineEndPrompt() {
  if (endBusy) return;
  if (endGame) savedRun = endGame.runId; // an old declined run is not submitted later
  closeEndPrompt();
}

async function authAndSubmit(kind) {
  if (endBusy) return;
  const modal = $("end-modal");
  if (!modal || modal.hidden || !endGame) return;
  const game = endGame;
  const usernameInput = $("end-username");
  const passwordInput = $("end-password");
  const username = usernameInput.value.trim();
  const password = passwordInput.value;
  if (!username || !password) {
    endSay("Enter username and password", true);
    return;
  }
  setEndBusy(true);
  endSay(kind === "register" ? "Creating account and submitting..." : "Signing in and submitting...");
  let auth;
  try {
    auth = await api(kind, { method: "POST", body: { username, password } });
  } catch (err) {
    setEndBusy(false);
    endSay(err.message, true);
    return;
  }
  saveSession(auth.token, auth.user);
  passwordInput.value = "";
  const menuPassword = $("password");
  if (menuPassword) menuPassword.value = "";
  showSession();
  savedRun = game.runId; // prevent a duplicate submission from checkRun
  try {
    const result = await submitRun(game);
    say(`Score saved, rank #${result.rank}`);
    $("end-title").textContent = "SCORE SUBMITTED";
    $("end-text").textContent = "SCORE SAVED TO THE LEADERBOARD";
    $("end-score").textContent = runSummary(game);
    $("end-auth-form").hidden = true;
    $("end-done").hidden = false;
    endSay(`Signed in as ${auth.user.username} - saved at rank #${result.rank}`);
    setEndBusy(false);
    try { $("end-continue").focus(); } catch {}
  } catch (err) {
    say(`Score not saved: ${err.message}`, true);
    $("end-title").textContent = "SCORE NOT SAVED";
    $("end-text").textContent = "YOU ARE SIGNED IN";
    $("end-auth-form").hidden = true;
    $("end-done").hidden = false;
    endSay(`Signed in, but score not saved: ${err.message}`, true);
    setEndBusy(false);
    try { $("end-continue").focus(); } catch {}
  }
}

// Submits each finished run once: game.runId changes on every restart.
// Unlogged players are asked once per run whether to sign in/register and submit.
export function checkRun(game) {
  if (game.playMode === "custom") return; // custom maps are unranked community maps
  const over = game.state === "gameover" || game.state === "victory";
  if (!over) return;
  if (!isSignedIn()) {
    if (endRun !== game.runId && !isEndPromptOpen()) showEndPrompt(game);
    return;
  }
  if (savedRun === game.runId) return;
  savedRun = game.runId;
  submitRun(game)
    .then((res) => say(`Score saved, rank #${res.rank}`))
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

  const endForm = $("end-auth-form");
  if (endForm) {
    endForm.addEventListener("submit", (e) => {
      e.preventDefault();
      authAndSubmit("login");
    });
  }
  const endRegister = $("end-register");
  if (endRegister) endRegister.addEventListener("click", () => authAndSubmit("register"));
  const endSkip = $("end-skip");
  if (endSkip) endSkip.addEventListener("click", declineEndPrompt);
  const endContinue = $("end-continue");
  if (endContinue) endContinue.addEventListener("click", closeEndPrompt);
  document.addEventListener("keydown", (e) => {
    if (!isEndPromptOpen()) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      declineEndPrompt();
    }
  });

  showSession();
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
  } catch (err) {
    say(err.message, true);
  }
}
