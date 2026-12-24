/**
 * Stage 4B: workstation storage and organisation, a layer on top of the Stage 4A placement system.
 *
 * This module never moves anything itself and never touches the chemistry. It answers questions:
 *   - what kind of storage an object belongs in (classification);
 *   - where the storage places are at a workstation (the spine's two-tier reagent shelf, the
 *     worktop reagent tray, the glassware tray, the rack holder, the equipment bay, the hand-kit
 *     places, the clear experiment zone), in that workstation's local frame;
 *   - where an object should go when it is set out, which shelf place a bottle of a given size can
 *     take, and how much room is left (capacity);
 *   - how to tidy a workstation (a plan of moves that the scene then carries out through the
 *     existing Stage 4A move and ownership code).
 *
 * Plain data and maths (no Three.js scene), so it is tested on its own.
 */
import { BENCH_SCALE, ISLANDS, SPINE_SHELF } from "./layout";
import {
  categoryOf,
  footprintsOverlap,
  worldToLocal,
  type Footprint,
  type P2,
  type Rect,
  type SpotKind,
  type WorkstationDef,
} from "./workstations";

const S = BENCH_SCALE;

/* ------------------------------------------------------------------ classification */

/**
 * How an object is stored:
 *   reagent    a bottle from the stockroom: the reagent shelf (or the reagent tray);
 *   glassware  the beaker: the glassware tray when not in use;
 *   rack       the test-tube rack (with its tubes): its holder on the back strip;
 *   heater     hot plate, Bunsen burner with tripod, water bath: their places in the equipment bay;
 *   assembly   the titration stand (burette, clamp, tile, flask): its place in the equipment bay;
 *   handkit    the learner's tools (laid out with the learner, never stored by a bench);
 *   shared     wall-bench resources (never stored on an island).
 */
export type StorageClass = "reagent" | "glassware" | "rack" | "heater" | "assembly" | "handkit" | "shared";

export function storageClassOf(id: string): StorageClass | null {
  if (id.startsWith("stock:")) return "reagent";
  const cat = categoryOf(id);
  if (cat === "shared") return "shared";
  if (cat === "learner") return "handkit";
  switch (id) {
    case "beaker":
      return "glassware";
    case "rack":
      return "rack";
    case "hotplate":
    case "burner":
    case "bath":
      return "heater";
    case "rig":
      return "assembly";
    default:
      return null;
  }
}

/** The home spot kind for a worktop object (where it is stored at a workstation). */
export function spotKindOf(id: string): SpotKind | null {
  switch (id) {
    case "beaker":
    case "rig":
    case "hotplate":
    case "burner":
    case "bath":
    case "rack":
      return id;
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ storage layout */

export interface ShelfTier {
  tier: 0 | 1;
  /** Height of the tier's top face above the worktop (bench units). */
  y: number;
  /** Clear height above the tier (bench units). */
  headroom: number;
  /** Local z of the row of bottles on this side. */
  z: number;
  /** Depth available to a bottle on this side (bench units). */
  depth: number;
  /** Usable lengths along the tier (local x ranges, left to right as the learner sees them). */
  bays: [number, number][];
}

export interface StorageLayout {
  ws: string;
  tiers: ShelfTier[];
  /** Worktop reagent tray places (local), for bottles too tall for the shelf or when it is full. */
  reagentTray: P2[];
  /** The glassware tray's outline and its places. */
  glassTray: Rect;
  /** Areas of the worktop (local). */
  zones: { experiment: Rect; handTray: Rect; equipmentBay: Rect; backStrip: Rect; wash: Rect };
}

/** Gap between neighbouring bottles on a shelf (bench units: 15 mm). */
export const SHELF_GAP = 0.015 / S;
/** Clearance kept between stored worktop objects (bench units: 20 mm). */
export const STORE_CLEARANCE = 0.02 / S;

const rect = (x0: number, x1: number, z0: number, z1: number): Rect => ({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1) });

/**
 * Storage places at an island workstation, in its local frame. The wall bench is the shared area
 * and keeps its original layout: it has no storage layout (null).
 */
export function storageLayout(ws: WorkstationDef): StorageLayout | null {
  if (ws.kind !== "island" || !ws.island) return null;
  const isl = ISLANDS[ws.island - 1];
  const s = isl.cx >= 0 ? 1 : -1;
  const inner = isl.cx - s * (isl.w / 2);
  const toward = ws.side === "A" ? 1 : -1;
  const xOf = (u: number) => worldToLocal(ws, { x: inner + s * u, z: isl.cz }).x;
  const rowZ = worldToLocal(ws, { x: isl.cx, z: isl.cz + toward * (SPINE_SHELF.half / 2 + 0.004) }).z;
  const pr = (a: number, b: number): [number, number] => {
    const x0 = xOf(a);
    const x1 = xOf(b);
    return [Math.min(x0, x1), Math.max(x0, x1)];
  };
  const bays = [pr(SPINE_SHELF.u0, SPINE_SHELF.post[0]), pr(SPINE_SHELF.post[1], SPINE_SHELF.u1)].sort((a, b) => a[0] - b[0]);
  const glass = 0.008;
  const tiers: ShelfTier[] = [
    { tier: 0, y: SPINE_SHELF.tiers[0] / S, headroom: (SPINE_SHELF.tiers[1] - glass - SPINE_SHELF.tiers[0]) / S, z: rowZ, depth: (SPINE_SHELF.half - 0.012) / S, bays },
    { tier: 1, y: SPINE_SHELF.tiers[1] / S, headroom: (SPINE_SHELF.beamUnder - SPINE_SHELF.tiers[1]) / S, z: rowZ, depth: (SPINE_SHELF.half - 0.012) / S, bays },
  ];
  // Worktop zones, laid out with the sink to the right and mirrored when it is on the left.
  const mirror = Math.sign(ws.layout.sink.x) || 1;
  const X = (x: number) => x * mirror;
  const sf = ws.surface;
  return {
    ws: ws.id,
    tiers,
    reagentTray: ws.layout.tray.map((p) => ({ ...p })),
    // (between the vacuum and gas taps on the spine: a beaker's lip would touch them)
    glassTray: rect(X(-0.1), X(1.1), sf.minZ + 0.02, -0.22),
    zones: {
      equipmentBay: rect(X(sf.minX), X(-1.45), -0.2, sf.maxZ),
      backStrip: rect(X(sf.minX), X(3.2), sf.minZ, -0.2),
      experiment: rect(X(-1.45), X(1.25), -0.2, sf.maxZ),
      handTray: rect(X(-1.1), X(0.0), 0.5, sf.maxZ),
      wash: rect(X(3.2), X(sf.maxX), sf.minZ, sf.maxZ),
    },
  };
}

/* ------------------------------------------------------------------ the reagent shelf */

export interface ShelfBottle {
  id: string;
  /** Measured diameter (bench units). */
  diam: number;
  /** Measured height (bench units). */
  h: number;
}
export interface ShelfPlace {
  id: string;
  tier: 0 | 1;
  /** Local x of the bottle's centre. */
  x: number;
  diam: number;
}

/** Does a bottle of this size fit on a tier at all (depth and headroom)? */
export function fitsTier(t: ShelfTier, b: Pick<ShelfBottle, "diam" | "h">): boolean {
  return b.diam <= t.depth && b.h <= t.headroom - 0.04 / S;
}

/**
 * The first place along a tier (left to right, as the learner sees it) where a bottle of diameter
 * `diam` fits beside the bottles already there, keeping SHELF_GAP from each neighbour and from the
 * bay ends. Uses the bottles' real diameters: never squeezes or overlaps them.
 */
export function freeOnTier(t: ShelfTier, placed: ShelfPlace[], diam: number, mirror = 1): number | null {
  const bays = mirror > 0 ? t.bays : [...t.bays].reverse();
  for (const [b0, b1] of bays) {
    const here = placed.filter((p) => p.tier === t.tier && p.x > b0 - 1e-9 && p.x < b1 + 1e-9).map((p) => [p.x - p.diam / 2, p.x + p.diam / 2] as [number, number]);
    here.sort((a, b) => (mirror > 0 ? a[0] - b[0] : b[0] - a[0]));
    if (mirror > 0) {
      let cursor = b0 + SHELF_GAP;
      for (const [a0, a1] of here) {
        if (a0 - SHELF_GAP - cursor >= diam - 1e-9) return cursor + diam / 2;
        cursor = Math.max(cursor, a1 + SHELF_GAP);
      }
      if (b1 - SHELF_GAP - cursor >= diam - 1e-9) return cursor + diam / 2;
    } else {
      let cursor = b1 - SHELF_GAP;
      for (const [a0, a1] of here) {
        if (cursor - (a1 + SHELF_GAP) >= diam - 1e-9) return cursor - diam / 2;
        cursor = Math.min(cursor, a0 - SHELF_GAP);
      }
      if (cursor - (b0 + SHELF_GAP) >= diam - 1e-9) return cursor - diam / 2;
    }
  }
  return null;
}

/**
 * Where a new bottle goes on the shelf: the lower tier first (eye level), then the upper; a bottle
 * too tall for a tier skips it. null when neither tier has room for it.
 */
export function shelfPlaceFor(layout: StorageLayout, placed: ShelfPlace[], b: ShelfBottle, mirror = 1): ShelfPlace | null {
  for (const t of layout.tiers) {
    if (!fitsTier(t, b)) continue;
    const x = freeOnTier(t, placed, b.diam, mirror);
    if (x !== null) return { id: b.id, tier: t.tier, x, diam: b.diam };
  }
  return null;
}

/**
 * Arrange bottles neatly on the shelf (for Tidy): the tallest bottles on the upper tier, shorter
 * ones at eye level on the lower tier, each row left to right in a stable order. Bottles that do
 * not fit are returned in `overflow` (never squeezed in).
 */
export function packShelf(layout: StorageLayout, bottles: ShelfBottle[], fixed: ShelfPlace[] = [], mirror = 1): { places: ShelfPlace[]; overflow: string[] } {
  const places: ShelfPlace[] = [...fixed];
  const overflow: string[] = [];
  const order = [...bottles].sort((a, b) => b.h - a.h || (a.id < b.id ? -1 : 1));
  const median = order.length ? order[Math.floor(order.length / 2)].h : 0;
  for (const b of order) {
    const pref = b.h > median ? [1, 0] : [0, 1];
    let got: ShelfPlace | null = null;
    for (const ti of pref) {
      const t = layout.tiers[ti];
      if (!fitsTier(t, b)) continue;
      const x = freeOnTier(t, places, b.diam, mirror);
      if (x !== null) {
        got = { id: b.id, tier: t.tier, x, diam: b.diam };
        break;
      }
    }
    if (got) places.push(got);
    else overflow.push(b.id);
  }
  return { places: places.filter((p) => !fixed.includes(p)), overflow };
}

/** How many more bottles of a given size the shelf can take. */
export function shelfRoom(layout: StorageLayout, placed: ShelfPlace[], ref: Pick<ShelfBottle, "diam" | "h">, mirror = 1): number {
  const tmp = [...placed];
  let n = 0;
  for (;;) {
    const p = shelfPlaceFor(layout, tmp, { id: `#${n}`, ...ref }, mirror);
    if (!p) return n;
    tmp.push(p);
    if (++n > 200) return n;
  }
}

/* ------------------------------------------------------------------ worktop placement */

export interface WorktopItem {
  id: string;
  /** Current centre (local). */
  x: number;
  z: number;
  fp: Footprint;
  /** Why it is in use now (it holds chemicals, the set-up is part of a practical...), or null. */
  inUse: string | null;
  /**
   * Never moved automatically, even if the learner confirms: moving it could disrupt the
   * experiment (it is in the learner's hand, lit, switched on or hot, or a vessel stands on it).
   */
  locked?: boolean;
}

const inside = (r: Rect, p: P2, f: Footprint) => {
  const hx = typeof f === "number" ? f : f.hw;
  const hz = typeof f === "number" ? f : f.hd;
  return p.x - hx >= r.minX - 1e-9 && p.x + hx <= r.maxX + 1e-9 && p.z - hz >= r.minZ - 1e-9 && p.z + hz <= r.maxZ + 1e-9;
};

/** Grow a footprint by a clearance. */
export const grow = (f: Footprint, c: number): Footprint => (typeof f === "number" ? f + c : { hw: f.hw + c, hd: f.hd + c });

/**
 * Is a spot free for a footprint: on the surface, off the sink, clear of everything in `others`
 * (with clearance), and not in the experiment zone unless allowed?
 */
export function spotFree(ws: WorkstationDef, layout: StorageLayout | null, p: P2, f: Footprint, others: { x: number; z: number; fp: Footprint }[], opts: { clearance?: number; allowExperiment?: boolean } = {}): boolean {
  if (!inside(ws.surface, p, f)) return false;
  for (const x of ws.exclusions) {
    const g = typeof f === "number" ? f : Math.max(f.hw, f.hd);
    if (p.x + (typeof f === "number" ? g : f.hw) > x.minX && p.x - (typeof f === "number" ? g : f.hw) < x.maxX && p.z + (typeof f === "number" ? g : f.hd) > x.minZ && p.z - (typeof f === "number" ? g : f.hd) < x.maxZ) return false;
  }
  if (layout && !opts.allowExperiment) {
    const e = layout.zones.experiment;
    if (footprintsOverlap(p, f, { x: (e.minX + e.maxX) / 2, z: (e.minZ + e.maxZ) / 2 }, { hw: (e.maxX - e.minX) / 2 - 1e-6, hd: (e.maxZ - e.minZ) / 2 - 1e-6 })) return false;
  }
  const c = opts.clearance ?? 0;
  for (const o of others) if (footprintsOverlap(p, grow(f, c), o, o.fp)) return false;
  return true;
}

/** The nearest free spot to `want`, searching outwards; null when there is none within `maxR`. */
export function nearestFree(ws: WorkstationDef, layout: StorageLayout | null, want: P2, f: Footprint, others: { x: number; z: number; fp: Footprint }[], opts: { clearance?: number; allowExperiment?: boolean; maxR?: number } = {}): P2 | null {
  if (spotFree(ws, layout, want, f, others, opts)) return { ...want };
  const maxR = opts.maxR ?? 12;
  for (let ring = 1; ring * 0.1 <= maxR; ring++) {
    const rad = ring * 0.1;
    const n = Math.max(8, Math.round((2 * Math.PI * rad) / 0.1));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const p = { x: want.x + Math.cos(a) * rad, z: want.z + Math.sin(a) * rad };
      if (spotFree(ws, layout, p, f, others, opts)) return p;
    }
  }
  return null;
}

/**
 * The access rule: from the learner's side (local +z), an object must not stand in front of a
 * shorter one so as to hide it or block reaching it. True if putting `item` at `p` (height h)
 * would block, or be blocked by, something already placed.
 */
export function blocksAccess(p: P2, f: Footprint, h: number, others: { x: number; z: number; fp: Footprint; h?: number }[]): boolean {
  const hx = typeof f === "number" ? f : f.hw;
  for (const o of others) {
    const ox = typeof o.fp === "number" ? o.fp : o.fp.hw;
    if (Math.abs(o.x - p.x) > (hx + ox) * 0.6) continue; // not in line from the front
    const oh = o.h ?? 0;
    if (p.z > o.z && h > oh * 1.6 && Math.abs(p.z - o.z) < 1.5) return true; // tall thing in front of a short one
    if (o.z > p.z && oh > h * 1.6 && Math.abs(p.z - o.z) < 1.5) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ tidy */

export interface TidyInput {
  ws: WorkstationDef;
  layout: StorageLayout;
  /** Worktop equipment on this bench (not bottles): rig, heaters, rack, beaker. */
  worktop: (WorktopItem & { h: number })[];
  /** Bottles on this bench, wherever they stand. */
  bottles: (ShelfBottle & { at: { tier: 0 | 1; x: number } | { x: number; z: number }; inUse: string | null; locked?: boolean })[];
  /** Things the plan must keep clear of but never moves (the learner's hand kit laid out here). */
  fixed: { x: number; z: number; fp: Footprint }[];
  /** Also move things in use (only after the learner has confirmed). */
  includeInUse?: boolean;
}

export type TidyMove = { id: string; to: { x: number; z: number } } | { id: string; to: { tier: 0 | 1; x: number } };

export interface TidyPlan {
  moves: TidyMove[];
  /** Left where they are, and why (in use, no free storage place). */
  stay: { id: string; reason: string }[];
  /** Things in use that were left alone (so the learner can be asked about them). */
  inUse: { id: string; reason: string }[];
}

/**
 * Plan a tidy of one workstation. Nothing in use moves (unless includeInUse); every other object
 * goes to its storage place, or the nearest free place in its storage area, or stays where it is
 * if there is no room. The result never overlaps (checked again at the end: a plan that fails the
 * check is not returned, the bench is left as it is), never loses or adds an object.
 */
export function planTidy(inp: TidyInput): TidyPlan {
  const { ws, layout } = inp;
  const mirror = Math.sign(ws.layout.sink.x) || 1;
  const moves: TidyMove[] = [];
  const stay: { id: string; reason: string }[] = [];
  const inUse: { id: string; reason: string }[] = [];
  const movable = (x: { inUse: string | null; locked?: boolean }) => !x.locked && (inp.includeInUse || !x.inUse);

  // 1. Bottles: those not in use go to the shelf, packed neatly by size; the rest stay.
  const fixedShelf: ShelfPlace[] = [];
  const shelfBottles: TidyInput["bottles"] = [];
  const worktopBottlesLeft: typeof inp.bottles = [];
  for (const b of inp.bottles) {
    if (b.inUse) inUse.push({ id: b.id, reason: b.inUse });
    if (!movable(b)) {
      if ("tier" in b.at) fixedShelf.push({ id: b.id, tier: b.at.tier, x: b.at.x, diam: b.diam });
      else worktopBottlesLeft.push(b);
      continue;
    }
    shelfBottles.push(b);
  }
  const packed = packShelf(layout, shelfBottles, fixedShelf, mirror);
  for (const p of packed.places) {
    const b = shelfBottles.find((x) => x.id === p.id)!;
    if ("tier" in b.at && b.at.tier === p.tier && Math.abs(b.at.x - p.x) < 1e-6) continue; // already there
    moves.push({ id: p.id, to: { tier: p.tier, x: p.x } });
  }

  // 2. Worktop: what stays (in use, the hand kit) is fixed; everything else is placed in order of
  //    size (largest first, so big things get their places), at its home spot or the nearest free
  //    place in its storage area, keeping clear of the experiment zone.
  type Placed = { id?: string; x: number; z: number; fp: Footprint; h?: number };
  const occupied: Placed[] = [...inp.fixed];
  for (const b of worktopBottlesLeft) if (!("tier" in b.at)) occupied.push({ x: b.at.x, z: b.at.z, fp: b.diam / 2 });
  const todo: (WorktopItem & { h: number })[] = [];
  for (const it of inp.worktop) {
    if (it.inUse) inUse.push({ id: it.id, reason: it.inUse });
    if (!movable(it)) {
      occupied.push({ id: it.id, x: it.x, z: it.z, fp: it.fp, h: it.h });
    } else todo.push(it);
  }
  const area = (f: Footprint) => (typeof f === "number" ? Math.PI * f * f : 4 * f.hw * f.hd);
  todo.sort((a, b) => area(b.fp) - area(a.fp) || (a.id < b.id ? -1 : 1));
  // Bottles the shelf could not take go to the reagent tray places on the worktop, if free.
  for (const id of packed.overflow) {
    const b = shelfBottles.find((x) => x.id === id)!;
    const spot = layout.reagentTray.find((p) => spotFree(ws, layout, p, b.diam / 2, occupied, { clearance: 0.01 / S }));
    if (spot) {
      moves.push({ id, to: { x: spot.x, z: spot.z } });
      occupied.push({ id, x: spot.x, z: spot.z, fp: b.diam / 2 });
    } else if (!("tier" in b.at) && spotFree(ws, layout, b.at, b.diam / 2, occupied, { allowExperiment: true })) {
      stay.push({ id, reason: "No room on the reagent shelf or tray: left where it is" });
      occupied.push({ id, x: b.at.x, z: b.at.z, fp: b.diam / 2 });
    } else {
      stay.push({ id, reason: "No room on the reagent shelf or tray: left where it is" });
    }
  }
  const leftInPlace: Placed[] = [];
  for (const it of todo) {
    const kind = spotKindOf(it.id);
    const home = kind ? ws.layout.spots[kind] : { x: it.x, z: it.z };
    const zone = it.id === "beaker" ? layout.glassTray : it.id === "rack" ? layout.zones.backStrip : null;
    let at: P2 | null = null;
    const ok = (p: P2) => spotFree(ws, layout, p, it.fp, occupied, { clearance: STORE_CLEARANCE, allowExperiment: it.id === "bath" }) && (!zone || inside(zone, p, 0)) && !blocksAccess(p, it.fp, it.h, occupied);
    if (ok(home)) at = home;
    else {
      const near = nearestFree(ws, layout, home, it.fp, occupied, { clearance: STORE_CLEARANCE, allowExperiment: it.id === "bath", maxR: 4 });
      if (near && ok(near)) at = near;
    }
    if (at) {
      if (Math.hypot(at.x - it.x, at.z - it.z) > 1e-6) moves.push({ id: it.id, to: { x: at.x, z: at.z } });
      occupied.push({ id: it.id, x: at.x, z: at.z, fp: it.fp, h: it.h });
    } else {
      stay.push({ id: it.id, reason: "No free storage place: left where it is" });
      leftInPlace.push({ id: it.id, x: it.x, z: it.z, fp: it.fp, h: it.h });
    }
  }

  // 3. Check the whole result: nothing overlapping on the worktop, and every object accounted for.
  const finalTop: Placed[] = [...occupied.filter((o) => o.id), ...leftInPlace];
  for (let i = 0; i < finalTop.length; i++)
    for (let j = i + 1; j < finalTop.length; j++)
      if (footprintsOverlap(finalTop[i], finalTop[i].fp, finalTop[j], finalTop[j].fp)) {
        // Something left in place collides with a new place: do nothing rather than risk it.
        return { moves: [], stay: [...inp.worktop, ...inp.bottles].map((x) => ({ id: x.id, reason: "Could not tidy without things touching: the bench is left as it is" })), inUse };
      }
  const ids = new Set([...inp.worktop.map((x) => x.id), ...inp.bottles.map((x) => x.id)]);
  const seen = new Set([...moves.map((m) => m.id), ...stay.map((s) => s.id), ...inUse.map((s) => s.id)]);
  for (const id of ids) if (!seen.has(id)) stay.push({ id, reason: "Already in its place" });
  return { moves, stay: stay.filter((s) => s.reason !== "Already in its place" || !moves.some((m) => m.id === s.id)), inUse };
}

/* ------------------------------------------------------------------ capacity */

export interface Capacity {
  /** Bottles of a typical size the shelf can still take. */
  shelfRoom: number;
  /** Free reagent tray places. */
  trayRoom: number;
  /** Is there still room in the storage areas for another piece of worktop equipment of a typical size? */
  worktopRoom: boolean;
  /** Is the experiment zone clear enough to work in? */
  experimentClear: boolean;
}

/** A typical stockroom bottle (bench units): 85 mm across, 180 mm tall. */
export const TYPICAL_BOTTLE = { diam: 0.085 / S, h: 0.18 / S };

export function capacity(ws: WorkstationDef, layout: StorageLayout, shelf: ShelfPlace[], worktop: { x: number; z: number; fp: Footprint }[], kit: { x: number; z: number; fp: Footprint }[] = []): Capacity {
  // The learner's hand kit takes up room (it counts for the storage checks) but it is the learner's
  // working tools, so it does not count as clutter in the experiment zone.
  const all = [...worktop, ...kit];
  const mirror = Math.sign(ws.layout.sink.x) || 1;
  const trayRoom = layout.reagentTray.filter((p) => spotFree(ws, layout, p, TYPICAL_BOTTLE.diam / 2, all)).length;
  let worktopRoom = false;
  for (const z of [layout.zones.equipmentBay, layout.zones.backStrip]) {
    const c = { x: (z.minX + z.maxX) / 2, z: (z.minZ + z.maxZ) / 2 };
    const p = nearestFree(ws, layout, c, 0.5, all, { maxR: 6 });
    if (p && inside(z, p, 0)) worktopRoom = true;
  }
  const e = layout.zones.experiment;
  const eArea = (e.maxX - e.minX) * (e.maxZ - e.minZ);
  let used = 0;
  for (const o of worktop) {
    const hx = typeof o.fp === "number" ? o.fp : o.fp.hw;
    const hz = typeof o.fp === "number" ? o.fp : o.fp.hd;
    const ix = Math.max(0, Math.min(e.maxX, o.x + hx) - Math.max(e.minX, o.x - hx));
    const iz = Math.max(0, Math.min(e.maxZ, o.z + hz) - Math.max(e.minZ, o.z - hz));
    used += ix * iz;
  }
  return { shelfRoom: shelfRoom(layout, shelf, TYPICAL_BOTTLE, mirror), trayRoom, worktopRoom, experimentClear: used < eArea * 0.5 };
}
