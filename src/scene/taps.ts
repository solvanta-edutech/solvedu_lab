/**
 * The water taps: levers that turn, and the water that runs from them.
 *
 * All the water of a tap (stream, splash, film on the way to the drain, last drip) is one mesh with one
 * shared shape and material, moved by the shader, so a running tap is one thing to draw and a closed one is
 * not drawn. The stage does not see it move: `flowing` says when somebody is looking at running water.
 *
 * Everything is in metres in the building.
 */
import * as THREE from "three";
import { BENCH_ORIGIN, BENCH_SCALE, BENCH_TOP } from "./layout";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { block } from "./surfaces";

/** A gooseneck as the furniture builds it: its pillar, which way it reaches, and how far. */
export interface Gooseneck {
  x: number;
  z: number;
  along: THREE.Vector3;
  reach: number;
}

interface Lever {
  at: THREE.Vector3;
  /** Rotation about y when closed and when open. */
  closed: number;
  open: number;
  size: number;
}

export interface TapSpec {
  id: string;
  /** Said after "The tap ". */
  where: string;
  /** Where the water leaves the spout, and where it lands. */
  spout: THREE.Vector3;
  land: THREE.Vector3;
  /** The drain, seen from where the water lands. */
  drain: THREE.Vector2;
  /** How far the water spreads, and how thick it leaves the spout. */
  pool: number;
  bore: number;
  levers: Lever[];
  /** What counts as the tap for a finger or the mouse. It stays clear of the bowl, which has its own meaning. */
  hits: THREE.Box3[];
}

/** Heights above the worktop of a gooseneck: its levers, and the open end of its neck. */
export const GOOSENECK = { lever: 0.09, side: 0.045, spout: 0.27 };
/** The floor of a recessed sink, below the worktop. */
export const BOWL_FLOOR = -0.186;
/** The wall bench's tap (bench units from its sink): the pillar, the lever's height, and the end of the spout. */
export const CUP_TAP = { back: 0.58, lever: 0.45, spout: 0.23, spoutY: 0.245, bowlY: 0.053 };

const OPEN_ANGLE = THREE.MathUtils.degToRad(65);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const box = (cx: number, cy: number, cz: number, w: number, h: number, d: number) => new THREE.Box3().setFromCenterAndSize(V(cx, cy, cz), V(w, h, d));

function gooseneckTap(g: Gooseneck, id: string, where: string): TapSpec {
  const y = BENCH_TOP;
  const { x, z, along, reach } = g;
  const side = V(-along.z, 0, along.x);
  const yawOf = (d: THREE.Vector3) => Math.atan2(-d.z, d.x);
  const spout = V(x, y + GOOSENECK.spout, z).addScaledVector(along, reach);
  const levers = [-1, 1].map((s): Lever => {
    const out = side.clone().multiplyScalar(s);
    const closed = yawOf(out);
    // Both levers swing forward, towards the sink.
    const turn = yawOf(along) - closed;
    return { at: V(x, y + GOOSENECK.lever, z).addScaledVector(out, GOOSENECK.side), closed, open: closed + Math.sign(Math.atan2(Math.sin(turn), Math.cos(turn))) * OPEN_ANGLE, size: 1 };
  });
  const span = (len: number, wide: number): [number, number] => (Math.abs(along.x) > 0.5 ? [len, wide] : [wide, len]);
  const [lw, ld] = span(0.09, 0.33);
  const [nw, nd] = span(reach + 0.08, 0.08);
  const mid = V(x, 0, z).addScaledVector(along, reach / 2);
  return {
    id, where, spout,
    land: V(spout.x, y + BOWL_FLOOR, spout.z),
    drain: new THREE.Vector2(),
    pool: 0.082,
    bore: 0.0072,
    levers,
    hits: [box(x, y + 0.11, z, lw, 0.2, ld), box(mid.x, y + 0.345, mid.z, nw, 0.2, nd)],
  };
}

/** The taps of the lab: the wall bench's, and one for each gooseneck (the islands in order, then the wash-up counter). */
export function tapSpecs(necks: Gooseneck[], sink: { x: number; z: number }): TapSpec[] {
  const S = BENCH_SCALE;
  const at = (x: number, y: number, z: number) => V(BENCH_ORIGIN.x + x * S, BENCH_TOP + y * S, BENCH_ORIGIN.z + z * S);
  const { back, lever, spout, spoutY, bowlY } = CUP_TAP;
  const land = at(sink.x, bowlY, sink.z - spout);
  const near = (cy: number, z0: number, z1: number, w: number, h: number, dx = 0) => {
    const c = at(sink.x + dx, cy, sink.z + (z0 + z1) / 2);
    return box(c.x, c.y, c.z, w * S, h * S, (z1 - z0) * S);
  };
  const wall: TapSpec = {
    id: "wall",
    where: "at the wall bench",
    spout: at(sink.x, spoutY, sink.z - spout),
    land,
    drain: new THREE.Vector2(-0.004, spout * S),
    pool: 0.03,
    bore: 0.0052,
    // Closed it lies across the spout, on the side the waste container does not hide; open, along the spout.
    levers: [{ at: at(sink.x, lever, sink.z - back), closed: -Math.PI, open: -Math.PI / 2, size: 0.65 }],
    // (They reach further to the right: on the left, seen from the bench, the lab coat hangs behind the tap.)
    hits: [near(0.3, -back - 0.13, -back + 0.13, 0.5, 0.62, 0.12), near(0.38, -back, -spout + 0.05, 0.24, 0.34, 0.09)],
  };
  return [wall, ...necks.map((g, i) => (i < necks.length - 1 ? gooseneckTap(g, `island-${i + 1}`, `at Bench ${i + 1}`) : gooseneckTap(g, "washup", "at the wash-up counter")))];
}

/* ------------------------------------------------------------------ the shapes */

/** A wrist lever reaching along +x from its turning point, with the green dot of cold water at its tip. */
function leverGeometry(): THREE.BufferGeometry {
  const paint = (g: THREE.BufferGeometry, c: string) => {
    const k = new THREE.Color(c);
    const n = g.attributes.position.count;
    return g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => k.toArray()).flat()), 3));
  };
  return mergeGeometries([
    paint(block(0.024, 0.024, 0.024, 0, 0, 0, 0.004), "#d3d8dc"),
    paint(block(0.104, 0.008, 0.01, 0.052, 0, 0, 0.003), "#d3d8dc"),
    paint(block(0.016, 0.004, 0.016, 0.098, 0.006, 0, 0.0015), "#2f9a5a"),
  ])!;
}

/** What each corner of the water belongs to. */
const STREAM = 0, FILM = 1, SPRAY = 2, DRIP = 3;
const DROPS = 9;

function waterGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const kind: number[] = [];
  const seed: number[] = [];
  const idx: number[] = [];
  const add = (g: THREE.BufferGeometry, k: number, s: [number, number]) => {
    const base = pos.length / 3;
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      kind.push(k);
      seed.push(...s);
    }
    if (g.index) for (const i of g.index.array) idx.push(base + i);
    else for (let i = 0; i < p.count; i++) idx.push(base + i);
    g.dispose();
  };
  add(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), FILM, [0, 0]); // first: it lies under the rest
  add(new THREE.CylinderGeometry(1, 1, 1, 10, 26, true), STREAM, [0, 0]);
  for (let i = 0; i < DROPS; i++) add(new THREE.OctahedronGeometry(1, 0), SPRAY, [(i * 0.618) % 1, (i * 2.4) % 6.283]);
  add(new THREE.IcosahedronGeometry(1, 1), DRIP, [0, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("kind", new THREE.Float32BufferAttribute(kind, 1));
  g.setAttribute("seed", new THREE.Float32BufferAttribute(seed, 2));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(V(0, 0.22, 0), 0.34);
  g.boundingBox = new THREE.Box3(V(-0.1, 0, -0.1), V(0.1, 0.46, 0.1));
  return g;
}

const waterMaterial = () =>
  new THREE.ShaderMaterial({
    name: "tap-water",
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    uniforms: {
      uTime: { value: 0 },
      uFall: { value: 0.4 }, // from the spout to the bowl
      uTop: { value: 0.4 }, // the stream now: its upper and lower end
      uEnd: { value: 0 },
      uBore: { value: 0.007 },
      uFlow: { value: 1 },
      uWet: { value: 1 }, // the film
      uHit: { value: 1 }, // the stream is landing
      uDrip: { value: new THREE.Vector2(-1, 0) }, // height and radius
      uPool: { value: 0.08 },
      uDrain: { value: new THREE.Vector2() },
    },
    vertexShader: /* glsl */ `
      attribute float kind; attribute vec2 seed;
      uniform float uTime, uFall, uTop, uEnd, uBore, uFlow, uHit, uPool; uniform vec2 uDrip, uDrain;
      varying float vKind; varying vec3 vPos, vNormalW, vWorld;
      void main() {
        vKind = kind;
        vec3 p = position, n = normalize(position);
        if (kind < 0.5) {
          float y = mix(uEnd, uTop, position.y + 0.5);
          float h = max(uFall - y, 0.0);
          // Water speeds up as it falls, so the stream draws in; the longer it falls the less steady it is.
          float r = uBore * pow(1.0 + 16.0 * h, -0.25) * mix(0.3, 1.0, uFlow);
          float loose = smoothstep(0.03, 0.4, h);
          float a = atan(position.z, position.x);
          r *= 1.0 + loose * (0.13 * sin(h * 96.0 - uTime * 41.0) + 0.1 * sin(h * 41.0 - uTime * 23.0 + 2.0 * a));
          r *= 1.0 + 0.9 * (1.0 - smoothstep(0.0, 0.007, y));
          vec2 sway = loose * 0.0011 * vec2(sin(h * 21.0 - uTime * 13.0), cos(h * 17.0 - uTime * 11.0));
          n = normalize(vec3(position.x, loose * 0.16 * cos(h * 96.0 - uTime * 41.0), position.z));
          p = vec3(position.x * r + sway.x, y, position.z * r + sway.y);
        } else if (kind < 1.5) {
          vec2 mid = uDrain * 0.5;
          vec2 half_ = abs(mid) + uPool * 1.1;
          p = vec3(mid.x + position.x * half_.x, 0.0095, mid.y + position.z * half_.y);
          if (dot(uDrain, uDrain) > 0.0) p.y = 0.0012;
          n = vec3(0.0, 1.0, 0.0);
        } else if (kind < 2.5) {
          // A drop is thrown up where the stream lands, and falls back within the bowl.
          float t = fract(uTime * 3.3 + seed.x);
          float turn = seed.y + floor(uTime * 3.3 + seed.x) * 2.1;
          float far = uPool * (0.35 + 0.5 * fract(seed.x * 7.0));
          vec3 c = vec3(cos(turn) * far * t, 0.004 + (0.018 + 0.03 * fract(seed.x * 3.7)) * min(1.0, uFall * 6.0) * 4.0 * t * (1.0 - t), sin(turn) * far * t);
          p = c + position * uHit * (0.0009 + 0.0009 * fract(seed.x * 5.3));
        } else {
          p = vec3(0.0, uDrip.x, 0.0) + position * uDrip.y * vec3(1.0, 1.25, 1.0);
        }
        vPos = p;
        vNormalW = mat3(modelMatrix) * n;
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uWet, uHit, uPool; uniform vec2 uDrain;
      varying float vKind; varying vec3 vPos, vNormalW, vWorld;
      // The room as water shows it: pale walls, and bright panels overhead.
      vec3 room(vec3 d) {
        float up = smoothstep(-0.2, 0.7, d.y);
        float panel = smoothstep(0.55, 0.8, d.y) * smoothstep(0.55, 0.8, sin(d.x * 7.0 + 0.6)) * smoothstep(-0.2, 0.3, cos(d.z * 4.0));
        return vec3(0.62, 0.68, 0.71) * mix(0.25, 0.85, up) + vec3(1.0, 0.98, 0.94) * panel * 2.2;
      }
      void main() {
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 c; float a;
        if (vKind > 0.5 && vKind < 1.5) {
          vec2 p = vPos.xz;
          float len = dot(uDrain, uDrain);
          float k = len > 0.0 ? clamp(dot(p, uDrain) / len, 0.0, 1.0) : 0.0;
          float ang = atan(p.y, p.x);
          float wide = uPool * mix(1.0, 0.5, k) * (0.86 + 0.07 * sin(ang * 3.0 + uTime * 1.3) + 0.05 * sin(ang * 5.0 - uTime * 2.1));
          float d = length(p - uDrain * k);
          float in_ = 1.0 - smoothstep(wide - 0.004, wide, d);
          if (in_ < 0.01) discard;
          float r = length(p);
          // Rings run out from where it lands; the film as a whole slides to the drain.
          float ring = cos(r * 520.0 - uTime * 34.0) * exp(-r * 34.0) * uHit;
          vec2 slope = r > 1e-4 ? p / r * ring * 0.55 : vec2(0.0);
          slope += 0.09 * vec2(sin(p.y * 210.0 + uTime * 9.0) + sin(p.x * 130.0 - uTime * 6.0), cos(p.x * 190.0 - uTime * 8.0 + p.y * 90.0));
          float rim = smoothstep(wide - 0.009, wide - 0.003, d);
          vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
          float F = 0.05 + 0.95 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
          float foam = (1.0 - smoothstep(0.002, 0.019, r + 0.0016 * sin(ang * 5.0 + uTime * 17.0) + 0.0012 * sin(ang * 8.0 - uTime * 29.0))) * uHit;
          c = room(reflect(-V, N)) * (F * 1.5 + 0.07 * rim) + vec3(0.8, 0.86, 0.88) * foam * 0.4;
          a = 0.12 + 0.35 * foam + 0.1 * rim;
          c *= in_ * uWet;
          a *= in_ * uWet;
        } else {
          vec3 N = normalize(vNormalW);
          float face = abs(dot(N, V));
          float F = 0.04 + 0.96 * pow(1.0 - face, 3.0);
          // Clear in the middle, bright and then dark towards the sides, where it bends the light most.
          float side = dot(N, normalize(cross(V, vec3(0.0, 1.0, 0.0))));
          float glint = smoothstep(0.34, 0.0, abs(side + 0.4)) + 0.3 * smoothstep(0.2, 0.0, abs(side - 0.62));
          float dark = smoothstep(0.62, 0.86, 1.0 - face) * (1.0 - smoothstep(0.86, 1.0, 1.0 - face));
          c = room(reflect(-V, N)) * (F * 0.7 + 0.16) + vec3(0.93, 0.97, 1.0) * glint * 0.42;
          a = 0.16 + 0.4 * dark + 0.3 * glint;
          if (vKind > 1.5) { c += vec3(0.16); a = max(a, 0.35); }
          if (vKind > 1.5 && vKind < 2.5) { c *= uHit; a *= uHit; }
        }
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

/* ------------------------------------------------------------------ one tap */

const G = 9.8;
/** The speed at which water leaves the spout (m/s). */
const OUT = 1.1;
/** After closing (s): the stream thins and lets go, one drip forms and falls, and the film drains away. */
const LET_GO = 0.22;
const DRIP_FORMS = 0.6;
const DRIP_FALLS = 1.15;
const DRY = 2.2;
/** Further off than this (m) running water is a line too thin to show that it moves. */
const FAR = 7;

const fallen = (s: number, speed: number) => (s <= 0 ? 0 : speed * s + 0.5 * G * s * s);
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** How the water stands, `s` seconds after the tap was opened or closed. Heights are above the bowl. */
export function waterAt(open: boolean, s: number, fall: number) {
  if (open) {
    const end = Math.max(0, fall - fallen(s - 0.08, OUT));
    const landed = end > 0 ? 0 : 1;
    return { shown: true, top: fall, end, flow: ease(s / 0.35), hit: landed, wet: landed && ease((s - 0.2) / 0.7), drip: -1, dripR: 0 };
  }
  const top = Math.max(0, fall - fallen(s - LET_GO, 0.3));
  const d = s < DRIP_FORMS || s > DRY ? -1 : fall - 0.003 - fallen(s - DRIP_FALLS, 0);
  return { shown: s < DRY, top, end: 0, flow: 1 - ease(s / LET_GO), hit: top > 0 ? 1 - ease(s / LET_GO) * 0.7 : 0, wet: 1 - ease((s - 0.5) / (DRY - 0.5)), drip: d > 0 ? d : -1, dripR: 0.0026 * ease((s - DRIP_FORMS) / (DRIP_FALLS - DRIP_FORMS)) };
}

interface Tap {
  spec: TapSpec;
  open: boolean;
  /** Seconds since it was turned. */
  since: number;
  /** 0 closed, 1 open. */
  turn: number;
  levers: THREE.Mesh[];
  water: THREE.Mesh;
  hit: THREE.Group;
}

export class WaterTaps {
  /** Everything here, to be put in the lab. */
  readonly group = new THREE.Group();
  private readonly taps = new Map<string, Tap>();
  private readonly mat = waterMaterial();
  private time = 0;
  private readonly view = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();

  constructor(specs: TapSpec[]) {
    this.group.name = "water-taps";
    const shape = leverGeometry();
    const steel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.6 });
    const water = waterGeometry();
    const unseen = new THREE.MeshBasicMaterial({ visible: false });
    for (const spec of specs) {
      const levers = spec.levers.map((l) => {
        const o = new THREE.Mesh(shape, steel);
        o.position.copy(l.at);
        o.rotation.y = l.closed;
        o.scale.setScalar(l.size);
        this.group.add(o);
        return o;
      });
      const w = new THREE.Mesh(water, this.mat);
      w.position.copy(spec.land);
      w.visible = false;
      w.raycast = () => {};
      const hit = new THREE.Group();
      hit.userData.waterTap = spec.id;
      hit.position.copy(spec.levers[0].at).setX(spec.hits[0].getCenter(V(0, 0, 0)).x).setZ(spec.hits[0].getCenter(V(0, 0, 0)).z);
      for (const b of spec.hits) {
        const s = b.getSize(V(0, 0, 0));
        const o = new THREE.Mesh(new THREE.BoxGeometry(s.x, s.y, s.z), unseen);
        b.getCenter(o.position).sub(hit.position);
        hit.add(o);
      }
      this.group.add(w, hit);
      const tap: Tap = { spec, open: false, since: Infinity, turn: 0, levers, water: w, hit };
      w.onBeforeRender = () => this.fill(tap);
      this.taps.set(spec.id, tap);
    }
  }

  get ids(): string[] {
    return [...this.taps.keys()];
  }
  isOpen(id: string): boolean {
    return !!this.taps.get(id)?.open;
  }
  where(id: string): string {
    return this.taps.get(id)?.spec.where ?? "";
  }
  /** What a press on this tap lands on. */
  hit(id: string): THREE.Group | undefined {
    return this.taps.get(id)?.hit;
  }
  get hits(): THREE.Group[] {
    return [...this.taps.values()].map((t) => t.hit);
  }

  /** The room each lever needs, open, closed and on the way. */
  sweeps(): THREE.Box3[] {
    return [...this.taps.values()].flatMap(({ spec }) =>
      spec.levers.map((l) => {
        const b = new THREE.Box3();
        for (const k of [0, 0.5, 1]) {
          const a = l.closed + (l.open - l.closed) * k;
          b.expandByPoint(V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(0.106 * l.size).add(l.at));
        }
        return b.expandByPoint(l.at).expandByScalar(0.01 * l.size);
      }),
    );
  }

  /** Places on the floor from which to reach a tap: in front of a counter; either side of an island, or its end. */
  stands(id: string): { x: number; z: number }[] {
    const s = this.taps.get(id)!.spec;
    const at = s.levers[0].at;
    if (s.levers.length === 1) return [{ x: at.x, z: BENCH_ORIGIN.z + 0.85 }];
    const out = V(s.land.x - at.x, 0, 0).normalize().x;
    const end = { x: s.land.x + out * 0.85, z: s.land.z };
    return id === "washup" ? [end] : [{ x: at.x, z: s.land.z + 1.1 }, { x: at.x, z: s.land.z - 1.1 }, end];
  }

  /** Open it if it is closed, close it if it is open. Returns whether it is open now. */
  toggle(id: string): boolean {
    const t = this.taps.get(id);
    if (!t) return false;
    // Closed again before the water reached the bowl: there is nothing to run out.
    const early = t.open && waterAt(true, t.since, t.spec.spout.y - t.spec.land.y).end > 0;
    t.open = !t.open;
    t.since = early ? Infinity : 0;
    t.water.visible = !early;
    return t.open;
  }

  /** Turn levers, and let the water start, run or stop. */
  update(dt: number) {
    let wet = false;
    for (const t of this.taps.values()) {
      const to = t.open ? 1 : 0;
      if (t.turn !== to) {
        t.turn = t.open ? Math.min(1, t.turn + dt / 0.35) : Math.max(0, t.turn - dt / 0.35);
        t.spec.levers.forEach((l, i) => (t.levers[i].rotation.y = l.closed + (l.open - l.closed) * ease(t.turn)));
      }
      if (t.since === Infinity) continue;
      t.since += dt;
      if (!t.open && t.since > DRY) t.since = Infinity;
      t.water.visible = t.since !== Infinity;
      wet ||= t.water.visible;
    }
    this.time = wet ? (this.time + dt) % 600 : 0;
  }

  /** Is running water in view, near enough to see it move? */
  flowing(camera: THREE.Camera): boolean {
    let ready = false;
    for (const { water, spec } of this.taps.values()) {
      if (!water.visible || camera.position.distanceTo(spec.land) > FAR) continue;
      if (!ready) this.view.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      ready = true;
      const b = water.geometry.boundingSphere!;
      if (this.view.intersectsSphere(this.ball.set(this.ball.center.copy(b.center).add(spec.land), b.radius))) return true;
    }
    return false;
  }

  /** One material serves every tap: it is told about this one just before it is drawn. */
  private fill(t: Tap) {
    const { spec } = t;
    const u = this.mat.uniforms;
    const fall = spec.spout.y - spec.land.y;
    const w = waterAt(t.open, t.since, fall);
    u.uTime.value = this.time;
    u.uFall.value = fall;
    u.uTop.value = w.top;
    u.uEnd.value = w.end;
    u.uBore.value = spec.bore;
    u.uFlow.value = w.flow;
    u.uWet.value = w.wet;
    u.uHit.value = w.hit;
    u.uDrip.value.set(w.drip, w.drip < 0 ? 0 : w.dripR);
    u.uPool.value = spec.pool;
    u.uDrain.value.copy(spec.drain);
    this.mat.uniformsNeedUpdate = true;
  }
}
