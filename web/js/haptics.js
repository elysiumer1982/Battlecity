// Haptic feedback through the Vibration API, which Android WebView exposes once the
// app declares android.permission.VIBRATE (the CI workflow adds it to the manifest).
// Patterns are [wait, buzz, wait, buzz, ...] in milliseconds.
const KEY = "battlecity.haptics";
const canVibrate = typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

const PATTERNS = {
  kill: [0, 22], // short tap: an enemy tank went up
  death: [0, 70, 60, 140], // the player lost a life
  base: [0, 90, 60, 260], // the eagle was destroyed
};

let enabled = load();
let lastKill = 0;

function load() {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

export function supported() {
  return canVibrate;
}

export function isEnabled() {
  return enabled && canVibrate;
}

export function setEnabled(on) {
  enabled = Boolean(on);
  try {
    localStorage.setItem(KEY, enabled ? "1" : "0");
  } catch {
    // Private mode: keep the setting for this session only.
  }
  if (!enabled) stop();
  return enabled;
}

export function toggle() {
  return setEnabled(!enabled);
}

export function stop() {
  if (canVibrate) {
    try {
      navigator.vibrate(0);
    } catch {
      // Vibration is optional; ignore a blocked call.
    }
  }
}

function fire(pattern) {
  if (!enabled || !canVibrate) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore a blocked call.
  }
}

export function handle(ev) {
  switch (ev.type) {
    case "explode":
      if (ev.kind === "player") {
        fire(PATTERNS.death);
      } else if (ev.kind !== "ally") {
        // A grenade can kill several enemies in one frame: one buzz, not five.
        const now = performance.now();
        if (now - lastKill < 60) return;
        lastKill = now;
        fire(PATTERNS.kill);
      }
      break;
    case "baseDestroyed":
      fire(PATTERNS.base);
      break;
    default:
      break;
  }
}
