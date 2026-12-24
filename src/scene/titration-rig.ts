/**
 * Titration rig on your bench: retort stand and clamp, 50 cm³ burette with a liquid column
 * that follows the instrument engine, white tile and a 250 cm³ conical flask whose liquid
 * follows the flask's real (conical) shape. Built in metres; the bench scene scales it.
 *
 * Also animates drops from the burette tip, the stream when the tap is open, a pipette
 * draining into a vessel and a measuring cylinder being poured.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { asLiquid, groundMark, type GroundMark, glassWalls, LIQUID, liquidGeometry, liquidMaterial, pane, PRINT, printed, settle, turned } from "./glass";

const SEG = 40;
const steel = new THREE.MeshStandardMaterial({ color: "#a4adb5", metalness: 0.7, roughness: 0.35 });
const dark = new THREE.MeshStandardMaterial({ color: "#2b2f33", roughness: 0.6 });
const marks = new THREE.MeshBasicMaterial({ color: "#2a3a48", side: THREE.DoubleSide });

/** Conical flask outer profile (radius, height) in metres: 250 cm³ Erlenmeyer. */
const FLASK: [number, number][] = [[0, 0], [0.042, 0], [0.044, 0.005], [0.04, 0.03], [0.016, 0.1], [0.016, 0.135], [0.018, 0.14]];
const WALL = 0.0015;
export const FLASK_H = 0.14;

/** Inner radius of the flask at height y. */
export function flaskR(y: number): number {
  for (let i = 1; i < FLASK.length; i++) {
    const [r0, y0] = FLASK[i - 1];
    const [r1, y1] = FLASK[i];
    if (y <= y1) return Math.max(0, r0 + ((r1 - r0) * (y - y0)) / Math.max(1e-9, y1 - y0) - WALL);
  }
  return FLASK[FLASK.length - 1][0] - WALL;
}

/** Height of liquid for a volume (cm³), from the flask's shape (table built once). */
const VOL_TABLE: [number, number][] = (() => {
  const t: [number, number][] = [[0, 0]];
  let v = 0;
  const dy = 0.0005;
  for (let y = dy; y <= 0.135; y += dy) {
    const r = flaskR(y - dy / 2);
    v += Math.PI * r * r * dy * 1e6; // m³ → cm³
    t.push([v, y]);
  }
  return t;
})();
export function flaskLevel(volCm3: number): number {
  for (let i = 1; i < VOL_TABLE.length; i++) {
    if (VOL_TABLE[i][0] >= volCm3) {
      const [v0, y0] = VOL_TABLE[i - 1];
      const [v1, y1] = VOL_TABLE[i];
      return y0 + ((y1 - y0) * (volCm3 - v0)) / (v1 - v0);
    }
  }
  return VOL_TABLE[VOL_TABLE.length - 1][1];
}

/** Burette geometry (metres, rig coordinates). */
const BY = 0.065; // burette group height above the bench
const TUBE_BOTTOM = 0.12; // burette-local y where the straight tube starts (above the tap)
const ZERO_Y = 0.7; // burette-local y of the 0.00 mark
const FIFTY_Y = 0.18; // burette-local y of the 50.00 mark
const PER_CM3 = (ZERO_Y - FIFTY_Y) / 50;
export const TIP_Y = BY + 0.07; // rig y of the jet
const TUBE_R = 0.0058;

function cylAt(rt: number, rb: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg = 14) {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  c.position.set(x, y + h / 2, z);
  return c;
}
function boxAt(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y + h / 2, z);
  return b;
}

export interface VesselLook {
  volumeMl: number;
  color: string;
  alpha: number;
}

interface Drop {
  mesh: THREE.Mesh;
  y: number;
  v: number;
  onLand?: () => void;
}

export class TitrationRig {
  readonly group = new THREE.Group();
  readonly stand = new THREE.Group();
  /** Boss head, clamp arm and jaws: move up with the burette when a hot plate goes under the flask. */
  private clamp = new THREE.Group();
  readonly burette = new THREE.Group();
  readonly tap: THREE.Mesh;
  readonly tile: THREE.Mesh;
  readonly flask = new THREE.Group();
  private column: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private tipFill: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>;
  /** The curved surface: a darker band whose bottom edge is the bottom of the meniscus. */
  private meniscus: THREE.Mesh<THREE.LatheGeometry, THREE.MeshStandardMaterial>;
  private flaskLiquid: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private flaskMark: GroundMark;
  private flaskH = 0;
  private flaskShownH = -1;
  /** True while the learner holds the flask: it leaves its stand, tips, and its liquid fills to the brim (clipped level by the bench). */
  held = false;
  private fullLathe = false;
  private drops: Drop[] = [];
  private dropGeo = new THREE.SphereGeometry(0.0022, 8, 6);
  private stream: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private streamFor = 0;
  private swirl = 0;
  /** Where the flask stands (rig coords, metres) and how far the burette is raised. */
  private flaskTarget = new THREE.Vector3(0, 0.008, 0);
  private raise = 0;
  private raiseShown = 0;
  private tileOn = true;
  private tool: { obj: THREE.Group; t: number; dur: number; kind: "pipette" | "cylinder"; at: THREE.Vector3; top: number; color: string; done: () => void } | null = null;

  constructor() {
    // Retort stand: base plate (behind the tile, not under it), rod, boss head and clamp
    this.stand.add(boxAt(0.2, 0.015, 0.1, dark, 0, 0, -0.1125));
    this.stand.add(cylAt(0.006, 0.006, 0.86, steel, -0.075, 0.015, -0.07, 8));
    this.clamp.add(boxAt(0.03, 0.03, 0.03, dark, -0.075, 0.6, -0.07));
    this.clamp.add(boxAt(0.012, 0.012, 0.075, steel, -0.075, 0.609, -0.035));
    this.clamp.add(boxAt(0.075, 0.012, 0.012, steel, -0.037, 0.609, 0));
    this.clamp.add(boxAt(0.02, 0.032, 0.02, new THREE.MeshStandardMaterial({ color: "#c0392b", roughness: 0.6 }), 0, 0.6, 0));
    this.stand.add(this.clamp);
    this.group.add(this.stand);

    // Burette: tube with a flared mouth, drawn in to the tap, jet; tap; scale
    const bore = TUBE_R + 0.0012;
    const mid = 0.4;
    const T = TUBE_BOTTOM;
    this.burette.add(
      ...glassWalls(turned([[0.0045, 0.109], [0.0045, T - 0.004, 0.003], [bore, T + 0.006, 0.004, 0.3], [bore, T + 0.588, 0.004], [bore + 0.0012, T + 0.597, 0.002, 0.4], [bore + 0.0008, T + 0.6, 0.0006, 1], [TUBE_R, T + 0.596, 0, 0.6]], 20, undefined, 1), this.burette, mid),
      ...glassWalls(turned([[0.0012, 0.07, 0, 1], [0.0045, 0.089, 0.005], [0.0045, 0.099]], 16, undefined, 1), this.burette, mid),
    );
    // PTFE stopcock: a barrel across the tube, a T-shaped key on its end
    const barrel = new THREE.CylinderGeometry(0.0048, 0.0042, 0.026, 20);
    const nut = new THREE.CylinderGeometry(0.0056, 0.0056, 0.003, 20);
    for (const g of [barrel, nut]) g.rotateZ(Math.PI / 2);
    nut.translate(-0.0145, 0, 0);
    const key = new THREE.CylinderGeometry(0.0026, 0.0026, 0.026, 12);
    key.translate(0.0155, 0, 0);
    const joint = new THREE.CylinderGeometry(0.0062, 0.0062, 0.011, 20);
    this.tap = new THREE.Mesh(mergeGeometries([barrel, nut, key, joint])!, new THREE.MeshStandardMaterial({ color: "#2c6fbf", roughness: 0.38 }));
    this.tap.position.set(0, 0.104, 0);
    this.tap.userData.buretteTap = true;
    // Bigger invisible hit box for the tap
    const tapHit = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.03), new THREE.MeshBasicMaterial({ visible: false }));
    tapHit.position.copy(this.tap.position);
    tapHit.userData.buretteTap = true;
    this.burette.add(this.tap, tapHit);
    // Graduations every 0.10 cm³ (501 marks, one instanced mesh); longer marks at 0.5 and 1 cm³.
    const tickGeo = new THREE.BoxGeometry(1, 0.0005, 0.0006);
    tickGeo.setIndex([...tickGeo.index!.array].slice(12, 30)); // its front, top and foot: the rest is never seen
    const ticks = new THREE.InstancedMesh(tickGeo, marks, 501);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i <= 500; i++) {
      const len = i % 10 === 0 ? 0.0075 : i % 5 === 0 ? 0.0055 : 0.0035;
      m4.makeScale(len, 1, 1).setPosition(-0.0035 + len / 2, ZERO_Y - (i / 10) * PER_CM3, TUBE_R + 0.0014);
      ticks.setMatrixAt(i, m4);
    }
    this.burette.add(ticks);
    this.burette.add(this.numbers());
    const tubeHit = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.6, 0.03), new THREE.MeshBasicMaterial({ visible: false }));
    tubeHit.position.set(0, TUBE_BOTTOM + 0.3, 0);
    tubeHit.userData.buretteTube = true;
    this.burette.add(tubeHit);

    const liq = liquidMaterial("#dff1ff", 0.55);
    // No surface of its own: the meniscus below is the surface.
    this.column = pane(new THREE.Mesh(liquidGeometry({ r: () => TUBE_R, y0: 0, y1: 1, climb: 0.0011, seg: 24, open: true }), liq), this.burette, LIQUID, mid);
    this.column.position.y = TUBE_BOTTOM;
    this.tipFill = pane(new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.001, 0.05, 16), liquidMaterial("#dff1ff", 0.55)), this.burette, LIQUID, mid);
    this.tipFill.position.y = 0.095;
    // Concave meniscus: the surface rises about 1 mm at the glass
    const mp: THREE.Vector2[] = [];
    for (let k = 0; k <= 8; k++) {
      const r = (TUBE_R * k) / 8;
      mp.push(new THREE.Vector2(r, 0.0011 * (r / TUBE_R) ** 2));
    }
    const curve = new THREE.MeshStandardMaterial({ color: "#7d93a6", opacity: 0.75, side: THREE.DoubleSide });
    this.meniscus = pane(new THREE.Mesh(new THREE.LatheGeometry(mp, 32), asLiquid(curve, 0.4)), this.burette, LIQUID, mid);
    this.burette.add(this.column, this.tipFill, this.meniscus);
    this.burette.position.y = BY;
    this.group.add(this.burette);

    // White tile and conical flask
    this.tile = boxAt(0.15, 0.008, 0.134, new THREE.MeshStandardMaterial({ color: "#f3f4f2", roughness: 0.4 }), 0, 0, 0.007);
    this.group.add(this.tile);
    // The outside of FLASK with its corners rounded as blown glass is, a thick base and a rolled lip.
    const fm = FLASK_H / 2;
    const lip = 0.0192;
    this.flask.add(
      ...glassWalls(
        turned([[0, 0.0002, 0, 0.1], [0.041, 0, 0.003, 0.6], [0.0442, 0.005, 0.004, 0.9], [0.0402, 0.03, 0.01], [0.016, 0.1, 0.012], [0.016, 0.135, 0.003], [lip, 0.1385, 0.0012, 0.8], [lip - 0.0004, 0.1412, 0.001, 0.8], [0.0165, 0.1412, 0.001, 0.8], [0.0147, 0.136, 0, 0.3]], SEG, undefined, 2),
        this.flask,
        fm,
      ),
    );
    const wall = (y: number) => flaskR(y) + WALL + 0.0004;
    const scale = printed(wall, 0.008, 0.096, 0.3, 1.1, [384, 1130], (g, yOf) => {
      g.textBaseline = "middle";
      g.font = "600 44px Arial, sans-serif";
      for (const ml of [50, 100, 150, 200]) {
        const y = yOf(flaskLevel(ml));
        g.fillRect(16, y - 3, 120, 6);
        g.fillText(String(ml), 156, y + 2);
      }
      g.font = "700 76px Arial, sans-serif";
      g.fillText("250 ml", 60, yOf(0.073));
      g.font = "500 32px Arial, sans-serif";
      g.fillText("APPROX.", 100, yOf(0.0675));
    }, 14);
    this.flask.add(pane(scale, this.flask, PRINT, fm));
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, FLASK_H, 12), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = FLASK_H / 2;
    hit.userData.isFlask = true;
    this.flask.add(hit);
    this.flaskLiquid = pane(new THREE.Mesh(liquidGeometry({ r: () => 0.001, y0: 0, y1: 0.001 }), liquidMaterial("#dff1ff", 0.4)), this.flask, LIQUID, fm);
    this.flaskLiquid.visible = false;
    this.flask.add(this.flaskLiquid);
    this.flaskMark = groundMark(this.flask, 0.0435, 0.0006);
    this.flask.position.y = 0.008;
    this.group.add(this.flask);

    this.stream = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 1, 6), new THREE.MeshBasicMaterial({ color: "#dff1ff", transparent: true, opacity: 0.8 }));
    this.stream.geometry.translate(0, -0.5, 0);
    this.stream.visible = false;
    this.group.add(this.stream);
  }

  /** The figures 0 to 50 down the scale: one picture and one mesh, so they cost one draw. */
  private numbers() {
    const [cols, rows, w, h] = [8, 7, 128, 64];
    const c = document.createElement("canvas");
    c.width = cols * w;
    c.height = rows * h;
    const x = c.getContext("2d")!;
    x.fillStyle = "#1d2b38";
    x.font = "bold 48px Arial, sans-serif";
    x.textBaseline = "middle";
    const cells: THREE.BufferGeometry[] = [];
    for (let i = 0; i <= 50; i++) {
      const [u, v] = [i % cols, Math.floor(i / cols)];
      x.fillText(String(i), u * w + 4, v * h + 34);
      const g = new THREE.PlaneGeometry(0.008, 0.004);
      const uv = g.attributes.uv;
      for (let k = 0; k < 4; k++) uv.setXY(k, (u + uv.getX(k)) / cols, 1 - (v + 1 - uv.getY(k)) / rows);
      g.translate(0.0105, ZERO_Y - i * PER_CM3, TUBE_R + 0.0014);
      cells.push(g);
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const m = new THREE.Mesh(mergeGeometries(cells)!, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    return pane(m, this.burette, PRINT, 0.4);
  }

  /** Show only the parts that have been collected. */
  setParts(p: { burette: boolean; flask: boolean; tile: boolean }) {
    this.stand.visible = p.burette;
    this.burette.visible = p.burette;
    this.flask.visible = p.flask;
    this.tile.visible = p.tile;
    this.tileOn = p.tile;
    this.place(this.flaskTarget.x === 0 && this.flaskTarget.z === 0 ? "rig" : "away", this.raise, this.flaskTarget);
  }

  /**
   * Stand the flask under the burette ("rig", on the tile, raised by `lift` metres when a hot
   * plate is under it; the burette and clamp move up by the same amount) or somewhere else
   * ("away", e.g. in a water bath, at `at`).
   */
  place(where: "rig" | "away", lift = 0, at?: THREE.Vector3) {
    this.raise = where === "rig" ? lift : 0;
    if (where === "rig") {
      this.flaskTarget.set(0, lift + (this.tileOn ? 0.008 : 0), 0);
      this.tile.position.y = lift + 0.004;
    } else if (at) {
      this.flaskTarget.copy(at);
      this.tile.position.y = 0.004; // its middle: it lies on the bench
    }
  }

  /** True when the flask stands under the burette jet. */
  get underBurette() {
    return Math.abs(this.flaskTarget.x) < 1e-6 && Math.abs(this.flaskTarget.z) < 1e-6;
  }

  /** Rig y of the burette meniscus for a scale reading (cm³). */
  meniscusY(scaleCm3: number) {
    return this.raise + BY + ZERO_Y - scaleCm3 * PER_CM3;
  }

  /** Rig y of the burette jet. */
  get tipY() {
    return this.raise + TIP_Y;
  }

  /** Rig y of the flask liquid surface. */
  get flaskLiquidMaterial() {
    return this.flaskLiquid.material;
  }

  flaskSurfaceY() {
    return this.flask.position.y + this.flaskH;
  }

  /** A drop falls from the jet into the flask; onLand fires when it reaches the liquid. */
  drop(color: string, onLand?: () => void) {
    const m = new THREE.Mesh(this.dropGeo, new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.85 }));
    m.position.set(0, this.tipY - 0.003, 0);
    this.group.add(m);
    this.drops.push({ mesh: m, y: this.tipY - 0.003, v: 0, onLand });
  }

  /** Tap fully open: a thin stream for `seconds`. */
  run(color: string, seconds: number) {
    this.stream.material.color.set(color);
    this.streamFor = Math.max(this.streamFor, seconds);
  }

  /** A pipette (or measuring cylinder) delivers into a vessel at `at` (rig/bench-local, metres) whose rim is at `top`. */
  deliverWith(kind: "pipette" | "cylinder", at: THREE.Vector3, top: number, color: string, done: () => void) {
    if (this.tool) {
      this.group.remove(this.tool.obj);
      this.tool.done();
    }
    const obj = new THREE.Group();
    const liquid = liquidMaterial(color, 0.6);
    if (kind === "pipette") {
      // Vertical bulb pipette with filler; liquid inside drains as it delivers
      obj.add(...glassWalls(turned([[0.001, 0, 0, 1], [0.003, 0.04, 0.02], [0.012, 0.11, 0.03], [0.012, 0.18, 0.03], [0.003, 0.24, 0.02], [0.003, 0.42]], 24), obj, 0.2));
      obj.add(cylAt(0.012, 0.009, 0.05, new THREE.MeshStandardMaterial({ color: "#2fa36b" }), 0, 0.42, 0));
      const pts: [number, number][] = [[0.001, 0.002], [0.0028, 0.04], [0.0105, 0.105], [0.0112, 0.12], [0.0112, 0.17], [0.0105, 0.185], [0.0028, 0.24]];
      const inside = (y: number) => {
        const i = Math.max(1, pts.findIndex((q) => q[1] >= y));
        const [r0, y0] = pts[i - 1];
        const [r1, y1] = pts[i];
        return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
      };
      const fill = pane(new THREE.Mesh(liquidGeometry({ r: inside, y0: 0.002, y1: 0.24, rows: 24, seg: 24 }), liquid), obj, LIQUID, 0.2);
      fill.name = "fill";
      obj.add(fill);
    } else {
      obj.add(cylAt(0.04, 0.042, 0.01, new THREE.MeshStandardMaterial({ color: "#3d7fc4", roughness: 0.42 }), 0, 0, 0, 6));
      obj.add(...glassWalls(turned([[0, 0.01, 0, 0.3], [0.016, 0.01, 0.002, 0.8], [0.016, 0.239, 0.003], [0.019, 0.2435, 0.001, 0.8], [0.0165, 0.2445, 0, 0.8]], 32, { from: 0.232, out: 0.004, wide: 0.4 }), obj, 0.12));
      const fill = pane(new THREE.Mesh(liquidGeometry({ r: () => 0.0148, y0: 0, y1: 0.14, climb: 0.0012, edge: 0.002, seg: 32 }), liquid), obj, LIQUID, 0.12);
      fill.position.y = 0.011;
      fill.name = "fill";
      obj.add(fill);
    }
    this.group.add(obj);
    this.tool = { obj, t: 0, dur: kind === "pipette" ? 2.4 : 2.2, kind, at: at.clone(), top, color, done };
  }

  private fillFlask(top: number) {
    this.flaskLiquid.geometry.dispose();
    this.flaskLiquid.geometry = liquidGeometry({ r: (y) => flaskR(y) - 0.0004, y0: 0.0012, y1: top, rows: 16, climb: Math.min(0.0013, top * 0.3), edge: 0.0022, seg: SEG });
  }

  /** Swirl the flask briefly (after each addition, as you would by hand). */
  swirlFlask() {
    this.swirl = 0.8;
  }

  update(dt: number, flask: VesselLook, bur: { filled: boolean; scale: number; color: string }) {
    const k = Math.min(1, dt * 4);
    if (!this.held) this.flask.position.lerp(this.flaskTarget, k);
    this.raiseShown += (this.raise - this.raiseShown) * k;
    this.burette.position.y = BY + this.raiseShown;
    this.clamp.position.y = this.raiseShown;
    // Burette column: from the tap up to the meniscus
    this.column.visible = bur.filled;
    this.tipFill.visible = bur.filled;
    this.meniscus.visible = bur.filled;
    if (bur.filled) {
      const top = ZERO_Y - bur.scale * PER_CM3;
      this.column.scale.y = Math.max(0.001, top - TUBE_BOTTOM);
      this.column.material.color.set(bur.color);
      this.meniscus.position.y = top;
      this.meniscus.material.color.set(bur.color).multiplyScalar(0.55);
      this.tipFill.material.color.set(bur.color);
    }

    // Flask liquid follows the conical shape
    const want = flask.volumeMl > 0 ? flaskLevel(flask.volumeMl) : 0;
    this.flaskH += (want - this.flaskH) * Math.min(1, dt * 6);
    if (this.held && !this.fullLathe) {
      // Held: the liquid body runs to the brim and the bench clips it at the level surface.
      this.fullLathe = true;
      this.fillFlask(FLASK_H);
    } else if (!this.held && this.fullLathe) {
      this.fullLathe = false;
      this.flaskShownH = -1; // rebuild the normal column below
    }
    if (!this.held && Math.abs(this.flaskH - this.flaskShownH) > 0.0004) {
      this.flaskShownH = this.flaskH;
      this.fillFlask(Math.max(0.0016, this.flaskH));
    }
    this.flaskLiquid.visible = flask.volumeMl > 0;
    this.flaskLiquid.material.color.lerp(new THREE.Color(flask.color), Math.min(1, dt * 3));
    // At least 45 % opaque so a pale-pink end point shows against the white tile, as it does by eye.
    this.flaskLiquid.material.opacity += (Math.max(0.45, flask.alpha) - this.flaskLiquid.material.opacity) * Math.min(1, dt * 3);

    settle(this.flaskMark, this.flask.position.y - (this.held ? 0 : this.flaskTarget.y), 0.09, flask.volumeMl > 0 ? this.flaskLiquid.material.color : undefined);

    // Swirl: a small circular wobble
    if (this.held) {
      // the bench sets the tilt
    } else if (this.swirl > 0) {
      this.swirl = Math.max(0, this.swirl - dt);
      const a = (0.8 - this.swirl) * 18;
      const k = 0.09 * this.swirl;
      this.flask.rotation.set(Math.sin(a) * k, 0, Math.cos(a) * k);
    } else {
      this.flask.rotation.set(0, 0, 0);
    }

    // Drops fall under gravity and vanish in the liquid
    const surface = this.flaskSurfaceY();
    for (const d of [...this.drops]) {
      d.v += 9.8 * dt;
      d.y -= d.v * dt;
      d.mesh.position.y = d.y;
      if (d.y <= surface) {
        this.group.remove(d.mesh);
        (d.mesh.material as THREE.Material).dispose();
        this.drops.splice(this.drops.indexOf(d), 1);
        d.onLand?.();
      }
    }

    // Stream while the tap is open
    this.streamFor = Math.max(0, this.streamFor - dt);
    this.stream.visible = this.streamFor > 0 && bur.filled;
    if (this.stream.visible) {
      this.stream.position.set(0, this.tipY, 0);
      this.stream.scale.y = Math.max(0.005, this.tipY - surface);
    }

    // Pipette / cylinder delivery
    const tl = this.tool;
    if (tl) {
      tl.t += dt;
      const e = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
      const fill = tl.obj.getObjectByName("fill")!;
      if (tl.kind === "pipette") {
        // descend into the neck, drain, rise out
        const tip = tl.top - 0.012;
        const y = tl.t < 0.5 ? tip + 0.2 * (1 - e(tl.t / 0.5)) : tl.t < tl.dur - 0.5 ? tip : tip + 0.2 * e((tl.t - (tl.dur - 0.5)) / 0.5);
        // Tip against the inside of the neck, leaning away from the stand (as you drain a pipette)
        tl.obj.position.set(tl.at.x + 0.006, y, tl.at.z + 0.004);
        tl.obj.rotation.set(0.12, 0, -0.38);
        const drain = e((tl.t - 0.5) / (tl.dur - 1.1));
        fill.scale.y = Math.max(0.02, 1 - drain);
      } else {
        // Lift from the bench beside the vessel, then tip it with the mouth held at the rim
        const L = 0.244; // cylinder length (base to mouth)
        const phi = 2.0; // pouring angle
        const mouth = new THREE.Vector3(tl.at.x + 0.018, tl.top + 0.012, tl.at.z);
        const axis = new THREE.Vector3(-Math.sin(phi), Math.cos(phi), 0);
        const pourBase = mouth.clone().addScaledVector(axis, -L);
        const restBase = new THREE.Vector3(tl.at.x + 0.12, 0, tl.at.z + 0.03);
        const k = tl.t < 0.5 ? e(tl.t / 0.5) : tl.t < tl.dur - 0.5 ? 1 : 1 - e((tl.t - (tl.dur - 0.5)) / 0.5);
        tl.obj.position.lerpVectors(restBase, pourBase, k);
        tl.obj.rotation.set(0, 0, phi * k);
        fill.scale.y = Math.max(0.02, 1 - e((tl.t - 0.5) / (tl.dur - 1.0)));
      }
      if (tl.t >= tl.dur) {
        this.group.remove(tl.obj);
        this.tool = null;
        tl.done();
      }
    }
  }
}
