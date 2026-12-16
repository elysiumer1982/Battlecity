import { Game } from "./game.js";
import { Menu } from "./menu.js";
import { render, W, H } from "./render.js";
import { Effects } from "./fx.js";
import * as audio from "./audio.js";
import * as haptics from "./haptics.js";
import { initAccount, checkRun } from "./account.js";
import { fetchSurvivalMap } from "./survival.js";

const canvas = document.getElementById("screen");
const ctx = canvas.getContext("2d");
ctx.imageSmoothingEnabled = false;
canvas.width = W;
canvas.height = H;

const game = new Game();
const menu = new Menu();
const fx = new Effects();
window.battleCity = game;

const touch = document.getElementById("touch");
const allyModeWrap = document.getElementById("ally-mode");
const allyModeWebWrap = document.getElementById("ally-mode-web");
const allyModeButtons = document.querySelectorAll("[data-ally-mode]");
const exitBtn = document.getElementById("exit");
const helpBtn = document.getElementById("help");
const pauseBtn = document.getElementById("pause");
const gameBar = document.getElementById("gamebar");
const coarse = window.matchMedia("(pointer: coarse)").matches;

let paused = false;
let overlayActive = false; // Help opened from the game: pauses updates and returns to the game
let survivalNextPromise = null;
let survivalStarting = false;
let fire = false;
let allyMode = "attack";
try {
  const saved = localStorage.getItem("battlecity.allyMode");
  if (saved === "attack" || saved === "defend") allyMode = saved;
} catch {}
const held = [];
const KEYS = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };

function press(dir) {
  if (!held.includes(dir)) held.push(dir);
}

function release(dir) {
  const i = held.indexOf(dir);
  if (i >= 0) held.splice(i, 1);
}

function currentDir() {
  return held.length ? held[held.length - 1] : null;
}

function isOver() {
  return game.state === "gameover" || game.state === "victory";
}

// Keeps the page chrome in step with the canvas screen: on the menu the D-pad and
// EXIT are hidden and account/leaderboard are shown; in a game the controls and
// EXIT appear and the account/leaderboard/keys are hidden by CSS.
function syncPauseButton() {
  if (pauseBtn) pauseBtn.textContent = paused ? "RESUME" : "PAUSE";
}

function syncAllyModeUi() {
  const coop = game.mode === "coop" && !menu.active && !overlayActive;
  if (allyModeWrap) allyModeWrap.hidden = !(coop && coarse);
  if (allyModeWebWrap) allyModeWebWrap.hidden = !(coop && !coarse);
  for (const btn of allyModeButtons) {
    btn.setAttribute("aria-pressed", btn.dataset.allyMode === allyMode ? "true" : "false");
  }
}

function setAllyMode(mode) {
  allyMode = mode === "defend" ? "defend" : "attack";
  try {
    localStorage.setItem("battlecity.allyMode", allyMode);
  } catch {}
  game.setAllyMode(allyMode);
  syncAllyModeUi();
}

function syncChrome() {
  document.body.classList.toggle("in-menu", menu.active);
  document.body.classList.toggle("in-game", !menu.active);
  touch.hidden = !coarse || menu.active || overlayActive;
  if (gameBar) gameBar.hidden = menu.active;
  syncAllyModeUi();
  syncPauseButton();
}

function startGame(action) {
  const players = typeof action === "string" ? action : (action.players === "coop" ? "coop" : "solo");
  const play = typeof action === "string" ? "campaign" : (action.play === "survival" ? "survival" : "campaign");
  if (survivalStarting) return;
  if (play === "survival") {
    startSurvival(players);
    return;
  }
  menu.loadingMessage = null;
  menu.active = false;
  overlayActive = false;
  paused = false;
  held.length = 0;
  fire = false;
  survivalNextPromise = null;
  game.drainEvents();
  game.start(players, { survival: false });
  game.setAllyMode(allyMode);
  syncChrome();
}

function prefetchNextSurvival(difficulty) {
  survivalNextPromise = fetchSurvivalMap({ difficulty }).then((res) => res.rows);
}

async function startSurvival(players) {
  survivalStarting = true;
  menu.loadingMessage = "GENERATING MAP";
  menu.active = true;
  syncChrome();
  const res = await fetchSurvivalMap({ difficulty: 1 });
  survivalStarting = false;
  menu.loadingMessage = null;
  if (!menu.active) {
    syncChrome();
    return;
  }
  menu.active = false;
  overlayActive = false;
  paused = false;
  held.length = 0;
  fire = false;
  survivalNextPromise = null;
  game.drainEvents();
  game.start(players, { survival: true, map: res.rows });
  game.setAllyMode(allyMode);
  syncChrome();
  prefetchNextSurvival(2);
}

function onNeedSurvivalMap() {
  if (menu.active || game.playMode !== "survival") return;
  const nextStage = game.stage + 2;
  const promise = survivalNextPromise || fetchSurvivalMap({ difficulty: Math.min(10, nextStage) }).then((res) => res.rows);
  survivalNextPromise = null;
  promise.then((rows) => {
    if (menu.active || game.playMode !== "survival" || game.state !== "stageclear") return;
    if (Array.isArray(rows)) {
      game.setNextSurvivalMap(rows);
      prefetchNextSurvival(Math.min(10, nextStage + 1));
    }
  });
}

function showMenu() {
  overlayActive = false;
  menu.loadingMessage = null;
  menu.showMain();
  survivalNextPromise = null;
  survivalStarting = false;
  paused = false;
  held.length = 0;
  fire = false;
  haptics.stop();
  audio.setEngine(false);
  audio.stopStageTrack();
  game.drainEvents();
  syncChrome();
}

// Help opened from the play screen: the game keeps its state but stops updating
// until Help is closed, then it resumes exactly where it was.
function openHelpFromGame() {
  if (menu.active || overlayActive) return;
  overlayActive = true;
  menu.screen = "help";
  menu.helpPage = 0;
  held.length = 0;
  fire = false;
  haptics.stop();
  audio.setEngine(false);
  audio.pauseStageTrack();
  syncChrome();
}

function closeHelpOverlay() {
  if (!overlayActive) return;
  overlayActive = false;
  menu.showMain(false);
  held.length = 0;
  fire = false;
  syncChrome();
  if (!paused) audio.resumeStageTrack();
}

function restart() {
  if (menu.active) {
    const mode = menu.confirm();
    if (mode) startGame(mode);
    return;
  }
  if (isOver()) showMenu();
}

function setPaused(next) {
  paused = next;
  if (paused) {
    haptics.stop();
    audio.setEngine(false);
    audio.pauseStageTrack();
  } else {
    audio.resumeStageTrack();
  }
  syncPauseButton();
}

// Browsers only allow audio after a user gesture, so the first input starts the AudioContext.
window.addEventListener("pointerdown", () => audio.unlock());
function typingInField(e) {
  return e.target instanceof HTMLElement && e.target.closest("input, textarea") !== null;
}

window.addEventListener("keydown", (e) => {
  audio.unlock();
  if (typingInField(e)) return;
  if (overlayActive) {
    if (e.code === "ArrowUp" || e.code === "KeyW" || e.code === "ArrowLeft" || e.code === "KeyA") {
      menu.move(-1);
      e.preventDefault();
    } else if (e.code === "ArrowDown" || e.code === "KeyS" || e.code === "ArrowRight" || e.code === "KeyD") {
      menu.move(1);
      e.preventDefault();
    } else if (e.code === "Enter" || e.code === "Space" || e.code === "KeyJ" || e.code === "Escape") {
      closeHelpOverlay();
      e.preventDefault();
    } else if (e.code === "KeyM") {
      audio.toggleMute();
    } else if (e.code === "KeyV") {
      haptics.toggle();
    }
    return;
  }
  if (menu.active) {
    if (menu.loadingMessage) return;
    if (e.code === "ArrowUp" || e.code === "KeyW") {
      menu.move(-1);
      e.preventDefault();
    } else if (e.code === "ArrowDown" || e.code === "KeyS") {
      menu.move(1);
      e.preventDefault();
    } else if (e.code === "ArrowLeft" || e.code === "KeyA") {
      if (menu.screen === "help") {
        menu.move(-1);
        e.preventDefault();
      }
    } else if (e.code === "ArrowRight" || e.code === "KeyD") {
      if (menu.screen === "help") {
        menu.move(1);
        e.preventDefault();
      }
    } else if (e.code === "Enter" || e.code === "Space" || e.code === "KeyJ") {
      const mode = menu.confirm();
      if (mode) startGame(mode);
      e.preventDefault();
    } else if (e.code === "Escape") {
      if (menu.back()) e.preventDefault();
    } else if (e.code === "KeyM") {
      audio.toggleMute();
    } else if (e.code === "KeyV") {
      haptics.toggle();
    }
    return;
  }

  if (e.code in KEYS) {
    press(KEYS[e.code]);
    e.preventDefault();
  } else if (e.code === "Space" || e.code === "KeyJ") {
    fire = true;
    e.preventDefault();
  } else if (e.code === "KeyP" || e.code === "Escape") {
    if (!isOver()) setPaused(!paused);
  } else if (e.code === "KeyT") {
    if (game.mode === "coop" && !isOver()) setAllyMode(allyMode === "attack" ? "defend" : "attack");
  } else if (e.code === "KeyM") {
    audio.toggleMute();
  } else if (e.code === "KeyV") {
    haptics.toggle();
  } else if (e.code === "Enter") {
    restart();
  }
});

window.addEventListener("keyup", (e) => {
  if (typingInField(e) || menu.active) return;
  if (e.code in KEYS) release(KEYS[e.code]);
  else if (e.code === "Space" || e.code === "KeyJ") fire = false;
});

window.addEventListener("blur", () => {
  held.length = 0;
  fire = false;
  haptics.stop();
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    held.length = 0;
    fire = false;
    haptics.stop();
  }
});

canvas.addEventListener("pointerdown", (e) => {
  if (menu.loadingMessage) return;
  if (menu.active || overlayActive) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / rect.width;
    const scaleY = H / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    const mode = menu.tap(x, y);
    if (overlayActive && menu.screen !== "help") closeHelpOverlay();
    if (mode) startGame(mode);
    return;
  }
  restart();
});

if (exitBtn) {
  exitBtn.addEventListener("click", () => {
    if (!menu.active) showMenu();
  });
}

if (helpBtn) {
  helpBtn.addEventListener("click", openHelpFromGame);
}

if (pauseBtn) {
  pauseBtn.addEventListener("click", () => {
    if (menu.active || overlayActive || isOver()) return;
    setPaused(!paused);
    pauseBtn.blur();
  });
}

for (const btn of allyModeButtons) {
  btn.addEventListener("click", () => {
    if (menu.active || overlayActive) return;
    setAllyMode(btn.dataset.allyMode);
    btn.blur();
  });
}

for (const btn of document.querySelectorAll("[data-dir]")) {
  const dir = Number(btn.dataset.dir);
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    btn.setPointerCapture(e.pointerId);
    if (menu.active || overlayActive) return;
    press(dir);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    btn.addEventListener(type, () => release(dir));
  }
}

const fireBtn = document.querySelector("[data-fire]");
fireBtn.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  fireBtn.setPointerCapture(e.pointerId);
  if (menu.active || overlayActive) return;
  fire = true;
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  fireBtn.addEventListener(type, () => { fire = false; });
}

// A long press on the canvas or the D-pad should not select text or open a context
// menu: that is what makes Android buzz on its own.
for (const el of [canvas, touch]) {
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}

initAccount();
syncChrome();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (menu.active || overlayActive) {
    menu.draw(ctx, now / 1000);
  } else {
    if (!paused) game.update(dt, { dir: currentDir(), fire });
    checkRun(game);
    for (const ev of game.drainEvents()) {
      if (ev.type === "needmap") onNeedSurvivalMap();
      audio.handle(ev);
      fx.handle(ev);
      haptics.handle(ev);
    }
    fx.update(paused ? 0 : dt);
    audio.setEngine(game.state === "play" && game.playerMoving && !paused);
    render(ctx, game, now / 1000, { paused, muted: audio.isMuted(), fx });
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
