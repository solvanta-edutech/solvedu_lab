/**
 * Stage 2: the EduLabs building shell (1 unit = 1 m, floor at y 0).
 *
 * Walls with real thickness, skirting and panel joints; a glass partition with sliding doors
 * between the main lab and the instrument room; framed doors and windows; epoxy floors;
 * an open services ceiling in the main lab (media-ceiling frames, ducts, cable trays, linear
 * lights) and lay-in ceilings elsewhere; and a campus outside the windows.
 *
 * Built for modest phones: every static part is merged into one mesh per material, so the whole
 * shell costs a few dozen draw calls. Light fittings are glowing geometry, not real lights.
 * Collision stays in layout.ts (colliders()); nothing here is walked into.
 */
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  BACK_WALL_FACE,
  DOORS,
  DOOR_HEAD,
  EXT_WALL,
  FUME_CUPBOARDS,
  INT_WALL,
  ISLANDS,
  PARTITION,
  ROOF,
  ROOMS,
  ROOM_CEILING,
  WINDOWS,
  type RoomId,
  type WindowSpec,
} from "./layout";
import { Shade, bevelBox, epoxy, paint, worldUV } from "./surfaces";

/* ================================================================== textures */

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** A repeatable random so the building looks the same every time it loads. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, n: number, colors: string[], seed: number, size = 1) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[Math.floor(r() * colors.length)];
    g.fillRect(r() * w, r() * h, size, size);
  }
}

/** Outside rain-screen cladding: 2.4 m × 0.6 m panels. */
const claddingTex = () =>
  canvasTex(512, 512, (g) => {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, 512, 512);
    speckle(g, 512, 512, 3000, ["rgba(0,0,0,.035)"], 12);
    g.fillStyle = "rgba(40,50,58,.35)";
    for (let i = 0; i < 4; i++) g.fillRect(0, i * 128, 512, 3);
    g.fillRect(0, 0, 3, 512);
  });

/** Lay-in ceiling: 600 mm tiles in an aluminium T-bar grid. */
const layinTex = () =>
  canvasTex(256, 256, (g) => {
    g.fillStyle = "#fbfcfd";
    g.fillRect(0, 0, 256, 256);
    speckle(g, 256, 256, 1500, ["rgba(60,72,82,.13)", "rgba(60,72,82,.07)"], 14, 1.6);
    // The T-bar, with the tile sitting just behind it.
    g.fillStyle = "rgba(70,82,92,.3)";
    g.fillRect(0, 9, 256, 3);
    g.fillRect(9, 0, 3, 256);
    g.fillStyle = "#e9edf0";
    g.fillRect(0, 0, 256, 9);
    g.fillRect(0, 0, 9, 256);
    g.fillStyle = "rgba(70,82,92,.22)";
    g.fillRect(9, 0, 247, 1);
    g.fillRect(0, 9, 1, 247);
  });

/** A swirl diffuser, like the media-ceiling reference. */
const swirlTex = () =>
  canvasTex(
    256,
    256,
    (g) => {
      g.fillStyle = "#f3f5f6";
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = "#2b3238";
      g.lineCap = "round";
      g.lineWidth = 5;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const r0 = 34;
        const r1 = 112;
        g.beginPath();
        g.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
        g.lineTo(128 + Math.cos(a + 0.32) * r1, 128 + Math.sin(a + 0.32) * r1);
        g.stroke();
      }
      g.fillStyle = "#cfd5da";
      g.beginPath();
      g.arc(128, 128, 18, 0, Math.PI * 2);
      g.fill();
    },
    false,
  );

/** Square four-way supply diffuser. */
const squareDiffuserTex = () =>
  canvasTex(
    128,
    128,
    (g) => {
      g.fillStyle = "#eef1f3";
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = "#8f989f";
      g.lineWidth = 3;
      for (let i = 0; i < 5; i++) g.strokeRect(10 + i * 11, 10 + i * 11, 108 - i * 22, 108 - i * 22);
    },
    false,
  );

/** Linear return/extract grille. */
const grilleTex = () =>
  canvasTex(
    256,
    96,
    (g) => {
      g.fillStyle = "#dfe3e6";
      g.fillRect(0, 0, 256, 96);
      g.fillStyle = "#3a4249";
      for (let x = 10; x < 246; x += 9) g.fillRect(x, 10, 4, 76);
      g.strokeStyle = "#b9c0c5";
      g.lineWidth = 6;
      g.strokeRect(3, 3, 250, 90);
    },
    false,
  );

/** Recessed LED troffer: a lit panel in a thin aluminium frame. */
const trofferTex = () =>
  canvasTex(
    128,
    256,
    (g) => {
      g.fillStyle = "#cfd4d8";
      g.fillRect(0, 0, 128, 256);
      g.fillStyle = "#ffffff";
      g.fillRect(8, 8, 112, 240);
      g.fillStyle = "rgba(220,228,236,.55)";
      g.fillRect(8, 8, 112, 6);
      g.fillRect(8, 242, 112, 6);
    },
    false,
  );

/** Access panel in a lay-in ceiling. */
const accessTex = () =>
  canvasTex(
    128,
    128,
    (g) => {
      g.fillStyle = "#f6f7f8";
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = "#a9b1b8";
      g.lineWidth = 4;
      g.strokeRect(10, 10, 108, 108);
      g.fillStyle = "#7c858c";
      g.beginPath();
      g.arc(110, 64, 4, 0, Math.PI * 2);
      g.fill();
    },
    false,
  );

/** Glass with frosted teal safety bands (manifestation) at about 1.0 m and 1.5 m. */
const glassBandTex = (panelHeight: number) =>
  canvasTex(
    8,
    512,
    (g) => {
      // Clear glass carries a faint tint everywhere; the bands are frosted teal.
      g.clearRect(0, 0, 8, 512);
      g.fillStyle = "rgba(255,255,255,.16)";
      g.fillRect(0, 0, 8, 512);
      const band = (y: number, h: number) => {
        // y measured up from the panel's foot, in metres
        const top = 512 - ((y + h) / panelHeight) * 512;
        g.fillStyle = "rgba(42,157,143,.62)";
        g.fillRect(0, top, 8, (h / panelHeight) * 512);
      };
      band(0.92, 0.07);
      band(1.42, 0.07);
    },
    false,
  );

/** Light oak for doors (the epoxy-floor reference's corridor door). */
const timberTex = () =>
  canvasTex(128, 512, (g) => {
    g.fillStyle = "#c79a68";
    g.fillRect(0, 0, 128, 512);
    const r = rng(15);
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(${120 + r() * 40},${80 + r() * 30},${40 + r() * 20},${0.15 + r() * 0.2})`;
      g.lineWidth = 1 + r() * 2;
      const x = r() * 128;
      g.beginPath();
      g.moveTo(x, 0);
      g.bezierCurveTo(x + r() * 8 - 4, 170, x + r() * 8 - 4, 340, x + r() * 6 - 3, 512);
      g.stroke();
    }
  });

/** Grass and paving outside. */
const grassTex = () =>
  canvasTex(256, 256, (g) => {
    g.fillStyle = "#7c9c62";
    g.fillRect(0, 0, 256, 256);
    speckle(g, 256, 256, 9000, ["#6e8f56", "#88a86c", "#93b277", "#73935a"], 16, 2);
  });
/** Leaves: dark gaps under lighter sprays. */
const leafTex = () =>
  canvasTex(128, 128, (g) => {
    g.fillStyle = "#8f9f80";
    g.fillRect(0, 0, 128, 128);
    speckle(g, 128, 128, 700, ["#4d5f40", "#5c6e4d"], 18, 5);
    speckle(g, 128, 128, 1100, ["#c9d8b4", "#e2edcf", "#aebf98"], 19, 3);
  });
const pavingTex = () =>
  canvasTex(256, 256, (g) => {
    g.fillStyle = "#c9c6bf";
    g.fillRect(0, 0, 256, 256);
    speckle(g, 256, 256, 3000, ["rgba(0,0,0,.06)", "rgba(255,255,255,.3)"], 17);
    g.fillStyle = "rgba(90,86,80,.35)";
    for (let i = 0; i < 4; i++) {
      g.fillRect(0, i * 64, 256, 2);
      g.fillRect(i * 64, 0, 2, 256);
    }
  });

/** Campus buildings seen through the windows: bands of glazing between white floor slabs. */
const campusTex = () =>
  canvasTex(512, 512, (g) => {
    g.fillStyle = "#e9ecee";
    g.fillRect(0, 0, 512, 512);
    for (let f = 0; f < 4; f++) {
      const y = 30 + f * 120;
      g.fillStyle = "#7f97a8";
      g.fillRect(0, y, 512, 70);
      g.fillStyle = "rgba(255,255,255,.35)";
      for (let x = 0; x < 512; x += 42) g.fillRect(x, y, 3, 70);
      g.fillStyle = "rgba(230,240,248,.25)";
      g.fillRect(0, y + 8, 512, 10);
    }
  });

/** The sky, as an equirectangular background with soft clouds. */
function skyTexture(): THREE.CanvasTexture {
  const t = canvasTex(
    1024,
    512,
    (g) => {
      const grad = g.createLinearGradient(0, 0, 0, 512);
      grad.addColorStop(0, "#7fb0dc");
      grad.addColorStop(0.32, "#a9cbe8");
      grad.addColorStop(0.49, "#e1ecf4");
      grad.addColorStop(0.5, "#dfe7ec");
      grad.addColorStop(1, "#cfd8dc");
      g.fillStyle = grad;
      g.fillRect(0, 0, 1024, 512);
      const r = rng(21);
      for (let i = 0; i < 26; i++) {
        const x = r() * 1024;
        const y = 70 + r() * 150;
        const w = 60 + r() * 140;
        const cloud = g.createRadialGradient(x, y, 4, x, y, w);
        cloud.addColorStop(0, "rgba(255,255,255,.55)");
        cloud.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = cloud;
        g.beginPath();
        g.ellipse(x, y, w, w * 0.32, 0, 0, Math.PI * 2);
        g.fill();
      }
    },
    false,
  );
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

/** Text on a sign plate. */
function signTex(text: string, bg: string, fg: string, w = 1024, h = 160, weight = 700): THREE.CanvasTexture {
  return canvasTex(
    w,
    h,
    (g) => {
      if (bg === "transparent") g.clearRect(0, 0, w, h);
      else {
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);
      }
      g.fillStyle = fg;
      let size = h * 0.52;
      g.font = `${weight} ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
      while (g.measureText(text).width > w * 0.9 && size > 10) {
        size -= 2;
        g.font = `${weight} ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
      }
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, w / 2, h / 2 + 2);
    },
    false,
  );
}

/* ================================================================== materials */

/** World-space texture scale (metres per texture repeat) for materials with a tiling map. */
const UV_SCALE: Record<string, number> = { wall: 1.2, wallGrey: 1.2, navy: 1.2, cladding: 2.4, soffit: 2.4, layin: 0.6, timber: 1.0, paving: 2.4, top: 0.42, front: 0.6 };

export type ArchKey =
  | "wall"
  | "wallGrey"
  | "navy"
  | "cladding"
  | "soffit"
  | "skirting"
  | "alu"
  | "steel"
  | "galv"
  | "white"
  | "glass"
  | "glassBand"
  | "steelDoor"
  | "timber"
  | "vision"
  | "light"
  | "swirl"
  | "squareDiffuser"
  | "grille"
  | "layin"
  | "troffer"
  | "access"
  | "slat"
  | "felt"
  | "blind"
  | "teal"
  | "dark"
  | "paving";

function makeMaterials(): Record<ArchKey, THREE.Material> {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  const glass = (map?: THREE.Texture) =>
    new THREE.MeshStandardMaterial({
      color: "#dcebec",
      map,
      transparent: true,
      opacity: map ? 1 : 0.16,
      roughness: 0.04,
      metalness: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 1.2,
    });
  // The lower panes run from the 0.1 m base channel up to the transom.
  const banded = glass(glassBandTex(PARTITION.transom - 0.125));
  return {
    // A little light of their own stands in for what a white room bounces back at its walls and ceiling.
    wall: std({ color: "#f7faff", map: paint(), roughness: 0.88, emissive: "#dfe9f5", emissiveIntensity: 0.18 }),
    wallGrey: std({ color: "#dfe5ea", map: paint(), roughness: 0.82, emissive: "#dfe9f5", emissiveIntensity: 0.16 }),
    navy: std({ color: "#2a4a6b", map: paint(), roughness: 0.6 }),
    cladding: std({ color: "#cdd3d8", map: claddingTex(), roughness: 0.8 }),
    soffit: new THREE.MeshLambertMaterial({ color: "#e6eaed", map: paint(), emissive: "#dde4ea", emissiveMap: paint(), emissiveIntensity: 0.5 }),
    skirting: std({ color: "#7f878e", roughness: 0.55 }),
    alu: std({ color: "#ccd3d8", metalness: 0.45, roughness: 0.38, emissive: "#cfd8df", emissiveIntensity: 0.1 }),
    steel: std({ color: "#c8cdd1", metalness: 0.85, roughness: 0.28 }),
    galv: std({ color: "#cdd4d9", metalness: 0.3, roughness: 0.46, emissive: "#cfd8df", emissiveIntensity: 0.2 }),
    white: std({ color: "#f4f7fa", roughness: 0.55, emissive: "#e4ecf4", emissiveIntensity: 0.25 }),
    glass: glass(),
    glassBand: banded,
    steelDoor: std({ color: "#6f8090", roughness: 0.45, metalness: 0.3 }),
    timber: std({ color: "#ffffff", map: timberTex(), roughness: 0.62 }),
    vision: std({ color: "#33444f", roughness: 0.08, metalness: 0.45, envMapIntensity: 1.4 }),
    light: new THREE.MeshBasicMaterial({ color: "#fffefb", toneMapped: false }),
    swirl: new THREE.MeshBasicMaterial({ color: "#dde2e6", map: swirlTex() }),
    squareDiffuser: new THREE.MeshBasicMaterial({ color: "#dde2e6", map: squareDiffuserTex() }),
    grille: new THREE.MeshBasicMaterial({ color: "#dde2e6", map: grilleTex() }),
    // Ceilings are lit evenly from below and never shine, so they are drawn without lighting.
    layin: new THREE.MeshBasicMaterial({ color: "#dde2e6", map: layinTex() }),
    troffer: new THREE.MeshBasicMaterial({ color: "#ffffff", map: trofferTex(), toneMapped: false }),
    access: new THREE.MeshBasicMaterial({ color: "#dde2e6", map: accessTex() }),
    slat: std({ color: "#c08a58", roughness: 0.6, emissive: "#8a5a34", emissiveIntensity: 0.18 }),
    felt: std({ color: "#2f363c", roughness: 1 }),
    blind: std({ color: "#e4e6e2", roughness: 0.95, side: THREE.DoubleSide }),
    teal: std({ color: "#2a9d8f", roughness: 0.5 }),
    dark: std({ color: "#2b3034", roughness: 0.7 }),
    paving: std({ color: "#ffffff", map: pavingTex(), roughness: 0.9 }),
  };
}

/* ================================================================== batching */

/** Collects geometry by material, then merges each material's pieces into one mesh. */
export class Batch<K extends string = ArchKey> {
  private parts = new Map<K, THREE.BufferGeometry[]>();

  add(key: K, g: THREE.BufferGeometry) {
    const list = this.parts.get(key) ?? [];
    list.push(g);
    this.parts.set(key, list);
  }

  /** An axis-aligned box from its two corners. */
  box(key: K, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    const w = Math.abs(x1 - x0);
    const h = Math.abs(y1 - y0);
    const d = Math.abs(z1 - z0);
    if (w < 1e-4 || h < 1e-4 || d < 1e-4) return;
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.add(key, g);
  }

  /** The same box with its edges taken off by `c` metres, so they catch the light. */
  bevel(key: K, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c = 0.002) {
    this.add(key, bevelBox(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), c).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  }

  /** A flat rectangle facing down (a ceiling element), centred at (x, y, z). */
  down(key: K, x: number, y: number, z: number, w: number, d: number, rotY = 0) {
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(Math.PI / 2);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    this.add(key, g);
  }

  /** A flat rectangle on a wall, facing along +x, −x, +z or −z. */
  onWall(key: K, face: "+x" | "-x" | "+z" | "-z", x: number, y: number, z: number, w: number, h: number) {
    const g = new THREE.PlaneGeometry(w, h);
    g.rotateY({ "+z": 0, "-z": Math.PI, "+x": Math.PI / 2, "-x": -Math.PI / 2 }[face]);
    g.translate(x, y, z);
    this.add(key, g);
  }

  /** A vertical cylinder (rods, pipes, sprinkler heads). */
  cyl(key: K, x: number, z: number, y0: number, y1: number, r: number, seg = 8) {
    const g = new THREE.CylinderGeometry(r, r, y1 - y0, seg);
    g.translate(x, (y0 + y1) / 2, z);
    this.add(key, g);
  }

  build(mats: Record<K, THREE.Material>, into: THREE.Group, name: string) {
    for (const [key, list] of this.parts) {
      const scale = UV_SCALE[key];
      if (scale) for (const g of list) worldUV(g, scale);
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const m = new THREE.Mesh(merged, mats[key]);
      m.name = `${name}:${key}`;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      // Glass and other see-through parts draw after the solid building.
      if ((mats[key] as THREE.Material).transparent) m.renderOrder = 2;
      into.add(m);
    }
    this.parts.clear();
  }
}

/* ================================================================== walls */

const Y0 = -0.06; // walls go a little below the floor so no gap shows at the skirting
const CLAD = 0.03; // outside cladding skin
const FRAME = 0.06; // door architrave and window frame profile

interface Opening {
  from: number;
  to: number;
  bottom: number;
  top: number;
}

/**
 * A straight wall along x (constant z) or along z (constant x), from `from` to `to`, occupying
 * `p0`..`p1` across its thickness, with rectangular openings cut through it.
 */
function wallRun(b: Batch, key: ArchKey, axis: "x" | "z", from: number, to: number, p0: number, p1: number, openings: Opening[], y1 = ROOF) {
  const put = (a0: number, a1: number, ya: number, yb: number) => {
    if (a1 - a0 < 1e-4 || yb - ya < 1e-4) return;
    if (axis === "x") b.box(key, a0, ya, Math.min(p0, p1), a1, yb, Math.max(p0, p1));
    else b.box(key, Math.min(p0, p1), ya, a0, Math.max(p0, p1), yb, a1);
  };
  const cuts = openings.filter((o) => o.to > from && o.from < to).sort((a, c) => a.from - c.from);
  let start = from;
  for (const o of cuts) {
    put(start, o.from, Y0, y1);
    put(o.from, o.to, Y0, o.bottom);
    put(o.from, o.to, o.top, y1);
    start = o.to;
  }
  put(start, to, Y0, y1);
}

/** Every opening in a wall line: doors from the plan, and windows. */
function openingsOn(axis: "x" | "z", at: number): Opening[] {
  const out: Opening[] = [];
  for (const d of DOORS) if (d.axis === axis && d.at === at && d.kind !== "glass-sliding") out.push({ from: d.from, to: d.to, bottom: Y0, top: DOOR_HEAD });
  for (const w of WINDOWS) if (w.axis === axis && w.at === at) out.push({ from: w.from, to: w.to, bottom: w.sill, top: w.head });
  return out;
}

interface ExtWall {
  axis: "x" | "z";
  at: number;
  from: number;
  to: number;
  /** Which way is outside: +1 or −1 along the axis across the wall. */
  out: 1 | -1;
  /** Where the inside face is (usually the plan line). */
  face: number;
  key: ArchKey;
}

/**
 * Outside walls, built outward from their plan line. Convex corners are closed by running one
 * wall past the corner; concave corners meet without overlapping.
 */
const T = EXT_WALL;
const EXT_WALLS: ExtWall[] = [
  // Back wall, all along the building (stockroom, main lab, store)
  { axis: "x", at: -6, from: -14 - T, to: -8, out: -1, face: BACK_WALL_FACE, key: "wallGrey" },
  { axis: "x", at: -6, from: -8, to: 8, out: -1, face: BACK_WALL_FACE, key: "wall" },
  { axis: "x", at: -6, from: 8, to: 14 + T, out: -1, face: BACK_WALL_FACE, key: "wall" },
  // Stockroom
  { axis: "z", at: -14, from: BACK_WALL_FACE, to: 2 + T, out: -1, face: -14, key: "wallGrey" },
  // (this and the store's front wall stop just short of the lab, or their cut ends show in its walls)
  { axis: "x", at: 2, from: -14, to: -8.01, out: 1, face: 2, key: "wallGrey" },
  // Main lab and instrument room, west: the entrance wall is navy
  { axis: "z", at: -8, from: 2, to: 6, out: -1, face: -8, key: "navy" },
  { axis: "z", at: -8, from: 6, to: 14 + T, out: -1, face: -8, key: "wall" },
  // Instrument room, north
  { axis: "x", at: 14, from: -8, to: 8, out: 1, face: 14, key: "wall" },
  // Main lab and instrument room, east
  { axis: "z", at: 8, from: 1.998, to: 14 + T, out: 1, face: 8, key: "wall" },
  // Store
  { axis: "x", at: 2, from: 8.01, to: 14, out: 1, face: 2, key: "wall" },
  { axis: "z", at: 14, from: BACK_WALL_FACE, to: 2 + T, out: 1, face: 14, key: "wall" },
];

function buildWalls(b: Batch) {
  for (const w of EXT_WALLS) {
    const core = w.at + w.out * (T - CLAD);
    const skin = w.at + w.out * T;
    // A wall segment carries only the openings within its own run.
    const ops = openingsOn(w.axis, w.at).filter((o) => o.from >= w.from - 1e-6 && o.to <= w.to + 1e-6);
    wallRun(b, w.key, w.axis, w.from, w.to, w.face, core, ops);
    wallRun(b, "cladding", w.axis, w.from, w.to, core, skin, ops);
  }
  // Between the main lab and the side rooms: built into the side room, so the lab keeps its
  // faces on the plan lines. The stockroom side is finished in grey chemical-resistant panels.
  const backFace = BACK_WALL_FACE;
  wallRun(b, "wall", "z", backFace, 2, -8 - INT_WALL, -8, openingsOn("z", -8).filter((o) => o.to <= 2));
  wallRun(b, "wallGrey", "z", backFace, 2, -8 - INT_WALL - 0.01, -8 - INT_WALL, openingsOn("z", -8).filter((o) => o.to <= 2));
  wallRun(b, "wall", "z", backFace, 2, 8, 8 + INT_WALL, openingsOn("z", 8).filter((o) => o.to <= 2));
  // Roof slab over the whole building (its underside is the main lab's ceiling)
  b.box("soffit", -14 - T, ROOF, -6 - T, 14 + T, ROOF + 0.25, 2 + T);
  b.box("soffit", -8 - T, ROOF, 2 + T, 8 + T, ROOF + 0.25, 14 + T);
}

/** Where a room's inside wall faces are: [minX, maxX, minZ, maxZ]. */
function innerRect(id: RoomId): [number, number, number, number] {
  switch (id) {
    case "lab":
      return [-8, 8, BACK_WALL_FACE, PARTITION.at - 0.06];
    case "stockroom":
      return [-14, -8 - INT_WALL - 0.01, BACK_WALL_FACE, 2];
    case "store":
      return [8 + INT_WALL, 14, BACK_WALL_FACE, 2];
    case "instruments":
      return [-8, 8, PARTITION.at + 0.06, 14];
  }
}

/** Coved skirting along every inside face, broken at doorways; none along the glass partition. */
function buildSkirting(b: Batch) {
  const H = 0.1;
  const D = 0.012;
  for (const r of ROOMS) {
    const [x0, x1, z0, z1] = innerRect(r.id);
    const gapsZ = (x: number) =>
      DOORS.filter((d) => d.axis === "z" && Math.abs(d.at - x) < 0.3).map((d) => ({ from: d.from, to: d.to, bottom: Y0, top: 1 }));
    const run = (axis: "x" | "z", from: number, to: number, f0: number, f1: number, gaps: Opening[]) => {
      const cuts = gaps.filter((g) => g.to > from && g.from < to).sort((a, c) => a.from - c.from);
      let s = from;
      const put = (a: number, c: number) => {
        if (c - a < 0.01) return;
        if (axis === "x") b.box("skirting", a, 0, Math.min(f0, f1), c, H, Math.max(f0, f1));
        else b.box("skirting", Math.min(f0, f1), 0, a, Math.max(f0, f1), H, c);
      };
      for (const g of cuts) {
        put(s, g.from);
        s = g.to;
      }
      put(s, to);
    };
    run("z", z0, z1, x0, x0 + D, gapsZ(x0 < -8.05 ? -8 : x0));
    run("z", z0, z1, x1 - D, x1, gapsZ(x1 > 8.05 ? 8 : x1));
    // No skirting along the glass partition (the lab's front, the instrument room's back)
    if (r.id !== "instruments") run("x", x0, x1, z0, z0 + D, []);
    if (r.id !== "lab") run("x", x0, x1, z1 - D, z1, []);
  }
}

/* ================================================================== doors */

function buildDoors(b: Batch, group: THREE.Group) {
  for (const d of DOORS) {
    if (d.kind === "glass-sliding") continue; // part of the glass partition
    const dir = d.at < 0 ? -1 : 1; // towards the side room / outside
    const labFace = d.at;
    const thick = d.kind === "entrance" ? T - CLAD : INT_WALL + (d.at < 0 ? 0.01 : 0);
    const otherFace = d.at + dir * thick;
    // Navy architraves on both faces
    for (const f of [labFace, otherFace]) {
      const proud = f === labFace ? -dir * 0.015 : dir * 0.015;
      const fa = Math.min(f, f + proud);
      const fb = Math.max(f, f + proud);
      b.box("navy", fa, 0, d.from - FRAME, fb, DOOR_HEAD + FRAME, d.from);
      b.box("navy", fa, 0, d.to, fb, DOOR_HEAD + FRAME, d.to + FRAME);
      b.box("navy", fa, DOOR_HEAD, d.from - FRAME, fb, DOOR_HEAD + FRAME, d.to + FRAME);
    }
    const leaf = (d.to - d.from) / 2 - 0.004;
    const LT = 0.05;
    const leafKey: ArchKey = d.kind === "steel" ? "steelDoor" : "timber";
    if (d.kind === "entrance") {
      // Closed double doors in the middle of the wall, with tall vision panels and push bars.
      const mid = d.at + dir * (thick / 2);
      for (const [a, c] of [
        [d.from + 0.004, d.from + 0.004 + leaf],
        [d.to - 0.004 - leaf, d.to - 0.004],
      ]) {
        b.box(leafKey, mid - LT / 2, 0.01, a, mid + LT / 2, DOOR_HEAD - 0.01, c);
        const vc = (a + c) / 2;
        b.box("vision", mid - LT / 2 - 0.002, 1.0, vc - 0.08, mid + LT / 2 + 0.002, 1.85, vc + 0.08);
        // Push bar on the lab side
        const s0 = mid - dir * (LT / 2 + 0.035);
        const s1 = mid - dir * (LT / 2 + 0.06);
        b.box("steel", Math.min(s0, s1), 0.98, a + 0.08, Math.max(s0, s1), 1.02, c - 0.08);
        b.box("steel", mid - LT / 2 - 0.002, 0.02, a + 0.03, mid + LT / 2 + 0.002, 0.25, c - 0.03);
      }
      // Card reader beside the door, on the lab side
      b.box("dark", labFace + 0.001, 1.05, d.from - 0.32, labFace + 0.025, 1.17, d.from - 0.24);
      continue;
    }
    // Held-open swing doors: each leaf opens 90 degrees into the main lab, the escape direction,
    // at the edge of the opening (doorLeaves() in layout.ts gives the same rectangles as colliders).
    const hinge = labFace;
    const out = -dir;
    const x0 = hinge;
    const x1 = hinge + out * leaf;
    const lo = Math.min(x0, x1);
    const hi = Math.max(x0, x1);
    for (const [z0, z1] of [
      [d.from - LT, d.from],
      [d.to, d.to + LT],
    ]) {
      b.box(leafKey, lo, 0.01, z0, hi, DOOR_HEAD - 0.01, z1);
      // Tall narrow vision panel near the hinge, kick plate, lever handle at the free edge
      const vx = hinge + out * 0.22;
      b.box("vision", Math.min(vx, vx + out * 0.16), 1.0, z0 - 0.002, Math.max(vx, vx + out * 0.16), 1.85, z1 + 0.002);
      b.box("steel", lo + 0.03, 0.02, z0 - 0.002, hi - 0.03, 0.25, z1 + 0.002);
      const hx = hinge + out * (leaf - 0.07);
      b.box("steel", Math.min(hx, hx - out * 0.12), 1.0, z0 - 0.055, Math.max(hx, hx - out * 0.12), 1.025, z1 + 0.055);
    }
    // Aluminium threshold with a teal inlay, across the wall
    b.box("alu", Math.min(labFace, otherFace), 0, d.from, Math.max(labFace, otherFace), 0.005, d.to);
    b.box("teal", Math.min(labFace, otherFace) + 0.03, 0.005, d.from + 0.02, Math.max(labFace, otherFace) - 0.03, 0.007, d.to - 0.02);
    // Door sign above the frame, on the main-lab side
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 0.2),
      new THREE.MeshBasicMaterial({ map: signTex(d.sign, "#1f3b57", "#ffffff", 1040, 160), toneMapped: false }),
    );
    sign.position.set(labFace - dir * 0.012, DOOR_HEAD + 0.25, (d.from + d.to) / 2);
    sign.rotation.y = dir < 0 ? Math.PI / 2 : -Math.PI / 2;
    group.add(sign);
  }
}

/* ================================================================== windows */

function buildWindow(b: Batch, w: WindowSpec) {
  // Across the wall: the frame sits in the middle of the wall core.
  const ext = EXT_WALLS.find((e) => e.axis === w.axis && e.at === w.at && w.from >= e.from && w.to <= e.to);
  let inner: number;
  let outer: number;
  if (ext) {
    inner = ext.face;
    outer = ext.at + ext.out * (T - CLAD);
  } else {
    // Interior glazed panel in a lab/side-room wall
    inner = w.at;
    outer = w.at + (w.at < 0 ? -1 : 1) * INT_WALL;
  }
  const mid = (inner + outer) / 2;
  const toRoom = inner > outer ? 1 : -1;
  const fd = 0.08; // frame depth
  const f0 = mid - fd / 2;
  const f1 = mid + fd / 2;
  const span = (a: number, c: number, ya: number, yb: number, key: ArchKey, p0 = f0, p1 = f1) => {
    if (w.axis === "x") b.box(key, a, ya, Math.min(p0, p1), c, yb, Math.max(p0, p1));
    else b.box(key, Math.min(p0, p1), ya, a, Math.max(p0, p1), yb, c);
  };
  // Outer frame
  span(w.from, w.to, w.head - FRAME, w.head, "alu");
  span(w.from, w.to, w.sill, w.sill + FRAME, "alu");
  span(w.from, w.from + FRAME, w.sill, w.head, "alu");
  span(w.to - FRAME, w.to, w.sill, w.head, "alu");
  // Mullions and transom
  const pane = (w.to - w.from) / w.panes;
  for (let i = 1; i < w.panes; i++) {
    const x = w.from + i * pane;
    span(x - 0.025, x + 0.025, w.sill, w.head, "alu");
  }
  if (w.transom) span(w.from, w.to, w.transom - 0.025, w.transom + 0.025, "alu");
  // One pane of glass across the opening, in the frame's middle plane
  const g = new THREE.PlaneGeometry(w.to - w.from - 2 * FRAME, w.head - w.sill - 2 * FRAME);
  if (w.axis === "z") g.rotateY(Math.PI / 2);
  if (w.axis === "x") g.translate((w.from + w.to) / 2, (w.sill + w.head) / 2, mid);
  else g.translate(mid, (w.sill + w.head) / 2, (w.from + w.to) / 2);
  b.add("glass", g);
  // Inside window board, and a drip sill outside (outside windows only)
  if (!w.interior) {
    span(w.from - 0.05, w.to + 0.05, w.sill - 0.03, w.sill, "white", inner, inner + toRoom * 0.05);
    span(w.from, w.to, w.sill - 0.02, w.sill, "alu", outer, outer - toRoom * (CLAD + 0.04));
  }
  // Roller blind part-lowered on the room side
  if (w.blind) {
    const bf = inner + toRoom * 0.04;
    span(w.from + 0.02, w.to - 0.02, w.head - 0.08, w.head, "alu", inner + toRoom * 0.005, inner + toRoom * 0.075);
    const fab = new THREE.PlaneGeometry(w.to - w.from - 0.06, w.blind);
    if (w.axis === "z") fab.rotateY(Math.PI / 2);
    if (w.axis === "x") fab.translate((w.from + w.to) / 2, w.head - 0.08 - w.blind / 2, bf);
    else fab.translate(bf, w.head - 0.08 - w.blind / 2, (w.from + w.to) / 2);
    b.add("blind", fab);
    span(w.from + 0.03, w.to - 0.03, w.head - 0.08 - w.blind - 0.02, w.head - 0.08 - w.blind, "alu", bf - 0.008, bf + 0.008);
  }
}

/* ================================================================== glass partition */

function buildPartition(b: Batch, group: THREE.Group) {
  const P = PARTITION;
  const z0 = P.at - 0.05;
  const z1 = P.at + 0.05;
  const door = DOORS.find((d) => d.kind === "glass-sliding")!;
  // Bulkhead above the head channel, up to the roof
  b.box("wall", P.from, P.head, P.at - 0.06, P.to, ROOF, P.at + 0.06);
  // Head channel, base channel (broken at the door), mullions and transom
  b.box("alu", P.from, P.head - 0.04, z0, P.to, P.head, z1);
  for (const [a, c] of [
    [P.from, door.from],
    [door.to, P.to],
  ])
    b.box("alu", a, 0, z0, c, 0.1, z1);
  for (const x of P.mullions) b.box("alu", x - 0.025, 0, z0, x + 0.025, P.head, z1);
  b.box("alu", P.from, P.transom - 0.025, z0, P.to, P.transom + 0.025, z1);
  // Glass: banded panes below the transom, clear panes above it (and a fanlight over the door)
  for (let i = 0; i < P.mullions.length - 1; i++) {
    const a = P.mullions[i] + 0.025;
    const c = P.mullions[i + 1] - 0.025;
    const upper = new THREE.PlaneGeometry(c - a, P.head - 0.04 - (P.transom + 0.025));
    upper.translate((a + c) / 2, (P.transom + 0.025 + P.head - 0.04) / 2, P.at);
    b.add("glass", upper);
    if (P.mullions[i] === door.from) continue;
    const lower = new THREE.PlaneGeometry(c - a, P.transom - 0.025 - 0.1);
    lower.translate((a + c) / 2, (0.1 + P.transom - 0.025) / 2, P.at);
    b.add("glassBand", lower);
  }
  // Two sliding leaves, parked open behind the fixed panes either side, on the instrument side
  const lz = P.at + 0.085;
  const leafW = door.to - door.from;
  b.box("alu", door.from - leafW - 0.05, P.transom - 0.005, lz - 0.03, door.to + leafW + 0.05, P.transom + 0.07, lz + 0.03);
  for (const [a, c] of [
    [door.from - leafW, door.from],
    [door.to, door.to + leafW],
  ]) {
    b.box("alu", a, 0.02, lz - 0.012, a + 0.04, P.transom - 0.01, lz + 0.012);
    b.box("alu", c - 0.04, 0.02, lz - 0.012, c, P.transom - 0.01, lz + 0.012);
    b.box("alu", a, 0.02, lz - 0.012, c, 0.1, lz + 0.012);
    b.box("alu", a, P.transom - 0.06, lz - 0.012, c, P.transom - 0.01, lz + 0.012);
    const pane = new THREE.PlaneGeometry(c - a - 0.08, P.transom - 0.06 - 0.1);
    pane.translate((a + c) / 2, (0.1 + P.transom - 0.06) / 2, lz);
    b.add("glassBand", pane);
    // Long pull handle at the leading edge
    const hx = a < door.from ? c - 0.09 : a + 0.09;
    b.cyl("steel", hx, lz + 0.04, 0.6, 1.8, 0.014);
    b.cyl("steel", hx, lz - 0.04, 0.6, 1.8, 0.014);
  }
  // Threshold through the doorway
  b.box("alu", door.from, 0, z0 - 0.01, door.to, 0.005, z1 + 0.01);
  b.box("teal", door.from + 0.02, 0.005, P.at - 0.02, door.to - 0.02, 0.007, P.at + 0.02);
  // Room name in teal letters on the bulkhead, facing the main lab, and a plate inside
  const name = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 0.26),
    new THREE.MeshBasicMaterial({ map: signTex("CLINICAL & ANALYTICAL INSTRUMENT ROOM", "transparent", "#1f8a7e", 2048, 104), transparent: true, toneMapped: false }),
  );
  name.position.set(0, 3.3, P.at - 0.061);
  name.rotation.y = Math.PI;
  group.add(name);
}

/* ================================================================== floors */

/** Resin colour in the middle of each room, and of the darker band round its walls. */
const FLOORS: Record<RoomId, { base: string; band: string }> = {
  lab: { base: "#b3bcc4", band: "#87929b" },
  stockroom: { base: "#99a2a9", band: "#727d86" },
  store: { base: "#b6bfc7", band: "#8b96a0" },
  instruments: { base: "#bcc5cd", band: "#94a0aa" },
};

/**
 * One floor per room, all in the same flaked resin. The band and the shade where the floor meets
 * the walls are colours at the corners of a coarse grid, so they stay sharp however close you look.
 */
function buildFloors(group: THREE.Group, floors: THREE.Mesh[], mats: THREE.MeshStandardMaterial[]) {
  const smooth = new THREE.MeshStandardMaterial({ map: epoxy(), vertexColors: true, roughness: 0.34 });
  const gritty = new THREE.MeshStandardMaterial({ map: epoxy(), vertexColors: true, roughness: 0.72 });
  mats.push(smooth, gritty);
  const BAND = 0.3;
  const steps = [0, 0.05, 0.12, 0.22, BAND, BAND + 0.004, 0.42, 0.7];
  for (const r of ROOMS) {
    const [ix0, ix1, iz0, iz1] = innerRect(r.id);
    const lines = (lo: number, hi: number, a: number, c: number) => [lo, ...steps.map((s) => a + s), ...steps.map((s) => c - s).reverse(), hi].filter((v, i, all) => i === 0 || v > all[i - 1] + 1e-6);
    const xs = lines(r.minX, r.maxX, ix0, ix1);
    const zs = lines(r.minZ, r.maxZ, iz0, iz1);
    const base = new THREE.Color(FLOORS[r.id].base);
    const band = new THREE.Color(FLOORS[r.id].band);
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const index: number[] = [];
    for (const z of zs)
      for (const x of xs) {
        const d = Math.max(0, Math.min(x - ix0, ix1 - x, z - iz0, iz1 - z));
        const shade = 1 - 0.42 * Math.max(0, 1 - d / 0.7) ** 2.2;
        const c = d <= BAND + 0.001 ? band : base;
        pos.push(x, 0, z);
        nor.push(0, 1, 0);
        uv.push(x / 1.1, z / 1.1);
        col.push(c.r * shade, c.g * shade, c.b * shade);
      }
    const n = xs.length;
    for (let j = 0; j + 1 < zs.length; j++)
      for (let i = 0; i + 1 < n; i++) {
        const k = j * n + i;
        index.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(index);
    const f = new THREE.Mesh(g, r.id === "stockroom" ? gritty : smooth);
    // Shadows fall on a floor; it has nothing below it to shade.
    f.receiveShadow = true;
    f.userData.shadowed = true;
    f.userData.floor = r.id;
    floors.push(f);
    group.add(f);
  }
}

/* ================================================================== baked shade and glow */

/** Shade in the corners of each room, glow round the ceiling lights, and daylight inside the window. */
function buildShade(): THREE.Mesh {
  const s = new Shade();
  const E = 0.003;
  for (const r of ROOMS) {
    const [x0, x1, z0, z1] = innerRect(r.id);
    const y1 = ROOM_CEILING[r.id];
    const lab = r.id === "lab";
    // Upright corners; the lab's front corners stop short of the entrance and the glass partition.
    for (const [x, sx] of [
      [x0 + E, 1],
      [x1 - E, -1],
    ])
      for (const [z, sz] of [
        [z0 + E, 1],
        [z1 - E, -1],
      ]) {
        const front = lab && sz < 0;
        const reach = front ? 0.12 : 0.34;
        s.strip([x, 0.1, z], [0, y1 - 0.1, 0], [0, 0, sz * reach], 0.24);
        if (!front) s.strip([x, 0.1, z], [0, y1 - 0.1, 0], [sx * reach, 0, 0], 0.24);
      }
    // Under the ceiling, and on it.
    const drop = 0.26;
    s.strip([x0, y1, z0 + E], [x1 - x0, 0, 0], [0, -drop, 0], 0.2);
    if (!lab) s.strip([x0, y1, z1 - E], [x1 - x0, 0, 0], [0, -drop, 0], 0.2);
    s.strip([x0 + E, y1, z0], [0, 0, z1 - z0], [0, -drop, 0], 0.2);
    s.strip([x1 - E, y1, z0], [0, 0, z1 - z0], [0, -drop, 0], 0.2);
    const y = y1 - E;
    s.strip([x0, y, z0], [x1 - x0, 0, 0], [0, 0, 0.5], 0.2);
    s.strip([x0, y, z1], [x1 - x0, 0, 0], [0, 0, -0.5], 0.2);
    s.strip([x0, y, z0], [0, 0, z1 - z0], [0.5, 0, 0], 0.2);
    s.strip([x1, y, z0], [0, 0, z1 - z0], [-0.5, 0, 0], 0.2);
  }
  for (const [y, w, d, xs, zs] of [
    [ROOM_CEILING.stockroom, 0.6, 1.2, [-12.3, -9.9], [-4.2, -1.2, 1.2]],
    [ROOM_CEILING.store, 0.6, 1.2, [9.9, 12.3], [-4.2, -1.2, 1.2]],
    [ROOM_CEILING.instruments, 0.6, 0.6, [-6.3, -3.9, -1.5, 0.9, 3.3, 5.7], [7.5, 9.9, 12.3]],
  ] as [number, number, number, number[], number[]][])
    for (const x of xs) for (const z of zs) s.around(x - w / 2, x + w / 2, z - d / 2, z + d / 2, y - E, 0.45, 0.5, true);
  // Daylight on the floor inside the east window, broken by its glazing bars.
  const east = WINDOWS.find((w) => w.id === "lab-east")!;
  const pane = (east.to - east.from) / east.panes;
  for (let i = 0; i < east.panes; i++) s.strip([east.at - 0.35, 0.002, east.from + i * pane + 0.05], [0, 0, pane - 0.1], [-1.9, 0, -0.5], 0.3, 0, true);
  return s.mesh("shell:shade");
}

/* ================================================================== ceilings and services */

/** Lay-in ceiling with fittings placed on its 600 mm grid. */
function layIn(b: Batch, id: RoomId, fittings: { key: ArchKey; x: number; z: number; w: number; d: number }[]) {
  const [x0, x1, z0, z1] = innerRect(id);
  const y = ROOM_CEILING[id];
  b.down("layin", (x0 + x1) / 2, y, (z0 + z1) / 2, x1 - x0, z1 - z0);
  for (const f of fittings) b.down(f.key, f.x, y - 0.004, f.z, f.w, f.d);
  // Sprinkler heads and a smoke detector
  for (const [sx, sz] of [
    [x0 + (x1 - x0) * 0.3, z0 + (z1 - z0) * 0.35],
    [x0 + (x1 - x0) * 0.7, z0 + (z1 - z0) * 0.7],
  ]) {
    b.cyl("steel", sx, sz, y - 0.05, y, 0.01);
    b.cyl("steel", sx, sz, y - 0.055, y - 0.05, 0.03, 10);
  }
  b.cyl("white", (x0 + x1) / 2 + 0.3, (z0 + z1) / 2 + 0.3, y - 0.05, y, 0.06, 16);
}

function buildCeilings(b: Batch) {
  const ys = ROOF;
  /* ---- main lab: open soffit with organised services (media-ceiling reference) ---- */
  // Down-stand beams across the lab between the bench rows
  for (const z of [-3.4, 0.7, 4.4]) b.box("soffit", -8, 3.15, z - 0.175, 8, ys, z + 0.175);
  // Supply ducts over each pair of islands, with flanges every 1.5 m
  for (const z of [-1.2, 2.6]) {
    b.box("galv", -8, 3.22, z - 0.3, 8, 3.52, z + 0.3);
    for (let x = -7.25; x < 8; x += 1.5) b.box("galv", x - 0.015, 3.2, z - 0.32, x + 0.015, 3.54, z + 0.32);
    for (let x = -7.25; x < 8; x += 3) {
      b.cyl("galv", x, z - 0.24, 3.52, ys, 0.008);
      b.cyl("galv", x, z + 0.24, 3.52, ys, 0.008);
    }
  }
  // Cable trays (ladder type), hung on rods
  for (const z of [-3.0, 0.2]) {
    b.box("galv", -7.9, 3.0, z - 0.15, 7.9, 3.008, z + 0.15);
    b.box("galv", -7.9, 3.0, z - 0.15, 7.9, 3.07, z - 0.14);
    b.box("galv", -7.9, 3.0, z + 0.14, 7.9, 3.07, z + 0.15);
    for (let x = -7.5; x < 8; x += 1.5) {
      b.cyl("galv", x, z - 0.13, 3.07, ys, 0.006);
      b.cyl("galv", x, z + 0.13, 3.07, ys, 0.006);
    }
  }
  // Media-ceiling frames over each island: an aluminium grid, a white air beam with swirl
  // diffusers down the middle, LED panels in the side cells, and a drop from the supply duct.
  for (const isl of ISLANDS) {
    const cx = isl.cx;
    const cz = isl.cz;
    const hx = 1.8;
    const hz = 1.05;
    const fy0 = 2.9;
    const fy1 = 3.0;
    b.box("alu", cx - hx, fy0, cz - hz, cx + hx, fy1, cz - hz + 0.05);
    b.box("alu", cx - hx, fy0, cz + hz - 0.05, cx + hx, fy1, cz + hz);
    b.box("alu", cx - hx, fy0, cz - hz, cx - hx + 0.05, fy1, cz + hz);
    b.box("alu", cx + hx - 0.05, fy0, cz - hz, cx + hx, fy1, cz + hz);
    for (let k = 1; k < 4; k++) {
      const x = cx - hx + k * 0.9;
      b.box("alu", x - 0.02, fy0 + 0.02, cz - hz, x + 0.02, fy1, cz + hz);
    }
    b.box("white", cx - hx, 2.88, cz - 0.3, cx + hx, fy1, cz + 0.3);
    for (const dx of [-0.9, 0.9]) {
      b.down("swirl", cx + dx, 2.879, cz, 0.5, 0.5);
      b.cyl("galv", cx + dx, cz, fy1, 3.22, 0.1, 12);
    }
    for (let k = 0; k < 4; k++) {
      const x = cx - hx + 0.45 + k * 0.9;
      for (const s of [-1, 1]) b.down("light", x, 2.902, cz + s * 0.675, 0.7, 0.42);
    }
    for (const [x, z] of [
      [cx - hx + 0.03, cz - hz + 0.03],
      [cx + hx - 0.03, cz - hz + 0.03],
      [cx - hx + 0.03, cz + hz - 0.03],
      [cx + hx - 0.03, cz + hz - 0.03],
    ])
      b.cyl("galv", x, z, fy1, ys, 0.008);
  }
  // Linear pendant along the back-wall work zone, and down the central aisle
  const pendant = (axis: "x" | "z", a: number, c: number, at: number) => {
    const y = 2.75;
    if (axis === "x") {
      b.box("alu", a, y, at - 0.04, c, y + 0.08, at + 0.04);
      b.down("light", (a + c) / 2, y - 0.001, at, c - a - 0.04, 0.06);
      for (let x = a + 0.3; x < c; x += 2.4) b.cyl("steel", x, at, y + 0.08, ys, 0.004, 6);
    } else {
      b.box("alu", at - 0.04, y, a, at + 0.04, y + 0.08, c);
      b.down("light", at, y - 0.001, (a + c) / 2, 0.06, c - a - 0.04);
      for (let z = a + 0.3; z < c; z += 2.4) b.cyl("steel", at, z, y + 0.08, ys, 0.004, 6);
    }
  };
  pendant("x", -7.4, -0.5, -4.9);
  pendant("x", 0.5, 7.4, -4.9);
  pendant("z", -3.0, 4.2, 0);
  // Extract ducts rising from the fume cupboards
  for (const f of FUME_CUPBOARDS) b.box("galv", f.cx - 0.16, 2.645, f.cz - 0.32, f.cx + 0.16, ys, f.cz + 0.0);
  // Write-up zone: a slatted timber raft with downlights (the overall-appearance reference)
  const rz0 = 4.6;
  const rz1 = 5.85;
  b.box("felt", -6.6, 3.0, rz0, 6.6, 3.02, rz1);
  for (let x = -6.55; x <= 6.56; x += 0.1) b.box("slat", x - 0.025, 2.92, rz0, x + 0.025, 3.0, rz1);
  for (let x = -6.0; x <= 6.01; x += 1.2)
    for (const z of [4.9, 5.55]) {
      const g = new THREE.CircleGeometry(0.06, 16);
      g.rotateX(Math.PI / 2);
      g.translate(x, 2.915, z);
      b.add("light", g);
    }
  for (const [x, z] of [
    [-6.4, rz0 + 0.1],
    [6.4, rz0 + 0.1],
    [-6.4, rz1 - 0.1],
    [6.4, rz1 - 0.1],
  ])
    b.cyl("steel", x, z, 3.02, ys, 0.006);
  // Sprinkler heads below the soffit, clear of the beams, ducts and trays
  for (const x of [-6, -2, 2, 6])
    for (const z of [-4.6, -2.0, 1.2, 3.9]) {
      b.cyl("steel", x, z, ys - 0.12, ys, 0.008);
      b.cyl("steel", x, z, ys - 0.125, ys - 0.12, 0.028, 10);
    }
  // Air return grilles high on the side walls
  for (const z of [-4.2, 1.3]) {
    b.box("grille", -8, 3.15, z - 0.45, -7.985, 3.45, z + 0.45);
    b.box("grille", 7.985, 3.15, z - 0.45, 8, 3.45, z + 0.45);
  }

  /* ---- stockroom: sealed lay-in ceiling with extract grilles ---- */
  const tro = (x: number, z: number) => ({ key: "troffer" as ArchKey, x, z, w: 0.6, d: 1.2 });
  layIn(b, "stockroom", [
    tro(-12.3, -4.2),
    tro(-9.9, -4.2),
    tro(-12.3, -1.2),
    tro(-9.9, -1.2),
    tro(-12.3, 1.2),
    tro(-9.9, 1.2),
    { key: "grille", x: -11.1, z: -2.7, w: 0.6, d: 0.6 },
    { key: "grille", x: -10.5, z: -5.1, w: 0.6, d: 0.6 },
    { key: "access", x: -12.9, z: 0.3, w: 0.6, d: 0.6 },
  ]);
  /* ---- equipment store ---- */
  layIn(b, "store", [
    tro(9.9, -4.2),
    tro(12.3, -4.2),
    tro(9.9, -1.2),
    tro(12.3, -1.2),
    tro(9.9, 1.2),
    tro(12.3, 1.2),
    { key: "squareDiffuser", x: 11.1, z: -2.7, w: 0.6, d: 0.6 },
    { key: "grille", x: 11.1, z: 0.3, w: 0.6, d: 0.6 },
    { key: "access", x: 13.5, z: -5.1, w: 0.6, d: 0.6 },
  ]);
  /* ---- instrument room: lay-in with 600 mm LED panels and swirl diffusers (glass-box reference) ---- */
  const fits: { key: ArchKey; x: number; z: number; w: number; d: number }[] = [];
  for (const x of [-6.3, -3.9, -1.5, 0.9, 3.3, 5.7]) for (const z of [7.5, 9.9, 12.3]) fits.push({ key: "troffer", x, z, w: 0.6, d: 0.6 });
  for (const x of [-5.1, 2.1]) for (const z of [8.7, 11.1]) fits.push({ key: "swirl", x, z, w: 0.6, d: 0.6 });
  fits.push({ key: "grille", x: -0.3, z: 13.5, w: 0.6, d: 0.6 }, { key: "grille", x: 4.5, z: 13.5, w: 0.6, d: 0.6 }, { key: "access", x: 6.9, z: 6.9, w: 0.6, d: 0.6 });
  layIn(b, "instruments", fits);
}

/* ================================================================== outside */

function buildOutside(group: THREE.Group, mats: Record<ArchKey, THREE.Material>, own: THREE.Material[]) {
  const b = new Batch();
  // Paved apron round the building and a path from the entrance
  b.box("paving", -20, -0.05, -10, 20, -0.04, 18);
  b.box("paving", -60, -0.05, 3.6, -20, -0.04, 6.4);
  b.build(mats, group, "outside");
  // Grass to the horizon (fog fades its edge into the sky)
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex(), roughness: 1 });
  grassMat.map!.repeat.set(40, 40);
  own.push(grassMat);
  const grass = new THREE.Mesh(new THREE.CircleGeometry(95, 48), grassMat);
  grass.rotation.x = -Math.PI / 2;
  grass.position.set(0, -0.08, 4);
  group.add(grass);
  // Trees, instanced
  const r = rng(77);
  const spots: [number, number][] = [];
  const ring = (cx: number, cz: number, w: number, d: number, n: number) => {
    for (let i = 0; i < n; i++) spots.push([cx + (r() - 0.5) * w, cz + (r() - 0.5) * d]);
  };
  ring(27, 4, 12, 26, 12);
  ring(-27, 8, 12, 26, 10);
  ring(0, 25, 34, 8, 10);
  ring(0, -18, 40, 8, 12);
  const trunkMat = new THREE.MeshStandardMaterial({ color: "#6b5440", roughness: 0.9 });
  const crownMat = new THREE.MeshLambertMaterial({ color: "#ffffff", map: leafTex(), emissive: "#31451f", emissiveIntensity: 0.35 });
  own.push(trunkMat, crownMat);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.18, 2.4, 7), trunkMat, spots.length);
  // A lumpy ball, dappled with leaves.
  const crown = mergeVertices(new THREE.IcosahedronGeometry(1.6, 1).deleteAttribute("uv").deleteAttribute("normal"));
  const cp = crown.getAttribute("position");
  const cuv = new Float32Array(cp.count * 2);
  for (let i = 0; i < cp.count; i++) {
    cuv[i * 2] = (cp.getX(i) + cp.getZ(i) * 0.7) / 1.5;
    cuv[i * 2 + 1] = (cp.getY(i) + cp.getZ(i) * 0.7) / 1.5;
    const k = 0.82 + r() * 0.34;
    cp.setXYZ(i, cp.getX(i) * k, cp.getY(i) * k, cp.getZ(i) * k);
  }
  crown.setAttribute("uv", new THREE.BufferAttribute(cuv, 2));
  crown.computeVertexNormals();
  const crowns = new THREE.InstancedMesh(crown, crownMat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const c = new THREE.Color();
  spots.forEach(([x, z], i) => {
    const k = 0.8 + r() * 0.7;
    m.compose(new THREE.Vector3(x, 1.2 * k, z), q, s.set(k, k, k));
    trunks.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(x, 3.1 * k, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6), s.set(k * (1 + r() * 0.3), k * (0.9 + r() * 0.4), k * (1 + r() * 0.3)));
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, c.setHSL(0.27 + r() * 0.06, 0.32 + r() * 0.15, 0.3 + r() * 0.1));
    q.identity();
  });
  group.add(trunks, crowns);
  // Neighbouring campus buildings
  const campusMat = new THREE.MeshStandardMaterial({ color: "#ffffff", map: campusTex(), roughness: 0.6 });
  own.push(campusMat);
  for (const [x, z, w, d, h] of [
    [44, 2, 14, 26, 13],
    [36, 28, 18, 10, 9],
    [-44, 8, 14, 24, 11],
    [4, -38, 36, 12, 12],
    [-8, 42, 30, 10, 10],
  ]) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (Math.max(w, d) / 12), uv.getY(i) * (h / 12));
    campusMat.map!.wrapS = campusMat.map!.wrapT = THREE.RepeatWrapping;
    const bld = new THREE.Mesh(geo, campusMat);
    bld.position.set(x, h / 2 - 0.05, z);
    group.add(bld);
  }
}

/* ================================================================== the building */

export interface Building {
  group: THREE.Group;
  /** One floor mesh per room, tagged userData.floor = room id (tap-to-go uses them). */
  floors: THREE.Mesh[];
  /** Materials that should reflect the environment map. */
  reflective: THREE.MeshStandardMaterial[];
  dispose(): void;
}

export function buildBuilding(): Building {
  const group = new THREE.Group();
  group.name = "building";
  const mats = makeMaterials();
  const floors: THREE.Mesh[] = [];
  const floorMats: THREE.MeshStandardMaterial[] = [];
  const own: THREE.Material[] = [];
  const b = new Batch();
  buildWalls(b);
  buildSkirting(b);
  for (const w of WINDOWS) buildWindow(b, w);
  buildDoors(b, group);
  buildPartition(b, group);
  buildCeilings(b);
  b.build(mats, group, "shell");
  const shade = buildShade();
  group.add(shade);
  own.push(shade.material as THREE.Material);
  buildFloors(group, floors, floorMats);
  buildOutside(group, mats, own);
  const reflective = [mats.glass, mats.glassBand, mats.alu, mats.steel, mats.galv, mats.vision, mats.steelDoor, ...floorMats] as THREE.MeshStandardMaterial[];
  return {
    group,
    floors,
    reflective,
    dispose() {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
      });
      for (const m of [...Object.values(mats), ...floorMats, ...own]) {
        const map = (m as THREE.MeshStandardMaterial).map;
        if (map) map.dispose();
        m.dispose();
      }
    },
  };
}

export { canvasTex, rng };

/** Sky, and haze on the horizon. Reflections and light are in stage.ts. */
export function decorateScene(scene: THREE.Scene) {
  scene.background = skyTexture();
  // The fog starts beyond the far end of the building, so it only softens the horizon outside.
  scene.fog = new THREE.Fog("#dfe8ee", 34, 80);
}
