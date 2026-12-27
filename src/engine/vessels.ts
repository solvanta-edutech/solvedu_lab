// Stage B3: which vessels exist, and what each kind of vessel can do.
//
// One entry in VESSEL_TYPES describes a kind of glassware; one entry in BENCH_VESSELS puts one on
// the bench. Nothing else in the lab lists vessels. The contents of a vessel are the engine's
// (`Vessel` in types.ts); how it looks is the scene's. To add a kind of vessel, add its data here,
// or call `defineType` and `add` while the lab is running.

import residualJson from "../data/residual-volumes.json";
import { createVessel } from "./chemistry";
import { PROVISIONAL_RESIDUAL, residualProblems, type ResidualVolume } from "./residual";
import { sepData } from "./separation";
import type { Vessel } from "./types";

export type HeatPlace = "hotplate" | "tripod" | "bath";

export interface VesselType {
  id: string;
  /** As it is said in a sentence: "conical flask". */
  name: string;
  /** What the learner collects from the equipment store to have it. */
  kitId: string;
  capacityMl: number;
  /** A narrow mouth keeps gas in. (Whether a pour splashes goes by capacity: see separation.ts.) */
  neck: "wide" | "narrow";
  /** Heat the empty glass takes up, J/K (an estimate from its mass). */
  glassJPerK: number;
  glass: "borosilicate glass" | "soda glass";
  /** Where it may be heated. */
  heat: readonly HeatPlace[];
  /** It can be closed with a stopper. */
  stopper: boolean;
  /** It fits the centrifuge. */
  centrifuge: boolean;
  /** What stays on its glass when it is emptied, if that has been established for this kind. Without it: the lab's provisional figure. */
  residual?: ResidualVolume;
}

/** The names are kept from before B3: saved logs, practicals and the scene use them. */
export type TubeId = "tube0" | "tube1" | "tube2" | "tube3" | "tube4";
export type BuiltInVesselId = "beaker" | "flask" | TubeId;
/** Any registered vessel. Always check one that comes from outside with `registry.has`. */
export type VesselId = BuiltInVesselId | (string & {});

const TYPES: readonly VesselType[] = [
  { id: "beaker250", name: "beaker", kitId: "beaker250", capacityMl: 250, neck: "wide", glassJPerK: 85, glass: "borosilicate glass", heat: ["hotplate", "tripod", "bath"], stopper: false, centrifuge: false },
  // It stays clamped under the burette, so it does not go on the tripod.
  { id: "conical250", name: "conical flask", kitId: "conical", capacityMl: 250, neck: "narrow", glassJPerK: 110, glass: "borosilicate glass", heat: ["hotplate", "bath"], stopper: true, centrifuge: false },
  { id: "testtube", name: "test tube", kitId: "testtubes", capacityMl: sepData.testTubeMl, neck: "narrow", glassJPerK: 14, glass: "soda glass", heat: [], stopper: true, centrifuge: true },
  // 250 cm³ at the mark; 300 with its neck, so that it can be spoiled by going past the mark. Its neck is
  // narrow in life, but the lab has always treated it as wide, and B3 changes no behaviour.
  { id: "volumetric250", name: "volumetric flask", kitId: "volflask", capacityMl: 300, neck: "wide", glassJPerK: 110, glass: "borosilicate glass", heat: [], stopper: true, centrifuge: false },
];

const ESTABLISHED = residualJson.vessels as Record<string, ResidualVolume>;
/** With whatever has been established about each (data/residual-volumes.json). */
export const withResiduals = (types: readonly VesselType[], known: Readonly<Record<string, ResidualVolume>>): VesselType[] => types.map((d) => (known[d.id] ? { ...d, residual: known[d.id] } : d));
export const VESSEL_TYPES: readonly VesselType[] = withResiduals(TYPES, ESTABLISHED);

export interface VesselEntry {
  readonly id: VesselId;
  readonly type: VesselType;
  /** As it is said in a sentence: "test tube 3". */
  readonly name: string;
  /**
   * "bench": general glassware, which can be worked in, poured from and poured into.
   * "station": belongs to one piece of equipment, which looks after it (the volumetric flask). It is filled
   * there with measured amounts, and nothing is poured into it from other glassware.
   */
  readonly use: "bench" | "station";
}

export type NewVessel = { id: string; type: string; name?: string; use?: "bench" | "station" };

export const BENCH_VESSELS: readonly NewVessel[] = [
  { id: "beaker", type: "beaker250" },
  { id: "flask", type: "conical250" },
  ...[1, 2, 3, 4, 5].map((n) => ({ id: `tube${n - 1}`, type: "testtube", name: `test tube ${n}` })),
  { id: "volflask", type: "volumetric250", use: "station" as const },
];

/** Contents as everything outside the engine sees them: to read, never to set. */
export type VesselView = Readonly<Omit<Vessel, "species">> & { readonly species: Readonly<Vessel["species"]> };

export class VesselError extends Error {}

/** These name places in the lab that liquid is poured into, so no vessel may be called them. */
const RESERVED = new Set(["sink", "waste", "__proto__", "constructor", "prototype"]);
const ID = /^[a-z][a-zA-Z0-9-]{0,39}$/;
const soundId = (id: unknown): id is string => typeof id === "string" && ID.test(id) && !RESERVED.has(id);
/** Names are shown on the page, so they may not carry markup. */
const soundName = (s: unknown): s is string => typeof s === "string" && s.trim().length > 0 && !/[<>&"]/.test(s);
const HEAT_PLACES: readonly string[] = ["hotplate", "tripod", "bath"];

/** Everything wrong with a definition, or an empty list. */
export function typeProblems(d: VesselType): string[] {
  if (!d || typeof d !== "object") return ["it is not a definition"];
  const out: string[] = [];
  const positive = (n: unknown, max: number) => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= max;
  if (!soundId(d.id)) out.push("its id must be letters, digits and hyphens, starting with a small letter");
  if (!soundName(d.name)) out.push("it needs a name, in plain text");
  if (!soundName(d.kitId)) out.push("it needs the id of the equipment it is collected as");
  if (!positive(d.capacityMl, 10_000)) out.push("its capacity must be more than 0 and at most 10 000 cm³");
  if (d.neck !== "wide" && d.neck !== "narrow") out.push("its neck must be wide or narrow");
  if (!positive(d.glassJPerK, 10_000)) out.push("the heat its glass takes up must be a positive number");
  if (d.glass !== "borosilicate glass" && d.glass !== "soda glass") out.push("its glass must be borosilicate or soda glass");
  if (!Array.isArray(d.heat) || [...d.heat].some((h) => !HEAT_PLACES.includes(h)) || new Set(d.heat).size !== d.heat.length) out.push("the places it can be heated must be from: hotplate, tripod, bath");
  if (typeof d.stopper !== "boolean" || typeof d.centrifuge !== "boolean") out.push("it must say whether it takes a stopper and fits the centrifuge");
  if (d.residual !== undefined) out.push(...residualProblems(d.residual, d.capacityMl));
  return out;
}

export class VesselRegistry {
  private types = new Map<string, VesselType>();
  private entries = new Map<string, VesselEntry>();
  private held: Record<string, Vessel> = Object.create(null);

  /** Told of each vessel added after the lab was set up (session.ts keeps the journal). */
  added: (type: VesselType, vessel: NewVessel) => void = () => {};

  /** The lab's own vessels unless told otherwise. */
  constructor(types: readonly VesselType[] = VESSEL_TYPES, vessels: readonly NewVessel[] = BENCH_VESSELS) {
    for (const d of types) this.defineType(d);
    for (const v of vessels) this.add(v);
  }

  /** Make a new kind of vessel known. Throws a VesselError, and changes nothing, if it is not sound. */
  defineType(given: VesselType): VesselType {
    if (!given || typeof given !== "object") throw new VesselError(`That vessel type was not accepted: ${typeProblems(given).join("; ")}.`);
    const d = { ...given, heat: Array.isArray(given?.heat) ? [...given.heat] : given?.heat }; // what is checked is what is kept
    const wrong = typeProblems(d);
    if (wrong.length) throw new VesselError(`Vessel type "${String(d.id)}" was not accepted: ${wrong.join("; ")}.`);
    if (this.types.has(d.id)) throw new VesselError(`There is already a vessel type "${d.id}".`);
    const type = Object.freeze({ ...d, heat: Object.freeze(d.heat), ...(d.residual ? { residual: Object.freeze({ ...d.residual }) } : {}) });
    this.types.set(type.id, type);
    return type;
  }

  /** Put a clean, empty vessel of a known type in the lab. Throws a VesselError, and changes nothing, if it cannot. */
  add(given: NewVessel): VesselEntry {
    const v = { ...given };
    if (!soundId(v.id)) throw new VesselError(`"${String(v.id)}" cannot be the id of a vessel.`);
    if (this.entries.has(v.id)) throw new VesselError(`There is already a vessel "${v.id}".`);
    const type = this.types.get(v.type);
    if (!type) throw new VesselError(`Vessel "${v.id}" is of an unknown type, "${String(v.type)}".`);
    if (v.name !== undefined && !soundName(v.name)) throw new VesselError(`Vessel "${v.id}" needs a name, in plain text.`);
    if (v.use !== undefined && v.use !== "bench" && v.use !== "station") throw new VesselError(`Vessel "${v.id}" must be for the bench or for a station.`);
    const name = v.name ?? type.name;
    if ([...this.entries.values()].some((e) => e.name === name)) throw new VesselError(`There is already a "${name}": give vessel "${v.id}" a name of its own.`);
    const entry: VesselEntry = Object.freeze({ id: v.id, type, name, use: v.use ?? "bench" });
    this.entries.set(entry.id, entry);
    this.held[entry.id] = this.fresh(entry.id);
    this.added(type, { id: entry.id, type: type.id, name, use: entry.use });
    return entry;
  }

  hasType(id: string): boolean {
    return this.types.has(id);
  }
  has(id: unknown): id is VesselId {
    return typeof id === "string" && this.entries.has(id);
  }
  /** Throws for a vessel that does not exist: ask `has` first about an id from outside. */
  entry(id: VesselId): VesselEntry {
    const e = this.entries.get(id);
    if (!e) throw new VesselError(`There is no vessel "${id}".`);
    return e;
  }
  type(id: VesselId): VesselType {
    return this.entry(id).type;
  }
  name(id: VesselId): string {
    return this.entry(id).name;
  }
  /** What stays on its glass when it is emptied, and how well that is known. */
  residual(id: VesselId): ResidualVolume {
    return this.type(id).residual ?? PROVISIONAL_RESIDUAL;
  }
  /** Ids in the order they were added: the general glassware, unless asked for all of them. */
  ids(use: "bench" | "station" | "all" = "bench"): VesselId[] {
    return [...this.entries.values()].filter((e) => use === "all" || e.use === use).map((e) => e.id);
  }

  /** What is in each vessel now, by id. Always current: an id's object is replaced by undo and by washing. */
  get contents(): Readonly<Record<BuiltInVesselId | "volflask", VesselView>> & Readonly<Record<string, VesselView>> {
    return this.held as Record<string, Vessel> & Record<BuiltInVesselId | "volflask", Vessel>;
  }

  /** A clean, empty vessel of this one's type, at room temperature. Not put in the lab. */
  fresh(id: VesselId): Vessel {
    const type = this.type(id);
    const v = createVessel(type.capacityMl);
    v.neck = type.neck;
    if (type.residual) v.residualMl = type.residual.cm3;
    return v;
  }

  /** For the bridge alone (bridge.ts): the engine's own object, and putting another in its place. */
  engineVessel(id: VesselId): Vessel {
    this.entry(id);
    return this.held[id];
  }
  replace(id: VesselId, v: Vessel) {
    this.entry(id);
    if (!v) throw new VesselError(`Nothing was given to put in place of "${id}".`);
    if (Object.entries(this.held).some(([other, x]) => x === v && other !== id)) throw new VesselError(`"${id}" cannot share its contents with another vessel.`);
    this.held[id] = v;
  }
}
