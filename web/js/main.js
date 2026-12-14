import { Game } from "./game.js";
import { render, W, H } from "./render.js";
import { Effects } from "./fx.js";
import * as audio from "./audio.js";
import { initAccount, checkRun } from "./account.js";

const canvas = document.getElementById("screen");
const ctx = canvas.getContext("2d");
ctx.imageSmoothingEnabled = false;
canvas.width = W;
canvas.height = H;

const game = new Game();
const fx = new Effects();
window.battleCity = game;

let paused = false;
let fire = false;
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

function restart() {
  if (isOver()) {
    game.reset();
    paused = false;
  }
}

// Browsers only allow audio after a user gesture, so the first input starts the AudioContext.
window.addEventListener("pointerdown", () => audio.unlock());
function typingInField(e) {
  return e.target instanceof HTMLElement && e.target.closest("input, textarea") !== null;
}

window.addEventListener("keydown", (e) => {
  audio.unlock();
  if (typingInField(e)) return;
  if (e.code in KEYS) {
    press(KEYS[e.code]);
    e.preventDefault();
  } else if (e.code === "Space" || e.code === "KeyJ") {
    fire = true;
    e.preventDefault();
  } else if (e.code === "KeyP" || e.code === "Escape") {
    if (!isOver()) paused = !paused;
  } else if (e.code === "KeyM") {
    audio.toggleMute();
  } else if (e.code === "Enter") {
    restart();
  }
});

window.addEventListener("keyup", (e) => {
  if (typingInField(e)) return;
  if (e.code in KEYS) release(KEYS[e.code]);
  else if (e.code === "Space" || e.code === "KeyJ") fire = false;
});

window.addEventListener("blur", () => {
  held.length = 0;
  fire = false;
});

canvas.addEventListener("pointerdown", restart);

const touch = document.getElementById("touch");
if (window.matchMedia("(pointer: coarse)").matches) touch.hidden = false;

for (const btn of document.querySelectorAll("[data-dir]")) {
  const dir = Number(btn.dataset.dir);
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    btn.setPointerCapture(e.pointerId);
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
  fire = true;
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  fireBtn.addEventListener(type, () => { fire = false; });
}

initAccount();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!paused) game.update(dt, { dir: currentDir(), fire });
  checkRun(game);
  for (const ev of game.drainEvents()) {
    audio.handle(ev);
    fx.handle(ev);
  }
  fx.update(paused ? 0 : dt);
  audio.setEngine(game.state === "play" && game.playerMoving && !paused);
  render(ctx, game, now / 1000, { paused, muted: audio.isMuted(), fx });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
