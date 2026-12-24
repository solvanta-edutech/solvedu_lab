/**
 * Phase 3 instrument models: simple, recognisable shapes in metres, built from rounded
 * boxes and turned parts (no external assets), joined by material so each is a few draw calls. Origin at the base centre; the front faces +z.
 * Each has a small display screen that setScreenText() can update during a run.
 */
import * as THREE from "three";
import { screen } from "./apparatus-models";
import { fuse, roundedBox, STEEL, turned } from "./parts";

const made = new Map<string, THREE.MeshStandardMaterial>();
/** One material for each look, so parts that share it can be joined. */
const m = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => {
  const k = color + JSON.stringify(o);
  let x = made.get(k);
  if (!x) made.set(k, (x = new THREE.MeshStandardMaterial({ color, roughness: 0.42, ...o })));
  return x;
};
const WHITE = m("#eef1f4");
const GREY = m("#9aa5ae");
const DARK = m("#2b3238");
const ACCENT = m("#2f7fe0");
const GLASS = new THREE.MeshStandardMaterial({ color: "#cfe6f5", transparent: true, opacity: 0.35, roughness: 0.1 });

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = h / 2, z = 0) {
  const b = roundedBox(w, h, d, mat, Math.min(0.014, Math.min(w, h, d) * 0.3));
  b.position.set(x, y, z);
  return b;
}
function cyl(r: number, h: number, mat: THREE.Material, x = 0, y = h / 2, z = 0, seg = 28) {
  // A small chamfer top and bottom catches the light.
  const e = Math.min(0.006, r * 0.2, h * 0.2);
  const c = turned([[0, -h / 2], [r - e, -h / 2], [r, -h / 2 + e], [r, h / 2 - e], [r - e, h / 2], [0, h / 2]], mat, seg);
  c.position.set(x, y, z);
  return c;
}
function scr(g: THREE.Group, w: number, h: number, x: number, y: number, z: number, text = "READY", tilt = 0) {
  // The display stands in a dark bezel.
  const p = new THREE.Group();
  p.position.set(x, y, z);
  p.rotation.x = -tilt;
  const bezel = roundedBox(w + 0.022, h + 0.022, 0.012, DARK, 0.005);
  bezel.position.z = -0.0035;
  const s = screen(w, h, text, true);
  s.position.z = 0.0032;
  p.add(bezel, s);
  g.add(p);
}

const builders: Record<string, () => THREE.Group> = {
  clinchem() {
    const g = new THREE.Group();
    g.add(box(1.2, 0.55, 0.65, WHITE), box(1.2, 0.04, 0.65, ACCENT, 0, 0.57));
    g.add(cyl(0.16, 0.08, GREY, -0.35, 0.63, 0.05), cyl(0.12, 0.1, m("#d9dde2"), 0.25, 0.64, 0.05));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.add(cyl(0.012, 0.09, m(i % 3 ? "#f3d36b" : "#c0392b"), -0.35 + Math.cos(a) * 0.12, 0.71, 0.05 + Math.sin(a) * 0.12, 8));
    }
    scr(g, 0.3, 0.18, 0.4, 0.4, 0.33, "READY");
    return g;
  },
  haem() {
    const g = new THREE.Group();
    g.add(box(0.55, 0.5, 0.5, WHITE), box(0.55, 0.06, 0.5, m("#c0392b"), 0, 0.03));
    g.add(cyl(0.008, 0.1, STEEL, -0.18, 0.2, 0.27, 8)); // sample probe
    scr(g, 0.26, 0.16, 0.08, 0.34, 0.255, "FBC");
    return g;
  },
  bloodgas() {
    const g = new THREE.Group();
    g.add(box(0.38, 0.4, 0.35, WHITE));
    g.add(box(0.12, 0.03, 0.02, DARK, -0.08, 0.12, 0.18));
    scr(g, 0.22, 0.14, 0, 0.3, 0.18, "pH --", 0.3);
    return g;
  },
  massspec() {
    const g = new THREE.Group();
    g.add(box(1.0, 1.15, 0.8, WHITE, -0.25), box(0.45, 0.35, 0.5, GREY, 0.55, 0.175)); // body + vacuum pump
    g.add(box(1.0, 0.05, 0.8, ACCENT, -0.25, 1.17));
    g.add(box(0.35, 0.3, 0.3, m("#cfd6dc"), -0.45, 1.33)); // GC inlet
    scr(g, 0.34, 0.2, -0.05, 0.85, 0.405, "VAC OK");
    return g;
  },
  hplc() {
    const g = new THREE.Group();
    const cols = ["#e8ecef", "#dfe5ea", "#e8ecef", "#dfe5ea"];
    cols.forEach((c, i) => g.add(box(0.42, 0.18, 0.5, m(c), -0.25, 0.09 + i * 0.185)));
    for (let i = 0; i < 3; i++) g.add(cyl(0.045, 0.2, GLASS, -0.38 + i * 0.12, 0.84, 0, 16));
    g.add(box(0.5, 0.36, 0.04, DARK, 0.33, 0.48, -0.1));
    scr(g, 0.44, 0.3, 0.33, 0.48, -0.075, "HPLC");
    return g;
  },
  centrifuge() {
    const g = new THREE.Group();
    g.add(box(0.5, 0.3, 0.55, WHITE));
    g.add(cyl(0.2, 0.03, m("#b8c2ca"), 0, 0.315, -0.02));
    scr(g, 0.16, 0.08, 0, 0.15, 0.28, "3000");
    return g;
  },
  incubator() {
    const g = new THREE.Group();
    g.add(box(0.75, 1.45, 0.75, WHITE));
    g.add(box(0.6, 1.0, 0.02, GLASS, 0, 0.75, 0.385));
    for (let i = 0; i < 3; i++) g.add(box(0.6, 0.015, 0.6, GREY, 0, 0.45 + i * 0.3, 0));
    scr(g, 0.2, 0.08, 0, 1.33, 0.38, "37.0C");
    return g;
  },
  autoclave() {
    const g = new THREE.Group();
    g.add(box(0.85, 1.1, 0.8, m("#d8dde2")));
    const door = cyl(0.3, 0.06, m("#b8c2ca", { metalness: 0.4 }), 0, 0.62, 0.42, 32);
    door.rotation.x = Math.PI / 2;
    g.add(door, box(0.06, 0.25, 0.06, DARK, 0.25, 0.62, 0.47));
    scr(g, 0.22, 0.09, 0, 0.98, 0.405, "121C");
    return g;
  },
  cellcounter() {
    const g = new THREE.Group();
    g.add(box(0.28, 0.22, 0.3, WHITE), box(0.08, 0.01, 0.03, DARK, 0.07, 0.07, 0.16));
    scr(g, 0.16, 0.1, -0.04, 0.16, 0.16, "COUNT", 0.4);
    return g;
  },
  platereader() {
    const g = new THREE.Group();
    g.add(box(0.5, 0.22, 0.5, WHITE));
    g.add(box(0.15, 0.015, 0.1, m("#f4f4f4"), 0, 0.09, 0.3)); // plate on drawer
    scr(g, 0.16, 0.07, 0.14, 0.17, 0.255, "595nm");
    return g;
  },
  pcr() {
    const g = new THREE.Group();
    g.add(box(0.4, 0.28, 0.5, WHITE), box(0.4, 0.06, 0.45, m("#cfd6dc"), 0, 0.31, -0.02));
    scr(g, 0.2, 0.08, 0, 0.18, 0.255, "95.0C");
    return g;
  },
  liquidhandler() {
    const g = new THREE.Group();
    // Long side to the front, so it stands on its counter and clear of the wall behind.
    g.add(box(1.3, 0.06, 0.8, GREY)); // deck
    for (const x of [-0.6, 0.6]) for (const z of [-0.36, 0.36]) g.add(box(0.04, 0.7, 0.04, DARK, x, 0.4, z));
    g.add(box(1.24, 0.06, 0.06, DARK, 0, 0.75, 0), box(0.1, 0.25, 0.1, ACCENT, 0, 0.6, 0));
    for (let i = 0; i < 4; i++) g.add(box(0.18, 0.03, 0.12, m(i % 2 ? "#f4f4f4" : "#cfe6f5"), -0.4 + Math.floor(i / 2) * 0.45, 0.075, -0.18 + (i % 2) * 0.25));
    g.add(box(1.24, 0.7, 0.01, GLASS, 0, 0.4, 0.385));
    scr(g, 0.18, 0.1, 0.45, 0.2, 0.395, "1:2");
    return g;
  },
  flowcyto() {
    const g = new THREE.Group();
    g.add(box(0.55, 0.4, 0.55, WHITE), box(0.55, 0.04, 0.55, m("#2e8b57"), 0, 0.42));
    g.add(cyl(0.008, 0.08, STEEL, 0.18, 0.15, 0.3, 8));
    for (const [x, c] of [[-0.35, "#cfe6f5"], [-0.48, "#f3d36b"]] as const) g.add(cyl(0.05, 0.25, m(c, { transparent: true, opacity: 0.8 }), x, 0.125, 0.1, 16));
    scr(g, 0.22, 0.12, -0.05, 0.3, 0.28, "FSC/SSC");
    return g;
  },
  cryostat() {
    const g = new THREE.Group();
    g.add(box(0.8, 1.0, 0.7, WHITE), box(0.6, 0.02, 0.5, GLASS, 0, 1.0, 0.02));
    g.add(box(0.5, 0.3, 0.3, m("#b8c2ca"), 0, 0.75, -0.05));
    scr(g, 0.2, 0.09, 0.22, 0.9, 0.355, "-20C");
    return g;
  },
  microscope() {
    const g = new THREE.Group();
    g.add(box(0.22, 0.04, 0.28, DARK, -0.25, 0.02));
    const arm = box(0.05, 0.38, 0.06, DARK, -0.25, 0.23, -0.1);
    arm.rotation.x = 0.15;
    g.add(arm, box(0.16, 0.015, 0.14, DARK, -0.25, 0.17, 0.02));
    const head = cyl(0.03, 0.14, DARK, -0.25, 0.42, 0.0, 16);
    head.rotation.x = -0.5;
    g.add(head, cyl(0.016, 0.06, GREY, -0.25, 0.14 + 0.06, 0.03, 12));
    g.add(box(0.45, 0.3, 0.03, DARK, 0.22, 0.32, -0.05), box(0.05, 0.17, 0.05, DARK, 0.22, 0.085, -0.05));
    scr(g, 0.41, 0.26, 0.22, 0.32, -0.033, "x40");
    return g;
  },
};

export function makeInstrument(id: string): THREE.Group {
  const g = fuse((builders[id] ?? builders.cellcounter)());
  g.userData.model = id;
  return g;
}
