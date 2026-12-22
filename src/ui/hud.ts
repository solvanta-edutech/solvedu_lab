/**
 * On-screen controls over the 3D view: where you are, tap-to-go buttons, the walk/bench
 * toggle, a joystick for phones, and a card for the bottle or apparatus you tapped.
 */
import type { Walker } from "../scene/walk";

export interface CardAction {
  label: string;
  primary?: boolean;
  run: () => void;
}

export interface HudHooks {
  goTo(spot: string): void;
  setMode(mode: "bench" | "walk"): void;
}

const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

export class Hud {
  private el: HTMLElement;

  constructor(host: HTMLElement, private walker: Walker, private hooks: HudHooks) {
    this.el = document.createElement("div");
    this.el.className = "hud";
    this.el.innerHTML = `
      <div class="hud-top">
        <span class="hud-place" id="hud-place" aria-live="polite">Your bench</span>
        <button class="hud-btn" id="hud-mode" title="Walk around the lab">🚶 Walk around</button>
      </div>
      <nav class="hud-go" id="hud-go" aria-label="Go to">
        <button data-go="bench" title="Walk back to the active workstation">🧪 Bench</button>
        <button data-go="stockroom" title="Chemical stockroom">📦 Stockroom</button>
        <button data-go="store" title="Equipment store">🧰 Equipment</button>
        <button data-go="safety" title="Eye wash, shower, extinguisher, first aid">🚿 Safety</button>
        <button data-go="fume" title="Fume cupboards">🌬 Fume cupboards</button>
        <button data-go="instruments" title="Clinical and analytical instrument room">🔬 Instruments</button>
      </nav>
      <div class="hud-ws" id="hud-ws"><span id="hud-ws-text" aria-live="polite"></span><span class="hud-ws-cap" id="hud-ws-cap"></span><button id="hud-tidy" type="button" title="Put the equipment on this bench in its storage places">Tidy bench</button></div>
      <div class="hud-tray" id="hud-tray"></div>
      <div class="hud-sw" id="hud-sw" hidden></div>
      <div class="hud-help" id="hud-help">Drag to look · tap the floor to walk there · WASD / arrow keys</div>
      <div class="joy" id="joy" aria-hidden="true"><div class="joy-knob" id="joy-knob"></div></div>
      <div class="hud-card" id="hud-card" role="dialog" aria-modal="false" hidden></div>`;
    host.appendChild(this.el);

    $<HTMLButtonElement>("#hud-mode", this.el).onclick = () => {
      const walking = this.el.classList.contains("walking");
      hooks.setMode(walking ? "bench" : "walk");
    };
    this.el.querySelectorAll<HTMLButtonElement>("[data-go]").forEach((b) => (b.onclick = () => hooks.goTo(b.dataset.go!)));
    this.bindJoystick();
  }

  setPlace(text: string, walking: boolean) {
    $("#hud-place", this.el).textContent = text;
    this.el.classList.toggle("walking", walking);
    const m = $<HTMLButtonElement>("#hud-mode", this.el);
    m.textContent = walking ? "🧪 Work at bench" : "🚶 Walk around";
    m.title = walking ? "Walk to the active workstation and work there" : "Walk around the lab";
    if (!walking) this.hideCard();
  }

  /** Stopwatch digits over the 3D view (null hides them). */
  setStopwatch(text: string | null) {
    const el = $("#hud-sw", this.el);
    el.hidden = text === null;
    if (text !== null) el.textContent = `⏱ ${text}`;
  }

  /** Tidy Bench was pressed (Stage 4B). */
  onTidy: () => void = () => {};

  /** The active workstation, e.g. "Active workstation: Bench 2A". */
  setWorkstation(name: string, detail: string) {
    const el = $("#hud-ws", this.el);
    $("#hud-ws-text", this.el).textContent = `Active workstation: ${name}`;
    el.title = detail;
    const b = $<HTMLButtonElement>("#hud-tidy", this.el);
    b.onclick = () => this.onTidy();
  }

  /** How much room the active bench has left; `full` marks it as out of space. Empty hides it. */
  setCapacity(text: string, full: boolean, tidy: boolean) {
    const c = $("#hud-ws-cap", this.el);
    c.textContent = text;
    c.hidden = !text;
    $("#hud-ws", this.el).classList.toggle("full", full);
    $<HTMLButtonElement>("#hud-tidy", this.el).hidden = !tidy;
  }

  setTray(text: string) {
    $("#hud-tray", this.el).textContent = text;
  }

  flash(text: string) {
    const h = $("#hud-help", this.el);
    h.textContent = text;
    h.classList.add("flash");
    window.setTimeout(() => {
      h.classList.remove("flash");
      h.textContent = "Drag to look · tap the floor to walk there · WASD / arrow keys";
    }, 3500);
  }

  showCard(title: string, body: string, actions: CardAction[]) {
    const c = $("#hud-card", this.el);
    c.innerHTML = `<button class="hud-x" aria-label="Close">✕</button><h3>${title}</h3><div class="hud-card-body">${body}</div><div class="hud-actions"></div>`;
    const row = $(".hud-actions", c);
    for (const a of actions) {
      const b = document.createElement("button");
      b.textContent = a.label;
      if (a.primary) b.className = "primary";
      b.onclick = () => {
        a.run();
      };
      row.appendChild(b);
    }
    $<HTMLButtonElement>(".hud-x", c).onclick = () => this.hideCard();
    c.hidden = false;
  }

  /** Close the info card if it is open; true if it was. */
  closeCard(): boolean {
    const c = $("#hud-card", this.el);
    if (c.hidden) return false;
    this.hideCard();
    return true;
  }

  hideCard() {
    $("#hud-card", this.el).hidden = true;
  }

  private bindJoystick() {
    const joy = $("#joy", this.el);
    const knob = $("#joy-knob", this.el);
    let id: number | null = null;
    let cx = 0;
    let cy = 0;
    const R = 42;
    const set = (dx: number, dy: number) => {
      const d = Math.hypot(dx, dy);
      const k = d > R ? R / d : 1;
      knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      this.walker.stick.x = (dx * k) / R;
      this.walker.stick.y = -(dy * k) / R;
    };
    joy.addEventListener("pointerdown", (e) => {
      id = e.pointerId;
      joy.setPointerCapture(e.pointerId);
      const r = joy.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
      set(e.clientX - cx, e.clientY - cy);
      e.stopPropagation();
    });
    joy.addEventListener("pointermove", (e) => {
      if (e.pointerId === id) set(e.clientX - cx, e.clientY - cy);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      set(0, 0);
    };
    joy.addEventListener("pointerup", end);
    joy.addEventListener("pointercancel", end);
  }
}
