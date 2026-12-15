import { HELP } from "./game.js";
import { tankSprite, eagleSprite } from "./sprites.js";

const POWER_STYLE = {
  star: ["#ffd54f", "S"],
  helmet: ["#4dd0e1", "H"],
  clock: ["#ffffff", "C"],
  grenade: ["#ef5350", "G"],
  shovel: ["#8d6e63", "K"],
};

export class Menu {
  constructor() {
    this.active = true;
    this.screen = "main"; // "main" | "help"
    this.index = 0; // 0: 1 Player, 1: 2 Players, 2: Help
    this.helpPage = 0; // 0: bonuses, 1: enemies
  }

  move(dir) {
    if (this.screen === "main") {
      this.index = (this.index + dir + 3) % 3;
    } else {
      this.helpPage = 1 - this.helpPage; // toggle between bonuses and enemies
    }
  }

  confirm() {
    if (this.screen === "main") {
      if (this.index === 0) return "solo";
      if (this.index === 1) return "coop";
      if (this.index === 2) {
        this.screen = "help";
        this.helpPage = 0;
      }
    } else {
      this.screen = "main";
    }
    return null;
  }

  back() {
    if (this.screen === "help") {
      this.screen = "main";
      return true;
    }
    return false;
  }

  draw(ctx, t) {
    ctx.fillStyle = "#0b0f14";
    ctx.fillRect(0, 0, 256, 240);

    ctx.fillStyle = "#f2c94c";
    ctx.font = "bold 16px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("BATTLE CITY", 128, 22);

    // Eagle logo
    ctx.drawImage(eagleSprite("whole"), 112, 44, 32, 32);

    if (this.screen === "main") {
      const items = ["1 PLAYER", "2 PLAYERS (AI CO-OP)", "HELP"];
      items.forEach((label, i) => {
        const y = 104 + i * 26;
        const selected = i === this.index;
        ctx.fillStyle = selected ? "#f2c94c" : "#cfd8dc";
        ctx.font = "bold 10px monospace";
        ctx.fillText(label, 128, y);
        if (selected) {
          ctx.drawImage(tankSprite("player", 1, Math.floor(t * 8) % 2, 0), 64, y - 2);
        }
      });

      ctx.fillStyle = "#78909c";
      ctx.font = "8px monospace";
      ctx.fillText("UP/DOWN: SELECT  /  ENTER: START", 128, 204);
      ctx.fillText("TOUCH / CLICK: SELECT", 128, 216);
    } else {
      // Help Screen
      ctx.fillStyle = "#90caf9";
      ctx.font = "bold 9px monospace";
      ctx.textAlign = "center";
      ctx.fillText(this.helpPage === 0 ? "HELP: BONUSES (1/2)" : "HELP: ENEMY TANKS (2/2)", 128, 92);

      ctx.textAlign = "left";
      if (this.helpPage === 0) {
        HELP.powerups.forEach((p, i) => {
          const y = 112 + i * 20;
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
          const y = 116 + i * 26;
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
      ctx.fillText("LEFT/RIGHT: PAGE  /  ENTER/ESC: BACK", 128, 214);
    }
  }

  tap(x, y) {
    if (this.screen === "main") {
      for (let i = 0; i < 3; i++) {
        const itemY = 104 + i * 26;
        if (y >= itemY - 4 && y <= itemY + 16 && x >= 48 && x <= 208) {
          this.index = i;
          return this.confirm();
        }
      }
    } else {
      if (y >= 200) {
        return this.back();
      }
      this.move(1);
    }
    return null;
  }
}
