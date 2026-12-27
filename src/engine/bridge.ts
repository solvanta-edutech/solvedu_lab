// Stage B3: the one way into the chemistry engine.
//
// Everything the lab does to the contents of a vessel is a method here. Each one checks the
// operation first, and refuses an unsound one without touching anything; then it calls the engine,
// whose rules and results are not altered; then it checks that the engine left sound numbers behind,
// and puts the vessels back exactly as they were if it did not.
//
// It does not hide a fault in the engine. An amount that has gone negative, or liquid that has disappeared,
// is named in `faults`; Stage B4 corrected the causes that were known, so none is expected.

import { degassedOnWarming, seedDissolvedAir } from "../live/air";
import { addItem, addVolume, createVessel, filmMl, gasTest, note as engineNote, residualMl, seal, splintTest, step, unseal, type AddOptions, type SplintResult } from "./chemistry";
import { tipOutSolids, type Drain } from "./disposal";
import { centrifuge, decant, distil, drainLowerLayer, filter, layers, sepData, transfer, type Layer, type Residue } from "./separation";
import { roomIn } from "./transfer";
import type { EventMeta, Item, Observation, ReactionData, Vessel } from "./types";
import type { HeatPlace, VesselId, VesselRegistry, VesselView } from "./vessels";

export type RefusalCode =
  | "unknown-vessel"
  | "same-vessel" // from a vessel into itself
  | "bad-amount" // not a number, or not more than zero
  | "bad-item"
  | "empty" // nothing in the vessel it is taken from
  | "full" // it would not fit
  | "unsupported" // this kind of vessel cannot do that
  | "engine-error"; // the engine failed, and the vessels were put back

export type FaultCode = "negative-amount" | "over-capacity" | "liquid-lost";

export type Outcome<T> =
  | { ok: true; value: T; /** Faults of the engine that this operation showed. Nothing was done about them. */ faults: FaultCode[] }
  | { ok: false; code: RefusalCode; /** In plain English, for the learner. */ message: string };

/**
 * Told of every operation that changed what a vessel holds, with what it held before: so that the material ledger
 * (materials/bench.ts) can follow it without working anything out again. It must change nothing.
 */
export interface BridgeWatcher {
  changed(op: string, vessels: { id: VesselId; before: VesselView; after: VesselView }[], about: WatchDetail): void;
}
export interface WatchDetail {
  /** Where it came from, or went, if that is not one of the vessels: a place in the ledger. */
  from?: string;
  to?: string;
  item?: Item;
  /** Asked for, cm³. */
  ml?: number;
  dt?: number;
  /** What the operation answered. */
  value?: unknown;
}
/** For additions: where the reagent comes from, if not straight from its bottle ("instrument:cyl25"). */
export interface Source {
  from?: string;
}

export interface Poured {
  /** Reached the other vessel, cm³. */
  landedMl: number;
  /** Left the vessel it was poured from, cm³: what landed, and what splashed or ran over. */
  leftMl: number;
}

const refuse = (code: RefusalCode, message: string): { ok: false; code: RefusalCode; message: string } => ({ ok: false, code, message });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const positive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
/** The rate of a pour as arguments: left out if there is none, since JSON has no "undefined". */
const rate = (mlS?: number) => (mlS === undefined ? [] : [mlS]);
const EPS = 1e-9;

/** More of any substance than this in one addition is a mistake in the data, not a reagent. */
const MOST_MOL = 100;

/** Everything about a vessel but its notes, which only ever grow while an operation runs. Made for speed: `step` needs one each time. */
function copyOf(v: Vessel) {
  const { observations, ...rest } = v;
  const c = rest as Record<string, unknown>;
  for (const k in c) {
    const x = c[k];
    if (x && typeof x === "object") c[k] = Array.isArray(x) ? x.slice() : { ...x };
  }
  if (rest.film) rest.film = { ml: rest.film.ml, drops: { ...rest.film.drops } };
  if (rest.forms) for (const s in rest.forms) rest.forms[s] = { ...rest.forms[s] }; // the one part that goes deeper
  return { rest, notes: observations.length };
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
  for (const part of [v.species, v.indicatorDrops, v.headGas, v.openGas, v.settled, v.unrinsed, v.film?.drops ?? {}, { ml: v.film?.ml ?? 0 } as Record<string, number>]) for (const s in part) if (!Number.isFinite(part[s])) return true;
  return false;
}
function faultsIn(v: Vessel): FaultCode[] {
  const out: FaultCode[] = [];
  if (v.volumeMl < -EPS || [...Object.values(v.species), ...Object.values(v.indicatorDrops)].some((n) => n < -1e-12)) out.push("negative-amount");
  if (v.volumeMl > v.capacityMl + 1e-6) out.push("over-capacity");
  return out;
}

export class ChemistryBridge {
  private airSeen = new WeakMap<Vessel, { ml: number; tempC: number }>();
  private copies = 0;
  private copyNo = new WeakMap<object, number>();

  /** Told of each operation that was carried out, with what it takes to do it again (session.ts keeps the journal). */
  wrote: (op: string, args: unknown[]) => void = () => {};
  private done<T>(r: Outcome<T>, op: string, ...args: unknown[]): Outcome<T> {
    if (r.ok) this.wrote(op, args);
    return r;
  }

  watcher: BridgeWatcher | null = null;
  /** The vessels of the operation just run, as they were. */
  private last: { id: VesselId; before: VesselView }[] = [];
  private tell(op: string, about: WatchDetail = {}, vessels = this.last) {
    this.watcher?.changed(op, vessels.map(({ id, before }) => ({ id, before, after: this.vessels.contents[id] })), about);
  }
  /** Tell the watcher, if it was carried out. */
  private told<T>(r: Outcome<T>, op: string, about: WatchDetail = {}): Outcome<T> {
    if (r.ok) this.tell(op, { ...about, value: r.value });
    return r;
  }

  constructor(
    private readonly vessels: VesselRegistry,
    private readonly data: ReactionData,
    /** Seconds since the session began. */
    private readonly now: () => number,
  ) {}

  /* ---------- what every operation goes through ---------- */

  private unknown(...ids: VesselId[]) {
    const i = ids.findIndex((x) => !this.vessels.has(x));
    return i < 0 ? null : refuse("unknown-vessel", `There is no vessel "${String(ids[i])}" in this lab.`);
  }

  /** Run the engine on these vessels. If it throws, refuses or leaves nonsense, they are as they were. */
  private run<T>(ids: VesselId[], work: (...v: Vessel[]) => T, refusedBy?: (result: T) => { ok: false; code: RefusalCode; message: string } | null): Outcome<T> {
    const vs = ids.map((id) => this.vessels.engineVessel(id));
    const before = vs.map(copyOf);
    const known = vs.map(faultsIn);
    this.last = ids.map((id, i) => ({ id, before: before[i].rest as unknown as VesselView }));
    const undo = (keepNotes: boolean) => vs.forEach((v, i) => putBack(v, before[i], keepNotes));
    let value: T;
    try {
      value = work(...vs);
    } catch (e) {
      console.error("The chemistry engine failed:", e);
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
    return { ok: true, value, faults: [...new Set(vs.flatMap((v, i) => faultsIn(v).filter((f) => !known[i].includes(f))))] };
  }

  /** The checks for anything that goes from one vessel into another. */
  private between(from: VesselId, into: VesselId) {
    const no = this.unknown(from, into);
    if (no) return no;
    if (from === into) return refuse("same-vessel", `The ${this.vessels.name(from)} cannot be emptied into itself.`);
    if (this.vessels.entry(into).use === "station") return refuse("unsupported", `The ${this.vessels.name(into)} is filled where it stands, not from other glassware.`);
    if (!(this.vessels.contents[from].volumeMl > 0)) return refuse("empty", `There is no liquid in the ${this.vessels.name(from)}.`);
    return null;
  }

  private soundItem(item: Item) {
    const d = item?.dispense;
    const ok = !!d && Number.isFinite(d.volumeMl) && d.volumeMl >= 0 && !!d.adds && Object.values(d.adds).every((n) => Number.isFinite(n) && n >= 0 && n <= MOST_MOL);
    return ok ? null : refuse("bad-item", "That reagent has no sound amounts recorded, so nothing was added.");
  }

  /* ---------- putting things in ---------- */

  /** One dispense of a reagent. If it does not fit, the engine says so in the vessel's notes. */
  add(id: VesselId, item: Item, opts: AddOptions & Source = {}): Outcome<true> {
    const no = this.unknown(id) ?? this.soundItem(item);
    if (no) return no;
    const { from } = opts;
    return this.done(this.told(this.added(id, (v) => addItem(v, item, this.data, this.now(), opts)), "add", { item, from }), "add", id, item, ...(from ? [{ from }] : []));
  }

  /** A measured volume of a liquid reagent, cm³. */
  addMeasured(id: VesselId, item: Item, ml: number, opts: AddOptions & Source = {}): Outcome<true> {
    const no = this.unknown(id) ?? this.soundItem(item);
    if (no) return no;
    if (!positive(ml)) return refuse("bad-amount", "There is no volume to add.");
    if (item.kind === "solid" || !(item.dispense.volumeMl > 0)) return refuse("bad-item", `${item.name} is not measured by volume.`);
    const { from } = opts;
    return this.done(this.told(this.added(id, (v) => addVolume(v, item, ml, this.data, this.now(), opts)), "add", { item, ml, from }), "addMeasured", id, item, ml, ...(from ? [{ from }] : []));
  }

  private added(id: VesselId, work: (v: Vessel) => boolean): Outcome<true> {
    // With the checks above passed, room is the only thing the engine turns an addition down for.
    return this.run([id], work, (ok) => (ok ? null : refuse("full", `The ${this.vessels.name(id)} has not enough room. Nothing was added.`))) as Outcome<true>;
  }

  /** Room left in a vessel, cm³ (0 for one that does not exist). */
  roomMl(id: VesselId): number {
    return this.vessels.has(id) ? roomIn(this.vessels.engineVessel(id)) : 0;
  }

  /* ---------- from one vessel to another ---------- */

  /** Pour `ml` cm³. Too fast splashes, and too much runs over, as the engine has it. */
  pour(from: VesselId, into: VesselId, ml: number, rateMlS?: number): Outcome<Poured> {
    const no = this.between(from, into) ?? this.pourable(ml, rateMlS);
    if (no) return no;
    const r = this.run([from, into], (a, b) => {
      const before = a.volumeMl;
      const landedMl = transfer(a, b, ml, this.now(), rateMlS);
      return { landedMl, leftMl: Math.max(0, before - a.volumeMl - filmMl(a)) }; // the film has not left
    });
    return this.done(this.told(r, "pour", { ml }), "pour", from, into, ml, ...rate(rateMlS));
  }

  /** Pour into the sink or the waste container, which keep nothing. */
  pourAway(from: VesselId, ml: number, rateMlS?: number, to: Drain = "waste"): Outcome<Poured> {
    const no = this.unknown(from) ?? this.pourable(ml, rateMlS);
    if (no) return no;
    if (!(this.vessels.contents[from].volumeMl > 0)) return refuse("empty", `There is no liquid in the ${this.vessels.name(from)}.`);
    const r = this.run([from], (a) => {
      const before = a.volumeMl;
      const landedMl = transfer(a, createVessel(1e6), ml, this.now(), rateMlS ?? undefined);
      return { landedMl, leftMl: Math.max(0, before - a.volumeMl - filmMl(a)) }; // the film has not left
    });
    return this.done(this.told(r, "pourAway", { ml, to: `drain:${to}` }), "pourAway", from, ml, ...(to !== "waste" ? [rateMlS ?? null, to] : rate(rateMlS)));
  }

  private pourable(ml: number, rateMlS?: number | null) {
    if (!positive(ml)) return refuse("bad-amount", "There is no volume to pour.");
    if (rateMlS !== undefined && rateMlS !== null && !(Number.isFinite(rateMlS) && rateMlS >= 0)) return refuse("bad-amount", "That is not a speed of pouring.");
    return null;
  }

  /**
   * Draw `ml` cm³ up into a pipette, or pour it into a measuring cylinder: `portion` is what is in there now, a vessel
   * of its own that the caller keeps. It is not on the bench, so nothing goes on in it.
   */
  drawOff(from: VesselId, ml: number, to: string): Outcome<Vessel> {
    const no = this.unknown(from) ?? this.pourable(ml);
    if (no) return no;
    if (!(this.vessels.contents[from].volumeMl >= ml - EPS)) return refuse("empty", `There is not that much liquid in the ${this.vessels.name(from)}.`);
    if (this.vessels.contents[from].volumeMl - ml < residualMl(this.vessels.contents[from])) return refuse("empty", `The last drop in the ${this.vessels.name(from)} clings to the glass, and cannot be drawn up.`);
    const portion = createVessel(ml + 1);
    return this.told(this.run([from], (a) => (transfer(a, portion, ml, this.now()), portion)), "drawOff", { ml, to });
  }
  /** Contents that are in no vessel, to ask the rules about: a pipette's, before it is emptied. */
  looseContents(volumeMl: number, species: Record<string, number>, unmodelled: string[] = []): VesselView {
    return { ...createVessel(Math.max(1, volumeMl)), volumeMl, species: { ...species }, unmodelled: [...unmodelled] };
  }
  /** Run a drawn portion into a vessel. What does not fit runs over, and the portion is empty afterwards. */
  runIn(portion: Vessel, into: VesselId, from: string): Outcome<Poured> {
    const no = this.unknown(into);
    if (no) return no;
    const before = structuredClone(portion);
    const r = this.run([into], (b) => {
      const all = portion.volumeMl;
      return { landedMl: transfer(portion, b, all, this.now(), undefined, false), leftMl: all };
    });
    if (!r.ok) Object.assign(portion, before);
    return this.told(r, "runIn", { from, ml: before.volumeMl });
  }

  /** Tip a vessel's solids out. The value is whether there were any. */
  tipOutSolids(id: VesselId, to: Drain = "waste"): Outcome<boolean> {
    return this.unknown(id) ?? this.done(this.told(this.run([id], tipOutSolids), "tipOutSolids", { to: `drain:${to}` }), "tipOutSolids", id, ...(to !== "waste" ? [to] : []));
  }

  filter(from: VesselId, into: VesselId): Outcome<Residue> {
    const no = this.between(from, into);
    if (no) return no;
    const { [from]: a, [into]: b } = this.vessels.contents;
    const start = a.observations.length;
    const total = () => a.volumeMl + filmMl(a) + b.volumeMl + filmMl(b);
    const before = total();
    const r = this.run([from, into], (a, b) => filter(a, b, this.now()));
    // The paper keeps a little, a film stays on the glass, and what ran over is noted. Any more than that has disappeared.
    const spilt = a.observations.slice(start).reduce((sum, o) => sum + (o.type === "overflow" ? Number(o.params?.lostMl ?? 0) : 0), 0);
    if (r.ok && before - total() - spilt > sepData.filterPaperRetainsMl + 0.006) r.faults.push("liquid-lost");
    return this.done(this.told(r, "filter"), "filter", from, into);
  }

  centrifuge(id: VesselId): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    if (!this.vessels.type(id).centrifuge) return refuse("unsupported", `A ${this.vessels.type(id).name} does not fit the centrifuge.`);
    return this.done(this.run([id], (v) => centrifuge(v, this.now())), "centrifuge", id);
  }

  /** The value is the volume poured off, cm³. */
  decant(from: VesselId, into: VesselId): Outcome<number> {
    return this.between(from, into) ?? this.done(this.told(this.run([from, into], (a, b) => decant(a, b, this.now())), "decant"), "decant", from, into);
  }

  /** Run the lower layer off. The value is null if there is only one layer. */
  drainLower(from: VesselId, into: VesselId): Outcome<Layer | null> {
    const no = this.between(from, into);
    if (no) return no;
    const ls = layers(this.vessels.engineVessel(from));
    if (ls.length > 1 && ls[0].volumeMl > this.roomMl(into) + EPS)
      return refuse("full", `The lower layer is ${ls[0].volumeMl.toFixed(1)} cm³ and the ${this.vessels.name(into)} has room for ${this.roomMl(into).toFixed(1)} cm³. Use a larger or an emptier vessel.`);
    return this.done(this.told(this.run([from, into], (a, b) => drainLowerLayer(a, b, this.now())), "drainLower"), "drainLower", from, into);
  }

  distil(from: VesselId, into: VesselId, headC: number): Outcome<{ collectedMl: number; fractions: string[] }> {
    const no = this.between(from, into);
    if (no) return no;
    if (!Number.isFinite(headC)) return refuse("bad-amount", "That is not a temperature.");
    return this.done(this.told(this.run([from, into], (a, b) => distil(a, b, headC, this.now())), "distil"), "distil", from, into, headC);
  }

  /* ---------- stopper, heat and tests ---------- */

  seal(id: VesselId): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    if (!this.vessels.type(id).stopper) return refuse("unsupported", `A ${this.vessels.type(id).name} is open at the top: it cannot be stoppered.`);
    if (!(this.vessels.contents[id].volumeMl > 0)) return refuse("empty", "There is nothing to keep in: the vessel is empty.");
    return this.done(this.run([id], (v) => seal(v, this.now())), "seal", id);
  }
  unseal(id: VesselId): Outcome<void> {
    return this.unknown(id) ?? this.done(this.told(this.run([id], (v) => unseal(v, this.now())), "unseal"), "unseal", id);
  }

  /** Where a vessel stands now, the heat going into it there, W, and the bath's temperature, °C, if it is in the bath. */
  setHeat(id: VesselId, place: HeatPlace | "bench", watts: number, bathC: number | null = null): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    if (!(Number.isFinite(watts) && watts >= 0) || (bathC !== null && !Number.isFinite(bathC))) return refuse("bad-amount", "That is not an amount of heat.");
    const { heat, name } = this.vessels.type(id);
    if ((place !== "bench" && !heat.includes(place)) || (watts > 0 && place !== "hotplate" && place !== "tripod") || (bathC !== null && place !== "bath")) return refuse("unsupported", `A ${name} is not heated there.`);
    const v = this.vessels.engineVessel(id);
    // Asked every tick, so only a change is written down.
    if (v.heatW !== watts || v.bathC !== bathC) this.wrote("setHeat", [id, place, watts, bathC]);
    v.heatW = watts;
    v.bathC = bathC;
    return { ok: true, value: undefined, faults: [] };
  }

  splint(id: VesselId, splint: "lit" | "glowing", depth = 0): Outcome<SplintResult> {
    const no = this.unknown(id);
    if (no) return no;
    if (this.vessels.contents[id].sealed) return refuse("unsupported", `The ${this.vessels.name(id)} is stoppered: take the stopper out, then hold the splint at the mouth straight away.`);
    if (!Number.isFinite(depth)) return refuse("bad-amount", "That is not a depth.");
    return this.done(this.told(this.run([id], (v) => splintTest(v, splint, this.now(), Math.min(1, Math.max(0, depth)))), "splint"), "splint", id, splint, depth);
  }
  gasTest(id: VesselId, test: "splint" | "limewater"): Outcome<string> {
    return this.unknown(id) ?? this.run([id], (v) => gasTest(v, test, this.now()));
  }

  /* ---------- time ---------- */

  /** Let `dt` seconds pass in one vessel. */
  step(id: VesselId, dt: number): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    if (!positive(dt)) return refuse("bad-amount", "Time only goes forward.");
    return this.told(this.run([id], (v) => step(v, this.data, dt, this.now())), "step", { dt });
  }

  /**
   * Dissolved air, in every vessel: new liquid brings its air with it, liquid taken out takes its share
   * away, and warming drives some off (why bubbles form inside a beaker long before it boils).
   */
  airTick() {
    for (const id of this.vessels.ids("all")) {
      const v = this.vessels.engineVessel(id);
      const last = this.airSeen.get(v) ?? { ml: 0, tempC: v.tempC };
      const { "O2(g)": o2, "N2(g)": n2 } = v.species;
      const before = this.watcher ? ({ ...v, species: { ...v.species } } as VesselView) : null;
      if (v.volumeMl > last.ml + 0.01) seedDissolvedAir(v, v.volumeMl - last.ml, v.tempC);
      else if (v.volumeMl < last.ml - 0.01 && last.ml > 0) {
        const keep = Math.max(0, v.volumeMl / last.ml);
        for (const g of ["O2(g)", "N2(g)"]) if (v.species[g]) v.species[g] *= keep;
      }
      if (v.tempC > last.tempC + 0.5) {
        const off = degassedOnWarming(v, last.tempC, v.tempC);
        for (const [g, n] of Object.entries(off)) if (v.species[g]) v.species[g] = Math.max(0, v.species[g] - n);
      }
      // At a temperature that cannot be, there is no answer: leave the air as it was, so the vessel stays usable.
      for (const [g, was] of [["O2(g)", o2], ["N2(g)", n2]] as const)
        if (g in v.species && !Number.isFinite(v.species[g])) {
          if (was === undefined) delete v.species[g];
          else v.species[g] = was;
        }
      this.airSeen.set(v, { ml: v.volumeMl, tempC: Math.abs(v.tempC - last.tempC) > 0.5 ? v.tempC : last.tempC });
      if (before && (v.species["O2(g)"] !== o2 || v.species["N2(g)"] !== n2)) this.tell("air", {}, [{ id, before }]);
    }
  }

  /* ---------- whole vessels: washing and undo ---------- */

  /** Wash a vessel out, or replace a broken one: empty and clean, with no notes. What was in it goes to `to`, the waste container unless said. */
  renew(id: VesselId, to = "drain:waste"): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    const before = this.vessels.contents[id];
    this.vessels.replace(id, this.vessels.fresh(id));
    this.tell("renew", { to }, [{ id, before }]);
    this.wrote("renew", [id, ...(to !== "drain:waste" ? [to] : [])]);
    return { ok: true, value: undefined, faults: [] };
  }
  /** A copy to come back to with `restore`, whatever state the engine left the vessel in. (Throws for an unknown vessel.) */
  copy(id: VesselId): VesselView {
    const v = this.vessels.engineVessel(id);
    const copy = structuredClone(v);
    const air = this.airSeen.get(v);
    this.copyNo.set(copy, ++this.copies);
    this.wrote("copy", [id, this.copies]);
    if (air) this.airSeen.set(copy, { ...air }); // it already has its air: it must not be given it again
    return copy;
  }
  restore(id: VesselId, copy: VesselView): Outcome<void> {
    const no = this.unknown(id);
    if (no) return no;
    const type = this.vessels.type(id);
    const like = this.vessels.fresh(id); // every part a vessel always has must be there, and of the same kind
    const same = !!copy && (Object.keys(like) as (keyof Vessel)[]).every((k) => k === "residualMl" || typeof copy[k] === typeof like[k] && Array.isArray(copy[k]) === Array.isArray(like[k]));
    if (!same || copy.capacityMl !== type.capacityMl || copy.neck !== type.neck || unsound(copy as Vessel)) return refuse("bad-item", `That is not a copy of the ${this.vessels.name(id)}.`);
    const v = structuredClone(copy) as Vessel; // the copy stays a copy
    if (like.residualMl === undefined) delete v.residualMl; // it belongs to the kind of vessel, not to what is in it
    else v.residualMl = like.residualMl;
    const air = this.airSeen.get(copy as Vessel);
    if (air) this.airSeen.set(v, { ...air });
    const before = this.vessels.contents[id];
    this.vessels.replace(id, v);
    this.tell("restore", {}, [{ id, before }]);
    this.wrote("restore", [id, this.copyNo.get(copy) ?? 0]);
    return { ok: true, value: undefined, faults: [] };
  }
  /** For a saved session (session.ts): put saved contents in a vessel, and tell what its air was worked out from. */
  load(id: VesselId, contents: VesselView, air?: { ml: number; tempC: number }) {
    const r = this.restore(id, contents);
    if (!r.ok) throw new Error(r.message);
    if (air) this.airSeen.set(this.vessels.engineVessel(id), { ...air });
  }
  airOf(id: VesselId): { ml: number; tempC: number } | undefined {
    return this.airSeen.get(this.vessels.engineVessel(id));
  }

  /** Glass emptied after a rinse keeps only a film too thin to matter, so it counts as clean. */
  forgetFilm(id: VesselId, to: Drain = "waste") {
    if (!this.vessels.has(id)) return;
    const v = this.vessels.engineVessel(id);
    const traces = Object.values(v.unrinsed ?? {}).reduce((a, b) => a + b, 0);
    if (!(v.volumeMl > residualMl(v)) && traces < 1e-6 && (v.film || Object.keys(v.unrinsed ?? {}).length)) {
      const before = { ...v } as VesselView;
      v.unrinsed = {};
      delete v.film;
      this.tell("forgetFilm", { to: `drain:${to}` }, [{ id, before }]);
      this.wrote("forgetFilm", [id, ...(to !== "waste" ? [to] : [])]);
    }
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
