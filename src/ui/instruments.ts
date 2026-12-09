/**
 * Measuring instruments panel: pipette, measuring cylinder and burette (with a close-up of
 * the scale around the meniscus), plus the titration results table.
 *
 * The learner never sees the true volumes. They see what they would see in a real lab:
 * the scale, their own recorded readings, and the result.
 */
import type { Item } from "../engine/types";
import type { LabEvent } from "../engine/recorder";
import { InstrumentSet, summariseTitration, titreOf, type TitrationRow } from "../engine/instruments";

export interface InstrumentHooks {
  /** Optional: show a message where the learner is looking (the cards are often closed). */
  say?: (text: string) => void;
  selectedItem(): Item | undefined;
  /** Add a true volume of a liquid to the flask; returns false if refused (e.g. overflow). */
  deliver(item: Item, trueCm3: number, how: "pipette" | "cylinder" | "burette", shown?: string): boolean;
  log(type: LabEvent["type"], detail: Record<string, unknown>): void;
  note(text: string, kind?: "info" | "warning"): void;
  /** Walk to the equipment store (from a "collect it first" hint). */
  fetch(): void;
}

/** Which instruments the learner has collected from the equipment store. */
export interface Available {
  burette: boolean;
  /** A conical flask to titrate into. */
  flask: boolean;
  pipettes: number[];
  cylinders: number[];
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const DARK: Record<string, string> = { kmno4: "#6b1d5e", iodine: "#7a3f0c" };

export class InstrumentPanel {
  readonly set: InstrumentSet;
  private readonly items: Item[];
  private readonly hooks: InstrumentHooks;
  private rows: TitrationRow[] = [];
  private pendingInitial: number | null = null;
  private announced = false;
  private avail: Available = { burette: false, flask: false, pipettes: [], cylinders: [] };

  constructor(items: Item[], hooks: InstrumentHooks, seed = (Date.now() >>> 0) % 1_000_000) {
    this.items = items;
    this.hooks = hooks;
    this.set = new InstrumentSet(seed);
    this.build();
    this.drawBurette();
    this.renderTable();
  }

  private build() {
    const pip = $<HTMLSelectElement>("pip-size");
    pip.innerHTML = this.set.pipettes.map((p, i) => `<option value="${i}">${p.spec.capacityCm3} cm³</option>`).join("");
    const cyl = $<HTMLSelectElement>("cyl-size");
    cyl.innerHTML = this.set.cylinders.map((c, i) => `<option value="${i}">${c.spec.capacityCm3} cm³ (±${c.spec.toleranceCm3})</option>`).join("");
    cyl.value = "2";

    $("pip-go").onclick = () => this.pipette();
    $("cyl-go").onclick = () => this.cylinder();
    $("bur-fill").onclick = () => this.fill();
    $("bur-run").onclick = () => this.run();
    $("bur-drop").onclick = () => this.drop();
    $("bur-init").onclick = () => this.record("initial");
    $("bur-final").onclick = () => this.record("final");
    $("inst-fetch").onclick = () => this.hooks.fetch();
    $("titr-clear").onclick = () => {
      this.rows = [];
      this.pendingInitial = null;
      this.renderTable();
    };
  }

  private liquid(): Item | null {
    const item = this.hooks.selectedItem();
    if (!item) {
      this.msg("Choose a reagent bottle first.");
      return null;
    }
    if (item.kind !== "liquid") {
      this.msg(`${item.name} is not a solution: use the bottle's own dropper or spatula.`);
      return null;
    }
    return item;
  }

  private msg(text: string) {
    $("bur-msg").textContent = text;
    this.hooks.say?.(text);
  }

  /** Enable only what has been collected; otherwise point to the equipment store. */
  setAvailable(a: Available) {
    this.avail = a;
    const pip = $<HTMLSelectElement>("pip-size");
    const cyl = $<HTMLSelectElement>("cyl-size");
    [...pip.options].forEach((o) => (o.disabled = !a.pipettes.includes(this.set.pipettes[Number(o.value)].spec.capacityCm3)));
    [...cyl.options].forEach((o) => (o.disabled = !a.cylinders.includes(this.set.cylinders[Number(o.value)].spec.capacityCm3)));
    const firstOk = (sel: HTMLSelectElement) => {
      if (sel.selectedOptions[0]?.disabled) {
        const ok = [...sel.options].find((o) => !o.disabled);
        if (ok) sel.value = ok.value;
      }
    };
    firstOk(pip);
    firstOk(cyl);
    $<HTMLButtonElement>("pip-go").disabled = !a.pipettes.length;
    $<HTMLButtonElement>("cyl-go").disabled = !a.cylinders.length;
    $<HTMLButtonElement>("bur-fill").disabled = !a.burette;
    for (const id of ["bur-run", "bur-drop", "bur-init", "bur-final"]) $<HTMLButtonElement>(id).disabled = !a.burette || !a.flask;
    const missing = [!a.pipettes.length && "a pipette", !a.cylinders.length && "a measuring cylinder", !a.burette && "a burette", !a.flask && "a conical flask"].filter(Boolean);
    $("inst-need").hidden = !missing.length;
    $("inst-need-text").textContent = missing.length ? `Collect ${missing.join(", ")} from the equipment store to use ${missing.length > 1 ? "them" : "it"} here.` : "";
  }

  private pipette() {
    const item = this.liquid();
    if (!item) return;
    const p = this.set.pipettes[Number($<HTMLSelectElement>("pip-size").value)];
    const ok = this.hooks.deliver(item, p.trueVolumeCm3, "pipette", `${p.spec.recordAs} cm³ by pipette`);
    if (ok) this.hooks.log("pipette", { item: item.id, nominal: p.spec.capacityCm3 });
  }

  private cylinder() {
    const item = this.liquid();
    if (!item) return;
    const c = this.set.cylinders[Number($<HTMLSelectElement>("cyl-size").value)];
    const target = Number($<HTMLInputElement>("cyl-vol").value);
    const err = c.validTarget(target);
    if (err) return this.msg(err);
    const m = c.measure(target);
    const ok = this.hooks.deliver(item, m.trueCm3, "cylinder", `${m.recorded} cm³ by ${c.spec.capacityCm3} cm³ measuring cylinder`);
    if (ok) this.hooks.log("cylinder", { item: item.id, recorded: m.recorded, size: c.spec.capacityCm3 });
  }

  private fill() {
    const item = this.liquid();
    if (!item) return;
    this.set.burette.fill(item.id);
    this.pendingInitial = null;
    this.announced = false;
    this.msg(`Burette rinsed and filled with ${item.name}. Read the initial reading at eye level.`);
    this.hooks.log("burette-fill", { item: item.id });
    this.drawBurette();
  }

  private bItem(): Item | undefined {
    return this.items.find((i) => i.id === this.set.burette.itemId);
  }

  private deliverFromBurette(v: number, how: "run" | "drop") {
    const item = this.bItem();
    if (!item) return this.msg("Fill the burette first.");
    if (v <= 0) return this.msg("The burette is empty: refill it before you go on.");
    if (!this.announced) {
      this.hooks.note(`Titrating with ${item.name} from the burette. Swirl the flask after each addition.`);
      this.announced = true;
    }
    this.hooks.deliver(item, v, "burette");
    this.hooks.log(`burette-${how}`, { item: item.id });
    this.drawBurette();
  }

  private run() {
    this.deliverFromBurette(this.set.burette.run(1), "run");
  }

  /* ---------- hands-on use (equipment in the 3D bench, no buttons) ---------- */

  /** Fill the burette from a bottle held over it. */
  fillWith(item: Item): boolean {
    if (!this.avail.burette) return this.msg("Collect a burette from the equipment store first."), false;
    if (item.kind !== "liquid") return this.msg(`${item.name} is not a solution: it cannot go in a burette.`), false;
    this.set.burette.fill(item.id);
    this.pendingInitial = null;
    this.announced = false;
    this.msg(`Burette rinsed and filled with ${item.name}. Look at the scale at eye level and record the initial reading.`);
    this.hooks.log("burette-fill", { item: item.id, how: "hands" });
    this.drawBurette();
    return true;
  }

  /** Let the open tap run for `seconds` at the burette's rated flow (held open in 3D). Returns the volume delivered. */
  runFor(seconds: number): number {
    if (!this.avail.burette || !this.avail.flask) return 0;
    const v = this.set.burette.run(seconds);
    if (v > 0) this.deliverFromBurette(v, "run");
    else if (this.set.burette.itemId) this.msg("The burette is empty: refill it before you go on.");
    return v;
  }

  /** True while a titration is open: initial reading recorded, final not yet. */
  get awaitingFinal(): boolean {
    return this.pendingInitial !== null;
  }

  get buretteFilled(): boolean {
    return !!this.set.burette.itemId;
  }

  /** Record a burette reading typed at eye level: the first is the initial, the next the final. The first titre is the rough one. */
  recordReading(text: string): string {
    $<HTMLInputElement>("bur-read").value = text;
    if (this.pendingInitial !== null && this.rows.length === 0) $<HTMLInputElement>("bur-rough").checked = true;
    this.record(this.pendingInitial === null ? "initial" : "final");
    return $("bur-msg").textContent ?? "";
  }

  /** The titration results table, for the notebook. */
  get resultsHtml(): string {
    return `<table class="titr">${$("titr-table").innerHTML}</table><p class="small">${$("titr-sum").textContent ?? ""}</p>`;
  }

  get rowsCount(): number {
    return this.rows.length;
  }

  /** Tap on the burette in 3D: one drop. */
  tapDrop() {
    if (this.avail.burette && this.avail.flask) this.drop();
    else this.msg(this.avail.burette ? "Collect a conical flask to titrate into." : "Collect a burette first.");
  }

  /** Where pipettes and cylinders deliver (the working vessel). */
  setTarget(name: string) {
    $("pip-go").textContent = `Pipette into ${name}`;
  }

  private drop() {
    this.deliverFromBurette(this.set.burette.drop(), "drop");
  }

  private record(which: "initial" | "final") {
    const b = this.set.burette;
    if (!b.itemId) return this.msg("Fill the burette first.");
    const check = b.checkReading($<HTMLInputElement>("bur-read").value);
    if (!check.ok) {
      this.hooks.log("burette-misread", { typed: $<HTMLInputElement>("bur-read").value, which });
      return this.msg(check.message);
    }
    if (which === "initial") {
      this.pendingInitial = check.value!;
      this.msg(`Initial reading ${check.value!.toFixed(2)} cm³ recorded. Now titrate to the end point.`);
    } else {
      if (this.pendingInitial === null) return this.msg("Record the initial reading before you start.");
      if (check.value! <= this.pendingInitial) return this.msg("The final reading must be larger than the initial reading.");
      const row = { initial: this.pendingInitial, final: check.value!, rough: $<HTMLInputElement>("bur-rough").checked };
      this.rows.push(row);
      this.pendingInitial = null;
      $<HTMLInputElement>("bur-rough").checked = false;
      this.msg(`Titre ${titreOf(row).toFixed(2)} cm³ recorded.`);
      this.hooks.log("titre", { ...row, titre: titreOf(row) });
    }
    $<HTMLInputElement>("bur-read").value = "";
    this.renderTable();
  }

  private renderTable() {
    const s = summariseTitration(this.rows);
    let n = 0;
    const head = `<tr><th></th>${this.rows.map((r) => `<th>${r.rough ? "Rough" : ++n}</th>`).join("")}</tr>`;
    const line = (label: string, f: (r: TitrationRow, i: number) => string) =>
      `<tr><th>${label}</th>${this.rows.map((r, i) => `<td class="${s.concordant.includes(i) ? "conc" : ""}">${f(r, i)}</td>`).join("")}</tr>`;
    $("titr-table").innerHTML = this.rows.length
      ? head +
        line("Final reading / cm³", (r) => r.final.toFixed(2)) +
        line("Initial reading / cm³", (r) => r.initial.toFixed(2)) +
        line("Titre / cm³", (_r, i) => s.titres[i].toFixed(2))
      : `<tr><td class="hint">Your readings appear here (WAEC layout: 2 decimal places).</td></tr>`;
    $("titr-sum").textContent = this.rows.length ? s.message : "";
  }

  /** Close-up of the scale, ±1.5 cm³ around the meniscus. Numbers increase downwards. */
  drawBurette() {
    const b = this.set.burette;
    const W = 120, H = 180, PX = 60; // 60 px per cm³
    const centre = b.itemId ? b.scale : 0.5;
    const y = (v: number) => H / 2 + (v - centre) * PX;
    const ticks: string[] = [];
    const first = Math.max(0, Math.ceil((centre - 1.5) * 10));
    for (let k = first; k <= Math.floor((centre + 1.5) * 10) && k <= 500; k++) {
      const yy = y(k / 10).toFixed(1);
      const major = k % 10 === 0;
      const half = k % 5 === 0;
      ticks.push(`<line x1="34" x2="${major ? 70 : half ? 60 : 52}" y1="${yy}" y2="${yy}" stroke="#223" stroke-width="${major ? 1.6 : 1}"/>`);
      if (major) ticks.push(`<text x="74" y="${(+yy + 4).toFixed(1)}" font-size="12" fill="#223">${k / 10}</text>`);
    }
    let liquid = "";
    if (b.itemId) {
      const colour = DARK[b.itemId] ?? "#cfe6ff";
      const m = y(b.scale);
      liquid =
        `<path d="M30 ${m - 6} Q50 ${m + 4} 70 ${m - 6} L70 ${H} L30 ${H} Z" fill="${colour}" opacity="0.85"/>` +
        `<path d="M30 ${m - 6} Q50 ${m + 4} 70 ${m - 6}" fill="none" stroke="#0d2a44" stroke-width="1.2"/>`;
    }
    const svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Close-up of the burette scale at eye level">
      <rect x="30" y="0" width="40" height="${H}" fill="#f4f8fb" stroke="#9ab"/>
      ${liquid}${ticks.join("")}
      <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#e0602080" stroke-dasharray="3 3"/>
      <text x="2" y="${H / 2 - 4}" font-size="9" fill="#a04010">eye</text></svg>`;
    $("bur-svg").innerHTML = svg;
    $("bur-hint").textContent = b.itemId
      ? b.readsTop()
        ? "Dark solution: read the TOP of the meniscus."
        : "Read the bottom of the meniscus, to the nearest 0.05 cm³."
      : "Empty. Choose a solution and press Fill.";
  }
}
