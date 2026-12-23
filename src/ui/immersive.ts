/**
 * Full-screen bench: the 3D lab fills the window and the old side panel becomes
 * floating cards. A card opens when the learner taps the matching kit in the
 * scene (a bottle, the burette, the hot plate, a meter probe, the tube rack) or a
 * button in the dock. The guided practical sits in its own small card that
 * collapses to the current step, and each new observation shows briefly as a toast.
 */
import { isTyping } from "../input/keys";

export type CardKey =
  | "safety"
  | "reagent"
  | "instruments"
  | "heating"
  | "meters"
  | "separation"
  | "titration"
  | "vessel"
  | "observations"
  | "notebook"
  | "green"
  | "help";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class Immersive {
  current: CardKey | null = null;
  /** Called after a card opens (used to start the guided practical from its card). */
  onOpen: (key: CardKey) => void = () => {};
  private toastTimer = 0;
  private panel = $("panel");

  constructor() {
    document.body.classList.add("immersive");
    this.buildGuide();
    this.panel.hidden = true;
    $("card-x").onclick = () => this.close();
    document.querySelectorAll<HTMLButtonElement>("#dock [data-open]").forEach((b) => {
      b.onclick = () => this.toggle(b.dataset.open as CardKey);
    });
    $("readout").onclick = () => this.toggle("vessel");
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !this.current) return;
      this.close();
      // Used up here: the bench must not also put down the reagent. (In a search box, Escape also clears the text.)
      if (!isTyping(e.target)) e.preventDefault();
    });
    this.watchObservations();
    this.setupFullscreen();
    // Backpack: while walking the dock stays out of view (minimal HUD); Tab or I opens it.
    // Going through the controls with the keyboard, which only F6 begins: a button that was merely clicked keeps no hold on Tab.
    let roaming = false;
    window.addEventListener("pointerdown", () => (roaming = false), { capture: true });
    document.addEventListener("keydown", (e) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input, textarea, select")) return;
      // F6 steps from the bench to the controls and back, as in other full-window programs. Among the
      // controls, Tab moves on from one to the next.
      if (e.key === "F6") {
        e.preventDefault();
        const at = document.activeElement as HTMLElement | null;
        if (roaming && at && at !== document.body) return void ((roaming = false), at.blur());
        roaming = true;
        const first = [...document.querySelectorAll<HTMLElement>("#heldbar button, #panel button, #labbar button")].find((b) => b.offsetParent);
        first?.focus();
        return;
      }
      if (e.key === "Tab" && roaming && t !== document.body) return;
      if (e.key === "Tab") {
        e.preventDefault();
        if (document.pointerLockElement) document.exitPointerLock();
        document.body.classList.toggle("backpack");
        this.refreshHints();
      }
    });
    $("bag-btn").onclick = () => {
      document.body.classList.toggle("backpack");
      this.refreshHints();
    };
    new MutationObserver(() => this.refreshHints()).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    this.refreshHints();
  }

  private hintText = "";
  /** Key hints along the bottom, like a game's control strip. */
  refreshHints() {
    const fine = window.matchMedia("(pointer: fine)").matches;
    const walking = document.body.classList.contains("walking");
    const locked = !!document.pointerLockElement;
    const k = (key: string, what: string) => `<span><kbd>${key}</kbd>${what}</span>`;
    let html = "";
    if (!fine) html = walking ? "Drag to look · stick to move · look at something to use it" : "Tap to pick up and use · hold the burette tap to let it run";
    else if (walking)
      html = (locked ? k("Esc", "free the mouse") : k("Click", "look around")) + k("WASD", "move") + k("E", "use") + k("F", "inspect") + k("Tab", "backpack") + k("I", "inventory");
    else html = k("Click", "pick up · pour · use") + k("Hold", "burette tap to run") + k("I", "inventory") + k("Tab", "backpack") + k("F", "focus");
    if (html === this.hintText) return;
    this.hintText = html;
    $("keys").innerHTML = html;
  }

  /** Show one card (closing any other). */
  open(key: CardKey) {
    let title = "";
    this.panel.querySelectorAll<HTMLElement>("[data-card]").forEach((el) => {
      const on = el.dataset.card === key;
      el.hidden = !on;
      // The card's own header names it, so the first section's heading would repeat it.
      el.classList.toggle("lead", on && !title);
      if (on && !title) title = el.dataset.title ?? "";
    });
    if (this.narrow()) this.setGuide(false);
    $("card-title").textContent = title;
    this.panel.hidden = false;
    this.panel.scrollTop = 0;
    this.panel.dataset.card = key;
    this.current = key;
    document.querySelectorAll<HTMLButtonElement>("#dock [data-open]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.open === key)));
    // The scene's own info card and a tool card should not sit on top of each other.
    const info = document.getElementById("hud-card");
    if (info) info.hidden = true;
    this.onOpen(key);
  }

  close() {
    this.panel.hidden = true;
    this.current = null;
    document.querySelectorAll<HTMLButtonElement>("#dock [data-open]").forEach((b) => b.setAttribute("aria-pressed", "false"));
  }

  toggle(key: CardKey) {
    if (this.current === key) this.close();
    else this.open(key);
  }

  /** Short message over the scene, e.g. the newest observation. */
  toast(text: string, kind: "info" | "warning" = "info") {
    const t = $("toast");
    t.textContent = text;
    t.className = `toast ${kind}`;
    t.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (t.hidden = true), kind === "warning" ? 5200 : 3800);
  }

  /** The compact readings chip over the scene. */
  setReadout(html: string) {
    $("readout").innerHTML = html;
  }

  /** Move the practical out of the panel into a floating card that collapses to the current step. */
  private buildGuide() {
    const sec = this.panel.querySelector<HTMLElement>('[data-card="practical"]');
    if (!sec) return;
    const guide = document.createElement("div");
    guide.className = "guide collapsed";
    guide.id = "guide";
    guide.innerHTML = `<button class="guide-head" id="guide-head" aria-expanded="false" title="Show or hide the practical's steps">
      <span aria-hidden="true">📋</span><span class="guide-step" id="guide-step">Free practice</span><span class="chev" aria-hidden="true">▾</span></button>
      <div class="guide-body" id="guide-body"></div>`;
    this.panel.parentElement!.appendChild(guide);
    sec.querySelector("h2")?.remove();
    sec.removeAttribute("data-card");
    $("guide-body").appendChild(sec);
    const head = $("guide-head");
    head.onclick = () => this.setGuide(guide.classList.contains("collapsed"));
    const sync = () => {
      if (document.body.classList.contains("testing")) return; // the test timer owns the header
      const task = $<HTMLSelectElement>("task");
      const next = document.querySelector("#task-body li.next");
      const done = document.querySelector("#task-body .done");
      const label = task.value ? task.selectedOptions[0]?.textContent ?? "" : "";
      $("guide-step").textContent = !task.value
        ? "Free practice · choose a practical"
        : done
          ? `✅ ${label}: complete`
          : next
            ? `Step ${next.textContent?.trim().replace(/^(\d+)\s*/, "$1 · ")}`
            : label;
    };
    new MutationObserver(sync).observe($("task-body"), { childList: true, subtree: true, characterData: true });
    $("task").addEventListener("change", () => {
      sync();
      if ($<HTMLSelectElement>("task").value) this.setGuide(true);
    });
    sync();
  }

  private narrow = () => window.matchMedia("(max-width: 760px)").matches;

  /** Open or collapse the practical card. On a phone only one card shows at a time. */
  setGuide(open: boolean) {
    const guide = document.getElementById("guide");
    if (!guide) return;
    guide.classList.toggle("collapsed", !open);
    $("guide-head").setAttribute("aria-expanded", String(open));
    if (open && this.narrow() && this.current) this.close();
  }

  private mutedUntil = 0;
  /** Skip toasts for a moment, e.g. while the list is redrawn for another vessel. */
  mute(ms = 600) {
    this.mutedUntil = performance.now() + ms;
  }

  /** The newest observation (top of the list) also appears briefly over the scene. */
  private watchObservations() {
    const obs = $("obs");
    const short = (el: HTMLElement | null) => el?.querySelector(".msg")?.textContent?.trim() ?? el?.textContent?.trim() ?? "";
    let last = short(obs.firstElementChild as HTMLElement | null);
    new MutationObserver(() => {
      const top = obs.firstElementChild as HTMLElement | null;
      const text = short(top);
      if (text === last) return;
      last = text;
      if (!top || performance.now() < this.mutedUntil) return;
      this.toast(text, top.classList.contains("warning") ? "warning" : "info");
    }).observe(obs, { childList: true });
  }

  /**
   * Android back button inside the app: close the top-most thing that is open.
   * Returns false when there is nothing left to close, so the app can exit.
   */
  back(): boolean {
    const info = document.getElementById("hud-card");
    if (info && !info.hidden) return (info.hidden = true), true;
    if (this.current) return this.close(), true;
    if (document.body.classList.contains("backpack")) return document.body.classList.remove("backpack"), this.refreshHints(), true;
    const guide = document.getElementById("guide");
    if (guide && !guide.classList.contains("collapsed")) return this.setGuide(false), true;
    return false;
  }

  private setupFullscreen() {
    const b = $("fs-btn");
    // Inside the mobile app the app itself is full screen.
    if (!document.fullscreenEnabled || new URLSearchParams(location.search).has("app")) {
      b.hidden = true;
      return;
    }
    b.onclick = () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen().catch(() => {});
    };
    document.addEventListener("fullscreenchange", () => {
      b.textContent = document.fullscreenElement ? "🗗" : "⛶";
      b.title = document.fullscreenElement ? "Leave full screen" : "Full screen";
    });
  }
}
