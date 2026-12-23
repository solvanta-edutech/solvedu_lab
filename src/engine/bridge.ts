// Stage B3: the one way into the chemistry engine.
//
// Everything the lab does to the contents of a vessel is a method here. Each one checks the
// operation first, and refuses an unsound one without touching anything; then it calls the engine,
// whose rules and results are not altered; then it checks that the engine left sound numbers behind,
// and puts the vessels back exactly as they were if it did not.
//
// What it does not do is hide the engine's known faults (Stage B4 corrects those). An amount that has
// gone negative, or liquid that has disappeared, is let through as before and named in `faults`.

import { degassedOnWarming, seedDissolvedAir } from "../live/air";
import { addItem, addVolume, gasTest, note as engineNote, seal, splintTest, step, unseal, type AddOptions, type SplintResult } from "./chemistry";
import { tipOutSolids } from "./disposal";
import { centrifuge, decant, distil, drainLowerLayer, filter, layers, sepData, transfer, type Layer, type Residue } from "./separation";
import { createVessel } from "./chemistry";
import type { EventMeta, Item, Observation, ReactionData, Vessel } from "./types";
import type { VesselId, VesselRegistry, VesselView } from "./vessels";

export type RefusalCode =
  | "unknown-vessel"
  | "same-vessel" // from a vessel into itself
  | "bad-amount" // not a number, or not more than zero
  | "bad-item"
  | "empty" // nothing in the vessel it is taken from
  | "full" // it would not fit
  | "unsupported" // this kind of vessel cannot do that
  | "engine-refused" // the engine turned it down
  | "engine-error"; // the engine failed, and the vessels were put back

export type FaultCode = "negative-amount" | "over-capacity" | "liquid-lost";

export type Outcome<T> =
  | { ok: true; value: T; /** Known engine faults that this operation showed. Nothing was done about them. */ faults: FaultCode[] }
  | { ok: false; code: RefusalCode; /** In plain English, for the learner. */ message: string };

export interface Poured {
  /** Reached the other vessel, cm³. */
  landedMl: number;
  /** Left the vessel it was poured from, cm³: what landed, and what splashed or ran over. */
  leftMl: number;
}

const refuse = (code: RefusalCode, message: string): { ok: false; code: RefusalCode; message: string } => ({ ok: false, code, message });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const positive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
const EPS = 1e-9;

/** Everything about a vessel but its notes, which only ever grow while an operation runs. */
function copyOf(v: Vessel) {
  const { observations, ...rest } = v;
  return { rest: structuredClone(rest), notes: observations.length };
}
function putBack(v: Vessel, c: ReturnType<typeof copyOf>, keepNotes: boolean) {
  const notes = v.observations;
  if (!keepNotes) notes.length = c.notes;
  for (const k of Object.keys(v) as (keyof Vessel)[]) if (k !== "observations") delete v[k];
  Object.assign(v, c.rest);
  v.observations = notes;
}

/** A number the engine can never recover from. */
function unsound(v: Vessel): boolean {
  if (!Number.isFinite(v.volumeMl) || !Number.isFinite(v.tempC)) return true;
  for (const part of [v.species, v.indicatorDrops, v.headGas, v.openGas, v.settled, v.unrinsed]) for (const n of Object.values(part ?? {})) if (!Number.isFinite(n)) return true;
  return false;
}
function faultsIn(v: Vessel): FaultCode[] {
  const out: FaultCode[] = [];
  if (v.volumeMl < -EPS || Object.values(v.species).some((n) => n < -1e-12)) out.push("negative-amount");
  if (v.volumeMl > v.capacityMl + 1e-6) out.push("over-capacity");
  return out;
}

export class ChemistryBridge {
  private airSeen = new WeakMap<Vessel, { ml: number; tempC: number }>();

  constructor(
    private readonly vessels: VesselRegistry,
    private readonly data: ReactionData,
    /** Seconds since the session began. */
    private readonly now: () => number,
  ) {}

  /* ---------- what every operation goes through ---------- */

  private unknown(...ids: VesselId[]) {
    const id = ids.find((x) => !this.vessels.has(x));
    return id === undefined ? null : refuse("unknown-vessel", `There is no vessel "${String(id)}" in this lab.`);
  }

  /** Run the engine on these vessels. If it throws, refuses or leaves nonsense, they are as they were. */
  private run<T>(ids: VesselId[], work: (...v: Vessel[]) => T, refusedBy?: (result: T) => { ok: false; code: RefusalCode; message: string } | null): Outcome<T> {
    const vs = ids.map((id) => this.vessels.engineVessel(id));
    const before = vs.map(copyOf);
    const known = new Set(vs.flatMap(faultsIn));
    const undo = (keepNotes: boolean) => vs.forEach((v, i) => putBack(v, before[i], keepNotes));
    let value: T;
    try {
      value = work(...vs);
    } catch {
      undo(false);
      return refuse("engine-error", "That could not be worked out, so nothing was changed.");
    }
    if (vs.some(unsound)) {
      undo(false);
      return refuse("engine-error", "That could not be worked out, so nothing was changed.");
    }
    const no = refusedBy?.(value);
    if (no) {
      undo(true); // what the engine said about it stays
      return no;
    }
    return { ok: true, value, faults: [...new Set(vs.flatMap(faultsIn))].filter((f) => !known.has(f)) };
  }

  /** The checks for anything that goes from one vessel into another. */
  private between(from: VesselId, into: VesselId) {
    const no = this.unknown(from, into);
    if (no) return no;
    if (from === into) return refuse("same-vessel", `The ${this.vessels.name(from)} cannot be emptied into itself.`);
    if (!(this.vessels.contents[from].volumeMl > 0)) return refuse("empty", `The ${this.vessels.name(from)} is empty.`);
    return null;
  }

  private soundItem(item: Item) {
    const d = item?.dispense;
    const ok = !!d && Number.isFinite(d.volumeMl) && d.volumeMl >= 0 && !!d.adds && Object.values(d.adds).every((n) => Number.isFinite(n) && n >= 0);
    return ok ? null : refuse("bad-item", "That reagent has no sound amounts recorded, so nothing was added.");
  }

  /* ---------- putting things in ---------- */

  /** One dispense of a reagent. If it does not fit, the engine says so in the vessel's notes. */
  add(id: VesselId, item: Item, opts: AddOptions = {}): Outcome<true> {
    const no = this.unknown(id) ?? this.soundItem(item);
    if (no) return no;
    return this.added(id, (v) => addItem(v, item, this.data, this.now(), opts));
  }

  /** A measured volume of a liquid reagent, cm³. */
  addMeasured(id: VesselId, item: Item, ml: number, opts: AddOptions = {}): Outcome<true> {
    const no = this.unknown(id) ?? this.soundItem(item);
    if (no) return no;
    if (!positive(ml)) return refuse("bad-amount", "There is no volume to add.");
    if (item.kind === "solid" || !(item.dispense.volumeMl > 0)) return refuse("bad-item", `${item.name} is not measured by volume.`);
    return this.added(id, (v) => addVolume(v, item, ml, this.data, this.now(), opts));
  }

  private added(id: VesselId, work: (v: Vessel) => boolean): Outcome<true> {
    const v = this.vessels.contents[id];
    const start = v.observations.length;
    return this.run([id], work, (ok) => {
      if (ok) return null;
      const full = v.observations.slice(start).some((o) => o.type === "overflow");
      return full ? refuse("full", `The ${this.vessels.name(id)} has not enough room. Nothing was added.`) : refuse("engine-refused", "Nothing was added.");
    }) as Outcome<true>;
  }

  /** Room left in a vessel, cm³ (0 for one that does not exist). */
  roomMl(id: VesselId): number {
    if (!this.vessels.has(id)) return 0;
    const v = this.vessels.contents[id];
    return Math.max(0, v.capacityMl - v.volumeMl);
  }

  /* ---------- from one vessel to another ---------- */

  /** Pour `ml` cm³. Too fast splashes, and too much runs over, as the engine has it. */
  pour(from: VesselId, into: VesselId, ml: number, rateMlS?: number): Outcome<Poured> {
    const no = this.between(from, into) ?? this.pourable(ml, rateMlS);
    if (no) return no;
    return this.run([from, into], (a, b) => {
      const before = a.volumeMl;
      const landedMl = transfer(a, b, ml, this.now(), rateMlS);
      return { landedMl, leftMl: Math.max(0, before - a.volumeMl) };
    });
  }

  /** Pour into the sink or the waste container, which keep nothing. */
  pourAway(from: VesselId, ml: number, rateMlS?: number): Outcome<Poured> {
    const no = this.unknown(from) ?? this.pourable(ml, rateMlS);
    if (no) return no;
    if (!(this.vessels.contents[from].volumeMl > 0)) return refuse("empty", `The ${this.vessels.name(from)} is empty.`);
    return this.run([from], (a) => {
      const before = a.volumeMl;
      const landedMl = transfer(a, createVessel(1e6), ml, this.now(), rateMlS);
      return { landedMl, leftMl: Math.max(0, before - a.volumeMl) };
    });
  }

  private pourable(ml: number, rateMlS?: number) {
    if (!positive(ml)) return refuse("bad-amount", "There is no volume to pour.");
    if (rateMlS !== undefined && !(Number.isFinite(rateMlS) && rateMlS >= 0)) return refuse("bad-amount", "That is not a speed of pouring.");
    return null;
  }

  /** Tip a vessel's solids out. The value is whether there were any. */
  tipOutSolids(id: VesselId): Outcome<boolean> {
    return this.unknown(id) ?? this.run([id], tipOutSolids);
  }

  filter(from: VesselId, into: VesselId): Outcome<Residue> {
    const no = this.between(from, into);
    if (no) return no;
    const total = () => this.vessels.contents[from].volumeMl + this.vessels.contents[into].volumeMl;
    const before = total();
    const r = this.run([from, into], (a, b) => filter(a, b, this.now()));
    // The paper keeps a little. Any more than that has disappeared.
    if (r.ok && before - total() > sepData.filterPaperRetainsMl + 1e-6) r.faults.push("liquid-lost");
    return r;
  }

  centrifuge(id: VesselId): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    if (!this.vessels.type(id).centrifuge) return refuse("unsupported", `A ${this.vessels.type(id).name} does not fit the centrifuge.`);
    return this.run([id], (v) => centrifuge(v, this.now()));
  }

  /** The value is the volume poured off, cm³. */
  decant(from: VesselId, into: VesselId): Outcome<number> {
    return this.between(from, into) ?? this.run([from, into], (a, b) => decant(a, b, this.now()));
  }

  /** Run the lower layer off. The value is null if there is only one layer. */
  drainLower(from: VesselId, into: VesselId): Outcome<Layer | null> {
    const no = this.between(from, into);
    if (no) return no;
    const ls = layers(this.vessels.engineVessel(from));
    // The engine runs all of it off whatever the room, so this has to be asked first.
    if (ls.length > 1 && ls[0].volumeMl > this.roomMl(into) + EPS)
      return refuse("full", `The lower layer is ${ls[0].volumeMl.toFixed(1)} cm³ and the ${this.vessels.name(into)} has room for ${this.roomMl(into).toFixed(1)} cm³. Use a larger or an emptier vessel.`);
    return this.run([from, into], (a, b) => drainLowerLayer(a, b, this.now()));
  }

  distil(from: VesselId, into: VesselId, headC: number): Outcome<{ collectedMl: number; fractions: string[] }> {
    const no = this.between(from, into);
    if (no) return no;
    if (!Number.isFinite(headC)) return refuse("bad-amount", "That is not a temperature.");
    return this.run([from, into], (a, b) => distil(a, b, headC, this.now()));
  }

  /* ---------- stopper, heat and tests ---------- */

  seal(id: VesselId): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    if (!this.vessels.type(id).stopper) return refuse("unsupported", `A ${this.vessels.type(id).name} is open at the top: it cannot be stoppered.`);
    if (!(this.vessels.contents[id].volumeMl > 0)) return refuse("empty", "There is nothing to keep in: the vessel is empty.");
    return this.run([id], (v) => seal(v, this.now()));
  }
  unseal(id: VesselId): Outcome<void> {
    return this.unknown(id) ?? this.run([id], (v) => unseal(v, this.now()));
  }

  /** The heat going into a vessel now, W, and the bath it stands in, °C (null: not in one). */
  setHeat(id: VesselId, watts: number, bathC: number | null): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    if (!(Number.isFinite(watts) && watts >= 0) || (bathC !== null && !Number.isFinite(bathC))) return refuse("bad-amount", "That is not an amount of heat.");
    const { heat, name } = this.vessels.type(id);
    if ((watts > 0 && !heat.includes("hotplate") && !heat.includes("tripod")) || (bathC !== null && !heat.includes("bath"))) return refuse("unsupported", `A ${name} is not heated here.`);
    const v = this.vessels.engineVessel(id);
    v.heatW = watts;
    v.bathC = bathC;
    return { ok: true, value: undefined, faults: [] };
  }

  splint(id: VesselId, splint: "lit" | "glowing", depth = 0): Outcome<SplintResult> {
    const no = this.unknown(id);
    if (no) return no;
    if (this.vessels.contents[id].sealed) return refuse("unsupported", `The ${this.vessels.name(id)} is stoppered: take the stopper out, then hold the splint at the mouth straight away.`);
    if (!Number.isFinite(depth)) return refuse("bad-amount", "That is not a depth.");
    return this.run([id], (v) => splintTest(v, splint, this.now(), Math.min(1, Math.max(0, depth))));
  }
  gasTest(id: VesselId, test: "splint" | "limewater"): Outcome<string> {
    return this.unknown(id) ?? this.run([id], (v) => gasTest(v, test, this.now()));
  }

  /* ---------- time ---------- */

  /**
   * Let `dt` seconds pass in one vessel. This runs many times a second, so it takes no copy: it
   * reports numbers gone wrong rather than undoing them.
   */
  step(id: VesselId, dt: number): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    if (!positive(dt)) return refuse("bad-amount", "Time only goes forward.");
    const v = this.vessels.engineVessel(id);
    step(v, this.data, dt, this.now());
    return unsound(v) ? refuse("engine-error", `The contents of the ${this.vessels.name(id)} could not be worked out.`) : { ok: true, value: undefined, faults: [] };
  }

  /**
   * Dissolved air, in every vessel: new liquid brings its air with it, liquid taken out takes its share
   * away, and warming drives some off (why bubbles form inside a beaker long before it boils).
   */
  airTick() {
    for (const id of this.vessels.ids("all")) {
      const v = this.vessels.engineVessel(id);
      const last = this.airSeen.get(v) ?? { ml: 0, tempC: v.tempC };
      if (v.volumeMl > last.ml + 0.01) seedDissolvedAir(v, v.volumeMl - last.ml, v.tempC);
      else if (v.volumeMl < last.ml - 0.01 && last.ml > 0) {
        const keep = Math.max(0, v.volumeMl / last.ml);
        for (const g of ["O2(g)", "N2(g)"]) if (v.species[g]) v.species[g] *= keep;
      }
      if (v.tempC > last.tempC + 0.5) {
        const off = degassedOnWarming(v, last.tempC, v.tempC);
        for (const [g, n] of Object.entries(off)) if (v.species[g]) v.species[g] = Math.max(0, v.species[g] - n);
      }
      this.airSeen.set(v, { ml: v.volumeMl, tempC: Math.abs(v.tempC - last.tempC) > 0.5 ? v.tempC : last.tempC });
    }
  }

  /* ---------- whole vessels: washing and undo ---------- */

  /** Wash a vessel out, or replace a broken one: empty and clean, with no notes. */
  renew(id: VesselId): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    this.vessels.replace(id, this.vessels.fresh(id));
    return { ok: true, value: undefined, faults: [] };
  }
  /** A copy to come back to with `restore`. */
  copy(id: VesselId): VesselView {
    return structuredClone(this.vessels.engineVessel(id));
  }
  restore(id: VesselId, copy: VesselView): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    const type = this.vessels.type(id);
    if (!copy || copy.capacityMl !== type.capacityMl || !Array.isArray(copy.observations) || unsound(copy as Vessel)) return refuse("bad-item", `That is not a copy of the ${this.vessels.name(id)}.`);
    this.vessels.replace(id, copy as Vessel);
    return { ok: true, value: undefined, faults: [] };
  }
  /** Glass emptied after a rinse keeps only a film too thin to matter, so it counts as clean. */
  forgetFilm(id: VesselId) {
    if (!this.vessels.has(id)) return;
    const v = this.vessels.engineVessel(id);
    const traces = Object.values(v.unrinsed ?? {}).reduce((a, b) => a + b, 0);
    if (!(v.volumeMl > 0.05) && traces < 1e-6) v.unrinsed = {};
  }

  /* ---------- notes ---------- */

  note(id: VesselId, text: string, kind: Observation["kind"], event: EventMeta) {
    if (this.vessels.has(id)) engineNote(this.vessels.engineVessel(id), this.now(), text, kind, event);
  }
  /** Put the notes made since `start` in better order (one pour is one note, however long it lasts). */
  tidyNotes(id: VesselId, start: number, tidy: (made: Observation[]) => Observation[]) {
    if (!this.vessels.has(id)) return;
    const notes = this.vessels.engineVessel(id).observations;
    const made = notes.slice(start);
    notes.splice(start, made.length, ...tidy(made));
  }
}
