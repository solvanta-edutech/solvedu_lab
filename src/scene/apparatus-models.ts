/**
 * 3D models of lab apparatus, real size in metres, origin at the base centre, front towards +z.
 * Used in the equipment store, on the side bench, and (some) as working kit at the bench.
 *
 * Stage 4A correction: rebuilt to match the redesigned laboratory: borosilicate glass with
 * printed graduations, PTFE stopcocks, brushed stainless steel, cast stands, white instrument
 * housings with dark sloped control panels and real displays.
 *
 * Edges are rounded and corners turned (parts.ts), print is on small textures, and the parts of a
 * model that share a material are joined, so each item is only a few draw calls.
 *
 * Contracts the bench code relies on (keep them when changing a model):
 *   - every display is a `screen()` mesh (userData.screen), so setScreenText updates it;
 *   - userData.height is the model's height;
 *   - hotplate: the heating top is tagged userData.heatTop, its top face at 0.1 m;
 *   - waterbath: open tank, vessels stand on its floor at 0.03 m;
 *   - tripod: the gauze top at about 0.206 m;
 *   - balance: the pan (r 0.065) at (0, 0.07–0.076, -0.03), where the weighing boat sits;
 *   - volflask: its glass profile is unchanged (the bench fits a liquid to it).
 */
import * as THREE from "three";
import { bend, BRASS, CAST as cast, CHROME as chrome, fuse, HOLE, live, plastic, printTexture, ribbedHose, rodBetween, roundedBox, RUBBER as rubber, STEEL as steel, turned, type RP } from "./parts";

const SEG = 28;
const glass = new THREE.MeshStandardMaterial({
  color: "#e2f1fa",
  transparent: true,
  opacity: 0.16,
  roughness: 0.04,
  metalness: 0,
  side: THREE.DoubleSide,
  depthWrite: false,
});
// Glass is clear face on and shows its edges, where you look along the wall.
glass.onBeforeCompile = (sh) => {
  sh.fragmentShader = sh.fragmentShader.replace(
    "#include <opaque_fragment>",
    "float edge = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.5);\n  diffuseColor.a = mix(diffuseColor.a, 0.72, edge);\n#include <opaque_fragment>",
  );
};
const panel = plastic("#1e262c", 0.4);
const housing = plastic("#dde1e4", 0.42);
const housing2 = plastic("#ccd3d9", 0.45);
const key = plastic("#cfd6db", 0.4);
const ptfe = plastic("#f6f7f7", 0.35);
const blueKey = plastic("#2c6fbf", 0.4);
const porcelain = new THREE.MeshStandardMaterial({ color: "#f7f5ef", roughness: 0.18, side: THREE.DoubleSide });
const enamel = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
const marks = new THREE.MeshBasicMaterial({ color: "#2a3a48", side: THREE.DoubleSide });
const water = new THREE.MeshStandardMaterial({ color: "#9fd0ee", transparent: true, opacity: 0.34, roughness: 0.04, depthWrite: false });

/** Lathe from (radius, height) pairs, in metres. */
function lathe(profile: RP[], mat: THREE.Material = glass, seg = SEG) {
  return turned(profile, mat, seg);
}

/** Offset a part (cyl/box already sit on their base, so this moves the base). */
function at<T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T {
  o.position.x += x;
  o.position.y += y;
  o.position.z += z;
  return o;
}

function cyl(rt: number, rb: number, h: number, mat: THREE.Material, seg = 14) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.y = h / 2;
  return m;
}

/** A horizontal cylinder along x, centred at (x, y, z). */
function rodX(r: number, len: number, mat: THREE.Material, x: number, y: number, z: number, seg = 10) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.rotation.z = Math.PI / 2;
  m.position.set(x, y, z);
  return m;
}

function box(w: number, h: number, d: number, mat: THREE.Material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.y = h / 2;
  return m;
}

/** A box with softly rounded edges (instrument housings). */
function rbox(w: number, h: number, d: number, mat: THREE.Material, r = 0.008, steps = 1) {
  const m = roundedBox(w, h, d, mat, r, steps);
  m.position.y = h / 2;
  return m;
}

/** Thin graduation ticks up a tube (z offset = tube radius), on the front. */
function ticks(g: THREE.Group, r: number, y0: number, y1: number, n: number, mat: THREE.Material = marks) {
  for (let i = 0; i <= n; i++) {
    const major = i % 5 === 0;
    const t = new THREE.Mesh(new THREE.PlaneGeometry(major ? 0.006 : 0.0035, 0.0007), mat);
    t.position.set(0, y0 + ((y1 - y0) * i) / n, r + 0.0009);
    g.add(t);
  }
}

/** A printed white marking patch wrapped round the front of a round vessel. */
function patch(r: number, y0: number, h: number, arc = 0.9) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.0004, r + 0.0004, h, 12, 1, true, -arc / 2, arc), enamel);
  m.position.y = y0 + h / 2;
  return m;
}

/** A small printed label (wash bottle, instruments). */
function labelPlane(w: number, h: number, text: string, bg = "#ffffff", fg = "#1f3b57") {
  const H = Math.round((512 * h) / w);
  const tex = printTexture(512, H, (x) => {
    x.fillStyle = bg;
    x.fillRect(0, 0, 512, H);
    x.fillStyle = fg;
    x.font = `700 ${Math.round(H * 0.46)}px system-ui, sans-serif`;
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(text, 256, H / 2 + 2, 470);
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }));
}

/** What is printed on a control panel, drawn in millimetres from the panel's centre (x right, y up). */
function printed(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, bg = "#1e262c") {
  const k = 1024 / (w * 1000);
  const tex = printTexture(1024, Math.round(h * 1000 * k), (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 1024, h * 1000 * k);
    g.setTransform(k, 0, 0, k, 512, (h * 1000 * k) / 2);
    g.fillStyle = g.strokeStyle = "#e8eef2";
    g.textAlign = "center";
    g.textBaseline = "middle";
    draw(g);
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 }));
}

const words = (g: CanvasRenderingContext2D, text: string, x: number, y: number, mm: number, weight = 600) => {
  g.font = `${weight} ${mm}px system-ui, sans-serif`;
  g.fillText(text, x, -y);
};

/* ---------- displays ---------- */

interface Screen {
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  text: string;
  /** A reflective LCD with segment digits, or a lit colour panel (the large analysers). */
  lit: boolean;
}

/** Segments a–g (top, right ×2, bottom, left ×2, middle) lit for each character a meter can show. */
const SEGMENTS: Record<string, string> = { 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg", "-": "g" };

function digit(g: CanvasRenderingContext2D, ch: string, x: number, y: number, w: number, h: number) {
  const on = SEGMENTS[ch] ?? "";
  const t = h * 0.13;
  const bar = (x0: number, y0: number, x1: number, y1: number) => {
    const flat = y0 === y1;
    const e = t / 2;
    g.beginPath();
    const q = flat
      ? [[x0 + e, y0 - e], [x1 - e, y0 - e], [x1, y0], [x1 - e, y0 + e], [x0 + e, y0 + e], [x0, y0]]
      : [[x0 - e, y0 + e], [x0, y0], [x0 + e, y0 + e], [x0 + e, y1 - e], [x0, y1], [x0 - e, y1 - e]];
    // Meter digits lean a little to the right.
    q.forEach(([px, py], i) => g[i ? "lineTo" : "moveTo"](px + (y + h - py) * 0.07, py));
    g.fill();
  };
  const [l, r, a, m, b] = [x + t / 2, x + w - t / 2, y + t / 2, y + h / 2, y + h - t / 2];
  const gap = t * 0.12;
  const at: Record<string, [number, number, number, number]> = {
    a: [l + gap, a, r - gap, a], b: [r, a + gap, r, m - gap], c: [r, m + gap, r, b - gap], d: [l + gap, b, r - gap, b],
    e: [l, m + gap, l, b - gap], f: [l, a + gap, l, m - gap], g: [l + gap, m, r - gap, m],
  };
  for (const s of "abcdefg") {
    g.fillStyle = on.includes(s) ? "#141c18" : "rgba(20,30,24,.055)"; // unlit segments just show on a real LCD
    bar(...at[s]);
  }
}

function drawScreen(s: Screen) {
  const { width: W, height: H } = s.canvas;
  const g = s.canvas.getContext("2d")!;
  g.textBaseline = "middle";
  const m = /^\s*(-?[\d.:]+)\s*(\D*)$/.exec(s.text);
  if (s.lit || !m) {
    g.fillStyle = s.lit ? "#0f2233" : "#c3cfb9";
    g.fillRect(0, 0, W, H);
    g.fillStyle = s.lit ? "#e9f6ff" : "#141c18";
    g.textAlign = "center";
    g.font = `600 ${Math.round(H * 0.5)}px system-ui, sans-serif`;
    g.fillText(s.text, W / 2, H * 0.53, W * 0.9);
  } else {
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#a9b7a0");
    bg.addColorStop(0.16, "#c6d2bc");
    bg.addColorStop(1, "#cdd8c4");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    const [, num, unit] = m;
    // As tall as fits: narrow displays with long numbers get smaller digits.
    const digits = num.replace(/[.:]/g, "").length;
    const points = num.length - digits;
    const wide = digits * 0.66 + points * 0.2 + (unit ? 0.2 + unit.length * 0.3 : 0);
    const h = Math.min(H * 0.68, (W * 0.9) / wide);
    let x = (W - wide * h) / 2;
    const y = (H - h) / 2;
    for (const ch of num) {
      if (ch === "." || ch === ":") {
        g.fillStyle = "#141c18";
        const e = h * 0.12;
        for (const py of ch === "." ? [y + h - e] : [y + h * 0.28, y + h * 0.66]) g.fillRect(x, py, e, e);
        x += h * 0.2;
      } else {
        digit(g, ch, x, y, h * 0.54, h);
        x += h * 0.66;
      }
    }
    if (unit) {
      g.fillStyle = "#141c18";
      g.textAlign = "left";
      g.font = `600 ${Math.round(h * 0.52)}px system-ui, sans-serif`;
      g.fillText(unit, x + h * 0.12, y + h * 0.74, W - x - h * 0.14);
    }
  }
  s.tex.needsUpdate = true;
}

export function screen(w: number, h: number, text: string, lit = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = Math.round((384 * h) / w);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
  const s: Screen = { canvas, tex, text, lit };
  drawScreen(s);
  m.userData.screen = s;
  return live(m);
}

/** Change the digits on an apparatus display (water bath, balance, meters). */
export function setScreenText(obj: THREE.Object3D, text: string) {
  obj.traverse((o) => {
    const s = o.userData.screen as Screen | undefined;
    if (!s || s.text === text) return;
    s.text = text;
    drawScreen(s);
  });
}

/** A display in a dark bezel, facing +z, its glass at z. */
function bezelScreen(g: THREE.Object3D, w: number, h: number, text: string, x: number, y: number, z: number) {
  const b = roundedBox(w + 0.008, h + 0.008, 0.004, plastic("#12181d", 0.3), 0.0018);
  b.position.set(x, y, z - 0.0022);
  const s = screen(w, h, text);
  s.position.set(x, y, z);
  g.add(b, s);
}

/** Push buttons facing +z: raised keys with rounded edges. */
function buttons(g: THREE.Object3D, xs: number[], y: number, z: number, w = 0.012, h = 0.01, mat: THREE.Material = key) {
  for (const x of xs) {
    const b = roundedBox(w, h, 0.004, mat, 0.0016);
    b.position.set(x, y, z);
    g.add(b);
  }
}

/** Rubber feet under a housing. */
function feet(g: THREE.Object3D, w: number, d: number, r = 0.008) {
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) g.add(at(cyl(r, r * 0.85, 0.004, rubber, 10), x, 0, z));
}

/** A bench instrument's case: a side profile (z, y; anticlockwise) drawn out to width w, with rounded edges. */
function moulded(w: number, side: RP[], mat: THREE.Material, r = 0.004) {
  const shape = new THREE.Shape();
  // The outline is drawn in by the bevel it gets back, so the faces end up exactly where `side` puts them.
  const out = side.map(([z, y]) => new THREE.Vector2(z, y));
  const pts = out.map((p, i) => {
    const d0 = p.clone().sub(out[(i + out.length - 1) % out.length]).normalize();
    const d1 = out[(i + 1) % out.length].clone().sub(p).normalize();
    // (anticlockwise outline: the inside is to the left of each edge)
    const inward = new THREE.Vector2(-d0.y - d1.y, d0.x + d1.x);
    return p.clone().addScaledVector(inward, r / (1 + d0.dot(d1)));
  });
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = p.clone().add(pts[(i + n - 1) % n].clone().sub(p).setLength(r * 1.2));
    const b = p.clone().add(pts[(i + 1) % n].clone().sub(p).setLength(r * 1.2));
    if (i) shape.lineTo(a.x, a.y);
    else shape.moveTo(a.x, a.y);
    shape.quadraticCurveTo(p.x, p.y, b.x, b.y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w - 2 * r, bevelSize: r, bevelThickness: r, bevelSegments: 1, curveSegments: 2 });
  geo.translate(0, 0, -(w - 2 * r) / 2);
  geo.rotateY(-Math.PI / 2); // the profile's x (depth) becomes +z
  return new THREE.Mesh(geo, mat);
}

/** A retort stand: a cast base and a steel rod (rod at x, z). */
function retortStand(g: THREE.Group, h: number, rodX0 = -0.07, rodZ = -0.05, baseW = 0.2, baseD = 0.13) {
  g.add(at(rbox(baseW, 0.013, baseD, cast, 0.004), 0, 0.003, rodZ + 0.03));
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(at(cyl(0.008, 0.008, 0.004, rubber, 8), x * (baseW / 2 - 0.014), 0, rodZ + 0.03 + z * (baseD / 2 - 0.014)));
  g.add(at(lathe([[0.0062, 0], [0.0062, h - 0.002], [0.0045, h], [0, h]], steel, 12), rodX0, 0.016, rodZ));
  const nut = cyl(0.0115, 0.0115, 0.005, chrome, 6);
  g.add(at(nut, rodX0, 0.016, rodZ)); // the nut that locks the rod in its base
}

/** A boss head and a clamp arm reaching from the rod to x = 0 at height y. */
function bossClamp(g: THREE.Group, rodX0: number, y: number, z: number, jawR = 0.012) {
  g.add(at(rbox(0.026, 0.026, 0.026, cast, 0.005), rodX0, y - 0.013, z));
  // thumbscrews: one grips the rod, one the clamp arm
  const screw = (x: number, yy: number, zz: number) => {
    g.add(rodBetween(new THREE.Vector3(x, yy, zz), new THREE.Vector3(x, yy, zz + 0.014), 0.0028, chrome, 8));
    g.add(at(rbox(0.016, 0.007, 0.003, chrome, 0.0014), x, yy - 0.0035, zz + 0.015));
  };
  screw(rodX0, y, z + 0.012);
  g.add(rodX(0.004, Math.abs(rodX0), steel, rodX0 / 2, y, z));
  // two cork-red lined jaws either side of the held vessel
  for (const s of [-1, 1]) g.add(at(rbox(0.008, 0.022, 0.012, plastic("#c0392b", 0.7), 0.002), s * jawR, y - 0.011, z));
}

/** A PTFE stopcock across a vertical glass tube at height y: barrel with a blue key. */
function stopcock(g: THREE.Group, y: number, r = 0.006) {
  g.add(rodX(r * 1.3, 0.028, ptfe, 0, y, 0, 14));
  g.add(at(rbox(0.004, 0.016, 0.02, blueKey, 0.0018), 0.016, y - 0.008, 0));
  g.add(rodX(0.0035, 0.006, blueKey, -0.017, y, 0));
}

/** A turned control knob with a white pointer line. */
function knob(g: THREE.Object3D, x: number, y: number, z: number, turn: number, r = 0.0135) {
  const k = new THREE.Group();
  const body = turned([[r * 1.12, 0], [r * 1.12, 0.002], [r * 0.95, 0.0028], [r * 0.86, 0.0095], [r * 0.78, 0.0108], [0, 0.011]], plastic("#2a3137", 0.35), 24);
  body.rotation.x = Math.PI / 2;
  const cap = turned([[r * 0.66, 0], [r * 0.62, 0.0008], [0, 0.0008]], chrome, 20);
  cap.rotation.x = Math.PI / 2;
  cap.position.z = 0.0109;
  const line = roundedBox(0.0018, r * 0.62, 0.0016, plastic("#ffffff", 0.5), 0.0005);
  line.position.set(0, r * 0.6, 0.0114);
  k.add(body, cap, line);
  k.rotation.z = turn;
  k.position.set(x, y, z);
  g.add(k);
}

/** Tick marks and numbers round a knob on a printed panel (mm). */
function dial(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.lineWidth = 0.45;
  for (let i = 0; i <= 10; i++) {
    const a = ((-135 + i * 27) * Math.PI) / 180;
    const [sx, cy] = [Math.sin(a), Math.cos(a)];
    g.beginPath();
    g.moveTo(x + sx * r, -(y + cy * r));
    g.lineTo(x + sx * (r + (i % 5 ? 1.3 : 2.2)), -(y + cy * (r + (i % 5 ? 1.3 : 2.2))));
    g.stroke();
    if (i % 5 === 0) words(g, String(i), x + sx * (r + 4.6), y + cy * (r + 4.2), 3.2);
  }
}

/** Woven wire: how much of each spot is wire, and light and shade on it. Far off, the mipmaps blend it to an even grey veil. */
let gauze: THREE.MeshStandardMaterial | undefined;
function gauzeMaterial() {
  if (gauze) return gauze;
  const N = 256;
  const cell = 32;
  const weave = (g: CanvasRenderingContext2D, wire: string, high: string, bg: string) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, N, N);
    const bar = (across: boolean, i: number, j: number) => {
      const o = i * cell + cell / 2;
      g.fillStyle = wire;
      if (across) g.fillRect(j * cell, o - 5, cell, 10);
      else g.fillRect(o - 5, j * cell, 10, cell);
      g.fillStyle = high;
      if (across) g.fillRect(j * cell, o - 3, cell, 3);
      else g.fillRect(o - 3, j * cell, 3, cell);
    };
    for (let i = 0; i < N / cell; i++) for (let j = 0; j < N / cell; j++) bar(true, i, j);
    // Every other crossing the upright wire passes over the level one.
    for (let i = 0; i < N / cell; i++)
      for (let j = 0; j < N / cell; j++) {
        if ((i + j) % 2) bar(false, i, j);
        else {
          g.fillStyle = wire;
          g.fillRect(i * cell + cell / 2 - 5, j * cell, 10, cell / 2 - 6);
          g.fillRect(i * cell + cell / 2 - 5, j * cell + cell / 2 + 6, 10, cell / 2 - 6);
        }
      }
  };
  const map = printTexture(N, N, (g) => weave(g, "#8b9297", "#dfe4e7", "#767d82"));
  const alphaMap = printTexture(N, N, (g) => weave(g, "#ffffff", "#ffffff", "#000000"));
  alphaMap.colorSpace = THREE.NoColorSpace;
  for (const t of [map, alphaMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(6, 6);
    t.anisotropy = 16;
  }
  return (gauze = new THREE.MeshStandardMaterial({ map, alphaMap, transparent: true, depthWrite: false, metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide, forceSinglePass: true }));
}

/**
 * A Bunsen burner without its hose: weighted cast base, chromed barrel, brass collar with its air
 * hole open to the front, and the gas inlet towards +x. The barrel's mouth is at `top`.
 */
export function bunsenBody(baseR: number, top: number, barrelR: number): THREE.Group {
  const g = new THREE.Group();
  g.add(lathe([[0, 0], [baseR * 0.97, 0], [baseR, 0.0015], [baseR, 0.0055], [baseR * 0.95, 0.0075], [baseR * 0.55, 0.0115], [barrelR * 2, 0.0145], [barrelR * 1.75, 0.02], [barrelR * 1.6, 0.0235]], cast, 26));
  g.add(lathe([[barrelR * 1.22, 0.0235], [barrelR * 1.22, 0.028], [barrelR, 0.029], [barrelR, top - 0.006], [barrelR * 1.13, top - 0.0045], [barrelR * 1.13, top - 0.0008], [barrelR * 1.04, top], [barrelR * 0.86, top], [barrelR * 0.82, top - 0.004]], chrome, 20));
  g.add(at(cyl(barrelR * 0.83, barrelR * 0.83, 0.001, HOLE, 16), 0, top - 0.005, 0)); // the dark bore
  // air collar: a sleeve with knurled ends
  const R = barrelR * 1.3;
  const y0 = 0.0275;
  g.add(at(lathe([[barrelR, 0], [R, 0.0004], [R, 0.0186], [barrelR, 0.019]], BRASS, 24), 0, y0, 0));
  for (const y of [y0 + 0.0005, y0 + 0.0155]) {
    const ring = new THREE.CylinderGeometry(R * 1.1, R * 1.1, 0.003, 32, 1, true);
    bend(ring, (v) => {
      if (Math.round((Math.atan2(v.z, v.x) / Math.PI) * 16) % 2) v.multiply(new THREE.Vector3(0.94, 1, 0.94));
    });
    const m = new THREE.Mesh(ring, BRASS);
    g.add(at(m, 0, y + 0.0015, 0));
  }
  for (const a of [0.35, Math.PI + 0.35]) {
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.0036, 14), HOLE);
    hole.position.set(Math.sin(a) * (R + 0.0005), y0 + 0.0095, Math.cos(a) * (R + 0.0005));
    hole.rotation.y = a;
    g.add(hole);
  }
  // gas inlet: a hexagon nut and a barbed spout
  const yIn = 0.0225;
  g.add(rodX(0.0058, 0.009, chrome, baseR * 0.36, yIn, 0, 6));
  const barb = lathe([[0.0036, 0], [0.0036, baseR * 0.45], [0.0048, baseR * 0.47], [0.0036, baseR * 0.6], [0.0048, baseR * 0.62], [0.0036, baseR * 0.78]], chrome, 12);
  barb.rotation.z = -Math.PI / 2;
  g.add(at(barb, baseR * 0.36, yIn, 0));
  return g;
}

const builders: Record<string, (size?: number) => THREE.Group> = {
  burette() {
    const g = new THREE.Group();
    retortStand(g, 0.75, -0.07, -0.05);
    bossClamp(g, -0.07, 0.6, -0.05, 0.009);
    // 50 cm³ burette: flared top, graduated column, PTFE stopcock, drawn-out tip
    const b = new THREE.Group();
    b.add(lathe([[0.0015, 0], [0.003, 0.03], [0.0055, 0.06], [0.0062, 0.075], [0.0062, 0.69], [0.0085, 0.72], [0.009, 0.725]], glass, 14));
    stopcock(b, 0.05);
    ticks(b, 0.0062, 0.14, 0.68, 50);
    b.add(at(cyl(0.0064, 0.0064, 0.012, plastic("#1f3b57"), 14), 0, 0.64, 0)); // printed band at the top
    g.add(at(b, 0, 0.05, -0.05));
    g.userData.height = 0.775;
    return g;
  },
  pipette() {
    const g = new THREE.Group();
    // A 25 cm³ bulb pipette with its filler, lying on a two-cradle rest.
    const p = new THREE.Group();
    p.add(lathe([[0.0012, 0], [0.0028, 0.02], [0.0028, 0.07], [0.011, 0.12], [0.012, 0.16], [0.011, 0.2], [0.0028, 0.25], [0.0028, 0.42], [0.0034, 0.425]], glass, 14));
    const mark = new THREE.Mesh(new THREE.TorusGeometry(0.0031, 0.0005, 4, 16), marks);
    mark.rotation.x = Math.PI / 2;
    mark.position.y = 0.36;
    p.add(mark);
    p.add(at(cyl(0.0045, 0.0045, 0.02, plastic("#1f3b57")), 0, 0.42, 0)); // filler socket
    p.add(at(turned([[0.0085, 0], [0.0095, 0.003], [0.0105, 0.05], [0.0095, 0.0545], [0, 0.055]], plastic("#2fa36b", 0.6), 18), 0, 0.44, 0)); // pipette pump body
    p.add(at(cyl(0.007, 0.007, 0.01, plastic("#e7ecef")), 0, 0.495, 0)); // thumb wheel
    p.rotation.z = Math.PI / 2;
    p.position.set(0.25, 0.022, 0);
    g.add(p);
    for (const x of [-0.16, 0.14]) {
      g.add(at(rbox(0.03, 0.012, 0.06, plastic("#cfd6db"), 0.003), x, 0, 0));
      g.add(at(box(0.03, 0.012, 0.006, plastic("#cfd6db")), x, 0.012, -0.012));
      g.add(at(box(0.03, 0.012, 0.006, plastic("#cfd6db")), x, 0.012, 0.012));
    }
    g.userData.height = 0.05;
    return g;
  },
  beaker() {
    const g = new THREE.Group();
    // Low-form borosilicate beaker: thick base, rolled rim, spout, white graduations
    g.add(lathe([[0, 0.0015], [0.034, 0.0015], [0.036, 0.004], [0.037, 0.01], [0.037, 0.089], [0.0395, 0.092], [0.0385, 0.094], [0.0365, 0.092]]));
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.007, 0.012, 3, 1, true), glass);
    sp.rotation.z = Math.PI / 2;
    sp.position.set(0.04, 0.09, 0);
    g.add(sp);
    g.add(patch(0.037, 0.06, 0.012, 0.7));
    for (let i = 0; i < 5; i++) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(i % 2 ? 0.006 : 0.012, 0.0008, 0.0008), enamel);
      t.position.set(-0.008, 0.022 + i * 0.012, 0.0375);
      g.add(t);
    }
    g.userData.height = 0.095;
    return g;
  },
  conical() {
    const g = new THREE.Group();
    g.add(lathe([[0, 0.0015], [0.041, 0.0015], [0.044, 0.006], [0.04, 0.03], [0.017, 0.098], [0.016, 0.135], [0.0185, 0.139], [0.017, 0.141]]));
    const p = patch(0.03, 0.035, 0.016, 0.8);
    p.scale.set(1.15, 1, 1.15);
    g.add(p);
    g.userData.height = 0.14;
    return g;
  },
  cylinder(size = 50) {
    const g = new THREE.Group();
    const r = { 10: 0.007, 25: 0.01, 50: 0.012, 100: 0.016 }[size] ?? 0.012;
    const h = { 10: 0.13, 25: 0.16, 50: 0.19, 100: 0.24 }[size] ?? 0.19;
    // hexagonal polypropylene foot, glass column with a pouring lip, blue graduations
    const f = r * 2.6 + 0.013;
    g.add(turned([[0, 0], [f, 0], [f + 0.001, 0.0015], [f, 0.006], [f * 0.93, 0.0082], [r * 1.5, 0.0098], [r * 1.25, 0.013], [r * 1.05, 0.013]], plastic("#3d7fc4", 0.4), 6));
    g.add(lathe([[0, 0.01], [r, 0.011], [r, h], [r + 0.0025, h + 0.003], [r + 0.001, h + 0.004]]));
    const lip = new THREE.Mesh(new THREE.ConeGeometry(0.004, 0.008, 3, 1, true), glass);
    lip.rotation.z = Math.PI / 2;
    lip.position.set(r + 0.004, h + 0.002, 0);
    g.add(lip);
    ticks(g, r, 0.03, h - 0.015, 20, plastic("#2c5d9c"));
    g.userData.height = h;
    return g;
  },
  volflask() {
    const g = new THREE.Group();
    // The glass profile is the one the bench fits its liquid to: do not change it.
    g.add(lathe([[0, 0], [0.03, 0.002], [0.045, 0.03], [0.04, 0.07], [0.008, 0.1], [0.008, 0.22], [0.011, 0.225]]));
    const line = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0008, 4, 16), marks);
    line.rotation.x = Math.PI / 2;
    line.position.y = 0.18;
    g.add(line);
    g.add(patch(0.0435, 0.035, 0.022, 0.8));
    // Tapered polypropylene stopper with an octagonal head
    g.add(at(lathe([[0.0075, 0], [0.0085, 0.012], [0.0105, 0.013]], blueKey, 14), 0, 0.215, 0));
    g.add(at(lathe([[0.0112, 0], [0.012, 0.0015], [0.012, 0.0105], [0.0112, 0.012], [0, 0.012]], blueKey, 8), 0, 0.228, 0));
    g.userData.height = 0.24;
    return g;
  },
  washbottle() {
    const g = new THREE.Group();
    // LDPE squeeze bottle with a screw cap and a bent delivery tube
    g.add(lathe([[0, 0], [0.034, 0.002], [0.036, 0.01], [0.036, 0.12], [0.03, 0.14], [0.016, 0.152], [0.016, 0.16]], new THREE.MeshStandardMaterial({ color: "#f2f6f8", transparent: true, opacity: 0.85, roughness: 0.55 }), 20));
    const cap = new THREE.CylinderGeometry(0.0195, 0.0195, 0.02, 36, 1, true);
    bend(cap, (v) => {
      if (Math.round((Math.atan2(v.z, v.x) / Math.PI) * 18) % 2) v.multiply(new THREE.Vector3(0.95, 1, 0.95)); // grip ribs
    });
    g.add(at(new THREE.Mesh(cap, blueKey), 0, 0.165, 0));
    g.add(at(turned([[0.0195, 0], [0.018, 0.0018], [0.006, 0.0024], [0.0045, 0.005], [0, 0.005]], blueKey, 24), 0, 0.175, 0));
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.17, 0), new THREE.Vector3(0, 0.21, 0), new THREE.Vector3(0.015, 0.232, 0), new THREE.Vector3(0.05, 0.225, 0), new THREE.Vector3(0.07, 0.205, 0)]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.003, 8, false), plastic("#eef2f4", 0.4)));
    g.add(at(cyl(0.0012, 0.0028, 0.012, plastic("#eef2f4"), 8), 0.072, 0.193, 0));
    const lab = labelPlane(0.05, 0.03, "H₂O dist.", "#ffffff", "#2c6fbf");
    lab.position.set(0, 0.07, 0.0365);
    g.add(lab);
    g.userData.height = 0.235;
    return g;
  },
  tile() {
    const g = new THREE.Group();
    g.add(rbox(0.15, 0.008, 0.15, porcelain, 0.003, 2));
    g.userData.height = 0.01;
    return g;
  },
  funnel() {
    const g = new THREE.Group();
    g.add(lathe([[0.0032, 0], [0.0035, 0.045], [0.004, 0.048], [0.035, 0.088], [0.037, 0.091], [0.0355, 0.092]]));
    g.userData.height = 0.092;
    return g;
  },
  filterfunnel() {
    const g = new THREE.Group();
    g.add(lathe([[0.0042, 0], [0.0045, 0.05], [0.005, 0.054], [0.045, 0.108], [0.047, 0.112], [0.0455, 0.113]]));
    // fluted filter paper
    const paper = new THREE.Mesh(new THREE.ConeGeometry(0.041, 0.052, 16, 1, true), new THREE.MeshStandardMaterial({ color: "#fbfaf5", side: THREE.DoubleSide, roughness: 0.9 }));
    paper.rotation.x = Math.PI;
    paper.position.y = 0.083;
    g.add(paper);
    g.userData.height = 0.113;
    return g;
  },
  tripod() {
    const g = new THREE.Group();
    // Steel tripod: three splayed legs welded under a ring, on rubber feet, with a wire gauze.
    const v = (r: number, y: number, a: number) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI * 2) / 3;
      g.add(rodBetween(v(0.068, 0.198, a), v(0.0785, 0.006, a), 0.0031, steel, 9));
      const foot = v(0.0788, 0, a);
      g.add(at(lathe([[0, 0], [0.006, 0], [0.0062, 0.002], [0.0052, 0.013], [0.0031, 0.014]], rubber, 10), foot.x, 0, foot.z));
    }
    g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.0038, 7, 36).rotateX(Math.PI / 2), steel), 0, 0.199, 0));
    // The gauze lies on the ring: woven wire with its edges folded over, and a ceramic centre
    // pressed into the mesh.
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.15), gauzeMaterial());
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.2046;
    g.add(mesh);
    for (const s of [-1, 1]) {
      g.add(at(rbox(0.152, 0.0016, 0.004, steel, 0.0007), 0, 0.2038, s * 0.074));
      g.add(at(rbox(0.004, 0.0016, 0.152, steel, 0.0007), s * 0.074, 0.2038, 0));
    }
    const pad = lathe([[0.0465, 0], [0.0455, 0.0012], [0.043, 0.0018], [0, 0.002]], plastic("#d8d4ca", 0.95), 32);
    // Pressed by hand: its edge is not a perfect circle.
    bend(pad.geometry, (p) => {
      const a = Math.atan2(p.z, p.x);
      const k = 1 + 0.012 * Math.sin(a * 5 + 1) + 0.008 * Math.sin(a * 9);
      p.x *= k;
      p.z *= k;
    });
    g.add(at(pad, 0, 0.204, 0));
    g.userData.height = 0.21;
    return g;
  },
  hotplate() {
    const g = new THREE.Group();
    // Hot plate stirrer: a moulded case with a sloping front, an enamelled top on a dark heat
    // break, two knobs with printed scales, and a mains and a heat lamp.
    g.add(moulded(0.2, [[-0.14, 0.004], [0.14, 0.004], [0.131, 0.066], [0.1, 0.085], [-0.14, 0.085]], housing, 0.005));
    feet(g, 0.16, 0.22);
    g.add(at(rbox(0.198, 0.0014, 0.276, housing2, 0.0006), 0, 0.0085, 0)); // the seam round the base tray
    g.add(at(cyl(0.07, 0.074, 0.006, plastic("#20262b", 0.7), 28), 0, 0.083, -0.03)); // heat break
    const top = roundedBox(0.18, 0.012, 0.18, new THREE.MeshStandardMaterial({ color: "#7f878d", metalness: 0.1, roughness: 0.16 }), 0.0045, 1);
    top.position.set(0, 0.088 + 0.006, -0.03);
    top.userData.heatTop = true;
    g.add(live(top));
    // printed circle that shows where the element is
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.0665, 0.0675, 44), marks);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.1002, -0.03);
    g.add(ring);
    const front = new THREE.Group();
    const face = printed(0.182, 0.052, (x) => {
      dial(x, -50, 1, 16);
      dial(x, 50, 1, 16);
      words(x, "HEAT", -26, 17.5, 3.8, 700);
      words(x, "STIR", 26, 17.5, 3.8, 700);
      words(x, "HOT PLATE", 0, 17.5, 4.2, 700);
      words(x, "ON", 0, 3, 3);
      words(x, "HEAT", 0, -9.5, 3);
      // hot-surface warning
      x.fillStyle = "#f4c430";
      x.beginPath();
      x.moveTo(0, 14.2);
      x.lineTo(5, 22.6);
      x.lineTo(-5, 22.6);
      x.closePath();
      x.fill();
      x.strokeStyle = "#1d1d1d";
      x.lineWidth = 0.55;
      for (const k of [-1.5, 0, 1.5]) {
        x.beginPath();
        x.moveTo(k, 21);
        x.bezierCurveTo(k + 1, 20, k - 1, 19.3, k, 18.2);
        x.stroke();
      }
    });
    face.position.set(0, 0.026, 0.0002);
    front.add(face);
    knob(front, -0.05, 0.027, 0, 2.36);
    knob(front, 0.05, 0.027, 0, 2.36);
    for (const [y, c, on] of [[0.0345, "#39d36f", 0.9], [0.022, "#ff8a2a", 0]] as const) {
      const lamp = turned([[0.0024, 0], [0.0022, 0.0012], [0.0012, 0.002], [0, 0.0022]], new THREE.MeshStandardMaterial({ color: c, roughness: 0.25, emissive: c, emissiveIntensity: on }), 14);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(0, y, 0.0002);
      if (!on) lamp.userData.heatLamp = true; // lit while the plate is heating
      front.add(live(lamp));
      const rim = turned([[0.0034, 0], [0.0034, 0.0008], [0.0024, 0.0012]], chrome, 14);
      rim.rotation.x = Math.PI / 2;
      rim.position.copy(lamp.position);
      front.add(rim);
    }
    // lies on the case's front, which leans back from (0.14, 0.004) to (0.131, 0.066)
    front.rotation.x = -Math.atan2(0.009, 0.062);
    front.position.set(0, 0.0095, 0.1398);
    g.add(front);
    g.userData.height = 0.1;
    return g;
  },
  waterbath() {
    const g = new THREE.Group();
    // Thermostatic bath: an open stainless tank in a moulded case, a front display, a drain tap,
    // and the lid stood open behind. Vessels stand on the perforated floor at 0.03 m.
    const W = 0.36;
    const D = 0.28;
    const H = 0.18;
    const t = 0.014;
    const frame = (w: number, d: number, r: number) => {
      const s = new THREE.Shape();
      const [x, z] = [w / 2, d / 2];
      s.moveTo(-x + r, -z);
      s.lineTo(x - r, -z);
      s.quadraticCurveTo(x, -z, x, -z + r);
      s.lineTo(x, z - r);
      s.quadraticCurveTo(x, z, x - r, z);
      s.lineTo(-x + r, z);
      s.quadraticCurveTo(-x, z, -x, z - r);
      s.lineTo(-x, -z + r);
      s.quadraticCurveTo(-x, -z, -x + r, -z);
      return s;
    };
    const wall = (outer: [number, number, number], inner: [number, number, number], h: number, bevel: number, mat: THREE.Material) => {
      const s = frame(...outer);
      s.holes.push(frame(...inner));
      const geo = new THREE.ExtrudeGeometry(s, { depth: h - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 });
      geo.translate(0, 0, bevel);
      geo.rotateX(-Math.PI / 2);
      return new THREE.Mesh(geo, mat);
    };
    g.add(at(wall([W, D, 0.018], [W - 2 * t, D - 2 * t, 0.012], H - 0.004, 0.003, housing), 0, 0.004, 0));
    feet(g, W - 0.05, D - 0.05, 0.011);
    g.add(at(box(W - 0.02, 0.008, D - 0.02, housing), 0, 0.006, 0));
    // stainless liner, its folded rim, and the perforated floor
    g.add(at(wall([W - 2 * t + 0.001, D - 2 * t + 0.001, 0.012], [W - 2 * t - 0.002, D - 2 * t - 0.002, 0.011], H - 0.018, 0, steel), 0, 0.016, 0));
    g.add(at(wall([W - 0.006, D - 0.006, 0.016], [W - 2 * t - 0.002, D - 2 * t - 0.002, 0.011], 0.0035, 0.0014, steel), 0, H - 0.0005, 0));
    const holes = printTexture(128, 128, (x) => {
      x.fillStyle = "#c3c9ce";
      x.fillRect(0, 0, 128, 128);
      x.fillStyle = "#4a5359";
      for (const [cx, cy] of [[32, 32], [96, 96]]) {
        x.beginPath();
        x.arc(cx, cy, 13, 0, Math.PI * 2);
        x.fill();
      }
    });
    holes.wrapS = holes.wrapT = THREE.RepeatWrapping;
    holes.repeat.set(12, 9);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W - 2 * t, D - 2 * t), new THREE.MeshStandardMaterial({ map: holes, metalness: 0.6, roughness: 0.35 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.03;
    g.add(floor);
    // water surface
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(W - 2 * t, D - 2 * t), water);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.152;
    g.add(pool);
    // lid, stood open behind the tank, with its handle
    const lid = new THREE.Group();
    lid.add(at(rbox(W, 0.006, D * 0.9, steel, 0.0028), 0, 0, -D * 0.45));
    for (const x of [-0.045, 0.045]) lid.add(at(cyl(0.004, 0.004, 0.016, steel, 8), x, 0.006, -D * 0.72));
    lid.add(rodX(0.0055, 0.12, plastic("#20262b", 0.6), 0, 0.022, -D * 0.72, 12));
    lid.rotation.x = -1.35;
    lid.position.set(0, H, -D / 2);
    g.add(lid);
    // front panel: display, keys and a rocker switch
    const z = D / 2 + 0.0006;
    const face = printed(W * 0.94, 0.05, (x) => {
      words(x, "WATER BATH", -138, 9, 7, 700);
      words(x, "THERMOSTATIC", -138, -1, 4.2);
      words(x, "°C", -4, 0, 9, 700);
      words(x, "SET", 40, -14, 4.4);
      words(x, "−", 65, -14, 6);
      words(x, "+", 90, -14, 6);
      words(x, "POWER", 138, -15, 4.4);
    });
    face.position.set(0, 0.11, z);
    g.add(face);
    bezelScreen(g, 0.066, 0.03, "60.0", -0.055, 0.11, z + 0.003);
    buttons(g, [0.04, 0.065, 0.09], 0.112, z + 0.0012, 0.016, 0.014);
    g.add(at(rbox(0.018, 0.022, 0.006, plastic("#10151a", 0.35), 0.002), 0.138, 0.102, z + 0.001));
    // drain tap, low on the right of the front
    g.add(rodBetween(new THREE.Vector3(0.14, 0.032, D / 2 - 0.004), new THREE.Vector3(0.14, 0.032, D / 2 + 0.014), 0.005, chrome, 10));
    g.add(at(rbox(0.005, 0.018, 0.005, blueKey, 0.0018), 0.14, 0.03, D / 2 + 0.013));
    g.userData.height = H;
    return g;
  },
  thermometer() {
    const g = new THREE.Group();
    // Spirit thermometer lying on the bench: glass stem, red column, bulb, printed scale.
    const t = new THREE.Group();
    t.add(cyl(0.0035, 0.0035, 0.3, new THREE.MeshStandardMaterial({ color: "#f5fbff", transparent: true, opacity: 0.55, roughness: 0.05, depthWrite: false }), 10));
    t.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.0045, 10, 8), plastic("#d0302a", 0.3)), 0, 0.001, 0));
    t.add(at(cyl(0.0011, 0.0011, 0.13, plastic("#d0302a", 0.3), 6), 0, 0, 0));
    t.add(at(cyl(0.0039, 0.0039, 0.012, plastic("#e7ecef"), 10), 0, 0.29, 0));
    ticks(t, 0.0035, 0.03, 0.27, 24);
    t.rotation.z = Math.PI / 2;
    t.position.set(0.15, 0.0045, 0);
    g.add(t);
    g.userData.height = 0.01;
    return g;
  },
  balance() {
    const g = new THREE.Group();
    // Top-pan balance, 0.01 g: a wedge-fronted case, a stainless pan on its spider in a shallow
    // well, a sloping display with its keys, levelling feet and a level bubble.
    g.add(moulded(0.2, [[-0.135, 0.005], [0.135, 0.005], [0.135, 0.026], [0.076, 0.07], [-0.135, 0.07]], housing, 0.005));
    feet(g, 0.16, 0.22, 0.01);
    g.add(at(rbox(0.198, 0.0014, 0.267, housing2, 0.0006), 0, 0.0115, 0));
    g.add(at(turned([[0.0715, 0], [0.0705, 0.0012], [0.0685, 0.0012], [0.0675, 0.0002]], housing2, 40), 0, 0.0698, -0.03)); // draught ring
    g.add(at(turned([[0.02, 0], [0.024, 0.0012], [0.061, 0.0014], [0.0645, 0.002], [0.065, 0.0034], [0.0645, 0.0056], [0.0632, 0.006], [0, 0.006]], steel, 44), 0, 0.07, -0.03));
    // the slope: from (0.135, 0.026) back to (0.076, 0.07)
    const slope = new THREE.Group();
    const face = printed(0.18, 0.056, (x) => {
      words(x, "ELECTRONIC BALANCE", -58, 22.4, 4.2, 700);
      words(x, "d = 0.01 g", 71, 22.4, 4.2, 600);
      words(x, "ON/OFF", -73, -18.5, 4, 700);
      words(x, "TARE", 73, -18.5, 4, 700);
    });
    face.position.z = 0.0003;
    slope.add(face);
    bezelScreen(slope, 0.092, 0.03, "0.00 g", 0, -0.002, 0.0026);
    buttons(slope, [-0.073], -0.004, 0.001, 0.018, 0.013);
    buttons(slope, [0.073], -0.004, 0.001, 0.018, 0.013, blueKey);
    slope.rotation.x = -Math.atan2(0.059, 0.044);
    slope.position.set(0, 0.0481, 0.1057);
    g.add(slope);
    g.add(at(turned([[0.0075, 0], [0.0075, 0.0014], [0.0058, 0.0018]], chrome, 18), 0.082, 0.07, -0.115));
    g.add(at(turned([[0.0058, 0], [0.0058, 0.0014], [0, 0.0016]], plastic("#a8dc5a", 0.1), 16), 0.082, 0.07, -0.115));
    g.add(at(turned([[0.0018, 0], [0, 0.0006]], plastic("#eef9d8", 0.1), 10), 0.0825, 0.0714, -0.1145));
    g.userData.height = 0.08;
    return g;
  },
  bunsen() {
    const g = bunsenBody(0.042, 0.142, 0.009);
    // a stub of its rubber hose, pushed over the inlet
    const hose = new THREE.LineCurve3(new THREE.Vector3(0.036, 0.0225, 0), new THREE.Vector3(0.088, 0.0225, 0));
    g.add(ribbedHose(hose, 0.0062, 22, plastic("#d9682b", 0.62), 10));
    g.userData.height = 0.142;
    return g;
  },
  phmeter() {
    return benchMeter("7.00", "#25313b", "pH");
  },
  meter() {
    return benchMeter("0 µS", "#1f3b57", "COND");
  },
  colorimeter() {
    const g = new THREE.Group();
    // A wedge case with a dark flip lid over the cuvette chamber, front display and keys.
    g.add(moulded(0.18, [[-0.11, 0.004], [0.11, 0.004], [0.11, 0.05], [0.086, 0.08], [-0.11, 0.08]], housing, 0.005));
    feet(g, 0.14, 0.17);
    g.add(at(rbox(0.066, 0.004, 0.066, housing2, 0.0018), 0.045, 0.0785, -0.04));
    g.add(at(rbox(0.06, 0.012, 0.06, panel, 0.004, 2), 0.045, 0.081, -0.04));
    g.add(rodX(0.0028, 0.05, chrome, 0.045, 0.084, -0.0715));
    const face = printed(0.17, 0.042, (x) => {
      words(x, "COLORIMETER", 48, 14, 5, 700);
      words(x, "ZERO", 30, -14, 3.6);
      words(x, "READ", 50, -14, 3.6);
      words(x, "λ", 70, -14, 4.4);
    });
    face.position.set(0, 0.028, 0.1104);
    g.add(face);
    bezelScreen(g, 0.07, 0.028, "0.000", -0.035, 0.028, 0.1132);
    buttons(g, [0.03, 0.05, 0.07], 0.026, 0.1115, 0.013, 0.011);
    g.userData.height = 0.1;
    return g;
  },
  centrifuge() {
    const g = new THREE.Group();
    // Round body, a tinted lid with a viewing window, and a front control panel.
    g.add(lathe([[0, 0], [0.125, 0], [0.13, 0.01], [0.13, 0.14], [0.127, 0.15], [0.12, 0.158], [0, 0.158]], housing, 40));
    g.add(at(lathe([[0, 0], [0.118, 0], [0.11, 0.018], [0, 0.024]], new THREE.MeshStandardMaterial({ color: "#5d7f9c", transparent: true, opacity: 0.55, roughness: 0.15 }), 36), 0, 0.158, 0));
    g.add(at(cyl(0.03, 0.03, 0.004, panel, 24), 0, 0.18, 0));
    const p = new THREE.Group();
    p.add(at(rbox(0.1, 0.045, 0.006, panel, 0.002), 0, 0, -0.001));
    bezelScreen(p, 0.05, 0.02, "0 rpm", -0.018, 0.0225, 0.0045);
    buttons(p, [0.024, 0.038], 0.0225, 0.0025, 0.01, 0.01);
    p.position.set(0, 0.06, 0.128);
    g.add(p);
    g.userData.height = 0.182;
    return g;
  },
  stopwatch() {
    const g = new THREE.Group();
    g.add(turned([[0, 0], [0.028, 0], [0.03, 0.0025], [0.03, 0.009], [0.028, 0.0118], [0.026, 0.012], [0.0255, 0.0112], [0, 0.0112]], plastic("#2b3238", 0.5), 32));
    g.add(at(turned([[0.0252, 0], [0.0246, 0.001], [0, 0.001]], plastic("#c9d2d8", 0.35), 32), 0, 0.0112, 0));
    const s = screen(0.036, 0.016, "0:00");
    s.rotation.x = -Math.PI / 2;
    s.position.y = 0.0126;
    g.add(s);
    for (const a of [-0.5, 0, 0.5]) {
      const b = turned([[0.004, 0], [0.004, 0.005], [0.0032, 0.006], [0, 0.006]], chrome, 12);
      b.rotation.set(-Math.PI / 2, 0, -a);
      b.position.set(Math.sin(a) * 0.0285, 0.006, -Math.cos(a) * 0.0285);
      g.add(b);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.006, 0.0012, 6, 18), chrome);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.006, -0.04);
    g.add(ring);
    g.userData.height = 0.015;
    return g;
  },
  sepfunnel() {
    const g = new THREE.Group();
    // A pear-shaped separating funnel held in a ring on its own small stand: stopper, PTFE stopcock, stem.
    retortStand(g, 0.34, -0.07, -0.02, 0.16, 0.12);
    const ringY = 0.16;
    g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.003, 6, 28).rotateX(Math.PI / 2), steel), 0, ringY, -0.02));
    g.add(rodX(0.003, 0.036, steel, -0.052, ringY, -0.02));
    const f = new THREE.Group();
    f.add(lathe([[0.0025, 0], [0.003, 0.055], [0.005, 0.06], [0.03, 0.09], [0.045, 0.13], [0.04, 0.165], [0.018, 0.19], [0.01, 0.2], [0.01, 0.215], [0.012, 0.218]], glass, 20));
    stopcock(f, 0.045, 0.004);
    f.add(at(turned([[0.0085, 0], [0.0098, 0.008], [0.0125, 0.0085], [0.0125, 0.016], [0.0115, 0.018], [0, 0.018]], blueKey, 16), 0, 0.212, 0)); // stopper
    g.add(at(f, 0, 0.065, -0.02));
    g.userData.height = 0.356;
    return g;
  },
  distillation() {
    const g = new THREE.Group();
    // Round-bottom flask on a cork ring, still head with a thermometer adapter, Liebig condenser
    // (water jacket with hose barbs), receiver adapter; the condenser held by a stand and clamp.
    g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.01, 8, 20).rotateX(Math.PI / 2), plastic("#c49a6c", 0.9)), -0.1, 0.01, 0));
    g.add(at(lathe([[0, 0], [0.03, 0.006], [0.05, 0.03], [0.05, 0.06], [0.03, 0.085], [0.012, 0.095], [0.012, 0.125]]), -0.1, 0.012, 0));
    g.add(at(cyl(0.012, 0.012, 0.06, glass, 14), -0.1, 0.137, 0)); // still head
    g.add(at(cyl(0.008, 0.008, 0.03, plastic("#1f3b57"), 12), -0.1, 0.197, 0)); // thermometer adapter
    const c = new THREE.Group();
    c.add(at(cyl(0.017, 0.017, 0.26, glass, 16), 0, 0, 0));
    c.add(at(cyl(0.006, 0.006, 0.3, glass, 10), 0, -0.02, 0));
    for (const y of [0.03, 0.23]) {
      const barb = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.025, 8), glass);
      barb.rotation.x = Math.PI / 2;
      barb.position.set(0, y, 0.02);
      c.add(barb);
      const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.02, 8), rubber);
      hose.rotation.x = Math.PI / 2;
      hose.position.set(0, y, 0.035);
      c.add(hose);
    }
    // sloping down from the still head (about 21 degrees below horizontal)
    const tilt = -1.94;
    c.rotation.z = tilt;
    c.position.set(-0.088, 0.175, 0);
    g.add(c);
    // receiver adapter at the condenser's lower end, turned down into the receiver
    const end = { x: -0.088 + Math.sin(-tilt) * 0.26, y: 0.175 + Math.cos(-tilt) * 0.26 };
    const adapter = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.005, 0.05, 10), glass);
    adapter.position.set(end.x + 0.012, end.y - 0.022, 0);
    adapter.rotation.z = 0.5;
    g.add(adapter);
    // stand and clamp holding the condenser
    g.add(at(rbox(0.12, 0.012, 0.09, cast, 0.004), 0.04, 0, -0.05));
    g.add(at(cyl(0.005, 0.005, 0.26, steel, 8), 0.04, 0.012, -0.07));
    g.add(at(rbox(0.02, 0.02, 0.02, cast, 0.003), 0.04, 0.12, -0.07));
    g.add(at(rbox(0.008, 0.008, 0.06, steel, 0.003), 0.04, 0.126, -0.04));
    g.userData.height = 0.24;
    return g;
  },
  testtubes() {
    const g = new THREE.Group();
    // Polypropylene rack: a top plate with tube holes, a base, and end supports; five tubes.
    const pp = plastic("#e9edf0", 0.45);
    g.add(at(rbox(0.2, 0.008, 0.06, pp, 0.003), 0, 0, 0));
    g.add(at(rbox(0.2, 0.008, 0.06, pp, 0.003), 0, 0.075, 0));
    for (const x of [-0.098, 0.098]) g.add(at(rbox(0.006, 0.075, 0.056, pp, 0.002), x, 0.004, 0));
    for (let k = 0; k < 5; k++) {
      const x = -0.08 + k * 0.04;
      g.add(at(cyl(0.0095, 0.0095, 0.0015, panel, 16), x, 0.0828, 0)); // hole rim
      g.add(at(lathe([[0, 0.012], [0.005, 0.013], [0.0075, 0.018], [0.008, 0.148], [0.0092, 0.15]], glass, 14), x, 0, 0));
    }
    g.userData.height = 0.15;
    return g;
  },
  basin() {
    const g = new THREE.Group();
    // Glazed porcelain evaporating basin on a foot ring, with a pouring lip.
    g.add(lathe([[0, 0.003], [0.02, 0.003], [0.022, 0], [0.026, 0.002], [0.04, 0.012], [0.05, 0.025], [0.053, 0.031], [0.051, 0.032], [0.047, 0.026], [0.035, 0.012], [0, 0.006]], porcelain, 32));
    const lip = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.01, 3, 1, true), porcelain);
    lip.rotation.z = Math.PI / 2;
    lip.position.set(0.055, 0.03, 0);
    g.add(lip);
    g.userData.height = 0.032;
    return g;
  },
};

/** A benchtop meter (pH, conductivity): wedge case, display, keys, and an electrode on a stand arm. */
function benchMeter(text: string, probe: string, tag: string): THREE.Group {
  const g = new THREE.Group();
  g.add(moulded(0.16, [[-0.1, 0.004], [0.1, 0.004], [0.1, 0.018], [-0.02, 0.045], [-0.1, 0.045]], housing, 0.004));
  feet(g, 0.12, 0.16);
  // the slope: from (0.1, 0.018) back to (-0.02, 0.045)
  const slope = new THREE.Group();
  const face = printed(0.144, 0.106, (x) => {
    words(x, tag === "pH" ? "pH METER" : "CONDUCTIVITY METER", 0, 44, 7, 700);
    words(x, "ON/OFF", -44, -44, 4.4);
    words(x, "CAL", 0, -44, 4.4);
    words(x, "HOLD", 44, -44, 4.4);
  });
  face.position.z = 0.0003;
  slope.add(face);
  bezelScreen(slope, 0.108, 0.046, text, 0, 0.01, 0.0026);
  buttons(slope, [-0.044, 0, 0.044], -0.032, 0.0015, 0.026, 0.013);
  slope.rotation.x = -Math.atan2(0.12, 0.027);
  slope.position.set(0, 0.0317, 0.0402);
  g.add(slope);
  // electrode stand: rod, arm and holder with the electrode
  g.add(at(cyl(0.004, 0.004, 0.2, steel, 10), 0.1, 0, -0.06));
  g.add(at(turned([[0, 0], [0.0135, 0], [0.0135, 0.003], [0.011, 0.006], [0, 0.006]], cast, 18), 0.1, 0, -0.06));
  g.add(rodX(0.003, 0.05, steel, 0.125, 0.17, -0.06));
  g.add(at(rbox(0.014, 0.016, 0.014, key, 0.003), 0.15, 0.162, -0.06));
  g.add(at(turned([[0.0055, 0], [0.006, 0.001], [0.006, 0.108], [0.0074, 0.109], [0.0074, 0.118], [0.005, 0.12], [0, 0.12]], plastic(probe, 0.4), 16), 0.15, 0.045, -0.06));
  g.add(at(lathe([[0, 0], [0.0032, 0.0012], [0.005, 0.005], [0.0048, 0.011], [0.0052, 0.02]], glass, 14), 0.15, 0.025, -0.06));
  g.userData.height = 0.2;
  return g;
}

export function makeApparatus(model: string, size?: number): THREE.Group {
  const b = builders[model] ?? builders.conical;
  const g = fuse(b(size));
  g.userData.model = model;
  return g;
}

export const MODELS = Object.keys(builders);
