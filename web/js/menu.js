import { HELP } from "./game.js";
import { tankSprite, eagleSprite } from "./sprites.js";
import * as audio from "./audio.js";
import * as haptics from "./haptics.js";

const POWER_STYLE = {
  star: ["#ffd54f", "S"],
  helmet: ["#4dd0e1", "H"],
  clock: ["#ffffff", "C"],
  grenade: ["#ef5350", "G"],
  shovel: ["#8d6e63", "K"],
};

const MAIN_ITEMS = ["1 PLAYER", "2 PLAYERS (AI CO-OP)", "HELP", "OPTIONS"];
const OPTION_ROWS = 3; // SOUND, VIBRATION, BACK

export class Menu {
  constructor() {
    this.active = true;
    this.screen = "main"; // "main" | "help" | "options"
    this.index = 0; // main menu selection
    this.helpPage = 0; // 0: bonuses, 1: enemies
    this.optionIndex = 0; // 0: sound, 1: vibration, 2: back
  }

  move(dir) {
    if (this.screen === "main") {
      this.index = (this.index + dir + MAIN_ITEMS.length) % MAIN_ITEMS.length;
    } else if (this.screen === "options") {
      this.optionIndex = (this.optionIndex + dir + OPTION_ROWS) % OPTION_ROWS;
    } else {
      this.helpPage = 1 - this.helpPage; // help: toggle between bonuses and enemies
    }
  }

  confirm() {
    if (this.screen === "main") {
      if (this.index === 0) return "solo";
      if (this.index === 1) return "coop";
      if (this.index === 2) {
        this.screen = "help";
        this.helpPage = 0;
      } else if (this.index === 3) {
        this.screen = "options";
        this.optionIndex = 0;
      }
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
    if (this.screen === "help" || this.screen === "options") {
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
    this.helpPage = 0;
    this.optionIndex = 0;
  }

  draw(ctx, t) {
    ctx.fillStyle = "#0b0f14";
    ctx.fillRect(0, 0, 256, 240);

    ctx.fillStyle = "#f2c94c";
    ctx.font = "bold 16px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("BATTLE CITY", 128, 20);

    // Eagle logo
    ctx.drawImage(eagleSprite("whole"), 112, 42, 32, 32);

    if (this.screen === "main") {
      MAIN_ITEMS.forEach((label, i) => {
        const y = 98 + i * 22;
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
    } else {
      // Help Screen
      ctx.fillStyle = "#90caf9";
      ctx.font = "bold 9px monospace";
      ctx.textAlign = "center";
      ctx.fillText(this.helpPage === 0 ? "HELP: BONUSES (1/2)" : "HELP: ENEMY TANKS (2/2)", 128, 92);

      ctx.textAlign = "left";
      if (this.helpPage === 0) {
        HELP.powerups.forEach((p, i) => {
          const y = 104 + i * 18;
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
      ctx.fillText("LEFT/RIGHT: PAGE  /  ENTER/ESC: BACK", 128, 190);

      // Same plain BACK row as the Options screen (yellow label + tank cursor).
      ctx.drawImage(tankSprite("player", 1, Math.floor(t * 8) % 2, 0), 22, 204);
      ctx.fillStyle = "#f2c94c";
      ctx.font = "bold 10px monospace";
      ctx.textAlign = "center";
      ctx.fillText("BACK", 128, 206);
    }
  }

  tap(x, y) {
    if (this.screen === "main") {
      for (let i = 0; i < MAIN_ITEMS.length; i++) {
        const itemY = 98 + i * 22;
        if (y >= itemY - 4 && y <= itemY + 16 && x >= 36 && x <= 220) {
          this.index = i;
          return this.confirm();
        }
      }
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
