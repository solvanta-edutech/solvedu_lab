/**
 * Stage 3: main-lab furniture (1 unit = 1 m, floor at y 0).
 *
 * Island workbenches with double-sided base cabinets, knee spaces, a charcoal epoxy worktop,
 * a recessed sink with a gooseneck tap and a slim service spine (sockets, gas, vacuum, air,
 * colour-coded and labelled) carrying one low shelf; perimeter benches along the back-right
 * wall (joining the side bench and the fume cupboards) and a wash-up counter on the left wall;
 * rebuilt fume cupboards; lab stools; write-up desks.
 *
 * Footprints come from layout.ts and do not change, so colliders, tap targets and the bench
 * scene are untouched. Static parts are merged per material; stools are instanced. The fume
 * cupboards keep their tap targets as invisible hit boxes carrying userData.info = "fume".
 */
import * as THREE from "three";
import { Batch, canvasTex } from "./architecture";
import { BACK_WALL_FACE, BENCH_TOP, DESKS, FUME_CUPBOARDS, ISLANDS, MY_BENCH, PERIMETER, SPINE_SHELF } from "./layout";
import { bevelBox, resin, sheen } from "./surfaces";

type FK =
  | "top"
  | "carcass"
  | "front"
  | "frame"
  | "plinth"
  | "steel"
  | "alu"
  | "bowl"
  | "drain"
  | "panel"
  | "socket"
  | "gas"
  | "vac"
  | "air"
  | "water"
  | "navy"
  | "glass"
  | "liner"
  | "linerLit"
  | "baffle"
  | "louvre"
  | "light"
  | "label"
  | "bottleA"
  | "bottleB"
  | "deskTop";

/* ================================================================== textures */

/** Slotted louvres for vented storage doors and the fume-cupboard baffle. */
const louvreTex = () =>
  canvasTex(
    128,
    128,
    (g) => {
      g.fillStyle = "#eef1f3";
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = "#59636b";
      for (let y = 10; y < 120; y += 12) g.fillRect(12, y, 104, 5);
    },
    false,
  );

const baffleTex = () =>
  canvasTex(
    256,
    64,
    (g) => {
      g.fillStyle = "#d4d9dd";
      g.fillRect(0, 0, 256, 64);
      g.fillStyle = "#3d454c";
      for (let x = 10; x < 246; x += 16) g.fillRect(x, 14, 9, 36);
    },
    false,
  );

/** One atlas holds every small label, so all labels draw in one call. */
interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}
const ATLAS_W = 1024;
const ATLAS_H = 384;
const CELLS: Record<string, Cell & { text: string; bg: string; fg: string }> = {
  gas: { x: 0, y: 0, w: 128, h: 64, text: "GAS", bg: "#e2b324", fg: "#1d1d1d" },
  vac: { x: 128, y: 0, w: 128, h: 64, text: "VAC", bg: "#8d969c", fg: "#ffffff" },
  air: { x: 256, y: 0, w: 128, h: 64, text: "AIR", bg: "#2e6fb6", fg: "#ffffff" },
  water: { x: 384, y: 0, w: 128, h: 64, text: "H₂O", bg: "#2f9a5a", fg: "#ffffff" },
  volt: { x: 512, y: 0, w: 128, h: 64, text: "230 V", bg: "#f4f5f6", fg: "#1d2328" },
  bench1: { x: 0, y: 64, w: 256, h: 64, text: "BENCH 1", bg: "#2a9d8f", fg: "#ffffff" },
  bench2: { x: 256, y: 64, w: 256, h: 64, text: "BENCH 2", bg: "#2a9d8f", fg: "#ffffff" },
  bench3: { x: 512, y: 64, w: 256, h: 64, text: "BENCH 3", bg: "#2a9d8f", fg: "#ffffff" },
  bench4: { x: 768, y: 64, w: 256, h: 64, text: "BENCH 4", bg: "#2a9d8f", fg: "#ffffff" },
  fume: { x: 0, y: 128, w: 512, h: 64, text: "FUME CUPBOARD", bg: "#1f3b57", fg: "#ffffff" },
  flammable: { x: 512, y: 128, w: 512, h: 64, text: "FLAMMABLES STORAGE", bg: "#f2c230", fg: "#7a1f12" },
  corrosive: { x: 0, y: 192, w: 512, h: 64, text: "CORROSIVES STORAGE", bg: "#ffffff", fg: "#c0392b" },
  airflow: { x: 512, y: 192, w: 512, h: 64, text: "FACE VELOCITY 0.5 m/s  \u2713", bg: "#10181d", fg: "#4fe08a" },
  sashstop: { x: 640, y: 0, w: 256, h: 64, text: "\u25B2 MAX SASH", bg: "#f2c230", fg: "#1d1d1d" },
  // Drawn by drawControlPanel (its text is unused)
  ctrl: { x: 0, y: 256, w: 512, h: 128, text: "", bg: "#1b2328", fg: "#ffffff" },
};
const atlasTex = () =>
  canvasTex(
    ATLAS_W,
    ATLAS_H,
    (g) => {
      for (const c of Object.values(CELLS)) {
        g.fillStyle = c.bg;
        g.fillRect(c.x, c.y, c.w, c.h);
        g.strokeStyle = "rgba(0,0,0,.25)";
        g.lineWidth = 2;
        g.strokeRect(c.x + 1, c.y + 1, c.w - 2, c.h - 2);
        g.fillStyle = c.fg;
        let size = c.h * 0.5;
        g.font = `700 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
        while (g.measureText(c.text).width > c.w * 0.88 && size > 8) {
          size -= 1;
          g.font = `700 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
        }
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(c.text, c.x + c.w / 2, c.y + c.h / 2 + 1);
      }
      drawControlPanel(g, CELLS.ctrl);
    },
    false,
  );

/** The fume-cupboard controller: airflow readout, status lights and the push buttons. */
function drawControlPanel(g: CanvasRenderingContext2D, c: Cell) {
  const { x, y, w, h } = c;
  g.fillStyle = "#1b2328";
  g.fillRect(x, y, w, h);
  // LCD readout
  g.fillStyle = "#0c1a12";
  g.fillRect(x + 10, y + 12, 170, 70);
  g.fillStyle = "#57e38f";
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.font = "700 38px ui-monospace, Menlo, monospace";
  g.fillText("0.52", x + 18, y + 58);
  g.font = "600 16px system-ui, sans-serif";
  g.fillText("m/s", x + 118, y + 58);
  g.fillText("FACE VELOCITY", x + 18, y + 76);
  // Status lights: SAFE lit, the others dark with a coloured rim
  const leds: [string, string][] = [
    ["#39d36f", "SAFE"],
    ["#f0b429", "LOW"],
    ["#e5484d", "ALARM"],
  ];
  leds.forEach(([col, t], i) => {
    const lx = x + 210 + i * 46;
    g.fillStyle = i === 0 ? col : "#3a2f2a";
    g.beginPath();
    g.arc(lx, y + 34, 11, 0, Math.PI * 2);
    g.fill();
    if (i !== 0) {
      g.strokeStyle = col;
      g.lineWidth = 2;
      g.stroke();
    }
    g.fillStyle = "#c9d1d6";
    g.font = "600 12px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText(t, lx, y + 64);
  });
  // Push buttons, with the LIGHT and FAN indicators on
  ["LIGHT", "FAN", "MUTE"].forEach((t, i) => {
    const bx = x + 356 + i * 50;
    g.fillStyle = i === 0 ? "#f5f7f8" : "#d5dbdf";
    g.fillRect(bx, y + 16, 40, 40);
    g.strokeStyle = "#7d878e";
    g.lineWidth = 2;
    g.strokeRect(bx, y + 16, 40, 40);
    if (i < 2) {
      g.fillStyle = "#39d36f";
      g.fillRect(bx + 15, y + 22, 10, 4);
    }
    g.fillStyle = "#c9d1d6";
    g.font = "600 12px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText(t, bx + 20, y + 74);
  });
  g.fillStyle = "#8a959c";
  g.font = "600 13px system-ui, sans-serif";
  g.textAlign = "left";
  g.fillText("EXTRACT ON \u00B7 SASH AT WORKING HEIGHT", x + 12, y + h - 18);
  void w;
}

/** Light wash for the fume-cupboard liner: brightest near the luminaire at the top. */
const linerWashTex = () =>
  canvasTex(
    8,
    128,
    (g) => {
      const gr = g.createLinearGradient(0, 0, 0, 128);
      gr.addColorStop(0, "#ffffff");
      gr.addColorStop(0.45, "#6b6f70");
      gr.addColorStop(1, "#000000");
      g.fillStyle = gr;
      g.fillRect(0, 0, 8, 128);
    },
    false,
  );

/* ================================================================== materials */

function makeMaterials(): Record<FK, THREE.Material> {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  return {
    // Charcoal epoxy resin: dense, with a soft sheen (reflects the environment map)
    top: std({ color: "#3f4a53", map: resin(), roughness: 0.42, roughnessMap: sheen() }),
    carcass: std({ color: "#dde3e8", roughness: 0.6 }),
    front: std({ color: "#f3f6f9", roughness: 0.52, roughnessMap: sheen() }),
    frame: std({ color: "#3a4147", roughness: 0.45, metalness: 0.35 }),
    plinth: std({ color: "#4a5258", roughness: 0.8 }),
    steel: std({ color: "#d3d8dc", roughness: 0.3, metalness: 0.75 }),
    alu: std({ color: "#ccd3d8", roughness: 0.38, metalness: 0.45 }),
    bowl: std({ color: "#1c2125", roughness: 0.32, metalness: 0.05, envMapIntensity: 0.6 }),
    drain: std({ color: "#0b0e10", roughness: 0.6 }),
    panel: std({ color: "#e3e7ea", roughness: 0.5 }),
    socket: std({ color: "#262c31", roughness: 0.6 }),
    gas: std({ color: "#e2b324", roughness: 0.45 }),
    vac: std({ color: "#7f888e", roughness: 0.45 }),
    air: std({ color: "#2e6fb6", roughness: 0.45 }),
    water: std({ color: "#2f9a5a", roughness: 0.45 }),
    navy: std({ color: "#1f3b57", roughness: 0.6 }),
    glass: std({ color: "#cfe6ea", transparent: true, opacity: 0.2, roughness: 0.04, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.2 }),
    // Lit by the luminaire: a gentle emissive wash, brightest at the top of the chamber
    liner: std({ color: "#e9ecee", roughness: 0.6 }),
    // Back liner, lit by the luminaire: a gentle emissive wash, brightest at the top of the chamber
    linerLit: std({ color: "#e9ecee", roughness: 0.6, emissive: "#fff6e6", emissiveIntensity: 0.35, emissiveMap: linerWashTex() }),
    baffle: std({ color: "#ffffff", map: baffleTex(), roughness: 0.6 }),
    louvre: std({ color: "#ffffff", map: louvreTex(), roughness: 0.6 }),
    light: new THREE.MeshBasicMaterial({ color: "#fffdf4", toneMapped: false }),
    label: std({ color: "#ffffff", map: atlasTex(), roughness: 0.6 }),
    bottleA: std({ color: "#b4783a", roughness: 0.15, metalness: 0.1 }),
    bottleB: std({ color: "#d6e6ef", roughness: 0.12, metalness: 0.1 }),
    deskTop: std({ color: "#e9edf0", roughness: 0.46 }),
  };
}

/* ================================================================== helpers */

/** A label from the atlas, as a plane facing +x, −x, +z or −z, centred at (x, y, z). */
function label(b: Batch<FK>, cell: keyof typeof CELLS, face: "+x" | "-x" | "+z" | "-z", x: number, y: number, z: number, height: number) {
  const c = CELLS[cell];
  const w = (height * c.w) / c.h;
  const g = new THREE.PlaneGeometry(w, height);
  const uv = g.getAttribute("uv");
  const u0 = c.x / ATLAS_W;
  const u1 = (c.x + c.w) / ATLAS_W;
  const vTop = 1 - c.y / ATLAS_H;
  const vBot = 1 - (c.y + c.h) / ATLAS_H;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) > 0.5 ? u1 : u0, uv.getY(i) > 0.5 ? vTop : vBot);
  g.rotateY({ "+z": 0, "-z": Math.PI, "+x": Math.PI / 2, "-x": -Math.PI / 2 }[face]);
  g.translate(x, y, z);
  b.add("label", g);
}

/** A plane facing a direction (for louvre and baffle textures on a face). */
function facePlane(b: Batch<FK>, key: FK, face: "+x" | "-x" | "+z" | "-z", x: number, y: number, z: number, w: number, h: number) {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateY({ "+z": 0, "-z": Math.PI, "+x": Math.PI / 2, "-x": -Math.PI / 2 }[face]);
  g.translate(x, y, z);
  b.add(key, g);
}

type ModKind = "drawers3" | "drawers4" | "door1" | "door2" | "door2low" | "knee" | "vent2" | "sink2";
interface Mod {
  w: number;
  kind: ModKind;
}

/**
 * A run of base cabinets along x or z. `face` is the plane of the door fronts and `dir` the way
 * they face (+1: towards +x or +z). Modules are laid from `start` in the + direction.
 */
interface Run {
  axis: "x" | "z";
  start: number;
  face: number;
  dir: 1 | -1;
  depth: number;
  mods: Mod[];
  /** Top of the carcass (just under the worktop, or lower where the bench scene has its own drawers). */
  top?: number;
  ends?: FK | null;
}

const PLINTH = 0.1;
const FRONT_T = 0.02;
const GAP = 0.004;

function cabinetRun(b: Batch<FK>, r: Run) {
  const top = r.top ?? BENCH_TOP - 0.032;
  // Box by "along" range, depth-behind-face range and height.
  const box = (key: FK, a0: number, a1: number, t0: number, t1: number, y0: number, y1: number) => {
    const p0 = r.face - r.dir * t1;
    const p1 = r.face - r.dir * t0;
    if (r.axis === "x") b.box(key, a0, y0, Math.min(p0, p1), a1, y1, Math.max(p0, p1));
    else b.box(key, Math.min(p0, p1), y0, a0, Math.max(p0, p1), y1, a1);
  };
  const faceOut: "+x" | "-x" | "+z" | "-z" = r.axis === "x" ? (r.dir > 0 ? "+z" : "-z") : r.dir > 0 ? "+x" : "-x";
  const at = (along: number, t: number): [number, number] => {
    const p = r.face - r.dir * t;
    return r.axis === "x" ? [along, p] : [p, along];
  };
  const soft = (key: FK, a0: number, a1: number, t0: number, t1: number, y0: number, y1: number, c: number) => {
    const p0 = r.face - r.dir * t1;
    const p1 = r.face - r.dir * t0;
    if (r.axis === "x") b.bevel(key, a0, y0, Math.min(p0, p1), a1, y1, Math.max(p0, p1), c);
    else b.bevel(key, Math.min(p0, p1), y0, a0, Math.max(p0, p1), y1, a1, c);
  };
  // Bar handles standing off the front on two posts.
  const handleH = (a0: number, a1: number, y: number) => {
    const h0 = a0 + (a1 - a0) * 0.32;
    const h1 = a1 - (a1 - a0) * 0.32;
    soft("steel", h0, h1, -0.028, -0.018, y - 0.006, y + 0.006, 0.004);
    for (const h of [h0 + 0.02, h1 - 0.02]) box("steel", h - 0.004, h + 0.004, -0.02, 0, y - 0.004, y + 0.004);
  };
  const handleV = (a: number, y0: number, y1: number) => {
    soft("steel", a - 0.006, a + 0.006, -0.028, -0.018, y0, y1, 0.004);
    for (const h of [y0 + 0.02, y1 - 0.02]) box("steel", a - 0.004, a + 0.004, -0.02, 0, h - 0.004, h + 0.004);
  };
  let a = r.start;
  for (const m of r.mods) {
    const a0 = a;
    const a1 = a + m.w;
    a = a1;
    if (m.kind === "knee") {
      // Open knee space: an apron rail under the worktop and a modesty panel at the back
      box("frame", a0, a1, 0, 0.05, top - 0.06, top);
      box("carcass", a0, a1, r.depth - 0.02, r.depth, PLINTH, top - 0.06);
      continue;
    }
    // A sink cabinet is open at the top so the recessed bowl shows through the worktop cut-out
    box("carcass", a0 + 0.001, a1 - 0.001, FRONT_T, r.depth, PLINTH, m.kind === "sink2" ? BENCH_TOP - 0.215 : top);
    box("plinth", a0, a1, 0.06, r.depth, 0, PLINTH);
    // Dark behind the fronts, so the gaps between them read as gaps.
    box("socket", a0 + 0.001, a1 - 0.001, FRONT_T - 0.004, FRONT_T + 0.001, PLINTH, top);
    const yb = PLINTH + 0.015;
    const yt = top - 0.012;
    const span = yt - yb;
    const drawerStack = (n: number, y0: number, y1: number) => {
      const h = (y1 - y0) / n;
      for (let i = 0; i < n; i++) {
        const d0 = y0 + i * h + GAP / 2;
        const d1 = y0 + (i + 1) * h - GAP / 2;
        soft("front", a0 + GAP / 2, a1 - GAP / 2, 0, FRONT_T, d0, d1, 0.0018);
        handleH(a0, a1, d1 - 0.04);
      }
    };
    const doors = (n: number, y0: number, y1: number, louvred = false) => {
      const lw = (a1 - a0) / n;
      for (let i = 0; i < n; i++) {
        const l0 = a0 + i * lw + GAP / 2;
        const l1 = a0 + (i + 1) * lw - GAP / 2;
        soft("front", l0, l1, 0, FRONT_T, y0 + GAP / 2, y1 - GAP / 2, 0.0018);
        if (louvred) {
          const [x, z] = at((l0 + l1) / 2, -0.001);
          facePlane(b, "louvre", faceOut, x, y0 + (y1 - y0) * 0.28, z, (l1 - l0) * 0.6, (y1 - y0) * 0.3);
        }
        // Handle near the meeting edge (single doors: the far edge)
        const ha = n === 1 ? l1 - 0.05 : i === 0 ? l1 - 0.05 : l0 + 0.05;
        handleV(ha, y1 - 0.2, y1 - 0.06);
      }
    };
    switch (m.kind) {
      case "drawers3":
        drawerStack(3, yb, yt);
        break;
      case "drawers4":
        drawerStack(4, yb, yt);
        break;
      case "door1":
        drawerStack(1, yt - span * 0.2, yt);
        doors(1, yb, yt - span * 0.2);
        break;
      case "door2":
      case "sink2":
        drawerStack(1, yt - span * 0.2, yt);
        doors(2, yb, yt - span * 0.2);
        break;
      case "door2low":
        doors(2, yb, yt);
        break;
      case "vent2":
        doors(2, yb, yt, true);
        break;
    }
  }
  if (r.ends) {
    for (const e of [r.start - 0.018, a]) box(r.ends, e, e + 0.018, -0.002, r.depth, 0, top);
  }
}

/** A recessed sink: a cut-out worktop is built by the caller; this is the bowl, rim lip and drain. */
function sink(b: Batch<FK>, cx: number, cz: number, w: number, d: number) {
  const y0 = BENCH_TOP - 0.2;
  const y1 = BENCH_TOP - 0.002;
  const t = 0.014;
  b.box("bowl", cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + t, cz + d / 2);
  b.box("bowl", cx - w / 2, y0, cz - d / 2, cx - w / 2 + t, y1, cz + d / 2);
  b.box("bowl", cx + w / 2 - t, y0, cz - d / 2, cx + w / 2, y1, cz + d / 2);
  b.box("bowl", cx - w / 2, y0, cz - d / 2, cx + w / 2, y1, cz - d / 2 + t);
  b.box("bowl", cx - w / 2, y0, cz + d / 2 - t, cx + w / 2, y1, cz + d / 2);
  const dr = new THREE.CircleGeometry(0.035, 16);
  dr.rotateX(-Math.PI / 2);
  dr.translate(cx, y0 + t + 0.001, cz);
  b.add("drain", dr);
  const ring = new THREE.TorusGeometry(0.038, 0.006, 6, 16);
  ring.rotateX(Math.PI / 2);
  ring.translate(cx, y0 + t + 0.002, cz);
  b.add("steel", ring);
  // Raised marine lip round the opening keeps spills out of the sink cabinet's joints
  const L = 0.006;
  const m = 0.03;
  b.box("top", cx - w / 2 - m, BENCH_TOP, cz - d / 2 - m, cx + w / 2 + m, BENCH_TOP + L, cz - d / 2);
  b.box("top", cx - w / 2 - m, BENCH_TOP, cz + d / 2, cx + w / 2 + m, BENCH_TOP + L, cz + d / 2 + m);
  b.box("top", cx - w / 2 - m, BENCH_TOP, cz - d / 2, cx - w / 2, BENCH_TOP + L, cz + d / 2);
  b.box("top", cx + w / 2, BENCH_TOP, cz - d / 2, cx + w / 2 + m, BENCH_TOP + L, cz + d / 2);
}

/** How far a worktop's edge is rounded over. */
const NOSE = 0.004;

/** A worktop slab with a rectangular cut-out (for a sink). */
function worktopWithHole(b: Batch<FK>, x0: number, x1: number, z0: number, z1: number, hole: { x0: number; x1: number; z0: number; z1: number } | null) {
  const y0 = BENCH_TOP - 0.032;
  const y1 = BENCH_TOP;
  if (!hole) return b.bevel("top", x0, y0, z0, x1, y1, z1, NOSE);
  // The outside is one piece with a softened edge; its faces are laid in round the hole.
  b.add("top", bevelBox(x1 - x0, y1 - y0, z1 - z0, NOSE, true).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  x0 += NOSE;
  x1 -= NOSE;
  z0 += NOSE;
  z1 -= NOSE;
  b.box("top", x0, y0, z0, hole.x0, y1, z1);
  b.box("top", hole.x1, y0, z0, x1, y1, z1);
  b.box("top", hole.x0, y0, z0, hole.x1, y1, hole.z0);
  b.box("top", hole.x0, y0, hole.z1, hole.x1, y1, z1);
}

/**
 * A laboratory gooseneck tap: a pillar, a swan neck over the sink and two wrist-action levers.
 * `along` points from the pillar towards the sink.
 */
function gooseneck(b: Batch<FK>, x: number, z: number, along: THREE.Vector3, reach: number) {
  const y0 = BENCH_TOP;
  b.cyl("steel", x, z, y0, y0 + 0.03, 0.03, 14);
  const end = new THREE.Vector3(x, 0, z).addScaledVector(along, reach);
  const pts = [
    new THREE.Vector3(x, y0 + 0.02, z),
    new THREE.Vector3(x, y0 + 0.34, z),
    new THREE.Vector3(x, y0 + 0.43, z).addScaledVector(along, reach * 0.25),
    new THREE.Vector3(end.x, y0 + 0.41, end.z).addScaledVector(along, -reach * 0.2),
    new THREE.Vector3(end.x, y0 + 0.33, end.z),
    new THREE.Vector3(end.x, y0 + 0.27, end.z),
  ];
  b.add("steel", new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.011, 8, false));
  // Wrist-action levers either side of the pillar
  const side = new THREE.Vector3(-along.z, 0, along.x);
  for (const s of [-1, 1]) {
    const c = new THREE.Vector3(x, y0 + 0.09, z).addScaledVector(side, s * 0.045);
    b.box("steel", c.x - 0.012, c.y - 0.012, c.z - 0.012, c.x + 0.012, c.y + 0.012, c.z + 0.012);
    const tip = c.clone().addScaledVector(side, s * 0.1);
    b.box("steel", Math.min(c.x, tip.x) - 0.004, c.y - 0.004, Math.min(c.z, tip.z) - 0.004, Math.max(c.x, tip.x) + 0.004, c.y + 0.004, Math.max(c.z, tip.z) + 0.004);
    // Colour dot: cold water green
    b.box("water", tip.x - 0.008, c.y + 0.004, tip.z - 0.008, tip.x + 0.008, c.y + 0.008, tip.z + 0.008);
  }
}

/** A service outlet (gas, vacuum, air) on a vertical face, with a coloured lever. */
function outlet(b: Batch<FK>, key: "gas" | "vac" | "air", face: "+x" | "-x" | "+z" | "-z", x: number, y: number, z: number) {
  const n = { "+x": [1, 0], "-x": [-1, 0], "+z": [0, 1], "-z": [0, -1] }[face];
  const [nx, nz] = n;
  // Valve body sticking out of the face
  const bx = x + nx * 0.025;
  const bz = z + nz * 0.025;
  b.box("steel", bx - 0.018 - Math.abs(nx) * 0.007, y - 0.018, bz - 0.018 - Math.abs(nz) * 0.007, bx + 0.018 + Math.abs(nx) * 0.007, y + 0.018, bz + 0.018 + Math.abs(nz) * 0.007);
  // Hose nozzle pointing down
  b.cyl("steel", x + nx * 0.04, z + nz * 0.04, y - 0.06, y - 0.015, 0.006, 8);
  // Lever handle across the top, in the service colour
  const lx = x + nx * 0.045;
  const lz = z + nz * 0.045;
  const along = Math.abs(nx) > 0 ? [0, 1] : [1, 0];
  b.box(key, lx - along[0] * 0.035 - 0.006, y + 0.018, lz - along[1] * 0.035 - 0.006, lx + along[0] * 0.035 + 0.006, y + 0.03, lz + along[1] * 0.035 + 0.006);
}

/** A double socket on a vertical face. */
function socket(b: Batch<FK>, face: "+x" | "-x" | "+z" | "-z", x: number, y: number, z: number) {
  const [nx, nz] = { "+x": [1, 0], "-x": [-1, 0], "+z": [0, 1], "-z": [0, -1] }[face];
  const along = Math.abs(nx) > 0 ? [0, 1] : [1, 0];
  const plate = (w: number, h: number, out0: number, out1: number, key: FK, ox = 0) => {
    const cx = x + along[0] * ox;
    const cz = z + along[1] * ox;
    const p0x = cx + nx * out0;
    const p1x = cx + nx * out1;
    const p0z = cz + nz * out0;
    const p1z = cz + nz * out1;
    b.box(
      key,
      Math.min(p0x, p1x) - along[0] * w / 2,
      y - h / 2,
      Math.min(p0z, p1z) - along[1] * w / 2,
      Math.max(p0x, p1x) + along[0] * w / 2,
      y + h / 2,
      Math.max(p0z, p1z) + along[1] * w / 2,
    );
  };
  plate(0.15, 0.08, 0, 0.008, "front");
  plate(0.04, 0.045, 0.008, 0.01, "socket", -0.036);
  plate(0.04, 0.045, 0.008, 0.01, "socket", 0.036);
}

/* ================================================================== islands */

function buildIsland(b: Batch<FK>, isl: (typeof ISLANDS)[number], index: number, stools: THREE.Vector3[]) {
  const { cx, cz, w, d } = isl;
  // Islands are laid out from their inner end (nearest the central aisle) to the sink end.
  const s = cx >= 0 ? 1 : -1; // +1: sink at +x end
  const inner = cx - s * (w / 2);
  const u = (v: number) => inner + s * v; // distance along the island from its inner end → x
  const half = d / 2 - 0.025; // cabinet faces sit 25 mm in from the worktop edge
  const depth = half - 0.07; // leaves a 140 mm service chase down the middle
  const modsFromInner: Mod[] = [
    { w: 0.6, kind: "drawers4" },
    { w: 0.8, kind: "knee" },
    { w: 0.8, kind: "knee" },
    { w: 0.75, kind: "sink2" },
  ];
  const mods = s > 0 ? modsFromInner : [...modsFromInner].reverse();
  const start = cx - w / 2 + 0.025;
  for (const side of [1, -1] as const) cabinetRun(b, { axis: "x", start, face: cz + side * half, dir: side, depth, mods, ends: null });
  // Service chase down the middle, under the worktop; it drops below the sink bowl at the sink end
  const sx = u(2.6);
  const hole = { x0: sx - 0.25, x1: sx + 0.25, z0: cz - 0.21, z1: cz + 0.21 };
  const cx0 = cx - w / 2 + 0.025;
  const cx1 = cx + w / 2 - 0.025;
  const sinkLo = Math.max(cx0, hole.x0 - 0.04);
  const sinkHi = Math.min(cx1, hole.x1 + 0.04);
  if (sinkLo > cx0) b.box("carcass", cx0, PLINTH, cz - 0.07, sinkLo, BENCH_TOP - 0.032, cz + 0.07);
  if (sinkHi < cx1) b.box("carcass", sinkHi, PLINTH, cz - 0.07, cx1, BENCH_TOP - 0.032, cz + 0.07);
  b.box("carcass", sinkLo, PLINTH, cz - 0.07, sinkHi, BENCH_TOP - 0.215, cz + 0.07);
  // End panels, white, with a teal bench number on the end facing the central aisle
  for (const e of [-1, 1]) {
    const x = cx + e * (w / 2 - 0.025);
    b.box("front", Math.min(x, x + e * 0.018), 0, cz - half, Math.max(x, x + e * 0.018), BENCH_TOP - 0.032, cz + half);
  }
  label(b, (["bench1", "bench2", "bench3", "bench4"] as const)[index], s > 0 ? "-x" : "+x", inner - s * 0.008 + s * 0.0, 0.72, cz, 0.07);
  // Worktop with the sink cut-out, 25 mm overhang all round
  worktopWithHole(b, cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, hole);
  sink(b, sx, cz, 0.5, 0.42);
  // Service spine: a clad utility upstand down the middle carrying the outlets, a light aluminium
  // frame above it (two end uprights, a mid post and a top beam with task lights on both sides)
  // holding one reagent shelf, and a service drop from the media ceiling's air beam that feeds it.
  const sp0 = u(0.05);
  const sp1 = u(2.2);
  const x0 = Math.min(sp0, sp1);
  const x1 = Math.max(sp0, sp1);
  const T = BENCH_TOP;
  // It ends under the lower glass tier: bottles stand over it, on both halves of the shelf.
  const capY = T + 0.311;
  b.box("panel", x0, T + 0.012, cz - 0.06, x1, T + 0.297, cz + 0.06);
  b.box("plinth", x0 + 0.004, T, cz - 0.056, x1 - 0.004, T + 0.012, cz + 0.056); // shadow-gap base
  b.bevel("alu", x0 - 0.004, T + 0.297, cz - 0.066, x1 + 0.004, capY, cz + 0.066, 0.004); // capping rail
  // Joint lines between the removable access panels on both faces
  for (const v of [0.72, 1.42]) for (const sd of [-1, 1]) b.box("plinth", u(v) - 0.002, T + 0.02, cz + sd * 0.0605 - 0.0005, u(v) + 0.002, T + 0.292, cz + sd * 0.0605 + 0.0005);
  // End service panels with four fixing screws (the plumbing and gas connections sit behind them)
  for (const [xe, e] of [
    [x0, -1],
    [x1, 1],
  ] as const) {
    b.box("steel", xe + e * 0.0005 - 0.001, T + 0.06, cz - 0.045, xe + e * 0.0005 + 0.001, T + 0.28, cz + 0.045);
    for (const [yy, zz] of [
      [0.08, -0.03],
      [0.08, 0.03],
      [0.26, -0.03],
      [0.26, 0.03],
    ]) b.box("socket", xe + e * 0.0015 - 0.002, T + yy - 0.005, cz + zz - 0.005, xe + e * 0.0015 + 0.002, T + yy + 0.005, cz + zz + 0.005);
  }
  // Frame: end uprights (50 x 100 mm), a slim mid post, and the top beam
  const topY = T + 0.96;
  for (const [a0, a1] of [
    [0.05, 0.1],
    [2.15, 2.2],
  ]) b.box("alu", Math.min(u(a0), u(a1)), capY, cz - 0.05, Math.max(u(a0), u(a1)), topY, cz + 0.05);
  b.box("alu", u(1.125) - 0.015, capY, cz - 0.02, u(1.125) + 0.015, topY, cz + 0.02);
  b.bevel("alu", x0, topY - 0.06, cz - 0.07, x1, topY, cz + 0.07, 0.004);
  for (const sd of [-1, 1]) b.down("light", (x0 + x1) / 2, topY - 0.061, cz + sd * 0.042, x1 - x0 - 0.18, 0.03);
  // Stage 4B: a working two-tier reagent shelf (glass tiers on aluminium frames, brackets at each
  // post, a low stainless guard rail along each side). Each side of the island stores its own
  // reagent bottles on its half of each tier; the bottles themselves are the bench scene's.
  const sx0 = Math.min(u(SPINE_SHELF.u0), u(SPINE_SHELF.u1));
  const sx1 = Math.max(u(SPINE_SHELF.u0), u(SPINE_SHELF.u1));
  const H = SPINE_SHELF.half;
  for (const ty of SPINE_SHELF.tiers) {
    const sy = T + ty;
    b.box("glass", sx0, sy - 0.008, cz - H, sx1, sy, cz + H);
    for (const sd of [-1, 1]) {
      b.box("alu", sx0, sy - 0.022, cz + sd * H - 0.007, sx1, sy - 0.006, cz + sd * H + 0.007); // frame edge
      b.box("steel", sx0, sy + SPINE_SHELF.rail - 0.003, cz + sd * (H - 0.004) - 0.0025, sx1, sy + SPINE_SHELF.rail + 0.002, cz + sd * (H - 0.004) + 0.0025); // guard rail
      for (const v of [SPINE_SHELF.u0 + 0.02, SPINE_SHELF.post[0] - 0.02, SPINE_SHELF.post[1] + 0.02, SPINE_SHELF.u1 - 0.02])
        b.box("steel", u(v) - 0.0025, sy, cz + sd * (H - 0.004) - 0.0025, u(v) + 0.0025, sy + SPINE_SHELF.rail, cz + sd * (H - 0.004) + 0.0025);
    }
    // brackets under the tier at the end uprights and the mid post
    for (const v of [0.075, 1.125, 2.175]) b.box("alu", u(v) - 0.01, sy - 0.06, cz - H + 0.01, u(v) + 0.01, sy - 0.008, cz + H - 0.01);
  }
  // Service drop: two conduits (power and data; gas with a yellow band) from a junction box on
  // the top beam up to a collar under the media ceiling's air beam
  const dx = u(0.075);
  b.box("panel", dx - 0.06, topY, cz - 0.06, dx + 0.06, topY + 0.08, cz + 0.06);
  for (const dz of [-0.03, 0.03]) b.cyl("steel", dx, cz + dz, topY + 0.08, 2.875, 0.018, 10);
  b.cyl("gas", dx, cz + 0.03, 2.2, 2.25, 0.0195, 10);
  b.cyl("alu", dx, cz, 2.86, 2.878, 0.075, 16);
  // Outlets on both faces of the spine, grouped at each working position (the two stools a side)
  for (const side of [1, -1] as const) {
    const f = cz + side * 0.06;
    const face = side > 0 ? "+z" : "-z";
    const y = BENCH_TOP + 0.2;
    socket(b, face, u(0.3), y, f);
    label(b, "volt", face, u(0.3), y + 0.075, f + side * 0.002, 0.03);
    for (const [pos, extra] of [
      [1.0, "vac"],
      [1.8, "air"],
    ] as const) {
      socket(b, face, u(pos - 0.24), y, f);
      label(b, "volt", face, u(pos - 0.24), y + 0.075, f + side * 0.002, 0.03);
      outlet(b, "gas", face, u(pos), y, f);
      label(b, "gas", face, u(pos), y + 0.08, f + side * 0.002, 0.03);
      outlet(b, extra, face, u(pos + 0.2), y, f);
      label(b, extra, face, u(pos + 0.2), y + 0.08, f + side * 0.002, 0.03);
      // A stool tucked into the knee space at this position
      stools.push(new THREE.Vector3(u(pos), 0, cz + side * (d / 2 + 0.1)));
    }
  }
  // Gooseneck tap at the spine's end, reaching over the sink; a water label on the spine end
  gooseneck(b, u(2.26), cz, new THREE.Vector3(s, 0, 0), sx - u(2.26));
  label(b, "water", s > 0 ? "+x" : "-x", sp1 + s * 0.002, BENCH_TOP + 0.2, cz, 0.03);
}

/* ================================================================== perimeter benches */

function buildPerimeter(b: Batch<FK>) {
  const wall = BACK_WALL_FACE;
  const front = -5.1;
  const depth = front - wall;
  const back = (id: string) => PERIMETER.find((p) => p.id === id)!;
  // Back-right run: side bench, a filler before the first fume cupboard, one between them, and
  // a corner unit with a wall cabinet over it. Each has a worktop and an upstand at the wall.
  const runs: [string, Mod[]][] = [
    ["side-bench", [
      { w: 0.6, kind: "drawers4" },
      { w: 0.9, kind: "door2" },
    ]],
    ["back-filler-a", [{ w: 0.75, kind: "drawers3" }]],
    ["back-filler-b", [{ w: 0.5, kind: "door1" }]],
    ["back-corner", [
      { w: 0.6, kind: "drawers4" },
      { w: 0.675, kind: "door2" },
    ]],
  ];
  for (const [id, mods] of runs) {
    const p = back(id);
    const x1 = Math.min(p.x1, 8 - 0.025);
    cabinetRun(b, { axis: "x", start: p.x0, face: front - 0.025, dir: 1, depth: depth - 0.025, mods, ends: null });
    b.bevel("top", p.x0, BENCH_TOP - 0.032, wall, x1 + 0.025, BENCH_TOP, front, NOSE);
    b.bevel("top", p.x0, BENCH_TOP, wall, x1 + 0.025, BENCH_TOP + 0.1, wall + 0.015, 0.003);
  }
  // End panels where the run stops against a fume cupboard or the wall
  b.box("front", 7.957, 0, wall, 7.975, BENCH_TOP - 0.032, front - 0.025);
  // Service rail along the wall, above the upstand, with sockets
  for (const [a, c] of [
    [0.95, 3.2],
    [4.7, 5.2],
    [6.7, 7.975],
  ]) {
    b.box("alu", a + 0.02, 1.02, wall, c - 0.02, 1.1, wall + 0.05);
    for (let x = a + 0.35; x < c - 0.15; x += 0.7) {
      socket(b, "+z", x, 1.06, wall + 0.05);
      label(b, "volt", "+z", x + 0.13, 1.06, wall + 0.051, 0.026);
    }
  }
  // Wall cabinet over the corner unit, with a light under it
  b.box("carcass", 6.75, 1.45, wall, 7.95, 2.15, wall + 0.33);
  for (const [a, c] of [
    [6.752, 7.348],
    [7.352, 7.948],
  ]) {
    b.box("front", a, 1.452, wall + 0.33, c, 2.148, wall + 0.35);
    const hx = a < 7.3 ? c - 0.05 : a + 0.05;
    b.box("steel", hx - 0.006, 1.48, wall + 0.35, hx + 0.006, 1.62, wall + 0.378);
  }
  b.down("light", 7.35, 1.449, wall + 0.2, 1.1, 0.05);

  // Your bench: white base units below the bench scene's own drawer row (which sits at
  // 0.70-0.86 m), a navy end panel on the open end, and a filler to the side bench.
  cabinetRun(b, {
    axis: "x",
    start: MY_BENCH.cx - MY_BENCH.w / 2,
    face: -5.1,
    dir: 1,
    depth: -5.1 - wall,
    top: 0.665,
    mods: [
      { w: 0.6, kind: "door2low" },
      { w: 0.6, kind: "door2low" },
      { w: 0.6, kind: "door2low" },
    ],
    ends: null,
  });
  b.box("navy", MY_BENCH.cx - MY_BENCH.w / 2 - 0.02, 0, wall, MY_BENCH.cx - MY_BENCH.w / 2, BENCH_TOP - 0.03, -5.08);
  b.box("carcass", MY_BENCH.cx + MY_BENCH.w / 2, PLINTH, wall, 0.95, BENCH_TOP - 0.032, -5.11);
  b.box("plinth", MY_BENCH.cx + MY_BENCH.w / 2, 0, wall, 0.95, PLINTH, -5.16);

  // The worktop runs on over the filler, so the two benches read as one counter.
  b.box("top", MY_BENCH.cx + MY_BENCH.w / 2, BENCH_TOP - 0.032, wall, 0.95, BENCH_TOP - 0.001, front);

  // Left wall: a wash-up counter with a sink, between the stockroom door and the entrance
  const w = back("west-washup");
  const face = w.x1 - 0.025;
  cabinetRun(b, {
    axis: "z",
    start: w.z0,
    face,
    dir: 1,
    depth: face - (-8),
    mods: [
      { w: 0.8, kind: "sink2" },
      { w: 0.6, kind: "drawers4" },
      { w: 0.8, kind: "door2" },
      { w: 0.6, kind: "drawers3" },
    ],
    ends: "front",
  });
  const sz = w.z0 + 0.4;
  const sxw = -7.6;
  worktopWithHole(b, -8, w.x1, w.z0, w.z1, { x0: sxw - 0.2, x1: sxw + 0.2, z0: sz - 0.25, z1: sz + 0.25 });
  sink(b, sxw, sz, 0.4, 0.5);
  b.box("top", -8, BENCH_TOP, w.z0, -7.985, BENCH_TOP + 0.1, w.z1);
  gooseneck(b, -7.9, sz, new THREE.Vector3(1, 0, 0), 0.3);
  b.box("alu", -8, 1.02, w.z0 + 0.8, -7.95, 1.1, w.z1 - 0.02);
  for (let z = w.z0 + 1.15; z < w.z1 - 0.15; z += 0.7) {
    socket(b, "+x", -7.95, 1.06, z);
    label(b, "volt", "+x", -7.949, 1.06, z + 0.13, 0.026);
  }
}

/* ================================================================== fume cupboards */

function buildFumeCupboard(b: Batch<FK>, f: (typeof FUME_CUPBOARDS)[number], index: number): THREE.Object3D {
  const X0 = f.cx - f.w / 2;
  const X1 = f.cx + f.w / 2;
  const ZB = BACK_WALL_FACE;
  const ZF = f.cz + f.d / 2;
  const post = 0.12;
  // Vented storage cabinet underneath
  cabinetRun(b, { axis: "x", start: X0, face: ZF, dir: 1, depth: ZF - ZB, mods: [{ w: f.w, kind: "vent2" }], ends: "front" });
  label(b, index === 0 ? "flammable" : "corrosive", "+z", f.cx, 0.62, ZF + 0.002, 0.055);
  // Worktop inside the hood
  b.bevel("top", X0, BENCH_TOP - 0.032, ZB, X1, BENCH_TOP, ZF + 0.02, NOSE);
  // Body: front pilasters, thin side walls with glass viewing windows, a back liner with slotted
  // baffles, a sealed interior luminaire, and the header with the controls
  const pd = 0.14; // pilaster depth
  b.box("front", X0, BENCH_TOP, ZF - pd, X0 + post, 2.2, ZF);
  b.box("front", X1 - post, BENCH_TOP, ZF - pd, X1, 2.2, ZF);
  const wy0 = 1.22;
  const wy1 = 1.98;
  const wz0 = ZB + 0.1;
  const wz1 = ZF - pd - 0.05;
  for (const [a, c, face] of [
    [X0, X0 + 0.03, "+x"],
    [X1 - 0.03, X1, "-x"],
  ] as const) {
    b.box("liner", a, BENCH_TOP, ZB, c, wy0, ZF - pd);
    b.box("liner", a, wy1, ZB, c, 2.2, ZF - pd);
    b.box("liner", a, wy0, ZB, c, wy1, wz0);
    b.box("liner", a, wy0, wz1, c, wy1, ZF - pd);
    // window beads
    b.box("alu", a - 0.002, wy0 - 0.01, wz0 - 0.01, c + 0.002, wy0, wz1 + 0.01);
    b.box("alu", a - 0.002, wy1, wz0 - 0.01, c + 0.002, wy1 + 0.01, wz1 + 0.01);
    const g = new THREE.PlaneGeometry(wz1 - wz0, wy1 - wy0);
    g.rotateY(face === "+x" ? Math.PI / 2 : -Math.PI / 2);
    g.translate((a + c) / 2, (wy0 + wy1) / 2, (wz0 + wz1) / 2);
    b.add("glass", g);
  }
  // Sash guide channels on the inside of each pilaster
  for (const x of [X0 + post, X1 - post]) b.box("alu", x - 0.008, BENCH_TOP, ZF - 0.075, x + 0.008, 2.2, ZF - 0.015);
  b.box("linerLit", X0 + 0.03, BENCH_TOP, ZB, X1 - 0.03, 2.2, ZB + 0.03);
  facePlane(b, "baffle", "+z", f.cx, 1.06, ZB + 0.031, f.w - 2 * post - 0.1, 0.16);
  facePlane(b, "baffle", "+z", f.cx, 2.08, ZB + 0.031, f.w - 2 * post - 0.1, 0.1);
  b.box("front", X0, 2.2, ZB, X1, 2.645, ZF + 0.03);
  // Interior luminaire: a framed, sealed diffuser across the roof of the chamber
  b.box("alu", f.cx - (f.w - 2 * post) / 2 + 0.03, 2.185, ZB + 0.12, f.cx + (f.w - 2 * post) / 2 - 0.03, 2.2, ZF - 0.12);
  b.down("light", f.cx, 2.184, (ZB + ZF) / 2, f.w - 2 * post - 0.12, ZF - ZB - 0.3);
  // Airfoil sill at the front edge of the work surface
  b.box("steel", X0 + post, BENCH_TOP, ZF - 0.06, X1 - post, BENCH_TOP + 0.025, ZF + 0.02);
  // Sash, part-raised to its working height: a full aluminium frame, toughened glass with two
  // reflection streaks, and a full-width pull handle on stand-off brackets with a grip sleeve
  const sz = ZF - 0.045;
  const sy0 = 1.3;
  const sy1 = 2.15;
  const ix0 = X0 + post;
  const ix1 = X1 - post;
  b.box("alu", ix0, sy0 - 0.035, sz - 0.016, ix1, sy0 + 0.03, sz + 0.016);
  b.box("alu", ix0, sy1 - 0.03, sz - 0.012, ix1, sy1, sz + 0.012);
  b.box("alu", ix0, sy0, sz - 0.012, ix0 + 0.03, sy1, sz + 0.012);
  b.box("alu", ix1 - 0.03, sy0, sz - 0.012, ix1, sy1, sz + 0.012);
  const gw = ix1 - ix0 - 0.06;
  const gh = sy1 - 0.03 - (sy0 + 0.03);
  const gy = (sy0 + 0.03 + sy1 - 0.03) / 2;
  const glass = new THREE.PlaneGeometry(gw, gh);
  glass.translate(f.cx, gy, sz);
  b.add("glass", glass);
  // Overlapping strips in the same glass read as soft reflections
  for (const [ox, wdt] of [
    [-0.18, 0.09],
    [0.02, 0.04],
  ]) {
    const st = new THREE.PlaneGeometry(wdt, gh * 0.9);
    st.rotateZ(-0.5);
    st.translate(f.cx + ox, gy, sz + 0.002);
    const pos = st.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      pos.setX(i, Math.min(Math.max(pos.getX(i), f.cx - gw / 2 + 0.01), f.cx + gw / 2 - 0.01));
      pos.setY(i, Math.min(Math.max(pos.getY(i), gy - gh / 2 + 0.01), gy + gh / 2 - 0.01));
    }
    b.add("glass", st);
  }
  const hz = sz + 0.055;
  const hy = sy0 - 0.005;
  for (const hx of [ix0 + 0.08, ix1 - 0.08]) b.box("steel", hx - 0.01, hy - 0.012, sz + 0.016, hx + 0.01, hy + 0.012, hz);
  const bar = new THREE.CylinderGeometry(0.012, 0.012, ix1 - ix0 - 0.12, 12);
  bar.rotateZ(Math.PI / 2);
  bar.translate(f.cx, hy, hz);
  b.add("steel", bar);
  const grip = new THREE.CylinderGeometry(0.016, 0.016, 0.4, 12);
  grip.rotateZ(Math.PI / 2);
  grip.translate(f.cx, hy, hz);
  b.add("frame", grip);
  // Sash-stop marker at the maximum working height
  label(b, "sashstop", "+z", X0 + post / 2, 1.82, ZF + 0.002, 0.03);
  // Services on the post fronts: gas and vacuum left, air and water right, sockets lower right
  outlet(b, "gas", "+z", X0 + post / 2, 1.12, ZF);
  label(b, "gas", "+z", X0 + post / 2, 1.2, ZF + 0.002, 0.03);
  outlet(b, "vac", "+z", X0 + post / 2, 1.34, ZF);
  label(b, "vac", "+z", X0 + post / 2, 1.42, ZF + 0.002, 0.03);
  outlet(b, "air", "+z", X1 - post / 2, 1.12, ZF);
  label(b, "air", "+z", X1 - post / 2, 1.2, ZF + 0.002, 0.03);
  b.box("water", X1 - post / 2 - 0.02, 1.32, ZF, X1 - post / 2 + 0.02, 1.36, ZF + 0.03);
  label(b, "water", "+z", X1 - post / 2, 1.42, ZF + 0.002, 0.03);
  socket(b, "+z", X1 - post / 2, 1.62, ZF);
  // Header: name plate, and the airflow monitor and control panel in a raised bezel
  label(b, "fume", "+z", f.cx - 0.2, 2.46, ZF + 0.032, 0.07);
  const pw = (0.13 * CELLS.ctrl.w) / CELLS.ctrl.h;
  const pcx = X1 - 0.06 - pw / 2;
  b.box("frame", pcx - pw / 2 - 0.012, 2.3, ZF + 0.03, pcx + pw / 2 + 0.012, 2.455, ZF + 0.045);
  label(b, "ctrl", "+z", pcx, 2.3775, ZF + 0.0465, 0.13);
  // The tap target: an invisible box over the whole cupboard, as before
  const g = new THREE.Group();
  g.position.set(f.cx, 0, f.cz);
  const hit = new THREE.Mesh(new THREE.BoxGeometry(f.w, 2.645, f.d), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 2.645 / 2;
  g.add(hit);
  g.userData.info = "fume";
  return g;
}

/* ================================================================== stools and desks */

/**
 * Adjustable laboratory stools (instanced): a contoured polyurethane seat on a moulded seat pan
 * with the height mechanism and its lever, a chrome gas lift inside a telescopic cover, a foot ring
 * on a clamp collar with a locking knob, and a tapered polished-aluminium five-star base on glides.
 */
function buildStools(group: THREE.Group, spots: THREE.Vector3[], own: THREE.Material[], geos: THREE.BufferGeometry[]) {
  const seatMat = new THREE.MeshStandardMaterial({ color: "#3d5266", roughness: 0.6 });
  const plastic = new THREE.MeshStandardMaterial({ color: "#16191c", roughness: 0.55 });
  const chrome = new THREE.MeshStandardMaterial({ color: "#dfe4e8", roughness: 0.14, metalness: 0.95 });
  const alu = new THREE.MeshStandardMaterial({ color: "#c4cace", roughness: 0.28, metalness: 0.8 });
  own.push(seatMat, plastic, chrome, alu);
  const SEAT = 0.6; // underside of the seat pan

  // Seat cushion: a lathe profile with a soft rolled edge and a slightly dished top
  const prof = [
    [0, 0.018],
    [0.15, 0.018],
    [0.178, 0.022],
    [0.19, 0.036],
    [0.192, 0.056],
    [0.186, 0.074],
    [0.17, 0.083],
    [0.12, 0.085],
    [0.06, 0.081],
    [0, 0.08],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const seat = new THREE.LatheGeometry(prof, 32);
  seat.translate(0, SEAT, 0);

  // Black plastic: seat pan, mechanism box, lever paddle, telescopic cover, ring collar and knob,
  // base hub and the glides
  const pk: THREE.BufferGeometry[] = [];
  pk.push(new THREE.CylinderGeometry(0.17, 0.15, 0.02, 28).translate(0, SEAT + 0.008, 0));
  pk.push(new THREE.BoxGeometry(0.15, 0.035, 0.11).translate(0, SEAT - 0.018, 0));
  pk.push(new THREE.BoxGeometry(0.04, 0.012, 0.025).translate(0.215, SEAT - 0.028, 0.02));
  // telescopic cover: three nested sleeves
  [
    [0.034, 0.16, 0.3],
    [0.03, 0.3, 0.42],
    [0.026, 0.42, 0.5],
  ].forEach(([r, y0, y1]) => pk.push(new THREE.CylinderGeometry(r, r, y1 - y0, 18).translate(0, (y0 + y1) / 2, 0)));
  pk.push(new THREE.CylinderGeometry(0.046, 0.046, 0.045, 18).translate(0, 0.325, 0));
  pk.push(new THREE.CylinderGeometry(0.01, 0.01, 0.045, 10).rotateZ(Math.PI / 2).translate(0.065, 0.325, 0));
  pk.push(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 12).rotateZ(Math.PI / 2).translate(0.095, 0.325, 0));
  // Base hub (lathe) and glides
  const hub = new THREE.LatheGeometry(
    [
      [0, 0.075],
      [0.03, 0.075],
      [0.055, 0.1],
      [0.05, 0.16],
      [0, 0.16],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    20,
  );
  pk.push(hub);
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    const glide = new THREE.CylinderGeometry(0.024, 0.028, 0.018, 14).translate(0.29, 0.009, 0);
    const stem = new THREE.CylinderGeometry(0.008, 0.008, 0.03, 8).translate(0.29, 0.03, 0);
    glide.rotateY(a);
    stem.rotateY(a);
    pk.push(glide, stem);
  }
  const plasticGeo = mergeAll(pk);

  // Chrome: gas-lift piston, lever rod, foot ring and its three spokes
  const ck: THREE.BufferGeometry[] = [];
  ck.push(new THREE.CylinderGeometry(0.016, 0.016, SEAT - 0.035 - 0.49, 14).translate(0, (SEAT - 0.035 + 0.49) / 2, 0));
  ck.push(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 8).rotateZ(Math.PI / 2).translate(0.13, SEAT - 0.028, 0.02));
  const ring = new THREE.TorusGeometry(0.205, 0.01, 10, 40);
  ring.rotateX(Math.PI / 2);
  ring.translate(0, 0.325, 0);
  ck.push(ring);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.CylinderGeometry(0.007, 0.007, 0.16, 8).rotateZ(Math.PI / 2).translate(0.125, 0.325, 0);
    spoke.rotateY((i * Math.PI * 2) / 3 + Math.PI / 3);
    ck.push(spoke);
  }
  const chromeGeo = mergeAll(ck);

  // Polished aluminium: five tapered legs that slope down from the hub to the glides
  const ak: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const leg = new THREE.BoxGeometry(0.27, 0.04, 0.05, 6, 1, 1);
    const p = leg.getAttribute("position");
    for (let k = 0; k < p.count; k++) {
      const t = (p.getX(k) + 0.135) / 0.27; // 0 at the hub, 1 at the tip
      const sy = 1 - 0.45 * t;
      const sz = 1 - 0.35 * t;
      p.setY(k, p.getY(k) * sy + 0.105 - 0.05 * t);
      p.setZ(k, p.getZ(k) * sz);
      p.setX(k, 0.03 + t * 0.27);
    }
    leg.computeVertexNormals();
    leg.rotateY((i * Math.PI * 2) / 5);
    ak.push(leg);
  }
  const aluGeo = mergeAll(ak);

  geos.push(seat, plasticGeo, chromeGeo, aluGeo);
  const m = new THREE.Matrix4();
  for (const [geo, mat] of [
    [seat, seatMat],
    [plasticGeo, plastic],
    [chromeGeo, chrome],
    [aluGeo, alu],
  ] as const) {
    const inst = new THREE.InstancedMesh(geo, mat, spots.length);
    spots.forEach((p, i) => {
      m.makeRotationY((i * 1.3) % (Math.PI * 2));
      m.setPosition(p.x, 0, p.z);
      inst.setMatrixAt(i, m);
    });
    inst.name = "stools";
    group.add(inst);
  }
}

function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Every part is indexed (Box, Cylinder, Torus, Lathe), so a plain merge works.
  const b = new Batch<"x">();
  for (const p of parts) b.add("x", p);
  const g = new THREE.Group();
  b.build({ x: new THREE.MeshBasicMaterial() }, g, "tmp");
  const mesh = g.children[0] as THREE.Mesh;
  (mesh.material as THREE.Material).dispose();
  return mesh.geometry;
}

/** Write-up desks: light laminate tops on graphite sled frames, with a modesty panel. */
function buildDesks(b: Batch<FK>) {
  for (const d of DESKS) {
    const x0 = d.cx - d.w / 2;
    const x1 = d.cx + d.w / 2;
    const z0 = d.cz - d.d / 2;
    const z1 = d.cz + d.d / 2;
    // Top surface at 0.76 m, where the write-up notebook rests
    b.bevel("deskTop", x0, 0.735, z0, x1, 0.76, z1, 0.003);
    b.box("frame", x0 + 0.02, 0.705, z0 + 0.03, x1 - 0.02, 0.735, z0 + 0.06);
    for (const lx of [x0 + 0.05, (x0 + x1) / 2, x1 - 0.05]) {
      b.box("frame", lx - 0.025, 0, z0 + 0.04, lx + 0.025, 0.735, z0 + 0.08);
      b.box("frame", lx - 0.025, 0, z1 - 0.08, lx + 0.025, 0.735, z1 - 0.04);
      b.box("frame", lx - 0.025, 0, z0 + 0.04, lx + 0.025, 0.03, z1 - 0.04);
    }
    b.box("carcass", x0 + 0.08, 0.32, z1 - 0.06, x1 - 0.08, 0.705, z1 - 0.045);
  }
}

/* ================================================================== the main lab */

export interface Furniture {
  group: THREE.Group;
  /** Tap targets for the fume cupboards (userData.info = "fume"), in FUME_CUPBOARDS order. */
  fumeTargets: THREE.Object3D[];
  /** Materials that should reflect the environment map. */
  reflective: THREE.MeshStandardMaterial[];
  dispose(): void;
}

export function buildFurniture(): Furniture {
  const group = new THREE.Group();
  group.name = "main-lab-furniture";
  const mats = makeMaterials();
  const b = new Batch<FK>();
  const stools: THREE.Vector3[] = [];
  ISLANDS.forEach((isl, i) => buildIsland(b, isl, i, stools));
  buildPerimeter(b);
  const fumeTargets = FUME_CUPBOARDS.map((f, i) => buildFumeCupboard(b, f, i));
  buildDesks(b);
  b.build(mats, group, "furniture");
  for (const t of fumeTargets) group.add(t);
  const own: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  buildStools(group, stools, own, geos);
  const reflective = [mats.top, mats.steel, mats.alu, mats.bowl, mats.glass] as THREE.MeshStandardMaterial[];
  return {
    group,
    fumeTargets,
    reflective,
    dispose() {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
      });
      for (const m of [...Object.values(mats), ...own]) {
        const map = (m as THREE.MeshStandardMaterial).map;
        if (map) map.dispose();
        m.dispose();
      }
    },
  };
}
