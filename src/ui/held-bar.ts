/**
 * Stage B2: the bar that says what is being kept in the hand, with the controls that apply to it now.
 * Every control only passes an intention to the scene, which decides whether it is allowed.
 */
export interface HeldView {
  name: string;
  /** Held over this mouth, ready to pour. */
  over: string | null;
  /** Everywhere it can be taken, for those who cannot tap the spot itself. */
  places: { id: string; label: string }[];
}

export interface HeldActions {
  setDown(): void;
  putBack(): void;
  turn(degrees: number): void;
  moveTo(id: string): void;
  /** 0 is upright, 1 is right over. */
  tilt(fraction: number): void;
  level(): void;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** A fuller hint is given this many times, then not again. */
const TEACH = 3;

export class HeldBar {
  readonly el = document.createElement("div");
  private text: HTMLElement;
  private slider: HTMLInputElement;
  private tiltRow: HTMLElement;
  private move: HTMLSelectElement;
  private shown = "";

  constructor(host: HTMLElement, private act: HeldActions) {
    this.el.className = "heldbar";
    this.el.id = "heldbar";
    this.el.hidden = true;
    this.el.innerHTML = `
      <p class="hb-text" role="status" aria-live="polite"></p>
      <label class="hb-tilt" hidden><span>Tilt to pour</span><input type="range" min="0" max="100" value="0" aria-label="Tilt to pour. It comes level when you let go" /></label>
      <div class="hb-row">
        <button type="button" data-hb="left" title="Turn left ([)" aria-label="Turn left">⟲</button>
        <button type="button" data-hb="right" title="Turn right (])" aria-label="Turn right">⟳</button>
        <select aria-label="Move it to"></select>
        <button type="button" data-hb="down" class="primary" title="Set it down (Space)">Set down</button>
        <button type="button" data-hb="back" title="Put it back where it was (Esc)">Put back</button>
      </div>`;
    host.appendChild(this.el);
    this.text = this.el.querySelector(".hb-text")!;
    this.tiltRow = this.el.querySelector(".hb-tilt")!;
    this.slider = this.el.querySelector("input")!;
    this.move = this.el.querySelector("select")!;
    this.el.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-hb]")?.dataset.hb;
      if (b === "left") act.turn(-15);
      else if (b === "right") act.turn(15);
      else if (b === "down") act.setDown();
      else if (b === "back") act.putBack();
      // After a click or a tap, the keys go on working the glass and not the button.
      if (b && e.detail > 0) (document.activeElement as HTMLElement | null)?.blur();
    });
    this.move.addEventListener("change", () => {
      const id = this.move.value;
      this.move.value = "";
      this.move.blur(); // so the next key works the glass, not the list
      if (id) act.moveTo(id);
    });
    // The slider pours only while it is held: every way of letting go brings the glass level.
    this.slider.addEventListener("input", () => act.tilt(Number(this.slider.value) / 100));
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture", "change", "blur", "keyup"]) this.slider.addEventListener(ev, () => this.spring());
  }

  private spring() {
    if (this.slider.value === "0") return;
    this.slider.value = "0";
    this.act.level();
  }

  show(v: HeldView | null) {
    const sig = v ? JSON.stringify(v) : "";
    if (sig === this.shown) return;
    this.shown = sig;
    this.el.hidden = !v;
    document.body.classList.toggle("keeping", !!v);
    if (!v) {
      this.slider.value = "0";
      return;
    }
    this.text.innerHTML = v.over
      ? `<b>${esc(v.name)}</b> over the ${esc(v.over.toLowerCase())}. ${this.teach("over", "Hold the slider, or press the glass and slide up. Let go to stop.", "Tilt to pour; let go to stop.")}`
      : `Holding: <b>${esc(v.name)}</b>. ${this.teach("hold", "Tap the bench to set it down, or other glassware to pour.", "Tap the bench to set it down.")}`;
    this.tiltRow.hidden = !v.over;
    this.move.innerHTML = `<option value="">Move to…</option>` + v.places.map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join("");
  }

  /** The longer words the first few times (unless hints are off), the short ones after that. */
  private teach(key: string, long: string, short: string): string {
    if (document.body.classList.contains("no-hints")) return short;
    try {
      const k = `edulabs-taught-${key}`;
      const n = Number(localStorage.getItem(k) ?? 0);
      if (n >= TEACH) return short;
      localStorage.setItem(k, String(n + 1));
    } catch {
      /* storage unavailable: keep explaining */
    }
    return long;
  }
}
