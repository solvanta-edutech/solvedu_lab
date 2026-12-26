/**
 * The safety station: a board on the wall with a lab coat on a hanger, splash goggles on a peg and a
 * box of gloves. Built in metres, x from the middle of the board, y from its bottom edge, z out of the wall.
 *
 * When a piece is worn its place on the board shows a dashed outline and the word WORN. The pieces never take a tap themselves: a still, invisible box over each place does.
 */
import * as THREE from "three";
import type { PPEKey } from "../features/safety";
import { GEAR, GearMotion } from "./gear-motion";
import { shadowFlags } from "./stage";
import { fuseStill } from "./still";
import { bend, CHROME, fuse, plastic, roundedBox, rodBetween, turned } from "./parts";

export const BOARD = { w: 0.65, h: 0.98 };
/**
 * Middle of the board and its foot (metres in the building): on the back wall, left of the wall bench.
 * `size`: a little under full size, a learner's coat, so that all of it is in the picture the lab opens with.
 */
export const STATION_AT = { x: -1.228, y: 0.72, size: 0.88 };
/** Front of the board. */
const Z = 0.014;

/** Where each piece hangs (its own origin), and the box that takes the taps: centre and size. */
const PLACE: Record<PPEKey, { at: [number, number, number]; hit: [number, number, number, number, number, number] }> = {
  coat: { at: [-0.127, 0.845, Z + 0.062], hit: [-0.127, 0.455, 0.075, 0.37, 0.84, 0.14] },
  goggles: { at: [0.192, 0.725, Z + 0.012], hit: [0.192, 0.752, 0.05, 0.225, 0.2, 0.1] },
  gloves: { at: [0.192, 0.565, Z + 0.09], hit: [0.192, 0.475, 0.07, 0.24, 0.31, 0.14] },
};

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const FONT = "system-ui, sans-serif";

/** One finish for all plain parts, so that each piece is drawn as one painted mesh (colours in its corners). */
const paint = (color: string) => plastic(color, 0.62);
function drawnJoined<T extends THREE.Object3D>(o: T): T {
  fuse(o);
  o.traverse((m) => void ((m as THREE.Mesh).isMesh && shadowFlags(m as THREE.Mesh)));
  fuseStill(o, [...o.children]);
  return o;
}

/* ---------- the coat ---------- */

/** Half width and half depth of the coat at each height below the hook. */
const BODY: [number, number, number][] = [
  [-0.05, 0.036, 0.03], [-0.062, 0.052, 0.034], [-0.078, 0.09, 0.037], [-0.096, 0.118, 0.04], [-0.125, 0.126, 0.044],
  [-0.2, 0.12, 0.048], [-0.33, 0.114, 0.046], [-0.45, 0.12, 0.045], [-0.6, 0.13, 0.044], [-0.76, 0.14, 0.043],
];
function bodyAt(y: number): [number, number] {
  let i = 1;
  while (i < BODY.length - 1 && y < BODY[i][0]) i++;
  const [a, b] = [BODY[i - 1], BODY[i]];
  const k = Math.min(1, Math.max(0, (a[0] - y) / (a[0] - b[0])));
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
/** Soft folds: none at the shoulders, deepest at the hem. */
const fold = (x: number, y: number) => {
  const k = Math.min(1, Math.max(0, (-y - 0.24) / 0.5));
  return k * k * 0.0105 * (Math.cos(x * 118 + 0.5) + 0.45 * Math.cos(x * 61 - 1.1)) + k * 0.002 * Math.cos(x * 200);
};
const frontZ = (x: number, y: number) => {
  const [w, d] = bodyAt(y);
  return d * Math.pow(Math.max(0, 1 - Math.abs(x / w) ** 2.6), 1 / 2.2) + fold(x, y);
};

/** The cloth: seams, buttons' strip, pockets and the shade in the folds. Drawn over x ±0.15, y -0.05 to -0.77. */
const clothTexture = () =>
  canvas(384, 896, (g) => {
    const X = (x: number) => ((x + 0.15) / 0.3) * 384;
    const Y = (y: number) => ((-0.05 - y) / 0.72) * 896;
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, 384, 896);
    // Shade where the cloth turns in, stronger towards the hem.
    for (let i = 0; i < 384; i += 2) {
      const x = (i / 384) * 0.3 - 0.15;
      const dip = Math.max(0, -(Math.cos(x * 118 + 0.5) + 0.45 * Math.cos(x * 61 - 1.1)) / 1.45);
      const s = g.createLinearGradient(0, Y(-0.26), 0, 896);
      s.addColorStop(0, "rgba(70,95,120,0)");
      s.addColorStop(1, `rgba(70,95,120,${(0.34 * dip).toFixed(3)})`);
      g.fillStyle = s;
      g.fillRect(i, Y(-0.26), 2, 896);
    }
    // Under the arms and down the sides.
    for (const side of [0, 1]) {
      const s = g.createLinearGradient(side ? 384 : 0, 0, side ? 300 : 84, 0);
      s.addColorStop(0, "rgba(62,86,110,.5)");
      s.addColorStop(1, "rgba(62,86,110,0)");
      g.fillStyle = s;
      g.fillRect(side ? 300 : 0, Y(-0.12), 84, 896);
    }
    const line = (pts: [number, number][], w: number, c: string, dash: number[] = []) => {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.setLineDash(dash);
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
      g.stroke();
    };
    const seam = "rgba(72,96,120,.75)";
    const stitch = "rgba(72,96,120,.5)";
    // The front edge that laps over, with its stitching.
    line([[0.014, -0.2], [0.014, -0.77]], 3.5, seam);
    line([[-0.016, -0.2], [-0.016, -0.77]], 1.6, stitch, [6, 4]);
    line([[-0.15, -0.752], [0.15, -0.752]], 1.8, stitch, [6, 4]);
    const pocket = (x0: number, x1: number, y0: number, y1: number) => {
      const s = g.createLinearGradient(0, Y(y1), 0, Y(y1) + 12);
      s.addColorStop(0, "rgba(60,84,108,.4)");
      s.addColorStop(1, "rgba(60,84,108,0)");
      g.fillStyle = s;
      g.fillRect(X(x0), Y(y1), X(x1) - X(x0), 12);
      g.fillStyle = "rgba(255,255,255,.55)";
      g.fillRect(X(x0), Y(y0), X(x1) - X(x0), Y(y1) - Y(y0));
      line([[x0, y0], [x0, y1], [x1, y1], [x1, y0]], 2.6, seam);
      line([[x0, y0], [x1, y0]], 5, "rgba(60,84,108,.85)");
      line([[x0, y0 - 0.014], [x1, y0 - 0.014]], 1.5, stitch, [6, 4]);
    };
    pocket(-0.104, -0.032, -0.46, -0.565);
    pocket(0.032, 0.104, -0.46, -0.565);
    pocket(0.045, 0.095, -0.235, -0.3);
  });

function coatBody(mat: THREE.Material) {
  const around = 56;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const ys: number[] = [];
  for (const [y] of BODY.slice(0, 5)) ys.push(y);
  for (let i = 1; i <= 16; i++) ys.push(-0.125 - (0.635 * i) / 16);
  ys.forEach((y, r) => {
    const [w, d] = bodyAt(y);
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2;
      const c = Math.cos(a);
      const x = w * Math.sign(c) * Math.abs(c) ** 0.8;
      const s = Math.sin(a);
      // The back lies flat; the front carries the folds.
      const z = s >= 0 ? frontZ(x, y) : -0.7 * d * Math.abs(s) ** 0.8;
      pos.push(x, y, z);
      uv.push((x + 0.15) / 0.3, 1 - (-0.05 - y) / 0.72);
      if (r && i) {
        const n = around + 1;
        const q = r * n + i;
        idx.push(q - n - 1, q - n, q, q - n - 1, q, q - 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

/** A flat cut of cloth laid on the front of the coat, `off` proud of it. */
function patch(pts: [number, number][], mat: THREE.Material, off: number, thick = 0.004) {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: 0.0016, bevelThickness: 0.0016, bevelSegments: 1, steps: 1 });
  return new THREE.Mesh(bend(g, (v) => (v.z += frontZ(v.x, v.y) + off)), mat);
}

function buildCoat() {
  const coat = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ map: clothTexture(), roughness: 0.88 });
  const plain = paint("#fdfefe");
  const shade = paint("#a9b9c7");
  coat.add(coatBody(cloth));
  // The opening at the neck, showing the inside of the back.
  coat.add(patch([[-0.03, -0.058], [0.03, -0.058], [0.004, -0.2], [-0.004, -0.2]], shade, 0.0015, 0.001));
  for (const s of [-1, 1]) {
    const m = (pts: [number, number][]) => pts.map(([x, y]) => [x * s, y] as [number, number]);
    // Lapel with its notch, and the collar leaf above it.
    coat.add(patch(m([[0.003, -0.208], [0.021, -0.105], [0.052, -0.118], [0.066, -0.145], [0.05, -0.17]]), plain, 0.005));
    coat.add(patch(m([[0.016, -0.05], [0.036, -0.047], [0.062, -0.088], [0.052, -0.112], [0.024, -0.1]]), plain, 0.009, 0.005));
    // Sleeve: from the shoulder seam down, a little forward and bent at the elbow, open at the cuff.
    const arm = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.098 * s, -0.108, 0.002), new THREE.Vector3(0.13 * s, -0.155, 0.006), new THREE.Vector3(0.143 * s, -0.3, 0.012), new THREE.Vector3(0.147 * s, -0.43, 0.022), new THREE.Vector3(0.141 * s, -0.55, 0.032),
    ]);
    const tube = new THREE.TubeGeometry(arm, 22, 0.034, 14);
    const p = tube.attributes.position;
    const c = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let i = 0; i <= 22; i++) {
      arm.getPointAt(i / 22, c);
      // Narrower to the cuff, with creases at the elbow and a turned-back hem.
      const r = 1 - 0.24 * (i / 22) + (i > 10 && i < 16 ? (i % 2 ? 0.05 : -0.04) : 0) + (i >= 20 ? 0.07 : 0) - 0.5 * Math.max(0, 1 - i / 4) ** 2;
      for (let j = 0; j <= 14; j++) {
        const k = i * 15 + j;
        v.fromBufferAttribute(p, k).sub(c).multiplyScalar(r);
        p.setXYZ(k, c.x + v.x, c.y + v.y, c.z + v.z);
      }
    }
    tube.computeVertexNormals();
    coat.add(new THREE.Mesh(tube, plain));
    const end = new THREE.Mesh(new THREE.CircleGeometry(0.027, 14), shade);
    end.position.copy(arm.getPoint(1));
    end.rotation.x = Math.PI / 2;
    end.position.y += 0.002;
    coat.add(end);
  }
  // The band round the back of the neck.
  const band = turned([[0.037, -0.058], [0.04, -0.048], [0.038, -0.034], [0.034, -0.034], [0.034, -0.05]], plain, 24);
  band.scale.z = 0.8;
  coat.add(band);
  const button = paint("#5d7489");
  for (const y of [-0.222, -0.31, -0.398, -0.486, -0.574]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.004, 14), button);
    b.rotation.x = Math.PI / 2;
    b.position.set(-0.001, y, frontZ(0, y) + 0.002);
    coat.add(b);
  }
  // A pen in the top pocket.
  const pen = rodBetween(new THREE.Vector3(0.058, -0.245, frontZ(0.058, -0.245) + 0.003), new THREE.Vector3(0.057, -0.212, frontZ(0.057, -0.212) + 0.005), 0.0036, paint("#1f6fd6"), 8);
  coat.add(pen);
  return drawnJoined(coat);
}

/* ---------- goggles ---------- */

/** The rim of the goggles: wide, rounded, with a rise over the nose. */
function goggleShape(k: number) {
  const s = new THREE.Shape();
  const w = 0.079 * k;
  const h = 0.036 * k;
  s.moveTo(0, h);
  s.lineTo(w * 0.62, h);
  s.bezierCurveTo(w * 0.95, h, w, h * 0.5, w, 0);
  s.bezierCurveTo(w, -h * 0.8, w * 0.8, -h, w * 0.52, -h);
  s.bezierCurveTo(w * 0.26, -h, w * 0.24, -h * 0.3, 0, -h * 0.3);
  s.bezierCurveTo(-w * 0.24, -h * 0.3, -w * 0.26, -h, -w * 0.52, -h);
  s.bezierCurveTo(-w * 0.8, -h, -w, -h * 0.8, -w, 0);
  s.bezierCurveTo(-w, h * 0.5, -w * 0.95, h, -w * 0.62, h);
  s.closePath();
  return s;
}

function buildGoggles() {
  const g = new THREE.Group();
  const soft = paint("#cfe6f2");
  // It wraps round the face: the ends sit further back than the middle.
  const wrap = (v: THREE.Vector3) => (v.z -= v.x * v.x * 3.2 - 0.02);
  const rim = goggleShape(1);
  rim.holes.push(goggleShape(0.82) as unknown as THREE.Path);
  g.add(new THREE.Mesh(bend(new THREE.ExtrudeGeometry(rim, { depth: 0.026, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 10 }), wrap), soft));
  const lens = new THREE.Mesh(
    bend(new THREE.ExtrudeGeometry(goggleShape(0.84), { depth: 0.002, bevelEnabled: false, curveSegments: 10 }), (v) => (wrap(v), (v.z += 0.018))),
    new THREE.MeshStandardMaterial({ color: "#dff3ff", transparent: true, opacity: 0.34, roughness: 0.08, metalness: 0.1, depthWrite: false }),
  );
  lens.userData.live = true;
  g.add(lens);
  // A slanting gleam on each side of the lens, so it reads as clear plastic and not a hole.
  const gleam = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.5, depthWrite: false });
  const bars = new THREE.Group();
  for (const x of [-0.045, 0.024]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(0.007, 0.036), gleam);
    b.rotation.z = -0.45;
    b.position.set(x, 0.002, 0.046 - x * x * 3.2);
    bars.add(b);
  }
  g.add(bars);
  // Splash-proof vents along the top.
  for (const x of [-0.04, 0.04]) {
    const v = turned([[0.0065, 0], [0.0065, 0.006], [0, 0.0062]], paint("#8fb9cd"), 12);
    v.position.set(x, 0.037, 0.028);
    g.add(v);
  }
  // The elastic strap goes up over the peg.
  const strap = paint("#f2b632");
  const loop = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.079, 0.002, 0.006), new THREE.Vector3(-0.084, 0.022, 0.006), new THREE.Vector3(-0.05, 0.06, 0.012), new THREE.Vector3(0, 0.0835, 0.018),
    new THREE.Vector3(0.05, 0.06, 0.012), new THREE.Vector3(0.084, 0.022, 0.006), new THREE.Vector3(0.079, 0.002, 0.006),
  ]);
  const band = new THREE.TubeGeometry(loop, 40, 0.0068, 8);
  const c = new THREE.Vector3();
  const p = band.attributes.position;
  for (let i = 0; i <= 40; i++) {
    loop.getPointAt(i / 40, c);
    for (let j = 0; j <= 8; j++) p.setZ(i * 9 + j, c.z + (p.getZ(i * 9 + j) - c.z) * 0.35); // flat, like elastic
  }
  band.computeVertexNormals();
  g.add(new THREE.Mesh(band, strap));
  for (const s of [-1, 1]) {
    const clip = roundedBox(0.012, 0.024, 0.014, paint("#8fb9cd"), 0.003);
    clip.position.set(0.081 * s, 0, 0.009);
    g.add(clip);
  }
  return drawnJoined(g);
}

/* ---------- gloves ---------- */

function glove(mat: THREE.Material, side: 1 | -1) {
  const h = new THREE.Group();
  const cap = (x0: number, y0: number, x1: number, y1: number, r: number) => {
    const d = new THREE.Vector3(x1 - x0, y1 - y0, 0);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, d.length(), 4, 10), mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    h.add(m);
  };
  // Hanging by the cuff: fingers down.
  h.add(turned([[0.026, -0.052], [0.0245, -0.03], [0.026, -0.004], [0.0285, 0], [0.0265, 0.003], [0.022, 0.002]], mat, 18));
  h.add(turned([[0.004, -0.122], [0.022, -0.118], [0.033, -0.103], [0.034, -0.078], [0.026, -0.05]], mat, 18));
  for (const [x, len, lean] of [[-0.0235, 0.036, -0.09], [-0.008, 0.05, -0.02], [0.0078, 0.054, 0.03], [0.0232, 0.046, 0.1]] as RP3[]) cap(x * side, -0.112, (x + lean * len) * side, -0.112 - len, 0.0082);
  cap(0.026 * side, -0.07, 0.047 * side, -0.112, 0.0092);
  h.scale.z = 0.5;
  return h;
}
type RP3 = [number, number, number];

function buildGloves() {
  const blue = paint("#4b93f5");
  const g = new THREE.Group();
  const a = glove(blue, 1);
  a.position.set(0.041, 0.006, 0);
  a.rotation.z = 0.1;
  const b = glove(blue, -1);
  b.position.set(-0.041, 0.002, 0.004);
  b.rotation.z = -0.1;
  g.add(a, b);
  return drawnJoined(g);
}

function gloveBox() {
  const g = new THREE.Group();
  const card = paint("#eef4f9");
  const body = roundedBox(0.222, 0.125, 0.07, card, 0.003);
  g.add(body);
  const print = canvas(512, 288, (c) => {
    c.fillStyle = "#f6fafd";
    c.fillRect(0, 0, 512, 288);
    c.fillStyle = "#1f6fd6";
    c.fillRect(0, 0, 512, 96);
    c.fillStyle = "#ffffff";
    c.font = `800 58px ${FONT}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("NITRILE GLOVES", 256, 50, 480);
    c.fillStyle = "#123a5c";
    c.beginPath();
    c.ellipse(256, 172, 196, 46, 0, 0, Math.PI * 2);
    c.fill();
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.218, 0.121), new THREE.MeshStandardMaterial({ map: print, roughness: 0.75 }));
  face.position.z = 0.0355;
  g.add(face);
  // The next gloves, just showing in the slot: the box is never empty.
  const next = paint("#3b7fe0");
  for (const [x, r] of [[-0.052, 0.018], [-0.018, 0.022], [0.02, 0.02], [0.055, 0.017]]) {
    const t = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), next);
    t.scale.set(1.3, 0.62, 0.3);
    t.position.set(x, -0.012, 0.036);
    t.rotation.z = x * 6;
    g.add(t);
  }
  // Held on the wall by a steel bracket.
  const tray = roundedBox(0.23, 0.006, 0.078, CHROME, 0.002);
  tray.position.y = -0.066;
  g.add(tray);
  return g;
}

/* ---------- the board ---------- */

/** Pixels to a metre on the board's picture. */
const PX = 1100;

const boardTexture = () =>
  canvas(Math.round(BOARD.w * PX), Math.round(BOARD.h * PX), (g) => {
    const [W, H] = [g.canvas.width, g.canvas.height];
    g.fillStyle = "#2b5678";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#1f3b57";
    g.fillRect(0, 0, W, 0.082 * PX);
    g.fillStyle = "#ffffff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `800 50px ${FONT}`;
    g.fillText("PUT ON BEFORE YOU START", W / 2, 0.043 * PX, W - 36);
    g.strokeStyle = "rgba(255,255,255,.85)";
    g.lineWidth = 7;
    g.strokeRect(5, 5, W - 10, H - 10);
  });

/** The empty places: a dashed outline of what belongs in each. The same size as the board; each place shows its part. */
const outlineTexture = () =>
  canvas(Math.round(BOARD.w * PX), Math.round(BOARD.h * PX), (g) => {
    const X = (x: number) => (x + BOARD.w / 2) * PX;
    const Y = (y: number) => (BOARD.h - y) * PX;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 5;
    g.lineJoin = "round";
    g.setLineDash([17, 11]);
    g.strokeStyle = "rgba(255,255,255,.7)";
    g.fillStyle = "rgba(255,255,255,.07)";
    const [cx, cy] = PLACE.coat.at;
    g.beginPath();
    const half: [number, number][] = [[0.03, -0.045], [0.1, -0.085], [0.15, -0.13], [0.172, -0.3], [0.168, -0.55], [0.118, -0.555], [0.116, -0.3], [0.132, -0.745]];
    half.forEach(([x, y], i) => (i ? g.lineTo(X(cx + x), Y(cy + y)) : g.moveTo(X(cx + x), Y(cy + y))));
    for (const [x, y] of [...half].reverse()) g.lineTo(X(cx - x), Y(cy + y));
    g.closePath();
    g.fill();
    g.stroke();
    const [ox, oy] = PLACE.goggles.at;
    g.beginPath();
    g.roundRect(X(ox - 0.076), Y(oy + 0.033), 0.152 * PX, 0.066 * PX, 0.024 * PX);
    g.fill();
    g.stroke();
    const [lx, ly] = PLACE.gloves.at;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.roundRect(X(lx + s * 0.052 - 0.036), Y(ly - 0.085), 0.072 * PX, 0.085 * PX, 0.026 * PX);
      g.fill();
      g.stroke();
    }
    g.setLineDash([]);
    g.fillStyle = "#ffffff";
    const word = (t: string, x: number, y: number, px: number) => {
      g.font = `700 ${px}px ${FONT}`;
      g.fillText(t, X(x), Y(y));
    };
    word("WORN", cx, cy - 0.27, 52);
    word("tap here to", cx, cy - 0.335, 30);
    word("hang it back", cx, cy - 0.37, 30);
    word("WORN", ox, oy, 38);
    for (const s of [-1, 1]) word("WORN", lx + s * 0.052, ly - 0.128, 22);
  });

const glowTexture = () =>
  canvas(128, 128, (g) => {
    g.filter = "blur(9px)";
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.roundRect(20, 20, 88, 88, 22);
    g.fill();
  });

export class PpeStation {
  readonly group = new THREE.Group();
  /** What takes the taps, one for each piece: `userData.ppe` names it. */
  readonly hits: THREE.Mesh[] = [];
  readonly motion = new GearMotion();
  private readonly pieces = {} as Record<PPEKey, THREE.Group>;
  private readonly glows = {} as Record<PPEKey, THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>>;
  private readonly outlines = {} as Record<PPEKey, THREE.Mesh>;
  private readonly home = new THREE.Vector3();
  private readonly you = new THREE.Vector3();
  private shown = "";

  /** `calm`: the learner asked for less movement. */
  constructor(private readonly calm: () => boolean) {
    const still = new THREE.Group();
    const back = roundedBox(BOARD.w, BOARD.h, 0.012, paint("#1f3b57"), 0.004);
    back.position.set(0, BOARD.h / 2, 0.007);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w - 0.006, BOARD.h - 0.006), new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.7 }));
    front.position.set(0, BOARD.h / 2, Z);
    still.add(back, front);

    // The coat hook with its hanger, which stay when the coat is worn.
    const [cx, cy, cz] = PLACE.coat.at;
    const wood = paint("#c48f55");
    const plate = roundedBox(0.03, 0.044, 0.006, CHROME, 0.003);
    plate.position.set(cx, cy + 0.012, Z + 0.003);
    const peg = rodBetween(new THREE.Vector3(cx, cy + 0.006, Z), new THREE.Vector3(cx, cy + 0.012, cz + 0.012), 0.0052, CHROME, 10);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 10), CHROME);
    tip.position.set(cx, cy + 0.012, cz + 0.014);
    const wire = new THREE.Mesh(new THREE.TorusGeometry(0.0125, 0.0022, 8, 20, Math.PI * 1.35), CHROME);
    wire.position.set(cx, cy + 0.0045, cz);
    wire.rotation.z = -0.35 * Math.PI;
    still.add(plate, peg, tip, wire, rodBetween(new THREE.Vector3(cx, cy - 0.008, cz), new THREE.Vector3(cx, cy - 0.07, cz), 0.0024, CHROME, 8));
    for (const s of [-1, 1]) still.add(rodBetween(new THREE.Vector3(cx, cy - 0.068, cz), new THREE.Vector3(cx + 0.1 * s, cy - 0.106, cz), 0.0075, wood, 10));

    // The peg for the goggles.
    const [gx, gy] = PLACE.goggles.at;
    still.add(rodBetween(new THREE.Vector3(gx, gy + 0.07, Z), new THREE.Vector3(gx, gy + 0.074, Z + 0.05), 0.0055, CHROME, 10));
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0095, 12, 10), CHROME);
    knob.position.set(gx, gy + 0.075, Z + 0.053);
    still.add(knob);

    const box = gloveBox();
    const [lx, ly] = PLACE.gloves.at;
    box.position.set(lx, ly + 0.012, Z + 0.036);
    still.add(box);
    drawnJoined(still);
    this.group.add(still);

    const glow = glowTexture();
    const outline = new THREE.MeshBasicMaterial({ map: outlineTexture(), transparent: true, depthWrite: false, toneMapped: false });
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    const make = { coat: buildCoat, goggles: buildGoggles, gloves: buildGloves };
    for (const k of GEAR) {
      const piece = make[k]();
      piece.position.set(...PLACE[k].at);
      this.pieces[k] = piece;
      const [x, y, z, w, h, d] = PLACE[k].hit;
      const lit = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.07, h + 0.07), new THREE.MeshBasicMaterial({ map: glow, color: "#ffdf8a", transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
      lit.position.set(x, y, Z + 0.0015);
      lit.visible = false;
      this.glows[k] = lit;
      const empty = new THREE.PlaneGeometry(w, h);
      const uv = empty.attributes.uv;
      for (let i = 0; i < 4; i++) uv.setXY(i, (x + (uv.getX(i) - 0.5) * w) / BOARD.w + 0.5, (y + (uv.getY(i) - 0.5) * h) / BOARD.h);
      const place = new THREE.Mesh(empty, outline);
      place.position.set(x, y, Z + 0.001);
      place.visible = false;
      this.outlines[k] = place;
      this.group.add(piece, lit, place);
      const hit = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hidden);
      hit.position.set(x, y, z);
      hit.userData.ppe = k;
      this.hits.push(hit);
    }
    // Only the boxes over the places are felt by a tap: not the board, nor a coat in the air.
    this.group.traverse((o) => (o.raycast = () => {}));
    this.group.add(...this.hits);
    this.group.userData.ppeStation = "safety station"; // (also keeps it out of what is joined with the bench)
  }

  set(k: PPEKey, worn: boolean) {
    this.motion.set(k, worn, this.calm());
  }

  /** Every frame. `camera` is where the learner's eyes are: that is where the gear goes to. */
  step(dt: number, camera: THREE.Camera) {
    this.motion.step(dt);
    const calm = this.calm();
    const looks = GEAR.map((k) => this.motion.look(k, calm));
    const now = looks.map((l) => `${l.away},${l.glow.toFixed(3)},${l.lift.toFixed(3)}`).join();
    if (now === this.shown && looks.every((l) => l.away === 0 || l.away === 1)) return;
    this.shown = now;
    // A little in front of the learner and below the picture, as clothes are put on.
    this.you.set(0, -0.45, -0.7).applyMatrix4(camera.matrixWorld);
    this.group.worldToLocal(this.you);
    GEAR.forEach((k, i) => {
      const { away, glow, lift } = looks[i];
      const o = this.pieces[k];
      o.visible = away < 1;
      this.outlines[k].visible = away > 0.15;
      this.home.set(...PLACE[k].at);
      o.position.lerpVectors(this.home, this.you, away);
      o.position.y += Math.sin(away * Math.PI) * 0.08 + lift * 0.012;
      o.position.z += lift * 0.012;
      o.scale.setScalar(1 - 0.7 * away);
      o.rotation.z = Math.sin(away * Math.PI) * 0.12;
      const g = this.glows[k];
      g.visible = glow > 0;
      g.material.opacity = glow;
    });
  }
}
