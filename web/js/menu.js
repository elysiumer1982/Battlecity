import { HELP } from "./game.js?v=0.14.4";
import { APP_VERSION } from "./version.js?v=0.14.4";
import { W, H } from "./render.js?v=0.14.4";
import { tankSprite, eagleSprite } from "./sprites.js?v=0.14.4";

// Menus are laid out on the classic 256x240 grid and centered vertically on the taller canvas.
const VY = Math.round((H - 240) / 2);
import * as audio from "./audio.js?v=0.14.4";
import * as haptics from "./haptics.js?v=0.14.4";

const POWER_STYLE = {
  star: ["#ffd54f", "S"],
  helmet: ["#4dd0e1", "H"],
  clock: ["#ffffff", "C"],
  grenade: ["#ef5350", "G"],
  shovel: ["#8d6e63", "K"],
  life: ["#66bb6a", "L"],
  frost: ["#64b5f6", "F"],
  melt: ["#ff8a65", "M"],
};

const MAIN_ITEMS = ["CAMPAIGN", "SURVIVAL", "SCORES", "EDITOR", "HELP", "OPTIONS"];
const MAIN_Y = 86;
const MAIN_STEP = 19;
const PLAYER_ITEMS = ["1 PLAYER", "2 PLAYERS (AI CO-OP)", "BACK"];
const OPTION_ROWS = 3; // SOUND, VIBRATION, BACK
const HELP_PAGES = 3; // MODES, BONUSES, ENEMIES

export class Menu {
  constructor() {
    this.active = true;
    this.screen = "main"; // "main" | "players" | "scores" | "editor" | "help" | "options"
    this.index = 0; // main menu selection
    this.playersIndex = 0; // players submenu selection
    this.pendingPlay = "campaign"; // "campaign" | "survival" chosen in the main menu
    this.helpPage = 0; // 0: modes, 1: bonuses, 2: enemies
    this.optionIndex = 0; // 0: sound, 1: vibration, 2: back
    this.scores = []; // leaderboard rows supplied by scores.js
    this.scoresQuery = ""; // login filter currently shown
    this.scoresStatus = "ready"; // "loading" | "ready" | "error"
    this.loadingMessage = null;
  }

  move(dir) {
    if (this.screen === "main") {
      this.index = (this.index + dir + MAIN_ITEMS.length) % MAIN_ITEMS.length;
    } else if (this.screen === "players") {
      this.playersIndex = (this.playersIndex + dir + PLAYER_ITEMS.length) % PLAYER_ITEMS.length;
    } else if (this.screen === "options") {
      this.optionIndex = (this.optionIndex + dir + OPTION_ROWS) % OPTION_ROWS;
    } else if (this.screen === "help") {
      this.helpPage = (this.helpPage + dir + HELP_PAGES) % HELP_PAGES;
    }
  }

  confirm() {
    if (this.screen === "main") {
      if (this.index === 0) {
        this.pendingPlay = "campaign";
        this.screen = "players";
        this.playersIndex = 0;
      } else if (this.index === 1) {
        this.pendingPlay = "survival";
        this.screen = "players";
        this.playersIndex = 0;
      } else if (this.index === 2) {
        this.screen = "scores";
        this.scoresQuery = "";
      } else if (this.index === 3) {
        this.screen = "editor";
      } else if (this.index === 4) {
        this.screen = "help";
        this.helpPage = 0;
      } else if (this.index === 5) {
        this.screen = "options";
        this.optionIndex = 0;
      }
    } else if (this.screen === "players") {
      if (this.playersIndex === 0) return { play: this.pendingPlay, players: "solo" };
      if (this.playersIndex === 1) return { play: this.pendingPlay, players: "coop" };
      this.screen = "main";
    } else if (this.screen === "options") {
      if (this.optionIndex === 0) {
        audio.toggleMute();
      } else if (this.optionIndex === 1) {
        if (haptics.supported()) {
          const on = haptics.toggle();
          if (on) haptics.handle({ type: "explode", kind: "enemy" });
        }
      } else {
        this.screen = "main";
      }
    } else {
      this.screen = "main";
    }
    return null;
  }

  back() {
    if (this.screen !== "main") {
      this.screen = "main";
      return true;
    }
    return false;
  }

  // Resets the menu to the main list (used when leaving a game or closing Help).
  showMain(active = true) {
    this.active = active;
    this.screen = "main";
    this.index = 0;
    this.playersIndex = 0;
    this.pendingPlay = "campaign";
    this.helpPage = 0;
    this.optionIndex = 0;
    this.scoresQuery = "";
    this.scoresStatus = "ready";
  }

  setScores({ rows = [], query = "", status = "ready" } = {}) {
    this.scores = Array.isArray(rows) ? rows.slice(0, 10) : [];
    this.scoresQuery = query;
    this.scoresStatus = status;
  }

  drawLoading(ctx, t) {
    ctx.fillStyle = "#0b0f14";
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(0, VY);
    ctx.fillStyle = "#f2c94c";
    ctx.font = "bold 16px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("SURVIVAL", 128, 70);
    ctx.drawImage(tankSprite("player", 0, Math.floor(t * 6) % 2, 0), 112, 102, 32, 32);
    ctx.fillStyle = "#cfd8dc";
    ctx.font = "bold 10px monospace";
    const dots = ".".repeat(1 + (Math.floor(t * 3) % 3));
    ctx.fillText("GENERATING MAP" + dots, 128, 156);
    ctx.fillStyle = "#78909c";
    ctx.font = "8px monospace";
    ctx.fillText("AI IS BUILDING A NEW BATTLEFIELD", 128, 176);
    ctx.restore();
  }

  draw(ctx, t) {
    if (this.loadingMessage) {
      this.drawLoading(ctx, t);
      return;
    }
    ctx.fillStyle = "#0b0f14";
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(0, VY);

    ctx.fillStyle = "#f2c94c";
    ctx.font = "bold 16px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("BATTLE CITY", 128, 20);

    // Eagle logo (the scores page uses the space for its title and table)
    if (this.screen !== "scores") ctx.drawImage(eagleSprite("whole"), 112, 42, 32, 32);

    if (this.screen === "main") {
      MAIN_ITEMS.forEach((label, i) => {
        const y = MAIN_Y + i * MAIN_STEP;
        const selected = i === this.index;
        ctx.fillStyle = selected ? "#f2c94c" : "#cfd8dc";
        ctx.font = "bold 10px monospace";
        ctx.fillText(label, 128, y);
        if (selected) {
          ctx.drawImage(tankSprite("player", 1, Math.floor(t * 8) % 2, 0), 46, y - 2);
        }
      });

      ctx.fillStyle = "#78909c";
      ctx.font = "8px monospace";
      ctx.fillText("UP/DOWN: SELECT  /  ENTER: START", 128, 202);
      ctx.fillText("TOUCH / CLICK: SELECT", 128, 214);

      ctx.fillStyle = "#5c7a91";
      ctx.textAlign = "right";
      ctx.fillText(`APP v${APP_VERSION}`, 240, 230);
    } else if (this.screen === "players") {
      ctx.fillStyle = "#90caf9";
      ctx.font = "bold 9px monospace";
      ctx.fillText(this.pendingPlay === "survival" ? "SURVIVAL - SELECT TANKS" : "CAMPAIGN - SELECT TANKS", 128, 88);

      PLAYER_ITEMS.forEach((label, i) => {
        const y = 114 + i * 26;
        const selected = i === this.playersIndex;
        ctx.fillStyle = selected ? "#f2c94c" : "#cfd8dc";
        ctx.font = "bold 10px monospace";
        ctx.fillText(label, 128, y);
        if (selected) {
          ctx.drawImage(tankSprite("player", 1, Math.floor(t * 8) % 2, 0), 22, y - 2);
        }
      });

      ctx.fillStyle = "#78909c";
      ctx.font = "8px monospace";
      ctx.fillText("UP/DOWN: SELECT  /  ENTER: START", 128, 206);
      ctx.fillText("ESC: BACK", 128, 218);
    } else if (this.screen === "options") {
      ctx.fillStyle = "#90caf9";
      ctx.font = "bold 9px monospace";
      ctx.fillText("OPTIONS", 128, 86);

      const vibSupported = haptics.supported();
      const values = [
        audio.isMuted() ? "OFF" : "ON",
        vibSupported ? (haptics.isEnabled() ? "ON" : "OFF") : "N/A",
      ];
      const labels = ["SOUND", "VIBRATION", "BACK"];

      labels.forEach((label, i) => {
        const y = 112 + i * 26;
        const selected = i === this.optionIndex;
        ctx.font = "bold 10px monospace";
        ctx.textAlign = i === 2 ? "center" : "left";
        ctx.fillStyle = selected ? "#f2c94c" : "#cfd8dc";
        if (i === 2) {
          ctx.fillText(label, 128, y);
        } else {
          ctx.fillText(label, 44, y);
          ctx.textAlign = "right";
          ctx.fillStyle = values[i] === "ON" ? "#a5d6a7" : "#90a4ae";
          ctx.fillText(values[i], 212, y);
          ctx.fillStyle = selected ? "#f2c94c" : "#cfd8dc";
        }
        if (selected) {
          ctx.drawImage(tankSprite("player", 1, Math.floor(t * 8) % 2, 0), 22, y - 2);
        }
      });

      ctx.textAlign = "center";
      ctx.fillStyle = "#78909c";
      ctx.font = "8px monospace";
      ctx.fillText("UP/DOWN: SELECT  /  ENTER: CHANGE", 128, 208);
      ctx.fillText("ESC: BACK", 128, 220);
    } else if (this.screen === "editor") {
      ctx.fillStyle = "#90caf9";
      ctx.font = "bold 12px monospace";
      ctx.textAlign = "center";
      ctx.fillText("MAP EDITOR", 128, 86);
      ctx.fillStyle = "#78909c";
      ctx.font = "8px monospace";
      ctx.fillText("OPENING COMMUNITY MAP EDITOR...", 128, 112);
      ctx.fillStyle = "#f2c94c";
      ctx.font = "bold 10px monospace";
      ctx.fillText("BACK", 128, 222);
    } else if (this.screen === "scores") {
      ctx.fillStyle = "#90caf9";
      ctx.font = "bold 12px monospace";
      ctx.textAlign = "center";
      ctx.fillText("SCORES", 128, 48);

      ctx.fillStyle = "#78909c";
      ctx.font = "bold 8px monospace";
      const subtitle = this.scoresQuery ? `SEARCH LOGIN: ${this.scoresQuery.toUpperCase()}` : "TOP SCORES";
      ctx.fillText(subtitle.slice(0, 40), 128, 66);

      if (this.scoresStatus === "loading") {
        ctx.fillStyle = "#cfd8dc";
        ctx.font = "8px monospace";
        ctx.fillText("LOADING SCORES...", 128, 112);
      } else if (this.scoresStatus === "error") {
        ctx.fillStyle = "#ef9a9a";
        ctx.font = "8px monospace";
        ctx.fillText("SCORES UNAVAILABLE", 128, 106);
        ctx.fillStyle = "#78909c";
        ctx.fillText("TRY AGAIN LATER", 128, 120);
      } else if (!this.scores.length) {
        ctx.fillStyle = "#cfd8dc";
        ctx.font = "8px monospace";
        ctx.fillText(this.scoresQuery ? "NO SCORES FOR THIS LOGIN" : "NO SCORES YET", 128, 112);
      } else {
        ctx.font = "8px monospace";
        this.scores.forEach((row, i) => {
          const y = 84 + i * 11;
          const rank = row.rank ?? i + 1;
          const modeTag = row.mode === "survival" ? "SV" : "S";
          ctx.textAlign = "left";
          ctx.fillStyle = "#f2c94c";
          ctx.fillText(`#${rank}`, 20, y);
          ctx.fillStyle = "#e3eaf0";
          ctx.fillText(String(row.username || "").slice(0, 20), 44, y);
          ctx.textAlign = "right";
          ctx.fillStyle = "#cfd8dc";
          ctx.fillText(`${String(row.score ?? 0).padStart(6, "0")} ${modeTag}${row.stage ?? 1}`, 236, y);
        });
      }

      ctx.fillStyle = "#78909c";
      ctx.font = "8px monospace";
      ctx.textAlign = "center";
      ctx.fillText("ESC/BACK: RETURN", 128, 202);

      ctx.drawImage(tankSprite("player", 1, Math.floor(t * 8) % 2, 0), 22, 220);
      ctx.fillStyle = "#f2c94c";
      ctx.font = "bold 10px monospace";
      ctx.textAlign = "center";
      ctx.fillText("BACK", 128, 222);
    } else {
      // Help pages: MODES (1/3), BONUSES (2/3), ENEMY TANKS (3/3)
      const titles = ["HELP: MODES (1/3)", "HELP: BONUSES (2/3)", "HELP: ENEMY TANKS (3/3)"];
      ctx.fillStyle = "#90caf9";
      ctx.font = "bold 9px monospace";
      ctx.textAlign = "center";
      ctx.fillText(titles[this.helpPage], 128, 92);

      if (this.helpPage === 0) {
        ctx.textAlign = "left";
        HELP.modes.forEach((mode, i) => {
          const y = i === 0 ? 106 : 150;
          ctx.fillStyle = i === 0 ? "#f2c94c" : "#a5d6a7";
          ctx.font = "bold 9px monospace";
          ctx.fillText(mode.name, 28, y);
          ctx.fillStyle = "#e3eaf0";
          ctx.font = "8px monospace";
          ctx.fillText(mode.lines[0], 28, y + 14);
          ctx.fillStyle = "#b0bec5";
          ctx.fillText(mode.lines[1], 28, y + 26);
        });
      } else if (this.helpPage === 1) {
        ctx.textAlign = "left";
        HELP.powerups.forEach((p, i) => {
          const y = 102 + i * 13;
          ctx.fillStyle = POWER_STYLE[p.kind][0];
          ctx.fillRect(24, y, 12, 12);
          ctx.fillStyle = "#102a43";
          ctx.font = "bold 8px monospace";
          ctx.fillText(POWER_STYLE[p.kind][1], 26, y + 2);

          ctx.fillStyle = "#e3eaf0";
          ctx.font = "8px monospace";
          ctx.fillText(`${p.name}: ${p.text}`, 42, y + 2);
        });
      } else {
        ctx.textAlign = "left";
        HELP.enemies.forEach((e, i) => {
          const y = 110 + i * 24;
          const sprite = tankSprite(e.kind, 1, 0, 0, e.kind === "armor" ? 4 : 1);
          ctx.drawImage(sprite, 24, y - 2);

          ctx.fillStyle = "#e3eaf0";
          ctx.font = "8px monospace";
          ctx.fillText(`${e.name} - ${e.text}`, 46, y + 2);
        });
      }

      ctx.fillStyle = "#78909c";
      ctx.font = "8px monospace";
      ctx.textAlign = "center";
      ctx.fillText("LEFT/RIGHT: PAGE  /  ENTER/ESC: BACK", 128, 208);

      // Same plain BACK row as the Options screen (yellow label + tank cursor).
      ctx.drawImage(tankSprite("player", 1, Math.floor(t * 8) % 2, 0), 22, 220);
      ctx.fillStyle = "#f2c94c";
      ctx.font = "bold 10px monospace";
      ctx.textAlign = "center";
      ctx.fillText("BACK", 128, 222);
    }
    ctx.restore();
  }

  tap(x, y) {
    y -= VY;
    if (this.screen === "main") {
      for (let i = 0; i < MAIN_ITEMS.length; i++) {
        const itemY = MAIN_Y + i * MAIN_STEP;
        if (y >= itemY - 3 && y <= itemY + 15 && x >= 36 && x <= 220) {
          this.index = i;
          return this.confirm();
        }
      }
    } else if (this.screen === "scores" || this.screen === "editor") {
      if (y >= 198) this.back();
    } else if (this.screen === "players") {
      for (let i = 0; i < PLAYER_ITEMS.length; i++) {
        const itemY = 114 + i * 26;
        if (y >= itemY - 6 && y <= itemY + 18) {
          this.playersIndex = i;
          return this.confirm();
        }
      }
      if (y >= 204) {
        this.back();
      }
      return null;
    } else if (this.screen === "options") {
      for (let i = 0; i < OPTION_ROWS; i++) {
        const itemY = 112 + i * 26;
        if (y >= itemY - 6 && y <= itemY + 18) {
          this.optionIndex = i;
          return this.confirm();
        }
      }
    } else {
      if (y >= 198) {
        this.back();
        return null; // stay on the current screen unless the caller leaves help
      }
      this.move(1);
    }
    return null;
  }
}
