/**
 * 3D models of lab apparatus, real size in metres, origin at the base centre, front towards +z.
 * Used in the equipment store, on the side bench, and (some) as working kit at the bench.
 *
 * Stage 4A correction: rebuilt to match the redesigned laboratory: borosilicate glass with
 * printed graduations, PTFE stopcocks, brushed stainless steel, cast stands, white instrument
 * housings with dark sloped control panels and real displays. Still cheap: lathes and boxes with
 * few segments and shared materials.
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
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const SEG = 24;
const glass = new THREE.MeshStandardMaterial({
  color: "#e2f1fa",
  transparent: true,
  opacity: 0.28,
  roughness: 0.04,
  metalness: 0,
  envMapIntensity: 1.4,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const steel = new THREE.MeshStandardMaterial({ color: "#bcc4ca", metalness: 0.85, roughness: 0.3 });
const chrome = new THREE.MeshStandardMaterial({ color: "#dfe4e8", metalness: 0.95, roughness: 0.15 });
const cast = new THREE.MeshStandardMaterial({ color: "#3a4249", metalness: 0.25, roughness: 0.5 });
const dark = new THREE.MeshStandardMaterial({ color: "#2b2f33", roughness: 0.6 });
const panel = new THREE.MeshStandardMaterial({ color: "#1e262c", roughness: 0.45 });
const white = new THREE.MeshStandardMaterial({ color: "#f3f4f2", roughness: 0.45 });
const housing = new THREE.MeshStandardMaterial({ color: "#eef1f3", roughness: 0.42 });
const housing2 = new THREE.MeshStandardMaterial({ color: "#d6dce1", roughness: 0.5 });
const ptfe = new THREE.MeshStandardMaterial({ color: "#f6f7f7", roughness: 0.35 });
const rubber = new THREE.MeshStandardMaterial({ color: "#1b1d1f", roughness: 0.85 });
const porcelain = new THREE.MeshStandardMaterial({ color: "#f7f5ef", roughness: 0.22, side: THREE.DoubleSide });
const enamel = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
const plastic = (c: string, roughness = 0.5) => new THREE.MeshStandardMaterial({ color: c, roughness });
const marks = new THREE.MeshBasicMaterial({ color: "#2a3a48" });
const water = new THREE.MeshStandardMaterial({ color: "#9fd0ee", transparent: true, opacity: 0.55, roughness: 0.05, depthWrite: false });

/** Lathe from (radius, height) pairs, in metres. */
function lathe(profile: [number, number][], mat: THREE.Material = glass, seg = SEG) {
  return new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg), mat);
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
function rbox(w: number, h: number, d: number, mat: THREE.Material, r = 0.008) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2)), mat);
  m.position.y = h / 2;
  return m;
}

/** Thin graduation ticks up a tube (z offset = tube radius), on the front. */
function ticks(g: THREE.Group, r: number, y0: number, y1: number, n: number, mat: THREE.Material = marks) {
  for (let i = 0; i <= n; i++) {
    const major = i % 5 === 0;
    const t = new THREE.Mesh(new THREE.BoxGeometry(major ? 0.006 : 0.0035, 0.0007, 0.0007), mat);
    t.position.set(0, y0 + ((y1 - y0) * i) / n, r + 0.0006);
    g.add(t);
  }
}

/** A printed white marking patch wrapped round the front of a round vessel. */
function patch(r: number, y0: number, h: number, arc = 0.9) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.0004, r + 0.0004, h, 12, 1, true, -arc / 2, arc), enamel);
  m.position.y = y0 + h / 2;
  return m;
}

/** A small printed label on a canvas (wash bottle, instruments). */
function labelPlane(w: number, h: number, text: string, bg = "#ffffff", fg = "#1f3b57") {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = Math.round((256 * h) / w);
  const x = c.getContext("2d")!;
  x.fillStyle = bg;
  x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = fg;
  x.font = `700 ${Math.round(c.height * 0.42)}px system-ui, sans-serif`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, c.width / 2, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
}

export function screen(w: number, h: number, text: string) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#1b2a1f";
  x.fillRect(0, 0, 128, 64);
  x.fillStyle = "#7dff9a";
  x.font = "bold 34px monospace";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, 64, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
  m.userData.screen = { canvas: c, tex };
  return m;
}

/** Change the digits on an apparatus display (water bath, balance, meters). */
export function setScreenText(obj: THREE.Object3D, text: string) {
  obj.traverse((o) => {
    const sc = o.userData.screen as { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture } | undefined;
    if (!sc) return;
    const x = sc.canvas.getContext("2d")!;
    x.fillStyle = "#1b2a1f";
    x.fillRect(0, 0, 128, 64);
    x.fillStyle = "#7dff9a";
    x.font = "bold 34px monospace";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(text, 64, 34);
    sc.tex.needsUpdate = true;
  });
}

/** Push buttons on a control panel (small raised keys). */
function keys(g: THREE.Object3D, xs: number[], y: number, z: number, colour = "#cfd6db", size = 0.012) {
  for (const x of xs) g.add(at(box(size, 0.004, size, plastic(colour, 0.4)), x, y, z));
}

/** A sloped front control panel with a display, on an instrument housing (front = +z). */
function sloped(g: THREE.Group, w: number, y0: number, z0: number, text: string, tilt = 0.55) {
  const p = new THREE.Group();
  p.add(at(box(w, 0.004, 0.05, panel), 0, 0, 0));
  const s = screen(w * 0.45, 0.022, text);
  s.rotation.x = -Math.PI / 2;
  s.position.set(-w * 0.18, 0.0045, -0.004);
  p.add(s);
  keys(p, [w * 0.18, w * 0.32], 0.004, -0.004);
  p.rotation.x = tilt;
  p.position.set(0, y0, z0);
  g.add(p);
}

/** A retort stand: a cast base and a steel rod (rod at x, z). */
function retortStand(g: THREE.Group, h: number, rodX0 = -0.07, rodZ = -0.05, baseW = 0.2, baseD = 0.13) {
  g.add(at(rbox(baseW, 0.016, baseD, cast, 0.005), 0, 0, rodZ + 0.03));
  g.add(at(cyl(0.0065, 0.0065, h, steel, 10), rodX0, 0.016, rodZ));
  g.add(at(cyl(0.0085, 0.0085, 0.004, chrome, 10), rodX0, 0.016, rodZ)); // rod collar
}

/** A boss head and a clamp arm reaching from the rod to x = 0 at height y. */
function bossClamp(g: THREE.Group, rodX0: number, y: number, z: number, jawR = 0.012) {
  g.add(at(rbox(0.026, 0.026, 0.026, cast, 0.004), rodX0, y - 0.013, z));
  g.add(rodX(0.004, 0.025, chrome, rodX0, y, z + 0.022)); // the screw
  g.add(rodX(0.004, Math.abs(rodX0), steel, rodX0 / 2, y, z));
  // two rubber-lined jaws either side of the held vessel
  for (const s of [-1, 1]) g.add(at(box(0.008, 0.022, 0.012, plastic("#c0392b", 0.7)), s * jawR, y - 0.011, z));
}

/** A PTFE stopcock across a vertical glass tube at height y: barrel with a blue key. */
function stopcock(g: THREE.Group, y: number, r = 0.006) {
  g.add(rodX(r * 1.3, 0.028, ptfe, 0, y, 0));
  g.add(at(box(0.004, 0.016, 0.02, plastic("#2c6fbf", 0.4)), 0.016, y - 0.008, 0));
  g.add(rodX(0.0035, 0.006, plastic("#2c6fbf", 0.4), -0.017, y, 0));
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
    p.add(at(cyl(0.011, 0.009, 0.055, plastic("#2fa36b", 0.6)), 0, 0.44, 0)); // pipette pump body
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
    g.add(cyl(r * 2.6 + 0.012, r * 2.6 + 0.014, 0.01, plastic("#3d7fc4", 0.45), 6));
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
    g.add(at(lathe([[0.0075, 0], [0.0085, 0.012], [0.0105, 0.013]], plastic("#2c6fbf", 0.4), 12), 0, 0.215, 0));
    g.add(at(cyl(0.012, 0.012, 0.012, plastic("#2c6fbf", 0.4), 8), 0, 0.228, 0));
    g.userData.height = 0.24;
    return g;
  },
  washbottle() {
    const g = new THREE.Group();
    // LDPE squeeze bottle with a screw cap and a bent delivery tube
    g.add(lathe([[0, 0], [0.034, 0.002], [0.036, 0.01], [0.036, 0.12], [0.03, 0.14], [0.016, 0.152], [0.016, 0.16]], new THREE.MeshStandardMaterial({ color: "#f2f6f8", transparent: true, opacity: 0.85, roughness: 0.55 }), 20));
    g.add(at(cyl(0.019, 0.019, 0.022, plastic("#2c6fbf", 0.45), 18), 0, 0.155, 0));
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
    g.add(rbox(0.15, 0.008, 0.15, porcelain, 0.003));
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
    // Steel tripod: three splayed legs with feet, a ring, and a wire gauze with a ceramic centre.
    for (let k = 0; k < 3; k++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.2, 8), steel);
      const a = (k * Math.PI * 2) / 3;
      leg.position.set(Math.cos(a) * 0.065, 0.1, Math.sin(a) * 0.065);
      leg.rotation.set(Math.sin(a) * 0.14, 0, -Math.cos(a) * 0.14);
      g.add(leg);
      g.add(at(cyl(0.007, 0.007, 0.004, rubber, 10), Math.cos(a) * 0.078, 0, Math.sin(a) * 0.078));
    }
    g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.0045, 6, 32).rotateX(Math.PI / 2), steel), 0, 0.199, 0));
    // gauze: a wire mesh square (a grid texture) with a ceramic disc in the middle
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d")!;
    x.clearRect(0, 0, 64, 64);
    x.strokeStyle = "#8d959c";
    x.lineWidth = 1;
    for (let i = 2; i < 64; i += 4) {
      x.beginPath();
      x.moveTo(i, 0);
      x.lineTo(i, 64);
      x.moveTo(0, i);
      x.lineTo(64, i);
      x.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.15), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, metalness: 0.5, roughness: 0.6, side: THREE.DoubleSide }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.205;
    g.add(mesh);
    g.add(at(box(0.15, 0.002, 0.004, steel), 0, 0.203, -0.075));
    g.add(at(box(0.15, 0.002, 0.004, steel), 0, 0.203, 0.075));
    g.add(at(cyl(0.045, 0.045, 0.002, porcelain, 24), 0, 0.204, 0));
    g.userData.height = 0.21;
    return g;
  },
  hotplate() {
    const g = new THREE.Group();
    // Hot plate stirrer: white housing, glass-ceramic top, dark sloped control panel with two
    // aluminium knobs and indicator lights.
    g.add(rbox(0.2, 0.085, 0.28, housing, 0.01));
    const top = rbox(0.18, 0.012, 0.18, new THREE.MeshStandardMaterial({ color: "#c6ccd2", metalness: 0.4, roughness: 0.25 }), 0.004);
    top.position.set(0, 0.088 + 0.006, -0.03);
    top.userData.heatTop = true;
    g.add(top);
    const front = new THREE.Group();
    front.add(at(box(0.19, 0.05, 0.004, panel), 0, 0, 0));
    for (const kx of [-0.05, 0.05]) {
      const k = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.015, 0.014, 20), chrome);
      k.rotation.x = Math.PI / 2;
      k.position.set(kx, 0.025, 0.008);
      front.add(k);
      front.add(at(box(0.002, 0.008, 0.002, panel), kx, 0.033, 0.0155));
    }
    front.add(at(box(0.008, 0.004, 0.002, plastic("#e5484d", 0.3)), 0, 0.035, 0.003));
    front.add(at(box(0.008, 0.004, 0.002, plastic("#39d36f", 0.3)), 0, 0.022, 0.003));
    front.rotation.x = -0.18;
    front.position.set(0, 0.012, 0.141);
    g.add(front);
    g.userData.height = 0.1;
    return g;
  },
  waterbath() {
    const g = new THREE.Group();
    // Thermostatic bath: an open stainless tank in a white housing, a front display, and the
    // lid stood open behind. Vessels stand on the perforated floor at 0.03 m.
    const W = 0.36;
    const D = 0.28;
    const H = 0.18;
    const t = 0.014;
    g.add(at(box(W, 0.012, D, housing), 0, 0, 0));
    g.add(at(box(W, H, t, housing), 0, 0, D / 2 - t / 2));
    g.add(at(box(W, H, t, housing), 0, 0, -D / 2 + t / 2));
    g.add(at(box(t, H, D, housing), W / 2 - t / 2, 0, 0));
    g.add(at(box(t, H, D, housing), -W / 2 + t / 2, 0, 0));
    // stainless liner and rim
    g.add(at(box(W - 2 * t, 0.003, D - 2 * t, steel), 0, 0.027, 0));
    for (const [w, d, x, z] of [
      [W, t, 0, D / 2 - t / 2],
      [W, t, 0, -D / 2 + t / 2],
      [t, D, W / 2 - t / 2, 0],
      [t, D, -W / 2 + t / 2, 0],
    ]) g.add(at(box(w, 0.003, d, steel), x, H, z));
    // water surface
    g.add(at(box(W - 2 * t, 0.002, D - 2 * t, water), 0, 0.15, 0));
    // lid, stood open behind the tank
    const lid = new THREE.Group();
    lid.add(at(box(W, 0.006, D * 0.9, steel), 0, 0, -D * 0.45));
    lid.rotation.x = -1.35;
    lid.position.set(0, H, -D / 2);
    g.add(lid);
    // front display and keys
    const s = screen(0.07, 0.035, "60.0");
    s.position.set(-0.05, 0.11, D / 2 + 0.0011);
    g.add(s);
    for (const kx of [0.04, 0.065, 0.09]) {
      const k = box(0.016, 0.016, 0.003, plastic("#cfd6db", 0.4));
      k.position.set(kx, 0.105, D / 2 + 0.0015);
      g.add(k);
    }
    g.add(at(box(W * 0.94, 0.05, 0.001, panel), 0, 0.085, D / 2 + 0.0004));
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
    // Top-pan balance, 0.01 g: white housing, stainless pan on its spider, sloped display panel
    // with keys, and a level bubble.
    g.add(rbox(0.2, 0.07, 0.27, housing, 0.01));
    g.add(at(cyl(0.02, 0.02, 0.004, housing2, 12), 0, 0.07, -0.03));
    g.add(at(cyl(0.065, 0.065, 0.006, steel, 32), 0, 0.07, -0.03));
    g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.0012, 4, 32).rotateX(Math.PI / 2), chrome), 0, 0.076, -0.03));
    const s = screen(0.09, 0.03, "0.00 g");
    s.position.set(0, 0.04, 0.136);
    g.add(s);
    g.add(at(box(0.18, 0.042, 0.001, panel), 0, 0.015, 0.1355));
    for (const [x, c] of [
      [-0.07, "#cfd6db"],
      [0.07, "#2c6fbf"],
    ] as const) {
      const k = box(0.016, 0.012, 0.003, plastic(c, 0.4));
      k.position.set(x, 0.035, 0.137);
      g.add(k);
    }
    g.add(at(cyl(0.006, 0.006, 0.002, plastic("#9fd9b9", 0.2), 12), 0.075, 0.07, 0.1));
    g.userData.height = 0.08;
    return g;
  },
  bunsen() {
    const g = new THREE.Group();
    // Cast base, steel barrel, brass air-regulating collar, gas inlet with a rubber hose stub.
    g.add(lathe([[0, 0], [0.04, 0], [0.042, 0.004], [0.036, 0.012], [0.012, 0.018], [0, 0.018]], cast, 24));
    g.add(at(cyl(0.0085, 0.009, 0.125, steel, 16), 0, 0.016, 0));
    g.add(at(cyl(0.0115, 0.0115, 0.018, plastic("#b8893a", 0.3), 16), 0, 0.03, 0));
    g.add(at(cyl(0.0098, 0.0098, 0.003, chrome, 16), 0, 0.138, 0));
    g.add(rodX(0.004, 0.05, steel, 0.03, 0.022, 0));
    g.add(rodX(0.0065, 0.04, plastic("#e07a2e", 0.6), 0.068, 0.022, 0));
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
    // Housing, a dark flip lid over the cuvette chamber, front display and keys.
    g.add(rbox(0.18, 0.08, 0.22, housing, 0.01));
    g.add(at(rbox(0.06, 0.012, 0.06, panel, 0.004), 0.045, 0.08, -0.04));
    g.add(at(box(0.012, 0.02, 0.012, glass), 0.045, 0.065, -0.04)); // the cuvette, seen through the lid gap
    const s = screen(0.07, 0.03, "0.000");
    s.position.set(-0.03, 0.045, 0.1105);
    g.add(s);
    g.add(at(box(0.17, 0.05, 0.001, panel), 0, 0.017, 0.1102));
    for (const kx of [0.03, 0.05, 0.07]) {
      const k = box(0.012, 0.012, 0.003, plastic("#cfd6db", 0.4));
      k.position.set(kx, 0.038, 0.1115);
      g.add(k);
    }
    g.userData.height = 0.1;
    return g;
  },
  centrifuge() {
    const g = new THREE.Group();
    // Round body, a tinted lid with a viewing window, and a front control panel.
    g.add(lathe([[0, 0], [0.125, 0], [0.13, 0.01], [0.13, 0.14], [0.12, 0.158], [0, 0.158]], housing, 36));
    g.add(at(lathe([[0, 0], [0.118, 0], [0.11, 0.018], [0, 0.024]], new THREE.MeshStandardMaterial({ color: "#5d7f9c", transparent: true, opacity: 0.55, roughness: 0.15 }), 36), 0, 0.158, 0));
    g.add(at(cyl(0.03, 0.03, 0.004, panel, 24), 0, 0.18, 0));
    const p = new THREE.Group();
    p.add(at(box(0.1, 0.045, 0.004, panel), 0, 0, 0));
    const s = screen(0.045, 0.02, "0 rpm");
    s.position.set(-0.02, 0.025, 0.0025);
    p.add(s);
    keys(p, [0.022, 0.038], 0.017, 0.002);
    p.position.set(0, 0.06, 0.128);
    g.add(p);
    g.userData.height = 0.182;
    return g;
  },
  stopwatch() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 28), plastic("#2b3238", 0.5));
    body.position.y = 0.006;
    g.add(body);
    g.add(at(cyl(0.024, 0.024, 0.001, plastic("#c9d2d8", 0.3), 28), 0, 0.012, 0));
    const s = screen(0.036, 0.016, "0:00");
    s.rotation.x = -Math.PI / 2;
    s.position.y = 0.0132;
    g.add(s);
    for (const a of [-0.5, 0, 0.5]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.006, 10), chrome);
      b.rotation.x = Math.PI / 2;
      b.position.set(Math.sin(a) * 0.031, 0.006, -Math.cos(a) * 0.031);
      g.add(b);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.006, 0.0015, 6, 14), chrome);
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
    f.add(at(cyl(0.011, 0.0085, 0.018, plastic("#2c6fbf", 0.4), 10), 0, 0.212, 0)); // stopper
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
    g.add(at(box(0.008, 0.008, 0.06, steel), 0.04, 0.126, -0.04));
    g.userData.height = 0.24;
    return g;
  },
  testtubes() {
    const g = new THREE.Group();
    // Polypropylene rack: a top plate with tube holes, a base, and end supports; five tubes.
    const pp = plastic("#e9edf0", 0.45);
    g.add(at(rbox(0.2, 0.008, 0.06, pp, 0.003), 0, 0, 0));
    g.add(at(rbox(0.2, 0.008, 0.06, pp, 0.003), 0, 0.075, 0));
    for (const x of [-0.098, 0.098]) g.add(at(box(0.006, 0.075, 0.056, pp), x, 0.004, 0));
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

/** A benchtop meter (pH, conductivity): housing, sloped display, keys, and an electrode on a stand arm. */
function benchMeter(text: string, probe: string, tag: string): THREE.Group {
  const g = new THREE.Group();
  g.add(rbox(0.16, 0.045, 0.2, housing, 0.01));
  sloped(g, 0.13, 0.045, 0.05, text, 0.5);
  const lab = labelPlane(0.03, 0.012, tag, "#1f3b57", "#ffffff");
  lab.position.set(-0.05, 0.03, 0.1005);
  g.add(lab);
  // electrode stand: rod, arm and holder with the electrode
  g.add(at(cyl(0.004, 0.004, 0.2, steel, 8), 0.1, 0, -0.06));
  g.add(at(cyl(0.012, 0.012, 0.006, cast, 12), 0.1, 0, -0.06));
  g.add(rodX(0.003, 0.05, steel, 0.125, 0.17, -0.06));
  g.add(at(box(0.014, 0.016, 0.014, plastic("#cfd6db")), 0.15, 0.162, -0.06));
  g.add(at(cyl(0.006, 0.006, 0.12, plastic(probe, 0.4), 12), 0.15, 0.045, -0.06));
  g.add(at(cyl(0.0045, 0.006, 0.02, glass, 12), 0.15, 0.025, -0.06));
  g.userData.height = 0.2;
  return g;
}

export function makeApparatus(model: string, size?: number): THREE.Group {
  const b = builders[model] ?? builders.conical;
  const g = b(size);
  g.userData.model = model;
  return g;
}

export const MODELS = Object.keys(builders);
