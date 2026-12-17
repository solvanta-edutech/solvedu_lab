/**
 * Stage 4B: the fixed storage furniture at each island workstation, built from the same storage
 * layout the placement layer uses (storage.ts), so what the learner sees and what Tidy Bench uses
 * always agree:
 *   - a glassware tray (white polymer, stainless rim, teal edge) on the back strip;
 *   - a worktop reagent tray (grey polymer with dividers) beside the sink;
 *   - thin teal corner marks round the clear experiment zone, like tape on a real bench.
 * The two-tier reagent shelf is part of the island's service spine (furniture.ts). Merged per
 * material: a few draw calls for the whole lab.
 */
import * as THREE from "three";
import { Batch } from "./architecture";
import { BENCH_SCALE, BENCH_TOP } from "./layout";
import { storageLayout } from "./storage";
import { buildWorkstations, localToWorld, type Rect, type WorkstationDef } from "./workstations";

type K = "tray" | "trayGrey" | "rim" | "teal";
const S = BENCH_SCALE;

/** An axis-aligned (in the bench's local frame) low tray: a floor and four rim walls. */
function tray(b: Batch<K>, ws: WorkstationDef, r: Rect, floor: K, wall: K, front: K, dividers = 0) {
  const h = 0.012; // rim height (m)
  const t = 0.004; // wall thickness (m)
  const y0 = BENCH_TOP;
  // world corners of the rectangle
  const w = (x: number, z: number) => localToWorld(ws, { x, z });
  const a = w(r.minX, r.minZ);
  const c = w(r.maxX, r.maxZ);
  const x0 = Math.min(a.x, c.x);
  const x1 = Math.max(a.x, c.x);
  const z0 = Math.min(a.z, c.z);
  const z1 = Math.max(a.z, c.z);
  b.box(floor, x0, y0, z0, x1, y0 + 0.0025, z1);
  // the wall nearest the learner gets the accent colour
  const learnerAtHighZ = localToWorld(ws, { x: 0, z: 1 }).z > localToWorld(ws, { x: 0, z: 0 }).z;
  b.box(learnerAtHighZ ? front : wall, x0, y0, z1 - t, x1, y0 + h, z1);
  b.box(learnerAtHighZ ? wall : front, x0, y0, z0, x1, y0 + h, z0 + t);
  b.box(wall, x0, y0, z0, x0 + t, y0 + h, z1);
  b.box(wall, x1 - t, y0, z0, x1, y0 + h, z1);
  for (let i = 1; i <= dividers; i++) {
    const x = x0 + ((x1 - x0) * i) / (dividers + 1);
    b.box(wall, x - t / 2, y0, z0, x + t / 2, y0 + h * 0.7, z1);
  }
}

/** L-shaped tape marks at the corners of a zone (2 mm above the worktop). */
function cornerMarks(b: Batch<K>, ws: WorkstationDef, r: Rect) {
  const len = 0.06 / S;
  const wid = 0.006 / S;
  const y = BENCH_TOP + 0.0006;
  const seg = (lx0: number, lz0: number, lx1: number, lz1: number) => {
    const a = localToWorld(ws, { x: lx0, z: lz0 });
    const c = localToWorld(ws, { x: lx1, z: lz1 });
    b.box("teal", Math.min(a.x, c.x), y, Math.min(a.z, c.z), Math.max(a.x, c.x), y + 0.0008, Math.max(a.z, c.z));
  };
  for (const [cx, sx] of [
    [r.minX, 1],
    [r.maxX, -1],
  ] as const)
    for (const [cz, sz] of [
      [r.minZ, 1],
      [r.maxZ, -1],
    ] as const) {
      seg(cx, cz, cx + sx * len, cz + sz * wid);
      seg(cx, cz, cx + sx * wid, cz + sz * len);
    }
}

export function buildStorageFurniture(): THREE.Group {
  const g = new THREE.Group();
  g.name = "storage-furniture";
  const b = new Batch<K>();
  for (const ws of buildWorkstations()) {
    const lay = storageLayout(ws);
    if (!lay) continue;
    tray(b, ws, lay.glassTray, "tray", "rim", "teal");
    const pts = lay.reagentTray;
    if (pts.length) {
      const pad = 0.24;
      tray(
        b,
        ws,
        { minX: Math.min(...pts.map((p) => p.x)) - pad, maxX: Math.max(...pts.map((p) => p.x)) + pad, minZ: Math.min(...pts.map((p) => p.z)) - pad, maxZ: Math.max(...pts.map((p) => p.z)) + pad },
        "trayGrey",
        "trayGrey",
        "teal",
        pts.length - 1,
      );
    }
    cornerMarks(b, ws, lay.zones.experiment);
  }
  b.build(
    {
      tray: new THREE.MeshStandardMaterial({ color: "#eef1f3", roughness: 0.4 }),
      trayGrey: new THREE.MeshStandardMaterial({ color: "#c9d0d5", roughness: 0.45 }),
      rim: new THREE.MeshStandardMaterial({ color: "#c3cad0", roughness: 0.3, metalness: 0.7 }),
      teal: new THREE.MeshStandardMaterial({ color: "#2a9d8f", roughness: 0.5 }),
    },
    g,
    "storage",
  );
  return g;
}
