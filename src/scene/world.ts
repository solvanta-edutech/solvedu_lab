/**
 * The walkable EduLabs building (1 unit = 1 m): main lab, stockroom and equipment store.
 * Builds meshes only; the floor plan lives in layout.ts. Objects the learner can tap carry
 * userData: info (safety kit), stockId (a bottle in the stockroom), apparatusId (an item
 * in the equipment store), myBench, or floor.
 */
import * as THREE from "three";
import type { Item } from "../engine/types";
import apparatusJson from "../data/apparatus.json";
import { assetUrl, recordFor } from "../data/inventory";
import { makeApparatus, setScreenText } from "./apparatus-models";
import { makeInstrument } from "./instrument-models";
import { ANALYSERS } from "../features/analysers";
import {
  BENCH_TOP,
  CEILING,
  DESKS,
  DOORS,
  FUME_CUPBOARDS,
  ISLANDS,
  MY_BENCH,
  ROOMS,
  STATIONS,
  stationStand,
  SAFETY,
  STOCK_UNITS,
  STORE_UNITS,
  unitSlot,
  type StorageUnit,
} from "./layout";

export type InfoKey = "eyewash" | "extinguisher" | "blanket" | "firstaid" | "exit" | "fume" | "notebook" | "shower" | "spatula" | "forceps" | "splints" | "marker" | "waste" | "shards" | "aircon" | "weather";

export interface Apparatus {
  id: string;
  name: string;
  category: string;
  model: string;
  size?: number;
  status: "works" | "phase2";
  instrument?: string;
  use: string;
  safety: string;
}
export const APPARATUS = apparatusJson.items as Apparatus[];
export const APPARATUS_CATEGORIES = apparatusJson.categories;

/** The side bench beside yours, where collected apparatus is set out. */
/** Collected items that are set up on your own bench (titration rig, beaker, heating kit), not the side bench. */
export const RIG_ITEMS = new Set(["beaker250", "burette", "conical", "tile", "hotplate", "tripod", "waterbath"]);

export const SIDE_BENCH = { cx: 1.7, cz: -5.525, w: 1.5, d: 0.85 };

/** Bench footprint (width along the bench, metres) of each model, for laying out the side bench. */
const FOOTPRINT: Record<string, number> = { beaker: 0.1, pipette: 0.52, burette: 0.24, hotplate: 0.24, waterbath: 0.4, balance: 0.24, distillation: 0.38, testtubes: 0.24, centrifuge: 0.28, thermometer: 0.32, phmeter: 0.26, meter: 0.26, colorimeter: 0.22, tile: 0.18, sepfunnel: 0.14 };
const footprint = (model: string) => FOOTPRINT[model] ?? 0.14;

const mat = (color: string, o: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o });

function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y, z);
  return b;
}

function textTexture(text: string, bg: string, fg: string, w = 512, h = 128, font = 0.42) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d")!;
  x.fillStyle = bg;
  x.fillRect(0, 0, w, h);
  x.fillStyle = fg;
  x.font = `bold ${Math.round(h * font)}px system-ui, sans-serif`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, w / 2, h / 2 + 2, w - 20);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function sign(text: string, w: number, h: number, bg = "#1f3b57", fg = "#ffffff") {
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: textTexture(text, bg, fg, Math.round(512 * Math.max(1, w / h / 4)), 128) }),
  );
}

/** Rotation (about y) that makes a plane face out of a unit's open side. */
function faceYaw(face: StorageUnit["face"]) {
  return { "+z": 0, "-z": Math.PI, "+x": Math.PI / 2, "-x": -Math.PI / 2 }[face];
}

export class World {
  readonly group = new THREE.Group();
  /** Everything the learner can tap while walking. */
  readonly targets: THREE.Object3D[] = [];
  readonly infoObjs: THREE.Object3D[] = [];
  readonly floor: THREE.Mesh[] = [];
  readonly stockBottles = new Map<string, THREE.Group>();
  readonly apparatus = new Map<string, THREE.Group>();
  /** Where each stock bottle / apparatus lives, and the point to stand to reach it. */
  readonly approach = new Map<string, { x: number; z: number; yaw: number }>();
  private labelsLoaded = false;
  private sideBenchUsed: string[] = [];
  private onBench = new Map<string, THREE.Group>();

  constructor(private items: Item[]) {
    this.buildShell();
    this.buildMainLab();
    this.buildSafety();
    this.buildStockroom();
    this.buildStore();
    this.buildInstrumentRoom();
  }

  // ------------------------------------------------------------------ rooms
  private buildShell() {
    const ceilMat = new THREE.MeshBasicMaterial({ color: "#eef1f3" });
    const lightMat = new THREE.MeshBasicMaterial({ color: "#fffdf3" });
    for (const r of ROOMS) {
      const w = r.maxX - r.minX;
      const d = r.maxZ - r.minZ;
      const f = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat(r.floor, { roughness: 0.9 }));
      f.rotation.x = -Math.PI / 2;
      f.position.set((r.minX + r.maxX) / 2, 0, (r.minZ + r.maxZ) / 2);
      f.userData.floor = r.id;
      this.floor.push(f);
      const c = new THREE.Mesh(new THREE.PlaneGeometry(w, d), ceilMat);
      c.rotation.x = Math.PI / 2;
      c.position.set(f.position.x, CEILING, f.position.z);
      this.group.add(f, c);
      // Ceiling light panels on a 2.4 m grid
      for (let x = r.minX + 1.6; x < r.maxX - 0.5; x += 2.4) {
        for (let z = r.minZ + 1.6; z < r.maxZ - 0.5; z += 2.4) {
          const p = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), lightMat);
          p.rotation.x = Math.PI / 2;
          p.position.set(x, CEILING - 0.01, z);
          this.group.add(p);
        }
      }
    }
    // Walls: built as solid slabs from the same plan as the colliders, with lintels over doors.
    const wallMat = (c: string) => mat(c, { roughness: 0.95, emissive: c, emissiveIntensity: 0.25 });
    const W = (axis: "x" | "z", at: number, from: number, to: number, color: string) => {
      const gaps = DOORS.filter((d) => d.axis === axis && d.at === at).map((d) => [d.from, d.to] as [number, number]);
      let start = from;
      const pieces: [number, number][] = [];
      for (const [g0, g1] of [...gaps.sort((a, b) => a[0] - b[0]), [to, to] as [number, number]]) {
        if (g0 > start) pieces.push([start, g0]);
        start = Math.max(start, g1);
      }
      for (const [a, b] of pieces) {
        const len = b - a;
        const m = axis === "x" ? box(len, CEILING, 0.12, wallMat(color), (a + b) / 2, CEILING / 2, at) : box(0.12, CEILING, len, wallMat(color), at, CEILING / 2, (a + b) / 2);
        this.group.add(m);
      }
      for (const [g0, g1] of gaps) {
        const len = g1 - g0;
        const lintel = axis === "x" ? box(len, CEILING - 2.1, 0.12, wallMat(color), (g0 + g1) / 2, (CEILING + 2.1) / 2, at) : box(0.12, CEILING - 2.1, len, wallMat(color), at, (CEILING + 2.1) / 2, (g0 + g1) / 2);
        this.group.add(lintel);
      }
    };
    W("x", -6, -14, 14, "#f2f4f6");
    W("x", 6, -8, 8, "#f2f4f6");
    W("x", 2, -14, -8, "#eef0ea");
    W("x", 2, 8, 14, "#eef2f6");
    W("z", -14, -6, 2, "#eef0ea");
    W("z", 14, -6, 2, "#eef2f6");
    W("z", -8, -6, 6, "#f2f4f6");
    W("z", 8, -6, 6, "#f2f4f6");
    // Instrument room (Phase 3)
    W("x", 14, -8, 8, "#f4f7f9");
    W("z", -8, 6, 14, "#f4f7f9");
    W("z", 8, 6, 14, "#f4f7f9");
    // Floor strip of the main-lab outer walls between z 2 and 6 (outside the side rooms): windows
    for (const x of [-8.07, 8.07]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.4), new THREE.MeshBasicMaterial({ color: "#bfe1ff" }));
      win.position.set(x, 1.7, 4);
      win.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      win.position.x = x < 0 ? -7.93 : 7.93;
      this.group.add(win);
    }

    // Door signs and frames
    for (const d of DOORS) {
      const mid = (d.from + d.to) / 2;
      const s = sign(d.sign, d.open ? 1.6 : 2.6, 0.32, d.open ? "#1f3b57" : "#6b7680");
      if (d.axis === "z") {
        s.position.set(d.at + (d.at < 0 ? 0.07 : -0.07), 2.35, mid);
        s.rotation.y = d.at < 0 ? Math.PI / 2 : -Math.PI / 2;
      } else {
        s.position.set(mid, 2.35, d.at - 0.07);
        s.rotation.y = Math.PI;
      }
      this.group.add(s);
      if (!d.open) {
        // Closed double door (Phase 3)
        const door = box(d.to - d.from, 2.1, 0.06, mat("#9fb2c2"), mid, 1.05, d.at);
        const line = box(0.02, 2.1, 0.07, mat("#5d6d7a"), mid, 1.05, d.at);
        this.group.add(door, line);
      }
    }
  }

  // ------------------------------------------------------------------ instrument room (Phase 3)
  /** The instrument models, by station id, so a run can update their screens. */
  readonly instruments = new Map<string, THREE.Group>();

  private buildInstrumentRoom() {
    const counterTop = mat("#e4e8ec", { roughness: 0.4 });
    const counterBody = mat("#c7cfd6", { roughness: 0.8 });
    const yawOf = (face: string) => ({ "-z": Math.PI, "+z": 0, "+x": Math.PI / 2, "-x": -Math.PI / 2 })[face] ?? 0;
    const banner = sign("CLINICAL & ANALYTICAL INSTRUMENT ROOM · teaching simulations", 4.2, 0.3, "#1f3b57");
    banner.position.set(0, 2.55, 13.93);
    banner.rotation.y = Math.PI;
    this.group.add(banner);
    for (const st of STATIONS) {
      const info = ANALYSERS.find((a) => a.id === st.id);
      const base = st.floor ? 0 : BENCH_TOP;
      if (!st.floor) {
        this.group.add(box(st.w, BENCH_TOP - 0.04, st.d, counterBody, st.cx, (BENCH_TOP - 0.04) / 2, st.cz));
        this.group.add(box(st.w + 0.04, 0.04, st.d + 0.04, counterTop, st.cx, BENCH_TOP - 0.02, st.cz));
      }
      const model = makeInstrument(st.id);
      model.position.set(st.cx, base, st.cz);
      model.rotation.y = yawOf(st.face);
      model.userData.analyser = st.id;
      // Generous hit box for looking at / tapping the station
      const bb = new THREE.Box3().setFromObject(model);
      const size = bb.getSize(new THREE.Vector3());
      const hit = new THREE.Mesh(new THREE.BoxGeometry(size.x + 0.1, size.y + 0.1, size.z + 0.1), new THREE.MeshBasicMaterial({ visible: false }));
      bb.getCenter(hit.position);
      hit.userData.analyser = st.id;
      this.group.add(model, hit);
      this.targets.push(hit);
      this.instruments.set(st.id, model);
      // Name plate above the station
      const plate = sign(info?.plate ?? st.id, 1.1, 0.2, "#2f7fe0");
      const stand = stationStand(st);
      const back = { "-z": [0, 0.42], "+z": [0, -0.42], "+x": [-0.42, 0], "-x": [0.42, 0] }[st.face]!;
      plate.position.set(st.cx + back[0], (st.floor ? 1.75 : 2.0), st.cz + back[1]);
      plate.rotation.y = Math.atan2(stand.x - st.cx, stand.z - st.cz);
      this.group.add(plate);
      this.approach.set(`analyser:${st.id}`, stand);
    }
  }

  /** Show text on an instrument's display (e.g. progress during a simulated run). */
  setInstrumentScreen(id: string, text: string) {
    const g = this.instruments.get(id);
    if (g) setScreenText(g, text);
  }

  // ------------------------------------------------------------------ main lab
  private buildMainLab() {
    const top = mat("#2f3b44", { roughness: 0.5 });
    const timber = mat("#b98a5a", { roughness: 0.85 });
    const cabinetBody = (cx: number, cz: number, w: number, d: number) => {
      this.group.add(box(w - 0.04, BENCH_TOP - 0.08, d - 0.06, timber, cx, (BENCH_TOP - 0.08) / 2, cz));
      for (let k = 1; k < Math.round(w / 0.6); k++) {
        const x = cx - w / 2 + (k * w) / Math.round(w / 0.6);
        this.group.add(box(0.01, BENCH_TOP - 0.2, 0.01, mat("#8c6238"), x, (BENCH_TOP - 0.08) / 2, cz + d / 2 - 0.025));
      }
    };
    // Your bench: the detailed bench scene sits on this body (its own top slab is part of the bench scene).
    cabinetBody(MY_BENCH.cx, MY_BENCH.cz, MY_BENCH.w, MY_BENCH.d);
    const mine = sign("YOUR BENCH", 0.9, 0.18, "#2f7fe0");
    mine.position.set(MY_BENCH.cx, 2.0, -5.93);
    this.group.add(mine);
    // Hit box so the bench can be tapped from across the room
    const benchHit = box(MY_BENCH.w, BENCH_TOP, MY_BENCH.d, new THREE.MeshBasicMaterial({ visible: false }), MY_BENCH.cx, BENCH_TOP / 2, MY_BENCH.cz);
    benchHit.userData.myBench = true;
    this.targets.push(benchHit);
    this.group.add(benchHit);

    // Side bench for collected apparatus
    cabinetBody(SIDE_BENCH.cx, SIDE_BENCH.cz, SIDE_BENCH.w, SIDE_BENCH.d);
    this.group.add(box(SIDE_BENCH.w, 0.04, SIDE_BENCH.d, top, SIDE_BENCH.cx, BENCH_TOP - 0.02, SIDE_BENCH.cz));
    const sideSign = sign("APPARATUS", 0.7, 0.14, "#5b6b78");
    sideSign.position.set(SIDE_BENCH.cx, 1.6, -5.93);
    this.group.add(sideSign);

    // Student island benches with sinks, gas taps and reagent shelves
    for (const b of ISLANDS) {
      cabinetBody(b.cx, b.cz, b.w, b.d);
      this.group.add(box(b.w, 0.04, b.d, top, b.cx, BENCH_TOP - 0.02, b.cz));
      const sink = box(0.45, 0.02, 0.35, mat("#c9d1d8", { metalness: 0.5, roughness: 0.3 }), b.cx, BENCH_TOP + 0.005, b.cz);
      const tap = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.012, 6, 12, Math.PI), mat("#b4bcc3", { metalness: 0.7, roughness: 0.3 }));
      tap.position.set(b.cx, BENCH_TOP + 0.02, b.cz - 0.12);
      const rack = box(b.w - 0.2, 0.03, 0.22, mat("#c8a77e"), b.cx, BENCH_TOP + 0.38, b.cz);
      this.group.add(sink, tap, rack);
      for (const x of [-1.2, 1.2]) {
        this.group.add(box(0.03, 0.38, 0.03, mat("#8a9aa8"), b.cx + x, BENCH_TOP + 0.19, b.cz));
        // gas tap (orange handle)
        this.group.add(box(0.05, 0.06, 0.05, mat("#e67e22"), b.cx + x * 0.7, BENCH_TOP + 0.03, b.cz + 0.15));
        // a few bottles on the reagent rack
        for (let k = 0; k < 3; k++) {
          const bt = box(0.06, 0.14, 0.06, mat(["#cde4f7", "#f7e2c8", "#e6f2d8"][k], { transparent: true, opacity: 0.85 }), b.cx + x * 0.6 + (k - 1) * 0.12, BENCH_TOP + 0.47, b.cz);
          this.group.add(bt);
        }
      }
      // stools
      for (const dx of [-1, 0, 1]) {
        for (const side of [-1, 1]) {
          const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 14), mat("#4a5a68"));
          stool.position.set(b.cx + dx * 0.95, 0.65, b.cz + side * (b.d / 2 + 0.35));
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.63, 8), mat("#8a9aa8", { metalness: 0.5 }));
          leg.position.set(stool.position.x, 0.315, stool.position.z);
          this.group.add(stool, leg);
        }
      }
    }

    // Fume cupboards along the back wall
    for (const f of FUME_CUPBOARDS) {
      const g = new THREE.Group();
      g.position.set(f.cx, 0, f.cz);
      g.add(box(f.w, BENCH_TOP, f.d, mat("#dfe3e6"), 0, BENCH_TOP / 2, 0));
      g.add(box(f.w, 1.4, 0.05, mat("#e8ecef"), 0, BENCH_TOP + 0.7, -f.d / 2 + 0.03));
      for (const sx of [-1, 1]) g.add(box(0.05, 1.4, f.d, mat("#e8ecef"), sx * (f.w / 2 - 0.025), BENCH_TOP + 0.7, 0));
      g.add(box(f.w, 0.35, f.d, mat("#dfe3e6"), 0, BENCH_TOP + 1.57, 0));
      const sash = box(f.w - 0.1, 0.7, 0.02, new THREE.MeshStandardMaterial({ color: "#cfe8ff", transparent: true, opacity: 0.25, depthWrite: false }), 0, BENCH_TOP + 0.85, f.d / 2 - 0.03);
      g.add(sash);
      const s = sign("FUME CUPBOARD", 0.9, 0.16, "#2d3e4c");
      s.position.set(0, BENCH_TOP + 1.57, f.d / 2 + 0.01);
      g.add(s);
      g.userData.info = "fume";
      this.infoObjs.push(g);
      this.targets.push(g);
      this.group.add(g);
    }

    // Write-up desks along the front wall
    for (const d of DESKS) {
      this.group.add(box(d.w, 0.04, d.d, mat("#c9a272"), d.cx, 0.74, d.cz));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.group.add(box(0.04, 0.72, 0.04, mat("#6b7680"), d.cx + sx * (d.w / 2 - 0.05), 0.36, d.cz + sz * (d.d / 2 - 0.05)));
    }
    const nb = new THREE.Group();
    nb.add(box(0.42, 0.012, 0.3, mat("#f8f6ef"), 0, 0.766, 0));
    nb.add(box(0.02, 0.014, 0.3, mat("#2f7fe0"), 0, 0.768, 0));
    nb.position.set(-4, 0, 5.5);
    nb.userData.info = "notebook";
    this.infoObjs.push(nb);
    this.targets.push(nb);
    this.group.add(nb);
    const wz = sign("WRITE-UP ZONE · no chemicals", 1.8, 0.22, "#4f6d4a");
    wz.position.set(0, 2.2, 5.93);
    wz.rotation.y = Math.PI;
    this.group.add(wz);

    // A whiteboard and a periodic-table poster on the side walls
    const wb = box(0.04, 1.1, 2.4, mat("#ffffff", { roughness: 0.3 }), 7.92, 1.6, 3.6);
    const pt = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.0), new THREE.MeshBasicMaterial({ map: textTexture("Periodic Table of the Elements", "#e9f2fb", "#1f3b57", 512, 256, 0.12) }));
    pt.position.set(-7.93, 1.7, 3.8);
    pt.rotation.y = Math.PI / 2;
    this.group.add(wb, pt);
  }

  private buildSafety() {
    const add = (o: THREE.Object3D, key: InfoKey) => {
      o.userData.info = key;
      this.infoObjs.push(o);
      this.targets.push(o);
      this.group.add(o);
    };
    // Eyewash station (wall-mounted bowl, green sign)
    const eye = new THREE.Group();
    eye.add(box(0.4, 0.12, 0.25, mat("#e6e9ec"), 0, 1.0, 0));
    eye.add(box(0.06, 1.0, 0.06, mat("#2e9a4a"), 0, 0.5, -0.06));
    const es = sign("EYE WASH", 0.4, 0.12, "#1e8a3c");
    es.position.set(0, 1.5, 0.0);
    eye.add(es);
    eye.position.set(SAFETY.eyewash.x, 0, SAFETY.eyewash.z);
    add(eye, "eyewash");
    // Safety shower
    const sh = new THREE.Group();
    sh.add(box(0.06, 2.3, 0.06, mat("#2e9a4a"), 0, 1.15, -0.4));
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.1, 0.08, 16), mat("#2e9a4a"));
    head.position.set(0, 2.3, -0.1);
    const pull = box(0.02, 0.5, 0.02, mat("#2e9a4a"), 0.15, 1.9, -0.1);
    const ss = sign("SAFETY SHOWER", 0.6, 0.13, "#1e8a3c");
    ss.position.set(0, 2.55, -0.38);
    sh.add(head, pull, ss);
    sh.position.set(SAFETY.shower.x, 0, SAFETY.shower.z);
    add(sh, "shower");
    // Extinguisher (CO2, black band)
    const ext = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.55, 16), mat("#c0392b"));
    body.position.y = 0.6;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.081, 0.081, 0.08, 16), mat("#111"));
    band.position.y = 0.8;
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.16, 10), mat("#111"));
    horn.position.set(0.1, 0.8, 0);
    horn.rotation.z = Math.PI;
    const extSign = sign("CO₂ EXTINGUISHER", 0.36, 0.1, "#b3261e");
    extSign.position.set(0, 1.2, -0.04);
    ext.add(body, band, horn, box(0.12, 0.05, 0.06, mat("#555"), 0, 0.86, -0.07), extSign);
    ext.position.set(SAFETY.extinguisher.x, 0, SAFETY.extinguisher.z);
    add(ext, "extinguisher");
    // Fire blanket
    const bl = new THREE.Group();
    const blSign = sign("FIRE BLANKET", 0.28, 0.07, "#b3261e");
    blSign.position.set(0, 1.5, 0.042);
    bl.add(box(0.3, 0.32, 0.08, mat("#c0392b"), 0, 1.45, 0), box(0.24, 0.06, 0.02, mat("#ffffff"), 0, 1.36, 0.045), blSign);
    bl.position.set(SAFETY.blanket.x, 0, SAFETY.blanket.z + 0.04);
    add(bl, "blanket");
    // First aid box
    const fa = new THREE.Group();
    fa.add(box(0.36, 0.3, 0.12, mat("#2e9a4a"), 0, 1.45, 0));
    const faSign = sign("FIRST AID", 0.36, 0.08, "#1e8a3c");
    faSign.position.set(0, 1.66, 0.0);
    fa.add(box(0.06, 0.18, 0.01, mat("#ffffff"), 0, 1.45, 0.065), box(0.18, 0.06, 0.01, mat("#ffffff"), 0, 1.45, 0.065), faSign);
    fa.position.set(SAFETY.firstaid.x, 0, SAFETY.firstaid.z + 0.06);
    add(fa, "firstaid");
    // Exit sign over the main-lab front wall
    const ex = sign("🏃 EXIT", 0.6, 0.2, "#1e8a3c");
    ex.position.set(SAFETY.exit.x + 2.2, 2.6, SAFETY.exit.z - 0.01);
    ex.rotation.y = Math.PI;
    add(ex, "exit");
    // Main door (to the corridor), beside the closed instrument-room door
    this.group.add(box(1.0, 2.1, 0.06, mat("#c9a272"), 2.2, 1.05, 5.97));
  }

  // ------------------------------------------------------------------ stockroom
  private unitBody(u: StorageUnit, glassFront: boolean) {
    const g = new THREE.Group();
    g.position.set(u.cx, 0, u.cz);
    const along = u.face === "+z" || u.face === "-z" ? u.w : u.d;
    const depth = u.face === "+z" || u.face === "-z" ? u.d : u.w;
    // Build facing +z, then rotate to the unit's face.
    const inner = new THREE.Group();
    inner.rotation.y = faceYaw(u.face);
    const m = mat(u.color, { roughness: 0.6 });
    inner.add(box(along, u.h, 0.03, m, 0, u.h / 2, -depth / 2 + 0.015));
    for (const sx of [-1, 1]) inner.add(box(0.03, u.h, depth, m, (sx * along) / 2, u.h / 2, 0));
    inner.add(box(along, 0.03, depth, m, 0, u.h, 0));
    for (let s = 0; s < u.shelves; s++) {
      const y = 0.25 + (s * (u.h - 0.55)) / Math.max(1, u.shelves - 1);
      inner.add(box(along - 0.04, 0.02, depth - 0.04, mat("#e9ecef"), 0, y - 0.01, 0));
    }
    if (glassFront) {
      inner.add(box(along, u.h - 0.1, 0.01, new THREE.MeshStandardMaterial({ color: "#d9ecff", transparent: true, opacity: 0.12, depthWrite: false }), 0, u.h / 2, depth / 2));
    }
    const s = sign(u.name.toUpperCase(), Math.min(along, 1.6), 0.16, glassFront ? "#3b5568" : "#22313d");
    s.position.set(0, u.h + 0.12, depth / 2 - 0.02);
    inner.add(s);
    g.add(inner);
    this.group.add(g);
    return g;
  }

  /** Where to stand to reach a slot on a unit's face (1 m out, facing the unit). */
  private standPoint(u: StorageUnit, p: { x: number; z: number }) {
    const off = 0.9;
    switch (u.face) {
      case "+z":
        return { x: p.x, z: u.cz + u.d / 2 + off, yaw: 0 };
      case "-z":
        return { x: p.x, z: u.cz - u.d / 2 - off, yaw: Math.PI };
      case "+x":
        return { x: u.cx + u.w / 2 + off, z: p.z, yaw: Math.PI / 2 };
      case "-x":
        return { x: u.cx - u.w / 2 - off, z: p.z, yaw: -Math.PI / 2 };
    }
  }

  private buildStockroom() {
    const stock = this.items.filter((i) => i.shelf === "stock");
    const sign0 = sign("CHEMICAL STOCKROOM · authorised use · keep incompatibles apart", 3.6, 0.22, "#7a1f1f");
    sign0.position.set(-11, 2.5, 1.93);
    sign0.rotation.y = Math.PI;
    this.group.add(sign0);
    for (const u of STOCK_UNITS) {
      this.unitBody(u, false);
      const mine = stock.filter((i) => u.categories.includes(recordFor(i)?.category ?? ""));
      const perShelf = Math.max(2, Math.ceil(mine.length / u.shelves));
      mine.forEach((item, k) => {
        const shelf = u.shelves - 1 - Math.floor(k / perShelf); // fill from the top (eye level) down
        const p = unitSlot(u, Math.max(0, shelf), k % perShelf, perShelf);
        const b = this.stockBottle(item);
        b.position.set(p.x, p.y, p.z);
        b.rotation.y = faceYaw(u.face);
        b.userData.stockId = item.id;
        this.stockBottles.set(item.id, b);
        this.approach.set(item.id, this.standPoint(u, p));
        this.targets.push(b);
        this.group.add(b);
      });
    }
  }

  /**
   * A light stand-in bottle at the real container size (from the inventory record). Its GHS
   * label texture loads the first time you enter the stockroom; the detailed model loads
   * only when the bottle is taken to your bench.
   */
  private stockBottle(item: Item) {
    const rec = recordFor(item);
    const c = (rec?.container ?? {}) as {
      color?: string;
      transparency?: string;
      cap_color?: string;
      content_color?: string;
      dimensions_mm?: { body_diameter?: number; height_with_cap?: number; cap_height?: number; cap_diameter?: number };
    };
    const dim = c.dimensions_mm ?? {};
    const r = (dim.body_diameter ?? 70) / 2000;
    const capH = (dim.cap_height ?? 18) / 1000;
    const h = (dim.height_with_cap ?? 150) / 1000 - capH;
    const colour = (c.color ?? "").toLowerCase();
    const bodyColour = colour.includes("amber") ? "#8a5424" : colour.includes("white") ? "#f3f1ea" : colour.includes("blue") ? "#3d6fb6" : "#dbe9f3";
    const opaque = (c.transparency ?? "").toLowerCase().includes("opaque");
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, h, 18),
      mat(bodyColour, { transparent: !opaque, opacity: opaque ? 1 : 0.8, roughness: 0.3 }),
    );
    body.position.y = h / 2;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry((dim.cap_diameter ?? 30) / 2000, (dim.cap_diameter ?? 30) / 2000, capH, 14), mat(c.cap_color ?? "#1f2d3a"));
    cap.position.y = h + capH / 2;
    g.add(body, cap);
    if (!opaque && c.content_color) {
      const liquid = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r * 0.92, h * 0.7, 14), mat(c.content_color, { transparent: true, opacity: 0.7 }));
      liquid.position.y = h * 0.36;
      g.add(liquid);
    }
    // Front panel of the real label (u 0–0.5 of the label texture)
    const label = new THREE.Mesh(new THREE.PlaneGeometry(r * 1.75, h * 0.62), new THREE.MeshBasicMaterial({ color: "#fffdf6" }));
    label.position.set(0, h * 0.46, r + 0.0015);
    label.userData.labelFor = rec ? assetUrl(rec.label.texture) : null;
    g.add(label);
    g.userData.height = h + capH;
    return g;
  }

  /** Load the real label images once (only when the learner first walks into the stockroom). */
  loadStockLabels() {
    if (this.labelsLoaded) return;
    this.labelsLoaded = true;
    const tl = new THREE.TextureLoader();
    for (const b of this.stockBottles.values()) {
      b.traverse((o) => {
        const url = o.userData.labelFor as string | null | undefined;
        if (!url) return;
        tl.load(url, (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.repeat.set(0.5, 1); // front panel only
          const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial;
          m.map = tex;
          m.color.set("#ffffff");
          m.needsUpdate = true;
        });
      });
    }
  }

  setStockOnShelf(id: string, onShelf: boolean) {
    const b = this.stockBottles.get(id);
    if (b) b.visible = onShelf;
  }

  // ------------------------------------------------------------------ equipment store
  private buildStore() {
    const s0 = sign("EQUIPMENT STORE · return clean, dry apparatus", 3.0, 0.22, "#1f3b57");
    s0.position.set(11, 2.5, 1.93);
    s0.rotation.y = Math.PI;
    this.group.add(s0);
    for (const u of STORE_UNITS) {
      this.unitBody(u, true);
      const mine = APPARATUS.filter((a) => u.categories.includes(a.category));
      const perShelf = Math.ceil(mine.length / u.shelves);
      mine.forEach((a, k) => {
        const shelf = u.shelves - 1 - Math.floor(k / perShelf);
        const p = unitSlot(u, shelf, k % perShelf, perShelf);
        const m = makeApparatus(a.model, a.size);
        m.position.set(p.x, p.y, p.z);
        m.rotation.y = faceYaw(u.face);
        m.userData.apparatusId = a.id;
        // Generous invisible hit box so small items are easy to tap
        const hb = new THREE.Mesh(new THREE.BoxGeometry(0.22, Math.max(0.12, m.userData.height ?? 0.1), 0.2), new THREE.MeshBasicMaterial({ visible: false }));
        hb.position.y = Math.max(0.06, (m.userData.height ?? 0.1) / 2);
        m.add(hb);
        this.apparatus.set(a.id, m);
        this.approach.set(a.id, this.standPoint(u, p));
        this.targets.push(m);
        this.group.add(m);
      });
    }
  }

  /** Lay collected apparatus out in rows by real width (front row first). False if it does not fit. */
  private layoutSideBench(): boolean {
    const usable = SIDE_BENCH.w - 0.08;
    const rows = [SIDE_BENCH.cz + 0.18, SIDE_BENCH.cz - 0.18];
    let row = 0;
    let x = 0;
    for (const id of this.sideBenchUsed) {
      const m = this.onBench.get(id)!;
      const w = footprint(m.userData.model as string);
      if (x + w > usable) {
        row++;
        x = 0;
      }
      if (row >= rows.length) return false;
      m.position.set(SIDE_BENCH.cx - SIDE_BENCH.w / 2 + 0.04 + x + w / 2, BENCH_TOP, rows[row]);
      x += w + 0.02;
    }
    return true;
  }

  /** Move a collected item from the store to the side bench (or back). Returns false if the bench is full. */
  setApparatusOnBench(id: string, onBench: boolean): boolean {
    const store = this.apparatus.get(id);
    const a = APPARATUS.find((x) => x.id === id);
    if (!store || !a) return false;
    if (RIG_ITEMS.has(id)) {
      store.visible = !onBench;
      return true;
    }
    if (onBench) {
      if (this.onBench.has(id)) return true;
      const m = makeApparatus(a.model, a.size);
      m.userData.model = a.model;
      this.sideBenchUsed.push(id);
      this.onBench.set(id, m);
      if (!this.layoutSideBench()) {
        this.sideBenchUsed.pop();
        this.onBench.delete(id);
        this.layoutSideBench();
        return false;
      }
      m.userData.apparatusId = id;
      m.userData.onBench = true;
      this.targets.push(m);
      this.group.add(m);
      store.visible = false;
    } else {
      const m = this.onBench.get(id);
      if (m) {
        this.group.remove(m);
        this.targets.splice(this.targets.indexOf(m), 1);
        this.onBench.delete(id);
        this.sideBenchUsed = this.sideBenchUsed.filter((x) => x !== id);
        this.layoutSideBench(); // close the gap so the side bench stays tidy
      }
      store.visible = true;
    }
    return true;
  }
}
