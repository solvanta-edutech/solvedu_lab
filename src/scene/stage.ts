/**
 * How the lab is lit and drawn: one key light with shadows, reflections of a teaching lab on every
 * surface, and a frame drawn only when something in it has changed.
 *
 * Three things keep it quick:
 *  - The shadow map is drawn again only when something that casts a shadow has moved.
 *  - A still picture is drawn once, at the screen's full sharpness, and then left alone.
 *  - While things move, the drawing resolution follows how fast the device is.
 */

import * as THREE from "three";
import type { RoomSight } from "./still";
import { leanLights, leanReflections, lean, shadowDepth } from "./shading";

/** What a lab's ceiling panels, window and pale walls look like to a shiny surface. */
export function labEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  const glow = (c: string, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide });
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z);
    s.add(o);
  };
  const wall = glow("#dfe3e6", 0.62);
  box(12, 0.1, 12, 0, -2, 0, glow("#7d8488", 0.42)); // floor and benches
  box(12, 0.1, 12, 0, 3, 0, glow("#eef0f1", 0.7)); // ceiling
  box(0.1, 5, 12, 6, 0.5, 0, wall);
  box(0.1, 5, 12, -6, 0.5, 0, wall);
  box(12, 5, 0.1, 0, 0.5, 6, glow("#cfd5d9", 0.5));
  box(12, 5, 0.1, 0, 0.5, -6, wall);
  const panel = glow("#fffaf0", 9);
  for (const x of [-3, 0, 3]) for (const z of [-2.6, 2.6]) box(0.75, 0.04, 2.6, x, 2.9, z, panel);
  // A tall window on the left with a glazing bar: the upright highlight glassware shows.
  const day = glow("#e6f1ff", 6);
  for (const z of [-0.1, 1.9]) box(0.04, 2.5, 1.8, -5.85, 0.9, z, day);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(s, 0.012).texture;
  pmrem.dispose();
  s.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  return env;
}

type Mat = THREE.MeshStandardMaterial;

/** Drawn back then front. three.js counts that as two changes to the material at every drawing, so its version says nothing. */
const twice = (m: THREE.Material) => m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass;

const trim = (m: THREE.Material) => lean(m, /^edulabs-(glass|liquid)$/.test(m.customProgramCacheKey()));

/** Solid things cast and receive shadows; glass, liquid, glows and flat marks do not cast one. */
export function shadowFlags(m: THREE.Mesh, cast = true) {
  if (m.userData.shadowed) return;
  m.userData.shadowed = true;
  const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as Mat;
  if (!mat || !("roughness" in mat)) return;
  trim(mat);
  m.receiveShadow = !mat.transparent;
  m.castShadow = cast && !mat.transparent && m.geometry.type !== "PlaneGeometry" && m.geometry.type !== "CircleGeometry";
}

/**
 * Solid things in order of distance, so that what is hidden is not worked out first and painted over.
 * (three.js goes by material number.) The building and the furniture are one mesh for each material and
 * have no single distance: they come after what stands in front of them, the walls last.
 */
function nearFirst() {
  type Item = { id: number; object: THREE.Object3D; geometry: THREE.BufferGeometry; material: THREE.Material; groupOrder: number; renderOrder: number; z: number };
  const place = new WeakMap<THREE.Object3D, number>();
  const last = (o: THREE.Object3D) => {
    let p = place.get(o);
    if (p === undefined) place.set(o, (p = o.name.startsWith("shell:") ? 2 : /^(furniture|storage):|^still$/.test(o.name) ? 1 : 0));
    return p;
  };
  return (x: unknown, y: unknown) => {
    const a = x as Item;
    const b = y as Item;
    return a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || last(a.object) - last(b.object) || a.z - b.z || a.material.id - b.material.id || a.id - b.id;
  };
}

/** Frame times (ms) that call for a change. A 60 Hz screen never shows less than 16.7, however quick the device. */
const SLOW = 34;
const VERY_SLOW = 60;
const EASY = 26;
/** The coarsest drawing while things move: hardly visible, and only for a device that cannot keep up at all. */
const SOFT = 0.85;
const COARSE = 0.6;

export interface Quality {
  /** Drawing resolution while things move. */
  ratio: number;
  shadows: boolean;
  /** Easy spells in a row. */
  good: number;
  /** Sharpness was just lowered from here, at this pace: did it help? */
  trial?: { ratio: number; ms: number };
  /** Fewer pixels did not help this device, so it keeps them. */
  keepSharp?: boolean;
  /** Sharper than this was too much a short while ago. */
  ceiling?: number;
  /** Shadows were tried again and were too much. */
  noShadows?: boolean;
}

/**
 * The next drawing quality, from how long a frame has been taking (ms). Blur while moving is worse to look at
 * than a missing shadow, so shadows go first; sharpness is lowered only if that makes the picture quicker, and
 * comes back as soon as there is time for it.
 */
export function nextQuality(q: Quality, ms: number, max: number): Quality {
  if (q.trial) {
    const { trial, ...rest } = q;
    if (ms > trial.ms * 0.88) return { ...rest, ratio: trial.ratio, keepSharp: true, good: 0 };
    q = rest;
  }
  if (ms > SLOW) {
    const very = ms > VERY_SLOW;
    const floor = Math.min(q.ratio, very ? COARSE : SOFT);
    const ratio = q.keepSharp || (q.shadows && !very) ? q.ratio : very ? floor : Math.max(floor, q.ratio - 0.15);
    const lowered = ratio < q.ratio;
    return { ...q, ratio, shadows: false, noShadows: q.noShadows || (q.shadows && q.good < 0), good: 0, trial: lowered ? { ratio: q.ratio, ms } : undefined, ceiling: lowered && !very ? ratio : q.ceiling };
  }
  if (ms > EASY) return { ...q, good: 0 };
  const good = q.good + 1;
  const top = good >= 20 ? max : Math.min(max, q.ceiling ?? max);
  if (good >= 2 && q.ratio < top) return { ...q, ratio: Math.min(top, q.ratio + 0.2), good: 0, ceiling: good >= 20 ? undefined : q.ceiling };
  // Sharp, and time to spare: try the shadows again, once. (Below zero marks the trial.)
  if (good >= 4 && !q.shadows && !q.noShadows && q.ratio >= max && ms < 20) return { ...q, shadows: true, good: -2 };
  return { ...q, good };
}

/** How sharp to draw a picture that will stand still: as sharp as the screen, unless that one frame would take too long. */
export const restRatio = (q: Quality, ms: number, max: number, longest = 300) => Math.min(max, Math.max(q.ratio, q.ratio * Math.sqrt(longest / Math.max(ms, 1))));

export class Stage {
  readonly key = new THREE.DirectionalLight("#fffaf3", 2.2);
  /** Drawing resolution now, and the most this screen can use. */
  private readonly max = Math.min(window.devicePixelRatio || 1, 2);
  private q: Quality = { ratio: Math.min(window.devicePixelRatio || 1, 1.5), shadows: true, good: 0 };
  private now = this.q.ratio;
  private pinned = false;
  private perf = { last: 0, acc: 0, took: [] as number[], ms: 16 };
  /** Loading is over. Until then every device is slow, which says nothing about how it draws. */
  private settled = false;
  private sig = 0;
  private shadowSig = 0;
  private stillSince = 0;
  private wakeUntil = 0;
  private lastDraw = 0;
  private running = false;
  private readonly centre = new THREE.Vector3(NaN);
  /** Rooms out of view are left out of the picture (never out of the shadows, or they would come and go). */
  sight: RoomSight | null = null;
  /** Frames drawn and frames that did not need drawing. */
  readonly counts = { drawn: 0, skipped: 0, shadows: 0 };

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    /** What can move: watched for changes. */
    private readonly live: THREE.Object3D,
    private readonly host: HTMLElement,
  ) {
    leanLights();
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Keeps the colour of an indicator or a salt as it was chosen, where a film curve shifts it.
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.setPixelRatio(this.now);
    renderer.setOpaqueSort(nearFirst());
    scene.onBeforeRender = (_r, _s, cam) => this.sight?.away(cam);
    scene.onAfterRender = () => this.sight?.back();
    const shadows = renderer.shadowMap.render;
    renderer.shadowMap.render = (lights, s, cam) => {
      if (!renderer.shadowMap.needsUpdate) return;
      this.sight?.back();
      shadows.call(renderer.shadowMap, lights, s, cam);
    };
    scene.environment = labEnvironment(renderer);
    leanReflections(renderer, scene.environment);
    scene.environmentIntensity = 0.62;
    scene.add(new THREE.HemisphereLight("#ffffff", "#8f979c", 0.55));
    const k = this.key;
    k.castShadow = true;
    k.shadow.mapSize.set(2048, 2048);
    k.shadow.map = shadowDepth(renderer, 2048);
    k.shadow.camera.updateProjectionMatrix();
    k.shadow.bias = -0.0002;
    k.shadow.normalBias = 0.004;
    scene.add(k, k.target);
    // Any input keeps the picture live for a moment, whatever it goes on to change.
    const wake = () => this.wake();
    for (const e of ["pointerdown", "pointermove", "pointerup", "wheel", "keydown", "keyup", "resize"]) window.addEventListener(e, wake, { passive: true, capture: true });
    window.setTimeout(() => this.settle(), 15000); // however slow the loading
    document.addEventListener("visibilitychange", () => {
      this.perf.last = 0; // time away is not time spent drawing
      wake();
    });
  }

  get renderScale() {
    return this.now;
  }

  /**
   * Get ready, in the pauses, what has not been shown yet: a flame, a splint, the next room. Without this its
   * shader and pictures are made in the frame that first shows it, which stops the picture for a moment.
   */
  warm() {
    const { renderer, scene, camera } = this;
    const known = (x: object, key: string) => (renderer.properties.get(x) as Record<string, unknown>)[key] !== undefined;
    const idle = (fn: () => void) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 500 }) : window.setTimeout(fn, 30));
    const seen = new Set<object>();
    const jobs: (() => void)[] = [];
    const add = (o: THREE.Object3D) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.material) return;
      for (const m of [mesh.material].flat()) {
        if (!m.visible || seen.has(m)) continue;
        seen.add(m);
        if (!known(m, "currentProgram"))
          jobs.push(() => {
            if (known(m, "currentProgram")) return;
            trim(m);
            // (this one mesh, not what hangs from it)
            const kids = mesh.children;
            mesh.children = [];
            renderer.compile(mesh, camera, scene);
            mesh.children = kids;
          });
        for (const t of Object.values(m) as THREE.Texture[]) {
          if (!t?.isTexture || seen.has(t) || !t.version || !t.image) continue;
          seen.add(t);
          if (!known(t, "__webglTexture")) jobs.push(() => void (known(t, "__webglTexture") || renderer.initTexture(t)));
        }
      }
    };
    scene.traverse(add);
    const step = () => {
      const t = performance.now();
      while (jobs.length && performance.now() - t < 4) jobs.shift()!();
      if (jobs.length) idle(step);
      else window.setTimeout(() => this.settle(), 1500);
    };
    idle(step);
  }

  private settle() {
    this.settled = true;
    this.perf.last = this.perf.acc = 0;
    this.perf.took = [];
  }

  /** Draw every frame for a while: something the watcher cannot see is about to change. */
  wake(seconds = 0.6) {
    this.wakeUntil = Math.max(this.wakeUntil, performance.now() + seconds * 1000);
  }

  /**
   * Something small goes on in a picture that is otherwise still (water running from a tap). It is drawn about
   * thirty times a second, less on a slow device, and does not count as movement: the picture stays sharp.
   * Said again for every frame.
   */
  trickle() {
    this.running = true;
  }

  /** Hold the resolution still, for screenshots and measurements. */
  pin(ratio: number | null) {
    this.pinned = ratio !== null;
    if (ratio !== null) this.setRatio(ratio);
  }

  /** Put the light over this place (metres in the building), with shadows for `reach` metres around it. */
  lightOver(p: THREE.Vector3, reach: number) {
    if (this.centre.distanceTo(p) < reach * 0.2 && this.key.shadow.camera.right === reach) return;
    this.centre.copy(p);
    this.key.target.position.copy(p);
    this.key.position.set(p.x + 0.9, p.y + 3.2, p.z + 1.7);
    this.key.target.updateMatrixWorld();
    this.key.updateMatrixWorld();
    const c = this.key.shadow.camera;
    c.left = c.bottom = -reach;
    c.right = c.top = reach;
    c.near = 0.5;
    c.far = 8;
    c.updateProjectionMatrix();
    this.shadowSig = 0;
  }

  size() {
    this.renderer.setSize(this.host.clientWidth || 640, this.host.clientHeight || 420);
    this.wake();
  }

  private setRatio(r: number) {
    if (r === this.now) return;
    this.now = r;
    this.renderer.setPixelRatio(r);
  }

  /** Two numbers that change when the picture would, and when a shadow would. */
  private look(): [number, number] {
    let a = 17;
    let b = 17;
    const mix = (h: number, x: number) => (Math.imul(h, 31) + ((x * 16384) | 0)) | 0;
    const visit = (o: THREE.Object3D) => {
      if (!o.visible) return;
      const mesh = o as THREE.InstancedMesh;
      if (!o.layers.test(this.camera.layers)) {
        // Not drawn itself (a joined copy is, or it is broken and gone).
      } else if (mesh.isMesh || (o as THREE.Sprite).isSprite || (o as THREE.Line).isLine) {
        if (mesh.isMesh) shadowFlags(mesh);
        const e = o.matrixWorld.elements;
        let h = o.id;
        for (let i = 0; i < 15; i++) h = mix(h, e[i]);
        h = (Math.imul(h, 31) + (mesh.geometry?.id ?? 0)) | 0;
        if (mesh.isInstancedMesh) h = (Math.imul(h, 31) + mesh.count + (mesh.count ? mesh.instanceMatrix.version : 0)) | 0;
        if (mesh.castShadow) b = (Math.imul(b, 31) + h) | 0;
        const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as Mat;
        if (m) {
          h = (Math.imul(h, 31) + m.id + (m.color?.getHex() ?? 0) + (m.map?.version ?? 0) + (twice(m) ? 0 : m.version)) | 0;
          h = mix(h, m.opacity);
          if (m.emissive) h = mix((h + m.emissive.getHex()) | 0, m.emissiveIntensity);
        }
        a = (Math.imul(a, 31) + h) | 0;
      } else if ((o as THREE.Light).isLight) a = mix(a, (o as THREE.Light).intensity);
      for (const c of o.children) visit(c);
    };
    visit(this.live);
    for (const e of this.camera.matrixWorld.elements) a = mix(a, e);
    a = mix(a, this.camera.fov);
    return [a, b];
  }

  draw() {
    const now = performance.now();
    this.scene.updateMatrixWorld();
    this.camera.updateMatrixWorld();
    const [sig, shadow] = this.look();
    const moved = sig !== this.sig;
    const running = this.running;
    this.running = false;
    this.sig = sig;
    if (moved || now < this.wakeUntil) {
      this.stillSince = 0;
      if (!this.pinned) {
        this.adapt(now);
        this.setRatio(this.q.ratio);
      }
    } else {
      // Nothing is changing. A moment later draw it once, sharp, then rest; a slow heartbeat catches
      // anything the watcher does not know about.
      this.perf.last = 0;
      this.stillSince ||= now;
      const rest = restRatio(this.q, this.perf.ms, this.max, running ? 40 : 300);
      const wait = running ? Math.min(150, Math.max(30, this.perf.ms * 2)) : 1000;
      const sharpen = !this.pinned && this.now < rest - 0.01 && now - this.stillSince > 350;
      if (!sharpen && now - this.lastDraw < wait) {
        this.counts.skipped++;
        return;
      }
      if (sharpen) this.setRatio(rest);
    }
    if (shadow !== this.shadowSig) {
      this.shadowSig = shadow;
      this.renderer.shadowMap.needsUpdate = true;
      this.counts.shadows++;
    }
    this.lastDraw = now;
    this.counts.drawn++;
    // (the matrices are up to date: see above)
    this.scene.matrixWorldAutoUpdate = false;
    this.renderer.render(this.scene, this.camera);
    this.scene.matrixWorldAutoUpdate = true;
  }

  /** Every 30 frames, or sooner when they are slow: is this quality right for this device? */
  private adapt(now: number) {
    if (!this.settled) return;
    const p = this.perf;
    const ms = now - p.last;
    if (p.last) {
      p.acc += ms;
      p.took.push(ms);
    }
    p.last = now;
    if (p.took.length < 30 && (p.took.length < 5 || p.acc < 1000)) return;
    // The middle one: a few long frames while a bottle loads are hitches, not the pace.
    p.ms = p.took.sort((a, b) => a - b)[p.took.length >> 1];
    p.took = [];
    p.acc = 0;
    this.q = nextQuality(this.q, p.ms, this.max);
    this.key.castShadow = this.q.shadows;
  }
}
