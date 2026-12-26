/**
 * "Wearing": three small buttons that always show which safety gear the learner has on. Lit when worn,
 * dim when not; a tap puts it on or takes it off. It only shows the state: main.ts keeps it.
 */
import type { PPEKey } from "../features/safety";
import { GEAR, GEAR_NAME, gearVerb } from "../scene/gear-motion";
import "../wearing.css";

const ICON: Record<PPEKey, string> = {
  coat: '<path d="M9 3.5 4.5 6 2.5 14l2.6.8L6 11.5V21h12v-9.5l.9 3.3 2.6-.8-2-8L15 3.5"/><path d="M9 3.5 12 10l3-6.5M12 10v11M14.5 15.5h2M7.5 15.5h2"/>',
  goggles: '<path d="M2 9.5h2M20 9.5h2"/><path d="M4 9.2C4 7.4 5 6.8 6.6 6.8h10.8c1.6 0 2.6.6 2.6 2.4v3.6c0 2.4-1.2 4-3.4 4-2.6 0-2.6-2.6-4.6-2.6s-2 2.6-4.6 2.6C5.2 16.8 4 15.2 4 12.8z"/><path d="m7.4 12 2-2.6M15.2 12l2-2.6"/>',
  gloves: '<path d="M8 21v-4.2L4.6 12c-1-1.5.9-2.8 2-1.6l1.6 1.8v-7c0-1.6 2.3-1.6 2.3 0V4c0-1.6 2.4-1.6 2.4 0v1c0-1.5 2.3-1.5 2.3 0v2c0-1.5 2.2-1.4 2.2 0v7c0 1.8-.6 2.6-1.2 3.6V21z"/><path d="M8 18.2h8.2M10.5 5.2v5M12.9 5v5M15.2 7v3.5"/>',
};

export class Wearing {
  private readonly el = document.createElement("div");
  private readonly count: HTMLElement;
  private readonly glimpse = document.createElement("div");

  constructor(host: HTMLElement, onTap: (k: PPEKey) => void) {
    this.el.id = "wearing";
    this.el.className = "wearing";
    this.el.setAttribute("role", "group");
    this.el.setAttribute("aria-label", "Safety gear you are wearing");
    this.el.innerHTML =
      `<span class="wear-word">Wearing<b></b></span>` +
      GEAR.map((k) => `<button type="button" data-wear="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg></button>`).join("");
    this.count = this.el.querySelector("b")!;
    this.el.querySelectorAll<HTMLButtonElement>("button").forEach((b) => (b.onclick = () => onTap(b.dataset.wear as PPEKey)));
    this.glimpse.className = "goggle-edge";
    this.glimpse.setAttribute("aria-hidden", "true");
    host.append(this.el, this.glimpse);
  }

  show(worn: Record<PPEKey, boolean>) {
    for (const k of GEAR) {
      const b = this.el.querySelector<HTMLButtonElement>(`[data-wear="${k}"]`)!;
      b.setAttribute("aria-pressed", String(worn[k]));
      b.setAttribute("aria-label", GEAR_NAME[k]);
      b.title = gearVerb(k, worn[k]);
    }
    const n = GEAR.filter((k) => worn[k]).length;
    this.count.textContent = `${n} of ${GEAR.length}`;
    this.el.classList.toggle("ready", n === GEAR.length);
  }

  /** Goggles just went on: their edge shows for a moment round the picture, never over its middle. */
  gogglesOn() {
    this.glimpse.classList.remove("on");
    void this.glimpse.offsetWidth; // start again
    this.glimpse.classList.add("on");
  }
}
