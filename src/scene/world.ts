/**
 * The walkable EduLabs building (1 unit = 1 m): main lab, stockroom and equipment store.
 * Builds meshes only; the floor plan lives in layout.ts. Objects the learner can tap carry
 * userData: info (safety kit), stockId (a bottle in the stockroom), apparatusId (an item
 * in the equipment store), myBench, or floor.
 */
import * as THREE from "three";
import type { Item } from "../engine/types";
import { periodicTable } from "./wallcharts";
import apparatusJson from "../data/apparatus.json";
import { recordFor } from "../data/inventory";
import type { LabelImages } from "./label-images";
import { makeApparatus, setScreenText } from "./apparatus-models";
import { makeInstrument } from "./instrument-models";
import { fuseStill, RoomSight, splitByPlace } from "./still";
import { buildBuilding } from "./architecture";
import { buildFurniture } from "./furniture";
import { buildWorkstations } from "./workstations";
import { buildStorageFurniture } from "./storage-furniture";
import { ANALYSERS } from "../features/analysers";
import {
  BENCH_TOP,
  DESKS,
  FUME_CUPBOARDS,
  ISLANDS,
  MY_BENCH,
  ROOMS,
  STATIONS,
  stationStand,
  SAFETY,
  roomAt,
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
/**
 * Apparatus that has a working counterpart at the bench once collected (the bench scene's own
 * objects: glassware and heaters on a workstation, the rack, the hand kit's pipettes and cylinders,
 * the shared balance and volumetric flask, the burner, the meter probes). Collecting it takes it
 * out of the store and it is not also laid out on the side bench, so nothing appears twice.
 */
export const AT_BENCH_ITEMS = new Set([...RIG_ITEMS, "testtubes", "balance", "volflask", "pipette25", "pipette20", "cyl10", "cyl25", "cyl50", "cyl100", "bunsen", "phmeter", "conductivity"]);

export const SIDE_BENCH = { cx: 1.7, cz: -5.525, w: 1.5, d: 0.85 };

/** Bench footprint (width along the bench, metres) of each model, for laying out the side bench. */
const FOOTPRINT: Record<string, number> = { beaker: 0.1, pipette: 0.52, burette: 0.24, hotplate: 0.24, waterbath: 0.4, balance: 0.24, distillation: 0.38, testtubes: 0.24, centrifuge: 0.28, thermometer: 0.32, phmeter: 0.26, meter: 0.26, colorimeter: 0.22, tile: 0.18, sepfunnel: 0.14 };
/** The two pipettes lie end to end on one shelf: moved apart so they do not touch (metres). */
const NUDGE: Record<string, number> = { pipette25: -0.05, pipette20: 0.015 };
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

  // ------------------------------------------------------------------ drawing less
  /** Which rooms are in view: the rest are left out of the drawing. */
  readonly sight = new RoomSight();

  /**
   * Called once, when everything is built and its shadows are set: what never moves is drawn joined,
   * the stools by the place they stand, and the contents of each room can be left out with it.
   * Things that can be taken (stock bottles, apparatus) stay separate; so do screens and labels.
   */
  settle() {
    const loose = new Set<THREE.Object3D>([...this.stockBottles.values(), ...this.apparatus.values()]);
    const lab = [this.furniture.group, ...this.group.children.filter((o) => o.name === "storage-furniture")];
    for (const o of this.furniture.group.children.filter((c) => (c as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[]) {
      this.furniture.group.remove(o);
      this.furniture.group.add(...splitByPlace(o, 4));
      o.dispose();
    }
    const fixed: Record<string, THREE.Object3D[]> = {};
    for (const o of this.group.children) {
      if (loose.has(o) || lab.includes(o) || o === this.building.group) continue;
      const p = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      const r = roomAt(p.x, p.z)?.id;
      if (r) (fixed[r] ??= []).push(o);
    }
    for (const [r, list] of Object.entries(fixed)) {
      const joined = new THREE.Group();
      joined.name = `still:${r}`;
      this.group.add(joined);
      fuseStill(joined, list);
    }
    this.group.updateMatrixWorld(true);
    for (const o of lab) for (const c of o.children) this.sight.add(c);
    for (const o of this.group.children) if (!lab.includes(o) && o !== this.building.group) for (const c of o.name.startsWith("still:") ? o.children : [o]) this.sight.add(c);
    // Nothing here moves again (what is set out on the side bench later is added then).
    this.group.traverse((o) => {
      o.matrixAutoUpdate = false;
    });
  }

  // ------------------------------------------------------------------ rooms
  /** The Stage 2 building shell: walls, glass, doors, windows, floors, ceilings, outside. */
  readonly building = buildBuilding();

  private buildShell() {
    this.group.add(this.building.group);
    this.floor.push(...this.building.floors);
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
  /** Stage 3 main-lab furniture: islands, perimeter benches, fume cupboards, stools, desks. */
  readonly furniture = buildFurniture();

  private buildMainLab() {
    this.group.add(this.furniture.group);
    // Stage 4B: glassware and reagent trays and the experiment-zone marks at every island bench.
    this.group.add(buildStorageFurniture());
    this.building.reflective.push(...this.furniture.reflective);
    const mine = sign("WALL BENCH", 0.9, 0.18, "#2f7fe0");
    mine.position.set(MY_BENCH.cx, 2.0, -5.93);
    this.group.add(mine);
    // Stage 4A: every workstation can be tapped from across the room. An invisible hit box per
    // workstation (the wall bench, and each side of each island) carries its workstation id.
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    for (const ws of buildWorkstations()) {
      let hit: THREE.Mesh;
      if (ws.kind === "wall") {
        hit = box(MY_BENCH.w, BENCH_TOP, MY_BENCH.d, hitMat, MY_BENCH.cx, BENCH_TOP / 2, MY_BENCH.cz);
        hit.userData.myBench = true;
      } else {
        const isl = ISLANDS[ws.island! - 1];
        const toward = ws.side === "A" ? 1 : -1;
        hit = box(isl.w, BENCH_TOP, isl.d / 2, hitMat, isl.cx, BENCH_TOP / 2, isl.cz + (toward * isl.d) / 4);
      }
      hit.userData.workstationId = ws.id;
      this.targets.push(hit);
      this.group.add(hit);
    }

    // Side bench for collected apparatus (its cabinets and worktop are part of the perimeter run)
    const sideSign = sign("APPARATUS", 0.7, 0.14, "#5b6b78");
    sideSign.position.set(SIDE_BENCH.cx, 1.6, -5.93);
    this.group.add(sideSign);

    // Fume cupboards: the furniture builds them; their tap targets keep userData.info = "fume"
    for (const g of this.furniture.fumeTargets) {
      this.infoObjs.push(g);
      this.targets.push(g);
    }

    // Write-up desks along the front wall (built by the furniture module)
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

    // A whiteboard and a periodic-table poster on the side walls. Stage 2 moved the whiteboard
    // from beside the new east window to the wall shared with the store, and the poster along
    // the entrance wall to clear the main entrance.
    const wb = box(0.04, 1.1, 2.4, mat("#ffffff", { roughness: 0.3 }), 7.92, 1.6, -2.7);
    const pt = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.656), new THREE.MeshBasicMaterial({ map: periodicTable(), toneMapped: false }));
    pt.position.set(-7.93, 1.7, 2.95);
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
    // Exit sign above the main entrance (Stage 2: it used to hang over the instrument-room
    // doorway, and a door "to the corridor" opened into the instrument room; both are gone)
    const ex = sign("🏃 EXIT", 0.6, 0.2, "#1e8a3c");
    ex.position.set(SAFETY.exit.x, 2.55, SAFETY.exit.z);
    ex.rotation.y = Math.PI / 2;
    add(ex, "exit");
  }

  // ------------------------------------------------------------------ stockroom
  /** A storage unit. `top`: how high its frame goes, where something on the top shelf needs more than usual. */
  private unitBody(u: StorageUnit, glassFront: boolean, top = u.h) {
    const g = new THREE.Group();
    g.position.set(u.cx, 0, u.cz);
    const along = u.face === "+z" || u.face === "-z" ? u.w : u.d;
    const depth = u.face === "+z" || u.face === "-z" ? u.d : u.w;
    // Build facing +z, then rotate to the unit's face.
    const inner = new THREE.Group();
    inner.rotation.y = faceYaw(u.face);
    const m = mat(u.color, { roughness: 0.6 });
    inner.add(box(along, top, 0.03, m, 0, top / 2, -depth / 2 + 0.015));
    for (const sx of [-1, 1]) inner.add(box(0.03, top, depth, m, (sx * along) / 2, top / 2, 0));
    inner.add(box(along, 0.03, depth, m, 0, top, 0));
    for (let s = 0; s < u.shelves; s++) {
      const y = 0.25 + (s * (u.h - 0.55)) / Math.max(1, u.shelves - 1);
      inner.add(box(along - 0.04, 0.02, depth - 0.04, mat("#e9ecef"), 0, y - 0.01, 0));
    }
    if (glassFront) {
      inner.add(box(along, top - 0.1, 0.01, new THREE.MeshStandardMaterial({ color: "#d9ecff", transparent: true, opacity: 0.12, depthWrite: false }), 0, top / 2, depth / 2));
    }
    const s = sign(u.name.toUpperCase(), Math.min(along, 1.6), 0.16, glassFront ? "#3b5568" : "#22313d");
    s.position.set(0, top + 0.12, depth / 2 - 0.02);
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
    label.userData.labelFor = rec?.label.texture ?? null;
    g.add(label);
    g.userData.height = h + capH;
    return g;
  }

  /** Load the real label images once (only when the learner first walks into the stockroom), nearest first. */
  loadStockLabels(labels: LabelImages) {
    if (this.labelsLoaded) return;
    this.labelsLoaded = true;
    for (const b of this.stockBottles.values()) {
      b.traverse((o) => {
        const texture = o.userData.labelFor as string | null | undefined;
        if (!texture) return;
        const plane = o as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
        // The front half of the picture, whose first row is its top (glTF's way up).
        const uv = plane.geometry.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2, 1 - uv.getY(i));
        uv.needsUpdate = true;
        plane.material.color.set("#ffffff");
        labels.wear(plane, texture, plane.geometry.parameters.width * 2);
      });
    }
    labels.queue.start();
  }

  setStockOnShelf(id: string, onShelf: boolean) {
    const b = this.stockBottles.get(id);
    if (b) b.visible = onShelf;
  }

  // ------------------------------------------------------------------ equipment store
  private buildStore() {
    const s0 = sign("EQUIPMENT STORE · return clean, dry apparatus", 3.0, 0.22, "#1f3b57");
    s0.position.set(11, 2.72, 1.93); // above the unit's own sign
    s0.rotation.y = Math.PI;
    this.group.add(s0);
    for (const u of STORE_UNITS) {
      let top = u.h;
      const mine = APPARATUS.filter((a) => u.categories.includes(a.category));
      const perShelf = Math.ceil(mine.length / u.shelves);
      mine.forEach((a, k) => {
        const shelf = u.shelves - 1 - Math.floor(k / perShelf);
        const p = unitSlot(u, shelf, k % perShelf, perShelf);
        const m = makeApparatus(a.model, a.size);
        m.position.set(p.x + (NUDGE[a.id] ?? 0), p.y, p.z);
        m.rotation.y = faceYaw(u.face);
        top = Math.max(top, p.y + new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()).y + 0.06);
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
      this.unitBody(u, true, top); // tall enough for a burette on its stand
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
    if (AT_BENCH_ITEMS.has(id)) {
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
