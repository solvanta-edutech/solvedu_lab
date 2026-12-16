/**
 * EduLabs Sandbox — transient visual effects.
 *
 * A thin SVG overlay that draws the things a chemistry *reading* cannot: the white flash and
 * flying glass when a stoppered tube lets go, bubbles streaming off a dissolving metal, a
 * burner flame, steam, a flame-test glow. There is no chemistry in this file and nothing here
 * ever feeds back into a `Vessel` — the engine stays the single source of truth, and these
 * effects only illustrate what it already said happened. That separation is why `Math.random`
 * is fine here but banned in the engine: a reshuffled spark cannot change a result or a replay.
 *
 * Everything is built with `document.createElementNS`: no images, no sprite sheets, no
 * dependencies, so it survives offline and scales with the canvas.
 *
 * Lifecycle, which the method signatures do not show:
 *   • `flash`, `shatter`, `glow` are one-shot — call once, they play out and clean up.
 *   • `fizz`, `smoke`, `flame` are *live* — call them again (same point) on every frame the
 *     condition holds. Each call refreshes a short keep-alive; stop calling and the emitter
 *     fades out by itself. This means a render loop can mirror the engine's state every frame
 *     without tracking handles, and without stacking twenty emitters on one test tube.
 * Call `tick(dt)` once per animation frame to advance all of it.
 */
import type { Vec } from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Hard ceiling on live particles. A shatter alone wants ~60; a vigorous fizz plus smoke on
 * three vessels would otherwise climb without limit on a slow machine and take the frame rate
 * with it. When the budget is spent, emitters simply skip a spawn (see `spawn`), which costs
 * nothing and is invisible — far better than dropping frames.
 */
const MAX_PARTICLES = 400;

/** A frame longer than this (tab was in the background, or a long engine step) is treated as
 *  this long: without the clamp, particles teleport across the canvas after a stall. */
const MAX_DT = 0.1;

/** How long a live emitter survives without being re-called, in seconds. One or two dropped
 *  frames must not snuff out a flame, but letting go must look prompt. */
const EMITTER_TTL = 0.3;

/** A re-call of the same kind within this many px is taken to be the *same* emitter that has
 *  moved, not a new one. Without it, dragging a lit burner across the canvas would leave a new
 *  flame behind at every pixel; with it, the flame simply follows the burner. */
const EMITTER_SNAP_PX = 26;

type ShapeKey = "polygon" | "rect" | "circle" | "path" | "g";

interface Particle {
  el: SVGElement;
  shape: ShapeKey;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Degrees; glass tumbles, bubbles do not. */
  rot: number;
  spin: number;
  age: number;
  life: number;
  size: number;
  /** px/s added to `size` — smoke puffs swell as they rise. */
  grow: number;
  /** Velocity retained per second (0.1 = heavy air drag, 1 = none). */
  drag: number;
  /** px/s², positive is downward (SVG y grows downward). */
  gravity: number;
  opacity0: number;
  /** Debris that has lost its speed stops being integrated and simply lies there. */
  settles: boolean;
  settled: boolean;
  /** Last opacity actually written, so we only touch the DOM when the value really moved. */
  wrote: number;
}

interface Emitter {
  kind: "fizz" | "smoke" | "flame";
  at: Vec;
  /** Particles per second (fizz/smoke) — a flame emits sparks at a fixed low rate. */
  rate: number;
  color: string;
  spread: number;
  height: number;
  /** Fractional carry, so a 3/s emitter on a 60 fps loop still averages 3/s. */
  pending: number;
  ttl: number;
  /** Flame only: the persistent body, flickered in `tick` rather than respawned. */
  body?: SVGGElement;
  /** Seconds since the emitter started, for the flicker waveform. */
  age: number;
}

interface Glow {
  el: SVGCircleElement;
  age: number;
  life: number;
}

export class Effects {
  private root: SVGGElement;
  /** The <svg> we created ourselves, if the host was an HTML element (so we can remove it). */
  private ownSvg: SVGSVGElement | null = null;
  private defs: SVGDefsElement | null = null;

  private particles: Particle[] = [];
  private emitters: Emitter[] = [];
  private glows: Glow[] = [];
  /** Cracks and settled debris outlive their animation, so they are tracked for `clear()`. */
  private lingering: SVGElement[] = [];
  private flashEl: SVGRectElement | null = null;
  private flashAge = 0;
  private flashLife = 0;

  /** Released elements, keyed by tag, ready to be handed out again. Reuse is the whole point:
   *  creating an element per particle per frame is what makes naive particle systems crawl. */
  private pool = new Map<ShapeKey, SVGElement[]>();
  private gradients = new Map<string, string>();

  private mq: MediaQueryList | null = null;
  private mqReduced = false;
  private uid = `fx${Math.random().toString(36).slice(2, 8)}`;
  private destroyed = false;

  constructor(host: SVGSVGElement | HTMLElement) {
    let svg: SVGSVGElement;
    if (host instanceof SVGSVGElement) {
      svg = host;
    } else {
      // An HTML host gets its own overlay <svg>, stretched over it and transparent to the
      // mouse — effects must never swallow a drag of the apparatus underneath.
      // A statically positioned host would anchor the overlay to some distant ancestor, so make
      // it the containing block. Done once, in the constructor, never per frame.
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("class", "sandbox-effects");
      svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none";
      host.appendChild(svg);
      this.ownSvg = svg;
    }
    this.defs = svg.querySelector("defs");
    if (!this.defs) {
      this.defs = document.createElementNS(SVG_NS, "defs");
      svg.insertBefore(this.defs, svg.firstChild);
    }
    this.root = document.createElementNS(SVG_NS, "g");
    this.root.setAttribute("class", "fx-layer");
    this.root.style.pointerEvents = "none";
    svg.appendChild(this.root);

    // Watch the OS setting rather than re-querying it per effect: matchMedia is cheap but a
    // shatter asks several hundred times in one call.
    if (typeof matchMedia === "function") {
      this.mq = matchMedia("(prefers-reduced-motion: reduce)");
      this.mqReduced = this.mq.matches;
      this.mq.addEventListener?.("change", this.onMq);
    }
  }

  private onMq = (e: MediaQueryListEvent) => {
    this.mqReduced = e.matches;
  };

  /** True when motion should be toned down: the OS setting, or the app's own Motion switch
   *  (main.ts puts `reduced-motion` on <body>) — one answer for both, as the repo intends. */
  private get reduced(): boolean {
    return this.mqReduced || document.body?.classList.contains("reduced-motion") === true;
  }

  /* ---------------- element pool ---------------- */

  private take(shape: ShapeKey): SVGElement {
    const bucket = this.pool.get(shape);
    const el = bucket?.pop() ?? document.createElementNS(SVG_NS, shape);
    el.style.opacity = "1";
    el.style.display = "";
    if (!el.parentNode) this.root.appendChild(el);
    return el;
  }

  private give(shape: ShapeKey, el: SVGElement) {
    // Keep the node in the tree but hidden: re-appending is more expensive than a display flag,
    // and the pool is small and bounded by MAX_PARTICLES.
    el.style.display = "none";
    const bucket = this.pool.get(shape);
    if (bucket) bucket.push(el);
    else this.pool.set(shape, [el]);
  }

  /** Make room for one more particle, preferring to recycle something already at rest. */
  private makeRoom(): boolean {
    if (this.particles.length < MAX_PARTICLES) return true;
    const i = this.particles.findIndex((p) => p.settled);
    if (i < 0) return false; // everything on screen is still moving: skip this spawn
    const [p] = this.particles.splice(i, 1);
    this.give(p.shape, p.el);
    return true;
  }

  private spawn(shape: ShapeKey, init: Partial<Particle>): Particle | null {
    if (!this.makeRoom()) return null;
    const p: Particle = {
      el: this.take(shape),
      shape,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rot: 0,
      spin: 0,
      age: 0,
      life: 1,
      size: 2,
      grow: 0,
      drag: 1,
      gravity: 0,
      opacity0: 1,
      settles: false,
      settled: false,
      wrote: -1,
      ...init,
    };
    this.particles.push(p);
    return p;
  }

  /* ---------------- one-shot effects ---------------- */

  /** Full-screen white flash, e.g. an explosion. ms is the fade time. */
  flash(ms = 140): void {
    if (this.destroyed) return;
    if (!this.flashEl) {
      const r = document.createElementNS(SVG_NS, "rect");
      // -10%/120% rather than 0/100% so the flash still covers the view if the host <svg> is
      // panned or has a viewBox larger than its box.
      r.setAttribute("x", "-10%");
      r.setAttribute("y", "-10%");
      r.setAttribute("width", "120%");
      r.setAttribute("height", "120%");
      r.setAttribute("fill", "#ffffff");
      r.style.pointerEvents = "none";
      this.root.appendChild(r);
      this.flashEl = r;
    }
    this.root.appendChild(this.flashEl); // always on top of the shards
    // Reduced motion: a full-strength white flash is the one effect here that is a genuine
    // photosensitivity risk, so it becomes a brief, faint veil instead of being skipped — the
    // learner still gets the "something just happened" cue.
    this.flashLife = Math.max(0.02, (this.reduced ? Math.min(ms, 90) : ms) / 1000);
    this.flashAge = 0;
    this.flashEl.style.opacity = this.reduced ? "0.22" : "0.92";
    this.flashEl.style.display = "";
  }

  /** Glass shatters at a point: radial shards, flying debris, lingering crack lines. */
  /**
   * `lingering: false` leaves out the settling crumbs and the crack lines that stay on screen:
   * for a moving 3D view, where the broken pieces are drawn in the scene itself.
   */
  shatter(at: Vec, opts: { shards?: number; radius?: number; lingering?: boolean } = {}): void {
    if (this.destroyed) return;
    const reduced = this.reduced;
    const radius = opts.radius ?? 34;
    // Reduced motion keeps the *evidence* (shards, cracks) and loses the spectacle: a quarter
    // of the pieces, flying a third as far, no long streaks.
    const shards = Math.max(4, Math.round((opts.shards ?? 22) * (reduced ? 0.3 : 1)));
    const speed = reduced ? 0.35 : 1;

    for (let i = 0; i < shards; i++) {
      // Spread the shards evenly and jitter inside their slice, so the burst looks radial
      // rather than clumped — a pure random angle leaves obvious gaps at this count.
      const a = ((i + Math.random() * 0.8) / shards) * Math.PI * 2;
      const v = (120 + Math.random() * 230) * speed;
      const len = 4 + Math.random() * (radius * 0.28);
      const p = this.spawn("polygon", {
        x: at.x + Math.cos(a) * 3,
        y: at.y + Math.sin(a) * 3,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 40,
        rot: Math.random() * 360,
        spin: (Math.random() - 0.5) * (reduced ? 120 : 540),
        life: (reduced ? 0.5 : 0.9) + Math.random() * 0.5,
        size: len,
        drag: 0.45,
        gravity: 520,
        opacity0: 0.85,
      });
      if (!p) break;
      // A glass shard is a thin irregular sliver, not a neat triangle.
      const w = len * (0.3 + Math.random() * 0.35);
      p.el.setAttribute("points", `0,${-len} ${w},${len * 0.2} ${-w * 0.7},${len * 0.75}`);
      p.el.setAttribute("fill", i % 3 === 0 ? "#dff1ff" : "#bcdcf2");
      p.el.setAttribute("stroke", "#ffffff");
      p.el.setAttribute("stroke-width", "0.6");
    }

    if (!reduced) {
      // Long thin streaks: the few pieces that leave fast enough to read as motion lines.
      for (let i = 0; i < 9; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = 420 + Math.random() * 380;
        const p = this.spawn("rect", {
          x: at.x,
          y: at.y,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          rot: (a * 180) / Math.PI,
          life: 0.22 + Math.random() * 0.18,
          size: 16 + Math.random() * 26,
          drag: 0.25,
          opacity0: 0.75,
        });
        if (!p) break;
        p.el.setAttribute("x", "0");
        p.el.setAttribute("y", "-0.7");
        p.el.setAttribute("width", String(p.size));
        p.el.setAttribute("height", "1.4");
        p.el.setAttribute("fill", "#eaf7ff");
      }
    }

    // Small debris that scatters and *settles*: long-lived, heavy, and left lying on the bench
    // once it stops. These are the particles makeRoom recycles first.
    if (opts.lingering === false) return;
    const crumbs = reduced ? 5 : 16;
    for (let i = 0; i < crumbs; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (60 + Math.random() * 180) * speed;
      const s = 1 + Math.random() * 2.2;
      const p = this.spawn("rect", {
        x: at.x,
        y: at.y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 90,
        rot: Math.random() * 360,
        spin: (Math.random() - 0.5) * 300,
        life: 18,
        size: s,
        drag: 0.3,
        gravity: 900,
        opacity0: 0.7,
        settles: true,
      });
      if (!p) break;
      p.el.setAttribute("x", String(-s / 2));
      p.el.setAttribute("y", String(-s / 2));
      p.el.setAttribute("width", String(s));
      p.el.setAttribute("height", String(s * (0.5 + Math.random())));
      p.el.setAttribute("fill", "#cfe8f7");
    }

    // Lingering cracks radiating from the break: these are not particles — they never move and
    // never expire, because the glass stays broken until the piece is replaced or cleared.
    const cracks = document.createElementNS(SVG_NS, "path");
    let d = "";
    const arms = reduced ? 4 : 7;
    for (let i = 0; i < arms; i++) {
      const a = ((i + 0.5) / arms) * Math.PI * 2 + Math.random() * 0.3;
      let x = at.x;
      let y = at.y;
      d += `M${x.toFixed(1)},${y.toFixed(1)}`;
      // A crack walks outward in two or three kinked segments: straight lines read as scratches.
      const legs = 2 + Math.round(Math.random());
      let ang = a;
      for (let k = 0; k < legs; k++) {
        ang += (Math.random() - 0.5) * 0.7;
        const step = (radius / legs) * (0.5 + Math.random() * 0.8);
        x += Math.cos(ang) * step;
        y += Math.sin(ang) * step;
        d += `L${x.toFixed(1)},${y.toFixed(1)}`;
      }
    }
    cracks.setAttribute("d", d);
    cracks.setAttribute("fill", "none");
    cracks.setAttribute("stroke", "#eaf7ff");
    cracks.setAttribute("stroke-width", "1.1");
    cracks.setAttribute("stroke-opacity", "0.75");
    cracks.setAttribute("stroke-linecap", "round");
    this.root.appendChild(cracks);
    this.lingering.push(cracks);
  }

  /** A coloured glow, e.g. a flame test. */
  glow(at: Vec, color: string, ms = 700): void {
    if (this.destroyed) return;
    const el = document.createElementNS(SVG_NS, "circle");
    el.setAttribute("cx", String(at.x));
    el.setAttribute("cy", String(at.y));
    el.setAttribute("r", "30");
    el.setAttribute("fill", `url(#${this.gradient(color)})`);
    el.style.pointerEvents = "none";
    this.root.appendChild(el);
    this.glows.push({ el, age: 0, life: Math.max(0.05, (this.reduced ? Math.min(ms, 250) : ms) / 1000) });
  }

  /** One cached radial gradient per colour: a flame test fired fifty times must not leave
   *  fifty gradient definitions behind. */
  private gradient(color: string): string {
    const found = this.gradients.get(color);
    if (found) return found;
    const id = `${this.uid}-glow-${this.gradients.size}`;
    const g = document.createElementNS(SVG_NS, "radialGradient");
    g.setAttribute("id", id);
    const a = document.createElementNS(SVG_NS, "stop");
    a.setAttribute("offset", "0%");
    a.setAttribute("stop-color", color);
    a.setAttribute("stop-opacity", "0.95");
    const b = document.createElementNS(SVG_NS, "stop");
    b.setAttribute("offset", "100%");
    b.setAttribute("stop-color", color);
    b.setAttribute("stop-opacity", "0");
    g.append(a, b);
    this.defs?.appendChild(g);
    this.gradients.set(color, id);
    return id;
  }

  /* ---------------- live emitters ---------------- */

  /** Bubbles rising from a point; rate is bubbles per second, colour optional. */
  fizz(at: Vec, rate: number, opts: { color?: string; spread?: number } = {}): void {
    this.live("fizz", at, { rate, color: opts.color ?? "#eaf7ff", spread: opts.spread ?? 7 });
  }

  /** Smoke or steam rising. */
  smoke(at: Vec, opts: { color?: string; rate?: number } = {}): void {
    this.live("smoke", at, { rate: opts.rate ?? 6, color: opts.color ?? "#d7e4ec", spread: 5 });
  }

  /** A flame at a point (burner, or a burning metal), height in px. */
  flame(at: Vec, height = 46): void {
    this.live("flame", at, { rate: 7, color: "#ffb14a", spread: 4, height });
  }

  /** Create or refresh a live emitter. Re-calling it every frame (the intended use) finds the
   *  nearby emitter of the same kind and moves it, instead of stacking new ones. */
  private live(kind: Emitter["kind"], at: Vec, cfg: { rate: number; color: string; spread: number; height?: number }) {
    if (this.destroyed) return;
    let e: Emitter | undefined;
    let best = EMITTER_SNAP_PX * EMITTER_SNAP_PX;
    for (const cand of this.emitters) {
      if (cand.kind !== kind) continue;
      const d = (cand.at.x - at.x) ** 2 + (cand.at.y - at.y) ** 2;
      if (d <= best) {
        best = d;
        e = cand;
      }
    }
    if (e) {
      e.at = at;
      e.rate = cfg.rate;
      e.color = cfg.color;
      e.spread = cfg.spread;
      if (cfg.height !== undefined && cfg.height !== e.height && e.body) {
        // A different height means a different flame: rebuild the body rather than scale it,
        // so the blue cone keeps its proportions.
        e.body.remove();
        e.height = cfg.height;
        e.body = this.buildFlame(e);
      } else if (cfg.height !== undefined) {
        e.height = cfg.height;
      }
      e.ttl = EMITTER_TTL;
      return;
    }
    const made: Emitter = {
      kind,
      at,
      rate: cfg.rate,
      color: cfg.color,
      spread: cfg.spread,
      height: cfg.height ?? 0,
      pending: 0,
      ttl: EMITTER_TTL,
      age: 0,
    };
    if (kind === "flame") made.body = this.buildFlame(made);
    this.emitters.push(made);
  }

  /** The flame body is one persistent shape that is flickered by transform, not a particle
   *  stream: a convincing flame needs a continuous silhouette, and transforming two paths per
   *  frame costs a fraction of what 40 particles would. */
  private buildFlame(e: Emitter): SVGGElement {
    const g = document.createElementNS(SVG_NS, "g");
    const h = e.height || 46;
    const w = h * 0.3;
    const teardrop = (hh: number, ww: number) =>
      `M0,0 C${-ww},${-hh * 0.12} ${-ww * 0.92},${-hh * 0.62} 0,${-hh} C${ww * 0.92},${-hh * 0.62} ${ww},${-hh * 0.12} 0,0 Z`;
    const outer = document.createElementNS(SVG_NS, "path");
    outer.setAttribute("d", teardrop(h, w));
    outer.setAttribute("fill", e.color);
    outer.setAttribute("opacity", "0.55");
    const inner = document.createElementNS(SVG_NS, "path");
    inner.setAttribute("d", teardrop(h * 0.6, w * 0.52));
    inner.setAttribute("fill", "#fff2bf");
    inner.setAttribute("opacity", "0.8");
    // The cool blue cone at the base is what makes it read as a burner rather than a bonfire.
    const base = document.createElementNS(SVG_NS, "path");
    base.setAttribute("d", teardrop(h * 0.3, w * 0.62));
    base.setAttribute("fill", "#7fc9ff");
    base.setAttribute("opacity", "0.45");
    g.append(outer, inner, base);
    g.style.pointerEvents = "none";
    this.root.appendChild(g);
    return g;
  }

  private emit(e: Emitter, dt: number) {
    const reduced = this.reduced;
    // Reduced motion thins the streams rather than cutting them: bubbles and steam are evidence
    // of what the vessel is doing, so a few still rise. Flame sparks are the exception — the
    // flame body already says the burner is lit, so the embers are pure decoration.
    if (reduced && e.kind === "flame") return;
    const rate = reduced ? Math.min(e.rate, 3) : e.rate;
    e.pending += rate * dt;
    // Never let one slow frame fire a burst: at most a few particles per emitter per frame.
    let budget = 4;
    while (e.pending >= 1 && budget-- > 0) {
      e.pending -= 1;
      const jx = (Math.random() - 0.5) * e.spread * 2;
      if (e.kind === "fizz") {
        const r = 1.1 + Math.random() * 2.1;
        const p = this.spawn("circle", {
          x: e.at.x + jx,
          y: e.at.y,
          vx: jx * 0.5,
          vy: -(26 + Math.random() * 40) - r * 6, // bigger bubbles rise faster
          life: 0.9 + Math.random() * 0.9,
          size: r,
          grow: r * 0.4,
          drag: 0.9,
          opacity0: reduced ? 0.5 : 0.8,
        });
        if (!p) return;
        p.el.setAttribute("r", String(r));
        p.el.setAttribute("fill", e.color);
        p.el.setAttribute("fill-opacity", "0.35");
        p.el.setAttribute("stroke", e.color);
        p.el.setAttribute("stroke-width", "0.7");
      } else if (e.kind === "smoke") {
        const r = 4 + Math.random() * 5;
        const p = this.spawn("circle", {
          x: e.at.x + jx,
          y: e.at.y,
          vx: jx * 0.8,
          vy: -(18 + Math.random() * 26),
          life: 1.4 + Math.random() * 1.2,
          size: r,
          grow: 14,
          drag: 0.85,
          opacity0: 0.3,
        });
        if (!p) return;
        p.el.setAttribute("r", String(r));
        p.el.setAttribute("fill", e.color);
      } else {
        // Flame sparks: a handful of short-lived embers lifted by the hot gas.
        const p = this.spawn("circle", {
          x: e.at.x + jx * 0.6,
          y: e.at.y - e.height * 0.3,
          vx: jx,
          vy: -(60 + Math.random() * 90),
          life: 0.3 + Math.random() * 0.4,
          size: 0.8 + Math.random(),
          drag: 0.7,
          gravity: -40,
          opacity0: 0.9,
        });
        if (!p) return;
        p.el.setAttribute("r", String(p.size));
        p.el.setAttribute("fill", "#ffd98a");
      }
    }
  }

  /* ---------------- frame ---------------- */

  /** Advance all live effects; call once per animation frame with seconds elapsed. */
  tick(dt: number): void {
    if (this.destroyed) return;
    const d = Math.min(Math.max(dt, 0), MAX_DT);
    if (d === 0) return;

    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      e.ttl -= d;
      e.age += d;
      if (e.ttl <= 0) {
        if (e.body) e.body.remove();
        this.emitters.splice(i, 1);
        continue;
      }
      if (e.body) {
        // Flicker: two incommensurable sines instead of noise or RNG — stable, cheap, and it
        // never jumps, which a per-frame random scale does.
        const f = this.reduced ? 1 : 1 + 0.07 * Math.sin(e.age * 11.3) + 0.04 * Math.sin(e.age * 19.7);
        const sx = this.reduced ? 1 : 1 + 0.05 * Math.sin(e.age * 13.1);
        e.body.setAttribute("transform", `translate(${e.at.x.toFixed(1)},${e.at.y.toFixed(1)}) scale(${sx.toFixed(3)},${f.toFixed(3)})`);
      }
      this.emit(e, d);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += d;
      if (p.age >= p.life) {
        this.particles.splice(i, 1);
        this.give(p.shape, p.el);
        continue;
      }
      if (!p.settled) {
        // Exponential drag applied as a per-second retention factor, so behaviour does not
        // change with frame rate the way a naive `v *= 0.95` per frame does.
        const keep = p.drag >= 1 ? 1 : Math.pow(p.drag, d);
        p.vx *= keep;
        p.vy = p.vy * keep + p.gravity * d;
        p.x += p.vx * d;
        p.y += p.vy * d;
        p.rot += p.spin * d;
        if (p.grow) p.size += p.grow * d;
        if (p.settles && Math.abs(p.vx) + Math.abs(p.vy) < 6) {
          p.settled = true; // debris has come to rest: stop integrating it entirely
          p.vx = p.vy = p.spin = 0;
        }
        const scale = p.grow ? ` scale(${(p.size / Math.max(p.size - p.grow * p.age, 0.01)).toFixed(3)})` : "";
        p.el.setAttribute("transform", `translate(${p.x.toFixed(1)},${p.y.toFixed(1)}) rotate(${p.rot.toFixed(0)})${scale}`);
      }
      // Fade: hold full opacity for the first third of the life, then ease out. Settled debris
      // only fades over its last fifth, so it looks like it is really lying there.
      const u = p.age / p.life;
      const o = p.opacity0 * (u < 0.65 ? 1 : 1 - (u - 0.65) / 0.35);
      const q = Math.round(o * 50) / 50; // quantise: skip DOM writes for invisible changes
      if (q !== p.wrote) {
        p.el.style.opacity = String(q);
        p.wrote = q;
      }
    }

    for (let i = this.glows.length - 1; i >= 0; i--) {
      const g = this.glows[i];
      g.age += d;
      if (g.age >= g.life) {
        g.el.remove();
        this.glows.splice(i, 1);
        continue;
      }
      const u = g.age / g.life;
      g.el.style.opacity = String(Math.round((1 - u) * 100) / 100);
      g.el.setAttribute("r", (30 * (1 + u * 0.5)).toFixed(1));
    }

    if (this.flashEl && this.flashLife > 0) {
      this.flashAge += d;
      const u = this.flashAge / this.flashLife;
      if (u >= 1) {
        this.flashLife = 0;
        this.flashEl.style.display = "none";
      } else {
        // Squared fade: a linear white fade looks like a slow dissolve, not a flash.
        const peak = this.reduced ? 0.22 : 0.92;
        this.flashEl.style.opacity = (peak * (1 - u) * (1 - u)).toFixed(3);
      }
    }
  }

  /** Remove every effect. */
  clear(): void {
    for (const p of this.particles) this.give(p.shape, p.el);
    this.particles.length = 0;
    for (const e of this.emitters) e.body?.remove();
    this.emitters.length = 0;
    for (const g of this.glows) g.el.remove();
    this.glows.length = 0;
    for (const el of this.lingering) el.remove();
    this.lingering.length = 0;
    if (this.flashEl) {
      this.flashEl.style.display = "none";
      this.flashLife = 0;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.clear();
    this.destroyed = true;
    this.mq?.removeEventListener?.("change", this.onMq);
    this.pool.clear();
    this.gradients.clear();
    this.flashEl?.remove();
    this.flashEl = null;
    this.root.remove();
    this.ownSvg?.remove();
    this.ownSvg = null;
  }
}
