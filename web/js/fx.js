const PALETTE = {
  tank: ["#fff3b0", "#ffb300", "#ff6f00", "#d84315", "#616161"],
  small: ["#ffe082", "#ffb74d", "#9e9e9e"],
  big: ["#fff59d", "#ffca28", "#ff7043", "#e53935", "#424242", "#9e9e9e"],
  spark: ["#ffffff", "#ffe082"],
};

function rand(a, b) {
  return a + Math.random() * (b - a);
}

export class Effects {
  constructor() {
    this.particles = [];
    this.rings = [];
    this.flashes = [];
    this.shake = 0;
    this.shakeTime = 0;
    this.scheduled = [];
    this.clock = 0;
  }

  handle(ev) {
    if (ev.type === "explode") {
      if (ev.size === "big") this.bigBlast(ev.x, ev.y);
      else if (ev.size === "tank") this.blast(ev.x, ev.y, 18, 14, 0.5, PALETTE.tank);
      else this.blast(ev.x, ev.y, 6, 6, 0.25, PALETTE.small);
    } else if (ev.type === "hit") {
      if (ev.material === "brick") this.debris(ev.x + 2, ev.y + 2, 6, PALETTE.small, 0.3);
      else this.spark(ev.x + 2, ev.y + 2);
    } else if (ev.type === "baseDestroyed") {
      this.baseSequence(ev.x, ev.y);
    }
  }

  blast(x, y, count, radius, life, colors) {
    this.rings.push({ x, y, r: 2, max: radius, life, age: 0 });
    this.debris(x, y, count, colors, life, 40 + radius * 3);
  }

  debris(x, y, count, colors, life, speed = 60) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const s = rand(speed * 0.4, speed);
      this.particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0,
        life: life * rand(0.6, 1), color: colors[Math.floor(Math.random() * colors.length)],
        size: Math.random() < 0.3 ? 2 : 1,
      });
    }
  }

  spark(x, y) {
    this.debris(x, y, 5, PALETTE.spark, 0.18, 50);
  }

  bigBlast(x, y) {
    this.rings.push({ x, y, r: 4, max: 34, life: 0.9, age: 0 });
    this.rings.push({ x, y, r: 2, max: 22, life: 0.6, age: 0 });
    this.flashes.push({ x, y, r: 26, life: 0.35, age: 0 });
    this.debris(x, y, 46, PALETTE.big, 1.1, 110);
    this.shake = Math.max(this.shake, 0.5);
    this.shakeTime = 0;
  }

  // The base falls apart: a chain of blasts around the eagle over about 2 seconds, then the screen shakes.
  baseSequence(x, y) {
    const offsets = [[0, 0, 0], [-12, -6, 0.25], [12, 4, 0.5], [-4, 10, 0.8], [10, -10, 1.05], [0, 0, 1.3], [-8, 6, 1.6]];
    for (const [dx, dy, delay] of offsets) {
      this.scheduled.push({ at: this.clock + delay, fn: () => this.bigBlast(x + dx, y + dy) });
    }
    this.shake = 1.2;
    this.shakeTime = 0;
  }

  update(dt) {
    this.clock += dt;
    for (const s of this.scheduled) if (!s.done && s.at <= this.clock) { s.done = true; s.fn(); }
    this.scheduled = this.scheduled.filter((s) => !s.done);
    for (const p of this.particles) {
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
    for (const r of this.rings) {
      r.age += dt;
      r.r = r.r + (r.max - r.r) * Math.min(1, dt * 10);
    }
    this.rings = this.rings.filter((r) => r.age < r.life);
    for (const f of this.flashes) f.age += dt;
    this.flashes = this.flashes.filter((f) => f.age < f.life);
    if (this.shake > 0) {
      this.shakeTime += dt;
      this.shake = Math.max(0, this.shake - dt * 0.6);
    }
  }

  // Screen offset in field pixels, from the current shake level.
  offset() {
    if (this.shake <= 0) return [0, 0];
    const m = this.shake * 3;
    return [rand(-m, m), rand(-m, m)];
  }

  draw(ctx) {
    for (const f of this.flashes) {
      const k = 1 - f.age / f.life;
      ctx.globalAlpha = k * 0.7;
      ctx.fillStyle = "#fff8e1";
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r * (1 + (1 - k) * 0.3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const r of this.rings) {
      const k = 1 - r.age / r.life;
      ctx.globalAlpha = k;
      ctx.strokeStyle = "#ffca28";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const p of this.particles) {
      const k = 1 - p.age / p.life;
      ctx.globalAlpha = Math.max(0, k);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  get busy() {
    return this.particles.length > 0 || this.rings.length > 0 || this.scheduled.length > 0;
  }
}
