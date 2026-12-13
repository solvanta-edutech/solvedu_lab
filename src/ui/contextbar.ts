/**
 * A compact strip under the app bar that names the selected object and offers only the
 * actions that make sense for it. Detailed information still lives in the existing cards.
 */
export interface ContextAction {
  label: string;
  title?: string;
  primary?: boolean;
  run: () => void;
}

export interface ContextInfo {
  name: string;
  meta: string;
  swatch?: string;
  actions: ContextAction[];
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;

export class ContextBar {
  private el: HTMLElement;
  private nameEl: HTMLElement;
  private metaEl: HTMLElement;
  private swatchEl: HTMLElement;
  private actionsEl: HTMLElement;

  constructor(private onClear: () => void = () => {}) {
    this.el = $("contextbar")!;
    this.nameEl = $("ctx-name")!;
    this.metaEl = $("ctx-meta")!;
    this.swatchEl = $("ctx-swatch")!;
    this.actionsEl = $("ctx-actions")!;
    $("ctx-x")!.addEventListener("click", () => this.hide());
  }

  get isOpen() {
    return !this.el.hidden;
  }

  show(info: ContextInfo) {
    this.nameEl.textContent = info.name;
    this.metaEl.textContent = info.meta;
    this.swatchEl.style.background = info.swatch ?? "transparent";
    this.swatchEl.style.display = info.swatch ? "block" : "none";
    this.actionsEl.innerHTML = "";
    for (const a of info.actions) {
      const b = document.createElement("button");
      b.textContent = a.label;
      if (a.title) b.title = a.title;
      if (a.primary) b.className = "primary";
      b.addEventListener("click", a.run);
      this.actionsEl.appendChild(b);
    }
    this.el.hidden = false;
    document.body.classList.add("has-context");
  }

  hide() {
    if (this.el.hidden) return;
    this.el.hidden = true;
    document.body.classList.remove("has-context");
    this.onClear();
  }
}
