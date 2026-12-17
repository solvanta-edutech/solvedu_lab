/**
 * EduLabs building floor plan, in metres (1 unit = 1 m, y up, floor at y = 0).
 * Pure data, shared by the 3D builder (world.ts), the walker and the tests.
 *
 *            z = −6 (back)
 *   ┌──────────┬──────────────────────────┬──────────┐
 *   │STOCKROOM │        MAIN LAB          │EQUIPMENT │
 *   │          │  [my bench]  [fume ×2]   │  STORE   │
 *   │         door                       door        │
 *   │          │  [island]     [island]   │          │
 *   └──────────┤  [island]     [island]   ├──────────┘  z = 2
 *              │  [desks]       [desks]   │
 *              ├──────────door────────────┤  z = 6
 *              │  INSTRUMENT ROOM (Phase 3)│
 *              │ 15 clinical & analytical │
 *              │ stations round the walls │
 *              └──────────────────────────┘  z = 14
 *     x = −14  −8                         8         14
 */
import { rect, wall, type Rect } from "./collide";

export const CEILING = 3.2;
export const BENCH_TOP = 0.9;
export const EYE = 1.6;
export const PLAYER_R = 0.3;

export type RoomId = "lab" | "stockroom" | "store" | "instruments";

export interface Room {
  id: RoomId;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floor: string;
  wallColor: string;
}

export const ROOMS: Room[] = [
  { id: "lab", name: "Main lab", minX: -8, maxX: 8, minZ: -6, maxZ: 6, floor: "#cfd6dc", wallColor: "#f2f4f6" },
  { id: "stockroom", name: "Stockroom", minX: -14, maxX: -8, minZ: -6, maxZ: 2, floor: "#c9cdc4", wallColor: "#eef0ea" },
  { id: "store", name: "Equipment store", minX: 8, maxX: 14, minZ: -6, maxZ: 2, floor: "#c8ced6", wallColor: "#eef2f6" },
  { id: "instruments", name: "Instrument room", minX: -8, maxX: 8, minZ: 6, maxZ: 14, floor: "#d3dbe2", wallColor: "#f4f7f9" },
];

/* ---------------- Stage 2 building shell ---------------- */

/** Underside of the roof slab: the main lab's open ceiling, and the top of every wall. */
export const ROOF = 3.6;
/** Outside walls are built outward from their plan line, so each room keeps its plan size. */
export const EXT_WALL = 0.25;
/** A wall between the main lab and a side room is built into the side room. */
export const INT_WALL = 0.15;
/** The back wall's inside face sits 2.5 cm in front of its plan line, flush with the bench splashback. */
export const BACK_WALL_FACE = -5.975;
/** Ceiling height in each room (the main lab is open to the roof slab, with services below it). */
export const ROOM_CEILING: Record<RoomId, number> = { lab: ROOF, stockroom: 3.0, store: 3.0, instruments: 3.2 };
/** Height of door openings (the glass doors are taller, to the partition's transom). */
export const DOOR_HEAD = 2.2;

export type DoorKind = "steel" | "timber" | "glass-sliding" | "entrance";

/** Doors (gap in a wall). An open door is a gap the learner walks through; a closed one stays solid. */
export const DOORS: { id: string; axis: "x" | "z"; at: number; from: number; to: number; sign: string; open: boolean; kind: DoorKind }[] = [
  // Steel fire doors held open, swung into the stockroom.
  { id: "to-stockroom", axis: "z", at: -8, from: -0.8, to: 0.6, sign: "STOCKROOM", open: true, kind: "steel" },
  // Timber doors with vision panels, held open, swung into the store.
  { id: "to-store", axis: "z", at: 8, from: -0.8, to: 0.6, sign: "EQUIPMENT STORE", open: true, kind: "timber" },
  // Glass sliding doors in the glass partition, parked open.
  { id: "to-instruments", axis: "x", at: 6, from: -0.8, to: 0.8, sign: "CLINICAL & ANALYTICAL INSTRUMENTS", open: true, kind: "glass-sliding" },
  // The main entrance and fire exit, closed (the building beyond it is not part of the lab).
  { id: "entrance", axis: "z", at: -8, from: 4.2, to: 5.8, sign: "EXIT", open: false, kind: "entrance" },
];

/** Width of each leaf of a swing door, and how far it stands from the wall when held open. */
const LEAF_T = 0.05;

/**
 * Colliders for the leaves of the held-open swing doors. Each leaf opens 90 degrees out of the
 * side room into the main lab (the escape direction from a chemical store) and stands against
 * the edge of its opening, so it flanks the doorway without narrowing it.
 */
export function doorLeaves(): Rect[] {
  const out: Rect[] = [];
  for (const d of DOORS) {
    if (!d.open || d.axis !== "z" || (d.kind !== "steel" && d.kind !== "timber")) continue;
    const toLab = d.at < 0 ? 1 : -1;
    const face = d.at; // hinged on the main-lab face of the wall
    const leaf = (d.to - d.from) / 2;
    const x0 = Math.min(face, face + toLab * leaf);
    const x1 = Math.max(face, face + toLab * leaf);
    out.push({ minX: x0, maxX: x1, minZ: d.from - LEAF_T, maxZ: d.from });
    out.push({ minX: x0, maxX: x1, minZ: d.to, maxZ: d.to + LEAF_T });
  }
  return out;
}

export interface WindowSpec {
  id: string;
  axis: "x" | "z";
  at: number;
  from: number;
  to: number;
  sill: number;
  head: number;
  /** Number of panes across. */
  panes: number;
  /** Height of a horizontal transom bar, if any. */
  transom?: number;
  /** Roller blind lowered this far from the head (metres). */
  blind?: number;
  /** A glazed panel between two rooms rather than an outside window. */
  interior?: boolean;
}

/**
 * Windows. The stockroom has none, as chemicals are kept out of sunlight. The instrument room's
 * windows are high, above the instruments' name plates, with blinds part-lowered.
 */
export const WINDOWS: WindowSpec[] = [
  { id: "lab-east", axis: "z", at: 8, from: 2.6, to: 5.4, sill: 0.9, head: 2.7, panes: 3, transom: 2.2 },
  { id: "lab-clerestory", axis: "x", at: -6, from: -6.8, to: 2.8, sill: 2.35, head: 3.3, panes: 8 },
  { id: "store-clerestory", axis: "x", at: -6, from: 8.6, to: 13.4, sill: 2.3, head: 2.85, panes: 4 },
  { id: "store-vision", axis: "z", at: 8, from: -5.6, to: -4.2, sill: 0.9, head: 2.2, panes: 1, interior: true },
  { id: "inst-west-1", axis: "z", at: -8, from: 7.0, to: 9.0, sill: 2.25, head: 3.0, panes: 2, blind: 0.3 },
  { id: "inst-west-2", axis: "z", at: -8, from: 10.0, to: 12.0, sill: 2.25, head: 3.0, panes: 2, blind: 0.3 },
  { id: "inst-east-1", axis: "z", at: 8, from: 7.0, to: 9.0, sill: 2.25, head: 3.0, panes: 2, blind: 0.3 },
  { id: "inst-east-2", axis: "z", at: 8, from: 10.0, to: 12.0, sill: 2.25, head: 3.0, panes: 2, blind: 0.3 },
];

/**
 * Stage 3 perimeter benches, as plan rectangles. The side bench (world.ts SIDE_BENCH) had no
 * collider before; it is listed here so it blocks walking like every other bench.
 */
export const PERIMETER: { id: string; x0: number; x1: number; z0: number; z1: number }[] = [
  { id: "side-bench", x0: 0.95, x1: 2.45, z0: BACK_WALL_FACE, z1: -5.1 },
  { id: "back-filler-a", x0: 2.45, x1: 3.2, z0: BACK_WALL_FACE, z1: -5.1 },
  { id: "back-filler-b", x0: 4.7, x1: 5.2, z0: BACK_WALL_FACE, z1: -5.1 },
  { id: "back-corner", x0: 6.7, x1: 8, z0: BACK_WALL_FACE, z1: -5.1 },
  { id: "west-washup", x0: -8, x1: -7.225, z0: 0.9, z1: 3.7 },
];

/** The glass partition between the main lab and the instrument room. */
export const PARTITION = { axis: "x" as const, at: 6, from: -8, to: 8, head: 3.0, transom: 2.4, mullions: [-8, -6.2, -4.4, -2.6, -0.8, 0.8, 2.6, 4.4, 6.2, 8] };

/** Your bench: the detailed bench scene sits on it (its origin is the bench-top centre). */
export const MY_BENCH = { cx: 0, cz: -5.525, w: 1.8, d: 0.85 };
export const BENCH_ORIGIN = { x: 0, y: BENCH_TOP, z: -5.5 };
/** The bench scene is drawn at 1 unit = 0.25 m. */
export const BENCH_SCALE = 0.25;

/**
 * Stage 4B: the two-tier reagent shelf on each island's service spine, shared by both sides of the
 * island (each side uses its own half of each tier). Distances in metres: `u` is measured along
 * the island from its inner end (towards the central aisle); heights are above the worktop.
 */
export const SPINE_SHELF = {
  /** Usable length of the shelf, between the end uprights. */
  u0: 0.1,
  u1: 2.15,
  /** The slim mid post divides each tier into two bays. */
  post: [1.11, 1.14] as [number, number],
  /** Each side's half of the shelf depth (from the spine's centre line). */
  half: 0.13,
  /** Top faces of the two glass tiers. */
  tiers: [0.32, 0.61] as [number, number],
  /** Underside of the spine's top beam: the upper tier's headroom ends here. */
  beamUnder: 0.9,
  /** Height of the guard rail along each tier's front edge. */
  rail: 0.03,
};

export const ISLANDS = [
  { cx: -4, cz: -1.2 },
  { cx: 4, cz: -1.2 },
  { cx: -4, cz: 2.6 },
  { cx: 4, cz: 2.6 },
].map((p) => ({ ...p, w: 3.0, d: 1.4 }));

export const FUME_CUPBOARDS = [
  { cx: 3.95, cz: -5.55, w: 1.5, d: 0.8 },
  { cx: 5.95, cz: -5.55, w: 1.5, d: 0.8 },
];

export const DESKS = [
  { cx: -4, cz: 5.55, w: 4, d: 0.75 },
  { cx: 4, cz: 5.55, w: 4, d: 0.75 },
];

/** Safety station along the back wall, left of your bench. */
export const SAFETY = {
  eyewash: { x: -6.8, z: -5.75 },
  shower: { x: -7.5, z: -5.5 },
  extinguisher: { x: -5.6, z: -5.85 },
  blanket: { x: -5.0, z: -5.95 },
  firstaid: { x: -4.2, z: -5.95 },
  // Above the main entrance on the left wall (it used to hang over the instrument-room doorway).
  exit: { x: -7.98, z: 5.0 },
};

/** Stockroom storage units: segregated as in a real chemical store. */
export interface StorageUnit {
  id: string;
  name: string;
  cx: number;
  cz: number;
  w: number;
  d: number;
  h: number;
  /** Which way the shelves face (the side the learner stands on). */
  face: "+x" | "-x" | "+z" | "-z";
  color: string;
  shelves: number;
  categories: string[];
}

export const STOCK_UNITS: StorageUnit[] = [
  { id: "acids", name: "Acids (corrosives cabinet)", cx: -12.6, cz: -5.7, w: 1.6, d: 0.55, h: 1.8, face: "+z", color: "#3d6fb6", shelves: 3, categories: ["A Acids"] },
  // Reactive metals (sodium under oil) are kept dry with the flammables, away from acids, oxidisers and water.
  { id: "flammables", name: "Flammables and reactive metals", cx: -10.4, cz: -5.7, w: 1.6, d: 0.55, h: 1.8, face: "+z", color: "#f2c230", shelves: 3, categories: ["F Solvents", "H Reducing agents"] },
  { id: "oxidisers", name: "Oxidisers", cx: -13.7, cz: -3.2, w: 0.55, d: 1.8, h: 1.9, face: "+x", color: "#c7792e", shelves: 3, categories: ["G Oxidisers"] },
  { id: "general", name: "Salts, bases and standards", cx: -13.7, cz: -0.6, w: 0.55, d: 2.4, h: 1.9, face: "+x", color: "#8b9aa6", shelves: 4, categories: ["B Bases and alkalis", "C Salts", "K Standards", "L Distilled and deionised water"] },
  { id: "indicators", name: "Indicators and test reagents", cx: -11.0, cz: -2.2, w: 0.55, d: 2.6, h: 1.6, face: "+x", color: "#7f8c99", shelves: 3, categories: ["D Indicators", "E Organic", "J Test reagents", "M Other"] },
];

/** Equipment store cupboards (glass-fronted), one per apparatus category. */
export const STORE_UNITS: StorageUnit[] = [
  { id: "volumetric", name: "Titration & volumetric", cx: 10.0, cz: -5.7, w: 2.6, d: 0.55, h: 2.0, face: "+z", color: "#dfe7ee", shelves: 3, categories: ["volumetric"] },
  { id: "heating", name: "Heating & measuring", cx: 13.7, cz: -3.6, w: 0.55, d: 2.4, h: 2.0, face: "-x", color: "#dfe7ee", shelves: 3, categories: ["heating"] },
  { id: "instruments", name: "Instruments", cx: 13.7, cz: -0.6, w: 0.55, d: 2.4, h: 2.0, face: "-x", color: "#dfe7ee", shelves: 3, categories: ["instruments"] },
  { id: "separation", name: "Separation & organic", cx: 11.0, cz: 1.7, w: 2.6, d: 0.55, h: 2.0, face: "-z", color: "#dfe7ee", shelves: 3, categories: ["separation"] },
];

/**
 * Instrument room stations (Phase 3). Each stands on a counter (or the floor) against a wall;
 * `face` is the side the learner stands on. Positions in metres.
 */
export interface Station {
  id: string;
  cx: number;
  cz: number;
  w: number;
  d: number;
  face: "+x" | "-x" | "+z" | "-z";
  /** Floor-standing instruments have no counter under them. */
  floor?: boolean;
}

export const STATIONS: Station[] = [
  // Back wall (z = 14), facing into the room
  { id: "clinchem", cx: -5.6, cz: 13.55, w: 1.5, d: 0.8, face: "-z" },
  { id: "haem", cx: -3.4, cz: 13.55, w: 1.4, d: 0.8, face: "-z" },
  { id: "bloodgas", cx: -1.2, cz: 13.55, w: 1.2, d: 0.8, face: "-z" },
  { id: "massspec", cx: 1.6, cz: 13.5, w: 1.8, d: 0.9, face: "-z", floor: true },
  { id: "hplc", cx: 4.2, cz: 13.55, w: 1.5, d: 0.8, face: "-z" },
  // Left wall (x = −8)
  { id: "centrifuge", cx: -7.55, cz: 7.6, w: 0.8, d: 1.3, face: "+x" },
  { id: "incubator", cx: -7.5, cz: 9.4, w: 0.9, d: 1.1, face: "+x", floor: true },
  { id: "autoclave", cx: -7.45, cz: 11.0, w: 1.0, d: 1.1, face: "+x", floor: true },
  { id: "cellcounter", cx: -7.55, cz: 12.5, w: 0.8, d: 1.1, face: "+x" },
  // Right wall (x = 8)
  { id: "platereader", cx: 7.55, cz: 7.6, w: 0.8, d: 1.3, face: "-x" },
  { id: "pcr", cx: 7.55, cz: 9.2, w: 0.8, d: 1.3, face: "-x" },
  { id: "liquidhandler", cx: 7.5, cz: 10.9, w: 0.9, d: 1.6, face: "-x" },
  { id: "flowcyto", cx: 7.55, cz: 12.6, w: 0.8, d: 1.3, face: "-x" },
  // Centre island
  { id: "cryostat", cx: -1.6, cz: 10.0, w: 1.0, d: 0.8, face: "-z", floor: true },
  { id: "microscope", cx: 1.6, cz: 10.0, w: 1.3, d: 0.8, face: "-z" },
];

/** Where to stand to use a station (in front of its open side) and which way to look. */
export function stationStand(s: Station): { x: number; z: number; yaw: number } {
  const gap = 0.75;
  switch (s.face) {
    // yaw 0 looks towards −z, so to look at a station on the +z side you face yaw π.
    case "-z":
      return { x: s.cx, z: s.cz - s.d / 2 - gap, yaw: Math.PI };
    case "+z":
      return { x: s.cx, z: s.cz + s.d / 2 + gap, yaw: 0 };
    case "+x":
      return { x: s.cx + s.w / 2 + gap, z: s.cz, yaw: Math.PI / 2 };
    case "-x":
      return { x: s.cx - s.w / 2 - gap, z: s.cz, yaw: -Math.PI / 2 };
  }
}

/** Tap-to-go spots: where the camera glides to, and which way it looks (yaw, radians; 0 = facing −z). */
export interface Spot {
  id: string;
  label: string;
  x: number;
  z: number;
  yaw: number;
  room: RoomId;
}

export const SPOTS: Spot[] = [
  { id: "bench", label: "My bench", x: 0, z: -4.2, yaw: 0, room: "lab" },
  { id: "lab", label: "Lab centre", x: 0, z: 0.5, yaw: 0, room: "lab" },
  { id: "safety", label: "Safety station", x: -6, z: -4.3, yaw: 0, room: "lab" },
  { id: "fume", label: "Fume cupboards", x: 5, z: -4.2, yaw: 0, room: "lab" },
  { id: "stockroom", label: "Stockroom", x: -9.0, z: 0.9, yaw: 0.85, room: "stockroom" },
  { id: "store", label: "Equipment store", x: 9.0, z: 0.9, yaw: -0.85, room: "store" },
  { id: "instruments", label: "Instrument room", x: 0, z: 7.4, yaw: 0.0 + Math.PI, room: "instruments" },
];

/** Every collider in the building. */
export function colliders(): Rect[] {
  const out: Rect[] = [];
  const doorGaps = (axis: "x" | "z", at: number) =>
    DOORS.filter((d) => d.open && d.axis === axis && d.at === at).map((d) => [d.from, d.to] as [number, number]);
  // Main lab
  out.push(...wall("x", -6, -8, 8), ...wall("x", 6, -8, 8, doorGaps("x", 6)));
  out.push(...wall("z", -8, -6, 6, doorGaps("z", -8)), ...wall("z", 8, -6, 6, doorGaps("z", 8)));
  // Stockroom and store shells
  out.push(...wall("x", -6, -14, -8), ...wall("x", 2, -14, -8), ...wall("z", -14, -6, 2));
  out.push(...wall("x", -6, 8, 14), ...wall("x", 2, 8, 14), ...wall("z", 14, -6, 2));
  // Instrument room shell (its door is in the main lab's z = 6 wall)
  out.push(...wall("x", 14, -8, 8), ...wall("z", -8, 6, 14), ...wall("z", 8, 6, 14));
  for (const st of STATIONS) out.push(rect(st.cx, st.cz, st.w, st.d));
  // Furniture
  out.push(rect(MY_BENCH.cx, MY_BENCH.cz, MY_BENCH.w, MY_BENCH.d));
  for (const b of [...ISLANDS, ...FUME_CUPBOARDS, ...DESKS]) out.push(rect(b.cx, b.cz, b.w, b.d));
  for (const p of PERIMETER) out.push({ minX: p.x0, maxX: p.x1, minZ: p.z0, maxZ: p.z1 });
  for (const u of [...STOCK_UNITS, ...STORE_UNITS]) out.push(rect(u.cx, u.cz, u.w, u.d));
  out.push(rect(SAFETY.shower.x, SAFETY.shower.z, 0.9, 0.9));
  // Held-open door leaves
  out.push(...doorLeaves());
  return out;
}

export function roomAt(x: number, z: number): Room | undefined {
  return ROOMS.find((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
}

/** Where on a storage unit's face slot `i` of `n` on shelf `s` sits (world coords, metres). */
export function unitSlot(u: StorageUnit, shelf: number, i: number, n: number): { x: number; y: number; z: number } {
  const along = u.face === "+z" || u.face === "-z" ? u.w : u.d;
  const t = (i + 0.5) / n - 0.5;
  const y = 0.25 + (shelf * (u.h - 0.55)) / Math.max(1, u.shelves - 1);
  const inset = 0.05;
  switch (u.face) {
    case "+z":
      return { x: u.cx + t * (along - 0.2), y, z: u.cz + inset };
    case "-z":
      return { x: u.cx + t * (along - 0.2), y, z: u.cz - inset };
    case "+x":
      return { x: u.cx + inset, y, z: u.cz + t * (along - 0.2) };
    case "-x":
      return { x: u.cx - inset, y, z: u.cz + t * (along - 0.2) };
  }
}
