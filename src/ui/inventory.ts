/**
 * A single searchable inventory drawer for chemicals and equipment.
 *
 * It is deliberately a view over the existing data: `items.json`, the chemical inventory
 * records and `apparatus.json`. Collection, selection and return are delegated to the same
 * functions the 3D bench already uses, so the drawer cannot drift from the simulation.
 */
import { isTyping } from "../input/keys";
import type { Item } from "../engine/types";
import type { Apparatus } from "../scene/world";
import { recordFor } from "../data/inventory";

export type InventoryTab = "chemicals" | "equipment";

export interface ChemicalState {
  /** True when the bottle lives in the stockroom (rather than already on the bench shelf). */
  stock: boolean;
  /** True when a stockroom bottle has been carried to the bench tray. */
  onTray: boolean;
  selected: boolean;
  /** Where it stands, e.g. "On Bench 2A" (Stage 4A). */
  place?: string;
}

export interface EquipmentState {
  collected: boolean;
  status: "works" | "phase2";
  /** Where it is, e.g. "On Bench 2A", "With you (hand kit)", "Wall bench (shared)" (Stage 4A). */
  place?: string;
}

export interface InventoryHooks {
  chemicalState: (id: string) => ChemicalState;
  selectChemical: (id: string, openCard: boolean) => void;
  returnChemical: (id: string) => void;
  equipmentState: (id: string) => EquipmentState;
  collectEquipment: (id: string) => void;
  returnEquipment: (id: string) => void;
  useEquipment: (id: string) => void;
  notify: (text: string) => void;
}

const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T | null;

export class InventoryDrawer {
  readonly el: HTMLElement;
  private tab: InventoryTab = "chemicals";
  private category = "all";
  private query = "";
  private listEl: HTMLElement;
  private catsEl: HTMLElement;
  private countEl: HTMLElement;
  private searchEl: HTMLInputElement;

  constructor(
    private items: Item[],
    private apparatus: Apparatus[],
    private apparatusCategories: { id: string; name: string }[],
    private hooks: InventoryHooks,
  ) {
    const el = document.createElement("aside");
    el.id = "inventory";
    el.className = "inventory";
    el.hidden = true;
    el.setAttribute("aria-label", "Laboratory inventory");
    el.innerHTML = `
      <div class="inv-head">
        <div><b>Inventory</b><small id="inv-count"></small></div>
        <button class="inv-x" id="inv-x" aria-label="Close inventory">✕</button>
      </div>
      <div class="inv-tabs" role="tablist" aria-label="Inventory type">
        <button role="tab" data-inv-tab="chemicals" aria-selected="true" class="on">Chemicals <span id="inv-chemical-count"></span></button>
        <button role="tab" data-inv-tab="equipment" aria-selected="false">Equipment <span id="inv-equipment-count"></span></button>
      </div>
      <label class="inv-search"><span aria-hidden="true">⌕</span><input type="search" id="inv-q" placeholder="Search name, formula or category" aria-label="Search inventory" autocomplete="off" /></label>
      <div class="inv-cats" id="inv-cats" role="group" aria-label="Inventory categories"></div>
      <div class="inv-list" id="inv-list"></div>
      <p class="inv-foot">Bottles from the stockroom, and glassware and heaters you collect, are set out on the bench you are working at. Pipettes, cylinders and the tool tile go with you. The bench-shelf reagents, the waste container, the balance and the volumetric flask are shared, on the wall bench. Other apparatus waits on the side bench.</p>`;
    document.body.appendChild(el);
    this.el = el;
    this.listEl = $("#inv-list", el)!;
    this.catsEl = $("#inv-cats", el)!;
    this.countEl = $("#inv-count", el)!;
    this.searchEl = $<HTMLInputElement>("#inv-q", el)!;

    $("#inv-x", el)!.addEventListener("click", () => this.close());
    el.querySelectorAll<HTMLButtonElement>("[data-inv-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        this.tab = b.dataset.invTab as InventoryTab;
        this.category = "all";
        this.render();
      });
    });
    this.searchEl.addEventListener("input", () => {
      this.query = this.searchEl.value.trim().toLowerCase();
      this.renderList();
    });
    this.catsEl.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-cat]");
      if (!b) return;
      this.category = b.dataset.cat!;
      this.renderCats();
      this.renderList();
    });
    this.listEl.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-inv-act]");
      if (!b) return;
      const row = b.closest<HTMLElement>(".inv-row");
      const id = row?.dataset.id;
      if (!id) return;
      const act = b.dataset.invAct;
      if (this.tab === "chemicals") {
        if (act === "select") this.hooks.selectChemical(id, true);
        else if (act === "carry") this.hooks.selectChemical(id, false);
        else if (act === "return") this.hooks.returnChemical(id);
      } else {
        if (act === "collect") this.hooks.collectEquipment(id);
        else if (act === "return") this.hooks.returnEquipment(id);
        else if (act === "use") this.hooks.useEquipment(id);
      }
      this.render();
    });
    document.addEventListener("pointerdown", (e) => {
      if (this.el.hidden) return;
      const target = e.target as HTMLElement;
      if (this.el.contains(target) || target.closest("#lb-inventory")) return;
      this.close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !this.isOpen) return;
      this.close();
      // Used up here: the bench must not also put down the reagent. (In a search box, Escape also clears the text.)
      if (!isTyping(e.target)) e.preventDefault();
    });
    this.render();
  }

  get isOpen() {
    return !this.el.hidden;
  }

  open() {
    this.el.hidden = false;
    document.body.classList.add("inventory-open");
    this.render();
    window.setTimeout(() => this.searchEl.focus({ preventScroll: true }), 30);
  }

  close() {
    this.el.hidden = true;
    document.body.classList.remove("inventory-open");
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  /** Refresh the open drawer after the bench changes (or update the header counts). */
  sync() {
    if (this.isOpen) this.render();
  }

  private chemCategory(item: Item): string {
    return recordFor(item)?.category ?? (item.shelf === "stock" ? "Stockroom" : "Bench reagents");
  }

  private equipmentCategory(id: string): string {
    return this.apparatusCategories.find((c) => c.id === id)?.name ?? id;
  }

  private allCategories(): { id: string; label: string; count: number }[] {
    const counts = new Map<string, number>();
    if (this.tab === "chemicals") {
      for (const item of this.items) counts.set(this.chemCategory(item), (counts.get(this.chemCategory(item)) ?? 0) + 1);
    } else {
      for (const a of this.apparatus) counts.set(this.equipmentCategory(a.category), (counts.get(this.equipmentCategory(a.category)) ?? 0) + 1);
    }
    return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([id, count]) => ({ id, label: id, count }));
  }

  private render() {
    this.el.querySelectorAll<HTMLButtonElement>("[data-inv-tab]").forEach((b) => {
      const on = b.dataset.invTab === this.tab;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
    });
    $("#inv-chemical-count", this.el)!.textContent = `(${this.items.length})`;
    $("#inv-equipment-count", this.el)!.textContent = `(${this.apparatus.length})`;
    this.countEl.textContent =
      this.tab === "chemicals"
        ? `${this.items.length} reagents from the shelf, stockroom and teacher's store`
        : `${this.apparatus.length} items in the equipment store`;
    this.searchEl.placeholder = this.tab === "chemicals" ? "Search name, formula or category" : "Search apparatus, use or category";
    this.renderCats();
    this.renderList();
  }

  private renderCats() {
    const cats = this.allCategories();
    const total = cats.reduce((n, c) => n + c.count, 0);
    this.catsEl.innerHTML =
      `<button data-cat="all" class="${this.category === "all" ? "on" : ""}" aria-pressed="${this.category === "all"}">All <span>${total}</span></button>` +
      cats
        .map(
          (c) =>
            `<button data-cat="${esc(c.id)}" class="${this.category === c.id ? "on" : ""}" aria-pressed="${this.category === c.id}">${esc(c.label)} <span>${c.count}</span></button>`,
        )
        .join("");
  }

  private matches(text: string) {
    return !this.query || text.toLowerCase().includes(this.query);
  }

  private renderList() {
    if (this.tab === "chemicals") this.renderChemicals();
    else this.renderEquipment();
  }

  private renderChemicals() {
    const rows: string[] = [];
    for (const item of this.items) {
      const cat = this.chemCategory(item);
      if (this.category !== "all" && cat !== this.category) continue;
      const rec = recordFor(item);
      const state = this.hooks.chemicalState(item.id);
      const search = [item.name, item.label, item.formula, item.chemId, cat, rec?.chemical_name].filter(Boolean).join(" ");
      if (!this.matches(search)) continue;
      const signal = rec?.label.signal_word;
      const flag = signal === "Danger" ? `<span class="inv-flag danger">Danger</span>` : signal === "Warning" ? `<span class="inv-flag warning">Warning</span>` : "";
      const place = state.stock ? (state.onTray ? state.place ?? "At your bench" : "Stockroom") : "Wall bench shelf (shared)";
      const action = !state.stock
        ? `<button data-inv-act="select">Use</button>`
        : state.onTray
          ? `<button data-inv-act="select">Use</button><button data-inv-act="return" class="ghost">Return</button>`
          : `<button data-inv-act="carry">Carry to bench</button>`;
      rows.push(`<article class="inv-row${state.selected ? " selected" : ""}" data-id="${esc(item.id)}">
        <span class="inv-swatch" style="background:${esc(item.color)}" aria-hidden="true"></span>
        <div class="inv-info"><b>${esc(item.name)}</b><small>${esc(item.formula)} ${rec ? `· ${esc(rec.chemical_id)}` : ""}</small>
          <div class="inv-meta"><span>${esc(cat)}</span><span class="${state.onTray || !state.stock ? "ok" : ""}">${place}</span>${flag}</div>
        </div>
        <div class="inv-actions">${action}<button data-inv-act="select" class="ghost" title="Open the safety sheet and detailed actions">Info</button></div>
      </article>`);
    }
    this.listEl.innerHTML = rows.length ? rows.join("") : `<p class="inv-empty">No chemical matches that search.</p>`;
  }

  private renderEquipment() {
    const rows: string[] = [];
    for (const a of this.apparatus) {
      const cat = this.equipmentCategory(a.category);
      if (this.category !== "all" && cat !== this.category) continue;
      const state = this.hooks.equipmentState(a.id);
      if (!this.matches([a.name, a.use, a.safety, cat].join(" "))) continue;
      const action = state.collected
        ? `<button data-inv-act="use">Use</button><button data-inv-act="return" class="ghost">Return</button>`
        : `<button data-inv-act="collect">Collect</button>`;
      rows.push(`<article class="inv-row${state.collected ? " selected" : ""}" data-id="${esc(a.id)}">
        <span class="inv-icon" aria-hidden="true">${a.category === "volumetric" ? "⚗" : a.category === "heating" ? "🔥" : a.category === "instruments" ? "📟" : "🧪"}</span>
        <div class="inv-info"><b>${esc(a.name)}</b><small>${esc(cat)} · ${state.status === "works" ? "ready to use" : "collect and inspect"}</small>
          <div class="inv-meta"><span class="${state.collected ? "ok" : ""}">${esc(state.collected ? state.place ?? "On the side bench" : "Equipment store")}</span></div>
        </div>
        <div class="inv-actions">${action}</div>
      </article>`);
    }
    this.listEl.innerHTML = rows.length ? rows.join("") : `<p class="inv-empty">No apparatus matches that search.</p>`;
  }
}
