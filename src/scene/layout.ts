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
 *              └──────────door────────────┘  z = 6  → Instrument room (Phase 3)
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
];

/** Doors (gap in a wall). The instrument-room door is closed until Phase 3. */
export const DOORS = [
  { id: "to-stockroom", axis: "z" as const, at: -8, from: -0.8, to: 0.6, sign: "STOCKROOM", open: true },
  { id: "to-store", axis: "z" as const, at: 8, from: -0.8, to: 0.6, sign: "EQUIPMENT STORE", open: true },
  { id: "to-instruments", axis: "x" as const, at: 6, from: -0.8, to: 0.8, sign: "INSTRUMENT ROOM · opens in Phase 3", open: false },
];

/** Your bench: the detailed bench scene sits on it (its origin is the bench-top centre). */
export const MY_BENCH = { cx: 0, cz: -5.525, w: 1.8, d: 0.85 };
export const BENCH_ORIGIN = { x: 0, y: BENCH_TOP, z: -5.5 };
/** The bench scene is drawn at 1 unit = 0.25 m. */
export const BENCH_SCALE = 0.25;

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
  exit: { x: 0, z: 5.94 },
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
  { id: "flammables", name: "Flammables cabinet", cx: -10.4, cz: -5.7, w: 1.6, d: 0.55, h: 1.8, face: "+z", color: "#f2c230", shelves: 3, categories: ["F Solvents"] },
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
  // Furniture
  out.push(rect(MY_BENCH.cx, MY_BENCH.cz, MY_BENCH.w, MY_BENCH.d));
  for (const b of [...ISLANDS, ...FUME_CUPBOARDS, ...DESKS]) out.push(rect(b.cx, b.cz, b.w, b.d));
  for (const u of [...STOCK_UNITS, ...STORE_UNITS]) out.push(rect(u.cx, u.cz, u.w, u.d));
  out.push(rect(SAFETY.shower.x, SAFETY.shower.z, 0.9, 0.9));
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
