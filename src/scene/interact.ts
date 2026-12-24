/**
 * Game-style interaction layer, modelled on how third-person action games such as
 * The Last of Us show what can be used: things you can use glint softly when they
 * are nearby, the one you are looking at (or pointing at, at the bench) is framed
 * with corner brackets, and a prompt beside it names the action and its key:
 * "E  Take  Hydrochloric acid", "F  Inspect". Each pick-up is confirmed in a short
 * notification feed on the right. On touch screens a large action button carries
 * the same prompt.
 *
 * Everything here is HTML laid over the WebGL canvas, positioned each frame from
 * projected 3D points, so no scene materials are changed.
 */
import * as THREE from "three";

export interface Focus {
  /** The object to frame. */
  obj: THREE.Object3D;
  /** What it is, e.g. "Hydrochloric acid, 0.1 M". */
  name: string;
  /** The main action, e.g. "Take", "Use bench", "Add to beaker". */
  verb: string;
  /** Second action on F, e.g. "Inspect". */
  alt?: string;
  /** What does the second action, when it is not F (then `inspect` is not used). */
  altKey?: string;
  /** A reading that changes while the prompt is up (shown beside the name, not announced). */
  live?: string;
  /** Key hint for the main action: "E" while walking, "Click" at the bench. */
  key?: string;
  run(): void;
  inspect?(): void;
  /** Stable identity so the prompt does not flicker when the same thing stays in view. */
  id: string;
}

const box = new THREE.Box3();
const v = new THREE.Vector3();
const corners = Array.from({ length: 8 }, () => new THREE.Vector3());
const GLINTS = 14;

export class InteractOverlay {
  readonly el: HTMLDivElement;
  private brackets: HTMLDivElement;
  private prompt: HTMLDivElement;
  private reticle: HTMLDivElement;
  private actBtn: HTMLButtonElement;
  private altBtn: HTMLButtonElement;
  private feed: HTMLDivElement;
  private glints: HTMLDivElement[] = [];
  private shownId = "";
  private liveEl: HTMLElement | null = null;
  /** The prompt's size, measured once for each thing it says (measuring makes the browser lay the page out). */
  private size: [number, number] | null = null;
  private at = "";
  focus: Focus | null = null;

  constructor(host: HTMLElement) {
    this.el = document.createElement("div");
    this.el.className = "ix";
    this.el.innerHTML = `
      <div class="ix-glints"></div>
      <div class="ix-brackets" hidden><i></i><i></i><i></i><i></i></div>
      <div class="ix-prompt" hidden role="status" aria-live="polite"></div>
      <div class="ix-reticle" hidden></div>
      <div class="ix-feed" aria-live="polite"></div>
      <div class="ix-touch">
        <button class="ix-alt" hidden></button>
        <button class="ix-act" hidden></button>
      </div>`;
    host.appendChild(this.el);
    this.brackets = this.el.querySelector(".ix-brackets")!;
    this.prompt = this.el.querySelector(".ix-prompt")!;
    this.reticle = this.el.querySelector(".ix-reticle")!;
    this.feed = this.el.querySelector(".ix-feed")!;
    this.actBtn = this.el.querySelector(".ix-act")!;
    this.altBtn = this.el.querySelector(".ix-alt")!;
    const gl = this.el.querySelector(".ix-glints")!;
    for (let i = 0; i < GLINTS; i++) {
      const g = document.createElement("div");
      g.className = "ix-glint";
      g.style.animationDelay = `${(i * 0.37) % 2.2}s`;
      g.hidden = true;
      gl.appendChild(g);
      this.glints.push(g);
    }
    this.actBtn.onclick = () => this.focus?.run();
    this.altBtn.onclick = () => this.focus?.inspect?.();
  }

  /** Centre dot while walking: shows where "looking at" points. */
  setReticle(on: boolean) {
    this.reticle.hidden = !on;
  }

  /** Large on-screen buttons for touch screens (walking mode). */
  setTouchButtons(on: boolean) {
    this.el.classList.toggle("touch", on);
  }

  setFocus(f: Focus | null) {
    this.focus = f;
    this.reticle.classList.toggle("hot", !!f);
    const id = f ? `${f.id}|${f.verb}|${f.name}|${f.alt ?? ""}|${f.key ?? ""}` : "";
    if (f?.live !== undefined && this.liveEl && id === this.shownId && this.liveEl.textContent !== f.live) {
      this.liveEl.textContent = f.live;
      this.size = null;
    }
    if (id === this.shownId) return;
    const pop = f?.id !== this.shownId.split("|")[0];
    this.shownId = id;
    this.size = null;
    this.at = "";
    this.liveEl = null;
    if (!f) {
      this.brackets.hidden = this.prompt.hidden = this.actBtn.hidden = this.altBtn.hidden = true;
      return;
    }
    const key = f.key ?? "E";
    this.prompt.innerHTML =
      `<div class="ix-name">${esc(f.name)}${f.live !== undefined ? ` <span class="ix-live" aria-hidden="true">${esc(f.live)}</span>` : ""}</div>` +
      `<div class="ix-row"><kbd class="${key.length > 1 ? "wide" : ""}">${esc(key)}</kbd>${esc(f.verb)}</div>` +
      (f.alt && (f.inspect || f.altKey) ? `<div class="ix-row dim"><kbd class="${f.altKey ? "wide" : ""}">${esc(f.altKey ?? "F")}</kbd>${esc(f.alt)}</div>` : "");
    this.liveEl = this.prompt.querySelector<HTMLElement>(".ix-live");
    this.actBtn.textContent = f.verb;
    this.actBtn.hidden = false;
    this.altBtn.textContent = f.alt ?? "";
    this.altBtn.hidden = !(f.alt && f.inspect);
    this.prompt.hidden = this.brackets.hidden = false;
    if (!pop) return;
    this.prompt.classList.remove("pop");
    void this.prompt.offsetWidth; // restart the pop-in animation
    this.prompt.classList.add("pop");
  }

  /** Re-position brackets and prompt over the focused object. */
  place(camera: THREE.Camera, w: number, h: number) {
    const f = this.focus;
    if (!f) return;
    box.setFromObject(f.obj);
    if (box.isEmpty()) return;
    const { min, max } = box;
    let i = 0;
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners[i++].set(x, y, z);
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity, behind = 0;
    for (const c of corners) {
      v.copy(c).project(camera);
      if (v.z > 1) behind++;
      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;
      l = Math.min(l, sx); r = Math.max(r, sx); t = Math.min(t, sy); b = Math.max(b, sy);
    }
    if (behind === 8) {
      this.brackets.hidden = this.prompt.hidden = true;
      this.at = "";
      return;
    }
    // Keep a sensible size: tiny objects still get a visible frame; huge ones are clipped to the view.
    const pad = 6;
    l = Math.max(4, l - pad); t = Math.max(4, t - pad); r = Math.min(w - 4, r + pad); b = Math.min(h - 4, b + pad);
    if (r - l < 28) { const c = (l + r) / 2; l = c - 14; r = c + 14; }
    if (b - t < 28) { const c = (t + b) / 2; t = c - 14; b = c + 14; }
    const at = `${l.toFixed(1)},${t.toFixed(1)},${r.toFixed(1)},${b.toFixed(1)},${w},${h}`;
    if (at === this.at && this.size) return; // nothing has moved
    this.at = at;
    const s = this.brackets.style;
    s.transform = `translate(${l}px, ${t}px)`;
    s.width = `${r - l}px`;
    s.height = `${b - t}px`;
    this.brackets.hidden = false;
    // Prompt to the right of the frame, or to the left if there is no room.
    this.prompt.hidden = false;
    this.size ??= [this.prompt.offsetWidth || 180, this.prompt.offsetHeight || 60];
    const [pw, ph] = this.size;
    let px = r + 12;
    if (px + pw > w - 8) px = l - 12 - pw;
    if (px < 8) px = Math.min(w - pw - 8, Math.max(8, (l + r) / 2 - pw / 2));
    const py = Math.min(h - ph - 90, Math.max(8, (t + b) / 2 - ph / 2));
    this.prompt.style.transform = `translate(${px}px, ${py}px)`;
  }

  /** Soft glints on usable things nearby (walking mode), like item glints in action games. */
  placeGlints(points: THREE.Vector3[], camera: THREE.Camera, w: number, h: number) {
    let n = 0;
    for (const p of points) {
      if (n >= GLINTS) break;
      v.copy(p).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
      const g = this.glints[n++];
      g.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h}px)`;
      g.hidden = false;
    }
    for (; n < GLINTS; n++) this.glints[n].hidden = true;
  }

  hideGlints() {
    for (const g of this.glints) g.hidden = true;
  }

  /** Pick-up notification ("+ Hydrochloric acid, 0.1 M  → your bench"). */
  notify(text: string, icon = "＋") {
    const row = document.createElement("div");
    row.className = "ix-note";
    row.innerHTML = `<span class="ic">${esc(icon)}</span><span>${esc(text)}</span>`;
    this.feed.prepend(row);
    while (this.feed.children.length > 4) this.feed.lastElementChild!.remove();
    setTimeout(() => row.classList.add("out"), 3200);
    setTimeout(() => row.remove(), 3700);
  }
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
