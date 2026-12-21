import { Game } from "./game.js?v=0.19.0";
import { Menu } from "./menu.js?v=0.19.0";
import { render, W, H } from "./render.js?v=0.19.0";
import { Effects } from "./fx.js?v=0.19.0";
import * as audio from "./audio.js?v=0.19.0";
import * as haptics from "./haptics.js?v=0.19.0";
import { initAccount, checkRun, isEndPromptOpen } from "./account.js?v=0.19.0";
import { initScores, openScores } from "./scores.js?v=0.19.0";
import { initEditor, openEditor, closeEditor, isEditorOpen } from "./editor.js?v=0.19.0";
import { fetchSurvivalMap } from "./survival.js?v=0.19.0";

const canvas = document.getElementById("screen");
const ctx = canvas.getContext("2d");
ctx.imageSmoothingEnabled = false;
canvas.width = W;
canvas.height = H;

const game = new Game();
const menu = new Menu();
const fx = new Effects();
window.battleCity = game;

const main = document.querySelector("main");
const touch = document.getElementById("touch");
const joystick = document.getElementById("joystick");
const joystickKnob = document.getElementById("joystick-knob");
const allyModeWrap = document.getElementById("ally-mode");
const allyModeWebWrap = document.getElementById("ally-mode-web");
const allyModeButtons = document.querySelectorAll("[data-ally-mode]");
const exitBtn = document.getElementById("exit");
const helpBtn = document.getElementById("help");
const pauseBtn = document.getElementById("pause");
const gameBar = document.getElementById("gamebar");
const scoresPanel = document.getElementById("scores-panel");
const installWrap = document.getElementById("install-wrap");
if (installWrap && window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform()) {
  installWrap.hidden = true; // the APK itself does not need an install link
}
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
let joyDir = null;
let joyPointer = null;
const KEYS = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };

function press(dir) {
  if (!held.includes(dir)) held.push(dir);
}

function release(dir) {
  const i = held.indexOf(dir);
  if (i >= 0) held.splice(i, 1);
}

function currentDir() {
  if (joyDir !== null) return joyDir;
  return held.length ? held[held.length - 1] : null;
}

function resetJoystick(releaseCapture = true) {
  const id = joyPointer;
  joyPointer = null;
  joyDir = null;
  if (joystickKnob) joystickKnob.style.transform = "translate(0px, 0px)";
  if (joystick) joystick.classList.remove("active");
  if (releaseCapture && id !== null && joystick && joystick.hasPointerCapture && joystick.hasPointerCapture(id)) {
    try { joystick.releasePointerCapture(id); } catch {}
  }
}

function resetInputs() {
  held.length = 0;
  fire = false;
  resetJoystick();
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

// Fits the 256x304 canvas inside the visible viewport using both width and height, leaving room
// for the game bar, ally-mode buttons and touch controls while they are shown.
function fitScreen() {
  const vv = window.visualViewport;
  const vw = vv && vv.width ? vv.width : window.innerWidth;
  const vh = vv && vv.height ? vv.height : window.innerHeight;
  const inGame = !menu.active;
  const maxW = Math.min(vw * 0.96, 768);
  let chromeH = 0;
  if (inGame) {
    if (gameBar && !gameBar.hidden) chromeH += gameBar.offsetHeight + 8;
    if (allyModeWebWrap && !allyModeWebWrap.hidden) chromeH += allyModeWebWrap.offsetHeight + 8;
    if (touch && !touch.hidden) chromeH += touch.offsetHeight + 10;
    chromeH += 8;
  } else {
    // Menu keeps room for the hints, account form and leaderboard below the canvas.
    const outside = main ? main.offsetHeight - canvas.offsetHeight : Math.max(0, vh * 0.06);
    chromeH = Math.max(0, outside) + 8;
  }
  const maxH = Math.max(120, vh - chromeH);
  const scale = Math.max(0.35, Math.min(maxW / W, maxH / H));
  const cw = Math.max(1, Math.round(W * scale));
  const ch = Math.max(1, Math.round(H * scale));
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  if (main) main.style.width = inGame ? `${cw}px` : "";
}

let prevMenuScreen = null;
let scoresVisible = false;
let editorVisible = false;
function syncMenuPanels() {
  const screen = menu.active ? menu.screen : null;
  if (screen === prevMenuScreen) return;
  const previous = prevMenuScreen;
  prevMenuScreen = screen;
  const open = screen === "scores";
  if (scoresPanel) scoresPanel.hidden = !open;
  if (open) openScores();
  if (open !== scoresVisible) {
    scoresVisible = open;
    fitScreen();
  }
  const editing = screen === "editor";
  if (editing && !editorVisible) {
    editorVisible = true;
    openEditor();
  } else if (!editing && (editorVisible || previous === "editor")) {
    editorVisible = false;
    closeEditor();
  }
}

function syncChrome() {
  document.body.classList.toggle("in-menu", menu.active);
  document.body.classList.toggle("in-game", !menu.active);
  touch.hidden = !coarse || menu.active || overlayActive;
  if (gameBar) gameBar.hidden = menu.active;
  syncAllyModeUi();
  syncPauseButton();
  syncMenuPanels();
  fitScreen();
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
  resetInputs();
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
  resetInputs();
  survivalNextPromise = null;
  game.drainEvents();
  game.start(players, { survival: true, map: res.rows });
  game.setAllyMode(allyMode);
  syncChrome();
  prefetchNextSurvival(2);
}

// Play a custom map from the editor/community list. Custom maps are unranked and use the
// map's own bonus drop percentages, optional fixed spawn places, bonus lifetime and enemies.
function startCustomMap(rows, players = "solo", bonusSettings = null) {
  const settings = bonusSettings && typeof bonusSettings === "object" ? bonusSettings : {};
  menu.loadingMessage = null;
  menu.active = false;
  overlayActive = false;
  paused = false;
  resetInputs();
  survivalNextPromise = null;
  survivalStarting = false;
  game.drainEvents();
  game.start(players === "coop" ? "coop" : "solo", {
    custom: true,
    map: rows,
    bonusRates: settings.bonusRates,
    bonusSpawns: settings.bonusSpawns,
    bonusLifetime: settings.bonusLifetime,
    enemyCounts: settings.enemyCounts,
  });
  game.setAllyMode(allyMode);
  syncChrome();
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
  resetInputs();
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
  resetInputs();
  haptics.stop();
  audio.setEngine(false);
  audio.pauseStageTrack();
  syncChrome();
}

function closeHelpOverlay() {
  if (!overlayActive) return;
  overlayActive = false;
  menu.showMain(false);
  resetInputs();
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
    resetInputs();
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
  if (isEditorOpen()) return;
  if (isEndPromptOpen()) return;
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
  resetInputs();
  haptics.stop();
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    resetInputs();
    haptics.stop();
  }
});

window.addEventListener("resize", fitScreen);
window.addEventListener("orientationchange", fitScreen);
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", fitScreen);
  window.visualViewport.addEventListener("scroll", fitScreen);
}

canvas.addEventListener("pointerdown", (e) => {
  if (menu.loadingMessage || isEndPromptOpen() || isEditorOpen()) return;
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

function updateJoystick(e) {
  if (!joystick) return;
  const rect = joystick.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const radius = Math.max(1, rect.width / 2);
  const dx = e.clientX - cx;
  const dy = e.clientY - cy;
  const dist = Math.hypot(dx, dy);
  // 24% of half-width = ~12% of total width; below it the stick rests at centre.
  if (dist < radius * 0.24) {
    joyDir = null;
    if (joystickKnob) joystickKnob.style.transform = "translate(0px, 0px)";
    return;
  }
  const travel = radius * 0.68;
  const k = dist > travel ? travel / dist : 1;
  if (joystickKnob) {
    joystickKnob.style.transform = `translate(${Math.round(dx * k)}px, ${Math.round(dy * k)}px)`;
  }
  if (Math.abs(dx) >= Math.abs(dy)) joyDir = dx > 0 ? 1 : 3;
  else joyDir = dy > 0 ? 2 : 0;
}

if (joystick) {
  joystick.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (menu.active || overlayActive || joyPointer !== null) return;
    joyPointer = e.pointerId;
    try { joystick.setPointerCapture(e.pointerId); } catch {}
    joystick.classList.add("active");
    updateJoystick(e);
  });
  joystick.addEventListener("pointermove", (e) => {
    if (e.pointerId !== joyPointer) return;
    e.preventDefault();
    updateJoystick(e);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    joystick.addEventListener(type, (e) => {
      if (e.pointerId !== joyPointer) return;
      resetJoystick(false);
    });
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

// A long press on the canvas or the touch controls should not select text or open a context
// menu: that is what makes Android buzz on its own.
for (const el of [canvas, touch]) {
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}

initAccount();
initScores(menu);
initEditor({ menu, onPlay: startCustomMap });
syncChrome();

// Keep the fit in sync when chrome or menu sections change height (e.g. the score search opens).
if (typeof ResizeObserver !== "undefined") {
  let fitQueued = false;
  const ro = new ResizeObserver(() => {
    if (fitQueued) return;
    fitQueued = true;
    requestAnimationFrame(() => {
      fitQueued = false;
      fitScreen();
    });
  });
  for (const el of [gameBar, allyModeWebWrap, touch, document.querySelector(".keys"), document.getElementById("account"), scoresPanel]) {
    if (el) ro.observe(el);
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  syncMenuPanels();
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
