/**
 * Stage 4A: workstations. Every physical bench surface a learner can work at is a workstation:
 * the wall bench, and each side of each island (the islands are worked from both sides). The
 * bench scene keeps one canonical frame (its root, bench units, origin at BENCH_ORIGIN, no
 * rotation); each workstation is a region of that frame with its own local frame, so apparatus
 * stays where it is put and is never copied or reparented when the learner changes bench.
 *
 * Frames:
 *   world   metres, y up.
 *   root    bench units (1 unit = BENCH_SCALE m), origin at BENCH_ORIGIN, axes as world.
 *   local   bench units, origin on the workstation's surface, x to the learner's right as they
 *           face the bench, z towards the learner. yaw is the rotation (about y) from local to
 *           root: 0 for a learner standing on the +z side looking towards -z, PI for the far side.
 *
 * This module is plain data and maths (no Three.js scene), so it can be tested on its own and
 * reused by the Stage 4B placement engine.
 */
import { BENCH_ORIGIN, BENCH_SCALE, BENCH_TOP, ISLANDS, MY_BENCH, SPOTS } from "./layout";

export interface P2 {
  x: number;
  z: number;
}
export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Kinds of equipment with a home spot on every workstation (the hand kit's tool tile included,
 * as that is where the kit is laid out). Shared resources have no spot on the islands.
 */
export type SpotKind = "beaker" | "rig" | "hotplate" | "burner" | "bath" | "rack" | "toolTile";

export interface WorkstationLayout {
  /** Home spot (local units) for each kind of equipment when it is first set out here. */
  spots: Record<SpotKind, P2>;
  /** Six spots for reagent bottles brought from the stockroom. */
  tray: P2[];
  /** Rests for pipettes and measuring cylinders (local units). */
  toolRest: Record<string, P2>;
  /** Centre of the sink this workstation drains into (local units). */
  sink: P2;
}

export interface WorkstationDef {
  /** Stable identifier, e.g. "bench-island-2b". */
  id: string;
  /** Display name, e.g. "Bench 2B". */
  name: string;
  /** What the learner sees about where it is, e.g. "Island 2, window side". */
  detail: string;
  kind: "wall" | "island";
  /** Island number (1-based) and side, for island workstations. */
  island?: number;
  side?: "A" | "B";
  /** Origin of the local frame, in root units. */
  origin: P2;
  /** Local-to-root rotation about y (radians). */
  yaw: number;
  /** The same frame in world metres (y is the worktop height). */
  world: { x: number; y: number; z: number; yaw: number };
  /** Usable worktop size in metres (length along local x, depth along local z). */
  size: { w: number; d: number };
  /** Usable surface, local units. */
  surface: Rect;
  /** Local z of the worktop's front edge (where the learner stands), local units. */
  front: number;
  /** Parts of the surface where nothing may stand (a sink, a tap), local units. */
  exclusions: Rect[];
  /** Where the learner stands to use it (local units, in front of the surface). */
  interaction: Rect;
  /** Standing spot in the world (metres) and the walker yaw facing the bench. */
  stand: { x: number; z: number; yaw: number };
  layout: WorkstationLayout;
}

/* ------------------------------------------------------------------ frame maths */

/** Rotate a local vector into root axes (rotation about +y by yaw, as Three.js does). */
export function rotate(p: P2, yaw: number): P2 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: p.x * c + p.z * s, z: -p.x * s + p.z * c };
}

export function localToRoot(ws: Pick<WorkstationDef, "origin" | "yaw">, p: P2): P2 {
  const r = rotate(p, ws.yaw);
  return { x: ws.origin.x + r.x, z: ws.origin.z + r.z };
}

export function rootToLocal(ws: Pick<WorkstationDef, "origin" | "yaw">, p: P2): P2 {
  return rotate({ x: p.x - ws.origin.x, z: p.z - ws.origin.z }, -ws.yaw);
}

export const rootToWorld = (p: P2): P2 => ({ x: BENCH_ORIGIN.x + p.x * BENCH_SCALE, z: BENCH_ORIGIN.z + p.z * BENCH_SCALE });
export const worldToRoot = (p: P2): P2 => ({ x: (p.x - BENCH_ORIGIN.x) / BENCH_SCALE, z: (p.z - BENCH_ORIGIN.z) / BENCH_SCALE });

export function localToWorld(ws: WorkstationDef, p: P2): P2 {
  return rootToWorld(localToRoot(ws, p));
}
export function worldToLocal(ws: WorkstationDef, p: P2): P2 {
  return rootToLocal(ws, worldToRoot(p));
}

const inRect = (r: Rect, p: P2, margin = 0) => p.x - margin >= r.minX && p.x + margin <= r.maxX && p.z - margin >= r.minZ && p.z + margin <= r.maxZ;
/** Does a circle (centre p, radius r) touch a rectangle? */
export function circleHitsRect(p: P2, r: number, b: Rect): boolean {
  const cx = Math.max(b.minX, Math.min(p.x, b.maxX));
  const cz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
  return Math.hypot(p.x - cx, p.z - cz) < r;
}

/* ------------------------------------------------------------------ the benches in this lab */

const S = BENCH_SCALE;

/** The wall bench keeps the bench scene's original layout exactly (its frame is the root frame). */
const WALL_LAYOUT: WorkstationLayout = {
  spots: {
    beaker: { x: 0, z: 0.55 },
    rig: { x: -2.75, z: 0.45 },
    hotplate: { x: -1.75, z: 1.0 },
    burner: { x: 1.2, z: 0.55 },
    bath: { x: 2.6, z: 1.0 },
    rack: { x: -0.85, z: 1.3 },
    toolTile: { x: 0.78, z: 1.45 },
  },
  tray: [
    { x: 2.3, z: -0.5 },
    { x: 2.85, z: -0.5 },
    { x: 3.35, z: -0.5 },
    { x: 2.3, z: 0.15 },
    { x: 2.85, z: 0.15 },
    { x: 3.35, z: 0.15 },
  ],
  toolRest: {
    pipette25: { x: -1.29, z: -0.02 },
    pipette20: { x: -1.345, z: 0.25 },
    cyl10: { x: -3.42, z: -0.32 },
    cyl25: { x: -3.42, z: -0.64 },
    cyl50: { x: -3.42, z: -1.0 },
    cyl100: { x: -3.38, z: -1.42 },
  },
  sink: { x: -3.33, z: 1.08 }, // seen well apart from the flask, or a pour meant for one could go to the other
};

/**
 * One side of an island, laid out with the sink to the right (+x); `mirror` flips it for a side
 * whose sink is on the learner's left. The surface is 11.8 x 2.4 units: longer and shallower
 * than the wall bench, so the kit is spread along it.
 */
function islandLayout(mirror: number, sinkX: number, sinkZ: number): WorkstationLayout {
  // Stage 4B zones, with the sink to the right (+x), mirrored for a side whose sink is on the left:
  //   equipment bay (inner end, -x): titration stand, hot plate, burner; pipettes behind them
  //   back strip (against the spine): test-tube rack, measuring cylinders, glassware tray, reagent tray
  //   experiment zone (front centre): kept clear for apparatus in use; the hand tray at its front left
  //   wash zone (sink end): kept clear for draining
  // Reagent bottles live on the spine's two-tier shelf above the back strip (storage.ts).
  const m = (x: number, z: number): P2 => ({ x: x * mirror, z });
  // Pipettes lie along +x from their rest; keep the whole length on the inner-end bay.
  const pipetteX = mirror > 0 ? -5.15 : 3.83;
  return {
    spots: {
      rig: m(-4.85, 0.3),
      hotplate: m(-3.15, 0.55),
      burner: m(-1.95, 0.55),
      rack: m(-2.2, -0.85),
      toolTile: m(-0.55, 0.8),
      beaker: m(0.5, -0.74),
      bath: m(2.45, 0.35),
    },
    // A small worktop reagent tray at the back by the sink: for bottles too tall for the shelf, or
    // when the shelf is full.
    tray: [1.95, 2.4, 2.85].map((x) => m(x, -1.0)),
    toolRest: {
      pipette25: { x: pipetteX, z: -1.04 },
      pipette20: { x: pipetteX, z: -0.8 },
      cyl10: m(-1.15, -1.0),
      cyl25: m(-0.65, -1.0),
      cyl50: m(-1.15, -0.5),
      cyl100: m(-0.65, -0.5),
    },
    sink: { x: sinkX, z: sinkZ },
  };
}

/** Island geometry as built by furniture.ts (metres). */
const SPINE_HALF = 0.066; // the spine's capping rail, either side of the island's centre line
const ISLAND_SINK_FROM_CENTRE = 1.1; // along the island, towards its outer end
const SINK_HALF = { x: 0.25, z: 0.21 };

export function buildWorkstations(): WorkstationDef[] {
  const out: WorkstationDef[] = [];
  // The wall bench: the bench scene's own frame.
  const wallStand = SPOTS.find((s) => s.id === "bench")!;
  out.push({
    id: "bench-wall-01",
    name: "Wall bench",
    detail: "Along the back wall, by the reagent shelf",
    kind: "wall",
    origin: { x: 0, z: 0 },
    yaw: 0,
    world: { x: BENCH_ORIGIN.x, y: BENCH_TOP, z: BENCH_ORIGIN.z, yaw: 0 },
    size: { w: MY_BENCH.w, d: MY_BENCH.d },
    surface: { minX: -3.6, maxX: 3.6, minZ: -1.8, maxZ: 1.62 },
    front: (MY_BENCH.cz + MY_BENCH.d / 2 - BENCH_ORIGIN.z) / S,
    exclusions: [],
    interaction: { minX: -4.2, maxX: 4.2, minZ: 1.6, maxZ: 7.6 },
    stand: { x: wallStand.x, z: wallStand.z, yaw: 0 },
    layout: WALL_LAYOUT,
  });

  ISLANDS.forEach((isl, i) => {
    const n = i + 1;
    const outer = isl.cx >= 0 ? 1 : -1; // the sink is at the island's outer end
    for (const side of ["A", "B"] as const) {
      const toward = side === "A" ? 1 : -1; // +z side (A) or -z side (B)
      const yaw = side === "A" ? 0 : Math.PI;
      // Local origin: middle of this side's working strip, between the spine and the front edge.
      const band0 = SPINE_HALF;
      const band1 = isl.d / 2;
      const mid = (band0 + band1) / 2;
      const originWorld = { x: isl.cx, z: isl.cz + toward * mid };
      const origin = worldToRoot(originWorld);
      // Local x of the sink: +outer in world x, flipped on the far side.
      const sinkLocalX = (outer * ISLAND_SINK_FROM_CENTRE * (side === "A" ? 1 : -1)) / S;
      const mirror = Math.sign(sinkLocalX);
      const halfLen = (isl.w / 2 - 0.03) / S;
      const front = (band1 - mid - 0.03) / S; // 3 cm back from the front edge
      const back = -(mid - band0 - 0.01) / S; // 1 cm clear of the spine
      // The sink cut-out reaches into this side's strip near the outer end.
      const sinkZ0 = -(mid / S) - (SINK_HALF.z + 0.03) / S;
      const sinkZ1 = -(mid / S) + (SINK_HALF.z + 0.03) / S;
      const sinkX0 = sinkLocalX - (SINK_HALF.x + 0.03) / S;
      const sinkX1 = sinkLocalX + (SINK_HALF.x + 0.03) / S;
      const frontEdge = (band1 - mid) / S;
      const standLocal = { x: 0, z: frontEdge + 0.9 / S };
      const standWorld = rootToWorld(localToRoot({ origin, yaw }, standLocal));
      out.push({
        id: `bench-island-${n}${side.toLowerCase()}`,
        name: `Bench ${n}${side}`,
        detail: `Island ${n}, ${side === "A" ? "side A (facing the write-up desks)" : "side B (facing the fume cupboards)"}`,
        kind: "island",
        island: n,
        side,
        origin,
        yaw,
        world: { x: originWorld.x, y: BENCH_TOP, z: originWorld.z, yaw },
        size: { w: isl.w - 0.06, d: band1 - band0 - 0.04 },
        surface: { minX: -halfLen, maxX: halfLen, minZ: back, maxZ: front },
        front: frontEdge,
        exclusions: [{ minX: sinkX0, maxX: sinkX1, minZ: sinkZ0, maxZ: sinkZ1 }],
        interaction: { minX: -halfLen - 0.6, maxX: halfLen + 0.6, minZ: frontEdge, maxZ: frontEdge + 1.5 / S },
        stand: { x: standWorld.x, z: standWorld.z, yaw },
        layout: islandLayout(mirror, sinkLocalX, -mid / S),
      });
    }
  });
  return out;
}

/**
 * Which way equipment set out on a workstation should face: its front (local +z, where a bottle's
 * label or a meter's display is) turned towards where the learner works. Worked out from the
 * workstation's world frame (its origin and the front of its worktop), not from a per-bench table.
 * Returns a rotation about y in the Three.js sense (local +z ends up pointing at the learner).
 */
export function facingYaw(ws: WorkstationDef): number {
  const o = localToWorld(ws, { x: 0, z: 0 });
  const f = localToWorld(ws, { x: 0, z: ws.front });
  return Math.atan2(f.x - o.x, f.z - o.z);
}

/* ------------------------------------------------------------------ equipment ownership */

/**
 * Three kinds of equipment, owned differently:
 *   shared       laboratory resources that stay on the wall bench (bench-shelf reagents, the
 *                chemical-waste container, the shared balance, the volumetric-flask set-up);
 *   learner      the learner's hand kit, carried by the learner and laid out wherever they work
 *                (tool tile, spatula, forceps, marker, splints, pipettes, measuring cylinders);
 *   workstation  equipment set out or assembled at a bench, which stays there until the learner
 *                carries it elsewhere (beaker, titration stand, heaters, rack, stockroom bottles).
 */
export type EquipmentCategory = "shared" | "learner" | "workstation";

export const SHARED_EQUIPMENT = ["shelf-reagents", "waste", "balance", "volflask"] as const;
export const HAND_KIT = ["tool-tile", "spatula", "forceps", "marker", "splints", "pipette25", "pipette20", "cyl10", "cyl25", "cyl50", "cyl100"] as const;
export const WORKSTATION_EQUIPMENT = ["beaker", "rig", "hotplate", "burner", "bath", "rack"] as const;

export function categoryOf(id: string): EquipmentCategory | null {
  if ((SHARED_EQUIPMENT as readonly string[]).includes(id)) return "shared";
  if ((HAND_KIT as readonly string[]).includes(id)) return "learner";
  if ((WORKSTATION_EQUIPMENT as readonly string[]).includes(id) || id.startsWith("stock:")) return "workstation";
  return null;
}

/* ------------------------------------------------------------------ the manager */

/** Where an object is: on a workstation, in the learner's hands, or put away (not on any bench). */
export type ObjectState = "workstation" | "held" | "away";

/**
 * An object's footprint on the worktop, in bench units: a radius (round things: vessels, bottles,
 * heaters, as in Stage 4A), or a rectangle in the workstation's local frame (Stage 4B: long, thin
 * things such as the test-tube rack). Rectangles are axis-aligned in the local frame because
 * equipment is always turned to face the learner (facingYaw).
 */
export type Footprint = number | { hw: number; hd: number };
const halfX = (f: Footprint) => (typeof f === "number" ? f : f.hw);
const halfZ = (f: Footprint) => (typeof f === "number" ? f : f.hd);

/** Do two footprints at local points a and b overlap? (Circle–circle, box–box or circle–box.) */
export function footprintsOverlap(a: P2, fa: Footprint, b: P2, fb: Footprint): boolean {
  if (typeof fa === "number" && typeof fb === "number") return Math.hypot(a.x - b.x, a.z - b.z) < fa + fb;
  if (typeof fa !== "number" && typeof fb !== "number") return Math.abs(a.x - b.x) < fa.hw + fb.hw && Math.abs(a.z - b.z) < fa.hd + fb.hd;
  const [c, r, q, box] = typeof fa === "number" ? [a, fa, b, fb as { hw: number; hd: number }] : [b, fb as number, a, fa];
  return circleHitsRect(c, r, { minX: q.x - box.hw, maxX: q.x + box.hw, minZ: q.z - box.hd, maxZ: q.z + box.hd });
}

const footprintHitsRect = (p: P2, f: Footprint, x: Rect) =>
  typeof f === "number" ? circleHitsRect(p, f, x) : p.x + f.hw > x.minX && p.x - f.hw < x.maxX && p.z + f.hd > x.minZ && p.z - f.hd < x.maxZ;

export interface Occupant {
  /** Stable object id (the canonical scene object it stands for, never a copy). */
  id: string;
  ws: string;
  /** Centre on the surface, local units of its workstation. */
  x: number;
  z: number;
  /** Footprint radius (bench units); for a rectangle, the radius of the circle around it. */
  r: number;
  /** Stage 4B: a rectangular footprint (local frame), when the object has one. */
  box?: { hw: number; hd: number };
  /** Stage 4B: where it stands. "shelf" items are above the worktop and take no worktop space. */
  level?: "worktop" | "shelf";
  /** Rotation about y relative to the workstation. */
  rotY: number;
}

export type PlaceFailure = "unknown" | "outside" | "excluded" | "occupied" | "not-movable";
export type PlaceResult = { ok: true; ws: string; x: number; z: number } | { ok: false; reason: PlaceFailure; message: string };

export type ActiveReason = "start" | "explicit" | "approach" | "placement";

export interface WorkstationStatus {
  id: string;
  name: string;
  active: boolean;
  objects: number;
}

const MESSAGES: Record<PlaceFailure, string> = {
  unknown: "That is not a bench top.",
  outside: "Too close to the edge of the bench.",
  excluded: "That is the sink: stand it on the worktop beside it.",
  occupied: "No room here: something is in the way.",
  "not-movable": "That stays where it is.",
};

export class WorkstationManager {
  readonly list: readonly WorkstationDef[];
  private readonly byId = new Map<string, WorkstationDef>();
  private activeId: string;
  private readonly occupants = new Map<string, Occupant>();
  private readonly held = new Set<string>();
  /** Set while the learner is manipulating something: automatic switching waits. */
  private lockedBy: string | null = null;
  private listeners: ((ws: WorkstationDef, reason: ActiveReason) => void)[] = [];
  private candidate: { id: string; since: number } | null = null;
  /** Shared resources: fixed where they stand (on the wall bench). */
  private readonly fixtures = new Map<string, Occupant>();
  /** The learner's hand kit: which items the learner has, and the bench it is laid out at. */
  private readonly kit = new Set<string>();
  private kitBench: string;

  constructor(defs: WorkstationDef[], activeId?: string) {
    const ids = new Set<string>();
    for (const d of defs) {
      if (ids.has(d.id)) throw new Error(`Duplicate workstation id ${d.id}`);
      ids.add(d.id);
      this.byId.set(d.id, d);
    }
    this.list = defs;
    this.activeId = activeId && this.byId.has(activeId) ? activeId : defs[0].id;
    this.kitBench = this.activeId;
  }

  /* ---- shared resources and the hand kit ---- */

  /** The bench where shared resources live. */
  get sharedBench(): string {
    return this.list.find((d) => d.kind === "wall")?.id ?? this.list[0].id;
  }

  /** Record a shared resource where it stands. It always belongs to the wall bench and cannot be moved. */
  addFixture(id: string, p: P2, r: number) {
    if (categoryOf(id) !== "shared") throw new Error(`${id} is not a shared resource`);
    this.fixtures.set(id, { id, ws: this.sharedBench, x: p.x, z: p.z, r, rotY: 0 });
  }
  removeFixture(id: string) {
    this.fixtures.delete(id);
  }
  fixturesOn(ws: string): string[] {
    return [...this.fixtures.values()].filter((f) => f.ws === ws).map((f) => f.id);
  }

  /** The learner gains or gives up a hand-kit item. It belongs to the learner, never to a bench. */
  setKitItem(id: string, has: boolean) {
    if (categoryOf(id) !== "learner") throw new Error(`${id} is not part of the hand kit`);
    if (has) this.kit.add(id);
    else this.kit.delete(id);
  }
  get kitItems(): string[] {
    return [...this.kit];
  }
  /** The bench the hand kit is laid out at (where the learner works). */
  get kitLaidOutAt(): string {
    return this.kitBench;
  }
  /** Lay the hand kit out at a bench. Nothing is copied: the same items move with the learner. */
  layOutKitAt(ws: string) {
    if (this.byId.has(ws)) this.kitBench = ws;
  }

  get(id: string): WorkstationDef {
    const d = this.byId.get(id);
    if (!d) throw new Error(`Unknown workstation ${id}`);
    return d;
  }
  has(id: string) {
    return this.byId.has(id);
  }
  get active(): string {
    return this.activeId;
  }
  get activeDef(): WorkstationDef {
    return this.get(this.activeId);
  }

  onActiveChange(fn: (ws: WorkstationDef, reason: ActiveReason) => void) {
    this.listeners.push(fn);
  }

  /** Make a workstation active. Automatic changes (approach) wait while something is being handled. */
  setActive(id: string, reason: ActiveReason = "explicit"): boolean {
    if (!this.byId.has(id)) return false;
    if (reason === "approach" && this.lockedBy) return false;
    if (id === this.activeId) return true;
    this.activeId = id;
    this.kitBench = id;
    this.candidate = null;
    for (const fn of this.listeners) fn(this.get(id), reason);
    return true;
  }

  lock(by: string) {
    this.lockedBy = by;
  }
  unlock(by?: string) {
    if (!by || this.lockedBy === by) this.lockedBy = null;
  }
  get locked() {
    return this.lockedBy;
  }

  /* ---- frames ---- */
  toRoot(id: string, p: P2): P2 {
    return localToRoot(this.get(id), p);
  }
  toLocal(id: string, p: P2): P2 {
    return rootToLocal(this.get(id), p);
  }

  /** The workstation whose surface contains a root point (with an optional radius), if any. */
  wsAtRoot(p: P2, r = 0): string | null {
    for (const d of this.list) if (inRect(d.surface, rootToLocal(d, p), r)) return d.id;
    return null;
  }
  /** As wsAtRoot, but for a point anywhere over the worktop (ignoring the radius). */
  wsUnderRoot(p: P2): string | null {
    return this.wsAtRoot(p, 0);
  }

  /** The workstation whose surface, grown by `pad` (local units), contains a root point. */
  wsNearRoot(p: P2, pad: number): string | null {
    for (const d of this.list) {
      const q = rootToLocal(d, p);
      if (q.x >= d.surface.minX - pad && q.x <= d.surface.maxX + pad && q.z >= d.surface.minZ - pad && q.z <= d.surface.maxZ + pad) return d.id;
    }
    return null;
  }

  /** Clamp a local point so a circle of radius r lies on the workstation's surface. */
  clampToSurface(ws: string, p: P2, r: number): P2 {
    const s = this.get(ws).surface;
    return { x: Math.min(s.maxX - r, Math.max(s.minX + r, p.x)), z: Math.min(s.maxZ - r, Math.max(s.minZ + r, p.z)) };
  }

  /* ---- validation ---- */

  /** Why a footprint (a radius, or a local rectangle) cannot stand at local point p on workstation ws, or null if it can. */
  check(ws: string, p: P2, r: Footprint, ignore: Iterable<string> = []): { reason: PlaceFailure; message: string } | null {
    const d = this.byId.get(ws);
    if (!d) return { reason: "unknown", message: MESSAGES.unknown };
    const s = d.surface;
    if (p.x - halfX(r) < s.minX || p.x + halfX(r) > s.maxX || p.z - halfZ(r) < s.minZ || p.z + halfZ(r) > s.maxZ) return { reason: "outside", message: MESSAGES.outside };
    if (d.exclusions.some((x) => footprintHitsRect(p, r, x))) return { reason: "excluded", message: MESSAGES.excluded };
    const skip = new Set(ignore);
    for (const o of [...this.occupants.values(), ...this.fixtures.values()]) {
      if (o.ws !== ws || skip.has(o.id) || o.level === "shelf") continue;
      if (footprintsOverlap(p, r, o, o.box ?? o.r)) return { reason: "occupied", message: MESSAGES.occupied };
    }
    return null;
  }

  /**
   * Put an object on a workstation after checking the spot. On success it leaves wherever it was
   * (another workstation, or the learner's hands); on failure nothing changes.
   */
  place(id: string, ws: string, p: P2, r: Footprint, rotY = 0): PlaceResult {
    const cat = categoryOf(id);
    if (cat === "shared" || cat === "learner") return { ok: false, reason: "not-movable", message: cat === "shared" ? "Shared laboratory resources stay on the wall bench." : "The hand kit goes with you: it does not belong to a bench." };
    const why = this.check(ws, p, r, [id]);
    if (why) return { ok: false, ...why };
    this.assign(id, ws, p, r, rotY);
    return { ok: true, ws, x: p.x, z: p.z };
  }

  /** Record where an object stands without checking (the scene already validated it). */
  assign(id: string, ws: string, p: P2, r: Footprint, rotY = 0, level: "worktop" | "shelf" = "worktop") {
    const cat = categoryOf(id);
    if (cat === "shared" || cat === "learner") return;
    this.held.delete(id);
    const box = typeof r === "number" ? undefined : r;
    const rad = typeof r === "number" ? r : Math.hypot(r.hw, r.hd);
    this.occupants.set(id, { id, ws, x: p.x, z: p.z, r: rad, rotY, ...(box ? { box } : {}), ...(level === "shelf" ? { level } : {}) });
  }

  /** The learner picks an object up: it no longer occupies any bench until it is set down. */
  hold(id: string) {
    this.occupants.delete(id);
    this.held.add(id);
  }

  /** The object is put away (back in the store or stockroom): no bench owns it. */
  release(id: string) {
    this.occupants.delete(id);
    this.held.delete(id);
  }

  stateOf(id: string): ObjectState {
    return this.occupants.has(id) ? "workstation" : this.held.has(id) ? "held" : "away";
  }
  ownerOf(id: string): string | null {
    return this.occupants.get(id)?.ws ?? this.fixtures.get(id)?.ws ?? null;
  }
  occupant(id: string): Occupant | undefined {
    const o = this.occupants.get(id);
    return o && { ...o };
  }
  objectsOn(ws: string): string[] {
    return [...this.occupants.values()].filter((o) => o.ws === ws).map((o) => o.id);
  }
  /** A copy of a workstation's arrangement: what stands where (for checks and for Stage 4B). */
  arrangement(ws: string): Occupant[] {
    return [...this.occupants.values()].filter((o) => o.ws === ws).map((o) => ({ ...o })).sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  status(): WorkstationStatus[] {
    return this.list.map((d) => ({ id: d.id, name: d.name, active: d.id === this.activeId, objects: this.objectsOn(d.id).length }));
  }

  /**
   * The nearest free spot to `want` (local units) where a circle of radius r fits, searching
   * outwards in rings; null if the bench is full.
   */
  findFreeSpot(ws: string, want: P2, r: Footprint, ignore: Iterable<string> = []): P2 | null {
    const d = this.get(ws);
    const skip = [...ignore];
    if (!this.check(ws, want, r, skip)) return { ...want };
    const span = Math.max(d.surface.maxX - d.surface.minX, d.surface.maxZ - d.surface.minZ);
    for (let ring = 1; ring * 0.15 <= span; ring++) {
      const rad = ring * 0.15;
      const n = Math.max(8, Math.round((2 * Math.PI * rad) / 0.15));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const p = { x: want.x + Math.cos(a) * rad, z: want.z + Math.sin(a) * rad };
        if (!this.check(ws, p, r, skip)) return p;
      }
    }
    return null;
  }

  /* ---- detection ---- */

  /**
   * Which workstation a learner at (x, z) world, facing `yaw` (walker convention: 0 looks
   * towards -z), is using: inside its interaction area and facing it. Facing decides between
   * two benches across an aisle; distance to the surface breaks ties.
   */
  candidateAt(x: number, z: number, yaw: number): string | null {
    let best: string | null = null;
    let bestScore = -Infinity;
    for (const d of this.list) {
      const p = worldToLocal(d, { x, z });
      if (!inRect(d.interaction, p)) continue;
      const facing = Math.cos(yaw - d.yaw); // 1 when looking straight at the bench
      if (facing < 0.35) continue;
      const dist = p.z - d.surface.maxZ;
      const score = facing * 2 - dist * 0.25;
      if (score > bestScore) {
        bestScore = score;
        best = d.id;
      }
    }
    return best;
  }

  /**
   * Called a few times a second while walking. A bench becomes active once the learner has stood
   * at it, facing it, for `dwell` seconds; walking past does not switch. Returns the id when it
   * switched.
   */
  updateProximity(x: number, z: number, yaw: number, now: number, dwell = 0.6): string | null {
    if (this.lockedBy) {
      this.candidate = null;
      return null;
    }
    const c = this.candidateAt(x, z, yaw);
    if (!c || c === this.activeId) {
      this.candidate = null;
      return null;
    }
    if (!this.candidate || this.candidate.id !== c) {
      this.candidate = { id: c, since: now };
      return null;
    }
    if (now - this.candidate.since < dwell) return null;
    this.setActive(c, "approach");
    return c;
  }
}
