// All sounds are synthesized with WebAudio, so the game ships no audio files.
// The AudioContext is created on the first user gesture (browsers block autoplay).
let ctx = null;
let master = null;
let noise = null;
let engineGain = null;
let engineOn = false;
const MUTE_KEY = "battlecity.muted";
let muted = loadMuted();

function loadMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

// Stage-start jingle from the bundled MP3 (web/audio/stage-start.mp3), played once
// when each level begins. Kept outside the WebAudio graph so it also works before
// the first synthesized sound is unlocked.
let stageTrack = null;
let stageWasPlaying = false;

function stageAudio() {
  if (!stageTrack) {
    stageTrack = new Audio("audio/stage-start.mp3");
    stageTrack.preload = "auto";
  }
  return stageTrack;
}

function playStageTrack() {
  if (muted) return;
  try {
    const track = stageAudio();
    track.currentTime = 0;
    stageWasPlaying = false;
    const p = track.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    // A blocked autoplay is not fatal: the level still starts silently.
  }
}

export function pauseStageTrack() {
  if (!stageTrack) return;
  if (!stageTrack.paused && !stageTrack.ended) {
    stageWasPlaying = true;
    stageTrack.pause();
  }
}

export function resumeStageTrack() {
  if (!stageWasPlaying || muted || !stageTrack) return;
  stageWasPlaying = false;
  try {
    const p = stageTrack.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    // ignore
  }
}

export function stopStageTrack() {
  stageWasPlaying = false;
  if (!stageTrack) return;
  try {
    stageTrack.pause();
    stageTrack.currentTime = 0;
  } catch {
    // ignore
  }
}

export function unlock() {
  if (!ctx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    ctx = new Ctx();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
    noise = makeNoise(ctx, 2);
    startEngine();
  }
  if (ctx.state === "suspended") ctx.resume();
}

export function toggleMute() {
  return setMuted(!muted);
}

export function setMuted(on) {
  muted = Boolean(on);
  try {
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Private mode: keep the setting for this session only.
  }
  if (master) master.gain.setTargetAtTime(muted ? 0 : 0.6, ctx.currentTime, 0.02);
  if (muted) stopStageTrack();
  return muted;
}

export function isMuted() {
  return muted;
}

// Optional audio tap for screen recording: mirrors the master output into a MediaStream.
let tap = null;
export function captureStream() {
  if (!ctx) return null;
  if (!tap) {
    tap = ctx.createMediaStreamDestination();
    master.connect(tap);
  }
  return tap.stream;
}

function makeNoise(c, seconds) {
  const buf = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

// Short filtered noise with a falling filter sweep: shots, explosions, impacts.
function burst({ dur, from, to, gain, type = "lowpass", q = 1, delay = 0 }) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(g).connect(master);
  src.start(t, Math.random());
  src.stop(t + dur + 0.05);
}

function tone({ freq, freq2 = freq, dur, gain, wave = "square", delay = 0 }) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function startEngine() {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 240;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  src.connect(filter).connect(engineGain).connect(master);
  src.start();
}

// Engine hum while the player tank is moving.
export function setEngine(on) {
  if (!engineGain || on === engineOn) return;
  engineOn = on;
  engineGain.gain.setTargetAtTime(on && !muted ? 0.09 : 0, ctx.currentTime, 0.06);
}

export function handle(ev) {
  switch (ev.type) {
    case "shot":
      if (ev.owner === "player") {
        burst({ dur: 0.12, from: 2600, to: 400, gain: 0.35, type: "bandpass", q: 0.8 });
        tone({ freq: 880, freq2: 320, dur: 0.08, gain: 0.05 });
      } else {
        burst({ dur: 0.09, from: 1600, to: 300, gain: 0.14, type: "bandpass", q: 0.9 });
      }
      break;
    case "explode":
      if (ev.size === "tank") {
        burst({ dur: 0.45, from: 1200, to: 80, gain: 0.55 });
        tone({ freq: 160, freq2: 40, dur: 0.4, gain: 0.25, wave: "sine" });
      } else {
        burst({ dur: 0.18, from: 1400, to: 200, gain: 0.3 });
      }
      break;
    case "hit":
      if (ev.material === "brick") burst({ dur: 0.08, from: 2200, to: 500, gain: 0.25, type: "bandpass", q: 1.2 });
      else tone({ freq: 1800, freq2: 900, dur: 0.14, gain: 0.08, wave: "triangle" });
      break;
    case "baseDestroyed":
      burst({ dur: 1.8, from: 700, to: 40, gain: 0.8 });
      tone({ freq: 90, freq2: 25, dur: 1.6, gain: 0.4, wave: "sine" });
      tone({ freq: 620, freq2: 60, dur: 1.2, gain: 0.12, wave: "sawtooth", delay: 0.15 });
      break;
    case "pickup":
      [660, 880, 1320].forEach((f, i) => tone({ freq: f, dur: 0.09, gain: 0.07, delay: i * 0.07 }));
      break;
    case "shovel":
      [330, 330, 440].forEach((f, i) => tone({ freq: f, dur: 0.1, gain: 0.06, wave: "sawtooth", delay: i * 0.1 }));
      break;
    case "frost":
      tone({ freq: 1320, freq2: 660, dur: 0.18, gain: 0.07, wave: "triangle" });
      tone({ freq: 990, dur: 0.14, gain: 0.05, delay: 0.08 });
      break;
    case "melt":
      tone({ freq: 440, freq2: 180, dur: 0.2, gain: 0.07, wave: "sawtooth" });
      burst({ dur: 0.2, from: 900, to: 200, gain: 0.18 });
      break;
    case "stagestart":
      playStageTrack();
      break;
    default:
      break;
  }
}
