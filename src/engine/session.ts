// Stage B5: one lab session. It has the only simulation clock, the vessels, the one way into the engine, and
// a journal of everything that changed a vessel, each entry with the tick it came after. Playing the journal
// back on a new session gives the same lab again.
//
// What is in the journal: every operation of the bridge that was carried out, the room, every setting (clothing, heaters)
// and place that was changed, and each draw of chance. What is not: notes
// (commentary, which nothing is worked out from), and operations that were refused (they changed nothing).

import { ChemistryBridge } from "./bridge";
import { Controls, type Setting } from "./controls";
import { getRoom, setRoom, type RoomConditions } from "./room";
import type { Item, ReactionData } from "./types";
import { BenchMaterials, type MaterialsPoint, type MaterialsState, type StockSupply } from "../materials/bench";
import { InstrumentSet } from "./instruments";
import { VesselRegistry, type NewVessel, type VesselId, type VesselType, type VesselView } from "./vessels";

/**
 * Changes whenever the same actions could give another result: a law, a constant, a rate or a reaction. The
 * golden run in tests/session.test.ts fails if results move and this does not.
 */
export const MODEL_VERSION = "2026.12-s3"; // s1: no reaction without the water it happens in (water.ts). s2: the film on emptied glass is taken out of what was poured, not added to it. s3: an indicator colours a liquid by how much of it there is

/** One tick of the simulation, seconds. */
export const TICK_S = 0.05;
/** Dissolved air is brought up to date this often: every 0.1 s. */
const AIR_TICKS = 2;
/** The room's air drifts towards where it is heading with this time constant, much quicker than a real room's, so that a lesson can see it. */
const ROOM_TAU_S = 40;

/** [the tick it came after, what was done, with what]. Items are named by their place in `items`. */
export type JournalEntry = [tick: number, op: string, ...args: unknown[]];

/** Everything needed to go on from a moment as if nothing had happened. Plain data: it can be saved as JSON. */
export interface SessionSnapshot {
  format: 1;
  model: string;
  seed: number;
  tick: number;
  random: number;
  room: RoomConditions & { goalC: number };
  types: VesselType[];
  vessels: NewVessel[];
  contents: Record<string, VesselView>;
  /** What each vessel's dissolved air was last worked out from. */
  air: Record<string, { ml: number; tempC: number }>;
  /** Stage 2: everything outside the vessels, and the ledger. Not in a record made before it. */
  materials?: MaterialsState;
  /** Clothing, heaters, and what stands on them (controls.ts). */
  controls?: Record<string, Setting>;
}

/** A moment that undo can go back to: what every vessel held, all the material outside them, where things stood and how they were set. */
export interface Checkpoint {
  readonly no: number;
  readonly vessels: Readonly<Record<string, VesselView>>;
  readonly materials: MaterialsPoint;
  readonly controls: Readonly<Record<string, Setting>>;
}

/** A session from its start, to be played back. */
export interface SessionRecord {
  format: 1;
  start: SessionSnapshot;
  items: Item[];
  journal: JournalEntry[];
  /** How it ended, to check a replay against. */
  end: SessionSnapshot;
}

/** Counts whole ticks; the time follows from them, so it carries no rounding from one tick to the next. */
export class SimClock {
  private jobs = new Set<{ every: number; since: number; run: (seconds: number) => void }>();
  constructor(public tick = 0) {}
  /** Seconds since the session began. */
  get t(): number {
    return this.tick * TICK_S;
  }
  /**
   * While something is held open (a tap, a wash bottle), do it every so many ticks. `run` gets the seconds since
   * the hold began. Returns what stops it. Skipping time (`waited` below) does not run these: nobody's hand is there.
   */
  every(ticks: number, run: (seconds: number) => void): () => void {
    const job = { every: ticks, since: this.tick, run };
    this.jobs.add(job);
    return () => void this.jobs.delete(job);
  }
  /** Called once after each tick that is lived through rather than skipped. */
  runJobs() {
    for (const j of [...this.jobs]) if (this.jobs.has(j) && (this.tick - j.since) % j.every === 0) j.run((this.tick - j.since) * TICK_S);
  }
}

/** The lab's chance: how much one spatula lifts, and the like. The glassware has its own, from the same seed (instruments.ts). */
export class SeededChance {
  /** Told of each draw (the journal keeps count of them). */
  drawn: () => void = () => {};
  constructor(public state: number) {}
  /** 0 to 1 (mulberry32, as instruments.ts). */
  next = (): number => {
    this.drawn();
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let x = this.state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export class LabSession {
  readonly clock: SimClock;
  readonly chance: SeededChance;
  readonly registry: VesselRegistry;
  readonly bridge: ChemistryBridge;
  /** The measuring glassware, with this session's own errors. */
  readonly instruments: InstrumentSet;
  /** Where all the material is, and where it went (materials/bench.ts). */
  readonly materials: BenchMaterials;
  /** How things are set: clothing, heaters, and what stands on them. */
  readonly controls: Controls;
  private checkpoints = 0;
  private roomGoalC: number;
  private readonly items: Item[] = [];
  private readonly itemKeys = new Map<string, number>();
  private readonly journal: JournalEntry[] = [];
  private readonly start: SessionSnapshot;

  constructor(
    private readonly data: ReactionData,
    readonly seed: number,
    from?: SessionSnapshot,
    supply?: (itemId: string) => StockSupply,
  ) {
    this.clock = new SimClock(from?.tick);
    this.chance = new SeededChance(from?.random ?? (seed ^ 0x5bd1e995) >>> 0);
    if (from) setRoom(from.room);
    this.roomGoalC = from?.room.goalC ?? getRoom().tempC;
    this.registry = from ? new VesselRegistry(from.types, from.vessels) : new VesselRegistry();
    this.bridge = new ChemistryBridge(this.registry, data, () => this.clock.t);
    if (from) for (const [id, v] of Object.entries(from.contents)) this.bridge.load(id, v, from.air[id]);
    this.instruments = new InstrumentSet(seed);
    this.materials = new BenchMaterials(this.registry, this.bridge, data, this.instruments, () => this.clock.tick, supply);
    if (from?.materials) this.materials.loadState(from.materials);
    this.materials.wrote = (op, args) => this.write(op, args);
    this.controls = new Controls(from?.controls);
    this.controls.wrote = (name, value) => this.write("control", [name, value]);
    this.start = this.snapshot();
    this.bridge.wrote = (op, args) => this.write(op, args);
    this.chance.drawn = () => this.write("chance", []);
    this.registry.added = (type, vessel) => this.write("vessel", [type, vessel]);
  }

  private write(op: string, args: unknown[]) {
    this.journal.push([this.clock.tick, op, ...args.map((a) => (isItem(a) ? { item: this.itemNo(a) } : a))]);
  }
  private itemNo(item: Item): number {
    const key = JSON.stringify(item);
    let n = this.itemKeys.get(key);
    if (n === undefined) {
      this.itemKeys.set(key, (n = this.items.length));
      this.items.push(JSON.parse(key) as Item);
    }
    return n;
  }

  /** Where the room's air is heading, °C; or, with `now`, what it is at once. */
  setRoom(goalC: number, now: Partial<RoomConditions> = {}) {
    if (goalC === this.roomGoalC && now.tempC === undefined && now.kPa === undefined) return;
    this.roomGoalC = goalC;
    setRoom(now);
    this.write("room", [goalC, now]);
  }

  /** Let one tick pass: the room, every vessel, and the dissolved air. */
  tick() {
    this.clock.tick++;
    const now = getRoom().tempC;
    const goal = this.roomGoalC;
    if (now !== goal) setRoom({ tempC: Math.abs(goal - now) < 0.02 ? goal : now + (goal - now) * (1 - Math.exp(-TICK_S / ROOM_TAU_S)) });
    for (const id of this.registry.ids("all")) this.bridge.step(id, TICK_S);
    if (this.clock.tick % AIR_TICKS === 0) this.bridge.airTick();
  }

  /** Remember this moment, for undo. */
  checkpoint(): Checkpoint {
    const no = ++this.checkpoints;
    const vessels = this.materials.quietly(() => Object.fromEntries(this.registry.ids("all").map((id) => [id, this.bridge.copy(id)])));
    const point = { no, vessels, materials: this.materials.checkpoint(), controls: this.controls.state() };
    this.write("checkpoint", [no]);
    return point;
  }
  /**
   * Go back to it: these vessels, whatever was moved into or out of them since, and everything outside the vessels.
   * Where things stood and how they were set go back too. What went on by itself in the other vessels stays: a beaker
   * that a hot plate has warmed is still warm when the hot plate is set back to off. The ids that were put back are returned.
   */
  rollback(point: Checkpoint, ids: readonly VesselId[]): VesselId[] {
    const back = this.materials.mustGoBack(point.materials, ids).filter((id) => point.vessels[id]);
    this.materials.quietly(() => {
      for (const id of back) {
        const r = this.bridge.restore(id, point.vessels[id]);
        if (!r.ok) throw new Error(r.message);
      }
    });
    this.materials.rollback(point.materials, back);
    this.controls.load(point.controls);
    this.write("rollback", [point.no, ids]);
    return back;
  }

  snapshot(): SessionSnapshot {
    const ids = this.registry.ids("all");
    const entries = ids.map((id) => this.registry.entry(id));
    const air = ids.map((id) => [id, this.bridge.airOf(id)] as const).filter(([, a]) => a);
    return structuredClone({
      format: 1 as const,
      model: MODEL_VERSION,
      seed: this.seed,
      tick: this.clock.tick,
      random: this.chance.state,
      room: { ...getRoom(), goalC: this.roomGoalC },
      types: [...new Set(entries.map((e) => e.type))].map((d) => ({ ...d, heat: [...d.heat] })),
      vessels: entries.map((e) => ({ id: e.id, type: e.type.id, name: e.name, use: e.use })),
      contents: Object.fromEntries(ids.map((id) => [id, this.registry.contents[id]])),
      air: Object.fromEntries(air) as SessionSnapshot["air"],
      materials: this.materials.state(),
      controls: this.controls.state(),
    });
  }

  record(): SessionRecord {
    return structuredClone({ format: 1 as const, start: this.start, items: this.items, journal: this.journal, end: this.snapshot() });
  }
}

const isItem = (a: unknown): a is Item => !!a && typeof a === "object" && "dispense" in a;

export class ReplayError extends Error {}

/**
 * Play a recorded session back, and return it as it ends. Nothing in the running lab is touched: the room, which
 * the engine shares, is put back afterwards.
 */
export function replay(record: SessionRecord, data: ReactionData): LabSession {
  if (record?.format !== 1 || !Array.isArray(record.journal)) throw new ReplayError("That is not a recorded session.");
  if (record.start.model !== MODEL_VERSION) throw new ReplayError(`This session was recorded with model ${record.start.model}, and this lab has ${MODEL_VERSION}: it could end differently.`);
  const room = getRoom();
  try {
    const s = new LabSession(data, record.start.seed, record.start);
    const copies = new Map<unknown, VesselView>();
    const points = new Map<unknown, Checkpoint>();
    const upTo = (tick: number) => {
      while (s.clock.tick < tick) s.tick();
    };
    for (const [i, [tick, op, ...raw]] of record.journal.entries()) {
      upTo(tick);
      const args = raw.map((a) => (a && typeof a === "object" && "item" in a ? record.items[(a as { item: number }).item] : a)) as never[];
      const fail = (why: string) => new ReplayError(`Entry ${i + 1} of the session, "${op}" at ${s.clock.t.toFixed(2)} s, ${why}.`);
      if (op === "room") s.setRoom(args[0], args[1]);
      else if (op === "chance") s.chance.next();
      else if (op === "control") s.controls.set(args[0], args[1]);
      else if (op === "vessel") {
        const [type, vessel] = args as unknown as [VesselType, NewVessel];
        if (!s.registry.hasType(type.id)) s.registry.defineType(type);
        s.registry.add(vessel);
      } else if (op === "copy") copies.set(args[1], s.bridge.copy(args[0]));
      else if (op === "restore") {
        const copy = copies.get(args[1]);
        if (!copy || !s.bridge.restore(args[0], copy).ok) throw fail("has nothing to go back to");
      } else if (op === "checkpoint") points.set(args[0], s.checkpoint());
      else if (op === "rollback") {
        const point = points.get(args[0]);
        if (!point) throw fail("has nothing to go back to");
        s.rollback(point, args[1]);
      } else if (op.startsWith("m.")) {
        if (!s.materials.again(op, args)) throw fail("was refused this time");
      } else {
        const act = (s.bridge as unknown as Record<string, ((...a: never[]) => { ok: boolean } | void) | undefined>)[op];
        if (!REPLAYED.has(op) || !act) throw fail("is not something this lab can do");
        const r = act.apply(s.bridge, args);
        if (r && !r.ok) throw fail("was refused this time");
      }
    }
    upTo(record.end.tick);
    return s;
  } finally {
    setRoom(room);
  }
}

/** The bridge's operations that a journal may name. */
const REPLAYED = new Set(["add", "addMeasured", "pour", "pourAway", "tipOutSolids", "filter", "centrifuge", "decant", "drainLower", "distil", "seal", "unseal", "setHeat", "splint", "renew", "forgetFilm"]);

/**
 * What differs between two moments, in words; empty if nothing does. Numbers may differ by one part in 10⁹:
 * browsers round the last digit of an exponential in their own ways.
 */
export function differences(a: SessionSnapshot, b: SessionSnapshot, tolerance = 1e-9): string[] {
  const out: string[] = [];
  const near = (x: number, y: number) => x === y || Math.abs(x - y) <= tolerance * Math.max(1, Math.abs(x), Math.abs(y));
  const walk = (x: unknown, y: unknown, at: string) => {
    if (typeof x === "number" && typeof y === "number") {
      if (!near(x, y)) out.push(`${at}: ${x} and ${y}`);
    } else if (x && y && typeof x === "object" && typeof y === "object") {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (k !== "observations") walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], at ? `${at}.${k}` : k);
    } else if ((x ?? null) !== (y ?? null)) out.push(`${at}: ${String(x)} and ${String(y)}`);
  };
  walk(a, b, "");
  return out;
}
