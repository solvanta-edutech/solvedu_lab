// Stage 2: the lab's material, all of it. This joins the general ledger (ledger.ts) to this lab: it watches the chemistry
// bridge and writes down where everything went, and it keeps what is outside the vessels: in a measuring
// cylinder, a pipette, the burette or the weighing boat, on a filter paper, on its way through the air, or spilt.
//
// It works out no chemistry. What reacted, and how far, is read from the engine afterwards (`progress`); the only
// thing worked out here is how much water that made or used, from the atoms, because the engine has no species for
// water. If the atoms do not come out even, the difference is written to "unexplained", in plain sight, and never dropped.
//
// Equipment keeps what it holds until somebody empties it. Picking it up, putting it down, or looking elsewhere is not a transfer.

import type { BridgeWatcher, ChemistryBridge, Outcome, Poured, WatchDetail } from "../engine/bridge";
import type { Drain } from "../engine/disposal";
import type { InstrumentSet } from "../engine/instruments";
import { sepData } from "../engine/separation";
import supplyJson from "../data/supply.json";
import type { Item, ReactionData, Vessel } from "../engine/types";
import type { VesselId, VesselRegistry, VesselView } from "../engine/vessels";
import { chemistryDomain, composition, contentsOf, indicator, isOrganicLiquid, mlOfLiquid, vapourOf, WATER, WATER_G_PER_MOL, waterIn, STEAM } from "./chemistry";
import { Ledger, LedgerError, placesOf, type Amounts, type Change, type Domain, type Entry, type LedgerState, type Move, type PlaceId, type PlaceKind } from "./ledger";

/* ---------- places ---------- */

/** Every kind of place material can be in this lab, besides the bottles (see `StockSupply`). */
export const PLACES: readonly PlaceKind[] = [
  { kind: "vessel", what: "in glassware" },
  { kind: "headspace", what: "gas above the liquid" },
  { kind: "film", what: "clinging to unrinsed glass" },
  { kind: "instrument", what: "in a burette, pipette or measuring cylinder" },
  { kind: "boat", what: "in the weighing boat" },
  { kind: "paper", what: "on a filter paper: the residue, and the liquid it soaked up" },
  { kind: "stream", what: "on its way: run out, and not landed yet" },
  { kind: "drain", what: "down the sink, or in the waste container" },
  { kind: "spill", what: "spilt on the bench or the floor" },
  { kind: "air", what: "the air of the room", open: "The room's air is outside the experiment: it takes in gas and steam, and gives dissolved air." },
  { kind: "opening", what: "there before this record began", open: "What the vessels held when the record was started." },
  { kind: "unexplained", what: "made or lost by the engine, with nothing to account for it", open: "Nothing should ever be here. If something is, it is a fault in the engine." },
];

/**
 * What there is of a reagent. Each bottle in the lab has its own entry in data/supply.json; one that has none may not be
 * taken from. What an endless bottle gives is not new material: it comes from that bottle, it is counted, and the ledger
 * lists the bottle among the lab's sources with the reason.
 */
export type StockSupply = { readonly kind: "finite"; readonly ml: number } | { readonly kind: "endless"; readonly because: string };
const DECLARED = supplyJson.bottles as Record<string, StockSupply>;
export function declaredSupply(itemId: string): StockSupply {
  const s = DECLARED[itemId];
  if (!s) throw new LedgerError(`Nobody has said whether the bottle "${itemId}" runs out (data/supply.json), so nothing may be taken from it.`);
  return s;
}
const stock = (supply: (itemId: string) => StockSupply): PlaceKind => ({
  kind: "stock",
  what: "a reagent bottle or jar",
  open: (itemId) => {
    const s = supply(itemId);
    return s.kind === "endless" ? s.because : `It held ${s.ml} cm³ when the lab began.`;
  },
});

/** Where a piece of equipment is. Exactly one of these is true at any moment. */
export type EquipmentWhere =
  | { readonly at: "store" }
  | { readonly at: "hand" }
  | { readonly at: "bench"; readonly ws: string; readonly x: number; readonly z: number }
  | { readonly at: "shelf"; readonly ws: string; readonly tier: number; readonly x: number }
  | { readonly at: "floor"; readonly ws: string; readonly x: number; readonly z: number }
  | { readonly at: "on"; readonly what: string }; // the hot plate, the tripod, the bath, a clamp

/** What is in a measuring instrument or the weighing boat. */
export interface Load {
  /** The bottled reagent it came from; null for a mixture drawn from a vessel. */
  item: Item | null;
  /** The true volume, cm³. Learners see `recorded`. */
  ml: number;
  /** As a careful learner reads it: "25.0". */
  recorded: string;
  /** Weighed solids: the mass, g, and what it comes to. */
  g?: number;
  species?: string;
  mol?: number;
  /** A mixture drawn from a vessel: kept as the engine's own kind of contents, so that it goes on as it was. */
  portion?: Vessel;
}
export interface Flight {
  item: Item;
  ml: number;
  from: PlaceId;
}
export interface Paper {
  id: string;
  /** What was filtered, and when. */
  from: VesselId;
  tick: number;
  /** In the funnel until the next one is put in; then laid aside. */
  where: "funnel" | "aside";
}
export interface Spill {
  id: string;
  tick: number;
  on: "bench" | "floor";
  ws?: string;
  x?: number;
  z?: number;
  /** What it ran out of, or missed. */
  beside: string;
}

export interface MaterialsState {
  ledger: LedgerState;
  loads: Record<string, Load>;
  flights: Record<string, Flight>;
  papers: Paper[];
  spills: Spill[];
  where: Record<string, EquipmentWhere>;
  broken: string[];
  burette: { itemId: string | null; scale: number; draws: number };
  counts: { flight: number; paper: number; spill: number };
}

/* ---------- reading what the engine keeps ---------- */

/** All that a vessel's liquid and solids are, water and indicator included. */
function inside(v: Pick<VesselView, "volumeMl" | "species" | "indicatorDrops">): Amounts {
  const out: Amounts = {};
  for (const s in v.species) if (v.species[s]) out[s] = v.species[s];
  for (const i in v.indicatorDrops) if (v.indicatorDrops[i]) out[indicator(i)] = v.indicatorDrops[i];
  const w = waterIn(v.volumeMl, v.species);
  if (w) out[WATER] = w;
  return out;
}
function gasOver(v: Pick<VesselView, "openGas" | "headGas">): Amounts {
  const out: Amounts = {};
  for (const part of [v.openGas, v.headGas]) for (const s in part) if (part[s]) out[s] = (out[s] ?? 0) + part[s];
  return out;
}
/** The film on unrinsed glass: its substances, its water, and any indicator. */
const film = (v: Pick<VesselView, "unrinsed" | "film">): Amounts => inside({ volumeMl: v.film?.ml ?? 0, species: v.unrinsed ?? {}, indicatorDrops: v.film?.drops ?? {} });
/** a + times × b. */
function plus(a: Readonly<Amounts>, b: Readonly<Amounts>, times = 1): Amounts {
  const out = { ...a };
  for (const id in b) out[id] = (out[id] ?? 0) + b[id] * times;
  return out;
}
const scaled = (a: Readonly<Amounts>, f: number): Amounts => Object.fromEntries(Object.entries(a).map(([id, n]) => [id, n * f]));
const clip = (f: number) => (Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : 0);

/** Moves being collected for one entry. An amount below nothing is a move the other way. */
class Moves {
  readonly list: Move[] = [];
  add(what: Readonly<Amounts>, from: PlaceId, to: PlaceId, held?: Move["held"]) {
    for (const id in what) {
      const n = what[id];
      if (Math.abs(n) < 1e-15) continue;
      const other = held === "from" ? "to" : held === "to" ? "from" : held;
      this.list.push(n > 0 ? { what: id, amount: n, from, to, ...(held ? { held } : {}) } : { what: id, amount: -n, from: to, to: from, ...(other ? { held: other } : {}) });
    }
  }
}

/** A reaction as the ledger needs it: what one mole of it takes and makes, water included. */
interface KnownReaction {
  id: string;
  takes: Amounts;
  makes: Amounts;
  water: number;
}

export class BenchMaterials implements BridgeWatcher {
  readonly ledger: Ledger;
  private loads = new Map<string, Load>();
  private flights = new Map<string, Flight>();
  private paperList: Paper[] = [];
  private spillList: Spill[] = [];
  private whereIs = new Map<string, EquipmentWhere>();
  private brokenGlass = new Set<string>();
  private counts = { flight: 0, paper: 0, spill: 0 };
  private readonly reactions: KnownReaction[];
  private buretteSeen = "";
  /** Set while a vessel is being put back by undo: that is not a transfer. */
  private notLooking = false;

  /** Told of each operation here, with what it takes to do it again (session.ts keeps the journal). */
  wrote: (op: string, args: unknown[]) => void = () => {};

  constructor(
    private readonly registry: VesselRegistry,
    private readonly bridge: ChemistryBridge,
    data: ReactionData,
    readonly instruments: InstrumentSet,
    private readonly now: () => number,
    private readonly supply: (itemId: string) => StockSupply = declaredSupply,
    /** Other subjects whose materials this lab may hold one day. */
    also: readonly Domain[] = [],
  ) {
    this.ledger = new Ledger(
      [chemistryDomain(), ...also],
      [stock(supply), ...PLACES],
      [
        { places: () => this.vesselPlaces(), holds: (p) => this.inVesselPlace(p) },
        { places: () => this.toolPlaces(), holds: (p) => this.inTool(p) },
      ],
      now,
    );
    this.reactions = data.reactions.map((r) => {
      // Water is left out of the recorded amounts, so it is what makes the hydrogen come out even. Whether the oxygen
      // and all the rest do too is then a real check, made each time by the ledger.
      const h = (side: Record<string, number>) => Object.entries(side).reduce((sum, [s, n]) => sum + n * (composition(s)?.H ?? 0), 0);
      const water = (h(r.reactants) - h(r.products)) / 2;
      return { id: r.id, takes: plus({ ...r.reactants }, water < 0 ? { [WATER]: -water } : {}), makes: plus({ ...r.products }, water > 0 ? { [WATER]: water } : {}), water };
    });
    for (const id of registry.ids("all")) this.opening(id);
    bridge.watcher = this;
  }

  private opening(id: VesselId) {
    const v = this.registry.contents[id];
    const m = new Moves();
    m.add(inside(v), "opening:bench", `vessel:${id}`, "to");
    m.add(film(v), "opening:bench", `film:${id}`, "to");
    m.add(gasOver(v), "opening:bench", `headspace:${id}`, "to");
    this.ledger.post({ cause: "opening", kind: "act", moves: m.list });
  }

  /* ---------- holders: what others keep ---------- */

  private *vesselPlaces(): Iterable<PlaceId> {
    for (const id of this.registry.ids("all")) {
      yield `vessel:${id}`;
      yield `film:${id}`;
      yield `headspace:${id}`;
    }
  }
  private inVesselPlace(p: PlaceId): Amounts {
    const [kind, id] = split(p);
    const v = this.registry.contents[id];
    return kind === "vessel" ? inside(v) : kind === "film" ? film(v) : gasOver(v);
  }
  private *toolPlaces(): Iterable<PlaceId> {
    for (const id of this.loads.keys()) yield toolPlace(id);
    for (const id of this.flights.keys()) yield id;
    if (this.instruments.burette.itemId) yield "instrument:burette";
  }
  private inTool(p: PlaceId): Amounts {
    if (p === "instrument:burette") {
      const item = this.buretteItem;
      return item ? contentsOf(item, this.instruments.burette.remainingCm3) : {};
    }
    const f = this.flights.get(p);
    if (f) return contentsOf(f.item, f.ml);
    const load = this.loads.get(split(p)[1]);
    return load ? this.ofLoad(load) : {};
  }
  private ofLoad(l: Load): Amounts {
    if (l.portion) return inside(l.portion);
    if (l.species) return { [l.species]: l.mol ?? 0 };
    return l.item ? contentsOf(l.item, l.ml) : {};
  }

  /** The reagent in the burette, as it was when it was filled. */
  private buretteItem: Item | null = null;

  /* ---------- watching the bridge ---------- */

  changed(op: string, vessels: { id: VesselId; before: VesselView; after: VesselView }[], about: WatchDetail) {
    if (this.notLooking) return;
    const [a, b] = vessels;
    switch (op) {
      case "step":
        return this.stepped(a.id, a.before, a.after, about.dt!);
      case "add":
        return this.added(a.id, a.before, a.after, about);
      case "pour":
      case "decant":
      case "drainLower":
      case "distil":
      case "filter":
        return this.poured(op, a, b, about);
      case "pourAway":
        return this.pouredAway(a, about);
      case "drawOff":
        return this.drawnOff(a, about);
      case "tipOutSolids": {
        const m = new Moves();
        m.add(plus(inside(a.before), inside(a.after), -1), `vessel:${a.id}`, about.to!, "from");
        return this.ledger.post({ cause: "solids tipped out", kind: "act", moves: m.list });
      }
      case "renew": {
        const m = new Moves();
        const own = this.ledger.kept(`vessel:${a.id}`);
        m.add(inside(a.before), `vessel:${a.id}`, about.to!, "from");
        m.add(own, `vessel:${a.id}`, about.to!);
        m.add(film(a.before), `film:${a.id}`, about.to!, "from");
        m.add(this.ledger.kept(`film:${a.id}`), `film:${a.id}`, about.to!);
        m.add(gasOver(a.before), `headspace:${a.id}`, "air:room", "from");
        return this.ledger.post({ cause: "emptied and washed", kind: "act", moves: m.list });
      }
      case "forgetFilm": {
        const m = new Moves();
        m.add(film(a.before), `film:${a.id}`, about.to!, "from");
        m.add(this.ledger.kept(`film:${a.id}`), `film:${a.id}`, about.to!);
        return this.ledger.post({ cause: "rinsed away", kind: "act", moves: m.list });
      }
      case "unseal": {
        const m = new Moves();
        m.add(plus(gasOver(a.before), gasOver(a.after), -1), `headspace:${a.id}`, "air:room", "from");
        return this.ledger.post({ cause: "stopper taken out", kind: "act", moves: m.list });
      }
      case "splint":
        return this.splint(a.id, a.before, a.after);
      case "air": {
        const m = new Moves();
        m.add(plus(inside(a.after), inside(a.before), -1), "air:room", `vessel:${a.id}`, "to");
        return this.ledger.post({ cause: "dissolved air", kind: "time", moves: m.list });
      }
      case "restore": {
        const m = new Moves();
        m.add(plus(inside(a.after), inside(a.before), -1), "opening:bench", `vessel:${a.id}`, "to");
        m.add(plus(film(a.after), film(a.before), -1), "opening:bench", `film:${a.id}`, "to");
        m.add(plus(gasOver(a.after), gasOver(a.before), -1), "opening:bench", `headspace:${a.id}`, "to");
        return this.ledger.post({ cause: "contents put back", kind: "act", moves: m.list });
      }
    }
  }

  /** What is still over when everything known has been taken off: rounding is dropped, and anything more is a fault that must be seen. */
  private leftOver(m: Moves, rest: Amounts, at: PlaceId, size: Amounts) {
    const real: Amounts = {};
    for (const id in rest) if (Math.abs(rest[id]) > 1e-11 * Math.max(1, Math.abs(size[id] ?? 0))) real[id] = rest[id];
    m.add(real, at, "unexplained:engine", "from");
  }

  /** The film on unrinsed glass has joined what was put in, water that reactions made in it included. What it added is returned. */
  private rinseIn(m: Moves, id: VesselId, before: VesselView, after: VesselView): Amounts {
    const joined = plus(film(before), film(after), -1);
    m.add(joined, `film:${id}`, `vessel:${id}`, "both");
    if (Object.keys(joined).length) m.add(this.ledger.kept(`film:${id}`), `film:${id}`, `vessel:${id}`);
    return joined;
  }
  /** A vessel has been emptied, and a film of what it held stays on the glass. What stayed is returned: it did not go with the rest. */
  private filmLeft(m: Moves, id: VesselId, before: VesselView, after: VesselView): Amounts {
    const stayed = plus(film(after), film(before), -1);
    m.add(stayed, `vessel:${id}`, `film:${id}`, "both");
    const [own, w] = [this.ledger.kept(`vessel:${id}`)[WATER] ?? 0, inside(before)[WATER] ?? 0];
    if (own && stayed[WATER] && w > 0) m.add({ [WATER]: own * clip(stayed[WATER] / w) }, `vessel:${id}`, `film:${id}`);
    return stayed;
  }
  /** The part of the water that reactions made which stayed in the film. */
  private filmShare(before: VesselView, stayed: Amounts): number {
    const w = inside(before)[WATER] ?? 0;
    return w > 0 ? clip((stayed[WATER] ?? 0) / w) : 0;
  }

  private added(id: VesselId, before: VesselView, after: VesselView, { item, ml, from }: WatchDetail) {
    const m = new Moves();
    const flushed = this.rinseIn(m, id, before, after);
    const gained = plus(plus(inside(after), inside(before), -1), flushed, -1);
    const source = from ?? `stock:${item!.id}`;
    m.add(gained, source, `vessel:${id}`, from ? "both" : "to");
    if (from) this.takeFrom(from, ml ?? item!.dispense.volumeMl);
    this.ledger.post({ cause: `${item!.id} added`, kind: "act", moves: m.list });
  }

  private poured(op: string, a: { id: VesselId; before: VesselView; after: VesselView }, b: { id: VesselId; before: VesselView; after: VesselView }, about: WatchDetail) {
    const m = new Moves();
    const [from, into] = [`vessel:${a.id}`, `vessel:${b.id}`];
    const flushed = this.rinseIn(m, b.id, b.before, b.after);
    const landed = plus(plus(inside(b.after), inside(b.before), -1), flushed, -1);
    const had = inside(a.before);
    const stayed = this.filmLeft(m, a.id, a.before, a.after);
    const rest = plus(plus(plus(had, inside(a.after), -1), landed, -1), stayed, -1);
    m.add(landed, from, into, "both");

    let share: Amounts = {}; // of `rest`: what ran over or splashed
    let paper: PlaceId | null = null;
    if (op === "filter") {
      const through = b.after.volumeMl - b.before.volumeMl;
      const clung = (a.after.film?.ml ?? 0) - (a.before.film?.ml ?? 0);
      const left = a.before.volumeMl - clung - through;
      const over = Math.max(0, a.before.volumeMl - clung - sepData.filterPaperRetainsMl) - through;
      if (over > 1e-9) for (const id in rest) if (!id.endsWith("(s)")) share[id] = rest[id] * (over / left);
      paper = this.newPaper(a.id);
      m.add(plus(rest, share, -1), from, paper, "from");
    } else if (op === "pour" && (about.value as Poured).leftMl - (about.value as Poured).landedMl > 1e-9) share = rest;
    else this.leftOver(m, rest, from, had);
    const spill = Object.keys(share).length ? this.spillAt(b.id) : null;
    if (spill) m.add(share, from, spill, "from");

    // Water that reactions made goes with the rest of the water.
    const own = this.ledger.kept(from)[WATER] ?? 0;
    if (own) {
      const w = had[WATER] ?? 0;
      const f = (part: number | undefined, ml: number) => clip(w > 1e-9 ? (part ?? 0) / w : ml / a.before.volumeMl);
      const goes = f(landed[WATER], b.after.volumeMl - b.before.volumeMl - (b.before.film?.ml ?? 0));
      const spilt = spill ? Math.min(1 - goes, f(share[WATER], 0)) : 0;
      m.add({ [WATER]: own * goes }, from, into);
      if (spill) m.add({ [WATER]: own * spilt }, from, spill);
      const stays = 1 - goes - spilt - this.filmShare(a.before, stayed);
      if (paper) m.add({ [WATER]: own * stays }, from, paper);
      else if (!(a.after.volumeMl > 0) && stays > 0) m.add({ [WATER]: own * stays }, from, into);
    }
    this.ledger.post({ cause: { pour: "poured", decant: "decanted", drainLower: "lower layer run off", distil: "distilled", filter: "filtered" }[op]!, kind: "act", moves: m.list });
  }

  private pouredAway(a: { id: VesselId; before: VesselView; after: VesselView }, { to, value }: WatchDetail) {
    const m = new Moves();
    const from = `vessel:${a.id}`;
    const had = inside(a.before);
    const stayed = this.filmLeft(m, a.id, a.before, a.after);
    const gone = plus(plus(had, inside(a.after), -1), stayed, -1);
    const { leftMl, landedMl } = value as Poured;
    const lost = clip((leftMl - landedMl) / a.before.volumeMl);
    const splashed = lost > 1e-12 ? scaled(had, lost) : {};
    m.add(plus(gone, splashed, -1), from, to!, "from");
    const spill = lost > 1e-12 ? this.spillAt(to!.slice(6)) : null;
    if (spill) m.add(splashed, from, spill, "from");
    const own = this.ledger.kept(from)[WATER] ?? 0;
    if (own) {
      const all = a.after.volumeMl > 0 ? clip(leftMl / a.before.volumeMl) : 1 - this.filmShare(a.before, stayed);
      if (spill) m.add({ [WATER]: own * lost }, from, spill);
      m.add({ [WATER]: own * (all - lost) }, from, to!);
    }
    this.ledger.post({ cause: "poured away", kind: "act", moves: m.list });
  }

  private drawnOff(a: { id: VesselId; before: VesselView; after: VesselView }, { to, value }: WatchDetail) {
    const m = new Moves();
    const had = inside(a.before);
    const got = inside(value as Vessel);
    m.add(got, `vessel:${a.id}`, to!, "both");
    this.leftOver(m, plus(plus(had, inside(a.after), -1), got, -1), `vessel:${a.id}`, had);
    const own = this.ledger.kept(`vessel:${a.id}`)[WATER] ?? 0;
    if (own) m.add({ [WATER]: own * (a.after.volumeMl > 0 ? clip((got[WATER] ?? 0) / (had[WATER] ?? 0)) : 1) }, `vessel:${a.id}`, to!);
    this.ledger.post({ cause: "drawn up", kind: "act", moves: m.list });
  }

  /** The engine says when hydrogen popped: it burned with the oxygen of the air, as the result says. */
  private splint(id: VesselId, before: VesselView, after: VesselView) {
    const h2 = plus(gasOver(before), gasOver(after), -1)["H2(g)"] ?? 0;
    if (!(h2 > 0)) return;
    const m = new Moves();
    m.add({ "H2(g)": h2 }, `headspace:${id}`, "air:room", "from");
    const takes = { "H2(g)": h2, "O2(g)": h2 / 2 };
    const makes = { [STEAM]: h2 };
    this.ledger.post({ cause: "hydrogen popped", kind: "act", moves: m.list, changes: [{ at: "air:room", by: "test.splint-lit", takes, makes, own: plus(scaled(takes, -1), makes) }] });
  }

  /** One tick in one vessel: what reacted, what boiled away, and what gas got out. */
  private stepped(id: VesselId, before: VesselView, after: VesselView, dt: number) {
    let quiet = before.volumeMl === after.volumeMl;
    if (quiet) for (const s in after.gasRate) if (after.gasRate[s] > 0) quiet = false;
    if (quiet) for (const s in before.openGas) if (before.openGas[s] !== after.openGas[s]) quiet = false;
    if (quiet && before.sealed !== after.sealed) quiet = false;
    if (quiet) for (const s in after.species) if (before.species[s] !== after.species[s]) quiet = false;
    if (quiet) return;

    const at = `vessel:${id}`;
    const m = new Moves();
    const changes: Change[] = [];
    const was = inside(before);
    const is = inside(after);

    // What reacted, as the engine counted it.
    const did: Amounts = {}; // net change of every species, by the reactions it names
    let ownWater = 0;
    for (const r of this.reactions) {
      const extent = (after.progress[r.id] ?? 0) - (before.progress[r.id] ?? 0);
      if (!(extent > 0)) continue;
      const takes = scaled(r.takes, extent);
      const makes = scaled(r.makes, extent);
      for (const s in takes) did[s] = (did[s] ?? 0) - takes[s];
      for (const s in makes) did[s] = (did[s] ?? 0) + makes[s];
      changes.push({ at, by: r.id, takes, makes });
    }

    // Boiled away: the volume that went, organic liquid by organic liquid, and the rest of it water.
    const boiledMl = before.volumeMl - after.volumeMl;
    const steam: Amounts = {};
    if (boiledMl > 0) {
      let organicMl = 0;
      for (const s in before.species)
        if (isOrganicLiquid(s)) {
          const n = (before.species[s] ?? 0) + (did[s] ?? 0) - (after.species[s] ?? 0);
          if (n > 1e-15) {
            steam[s] = n;
            organicMl += mlOfLiquid(s, n);
          }
        }
      steam[WATER] = (boiledMl - organicMl) / WATER_G_PER_MOL;
    }

    // Gas given off, and what of it is still above the liquid.
    const made: Amounts = {};
    for (const s in after.gasRate) if (after.gasRate[s] > 0) made[s] = after.gasRate[s] * dt;
    const escaped = plus(plus(gasOver(before), made), gasOver(after), -1);

    // What is left over is the acid-base balance of dissolved carbonate, which the engine settles without naming a reaction.
    const rest: Amounts = {};
    for (const s of new Set([...Object.keys(was), ...Object.keys(is), ...Object.keys(did), ...Object.keys(made)])) {
      if (s === WATER) continue;
      const n = (is[s] ?? 0) - (was[s] ?? 0) + (made[s] ?? 0) + (steam[s] ?? 0) - (did[s] ?? 0);
      if (Math.abs(n) > 1e-17) rest[s] = n;
    }
    const net = this.ledger.parts(rest);
    const water = -(net.H ?? 0) / 2;
    const [takes, makes]: [Amounts, Amounts] = [{}, {}];
    for (const s in rest) if (rest[s] < 0) takes[s] = -rest[s];
    else makes[s] = rest[s];
    if (water > 0) makes[WATER] = water;
    else if (water < 0) takes[WATER] = -water;
    const lost = Object.keys(rest).length ? this.ledger.unbalanced(takes, makes) : [];
    if (lost.length) this.leftOver(m, scaled(rest, -1), at, was);
    else if (Object.keys(rest).length) changes.push({ at, by: "law.carbonate-equilibrium", takes, makes });

    // Water made and used is the ledger's to keep, since the engine's volume does not show it. A species that is an
    // organic liquid takes its volume with it when it reacts, which the engine's volume does not show either.
    ownWater = (did[WATER] ?? 0) + (lost.length ? 0 : water) - ((is[WATER] ?? 0) - (was[WATER] ?? 0) + (steam[WATER] ?? 0));
    if (Math.abs(ownWater) > 1e-17) {
      if (!changes.length) changes.push({ at, by: "law.volume-rounding", takes: {}, makes: {}, own: { [WATER]: ownWater } });
      else changes[0] = { ...changes[0], own: { [WATER]: ownWater } };
    }

    for (const s in made) m.add({ [s]: made[s] }, at, `headspace:${id}`, "both");
    m.add(escaped, `headspace:${id}`, "air:room", "from");
    if (boiledMl > 0) {
      const share = after.volumeMl > 0 ? clip((steam[WATER] ?? 0) / (was[WATER] ?? 0)) : 1;
      const extra = ((this.ledger.kept(at)[WATER] ?? 0) + ownWater) * share;
      for (const s in steam) this.vaporise(at, s, steam[s], "from", m, changes);
      if (extra) this.vaporise(at, WATER, extra, undefined, m, changes);
    }
    this.ledger.post({ cause: "time", kind: "time", moves: m.list, changes });
  }

  /** Liquid leaves a place as vapour. The vapour is the same substance, so this is a move, and a change of state on the way. */
  private vaporise(at: PlaceId, what: string, amount: number, held: "from" | undefined, m: Moves, changes: Change[]) {
    if (Math.abs(amount) < 1e-15) return;
    m.add({ [what]: amount }, at, "air:room", held);
    const gas = vapourOf(what);
    const [takes, makes] = amount > 0 ? [{ [what]: amount }, { [gas]: amount }] : [{ [gas]: -amount }, { [what]: -amount }];
    changes.push({ at: "air:room", by: "law.boiling", takes, makes, own: { [what]: -amount, [gas]: amount } });
  }

  /* ---------- measuring instruments, and what they hold ---------- */

  load(tool: string): Readonly<Load> | null {
    return this.loads.get(tool) ?? null;
  }
  get loaded(): readonly string[] {
    return [...this.loads.keys()];
  }

  /** What a careful learner reads on it now. */
  read(tool: string, recorded: string) {
    const load = this.loads.get(tool);
    if (!load || load.recorded === recorded) return;
    load.recorded = recorded;
    this.write("read", tool, recorded);
  }
  /** An instrument's contents in the shape of a vessel's, for the rules on what may go down a sink. */
  asVessel(tool: string): VesselView {
    const load = this.loads.get(tool);
    if (load?.portion) return load.portion;
    const { [WATER]: _, ...species } = load ? this.ofLoad(load) : {};
    return this.bridge.looseContents(load?.ml ?? 0, species, load?.item?.modelled === false ? [load.item.name] : []);
  }

  /** Is there enough in the bottle? */
  canTake(item: Item, ml: number): boolean {
    const s = this.supply(item.id);
    if (s.kind === "endless") return true;
    return this.taken(item) + ml <= s.ml + 1e-9;
  }
  /** How much of a reagent has been taken from its bottle: cm³ of a liquid, portions of a solid. */
  taken(item: Item): number {
    const gone = this.ledger.kept(`stock:${item.id}`);
    const each = contentsOf(item, item.dispense.volumeMl > 0 ? 1 : undefined);
    const id = Object.keys(each).sort((x, y) => each[y] - each[x])[0];
    return id === undefined ? 0 : Math.max(0, -(gone[id] ?? 0) / each[id]);
  }

  /** Fill an instrument from a bottle, or put a weighed solid in the boat (which can be added to). */
  fill(tool: string, item: Item, load: Omit<Load, "item" | "portion">) {
    const old = this.loads.get(tool);
    if (old && !(load.species && old.species === load.species && old.item?.id === item.id)) throw new Error(`The ${tool} is not empty.`);
    const m = new Moves();
    const now: Load = old ? { ...load, item, ml: old.ml + load.ml, g: (old.g ?? 0) + (load.g ?? 0), mol: (old.mol ?? 0) + (load.mol ?? 0) } : { ...load, item };
    m.add(this.ofLoad({ ...load, item }), `stock:${item.id}`, toolPlace(tool), "to");
    this.loads.set(tool, now);
    this.ledger.post({ cause: `${tool} filled with ${item.id}`, kind: "act", moves: m.list });
    this.noteBurette();
    this.write("fill", tool, item, load);
  }

  /** Draw a measured volume out of a vessel, into an empty pipette. */
  draw(tool: string, from: VesselId, ml: number, recorded: string): Outcome<Vessel> {
    if (this.loads.has(tool)) return { ok: false, code: "full", message: `The ${tool} is not empty.` };
    const r = this.bridge.drawOff(from, ml, toolPlace(tool));
    if (!r.ok) return r;
    this.loads.set(tool, { item: null, ml, recorded, portion: r.value });
    this.write("draw", tool, from, ml, recorded);
    return r;
  }

  /** Run a drawn portion into a vessel: what does not fit is spilt beside it. */
  runIn(tool: string, into: VesselId): Outcome<Poured> {
    const load = this.loads.get(tool);
    if (!load?.portion) return { ok: false, code: "empty", message: `The ${tool} has nothing in it.` };
    const place = toolPlace(tool);
    const had = inside(load.portion);
    const own = this.ledger.kept(place)[WATER] ?? 0;
    const before = structuredClone(this.registry.contents[into]) as VesselView;
    const r = this.bridge.runIn(load.portion, into, place);
    if (!r.ok) return r;
    const after = this.registry.contents[into];
    const m = new Moves();
    const flushed = this.rinseIn(m, into, before, after as VesselView);
    const landed = plus(plus(inside(after), inside(before), -1), flushed, -1);
    m.add(landed, place, `vessel:${into}`, "both");
    const f = r.value.landedMl / r.value.leftMl;
    m.add({ [WATER]: own * f }, place, `vessel:${into}`);
    if (r.value.leftMl - r.value.landedMl > 1e-9) {
      const spill = this.spillAt(into);
      m.add(plus(had, landed, -1), place, spill, "from");
      m.add({ [WATER]: own * (1 - f) }, place, spill);
    } else this.leftOver(m, plus(had, landed, -1), place, had);
    this.loads.delete(tool);
    this.ledger.post({ cause: `${tool} run in`, kind: "act", moves: m.list });
    this.write("runIn", tool, into);
    return r;
  }

  /** Let an instrument's contents go: they are on their way until they land. The name of the flight. */
  launch(tool: string): PlaceId {
    const load = this.loads.get(tool);
    if (!load?.item || load.species) throw new Error(`The ${tool} has nothing in it that runs out.`);
    const id = this.newFlight(load.item, load.ml, toolPlace(tool));
    this.loads.delete(tool);
    this.write("launch", tool);
    return id;
  }
  /** Straight from a bottle, by a piece that nobody has picked up. */
  send(item: Item, ml: number): PlaceId {
    const id = this.newFlight(item, ml, `stock:${item.id}`);
    this.write("send", item, ml);
    return id;
  }
  private newFlight(item: Item, ml: number, from: PlaceId, post = true): PlaceId {
    const id = `stream:${++this.counts.flight}`;
    this.flights.set(id, { item, ml, from });
    const m = new Moves();
    m.add(contentsOf(item, ml), from, id, from.startsWith("stock:") ? "to" : "both");
    if (post) this.ledger.post({ cause: "let go", kind: "act", moves: m.list });
    return id;
  }
  flight(id: PlaceId): Readonly<Flight> | null {
    return this.flights.get(id) ?? null;
  }

  /** What is still on its way comes down where there is nothing to catch it that wants it: it goes with the washings. */
  loseFlight(id: PlaceId) {
    if (!this.flights.has(id)) return; // it was undone while it fell
    this.empty(id, "drain:waste", "washed away");
    this.write("loseFlight", id);
  }

  /** It could not go in after all: it is still in the instrument it was let go from. */
  turnBack(id: PlaceId, tool: string) {
    const f = this.flights.get(id);
    if (!f || this.loads.has(tool)) return;
    const m = new Moves();
    m.add(contentsOf(f.item, f.ml), id, toolPlace(tool), "both");
    this.flights.delete(id);
    this.loads.set(tool, { item: f.item, ml: f.ml, recorded: f.ml.toFixed(1) });
    this.ledger.post({ cause: "still in the instrument", kind: "act", moves: m.list });
    this.write("turnBack", id, tool);
  }

  /** Some of a flight, or of a load, has gone into a vessel. */
  private takeFrom(place: PlaceId, ml: number) {
    const f = this.flights.get(place);
    if (f) {
      f.ml -= ml;
      if (f.ml < 1e-9) this.flights.delete(place);
      return;
    }
    const tool = split(place)[1];
    const load = this.loads.get(tool);
    if (!load) throw new Error(`There is nothing in ${place}.`);
    load.ml -= ml;
    if (load.species || load.ml < 1e-9) this.loads.delete(tool);
  }

  /** Empty an instrument, the boat, a paper or a flight into the sink or the waste container. */
  discard(place: PlaceId, to: Drain) {
    this.empty(place, `drain:${to}`, "thrown away");
    this.write("discard", place, to);
  }
  private empty(place: PlaceId, to: PlaceId, cause: string) {
    const m = new Moves();
    const own = { ...this.ledger.kept(place) };
    m.add(this.inTool(place), place, to, "from");
    m.add(own, place, to);
    this.flights.delete(place);
    if (split(place)[0] !== "paper") this.loads.delete(split(place)[1]);
    this.paperList = this.paperList.filter((p) => p.id !== place);
    this.spillList = this.spillList.filter((s) => s.id !== place);
    this.ledger.post({ cause, kind: "act", moves: m.list });
  }

  /* ---------- the burette ---------- */

  /** What the burette had, before it is filled, run or emptied. */
  buretteBefore(): { item: Item | null; ml: number } {
    return { item: this.buretteItem, ml: this.instruments.burette.remainingCm3 };
  }
  /** It has been filled. The same solution is topped up; of another, what was left has gone to waste. */
  buretteFilled(before: { item: Item | null; ml: number }, item: Item) {
    const m = new Moves();
    const b = "instrument:burette";
    const topped = before.item?.id === item.id;
    if (before.item && !topped) {
      m.add(contentsOf(before.item, before.ml), b, "drain:waste", "from");
      m.add(this.ledger.kept(`${b}-jet`), `${b}-jet`, "drain:waste");
    }
    this.buretteItem = item;
    m.add(contentsOf(item, this.instruments.burette.remainingCm3 - (topped ? before.ml : 0)), `stock:${item.id}`, b, "to");
    this.ledger.post({ cause: `burette filled with ${item.id}`, kind: "act", moves: m.list });
    this.noteBurette();
    this.write("buretteFilled", item, { had: before.item?.id ?? null, ml: before.ml });
  }
  /**
   * The level has fallen: `ml` has left the jet, and is on its way. `airMl` of the fall was an air bubble leaving
   * the jet, and solution has taken its place there.
   */
  buretteRan(ml: number, airMl: number): PlaceId | null {
    const item = this.buretteItem;
    if (!item) return null;
    const m = new Moves();
    if (airMl > 0) m.add(contentsOf(item, airMl), "instrument:burette", "instrument:burette-jet", "from");
    const id = ml > 0 ? this.newFlight(item, ml, "instrument:burette", false) : null;
    if (id) m.add(contentsOf(item, ml), "instrument:burette", id, "both");
    this.ledger.post({ cause: "burette run", kind: "act", moves: m.list });
    this.noteBurette();
    this.write("buretteRan", ml, airMl);
    return id;
  }
  /** A drop that was not wanted after all goes back up. The burette's own scale has been put back already. */
  buretteBack(id: PlaceId, airMl = 0) {
    const f = this.flights.get(id);
    if (!f) return;
    const m = new Moves();
    m.add(contentsOf(f.item, f.ml), id, "instrument:burette", "both");
    if (airMl > 0) m.add(contentsOf(f.item, airMl), "instrument:burette-jet", "instrument:burette", "to");
    this.flights.delete(id);
    this.ledger.post({ cause: "put back in the burette", kind: "act", moves: m.list });
    this.noteBurette();
    this.write("buretteBack", id, airMl);
  }
  buretteEmptied(before: { item: Item | null; ml: number }) {
    const m = new Moves();
    if (before.item) m.add(contentsOf(before.item, before.ml), "instrument:burette", "drain:waste", "from");
    m.add(this.ledger.kept("instrument:burette-jet"), "instrument:burette-jet", "drain:waste");
    this.buretteItem = null;
    this.ledger.post({ cause: "burette emptied", kind: "act", moves: m.list });
    this.noteBurette();
    this.write("buretteEmptied", { ml: before.ml });
  }

  /** The scale and the glassware's own chance, whenever they have moved, so that a replay has them too. */
  noteBurette() {
    const { itemId, scale } = this.instruments.burette;
    const now = { itemId, scale, draws: this.instruments.draws };
    const key = JSON.stringify(now);
    if (key === this.buretteSeen) return;
    this.buretteSeen = key;
    this.wrote("m.burette", [now]);
  }
  private setBurette(s: { itemId: string | null; scale: number; draws?: number }) {
    Object.assign(this.instruments.burette, { itemId: s.itemId, scale: s.scale });
    if (s.draws !== undefined) this.instruments.drawnTo(s.draws);
    this.buretteSeen = "";
  }

  /* ---------- filter papers ---------- */

  get papers(): readonly Paper[] {
    return this.paperList;
  }
  private newPaper(from: VesselId): PlaceId {
    for (const p of this.paperList) p.where = "aside"; // each filtration has a fresh paper
    const id = `paper:${++this.counts.paper}`;
    this.paperList.push({ id, from, tick: this.now(), where: "funnel" });
    return id;
  }

  /* ---------- spills ---------- */

  get spills(): readonly Spill[] {
    return this.spillList;
  }
  /** The spill beside something: the one that is there already, or a new one. */
  private spillAt(beside: string): PlaceId {
    const w = this.whereIs.get(beside);
    const spot = w && (w.at === "bench" || w.at === "floor") ? { on: w.at, ws: w.ws, x: w.x, z: w.z } : { on: "bench" as const };
    const there = this.spillList.find((s) => s.beside === beside && s.on === spot.on && s.ws === spot.ws && s.x === spot.x && s.z === spot.z);
    if (there) return there.id;
    const id = `spill:${++this.counts.spill}`;
    this.spillList.push({ id, tick: this.now(), beside, ...spot });
    return id;
  }
  /** Part of what was being poured missed, or ran over the brim: `ml` of a reagent, from its bottle or from `from`. */
  spill(item: Item, ml: number, beside: string, from?: PlaceId) {
    if (!(ml > 0)) return;
    const m = new Moves();
    m.add(contentsOf(item, ml), from ?? `stock:${item.id}`, this.spillAt(beside), from ? "from" : undefined);
    if (from) this.takeFrom(from, ml);
    this.ledger.post({ cause: `${item.id} spilt`, kind: "act", moves: m.list });
    this.write("spill", item, ml, beside, ...(from ? [from] : []));
  }
  /** Wipe a spill up. The cloth goes into the waste container. */
  wipe(id: PlaceId) {
    if (!this.spillList.some((s) => s.id === id)) return;
    this.empty(id, "drain:waste", "wiped up");
    this.write("wipe", id);
  }
  /** How much liquid is in a spill, cm³, and the substances in it. */
  volumeOf(place: PlaceId): number {
    const a = this.ledger.at(place);
    return Object.keys(a).reduce((ml, s) => ml + (s === WATER ? a[s] * WATER_G_PER_MOL : isOrganicLiquid(s) ? mlOfLiquid(s, a[s]) : 0), 0);
  }

  /* ---------- where equipment is, and whether it is whole ---------- */

  where(id: string): EquipmentWhere | null {
    return this.whereIs.get(id) ?? null;
  }
  /** Every piece of equipment whose place is known. */
  get placed(): readonly string[] {
    return [...this.whereIs.keys()];
  }
  /** Moving equipment moves nothing that is in it. */
  put(id: string, where: EquipmentWhere) {
    if (JSON.stringify(this.whereIs.get(id)) === JSON.stringify(where)) return;
    this.whereIs.set(id, where);
    this.write("put", id, where);
  }
  isBroken(id: string): boolean {
    return this.brokenGlass.has(id);
  }
  /**
   * For an impact model, once there is one that has been checked: the glass is broken, and what was in it is spilt where
   * it lies. Nothing in the lab calls this now, because nothing measured says when glass breaks.
   */
  breakGlass(id: VesselId): PlaceId {
    const spill = this.spillAt(id);
    this.brokenGlass.add(id);
    this.quietly(() => this.bridge.renew(id, spill), true);
    this.write("breakGlass", id);
    return spill;
  }
  /** The pieces are swept up, and a new one is taken from the store. */
  replaceBroken(id: string) {
    if (this.brokenGlass.delete(id)) this.write("replaceBroken", id);
  }

  /* ---------- going back, saving, playing back ---------- */

  state(): MaterialsState {
    const { itemId, scale } = this.instruments.burette;
    return structuredClone({
      ledger: this.ledger.state(),
      loads: Object.fromEntries(this.loads),
      flights: Object.fromEntries(this.flights),
      papers: this.paperList,
      spills: this.spillList,
      where: Object.fromEntries(this.whereIs),
      broken: [...this.brokenGlass],
      burette: { itemId, scale, draws: this.instruments.draws, ...(this.buretteItem ? { item: this.buretteItem } : {}) },
      counts: this.counts,
    });
  }
  /** Everything here as it was saved. The vessels are the session's to load, before this. */
  loadState(s: MaterialsState) {
    this.ledger.load(s.ledger);
    this.loadEquipment(s);
    this.whereIs = new Map(Object.entries(structuredClone(s.where)));
    this.brokenGlass = new Set(s.broken);
    this.counts = { ...s.counts };
    this.instruments.drawnTo(s.burette.draws);
  }
  private loadEquipment(from: Equipment) {
    const s = structuredClone(from);
    this.loads = new Map(Object.entries(s.loads));
    this.flights = new Map(Object.entries(s.flights));
    this.paperList = s.papers;
    this.spillList = s.spills;
    this.buretteItem = (s.burette as { item?: Item }).item ?? null;
    this.setBurette({ itemId: s.burette.itemId, scale: s.burette.scale });
  }

  /** What undo puts back, besides the vessels. */
  checkpoint(): MaterialsPoint {
    const { itemId, scale } = this.instruments.burette;
    const { loads, flights, papers, spills, burette } = {
      loads: Object.fromEntries(this.loads), flights: Object.fromEntries(this.flights), papers: this.paperList, spills: this.spillList,
      burette: { itemId, scale, ...(this.buretteItem ? { item: this.buretteItem } : {}) },
    };
    return structuredClone({ mark: this.ledger.mark(), loads, flights, papers, spills, burette, where: Object.fromEntries(this.whereIs), broken: [...this.brokenGlass] });
  }
  /**
   * Which vessels must be put back so that nothing is left half undone: those asked for, and any that something has
   * been moved into or out of together with them since.
   */
  mustGoBack(point: MaterialsPoint, ids: readonly VesselId[]): VesselId[] {
    const back = new Set<string>(ids);
    for (let more = true; more; ) {
      more = false;
      for (const e of this.ledger.entries) {
        if (e.n < point.mark || !this.undone(e, back)) continue;
        for (const id of vesselsIn(e)) if (!back.has(id) && this.registry.has(id)) more = !!back.add(id);
      }
    }
    return [...back];
  }
  /** An entry goes back with the vessels it touched. What went on by itself in another vessel, or was done to it alone, stands. */
  private undone(e: Entry, back: ReadonlySet<string>): boolean {
    const vessels = vesselsIn(e);
    if (vessels.some((id) => back.has(id))) return true;
    return !vessels.length || [...placesOf(e)].some((p) => /^(instrument|boat|stream|paper):/.test(p));
  }
  rollback(point: MaterialsPoint, back: readonly VesselId[]) {
    const set = new Set<string>(back);
    this.ledger.takeBack(point.mark, (e) => !this.undone(e, set));
    this.loadEquipment(point);
    this.whereIs = new Map(Object.entries(structuredClone(point.where)));
    this.brokenGlass = new Set(point.broken);
    // A spill that something else has added to since still lies there.
    for (const p of this.ledger.places("spill")) if (!this.spillList.some((s) => s.id === p)) this.spillList.push({ id: p, tick: this.now(), on: "bench", beside: "" });
  }

  /** Do something to the vessels that is not a transfer. */
  quietly<T>(work: () => T, watching = false): T {
    const wrote = this.bridge.wrote;
    this.bridge.wrote = () => {};
    this.notLooking = !watching;
    try {
      return work();
    } finally {
      this.bridge.wrote = wrote;
      this.notLooking = false;
    }
  }

  private write(op: string, ...args: unknown[]) {
    this.wrote(`m.${op}`, args);
  }
  /** Do an operation of a journal again. */
  again(op: string, args: never[]): boolean {
    const a = args as unknown[];
    switch (op) {
      case "m.burette":
        this.setBurette(a[0] as MaterialsState["burette"]);
        this.noteBurette();
        return true;
      case "m.buretteFilled": {
        const b = a[1] as { had: string | null; ml: number };
        this.buretteFilled({ item: b.had ? this.buretteItem : null, ml: b.ml }, a[0] as Item);
        return true;
      }
      case "m.buretteEmptied":
        this.buretteEmptied({ item: this.buretteItem, ml: (a[0] as { ml: number }).ml });
        return true;
      default: {
        const name = op.slice(2);
        if (!op.startsWith("m.") || !AGAIN.has(name)) return false;
        const r = (this as unknown as Record<string, (...x: never[]) => unknown>)[name](...args) as Outcome<unknown> | unknown;
        return !(r && typeof r === "object" && "ok" in r && !r.ok);
      }
    }
  }
}

type Equipment = Pick<MaterialsState, "loads" | "flights" | "papers" | "spills"> & { burette: { itemId: string | null; scale: number } };
export type MaterialsPoint = Equipment & Pick<MaterialsState, "where" | "broken"> & { mark: number };
const AGAIN = new Set(["fill", "draw", "runIn", "launch", "send", "turnBack", "read", "loseFlight", "discard", "buretteRan", "buretteBack", "spill", "wipe", "put", "breakGlass", "replaceBroken"]);

const split = (p: PlaceId): [string, string] => [p.slice(0, p.indexOf(":")), p.slice(p.indexOf(":") + 1)];
/** Where a tool's load is, in the ledger. */
export const toolPlace = (tool: string): PlaceId => (tool === "boat" ? "boat:boat" : `instrument:${tool}`);
const vesselsIn = (e: Entry): string[] => [...placesOf(e)].filter((p) => /^(vessel|film|headspace):/.test(p)).map((p) => split(p)[1]);
