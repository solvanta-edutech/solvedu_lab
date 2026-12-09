/**
 * Low-poly 3D models of lab apparatus, real size in metres, origin at the base centre.
 * Glassware is built with LatheGeometry so it reads as real glass from any angle.
 * Kept cheap (few segments, shared materials) for modest phones.
 */
import * as THREE from "three";

const SEG = 20;
const glass = new THREE.MeshStandardMaterial({
  color: "#d6ecff",
  transparent: true,
  opacity: 0.3,
  roughness: 0.05,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const steel = new THREE.MeshStandardMaterial({ color: "#a4adb5", metalness: 0.7, roughness: 0.35 });
const dark = new THREE.MeshStandardMaterial({ color: "#2b2f33", roughness: 0.6 });
const white = new THREE.MeshStandardMaterial({ color: "#f3f4f2", roughness: 0.5 });
const plastic = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 });
const marks = new THREE.MeshBasicMaterial({ color: "#2a3a48" });

/** Lathe from (radius, height) pairs, in metres. */
function lathe(profile: [number, number][], mat: THREE.Material = glass) {
  return new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), SEG), mat);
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

function box(w: number, h: number, d: number, mat: THREE.Material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.y = h / 2;
  return m;
}

/** Thin graduation ticks up a tube (x offset = tube radius). */
function ticks(g: THREE.Group, r: number, y0: number, y1: number, n: number) {
  for (let i = 0; i <= n; i++) {
    const major = i % 5 === 0;
    const t = new THREE.Mesh(new THREE.BoxGeometry(major ? 0.006 : 0.0035, 0.0007, 0.0007), marks);
    t.position.set(0, y0 + ((y1 - y0) * i) / n, r + 0.0006);
    g.add(t);
  }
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

const builders: Record<string, (size?: number) => THREE.Group> = {
  burette() {
    const g = new THREE.Group();
    // retort stand: base plate + rod + boss clamp
    g.add(at(box(0.2, 0.015, 0.13, dark), 0, 0, -0.02));
    g.add(at(cyl(0.006, 0.006, 0.75, steel, 8), -0.07, 0.015, -0.05));
    g.add(at(box(0.03, 0.03, 0.03, dark), -0.07, 0.585, -0.05)); // boss head on the rod
    g.add(at(box(0.07, 0.012, 0.012, steel), -0.035, 0.594, -0.05)); // clamp arm
    g.add(at(box(0.018, 0.03, 0.018, plastic("#c0392b")), 0, 0.585, -0.05)); // clamp jaws round the burette
    // burette: 50 cm³ tube ~ 0.6 m long, tap near the bottom
    const b = new THREE.Group();
    b.add(at(cyl(0.006, 0.006, 0.6, glass, 12), 0, 0.12, 0));
    b.add(at(cyl(0.0015, 0.006, 0.05, glass, 10), 0, 0.07, 0));
    const tap = at(box(0.03, 0.008, 0.008, plastic("#2c6fbf")), 0, 0.1, 0);
    b.add(tap);
    ticks(b, 0.006, 0.18, 0.7, 50);
    g.add(at(b, 0, 0.015, -0.05));
    g.userData.height = 0.75;
    return g;
  },
  pipette() {
    const g = new THREE.Group();
    // lying in a pipette rack (shown horizontal on the shelf)
    const p = new THREE.Group();
    p.add(at(cyl(0.003, 0.003, 0.18, glass, 10), 0, 0.27, 0));
    p.add(lathe([[0.001, 0], [0.003, 0.05], [0.012, 0.12], [0.012, 0.2], [0.003, 0.27]]));
    p.add(at(cyl(0.012, 0.009, 0.05, plastic("#2fa36b")), 0, 0.45, 0)); // filler bulb
    const mark = new THREE.Mesh(new THREE.TorusGeometry(0.0032, 0.0006, 4, 16), marks);
    mark.rotation.x = Math.PI / 2;
    mark.position.y = 0.36;
    p.add(mark);
    p.rotation.z = Math.PI / 2;
    p.position.set(0.25, 0.015, 0);
    g.add(p);
    g.add(at(box(0.04, 0.03, 0.06, plastic("#c9ced3")), -0.18, 0, 0));
    g.add(at(box(0.04, 0.03, 0.06, plastic("#c9ced3")), 0.18, 0, 0));
    g.userData.height = 0.05;
    return g;
  },
  beaker() {
    const g = new THREE.Group();
    g.add(lathe([[0, 0], [0.035, 0], [0.037, 0.003], [0.037, 0.09], [0.039, 0.093]]));
    // pouring spout
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.012, 3), glass);
    sp.rotation.z = Math.PI / 2;
    sp.position.set(0.04, 0.088, 0);
    g.add(sp);
    ticks(g, 0.037, 0.02, 0.08, 4);
    g.userData.height = 0.095;
    return g;
  },
  conical() {
    const g = new THREE.Group();
    g.add(lathe([[0, 0], [0.042, 0], [0.044, 0.005], [0.04, 0.03], [0.016, 0.1], [0.016, 0.135], [0.018, 0.14]]));
    g.userData.height = 0.14;
    return g;
  },
  cylinder(size = 50) {
    const g = new THREE.Group();
    const r = { 10: 0.007, 25: 0.01, 50: 0.012, 100: 0.016 }[size] ?? 0.012;
    const h = { 10: 0.13, 25: 0.16, 50: 0.19, 100: 0.24 }[size] ?? 0.19;
    g.add(lathe([[0.03 * (r / 0.012) + 0.012, 0], [0.03 * (r / 0.012) + 0.012, 0.01]], plastic("#3d7fc4")));
    g.add(lathe([[0, 0.01], [r, 0.01], [r, h], [r + 0.003, h + 0.004]]));
    ticks(g, r, 0.03, h - 0.015, 20);
    g.userData.height = h;
    return g;
  },
  volflask() {
    const g = new THREE.Group();
    g.add(lathe([[0, 0], [0.03, 0.002], [0.045, 0.03], [0.04, 0.07], [0.008, 0.1], [0.008, 0.22], [0.011, 0.225]]));
    const line = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0008, 4, 16), marks);
    line.rotation.x = Math.PI / 2;
    line.position.y = 0.18;
    g.add(line, at(cyl(0.011, 0.011, 0.02, plastic("#2c6fbf")), 0, 0.225, 0));
    g.userData.height = 0.25;
    return g;
  },
  washbottle() {
    const g = new THREE.Group();
    g.add(cyl(0.035, 0.035, 0.15, new THREE.MeshStandardMaterial({ color: "#eaf4ff", transparent: true, opacity: 0.75 })));
    g.add(at(cyl(0.02, 0.02, 0.02, plastic("#2c6fbf")), 0, 0.15, 0));
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.09, 8), plastic("#e8e8e8"));
    spout.position.set(0.03, 0.2, 0);
    spout.rotation.z = -0.9;
    g.add(spout);
    g.userData.height = 0.22;
    return g;
  },
  tile() {
    const g = new THREE.Group();
    g.add(box(0.15, 0.008, 0.15, white));
    g.userData.height = 0.01;
    return g;
  },
  funnel() {
    const g = new THREE.Group();
    g.add(lathe([[0.004, 0], [0.004, 0.04], [0.035, 0.09], [0.037, 0.092]]));
    g.userData.height = 0.09;
    return g;
  },
  filterfunnel() {
    const g = new THREE.Group();
    g.add(lathe([[0.005, 0], [0.005, 0.05], [0.045, 0.11], [0.047, 0.113]]));
    g.add(at(lathe([[0.004, 0], [0.04, 0.055]], new THREE.MeshStandardMaterial({ color: "#fbfaf5", side: THREE.DoubleSide })), 0, 0.055, 0));
    g.userData.height = 0.11;
    return g;
  },
  tripod() {
    const g = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.2, 6), dark);
      const a = (k * Math.PI * 2) / 3;
      leg.position.set(Math.cos(a) * 0.06, 0.1, Math.sin(a) * 0.06);
      leg.rotation.set(Math.sin(a) * 0.15, 0, -Math.cos(a) * 0.15);
      g.add(leg);
    }
    g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.004, 5, 24).rotateX(Math.PI / 2), dark), 0, 0.2, 0));
    g.add(at(box(0.15, 0.003, 0.15, new THREE.MeshStandardMaterial({ color: "#7d838a", metalness: 0.5, roughness: 0.6 })), 0, 0.203, 0));
    g.userData.height = 0.21;
    return g;
  },
  hotplate() {
    const g = new THREE.Group();
    g.add(box(0.2, 0.09, 0.28, white));
    g.add(at(box(0.18, 0.012, 0.18, new THREE.MeshStandardMaterial({ color: "#c6ccd2", metalness: 0.4 })), 0, 0.09, -0.03));
    for (const x of [-0.05, 0.05]) {
      const k = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 14), dark);
      k.rotation.x = Math.PI / 2;
      k.position.set(x, 0.045, 0.145);
      g.add(k);
    }
    g.userData.height = 0.1;
    return g;
  },
  waterbath() {
    const g = new THREE.Group();
    g.add(box(0.36, 0.18, 0.28, white));
    g.add(at(box(0.32, 0.002, 0.24, new THREE.MeshStandardMaterial({ color: "#8fc6ef", transparent: true, opacity: 0.7 })), 0, 0.17, 0));
    const s = screen(0.07, 0.035, "60.0");
    s.position.set(0, 0.11, 0.141);
    g.add(s);
    g.userData.height = 0.18;
    return g;
  },
  thermometer() {
    const g = new THREE.Group();
    const t = new THREE.Group();
    t.add(cyl(0.0035, 0.0035, 0.3, new THREE.MeshStandardMaterial({ color: "#f5fbff", transparent: true, opacity: 0.6 }), 8));
    t.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.005, 8, 6), new THREE.MeshStandardMaterial({ color: "#d0302a" })), 0, 0, 0));
    t.add(at(cyl(0.0012, 0.0012, 0.12, new THREE.MeshStandardMaterial({ color: "#d0302a" }), 6), 0, 0, 0));
    t.rotation.z = Math.PI / 2;
    t.position.set(0.15, 0.005, 0);
    g.add(t);
    g.userData.height = 0.01;
    return g;
  },
  balance() {
    const g = new THREE.Group();
    g.add(box(0.2, 0.07, 0.27, white));
    g.add(at(cyl(0.065, 0.065, 0.006, steel, 24), 0, 0.07, -0.03));
    const s = screen(0.09, 0.03, "0.00 g");
    s.position.set(0, 0.04, 0.136);
    g.add(s);
    g.userData.height = 0.08;
    return g;
  },
  bunsen() {
    const g = new THREE.Group();
    g.add(cyl(0.035, 0.04, 0.012, dark, 16));
    g.add(at(cyl(0.009, 0.009, 0.13, steel, 10), 0, 0.012, 0));
    g.userData.height = 0.14;
    return g;
  },
  phmeter() {
    const g = new THREE.Group();
    g.add(box(0.16, 0.05, 0.2, plastic("#e9edf0")));
    const s = screen(0.08, 0.035, "7.00");
    s.rotation.x = -0.5;
    s.position.set(0, 0.055, 0.02);
    g.add(s);
    g.add(at(cyl(0.005, 0.005, 0.18, plastic("#25313b"), 8), 0.11, 0, -0.04));
    g.userData.height = 0.18;
    return g;
  },
  meter() {
    const g = builders.phmeter();
    g.children.forEach((c) => {
      if ((c as THREE.Mesh).material instanceof THREE.MeshBasicMaterial) {
        g.remove(c);
      }
    });
    const s = screen(0.08, 0.035, "0 µS");
    s.rotation.x = -0.5;
    s.position.set(0, 0.055, 0.02);
    g.add(s);
    return g;
  },
  colorimeter() {
    const g = new THREE.Group();
    g.add(box(0.18, 0.08, 0.22, plastic("#dce3e9")));
    g.add(at(box(0.025, 0.02, 0.025, dark), 0.04, 0.08, -0.03));
    const s = screen(0.07, 0.03, "0.000");
    s.position.set(-0.03, 0.045, 0.111);
    g.add(s);
    g.userData.height = 0.1;
    return g;
  },
  centrifuge() {
    const g = new THREE.Group();
    g.add(cyl(0.12, 0.13, 0.16, white, 24));
    g.add(at(cyl(0.11, 0.11, 0.02, new THREE.MeshStandardMaterial({ color: "#6fa8dc", transparent: true, opacity: 0.6 }), 24), 0, 0.16, 0));
    g.userData.height = 0.18;
    return g;
  },
  stopwatch() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 20), plastic("#c0392b"));
    body.position.y = 0.006;
    const s = screen(0.04, 0.018, "0:00");
    s.rotation.x = -Math.PI / 2;
    s.position.y = 0.0125;
    g.add(body, s);
    g.userData.height = 0.015;
    return g;
  },
  sepfunnel() {
    const g = new THREE.Group();
    g.add(at(cyl(0.004, 0.004, 0.06, glass, 8), 0, 0, 0));
    g.add(at(box(0.025, 0.006, 0.006, plastic("#2c6fbf")), 0, 0.05, 0));
    g.add(at(lathe([[0.004, 0], [0.04, 0.07], [0.05, 0.12], [0.03, 0.17], [0.01, 0.19], [0.01, 0.21]]), 0, 0.06, 0));
    g.userData.height = 0.27;
    return g;
  },
  distillation() {
    const g = new THREE.Group();
    // round-bottom flask, still head, sloping condenser
    g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), glass), 0, 0.05, 0));
    g.add(at(cyl(0.008, 0.008, 0.08, glass, 10), 0, 0.09, 0));
    const c = new THREE.Group();
    c.add(at(cyl(0.016, 0.016, 0.3, glass, 12), 0, 0, 0));
    c.add(at(cyl(0.006, 0.006, 0.3, glass, 8), 0, 0, 0));
    c.rotation.z = -1.25;
    c.position.set(0.02, 0.17, 0);
    g.add(c);
    g.userData.height = 0.2;
    return g;
  },
  testtubes() {
    const g = new THREE.Group();
    g.add(at(box(0.2, 0.012, 0.06, plastic("#d7b98b")), 0, 0, 0));
    g.add(at(box(0.2, 0.012, 0.06, plastic("#d7b98b")), 0, 0.07, 0));
    for (let k = 0; k < 5; k++) g.add(at(lathe([[0, 0.012], [0.007, 0.016], [0.008, 0.15]]), -0.08 + k * 0.04, 0, 0));
    g.userData.height = 0.15;
    return g;
  },
  basin() {
    const g = new THREE.Group();
    g.add(lathe([[0, 0], [0.03, 0.002], [0.05, 0.025], [0.052, 0.03]], new THREE.MeshStandardMaterial({ color: "#f6f4ee", side: THREE.DoubleSide })));
    g.userData.height = 0.03;
    return g;
  },
};

export function makeApparatus(model: string, size?: number): THREE.Group {
  const b = builders[model] ?? builders.conical;
  const g = b(size);
  g.userData.model = model;
  return g;
}

export const MODELS = Object.keys(builders);
